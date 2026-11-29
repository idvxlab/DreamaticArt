import { useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, Check, CheckCircle2, CircleAlert, Loader2, RefreshCw, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { updateCommand, useUpdates, type UpdateState } from '../update-state';
const labels: Record<string, string> = {
  idle: 'Check for the latest desktop version.', checking: 'Checking for updates…',
  available: 'A new version is ready to download.', unavailable: 'Automatic installation is unavailable for this installation.',
  current: 'You’re up to date.', downloading: 'Downloading update…', preparing: 'Preparing update…',
  ready: 'Ready to restart.', installing: 'Installing update…', succeeded: 'Update installed successfully.', error: 'Update could not be completed.',
};
function useAction() {
  const [error, setError] = useState('');
  return { error, act: (action: string, value?: unknown) => { setError(''); return updateCommand(action, value).then(() => true).catch(e => { setError(e.message); return false; }); } };
}
function StatusIcon({ phase }: { phase: string }) {
  if (['checking', 'downloading', 'preparing', 'installing'].includes(phase)) return <Loader2 className="spin" size={16} />;
  if (['current', 'succeeded'].includes(phase)) return <CheckCircle2 size={16} />;
  if (['error', 'unavailable'].includes(phase)) return <CircleAlert size={16} />;
  return <ArrowDownToLine size={16} />;
}
function DownloadProgress({ state }: { state: UpdateState }) {
  const { t } = useI18n();
  if (!['downloading', 'preparing', 'installing'].includes(state.phase)) return null;
  const percent = state.total ? Math.min(100, Math.floor((state.received || 0) / state.total * 100)) : undefined;
  return <div className="desktop-update-progress"><progress aria-label={t('Update progress')} value={state.phase === 'downloading' ? percent : undefined} max={100} />
    {state.phase === 'downloading' && <span>{percent === undefined ? t('Starting download…') : `${percent}% · ${((state.received || 0) / 1048576).toFixed(1)} / ${(state.total! / 1048576).toFixed(1)} MB`}</span>}
  </div>;
}
function Actions({ s, act, compact = false }: { s: UpdateState; act: ReturnType<typeof useAction>['act']; compact?: boolean }) {
  const { t } = useI18n();
  return <div className="desktop-update-actions">
    {s.phase === 'available' && <button type="button" className="desktop-update-primary" onClick={() => act('install')}><ArrowDownToLine size={14} />{t('Download and update')}</button>}
    {s.phase === 'ready' && <button type="button" className="desktop-update-primary" onClick={() => act('restart')}><RefreshCw size={14} />{t('Restart and update')}</button>}
    {['downloading', 'preparing', 'ready'].includes(s.phase) && <button type="button" onClick={() => act('cancel')}>{t(s.draining ? 'Return to editing' : 'Cancel download')}</button>}
    {s.phase === 'available' && <button type="button" className="desktop-update-text" onClick={() => act('later')}>{t('Remind me later')}</button>}
    {s.phase === 'error' && <button type="button" onClick={() => act('check')}><RefreshCw size={14} />{t('Retry')}</button>}
    {!compact && s.phase === 'available' && <button type="button" className="desktop-update-text" onClick={() => act('skip')}>{t('Skip this version')}</button>}
  </div>;
}
export function UpdateSettings() {
  const s = useUpdates(), { t } = useI18n(), { error, act } = useAction();
  if (!s) return <div className="desktop-update-panel"><p className="desktop-update-help">{t('Loading update status…')}</p></div>;
  const busy = ['checking', 'downloading', 'preparing', 'installing'].includes(s.phase);
  return <div className="desktop-update-panel">
    <div className="desktop-update-identity"><div className="desktop-update-mark"><ArrowDownToLine size={23} strokeWidth={1.5} /></div><div><h2>Dreamatic · Art</h2><p>{t('Current version')} <span className="desktop-update-version">{s.current.version}</span></p></div></div>
    <div className={`desktop-update-status ${s.phase === 'error' ? 'has-error' : ''}`} role="status" aria-live="polite"><StatusIcon phase={s.phase} /><span>{t(labels[s.phase] || labels.idle!)}</span></div>
    {s.draining && <p className="desktop-update-help">{t('Waiting for running tasks and saved work before restarting. You can return to editing at any time.')}</p>}
    {(error || s.error) && <p className="desktop-update-error" role="alert">{t(error || s.error!)}</p>}
    {s.capability && <p className="desktop-update-help">{t(s.capability)}</p>}
    <DownloadProgress state={s} />
    {s.release && ['available', 'downloading', 'preparing', 'ready', 'installing'].includes(s.phase) && <section className="desktop-update-release">
      <div className="desktop-update-release-title"><strong>{t('New version')} {s.release.version}</strong><a href={s.release.releaseUrl} target="_blank" rel="noreferrer">{t('Release notes')}<ArrowUpRight size={13} /></a></div>
      <p>{s.release.notes || t('See the release page for what’s new.')}</p>
      <Actions s={s} act={act} />
    </section>}
    <div className="desktop-update-preference"><div><strong id="desktop-update-auto-label">{t('Automatically check for updates')}</strong><p>{t('Checks on launch and every six hours. Downloads only after you confirm.')}</p></div><button type="button" role="switch" aria-labelledby="desktop-update-auto-label" aria-checked={s.autoCheck ?? true} className="desktop-update-switch" onClick={() => act('auto', !s.autoCheck)}><span>{s.autoCheck && <Check size={10} />}</span></button></div>
    <div className="desktop-update-check"><span>{t('Last checked')}: {s.lastCheck ? new Date(s.lastCheck).toLocaleString() : t('Not yet checked')}</span><button type="button" disabled={busy || s.phase === 'ready'} onClick={() => act('check')}><RefreshCw size={14} className={s.phase === 'checking' ? 'spin' : ''} />{t('Check for updates')}</button></div>
    <p className="desktop-update-footnote">{t('Your projects and preferences are kept when updating.')}</p>
  </div>;
}
export function UpdateNotice() {
  const s = useUpdates(), { t } = useI18n(), { error, act } = useAction();
  if (!s) return null;
  const active = ['downloading', 'preparing', 'ready', 'installing', 'succeeded'].includes(s.phase);
  if (!s.draining && !(s.visible && ['available', 'unavailable', 'error', 'current'].includes(s.phase)) && !active) return null;
  const close = () => act(['available', 'unavailable', 'error'].includes(s.phase) ? 'later' : 'dismiss');
  return <aside className="desktop-update-notice" data-draining={!!s.draining} aria-label={t('System updates')}>
    <div className="desktop-update-notice-top"><div className="desktop-update-notice-icon"><StatusIcon phase={s.phase} /></div><div><strong>{s.release && s.phase === 'available' ? `${t('New version')} ${s.release.version}` : t('System updates')}</strong><p role="status" aria-live="polite">{t(s.draining ? 'Waiting for running tasks and saved work.' : labels[s.phase] || labels.idle!)}</p></div>{!['downloading', 'preparing', 'ready', 'installing'].includes(s.phase) && <button type="button" className="desktop-update-dismiss" aria-label={t('Close update notice')} onClick={close}><X size={14} /></button>}</div>
    {(error || s.error) && <p className="desktop-update-error" role="alert">{t(error || s.error!)}</p>}
    <DownloadProgress state={s} />
    <Actions s={s} act={act} compact />
    {s.release && s.phase === 'available' && <a className="desktop-update-notice-link" href={s.release.releaseUrl} target="_blank" rel="noreferrer">{t('Release notes')}<ArrowUpRight size={12} /></a>}
  </aside>;
}
