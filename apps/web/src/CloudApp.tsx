import { QuotaExhaustedDialog } from './components/QuotaExhaustedDialog';
import { canAdmin } from './admin-permissions';
import { AdminLoading } from './components/AdminLoading';
import { CloudLogin } from './components/CloudLogin';
import { lazy, Suspense, useCallback, useEffect, useState, useRef, type FormEvent } from 'react';
import { App } from './App';
import { LanguageToggle, useI18n } from './i18n';
import { setCloudConnectionAvailable, setCloudAccount, type CloudAccount } from './cloud-client';
import { resetApiCache } from './api';
import { ArrowLeft, LayoutGrid, RefreshCw, ShieldAlert, SlidersHorizontal, WifiOff } from 'lucide-react';
const AdminConsole = lazy(() => import('./components/AdminConsole').then(module => ({ default: module.AdminConsole })));
import { cloudRequest as request } from './cloud-api';
import { CloudAccountMenu, type AccountUser } from './account/CloudAccountMenu';
import './cloud.css';
import './desktop.css';
const desktop = window.dreamaticCloudDesktop;
type Identity = {
    user: AccountUser;
    account: CloudAccount;
};
export function CloudApp() {
    const { language } = useI18n(), t = (zh: string, en: string) => language === 'zh' ? zh : en;
    const [mode, setMode] = useState<boolean>(), [identity, setIdentity] = useState<Identity>(), [error, setError] = useState(''), [loading, setLoading] = useState(true), [admin, setAdmin] = useState(location.pathname.endsWith('/admin'));
    const [workspaceError, setWorkspaceError] = useState(false);
    const [connectionLost, setConnectionLost] = useState(false);
    const [online, setOnline] = useState(navigator.onLine);
    useEffect(() => {
        if (desktop) document.documentElement.dataset.desktop = desktop.platform;
        const changed = () => setOnline(navigator.onLine);
        window.addEventListener('online', changed); window.addEventListener('offline', changed);
        return () => { delete document.documentElement.dataset.desktop; window.removeEventListener('online', changed); window.removeEventListener('offline', changed); };
    }, []);
    useEffect(() => {
        const sync = (event: Event) => setWorkspaceError(Boolean((event as CustomEvent).detail));
        window.addEventListener('cloud-workspace-status', sync);
        return () => window.removeEventListener('cloud-workspace-status', sync);
    }, []);
    const [adminDirty, setAdminDirty] = useState(false);
    const [quotaWarning, setQuotaWarning] = useState(false);
    useEffect(() => { const show = () => setQuotaWarning(true); window.addEventListener('cloud-quota-exhausted', show); return () => window.removeEventListener('cloud-quota-exhausted', show); }, []);
    const epoch = useRef(0), currentUser = useRef<string | undefined>(undefined);
    const refreshQueued = useRef(false);
    const identityRequest = useRef<AbortController | undefined>(undefined);
    useEffect(() => () => { epoch.current++; identityRequest.current?.abort(); }, []);
    const refresh = useCallback(async (): Promise<void> => {
        if (identityRequest.current) { refreshQueued.current = true; return; }
        const ticket = ++epoch.current;
        const controller = new AbortController(); identityRequest.current = controller;
        try {
        const current = await request<Identity>('/api/cloud/me', undefined, { signal: controller.signal });
        if (ticket !== epoch.current)
            return;
        if (currentUser.current !== current.user.id) {
            resetApiCache();
            currentUser.current = current.user.id;
        }
        setConnectionLost(false);
        setCloudConnectionAvailable(true);
        setCloudAccount(current.account);
        setIdentity(current);
        setError('');
    }
    catch (e) {
        if (ticket !== epoch.current)
            return;
        if ((e as {
            status?: number;
        }).status === 401) {
            resetApiCache();
            setIdentity(undefined);
            setCloudAccount(undefined);
        }
        else {
            setConnectionLost(true);
            setCloudConnectionAvailable(false);
            setError((e as Error).message);
        }
    }
    finally {
        if (identityRequest.current === controller) {
            identityRequest.current = undefined;
            if (refreshQueued.current) { refreshQueued.current = false; void refresh(); }
        }
        if (ticket === epoch.current) setLoading(false);
    } }, []);
    useEffect(() => { let live = true; request<{
        cloud: boolean;
    }>('/api/cloud/mode').then(data => { if (!live)
        return; setMode(desktop ? true : data.cloud); if (desktop && !data.cloud) { setError('Cloud service unavailable / 云端服务不可用'); setLoading(false); return; } if (data.cloud) {
        setCloudAccount(undefined);
        void refresh();
    }
    else {
        setCloudAccount(undefined, false);
        setLoading(false);
    } }).catch(e => { if (live) {
        setError(e.message);
        setLoading(false);
    } }); return () => { live = false; }; }, [refresh]);
    useEffect(() => { if (!mode)
        return; const expired = () => { identityRequest.current?.abort(); identityRequest.current = undefined; epoch.current++; resetApiCache(); setCloudAccount(undefined); setIdentity(undefined); }; const timer = setInterval(refresh, 15000); window.addEventListener('online', refresh); window.addEventListener('focus', refresh); window.addEventListener('cloud-session-expired', expired); window.addEventListener('cloud-permissions-changed', refresh); window.addEventListener('cloud-quota-changed', refresh); return () => { clearInterval(timer); window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh); window.removeEventListener('cloud-session-expired', expired); window.removeEventListener('cloud-permissions-changed', refresh); window.removeEventListener('cloud-quota-changed', refresh); }; }, [mode, refresh]);
    useEffect(() => { if (!desktop) return; const resume = () => { epoch.current++; identityRequest.current?.abort(); identityRequest.current = undefined; setCloudConnectionAvailable(false); setConnectionLost(true); setLoading(true); setIdentity(undefined); resetApiCache(); void refresh(); }; const off = desktop.onResume(resume); return () => { off(); }; }, [refresh]);
    const login = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); epoch.current++; identityRequest.current?.abort(); identityRequest.current = undefined; setLoading(true); setError(''); const data = new FormData(event.currentTarget); try {
        await request('/api/auth/login', { email: data.get('email'), password: data.get('password') });
        await refresh();
    }
    catch (e) {
        setError((e as Error).message);
        setLoading(false);
    } };
    const updateAccountUser=useCallback((user:AccountUser)=>setIdentity(current=>current&&current.user.id===user.id?{...current,user}:current),[]);
    if (desktop && desktop.protocol !== 1) return <div role="alert" className="studio-signin">{t('请升级桌面客户端后继续。', 'Update the desktop application to continue.')}</div>;
    if (mode === false)
        return <App />;
    if (!identity)
        return <CloudLogin loading={loading} error={error} ready={mode!==undefined && online} onSubmit={login}/>;
    const hasAdminAccess = canAdmin(identity.account, 'gallery.manage');
    const showAdmin = admin && hasAdminAccess;
    const canLeave = () => !adminDirty || window.confirm(t('还有未保存的配置，确定离开并放弃更改吗？', 'Discard your unsaved configuration changes and leave?'));
    const notice = !online ? {
        Icon: WifiOff, tone: 'offline',
        title: t('当前离线', 'You’re offline'),
        detail: t('请检查网络。已提交的云端任务会继续运行。', 'Check your network. Cloud tasks already submitted will keep running.'),
    } : connectionLost ? {
        Icon: ShieldAlert, tone: 'identity',
        title: t('身份验证暂时延迟', 'Identity check delayed'),
        detail: t('系统会自动重试。恢复前可继续查看内容，提交暂时暂停。', 'We’ll retry automatically. You can still view your work while submissions are paused.'),
    } : workspaceError ? {
        Icon: RefreshCw, tone: 'sync',
        title: t('项目同步延迟', 'Project sync delayed'),
        detail: t('系统会自动重试，当前内容会保留。', 'We’ll retry automatically and keep your current view.'),
    } : undefined;
    return <div className="cloud-shell">
      <div style={{display:'contents'}} inert={!online}>
      {desktop && <div className="desktop-status" role="status"><span>DreamaticArt <small>{t("云端工作台", "Cloud studio")}</small></span><span>{(online && !connectionLost && !workspaceError) ? t("云端连接", "Cloud connected") : t("连接检查中 · 云端任务继续运行", "Checking connection · Cloud tasks continue")}<button type="button" onClick={()=>void desktop.updates()}>{t("检查更新", "Check for updates")}</button></span></div>}
      <header className={`cloud-toolbar${showAdmin ? ' cloud-toolbar--admin' : ''}`}>
        <div className="cloud-brand"><span className="cloud-brand-mark"><LayoutGrid size={15}/></span><strong>Dreamatic · Art</strong><small>Cloud</small></div>
        <span className="cloud-toolbar-spacer"/>
        {!showAdmin && <dl className="cloud-allowance-summary">{[[t('总额', 'Total'), identity.account.quota_limit], [t('已用', 'Used'), identity.account.quota_used], [t('预占', 'Reserved'), identity.account.quota_reserved], [t('可用', 'Available'), identity.account.quota_available]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        {identity.account.paused === 1 && !showAdmin && <span className="cloud-paused" role="status">{t('已暂停生成', 'Generation paused')}</span>}
        <div className="cloud-toolbar-actions">
          {hasAdminAccess && <button type="button" className="cloud-mode-button" onClick={() => { if (showAdmin && !canLeave()) return; setAdmin(!admin); }}>{showAdmin ? <ArrowLeft size={14}/> : <SlidersHorizontal size={14}/>}<span>{showAdmin ? t('返回工作台', 'Workbench') : t('管理后台', 'Administration')}</span></button>}
          <LanguageToggle/>
          <CloudAccountMenu user={identity.user} language={language} onUserChanged={updateAccountUser}
            onSessionExpired={()=>{identityRequest.current?.abort();identityRequest.current=undefined;epoch.current++;resetApiCache();setCloudAccount(undefined);setIdentity(undefined);}}
            onLogout={async()=>{if(!canLeave())return;await request('/api/auth/logout', {});epoch.current++;resetApiCache();setCloudAccount(undefined);setAdminDirty(false);setAdmin(false);setIdentity(undefined);if(desktop){await desktop.clearSession();window.location.replace('/art/');}else window.location.assign('/');}}/>

        </div>
      </header>
      </div>
      {notice && <div className="cloud-connection-anchor">
        <div className="cloud-connection-notice" data-tone={notice.tone}>
          <span className="cloud-connection-icon" aria-hidden="true"><notice.Icon size={17}/></span>
          <div className="cloud-connection-copy" role="status">
            <strong>{notice.title}</strong>
            <p>{notice.detail}</p>
          </div>
          <button type="button" className="cloud-connection-action" onClick={() => {
            void refresh();
            window.dispatchEvent(new Event('cloud-reconnect'));
          }}><RefreshCw size={14} aria-hidden="true"/>{t('重新连接', 'Reconnect')}</button>
        </div>
      </div>}
      <div style={{display:'contents'}} inert={!online}>
      {!showAdmin && identity.account.review_required && <p className="cloud-recovery-notice" role="status">{t('上次生成的远端结果待核查。已保存的图片会保留，请联系管理员核查后继续。', 'The previous generation needs review. Saved images are retained; contact an administrator before continuing.')}</p>}
      {error && !connectionLost && <p role="alert" className="cloud-error">{error}</p>}
      {quotaWarning && <QuotaExhaustedDialog onClose={()=>{setQuotaWarning(false);void refresh();}}/>}
      {showAdmin ? <Suspense fallback={<AdminLoading/>}><AdminConsole account={identity.account} onDirtyChange={setAdminDirty}/></Suspense> : <div className="cloud-workbench"><App key={identity.user.id}/></div>}
      </div>
    </div>;
}
