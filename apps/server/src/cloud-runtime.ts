import { imageRecovery } from './cloud-recovery.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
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
    readonly tenantAccess = new Map<string, { lastUsed: number; requests: number }>();
    private reaping: Promise<void> | undefined;
    private closing = false;
    reapIdleTenants(now = Date.now(), idleMs = 30 * 60000): Promise<void> {
        if (this.reaping) return this.reaping;
        this.reaping = (async () => {
            const protectedUsers = new Set(this.store.operations().map(op => op.user_id));
            for (const [id, runtime] of this.tenants) {
                const access = this.tenantAccess.get(id);
                if (!access || access.requests || now - access.lastUsed < idleMs || protectedUsers.has(id)) continue;
                const scope = await runtime.catch(() => undefined);
                // Recheck after awaiting initialization: requests may have arrived meanwhile.
                if (!scope || this.closing || this.tenants.get(id) !== runtime || access.requests || now - access.lastUsed < idleMs || scope.registry.busy || this.store.operations().some(op => op.user_id === id)) continue;
                this.tenants.delete(id); this.tenantAccess.delete(id);
                await scope.registry.dispose(); await scope.previews.close();
            }
        })().finally(() => { this.reaping = undefined; });
        return this.reaping;
    }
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
                this.store.settle(op.id, 'failed', 'system', 'Clarification wait expired');
            void this.reapIdleTenants().catch(() => console.error('Idle tenant cleanup failed')); }, 30000);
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
    async lookupAccount(req: IncomingMessage, query: {email?: string; id?: string}, actorId: string): Promise<CloudUser> {
        this.store.requirePermission(actorId, 'roles.manage');
        this.store.requestLimit('account-lookup:'+actorId, 15);
        const endpoint = new URL('/internal/art/accounts', this.identityUrl);
        for (const [key,value] of Object.entries(query)) if (value) endpoint.searchParams.set(key,value);
        let response: Response;
        try { response = await fetch(endpoint, {headers:{'X-Art-Service-Token':this.secret,Cookie:req.headers.cookie ?? ''},redirect:'error',signal:AbortSignal.timeout(5000)}); }
        catch { throw new CloudError(503, 'AUTH_UNAVAILABLE'); }
        if (response.status === 404) throw new CloudError(404, 'VERIFIED_ACCOUNT_NOT_FOUND');
        if (!response.ok) throw new CloudError(503, 'AUTH_UNAVAILABLE');
        const data = await response.json() as {user?: CloudUser & {emailVerified?: boolean}};
        if (!data.user?.id || !data.user.emailVerified || typeof data.user.email !== 'string' || typeof data.user.name !== 'string' || query.id && data.user.id !== query.id || query.email && data.user.email.toLowerCase() !== query.email) throw new CloudError(503,'AUTH_UNAVAILABLE');
        return {id:data.user.id,email:data.user.email,name:data.user.name};
    }
    async tenant(user: CloudUser) {
        const access = this.tenantAccess.get(user.id);
        if (access) access.lastUsed = Date.now();
        else this.tenantAccess.set(user.id, { lastUsed: Date.now(), requests: 0 });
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
            runtime.catch(() => { if (this.tenants.get(user.id) === runtime) { this.tenants.delete(user.id); this.tenantAccess.delete(user.id); } });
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
                send(res, 200, { cloud: true, desktop: { minProtocol: 1, maxProtocol: 1 } });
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
            if (path === '/api/cloud/account-protection' && req.method === 'GET') {
                send(res,200,{userId:user.id,protected:account.role==='super_admin'});return;
            }
            if (path === '/api/cloud/operations') {
                send(res, 200, this.store.operations(user.id));
                return;
            }
            const management = path.startsWith('/api/admin/') || path === '/api/config' || path === '/api/performance';
            if (management) {
                const permission = path === '/api/config' || path === '/api/performance' || path === '/api/admin/config/test' ? 'system.configure'
                    : path === '/api/admin/accounts/lookup' || /\/users\/[^/]+\/role$/.test(path) ? 'roles.manage'
                    : path.startsWith('/api/admin/gallery') ? 'gallery.manage'
                    : path === '/api/admin/operations' || path === '/api/admin/resolve' ? 'operations.resolve'
                    : path === '/api/admin/audit' ? 'audit.read' : 'users.manage';
                this.store.requirePermission(user.id, permission);
            }
            if (path === '/api/admin/accounts/lookup' && req.method === 'GET') {
                const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new CloudError(400, 'INVALID_EMAIL');
                const target = await this.lookupAccount(req, {email}, user.id);
                this.store.requirePermission(user.id, 'roles.manage');
                const exists = this.store.db.prepare('SELECT id FROM cloud_users WHERE id=?').get(target.id);
                send(res, 200, exists ? {...this.store.user(target.id), email:target.email, name:target.name} : {...target,role:'user',role_revision:0,admin:0,paused:0,quota_limit:this.store.defaultLimit,quota_used:0,quota_reserved:0,quota_available:this.store.defaultLimit});
                return;
            }
            const roleTarget = path.match(/^\/api\/admin\/users\/([^/]+)\/role$/);
            if (roleTarget && req.method === 'POST') {
                const input = await this.body(req), id = decodeURIComponent(roleTarget[1]!);
                const target = input.role === 'admin' ? await this.lookupAccount(req, {id}, user.id) : undefined;
                send(res, 200, this.store.changeRole(user.id, id, input.role, input.revision, input.reason, req.headers['idempotency-key'], target));
                return;
            }
            if (path === '/api/admin/gallery' || path.startsWith('/api/admin/gallery/')) {
                const token = process.env.DREAMATIC_GALLERY_SERVICE_TOKEN;
                if (!token || token.length < 32) throw new CloudError(503, 'GALLERY_MANAGEMENT_NOT_CONFIGURED');
                if (!['GET', 'POST'].includes(req.method ?? '')) throw new CloudError(405, 'METHOD_NOT_ALLOWED');
                const suffix = path.slice('/api/admin/gallery'.length);
                if (suffix.includes('..') || suffix.includes('\\')) throw new CloudError(400, 'INVALID_REQUEST');
                const target = new URL('/internal/gallery/admin' + suffix + url.search, new URL(this.identityUrl).origin);
                const controller = new AbortController();
                const cancel = () => { if (!res.writableEnded) controller.abort(); };res.once('close',cancel);
                try {
                    const input = req.method === 'POST' ? await this.body(req) : undefined;
                    this.store.requirePermission(user.id, 'gallery.manage');
                    const upstream = await fetch(target, {method:req.method ?? 'GET', redirect:'error', signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),
                        headers:{'X-Gallery-Service-Token':token,'X-Gallery-Actor':user.id,...(req.headers.range ? {Range:req.headers.range}:{}),...(input?{'Content-Type':'application/json','Idempotency-Key':String(req.headers['idempotency-key']??'')}: {})},
                        ...(input?{body:JSON.stringify(input)}:{})});
                    res.statusCode=upstream.status;
                    for(const header of ['content-type','content-length','content-range','accept-ranges','content-security-policy','x-content-type-options']){const value=upstream.headers.get(header);if(value)res.setHeader(header,value)}
                    res.setHeader('Cache-Control','private, no-store');
                    if(upstream.body)await pipeline(Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream),res);else res.end();
                } finally {res.off('close',cancel)}
                return;
            }
            if (path === '/api/admin/users' && req.method === 'GET') {
                send(res, 200, this.store.list(url.searchParams.get('search') ?? '', Math.max(0, Number(url.searchParams.get('offset')) || 0), url.searchParams.get('role') ?? ''));
                return;
            }
            if (path === '/api/admin/audit' && req.method === 'GET') {
                const full = this.store.requirePermission(user.id, 'audit.read').role === 'super_admin';
                send(res, 200, this.store.db.prepare("SELECT * FROM audit WHERE ? OR action NOT IN ('role','admin','super_admin','role-migration','config','connection-test') ORDER BY id DESC LIMIT 100 OFFSET ?").all(Number(full), Math.max(0, Number(url.searchParams.get('offset')) || 0)));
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
                this.store.requirePermission(user.id, 'operations.resolve');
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
            const access = this.tenantAccess.get(user.id)!; access.requests++;
            let released = false;
            const release = () => { if (released) return; released = true; access.requests--; access.lastUsed = Date.now(); res.off('finish', release); res.off('close', release); };
            res.once('finish', release); res.once('close', release);
            if (res.destroyed || res.writableEnded) { release(); return; }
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
            send(res, e.status ?? 400, { ...(e.blockingOperation ? {blockingOperation:e.blockingOperation} : {}), code: e.code ?? 'INVALID_REQUEST', error: e.code ?? 'Request could not be completed' });
        }
    }
    issuePreview(req:IncomingMessage,res:ServerResponse,url:string){
        const token=/^\/cloud-preview\/([a-f0-9]{48})\//.exec(url)?.[1];
        const ctx=cloudContext.getStore();
        if(!token || !ctx || !req.headers.cookie)throw new CloudError(403,'PREVIEW_DENIED');
        // Keep the cookie stable while the same authenticated session reopens the
        // same committed preview, so Vary: Cookie can reuse its validated cache.
        const now=Date.now();
        const credential=[...this.previewSessions].find(([,grant])=>grant.expires>now && grant.cookie===req.headers.cookie && grant.user===ctx.user.id && grant.token===token)?.[0] ?? randomBytes(32).toString('hex');
        this.previewSessions.set(credential,{cookie:req.headers.cookie,user:ctx.user.id,token,expires:now+15*60000});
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
    async close() { this.closing = true; clearInterval(this.expiry); await this.reaping; for (const runtime of this.tenants.values()) {
        const scope = await runtime;
        await scope.registry.dispose();
        await scope.previews.close();
    } this.tenants.clear(); this.tenantAccess.clear(); this.store.close(); }
}
