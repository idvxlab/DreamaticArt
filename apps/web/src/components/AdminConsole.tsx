import { canAdmin, roleName } from '../admin-permissions';
import { AdminRoleDialog } from './AdminRoleDialog';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Clock3, LoaderCircle, Pause, Play, RefreshCw, Search, ShieldCheck, SlidersHorizontal, Users, Image, X } from 'lucide-react';
import type { CloudAccount } from '../cloud-client';
import { cloudRequest } from '../cloud-api';
import { useI18n } from '../i18n';
import { GalleryManager } from './GalleryManager';
import { AdminModelSettings } from './AdminModelSettings';

type View = 'gallery' | 'config' | 'users' | 'recovery' | 'audit';
type Operation = { id: string; user_id: string; project: string; kind: string; state: string; updated: number; images?: { saved: number; missing: number } };
type AuditEntry = { id: number; actor: string; action: string; target: string; before_value: string; after_value: string; reason: string; at: number };
type Action = { type: 'quota'; user: CloudAccount } | { type: 'status'; user: CloudAccount } | { type: 'resolve'; operation: Operation; result: 'succeeded' | 'failed' | 'waiting' };
const VIEWS: Array<{ id: View; zh: string; en: string; icon: typeof Users }> = [
  { id: 'config', zh: '模型服务配置', en: 'Model services', icon: SlidersHorizontal },
  { id: 'gallery', zh: '公开项目管理', en: 'Public project management', icon: Image },
  { id: 'users', zh: '用户与额度', en: 'Users & allowances', icon: Users },
  { id: 'recovery', zh: '任务核查', en: 'Task recovery', icon: Clock3 },
  { id: 'audit', zh: '审计记录', en: 'Audit history', icon: ClipboardList },
];
const DESCRIPTIONS: Record<View, [string, string]> = {
  gallery: ['审核发布、管理公开展示及物理删除官网作品。', 'Review submissions, manage public visibility and remove website publications.'],
  config: ['管理共享模型连接、API 密钥与生成参数。', 'Manage shared model connections, API keys and generation settings.'],
  users: ['查看使用情况，调整每位用户的生成次数。', 'Review usage and manage each user’s generation allowance.'],
  recovery: ['核实不确定任务的结果，安全结算预占额度。', 'Verify uncertain results and resolve their reserved allowance.'],
  audit: ['追踪系统配置、额度与账号状态的变更。', 'Track configuration, allowance and account status changes.'],
};

