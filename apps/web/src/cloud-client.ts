export interface CloudAccount {
    id: string;
    email: string;
    name: string;
    admin: number;
    paused: number;
    quota_limit: number;
    quota_used: number;
    quota_reserved: number;
    quota_available: number;
    review_required?: boolean;
}
export let cloudEnabled = false;
export let cloudAccount: CloudAccount | undefined;
export function setCloudAccount(account: CloudAccount | undefined, enabled = true) { cloudEnabled = enabled; cloudAccount = account; }
const pendingKeys = new Map<string, string>();
const messages: Record<string, [
    string,
    string
]> = {
    INVALID_CREDENTIALS: ['邮箱或密码错误，请重新输入。', 'Incorrect email or password. Please try again.'],
    RATE_LIMITED: ['操作过于频繁，请稍后重试。', 'Too many attempts. Please try again later.'],
    QUOTA_EXHAUSTED: ['生成额度已用完，请联系管理员。', 'Your generation allowance is exhausted. Contact an administrator.'],
    ACCOUNT_PAUSED: ['账号已暂停生成，请联系管理员。', 'Generation is paused for your account.'],
    RECOVERY_REQUIRED: ['上次生成的远端结果待核查，请联系管理员核查后继续。', 'The previous generation needs review. Contact an administrator before continuing.'],
    RECOVERY_CONFIRMATION_REQUIRED: ['请先确认已核查上游请求结束。', 'Confirm that the upstream requests have ended before resuming.'],
    INVALID_RECOVERY: ['任务状态已变化，或不满足恢复条件，请刷新后重试。', 'The operation changed or cannot be resumed. Refresh and try again.'],
    USER_BUSY: ['已有任务或待核查预占，请先完成或处理。', 'An operation is active or awaiting review.'],
    SYSTEM_BUSY: ['系统正在处理其他任务，请稍后重试。', 'The system is busy. Try again later.'],
    ADMIN_REQUIRED: ['只有管理员可以配置云端系统。', 'Administrator access is required.'],
    AUTH_UNAVAILABLE: ['登录服务暂不可用，请稍后重试。', 'The identity service is unavailable.'],
    UNAUTHENTICATED: ['登录已过期，请重新登录。', 'Your session expired. Sign in again.'],
};
export function cloudMessage(code: string) { const zh = document.documentElement.lang.startsWith('zh'); return messages[code]?.[zh ? 0 : 1] ?? code; }
export function notifyQuotaExhausted() { window.dispatchEvent(new Event('cloud-quota-exhausted')); }
export function assertCloudAllowance(allowReservedContinuation = false) {
    if (!cloudEnabled || !cloudAccount) return;
    if (cloudAccount.quota_available < 1 && !(allowReservedContinuation && cloudAccount.quota_reserved > 0)) {
        notifyQuotaExhausted();
        throw new Error(cloudMessage('QUOTA_EXHAUSTED'));
    }
}
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = String(input), method = init?.method ?? 'GET';
    const generation = method === 'POST' && (/\/sessions\/[^/]+\/messages$/.test(path) || /\/(solution-tasks|editor)(\/[^/]+\/retry)?$/.test(path) || /\/media\/edit$/.test(path));
    let fingerprint = '';
    if (cloudEnabled && generation) {
        if (cloudAccount?.paused)
            throw new Error(cloudMessage('ACCOUNT_PAUSED'));
        if (cloudAccount?.review_required)
            throw new Error(cloudMessage('RECOVERY_REQUIRED'));
        assertCloudAllowance(/\/sessions\/[^/]+\/messages$/.test(path));
        fingerprint = path + String(init?.body ?? '');
        let key = pendingKeys.get(fingerprint);
        if (!key) {
            key = crypto.randomUUID();
            pendingKeys.set(fingerprint, key);
        }
        const headers = new Headers(init?.headers);
        headers.set('Idempotency-Key', key);
        init = { ...init, headers };
    }
    const response = await fetch(input, init);
    if (cloudEnabled && !response.ok && response.headers.get('Content-Type')?.includes('application/json')) {
        const error = await response.clone().json().catch(() => undefined);
        if (error?.code === 'QUOTA_EXHAUSTED') notifyQuotaExhausted();
    }
    if (fingerprint)
        pendingKeys.delete(fingerprint);
    if (cloudEnabled && response.status === 401)
        window.dispatchEvent(new Event('cloud-session-expired'));
    if (generation)
        window.dispatchEvent(new Event('cloud-quota-changed'));
    return response;
}
