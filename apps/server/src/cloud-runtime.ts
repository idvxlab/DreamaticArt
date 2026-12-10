import { imageRecovery } from './cloud-recovery.js';
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, realpath, statfs } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { CloudError, CloudStore, type CloudUser } from './cloud-store.js';
import { cloudContext, safeCloudPath, tenantDirectory } from './cloud-policy.js';
import { SessionRegistry } from './session-registry.js';
import { PreviewService } from './preview-service.js';
import { listSolutionTasks } from './solution-tasks.js';
import { listEditorTasks } from './editor.js';
import { CONFIG_FIELDS, readRuntimeConfig } from './config-store.js';
const send = (res: ServerResponse, status: number, value: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
export class CloudRuntime {
    readonly previewSessions=new Map<string,{cookie:string;user:string;token:string;expires:number}>();
    readonly store: CloudStore;
    readonly origin: string;
    readonly identityUrl: string;
    readonly secret: string;
    readonly expiry: ReturnType<typeof setInterval>;
    readonly tenants = new Map<string, Promise<{
        workspaceDir: string;
        registry: SessionRegistry;
        previews: PreviewService;
    }>>();
    constructor(readonly repoRoot: string, readonly root: string, readonly configRoot: string) {
        this.origin = new URL(process.env.DREAMATIC_PUBLIC_ORIGIN ?? '').origin;
        this.identityUrl = process.env.DREAMATIC_AUTH_IDENTITY_URL ?? '';
        this.secret = process.env.DREAMATIC_AUTH_SERVICE_TOKEN ?? '';
        if (!this.secret || this.secret.length < 32 || !this.identityUrl || new URL(this.origin).protocol !== 'https:' && process.env.NODE_ENV === 'production')
            throw new Error('Cloud authentication configuration is incomplete');
        const authUrl = new URL(this.identityUrl);
        if (authUrl.protocol !== 'https:' && !(authUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', 'cloud'].includes(authUrl.hostname)))
            throw new Error('Identity endpoint requires TLS or a private local service');
        this.store = new CloudStore(resolve(process.env.DREAMATIC_CLOUD_DB ?? join(root, 'cloud.sqlite')), Number(process.env.DREAMATIC_DEFAULT_QUOTA ?? 3), Number(process.env.DREAMATIC_GLOBAL_CONCURRENCY ?? 4));
        const waitMs = Number(process.env.DREAMATIC_CLARIFICATION_TIMEOUT_MS ?? 1800000);
        if (!Number.isSafeInteger(waitMs) || waitMs < 60000)
            throw new Error('Invalid clarification timeout');
        this.expiry = setInterval(() => { for (const op of this.store.operations())
            if (op.state === 'waiting' && Date.now() - op.updated > waitMs)
                this.store.settle(op.id, 'failed', 'system', 'Clarification wait expired'); }, 30000);
        this.expiry.unref();
    }
    async identity(req: IncomingMessage): Promise<CloudUser> {
        if (req.headers.authorization)
            throw new CloudError(401, 'UNAUTHENTICATED');
        let response: Response;
        try {
            response = await fetch(this.identityUrl, { headers: { 'X-Art-Service-Token': this.secret, Cookie: req.headers.cookie ?? '' }, signal: AbortSignal.timeout(5000), redirect: 'error' });
        }
        catch {
            throw new CloudError(503, 'AUTH_UNAVAILABLE');
        }
        if (response.status === 401)
            throw new CloudError(401, 'UNAUTHENTICATED');
        if (!response.ok)
            throw new CloudError(503, 'AUTH_UNAVAILABLE');
        const data = await response.json() as {
            user: CloudUser;
        };
        if (!data.user?.id || typeof data.user.email !== 'string' || typeof data.user.name !== 'string')
            throw new CloudError(503, 'AUTH_UNAVAILABLE');
        return data.user;
    }
    async tenant(user: CloudUser) {
        let runtime = this.tenants.get(user.id);
        if (!runtime) {
            runtime = (async () => {
                let workspaceDir = tenantDirectory(this.root, user.id);
                await safeCloudPath(this.root, workspaceDir);
                await mkdir(workspaceDir, { recursive: true, mode: 0o700 });
                workspaceDir = await realpath(workspaceDir);
                const registry = new SessionRegistry(this.repoRoot, workspaceDir);
                await registry.initialize();
                return { workspaceDir, registry, previews: new PreviewService(workspaceDir, true) };
            })();
            this.tenants.set(user.id, runtime);
            runtime.catch(() => this.tenants.delete(user.id));
        }
        return runtime;
    }
    async recover() {
        for (const op of this.store.operations()) {
            const workspace = await realpath(tenantDirectory(this.root, op.user_id)).catch(() => tenantDirectory(this.root, op.user_id));
            try {
                await safeCloudPath(this.root, join(workspace, 'runs', op.project));
                if (op.kind === 'session') {
                    const marker = await readFile(join(workspace, '.cloud-completions', op.id + '.json'), 'utf8').then(JSON.parse).catch(() => undefined);
                    this.store.settle(op.id, marker?.operation === op.id && marker.status === 'succeeded' ? 'succeeded' : op.state === 'waiting' ? 'waiting' : 'review');
                }
                else {
                    const tasks = op.kind === 'solution' ? await listSolutionTasks(workspace, op.project) : await listEditorTasks(workspace, op.project);
                    const task = tasks.find(t => t.id === op.resource);
                    this.store.settle(op.id, task?.status === 'succeeded' ? 'succeeded' : task && ['failed', 'cancelled'].includes(task.status) ? 'failed' : 'review');
                }
            }
            catch {
                this.store.settle(op.id, 'review');
            }
        }
    }
    async handle(req: IncomingMessage, res: ServerResponse, next: (scope: {
        workspaceDir: string;
        registry: SessionRegistry;
        previews: PreviewService;
    }) => Promise<void>) {
        try {
            const url = new URL(req.url ?? '/', 'http://localhost'), path = url.pathname;
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            if (path === '/api/cloud/mode') {
                send(res, 200, { cloud: true });
                return;
            }
            if (path === '/api/health') {
                send(res, 200, { ok: true });
                return;
            }
            const protectedPath = path.startsWith('/api/') || path.startsWith('/assets/') || path.startsWith('/cloud-preview/');
            if (!protectedPath) {
                await next({ workspaceDir: this.root, registry: undefined!, previews: undefined! });
                return;
            }
            let identityRequest=req;
            if(path.startsWith('/cloud-preview/') && !/(?:^|;\s*)dreamatic_session=/.test(req.headers.cookie ?? '')) {
                const credential=/(?:^|;\s*)dreamatic_preview=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
                const grant=credential ? this.previewSessions.get(credential) : undefined;
                if(!grant || grant.expires<Date.now() || !path.startsWith('/cloud-preview/'+grant.token+'/'))throw new CloudError(401,'UNAUTHENTICATED');
                identityRequest={headers:{...req.headers,cookie:grant.cookie}} as IncomingMessage;
                const identity=await this.identity(identityRequest);
                if(identity.id!==grant.user)throw new CloudError(401,'UNAUTHENTICATED');
            }
            const user = await this.identity(identityRequest), account = this.store.ensure(user);
            this.store.requestLimit(user.id);
            if (!['GET', 'HEAD'].includes(req.method ?? 'GET')) {
                if (req.method !== 'DELETE') {
                    const disk = await statfs(this.root);
                    if (disk.bavail * disk.bsize < 512 * 1024 * 1024)
                        throw new CloudError(503, 'DISK_LOW');
                }
                if (req.headers.origin !== this.origin || req.headers['sec-fetch-site'] === 'cross-site')
                    throw new CloudError(403, 'ORIGIN_DENIED');
            }
            if (path === '/api/cloud/me') {
                send(res, 200, { cloud: true, user, account });
                return;
            }
            if (path === '/api/cloud/operations') {
                send(res, 200, this.store.operations(user.id));
                return;
            }
            const management = path.startsWith('/api/admin/') || path === '/api/config' || path === '/api/performance';
            if (management && !account.admin)
                throw new CloudError(403, 'ADMIN_REQUIRED');
            if (path === '/api/admin/users' && req.method === 'GET') {
                send(res, 200, this.store.list(url.searchParams.get('search') ?? '', Math.max(0, Number(url.searchParams.get('offset')) || 0)));
                return;
            }
            if (path === '/api/admin/audit' && req.method === 'GET') {
                send(res, 200, this.store.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100 OFFSET ?').all(Math.max(0, Number(url.searchParams.get('offset')) || 0)));
                return;
            }
            if(path==='/api/admin/config/test' && req.method==='POST') {
                this.store.requestLimit('connection:'+user.id,3);
                const input=await this.body(req),prefix=input.service==='reasoning'?'DREAMATIC':input.service==='image'?'DREAMATIC_IMAGE':input.service==='video'?'DREAMATIC_VIDEO':undefined;
                if(!prefix)throw new CloudError(400,'INVALID_SERVICE');
                const base=process.env[prefix+'_BASE_URL'] || process.env.DREAMATIC_BASE_URL;
                const key=process.env[prefix+'_API_KEY'] || process.env.DREAMATIC_API_KEY;
                if(!base || !key)throw new CloudError(400,'PROVIDER_NOT_CONFIGURED');
                const endpoint=new URL(base.replace(/\/$/,'')+'/models');
                if(!(process.env.DREAMATIC_PROVIDER_ORIGINS ?? '').split(',').includes(endpoint.origin))throw new CloudError(400,'PROVIDER_ORIGIN_DENIED');
                const started=performance.now();let result;
                try {const upstream=await fetch(endpoint,{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000),redirect:'error'});await upstream.body?.cancel();result={status:upstream.ok?'reachable':[404,405].includes(upstream.status)?'unsupported':'rejected',httpStatus:upstream.status};}
                catch {result={status:'unavailable'};}
                this.store.audit(user.id,'connection-test',String(input.service),null,result,'Read-only model directory check');
                send(res,200,{...result,durationMs:Math.round(performance.now()-started)});return;
            }
            if (path === '/api/admin/operations' && req.method === 'GET') {
                send(res, 200, await Promise.all(this.store.operations().map(async op => ({ ...op, images: await imageRecovery(tenantDirectory(this.root, op.user_id), op) }))));
                return;
            }
            const match = path.match(/^\/api\/admin\/users\/([^/]+)\/(quota|status)$/);
            if (match && req.method === 'POST') {
                const input = await this.body(req);
                if (match[2] === 'status' && typeof input.paused !== 'boolean')
                    throw new CloudError(400, 'INVALID_STATUS');
                const result = match[2] === 'quota' ? this.store.adjust(user.id, decodeURIComponent(match[1]!), input.delta, input.reason) : this.store.setFlag(user.id, decodeURIComponent(match[1]!), 'paused', input.paused as boolean, input.reason);
                send(res, 200, result);
                return;
            }
            if (path === '/api/admin/resolve' && req.method === 'POST') {
                const input = await this.body(req), op = this.store.operation(String(input.id));
                if (op.state !== 'review' || !['succeeded', 'failed', 'waiting'].includes(String(input.state)))
                    throw new CloudError(409, 'INVALID_RECOVERY');
                if (input.state === 'waiting') {
                    if (input.confirmed !== true) throw new CloudError(400, 'RECOVERY_CONFIRMATION_REQUIRED');
                    if (!await imageRecovery(tenantDirectory(this.root, op.user_id), op)) throw new CloudError(409, 'INVALID_RECOVERY');
                }
                this.store.resolveReview(op.id, input.state as 'succeeded' | 'failed' | 'waiting', user.id, input.reason);
                send(res, 200, { ok: true });
                return;
            }
            if (path === '/api/config' && req.method === 'GET') {
                send(res, 200, this.publicConfig(await readRuntimeConfig(this.configRoot)));
                return;
            }
            if (path === '/api/config' && req.method === 'PUT') {
                const input = await this.body(req);
                this.validateConfig(input);
                (req as IncomingMessage & {
                    cloudBody?: unknown;
                }).cloudBody = input;
            }
            if (path.endsWith('/assets/open'))
                throw new CloudError(403, 'LOCAL_ONLY');
            const scope = await this.tenant(user);
            const run = path.match(/^\/api\/runs\/([^/]+)/);
            if (run) {
                const id = decodeURIComponent(run[1]!);
                if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(id))
                    throw new CloudError(404, 'NOT_FOUND');
                await safeCloudPath(scope.workspaceDir, join(scope.workspaceDir, 'runs', id));
                try {
                    await readFile(join(scope.workspaceDir, 'runs', id, 'run-state.json'));
                }
                catch {
                    throw new CloudError(404, 'NOT_FOUND');
                }
            }
            if (path.startsWith('/assets/'))
                await safeCloudPath(scope.workspaceDir, resolve(scope.workspaceDir, decodeURIComponent(path.slice(8))));
            if (path.startsWith('/cloud-preview/')) {
                await scope.previews.serve(req, res);
                return;
            }
            const session = path.match(/^\/api\/sessions\/([^/]+)/);
            if (session) {
                try {
                    scope.registry.view(decodeURIComponent(session[1]!));
                }
                catch {
                    throw new CloudError(404, 'NOT_FOUND');
                }
            }
            const key = String(req.headers['idempotency-key'] ?? '');
            if(path.endsWith('/workflow/stream') || path.endsWith('/messages')) {
                const timer=setInterval(()=>{void this.identity(req).catch(()=>res.end());},30000);timer.unref();
                const clear=()=>clearInterval(timer);res.once('close',clear);res.once('finish',clear);
            }
            await cloudContext.run({ store: this.store, user, key }, () => next(scope));
        }
        catch (error) {
            if (res.headersSent) {
                res.end();
                return;
            }
            const e = error as CloudError;
            send(res, e.status ?? 400, { code: e.code ?? 'INVALID_REQUEST', error: e.code ?? 'Request could not be completed' });
        }
    }
    issuePreview(req:IncomingMessage,res:ServerResponse,url:string){
        const token=/^\/cloud-preview\/([a-f0-9]{48})\//.exec(url)?.[1];
        const ctx=cloudContext.getStore();
        if(!token || !ctx || !req.headers.cookie)throw new CloudError(403,'PREVIEW_DENIED');
        const credential=randomBytes(32).toString('hex');
        this.previewSessions.set(credential,{cookie:req.headers.cookie,user:ctx.user.id,token,expires:Date.now()+15*60000});
        for(const [key,value] of this.previewSessions)if(value.expires<Date.now())this.previewSessions.delete(key);
        while(this.previewSessions.size>512)this.previewSessions.delete(this.previewSessions.keys().next().value!);
        res.setHeader('Set-Cookie',`dreamatic_preview=${credential}; Path=/cloud-preview/${token}/; HttpOnly; Secure; SameSite=None; Max-Age=900`);
    }
    publicConfig(config: Awaited<ReturnType<typeof readRuntimeConfig>>) {
        const fields = config.fields.filter(field => this.allowed(field.key));
        return { modules: config.modules, secretConfigured: config.secretConfigured, fields, values: Object.fromEntries(Object.entries(config.values).filter(([key]) => this.allowed(key))) };
    }
    allowed(key: string) { const field = CONFIG_FIELDS.find(f => f.key === key); return Boolean(field && (field.module !== 'system' || /^(DREAMATIC_(MODEL_(TURN|GENERATION|IDLE|TOTAL)_TIMEOUT_MS|IMAGE_(TIMEOUT_MS|BODY_IDLE_TIMEOUT_MS|CONCURRENCY|RETRY_ATTEMPTS)|CONTEXT_WINDOW|MAX_TOKENS))/.test(key))); }
    validateConfig(input: Record<string, unknown>) {
        if (Object.keys(input).some(key => !['values', 'secrets', 'clearSecrets'].includes(key)))
            throw new CloudError(400, 'DEPLOYMENT_CONFIG_READONLY');
        for (const group of ['values', 'secrets'])
            if (input[group] !== undefined && (!input[group] || typeof input[group] !== 'object' || Array.isArray(input[group])))
                throw new CloudError(400, 'INVALID_CONFIG');
        for (const group of ['values', 'secrets'])
            for (const [key, value] of Object.entries((input[group] ?? {}) as object)) {
                if (!this.allowed(key) || !CONFIG_FIELDS.some(f => f.key === key))
                    throw new CloudError(400, 'DEPLOYMENT_CONFIG_READONLY');
                if ((CONFIG_FIELDS.find(f => f.key === key)?.type === 'url' || key === 'DREAMATIC_VIDEO_CAPABILITIES') && value) {
                    const u = new URL(key === 'DREAMATIC_VIDEO_CAPABILITIES' ? JSON.parse(String(value)).baseUrl : String(value));
                    const origins = (process.env.DREAMATIC_PROVIDER_ORIGINS ?? '').split(',').filter(Boolean);
                    if (u.username || u.password || !origins.includes(u.origin))
                        throw new CloudError(400, 'PROVIDER_ORIGIN_DENIED');
                }
            }
        if (input.clearSecrets !== undefined && (!Array.isArray(input.clearSecrets) || input.clearSecrets.some(k => typeof k !== 'string' || !this.allowed(k) || !CONFIG_FIELDS.some(f => f.key === k && f.type === 'secret'))))
            throw new CloudError(400, 'INVALID_SECRET');
    }
    async body(req: IncomingMessage) { const chunks: Buffer[] = []; let size = 0; for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536)
            throw new CloudError(413, 'REQUEST_TOO_LARGE');
        chunks.push(Buffer.from(chunk));
    } const value = JSON.parse(Buffer.concat(chunks).toString() || '{}'); if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new CloudError(400, 'INVALID_REQUEST'); return value as Record<string, unknown>; }
    busy() { return this.store.operations().some(op => ['running', 'review'].includes(op.state)); }
    async close() { clearInterval(this.expiry); for (const runtime of this.tenants.values()) {
        const scope = await runtime;
        await scope.registry.dispose();
        await scope.previews.close();
    } this.store.close(); }
}