export function AdminConsole({ account, onDirtyChange }: { account: CloudAccount; onDirtyChange: (dirty: boolean) => void }) {
  const { language } = useI18n();
  const text = (zh: string, en: string) => language === 'zh' ? zh : en;
  const configure = canAdmin(account,'system.configure'), manageRoles = canAdmin(account,'roles.manage');
  const [roleDialog,setRoleDialog]=useState<{user?:CloudAccount}>(),[roleFilter,setRoleFilter]=useState('');
  const [view, setView] = useState<View>(configure?'config':'gallery');
  const visibleViews=VIEWS.filter(item=>item.id!=='config'||configure);
  useEffect(()=>{if(view==='config'&&!configure){setView('gallery');onDirtyChange(false)}},[view,configure,onDirtyChange]);
  useEffect(()=>{if(!manageRoles)setRoleDialog(undefined)},[manageRoles]);
  const [users, setUsers] = useState<CloudAccount[]>([]), [audit, setAudit] = useState<AuditEntry[]>([]), [operations, setOperations] = useState<Operation[]>([]);
  const [search, setSearch] = useState(''), [offset, setOffset] = useState(0), [loading, setLoading] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [action, setAction] = useState<Action>();
  const [revision, setRevision] = useState(0);
  useEffect(()=>{setAction(undefined)},[account.role,account.role_revision]);
  const pageSize = view === 'users' ? 50 : 100;
  const active = VIEWS.find(item => item.id === view)!;
  const ActiveIcon = active.icon;

  useEffect(() => {
    if (view === 'config' || view === 'gallery') return;
    const controller = new AbortController();
    setLoading(true); setError('');
    const timer = setTimeout(() => {
      const path = view === 'users' ? `/api/admin/users?search=${encodeURIComponent(search)}&offset=${offset}&role=${roleFilter}` : view === 'audit' ? `/api/admin/audit?offset=${offset}` : '/api/admin/operations';
      void cloudRequest<CloudAccount[] | AuditEntry[] | Operation[]>(path, undefined, { signal: controller.signal }).then(data => {
        if (view === 'users') setUsers(data as CloudAccount[]);
        else if (view === 'audit') setAudit(data as AuditEntry[]);
        else setOperations(data as Operation[]);
      }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, view === 'users' && search ? 180 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [view, search, offset, revision, roleFilter]);

  function navigate(next: View) { setView(next); setOffset(0); setNotice(''); setError(''); }
  const closeAction = useCallback(() => setAction(undefined), []);
  async function applyAction(selected: Action, data: FormData) {
    const reason = String(data.get('reason') ?? '').trim();
    if (selected.type === 'quota') {
      await cloudRequest(`/api/admin/users/${encodeURIComponent(selected.user.id)}/quota`, { delta: Number(data.get('delta')), reason });
    } else if (selected.type === 'status') {
      await cloudRequest(`/api/admin/users/${encodeURIComponent(selected.user.id)}/status`, { paused: !selected.user.paused, reason });
    } else {
      await cloudRequest('/api/admin/resolve', { id: selected.operation.id, state: selected.result, reason, ...(selected.result === 'waiting' ? { confirmed: data.get('confirmed') === 'on' } : {}) });
    }
    setNotice(text('修改已生效', 'Changes applied')); setAction(undefined); setRevision(current => current + 1);
    window.dispatchEvent(new Event('cloud-quota-changed'));
  }
  function userActions(user: CloudAccount) {
    return <div className="admin-user-actions">
      {manageRoles&&user.role!=='super_admin'&&<button type="button" className="admin-button" onClick={()=>setRoleDialog({user})}><ShieldCheck size={13}/>{user.role==='admin'?text('撤销管理员','Revoke admin'):text('设为管理员','Make admin')}</button>}
      <button type="button" className="admin-button" disabled={account.role!=='super_admin'&&user.role!=='user'} onClick={() => setAction({ type: 'quota', user })}><SlidersHorizontal size={13}/>{text('调整额度', 'Adjust allowance')}</button>
      <button type="button" className="admin-icon-button" disabled={user.role==='super_admin'||account.role!=='super_admin'&&user.role!=='user'} onClick={() => setAction({ type: 'status', user })} title={user.paused ? text('恢复使用', 'Resume') : text('暂停生成', 'Pause generation')} aria-label={user.paused ? text('恢复使用', 'Resume') : text('暂停生成', 'Pause generation')}>{user.paused ? <Play size={14}/> : <Pause size={14}/>}</button>
    </div>;
  }
  function userStatus(user: CloudAccount) { return <span className={`admin-badge${user.paused ? ' is-muted' : ' is-success'}`}><span/>{user.paused ? text('已暂停', 'Paused') : text('正常', 'Active')}</span>; }
  function empty(title: string, description: string, Icon = Users) { return <div className="admin-empty"><div><Icon size={21}/></div><strong>{title}</strong><p>{description}</p></div>; }
  function actionLabel(value: string) {
    const labels: Record<string, [string, string]> = { role: ['角色授权','Role change'], super_admin: ['超级管理员变更','Super administrator change'], 'role-migration':['角色迁移','Role migration'], config: ['修改配置', 'Configuration'], quota: ['调整额度', 'Allowance'], paused: ['账号状态', 'Account status'], resolve: ['任务核查', 'Task review'], admin: ['管理员授权', 'Administrator access'], reserve: ['预占额度', 'Reservation'], settle: ['任务结算', 'Settlement'], 'connection-test': ['连接检测', 'Connection check'] };
    return labels[value]?.[language === 'zh' ? 0 : 1] ?? value;
  }
  function formatValue(value: string) { try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; } }
  const reviewing = operations.filter(operation => operation.state === 'review');

  return <main className={`cloud-admin${view==='gallery'?' cloud-admin--gallery':''}`}>
    <aside className="admin-rail" aria-label={text('管理导航', 'Administration navigation')}>
      <div className="admin-rail-heading"><div><ShieldCheck size={18}/></div><span><strong>{text('管理中心', 'Administration')}</strong><small>Dreamatic · Art</small></span></div>
      <nav>{visibleViews.map(item => <button type="button" key={item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><item.icon size={16}/><span>{text(item.zh, item.en)}</span><ChevronRight size={13}/></button>)}</nav>
      <div className="admin-rail-footer"><ShieldCheck size={14}/><span>{text('仅管理员可访问', 'Administrator access only')}</span></div>
    </aside>
    <div className="admin-main"><div className="admin-page">
      <header className="admin-page-heading"><div><h1>{text(active.zh, active.en)}</h1><p>{DESCRIPTIONS[view][language === 'zh' ? 0 : 1]}</p></div>
        {view !== 'config' && view !== 'gallery' && <button type="button" className="admin-icon-button" disabled={loading} onClick={() => setRevision(current => current + 1)} aria-label={text('刷新', 'Refresh')} title={text('刷新', 'Refresh')}><RefreshCw size={16} className={loading ? 'admin-spin' : ''}/></button>}
      </header>
      {view === 'gallery' && <GalleryManager/>}
      {configure&&<div className="admin-view" hidden={view !== 'config'}><AdminModelSettings onDirtyChange={onDirtyChange}/></div>}
      {view !== 'config' && view !== 'gallery' && <div className="admin-view">
        {notice && <p className="admin-notice is-success" role="status"><CheckCircle2 size={15}/>{notice}<button type="button" onClick={() => setNotice('')} aria-label={text('关闭提示', 'Dismiss notice')}><X size={14}/></button></p>}
        {error && <p className="admin-notice is-error" role="alert">{error}<button type="button" onClick={() => setRevision(current => current + 1)}>{text('重试', 'Retry')}</button></p>}
        <section className="admin-panel" aria-busy={loading}>
          <div className="admin-panel-heading"><span className="admin-panel-title"><ActiveIcon size={16}/><h2>{view === 'users' ? text('用户与生成额度', 'Users & generation allowances') : view === 'recovery' ? text('运行与核查', 'Operations & review') : text('操作记录', 'Activity log')}</h2></span>
            <span className="admin-panel-meta">{view === 'users' ? text(`本页 ${users.length} 位用户`, `${users.length} users on this page`) : view === 'recovery' ? text(`${reviewing.length} 项待核查`, `${reviewing.length} awaiting review`) : text('最近的系统变更', 'Recent system changes')}</span>
          </div>
          {view === 'users' && <>
            <div className="admin-panel-tools"><label className="admin-search"><Search size={15}/><input type="search" aria-label={text('搜索用户', 'Search users')} placeholder={text('搜索邮箱或昵称', 'Search by email or name')} value={search} onChange={event => { setSearch(event.target.value); setOffset(0); }}/></label><select className="admin-role-filter" aria-label={text('筛选角色','Filter role')} value={roleFilter} onChange={e=>{setRoleFilter(e.target.value);setOffset(0)}}><option value="">{text('全部角色','All roles')}</option>{['user','admin','super_admin'].map(role=><option key={role} value={role}>{roleName(role,language)}</option>)}</select>{manageRoles&&<button className="admin-button" onClick={()=>setRoleDialog({})}><ShieldCheck size={14}/>{text('添加管理员','Add administrator')}</button>}</div>
            <div className="admin-panel-scroll">
              {loading && users.length === 0 ? <div className="admin-loading"><LoaderCircle size={18} className="admin-spin"/>{text('正在读取用户', 'Loading users')}</div> : users.length === 0 ? empty(text('没有匹配的用户', 'No matching users'), text('尝试使用其他邮箱或昵称搜索。', 'Try another email address or name.')) : <>
                <table className="admin-users-table"><thead><tr><th>{text('用户', 'User')}</th>{[text('总额度', 'Total'), text('已使用', 'Used'), text('预占', 'Reserved'), text('可用', 'Available')].map(label => <th className="admin-number-cell" key={label}>{label}</th>)}<th>{text('状态', 'Status')}</th><th className="admin-actions-heading">{text('操作', 'Actions')}</th></tr></thead>
                  <tbody>{users.map(user => <tr key={user.id}><td><div className="admin-user"><span className="admin-avatar" aria-hidden="true">{(user.name || user.email).slice(0, 1).toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small><span className="admin-user-role">{roleName(user.role,language)}</span></span></div></td><td className="admin-number-cell">{user.quota_limit}</td><td className="admin-number-cell">{user.quota_used}</td><td className="admin-number-cell">{user.quota_reserved}</td><td className="admin-number-cell"><strong className="admin-available">{user.quota_available}</strong></td><td>{userStatus(user)}</td><td>{userActions(user)}</td></tr>)}</tbody>
                </table>
                <div className="admin-user-cards">{users.map(user => <article key={user.id}><header><div className="admin-user"><span className="admin-avatar" aria-hidden="true">{(user.name || user.email).slice(0, 1).toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small><span className="admin-user-role">{roleName(user.role,language)}</span></span></div>{userStatus(user)}</header><dl>{[[text('总额度', 'Total'), user.quota_limit], [text('已使用', 'Used'), user.quota_used], [text('预占', 'Reserved'), user.quota_reserved], [text('可用', 'Available'), user.quota_available]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{userActions(user)}</article>)}</div>
              </>}
            </div>
            <div className="admin-panel-note"><CircleHelp size={14}/><span>{text('成功生成后扣除次数；失败返还。不确定任务保留预占，核查后结算。', 'Successful generations consume one use. Failures return it; uncertain operations remain reserved until reviewed.')}</span></div>
          </>}
          {view === 'recovery' && <div className="admin-panel-scroll admin-operation-list">
            {loading && !operations.length ? <div className="admin-loading"><LoaderCircle size={18} className="admin-spin"/>{text('正在读取任务', 'Loading operations')}</div> : operations.length === 0 ? empty(text('暂无待核查任务', 'Nothing needs review'), text('运行中的任务及需要核查的预占会显示在这里。', 'Active operations and reservations needing review appear here.'), CheckCircle2) : operations.map(operation => <article className="admin-operation" key={operation.id}>
              <header><span className="admin-operation-icon"><Clock3 size={17}/></span><div><strong>{operation.kind === 'session' ? text('方案生成', 'Design generation') : operation.kind === 'solution' ? text('方案编辑', 'Solution edit') : text('素材编辑', 'Media edit')}</strong><small>{new Date(operation.updated).toLocaleString()}</small></div><span className={`admin-badge${operation.state === 'review' ? ' is-warning' : ' is-muted'}`}>{operation.state === 'review' ? text('待核查', 'Needs review') : operation.state === 'waiting' ? operation.images ? text('可继续补图', 'Ready to resume images') : text('等待补充', 'Waiting for input') : text('运行中', 'Running')}</span></header>
              <details><summary>{text('任务详情', 'Operation details')}<ChevronDown size={13}/></summary><dl>{[[text('任务 ID', 'Operation ID'), operation.id], [text('用户 ID', 'User ID'), operation.user_id], [text('项目 ID', 'Project ID'), operation.project]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></details>
              {operation.images && <p>{text(`已保存 ${operation.images.saved} 张图片，缺少 ${operation.images.missing} 张。继续时保留原额度预占，只补缺失图片。`, `${operation.images.saved} images saved; ${operation.images.missing} missing. Resume retains the reservation and generates only missing images.`)}</p>}
              {operation.state === 'waiting' && operation.images && <p>{text('请返回原项目，点击继续工作流。', 'Return to the original project and continue the workflow.')}</p>}
              {operation.state === 'review' && <footer><p>{text('请先核实已保存成果与供应商任务记录。', 'Check saved results and provider records before resolving.')}</p><div>{operation.images && <button type="button" className="admin-button primary" onClick={() => setAction({ type: 'resolve', operation, result: 'waiting' })}><Play size={14}/>{text('允许继续补图', 'Allow image resume')}</button>}<button type="button" className="admin-button" onClick={() => setAction({ type: 'resolve', operation, result: 'failed' })}><ArrowDown size={14}/>{text('失败返还', 'Confirm failure')}</button><button type="button" className="admin-button primary" onClick={() => setAction({ type: 'resolve', operation, result: 'succeeded' })}><Check size={14}/>{text('成功扣次', 'Confirm success')}</button></div></footer>}
            </article>)}
          </div>}
          {view === 'audit' && <div className="admin-panel-scroll admin-audit-scroll">
            {loading && !audit.length ? <div className="admin-loading"><LoaderCircle size={18} className="admin-spin"/>{text('正在读取记录', 'Loading activity')}</div> : audit.length === 0 ? empty(text('暂无操作记录', 'No activity yet'), text('配置、额度与账号状态的变更将记录在这里。', 'Configuration, allowance and account changes will appear here.'), ClipboardList) : <table className="admin-audit-table"><thead><tr>{[text('时间与操作人', 'Time & actor'), text('操作', 'Action'), text('目标与变更', 'Target & changes'), text('原因', 'Reason')].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{audit.map(entry => <tr key={entry.id}><td><time>{new Date(entry.at).toLocaleString()}</time><small title={entry.actor}>{entry.actor === 'operator' ? text('运维操作', 'Operator') : entry.actor === 'system' ? text('系统', 'System') : entry.actor.slice(0, 8)}</small></td><td><span className="admin-audit-action">{actionLabel(entry.action)}</span></td><td><span className="admin-audit-target" title={entry.target}>{entry.target}</span><details><summary>{text('查看变更', 'View changes')}<ChevronDown size={12}/></summary><div className="admin-audit-values"><div><small>{text('变更前', 'Before')}</small><pre>{formatValue(entry.before_value)}</pre></div><div><small>{text('变更后', 'After')}</small><pre>{formatValue(entry.after_value)}</pre></div></div></details></td><td className="admin-audit-reason">{entry.reason}</td></tr>)}</tbody></table>}
          </div>}
          {['users', 'audit'].includes(view) && <footer className="admin-pagination"><span>{text(`第 ${Math.floor(offset / pageSize) + 1} 页`, `Page ${Math.floor(offset / pageSize) + 1}`)}</span><div><button type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}><ChevronLeft size={14}/>{text('上一页', 'Previous')}</button><button type="button" disabled={loading || (view === 'users' ? users.length : audit.length) < pageSize} onClick={() => setOffset(offset + pageSize)}>{text('下一页', 'Next')}<ChevronRight size={14}/></button></div></footer>}
        </section>
      </div>}
    </div></div>
    {roleDialog&&manageRoles&&<AdminRoleDialog user={roleDialog.user} onClose={()=>{setRoleDialog(undefined);setRevision(n=>n+1)}} onApplied={()=>{setRoleDialog(undefined);setNotice(text('角色权限已更新','Role updated'));setRevision(n=>n+1);window.dispatchEvent(new Event('cloud-permissions-changed'));}}/>}
    {action && <AdminActionDialog action={action} onClose={closeAction} onApply={applyAction}/>}
  </main>;
}


function AdminActionDialog({ action, onClose, onApply }: { action: Action; onClose: () => void; onApply: (action: Action, data: FormData) => Promise<void> }) {
  const { language } = useI18n(), text = (zh: string, en: string) => language === 'zh' ? zh : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const title = action.type === 'quota' ? text('调整生成额度', 'Adjust generation allowance') : action.type === 'status' ? action.user.paused ? text('恢复账号使用', 'Resume account access') : text('暂停新增生成', 'Pause new generation') : action.result === 'waiting' ? text('核查后允许继续补图', 'Allow image resume after review') : action.result === 'succeeded' ? text('确认成功并扣次', 'Confirm successful generation') : text('确认失败并返还', 'Confirm failure and return allowance');
  useEffect(() => { const element = dialog.current!; element.showModal(); element.querySelector<HTMLInputElement>('input, textarea')?.focus(); return () => { if (element.open) element.close(); }; }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    if (action.type === 'quota' && (!Number.isSafeInteger(Number(data.get('delta'))) || Number(data.get('delta')) === 0)) { setError(text('请输入非零整数。', 'Enter a nonzero whole number.')); return; }
    setBusy(true); setError('');
    try { await onApply(action, data); } catch (reason) { setError((reason as Error).message); setBusy(false); }
  }
  return <dialog ref={dialog} className="admin-action-dialog" aria-labelledby="admin-action-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} onClick={event => { const rect = dialog.current!.getBoundingClientRect(); if (event.target === event.currentTarget && !busy && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) onClose(); }}>
    <header><div className="settings-icon">{action.type === 'quota' ? <SlidersHorizontal size={17}/> : action.type === 'status' ? <Users size={17}/> : <Clock3 size={17}/>}</div><h2 id="admin-action-title">{title}</h2><button type="button" disabled={busy} aria-label={text('关闭', 'Close')} onClick={onClose}><X size={17}/></button></header>
    <form onSubmit={event => void submit(event)}>
      <div className="admin-action-body">
        {action.type !== 'resolve' ? <div className="admin-action-user"><strong>{action.user.name}</strong><span>{action.user.email}</span><code>{action.user.id}</code></div> : <div className="admin-action-user"><strong>{text('待核查任务', 'Operation awaiting review')}</strong><code>{action.operation.id}</code></div>}
        {action.type === 'quota' ? <><div className="admin-action-balance"><span>{text('当前总额度', 'Current total')}<strong>{action.user.quota_limit}</strong></span><span>{text('已使用', 'Used')}<strong>{action.user.quota_used}</strong></span><span>{text('预占', 'Reserved')}<strong>{action.user.quota_reserved}</strong></span></div><label>{text('增加或减少次数', 'Uses to add or remove')}<input name="delta" aria-label={text('增加或减少次数', 'Uses to add or remove')} type="number" step="1" defaultValue="3" required disabled={busy}/><small>{text('正数增加，负数减少；不能低于已使用与预占之和。', 'Use a positive number to add or a negative number to remove. Committed uses cannot be removed.')}</small></label></>
          : <p className="admin-action-explanation">{action.type === 'status' ? action.user.paused ? text('恢复后，用户可在可用额度内继续生成。', 'The user can generate again within their available allowance.') : text('暂停后禁止发起新生成，已接受的任务继续结算。', 'Pausing blocks new generation. Already accepted operations continue to settle.') : text('核实供应商记录与已保存成果后，再确认结算。本次操作会记录审计。', 'Verify provider records and saved results before resolving. This action will be recorded in the audit history.')}</p>}
        {action.type === 'resolve' && action.result === 'waiting' && <label className="admin-recovery-confirmation"><input name="confirmed" type="checkbox" required disabled={busy}/><span>{text('我已核查供应商记录，确认原请求已结束且无可取回的缺失图片；允许继续补图，供应商可能再次计费。本操作保留原预占，不立即调用模型。', 'I verified provider records: the original requests have ended and missing images cannot be recovered. Further provider charges may apply. This keeps the reservation and does not generate immediately.')}</span></label>}
        <label>{text('操作原因', 'Reason')}<textarea name="reason" aria-label={text('操作原因', 'Reason')} rows={3} required maxLength={500} disabled={busy} placeholder={text('填写调整或核查依据，便于后续追踪。', 'Add a reason or review evidence for the audit history.')}/></label>
        {error && <p className="admin-notice is-error" role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="admin-button" disabled={busy} onClick={onClose}>{text('取消', 'Cancel')}</button><button type="submit" className="admin-button primary" disabled={busy}>{busy ? <LoaderCircle size={14} className="admin-spin"/> : <Check size={14}/>}<span>{busy ? text('正在应用', 'Applying…') : text('应用更改', 'Apply')}</span></button></footer>
    </form>
  </dialog>;
}
