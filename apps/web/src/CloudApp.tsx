import { QuotaExhaustedDialog } from './components/QuotaExhaustedDialog';
import { canAdmin } from './admin-permissions';
import { AdminLoading } from './components/AdminLoading';
import { CloudLogin } from './components/CloudLogin';
import { lazy, Suspense, useCallback, useEffect, useState, useRef, type FormEvent } from 'react';
import { App } from './App';
import { LanguageToggle, useI18n } from './i18n';
import { setCloudAccount, type CloudAccount } from './cloud-client';
import { resetApiCache } from './api';
import { ArrowLeft, LayoutGrid, SlidersHorizontal } from 'lucide-react';
const AdminConsole = lazy(() => import('./components/AdminConsole').then(module => ({ default: module.AdminConsole })));
import { cloudRequest as request } from './cloud-api';
import { CloudAccountMenu, type AccountUser } from './account/CloudAccountMenu';
import './cloud.css';
type Identity = {
    user: AccountUser;
    account: CloudAccount;
};
export function CloudApp() {
    const { language } = useI18n(), t = (zh: string, en: string) => language === 'zh' ? zh : en;
    const [mode, setMode] = useState<boolean>(), [identity, setIdentity] = useState<Identity>(), [error, setError] = useState(''), [loading, setLoading] = useState(true), [admin, setAdmin] = useState(location.pathname.endsWith('/admin'));
    const [adminDirty, setAdminDirty] = useState(false);
    const [quotaWarning, setQuotaWarning] = useState(false);
    useEffect(() => { const show = () => setQuotaWarning(true); window.addEventListener('cloud-quota-exhausted', show); return () => window.removeEventListener('cloud-quota-exhausted', show); }, []);
    const epoch = useRef(0), currentUser = useRef<string | undefined>(undefined);
    const identityRequest = useRef<AbortController | undefined>(undefined);
    useEffect(() => () => { epoch.current++; identityRequest.current?.abort(); }, []);
    const refresh = useCallback(async () => { const ticket = ++epoch.current;
        identityRequest.current?.abort();
        const controller = new AbortController(); identityRequest.current = controller;
        try {
        const current = await request<Identity>('/api/cloud/me', undefined, { signal: controller.signal });
        if (ticket !== epoch.current)
            return;
        if (currentUser.current !== current.user.id) {
            resetApiCache();
            currentUser.current = current.user.id;
        }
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
            setIdentity(undefined);
            setCloudAccount(undefined);
        }
        else {
            setError((e as Error).message);
            setIdentity(undefined);
        }
    }
    finally {
        if (identityRequest.current === controller) identityRequest.current = undefined;
        if (ticket === epoch.current) setLoading(false);
    } }, []);
    useEffect(() => { let live = true; request<{
        cloud: boolean;
    }>('/api/cloud/mode').then(data => { if (!live)
        return; setMode(data.cloud); if (data.cloud) {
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
        return; const expired = () => { epoch.current++; resetApiCache(); setCloudAccount(undefined); setIdentity(undefined); }; const timer = setInterval(refresh, 15000); window.addEventListener('focus', refresh); window.addEventListener('cloud-session-expired', expired); window.addEventListener('cloud-permissions-changed', refresh); window.addEventListener('cloud-quota-changed', refresh); return () => { clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('cloud-session-expired', expired); window.removeEventListener('cloud-permissions-changed', refresh); window.removeEventListener('cloud-quota-changed', refresh); }; }, [mode, refresh]);
    const login = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setLoading(true); setError(''); const data = new FormData(event.currentTarget); try {
        await request('/api/auth/login', { email: data.get('email'), password: data.get('password') });
        await refresh();
    }
    catch (e) {
        setError((e as Error).message);
        setLoading(false);
    } };
    const updateAccountUser=useCallback((user:AccountUser)=>setIdentity(current=>current&&current.user.id===user.id?{...current,user}:current),[]);
    if (mode === false)
        return <App />;
    if (!identity)
        return <CloudLogin loading={loading} error={error} ready={mode!==undefined} onSubmit={login}/>;
    const hasAdminAccess = canAdmin(identity.account, 'gallery.manage');
    const showAdmin = admin && hasAdminAccess;
    const canLeave = () => !adminDirty || window.confirm(t('还有未保存的配置，确定离开并放弃更改吗？', 'Discard your unsaved configuration changes and leave?'));
    return <div className="cloud-shell">
      <header className={`cloud-toolbar${showAdmin ? ' cloud-toolbar--admin' : ''}`}>
        <div className="cloud-brand"><span className="cloud-brand-mark"><LayoutGrid size={15}/></span><strong>Dreamatic · Art</strong><small>Cloud</small></div>
        <span className="cloud-toolbar-spacer"/>
        {!showAdmin && <dl className="cloud-allowance-summary">{[[t('总额', 'Total'), identity.account.quota_limit], [t('已用', 'Used'), identity.account.quota_used], [t('预占', 'Reserved'), identity.account.quota_reserved], [t('可用', 'Available'), identity.account.quota_available]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        {identity.account.paused === 1 && !showAdmin && <span className="cloud-paused" role="status">{t('已暂停生成', 'Generation paused')}</span>}
        <div className="cloud-toolbar-actions">
          {hasAdminAccess && <button type="button" className="cloud-mode-button" onClick={() => { if (showAdmin && !canLeave()) return; setAdmin(!admin); }}>{showAdmin ? <ArrowLeft size={14}/> : <SlidersHorizontal size={14}/>}<span>{showAdmin ? t('返回工作台', 'Workbench') : t('管理后台', 'Administration')}</span></button>}
          <LanguageToggle/>
          <CloudAccountMenu user={identity.user} language={language} onUserChanged={updateAccountUser}
            onSessionExpired={()=>{epoch.current++;resetApiCache();setCloudAccount(undefined);setIdentity(undefined);}}
            onLogout={async()=>{if(!canLeave())return;await request('/api/auth/logout', {});epoch.current++;resetApiCache();setCloudAccount(undefined);setAdminDirty(false);setAdmin(false);window.location.assign('/');}}/>

        </div>
      </header>
      {!showAdmin && identity.account.review_required && <p className="cloud-recovery-notice" role="status">{t('上次生成的远端结果待核查。已保存的图片会保留，请联系管理员核查后继续。', 'The previous generation needs review. Saved images are retained; contact an administrator before continuing.')}</p>}
      {error && <p role="alert" className="cloud-error">{error}</p>}
      {quotaWarning && <QuotaExhaustedDialog onClose={()=>{setQuotaWarning(false);void refresh();}}/>}
      {showAdmin ? <Suspense fallback={<AdminLoading/>}><AdminConsole account={identity.account} onDirtyChange={setAdminDirty}/></Suspense> : <div className="cloud-workbench"><App key={identity.user.id}/></div>}
    </div>;
}
