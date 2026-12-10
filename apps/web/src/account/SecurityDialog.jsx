import React,{useEffect,useRef,useState} from 'react';
import {LockKeyhole,Mail,Trash2} from 'lucide-react';
import {useAuth} from './AuthSession';
import {Modal,Feedback,useTask,words} from './primitives';

export function SecurityDialog({language,opener,onClose,onUnauthorized,onChanged}){
 const {user,epoch}=useAuth(),t=words(language),task=useTask(language,onUnauthorized);
 const [mode,setMode]=useState('password'),[currentPassword,setCurrent]=useState(''),[newPassword,setNew]=useState(''),[confirmation,setConfirmation]=useState(''),[newEmail,setEmail]=useState(''),[code,setCode]=useState(''),[newCode,setNewCode]=useState(''),[deleteConfirmation,setDeleteConfirmation]=useState(''),[sent,setSent]=useState(false),[notice,setNotice]=useState(''),[deadline,setDeadline]=useState(0),[now,setNow]=useState(Date.now());
 const cooldowns=useRef(new Map()),cooldown=Math.max(0,Math.ceil(((cooldowns.current.get(user.email)||0)-now)/1000));
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[]);
 const invalidate=()=>{setSent(false);setCode('');setNewCode('');setDeadline(0);setNotice('');task.setError('')};
 const switchMode=value=>{invalidate();setMode(value);setCurrent('');setNew('');setConfirmation('');setEmail('');setDeleteConfirmation('')};
 const expired=sent&&deadline<=now;
 const run=async work=>{const error=await task.run(work);if(error?.retryAfter){cooldowns.current.set(user.email,Date.now()+error.retryAfter*1000);setNow(Date.now())}};
 const send=()=>run(async api=>{
  const data=await api('security/send',{purpose:mode,currentPassword,...(mode==='email'?{newEmail}:{})});
  setSent(true);setCode('');setNewCode('');setDeadline(Date.now()+data.expiresIn*1000);cooldowns.current.set(user.email,Date.now()+data.retryAfter*1000);setNow(Date.now());
  setNotice(mode==='email'?t('验证码已分别发送至原邮箱和新邮箱，5 分钟内有效。','Codes sent to your current and new email. Valid for 5 minutes.'):t('验证码已发送至当前邮箱，5 分钟内有效。','A code was sent to your current email. Valid for 5 minutes.'));
 });
 const submit=e=>{e.preventDefault();setNotice('');run(async api=>{
  if(mode==='password'){
   if(newPassword!==confirmation)throw new Error('PASSWORD_MISMATCH');
   if(newPassword===currentPassword)throw new Error('PASSWORD_UNCHANGED');
  }
  const route=mode==='password'?'password/change':mode==='email'?'email/change':'account';
  const body={currentPassword,code,...(mode==='password'?{newPassword}:mode==='email'?{newEmail,newCode}:{confirmation:deleteConfirmation})};
  const data=await api(route,body,{method:mode==='delete'?'DELETE':'POST'});
  setCurrent('');setNew('');setConfirmation('');setCode('');setNewCode('');
  if(data.reauthenticate||data.deleted)onChanged(epoch,mode);
 })};
 const disabled=task.busy;
 return <Modal title={t('账号安全','Account security')} language={language} opener={opener} onClose={onClose} busy={disabled} className="account-dialog">
  <div className="security-tabs" aria-label={t('安全操作','Security actions')}>{[['password',LockKeyhole,t('修改密码','Password')],['email',Mail,t('修改邮箱','Email')],['delete',Trash2,t('删除账号','Delete account')]].map(([value,Icon,label])=><button type="button" key={value} disabled={disabled} aria-pressed={mode===value} onClick={()=>switchMode(value)}><Icon size={15}/>{label}</button>)}</div>
  <div className={`security-note${mode==='delete'?' danger-note':''}`}><LockKeyhole size={18}/><p>{mode==='delete'?t('删除将永久移除账号、个人资料和头像，并退出所有设备。历史公开作品及署名保留，不会自动删除。既有私密备份由管理员按备份策略管理。','Deletion permanently removes your account, profile and avatar, and signs out all devices. Published work and credits remain. Existing private backups are managed under the administrator’s backup policy.'):t('验证当前密码和邮箱后才可操作，成功后所有设备都需要重新登录。','Verify your current password and email first. All devices must sign in again afterward.')}</p></div>
  <form onSubmit={submit} aria-busy={disabled}>
   <p className="account-email">{t('当前邮箱：','Current email: ')}{user.email}</p>
   <label>{t('当前密码','Current password')}<input type="password" autoComplete="current-password" value={currentPassword} onChange={e=>setCurrent(e.target.value)} required maxLength={128} disabled={disabled}/></label>
   {mode==='email'&&<label>{t('新邮箱地址','New email address')}<input type="email" autoComplete="email" value={newEmail} onChange={e=>{setEmail(e.target.value);invalidate()}} required maxLength={254} disabled={disabled}/></label>}
   <button type="button" className="button secondary security-send" disabled={disabled||!currentPassword||(mode==='email'&&!newEmail)||cooldown>0} onClick={send}>{cooldown?`${cooldown}s`:sent?t('重新发送验证码','Resend code'):t('发送安全验证码','Send security code')}</button>
   {sent&&<><label>{mode==='email'?t('原邮箱验证码','Current email code'):t('邮箱验证码','Email code')}<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)} required disabled={disabled}/></label>{mode==='email'&&<label>{t('新邮箱验证码','New email code')}<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={newCode} onChange={e=>setNewCode(e.target.value)} required disabled={disabled}/></label>}</>}
   {mode==='password'&&<><label>{t('新密码','New password')}<input type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNew(e.target.value)} required minLength={12} maxLength={128} disabled={disabled}/></label><small>{t('使用 12–128 个字符，并与当前密码不同。','Use 12–128 characters, different from your current password.')}</small><label>{t('确认新密码','Confirm new password')}<input type="password" autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)} required minLength={12} maxLength={128} disabled={disabled}/></label></>}
   {mode==='delete'&&<label>{t('输入当前邮箱以确认删除','Enter your current email to confirm deletion')}<input type="email" value={deleteConfirmation} onChange={e=>setDeleteConfirmation(e.target.value)} required disabled={disabled} autoComplete="off"/></label>}
   <Feedback error={task.error||(expired?t('验证码已过期，请重新发送。','The code expired. Request another.'):null)} notice={notice}/>
   <div className="account-form-actions"><button type="button" className="button secondary" disabled={disabled} onClick={onClose}>{t('取消','Cancel')}</button><button className={`button ${mode==='delete'?'danger-button':'primary'}`} disabled={disabled||!sent||expired||(mode==='delete'&&deleteConfirmation!==user.email)}>{disabled?t('处理中…','Updating…'):mode==='password'?t('修改密码','Change password'):mode==='email'?t('确认修改邮箱','Change email'):t('永久删除账号','Permanently delete account')}</button></div>
  </form>
 </Modal>;
}
