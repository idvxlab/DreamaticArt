import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { cloudRequest } from '../cloud-api';
import type { CloudAccount } from '../cloud-client';
import { roleName } from '../admin-permissions';
import { useI18n } from '../i18n';

export function AdminRoleDialog({ user, onClose, onApplied }: { user?: CloudAccount; onClose:()=>void; onApplied:()=>void }) {
  const {language}=useI18n(),text=(zh:string,en:string)=>language==='zh'?zh:en;
  const ref=useRef<HTMLDialogElement>(null),focus=useRef(document.activeElement as HTMLElement|null);
  const [target,setTarget]=useState(user),[email,setEmail]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [key,setKey]=useState(()=>crypto.randomUUID());
  const nextRole=target?.role==='admin'?'user':'admin';
  const title=target?.role==='admin'?text('撤销管理员','Revoke administrator'):text('设置管理员','Grant administrator access');
  useEffect(()=>{ref.current?.showModal();return()=>focus.current?.focus()},[]);
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy)return;setBusy(true);setError('');
    try {
      if(!target) {const found=await cloudRequest<CloudAccount>('/api/admin/accounts/lookup?email='+encodeURIComponent(email.trim()));setTarget(found);setKey(crypto.randomUUID());}
      else {await cloudRequest(`/api/admin/users/${encodeURIComponent(target.id)}/role`,{role:nextRole,revision:target.role_revision,reason},{headers:{'Idempotency-Key':key}});onApplied();}
    } catch(e) {setError((e as Error).message);} finally{setBusy(false);}
  }
  return <dialog ref={ref} className="admin-action-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <header><ShieldCheck size={20}/><h2>{title}</h2><button disabled={busy} onClick={onClose} aria-label={text('关闭','Close')}><X size={17}/></button></header>
    <form onSubmit={e=>void submit(e)}><div className="admin-action-body">
      {target?<><div className="admin-action-user"><strong>{target.name}</strong><span>{target.email}</span><code>{target.id}</code></div>
        <p className="admin-role-change">{roleName(target.role,language)} <span aria-hidden="true">→</span> {target.role==='super_admin'?roleName('super_admin',language):roleName(nextRole,language)}</p>
        <p className="admin-action-explanation">{target.role==='super_admin'?text('超级管理员不能通过此界面修改。','The super administrator cannot be changed here.'):nextRole==='admin'?text('可管理 Gallery、普通用户额度及任务核查；不能修改系统配置或授权其他管理员。生成额度保持不变。','Can manage Gallery, ordinary-user allowances and task recovery. Cannot configure the system or grant roles. Generation allowance stays unchanged.'):text('撤销后，后续管理请求立即失去权限。账号仍可使用自己的工作区，额度保持不变。','Subsequent management requests will be denied. The account retains its own workspace and generation allowance.')}</p>
        {target.role!=='super_admin'&&<label>{text('操作原因','Reason')}<textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
      </>:<><label>{text('已注册并验证的账号邮箱','Registered and verified email')}<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="off"/></label><p className="admin-action-explanation">{text('查找只读取账号信息，不会创建账号或更改权限。','Lookup reads account information without creating an account or changing access.')}</p></>}
      {error&&<p className="admin-notice is-error" role="alert">{error}</p>}
    </div><footer>{target&&!user&&<button className="admin-button" type="button" disabled={busy} onClick={()=>{setTarget(undefined);setReason('');setError('')}}>{text('重新查找','Find another')}</button>}<button className="admin-button" type="button" disabled={busy} onClick={onClose}>{text('取消','Cancel')}</button><button className="admin-button primary" type="submit" disabled={busy||!!target&&(target.role==='super_admin'||!reason.trim())}>{busy?text('处理中…','Processing…'):target?title:text('查找账号','Find account')}</button></footer></form>
  </dialog>;
}
