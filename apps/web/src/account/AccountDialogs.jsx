import React,{useEffect,useState} from 'react';
import {Check} from 'lucide-react';
import {useAuth,request} from './AuthSession';
import {Avatar,Modal,Feedback,useTask,words,errorText} from './primitives';

export function ProfileDialog({language,opener,onClose,onUnauthorized}){
 const {user,epoch,update,isCurrent}=useAuth(),t=words(language);
 const [fields,setFields]=useState(null),[baseline,setBaseline]=useState(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[retry,setRetry]=useState(0),[notice,setNotice]=useState('');
 const task=useTask(language,onUnauthorized);
 const [avatarNotice,setAvatarNotice]=useState('');
 const avatarTask=useTask(language,onUnauthorized);
 const upload=e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;avatarTask.run(async api=>{
  if(file.size>2*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('INVALID_AVATAR');
  const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});
  const data=await api('avatar',{image});if(update(data,epoch))setAvatarNotice(t('头像已更新。','Avatar updated.'));
 })};
 useEffect(()=>{
  let live=true;const controller=new AbortController();setLoading(true);setLoadError('');
  request('me',undefined,{signal:controller.signal}).then(data=>{
   if(!live||!isCurrent(epoch))return;
   update(data,epoch);const value={name:data.user.name,bio:data.user.bio||'',website:data.user.website||''};setFields(value);setBaseline(value);
  }).catch(e=>{if(!live||e.name==='AbortError'||!isCurrent(epoch))return;if(e.status===401)onUnauthorized(epoch);else setLoadError(errorText(e,language))}).finally(()=>{if(live)setLoading(false)});
  return()=>{live=false;controller.abort()};
 },[epoch,retry,update,isCurrent]);
 const dirty=fields&&baseline&&Object.keys(fields).some(key=>fields[key].trim()!==baseline[key]);
 const set=(key,value)=>{setFields(current=>({...current,[key]:value}));setNotice('');task.setError('')};
 const save=e=>{e.preventDefault();if(!dirty)return;task.run(async api=>{
  const data=await api('profile',fields,{method:'PATCH'});
  if(!update(data,epoch))return;
  const value={name:data.user.name,bio:data.user.bio,website:data.user.website};setFields(value);setBaseline(value);setNotice(t('个人资料已保存。','Profile saved.'));
 })};
 return <Modal title={t('个人资料','Personal profile')} language={language} opener={opener} onClose={onClose} busy={task.busy||avatarTask.busy} className="account-dialog">
  <p className="auth-note">{t('让大家更好地认识你。','A little more about you.')}</p>
  {loading?<p role="status" className="auth-note">{t('正在加载资料…','Loading your profile…')}</p>:loadError?<><Feedback error={loadError}/><button className="button primary" onClick={()=>setRetry(v=>v+1)}>{t('重试','Retry')}</button></>:fields&&<>
   <div className="profile-identity"><Avatar name={fields.name} url={user.avatarUrl} large/><div><span className="account-email">{user.email}</span><span className="account-verified"><Check size={12}/>{t('邮箱已验证','Email verified')}</span>{user.emailVerifiedAt&&<time dateTime={user.emailVerifiedAt}>{t('验证于','Verified on')} {new Date(user.emailVerifiedAt).toLocaleDateString(language==='en'?'en-US':'zh-CN')}</time>}</div></div>
   <div className="avatar-actions"><label className="avatar-upload button secondary">{avatarTask.busy?t('正在上传…','Uploading…'):t('上传头像','Upload avatar')}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} disabled={task.busy||avatarTask.busy}/></label>{user.avatarUrl&&<button type="button" className="auth-text" disabled={task.busy||avatarTask.busy} onClick={()=>avatarTask.run(async api=>{const data=await api('avatar',{}, {method:'DELETE'});if(update(data,epoch))setAvatarNotice(t('头像已移除。','Avatar removed.'))})}>{t('移除头像','Remove avatar')}</button>}<small>{t('JPG、PNG 或 WebP，最大 2 MB，自动裁剪为方形。','JPG, PNG or WebP, up to 2 MB. Cropped to a square.')}</small><Feedback error={avatarTask.error} notice={avatarNotice}/></div>
   <form onSubmit={save} aria-busy={task.busy||avatarTask.busy}>
    <label>{t('昵称','Name')}<input value={fields.name} onChange={e=>set('name',e.target.value)} autoComplete="nickname" required maxLength={60} disabled={task.busy||avatarTask.busy}/></label>
    <label>{t('简介','Bio')}<textarea value={fields.bio} onChange={e=>set('bio',e.target.value)} maxLength={160} rows={3} disabled={task.busy||avatarTask.busy}/><small>{fields.bio.length} / 160</small></label>
    <label>{t('个人网站','Website')}<input type="url" value={fields.website} onChange={e=>set('website',e.target.value)} maxLength={2048} placeholder="https://" disabled={task.busy||avatarTask.busy}/></label>
    <Feedback error={task.error} notice={notice}/>
    <div className="account-form-actions"><button type="button" className="button secondary" disabled={task.busy||avatarTask.busy} onClick={onClose}>{t('取消','Cancel')}</button><button className="button primary" disabled={!dirty||!fields.name.trim()||task.busy||avatarTask.busy}>{task.busy?t('正在保存…','Saving…'):t('保存修改','Save changes')}</button></div>
   </form></>}
 </Modal>;
}
