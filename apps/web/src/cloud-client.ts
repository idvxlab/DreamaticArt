export interface BlockingOperation { projectId: string; state: string }
export function notifyProjectBusy(operation: BlockingOperation) { window.dispatchEvent(new CustomEvent('cloud-project-busy', { detail: operation })); }
export interface CloudAccount {
    id: string;
    email: string;
    name: string;
    admin: number;
    role: 'user' | 'admin' | 'super_admin';
    role_revision: number;
    permissions: string[];
    paused: number;
    quota_limit: number;
    quota_used: number;
    quota_reserved: number;
    quota_available: number;
    review_required?: boolean;
}
let cloudConnectionAvailable = true;
export function setCloudConnectionAvailable(available: boolean) { cloudConnectionAvailable = available; }
export function assertCloudConnection() {
    if (cloudEnabled && (!cloudConnectionAvailable || !navigator.onLine)) throw new Error(document.documentElement.lang.startsWith('zh') ? '连接暂时中断，请等待重连后重试。' : 'Connection interrupted. Wait for reconnection before trying again.');
}
export let cloudEnabled = false;
export let cloudAccount: CloudAccount | undefined;
let idempotencyOwner: string | undefined;
export function setCloudAccount(account: CloudAccount | undefined, enabled = true) { if (account && idempotencyOwner !== account.id) { pendingKeys.clear(); idempotencyOwner = account.id; } cloudEnabled = enabled; cloudAccount = account; }
const pendingKeys = new Map<string, string>();
const messages: Record<string, [
    string,
    string
]> = {
    GALLERY_MANAGEMENT_NOT_CONFIGURED: ['Gallery 管理服务尚未配置，请联系运维。','Gallery management is not configured. Contact your operator.'],
    REVISION_CONFLICT: ['项目状态已变化，请关闭操作窗口并重新读取详情。','The project changed. Close this dialog and reload its details.'],
    SUBMISSION_CHANGED: ['候选已更新或已处理，请重新读取详情。','The candidate changed or was already reviewed. Reload its details.'],
    CONTENT_CHANGED: ['提交内容校验失败，不能批准。','Content verification failed. Approval is blocked.'],
    PUBLICATION_DELETED: ['该发布已删除或正在删除，不能继续操作。','This publication was deleted or is being deleted.'],
    DELETE_CONFIRMATION_REQUIRED: ['请输入完整项目标题确认物理删除。','Enter the complete project title to confirm physical deletion.'],
    REASON_REQUIRED: ['请填写有效的操作原因。','Enter a valid reason.'],
    INVALID_STATE: ['当前状态不允许该操作，请重新读取详情。','This action is not valid in the current state. Reload details.'],
    PROJECT_IN_PROGRESS: ['当前还有项目尚未结束，请返回该项目。', 'A project is still in progress. Return to that project.'],
    PROJECT_CREATION_BUSY: ['另一个窗口正在创建项目，请稍后查看项目列表。', 'Another window is creating a project. Check your project list shortly.'],
    INVALID_CREDENTIALS: ['邮箱或密码错误，请重新输入。', 'Incorrect email or password. Please try again.'],
    RATE_LIMITED: ['操作过于频繁，请稍后重试。', 'Too many attempts. Please try again later.'],
    SUPER_ADMIN_REQUIRED: ['此操作仅超级管理员可执行。', 'Super administrator access is required.'],
    MANAGED_ROLE_PROTECTED: ['只能管理普通用户的额度和使用状态。', 'You can manage allowances and generation access for ordinary users only.'],
    SUPER_ADMIN_PROTECTED: ['超级管理员身份受到保护，请通过运维流程处理。', 'The super administrator is protected. Use the operator recovery procedure.'],
    ROLE_REVISION_CONFLICT: ['角色已变化，请重新读取用户后再操作。', 'The role changed. Reload the user before retrying.'],
    INVALID_ROLE: ['角色设置无效。', 'Invalid role selection.'],
    VERIFIED_ACCOUNT_NOT_FOUND: ['未找到已验证的有效账号。', 'No verified account was found.'],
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
    const path = String(input), method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (!['GET', 'HEAD'].includes(method)) assertCloudConnection();
    if (typeof window !== 'undefined' && window.dreamaticCloudDesktop && !navigator.onLine && method !== 'GET') throw new Error(document.documentElement.lang.startsWith('zh') ? '当前离线，请连接网络后重试。' : 'You are offline. Reconnect before trying again.');
    const generation = method === 'POST' && (/\/sessions\/[^/]+\/messages$/.test(path) || /\/(solution-tasks|editor)(\/[^/]+\/retry)?$/.test(path) || /\/media\/edit$/.test(path));
    let fingerprint = '';
    if (cloudEnabled && generation) {
        if (cloudAccount?.paused)
            throw new Error(cloudMessage('ACCOUNT_PAUSED'));

        if (!cloudAccount?.quota_reserved) assertCloudAllowance(/\/sessions\/[^/]+\/messages$/.test(path));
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
        if (['PROJECT_IN_PROGRESS','USER_BUSY','RECOVERY_REQUIRED'].includes(error?.code) && error.blockingOperation) notifyProjectBusy(error.blockingOperation);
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
