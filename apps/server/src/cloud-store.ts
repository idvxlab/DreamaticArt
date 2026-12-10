import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export class CloudError extends Error {
    constructor(readonly status: number, readonly code: string) { super(code); }
}
export interface CloudUser {
    website?: string;
    id: string;
    email: string;
    name: string;
}
export interface Operation {
    id: string;
    user_id: string;
    kind: string;
    project: string;
    resource: string;
    hash: string;
    state: string;
    updated: number;
}
export class CloudStore {
    readonly db: DatabaseSync;
    constructor(path: string, readonly defaultLimit = 3, readonly concurrency = 4) {
        if (!Number.isSafeInteger(defaultLimit) || defaultLimit < 0 || !Number.isSafeInteger(concurrency) || concurrency < 1)
            throw new Error('Invalid cloud limits');
        if (path !== ':memory:')
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        this.db = new DatabaseSync(path);
        if (path !== ':memory:')
            chmodSync(path, 0o600);
        this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS cloud_users(id TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0,paused INTEGER NOT NULL DEFAULT 0,quota_limit INTEGER NOT NULL CHECK(quota_limit>=0));
      CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,project TEXT NOT NULL,resource TEXT NOT NULL,hash TEXT NOT NULL,state TEXT NOT NULL,updated INTEGER NOT NULL,UNIQUE(user_id,kind,project,resource));
      CREATE TABLE IF NOT EXISTS receipts(user_id TEXT NOT NULL,key TEXT NOT NULL,hash TEXT NOT NULL,operation_id TEXT NOT NULL,PRIMARY KEY(user_id,key));
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,before_value TEXT NOT NULL,after_value TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS request_limits(user_id TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS operation_user ON operations(user_id,state);`);
    }
    transaction<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try {
        const result = fn();
        this.db.exec('COMMIT');
        return result;
    }
    catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
    } }
    ensure(user: CloudUser) {
        this.db.prepare('INSERT INTO cloud_users(id,email,name,quota_limit) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name').run(user.id, user.email, user.name, this.defaultLimit);
        return this.user(user.id);
    }
    user(id: string): Record<string, any> & {
        quota_limit: number;
        quota_used: number;
        quota_reserved: number;
        review_required: boolean;
        quota_available: number;
        admin: number;
        paused: number;
    } {
        const row = this.db.prepare(`SELECT u.*,
      (SELECT count(*) FROM operations WHERE user_id=u.id AND state='succeeded') AS quota_used,
      (SELECT count(*) FROM operations WHERE user_id=u.id AND state IN ('running','waiting','review')) AS quota_reserved,
      (SELECT count(*) FROM operations WHERE user_id=u.id AND state='review') AS review_count
      FROM cloud_users u WHERE id=?`).get(id) as Record<string, any> | undefined;
        if (!row)
            throw new CloudError(404, 'NOT_FOUND');
        return { ...row, review_required: Number(row.review_count) > 0, quota_available: row.quota_limit - row.quota_used - row.quota_reserved } as ReturnType<CloudStore['user']>;
    }
    audit(actor: string, action: string, target: string, before: unknown, after: unknown, reason: string) {
        this.db.prepare('INSERT INTO audit(actor,action,target,before_value,after_value,reason,at) VALUES(?,?,?,?,?,?,?)').run(actor, action, target, JSON.stringify(before), JSON.stringify(after), reason, Date.now());
    }
    requestLimit(user: string, maximum=300) {
        this.transaction(() => {
            const now = Date.now(), row = this.db.prepare('SELECT * FROM request_limits WHERE user_id=?').get(user);
            if (row && Number(row.expires) > now && Number(row.count) >= maximum)
                throw new CloudError(429, 'RATE_LIMITED');
            this.db.prepare('INSERT INTO request_limits VALUES(?,1,?) ON CONFLICT(user_id) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END').run(user, now + 60000, now, now);
        });
    }
    reason(value: unknown): string { if (typeof value !== 'string' || !value.trim() || value.length > 500)
        throw new CloudError(400, 'REASON_REQUIRED'); return value.trim(); }
    adjust(actor: string, id: string, delta: unknown, reason: unknown) {
        const why = this.reason(reason);
        if (!Number.isSafeInteger(delta) || delta === 0)
            throw new CloudError(400, 'INVALID_QUOTA');
        return this.transaction(() => {
            const before = this.user(id), limit = before.quota_limit + Number(delta);
            if (!Number.isSafeInteger(limit) || limit < before.quota_used + before.quota_reserved)
                throw new CloudError(409, 'QUOTA_BELOW_COMMITTED');
            this.db.prepare('UPDATE cloud_users SET quota_limit=? WHERE id=?').run(limit, id);
            this.audit(actor, 'quota', id, before.quota_limit, limit, why);
            return this.user(id);
        });
    }
    setFlag(actor: string, id: string, flag: 'admin' | 'paused', value: boolean, reason: unknown) {
        const why = this.reason(reason);
        return this.transaction(() => { const before = this.user(id); this.db.prepare(`UPDATE cloud_users SET ${flag}=? WHERE id=?`).run(Number(value), id); this.audit(actor, flag, id, before[flag], Number(value), why); return this.user(id); });
    }
    reserve(user: string, kind: string, project: string, resource: string, input: unknown, key: string, continuation = false) {
        if (!/^[a-zA-Z0-9:_-]{1,180}$/.test(key))
            throw new CloudError(400, 'IDEMPOTENCY_KEY_REQUIRED');
        const hash = createHash('sha256').update(JSON.stringify({kind,project,resource,input})).digest('hex');
        return this.transaction(() => {
            const u = this.user(user);
            if (u.paused)
                throw new CloudError(403, 'ACCOUNT_PAUSED');
            const receipt = this.db.prepare('SELECT * FROM receipts WHERE user_id=? AND key=?').get(user, key);
            if (receipt) {
                if (receipt.hash !== hash)
                    throw new CloudError(409, 'IDEMPOTENCY_CONFLICT');
                return { operation: this.operation(String(receipt.operation_id)), replay: true };
            }
            if (u.review_required) throw new CloudError(409, 'RECOVERY_REQUIRED');
            let previous = this.db.prepare('SELECT * FROM operations WHERE user_id=? AND kind=? AND project=? AND resource=?').get(user, kind, project, resource) as unknown as Operation | undefined;
            if (previous && previous.hash !== hash && !(continuation && previous.state === 'waiting'))
                throw new CloudError(409, 'IDEMPOTENCY_CONFLICT');
            if (previous && ['succeeded', 'running', 'review'].includes(previous.state))
                return { operation: previous, replay: true };
            const continuing = previous?.state === 'waiting' && continuation;
            if (!continuing) {
                if (u.quota_available < 1)
                    throw new CloudError(409, 'QUOTA_EXHAUSTED');
                if (u.quota_reserved > 0)
                    throw new CloudError(429, 'USER_BUSY');
                const total = this.db.prepare("SELECT count(*) AS n FROM operations WHERE state IN ('running','review')").get()!;
                if (Number(total.n) >= this.concurrency)
                    throw new CloudError(429, 'SYSTEM_BUSY');
            }
            else {
                const rounds = this.db.prepare('SELECT count(*) AS n FROM receipts WHERE operation_id=?').get(previous!.id)!;
                if (Number(rounds.n) >= 11)
                    throw new CloudError(409, 'CLARIFICATION_LIMIT');
                const total = this.db.prepare("SELECT count(*) AS n FROM operations WHERE state IN ('running','review')").get()!;
                if (Number(total.n) >= this.concurrency)
                    throw new CloudError(429, 'SYSTEM_BUSY');
            }
            const id = previous?.id ?? randomUUID();
            this.db.prepare(`INSERT INTO operations VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state='running',updated=excluded.updated`).run(id, user, kind, project, resource, previous?.hash ?? hash, 'running', Date.now());
            this.db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(user, key, hash, id);
            this.audit(user, 'reserve', id, previous?.state ?? null, 'running', 'Generation submitted');
            return { operation: this.operation(id), replay: false };
        });
    }
    receiptedOperation(user: string, key: string): Operation | undefined {
        const receipt = this.db.prepare('SELECT operation_id FROM receipts WHERE user_id=? AND key=?').get(user, key);
        return receipt ? this.operation(String(receipt.operation_id)) : undefined;
    }
    operation(id: string): Operation { const op = this.db.prepare('SELECT * FROM operations WHERE id=?').get(id) as unknown as Operation; if (!op)
        throw new CloudError(404, 'NOT_FOUND'); return op; }
    settle(id: string, state: 'succeeded' | 'failed' | 'waiting' | 'review', actor = 'system', reason = 'Task state persisted') {
        return this.transaction(() => {
            const op = this.operation(id);
            if (!['running', 'waiting', 'review'].includes(op.state))
                return;
            this.db.prepare('UPDATE operations SET state=?,updated=? WHERE id=?').run(state, Date.now(), id);
            this.audit(actor, 'settle', id, op.state, state, reason);
        });
    }
    resolveReview(id: string, state: 'waiting' | 'succeeded' | 'failed', actor: string, reason: unknown) {
        const why = this.reason(reason);
        return this.transaction(() => {
            const op = this.operation(id);
            if (op.state !== 'review' || state === 'waiting' && op.kind !== 'session') throw new CloudError(409, 'INVALID_RECOVERY');
            this.db.prepare("UPDATE operations SET state=?,updated=? WHERE id=? AND state='review'").run(state, Date.now(), id);
            this.audit(actor, 'resolve', id, 'review', state, why);
            return this.operation(id);
        });
    }
    list(search: string, offset: number) { return this.db.prepare('SELECT id FROM cloud_users WHERE email LIKE ? OR name LIKE ? ORDER BY email LIMIT 50 OFFSET ?').all(`%${search.slice(0, 100)}%`, `%${search.slice(0, 100)}%`, offset).map(row => this.user(String(row.id))); }
    operations(user?: string) { return (user ? this.db.prepare('SELECT * FROM operations WHERE user_id=? ORDER BY updated DESC LIMIT 100').all(user) : this.db.prepare("SELECT * FROM operations WHERE state IN ('running','waiting','review')").all()) as unknown as Operation[]; }
    close() { this.db.close(); }
}
