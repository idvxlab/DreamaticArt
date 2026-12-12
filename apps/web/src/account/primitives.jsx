import React,{useEffect,useId,useRef,useState} from 'react';
import {X,UserRound} from 'lucide-react';
import {request,useAuth} from './AuthSession';
const messages={
 SUPER_ADMIN_PROTECTED:['超级管理员账号受到保护，请先通过运维流程转移身份。','This super administrator account is protected. Transfer the role through the operator procedure first.'],ROLE_PROTECTION_UNAVAILABLE:['暂时无法核验账号保护状态，请稍后重试。','Account protection cannot be verified right now. Please try again later.'],
 INVALID_AVATAR:['请选择不超过 2 MB 的 JPG、PNG 或 WebP 图片（最多 1600 万像素）。','Choose a JPG, PNG or WebP image up to 2 MB and 16 megapixels.'],INVALID_SECURITY_CODE:['验证码错误、过期或失效，请重新发送；最多尝试 5 次。','Code is incorrect, expired or invalid. Request another code; at most 5 attempts.'],EMAIL_UNCHANGED:['新邮箱不能与当前邮箱相同。','Choose a different email address.'],CONFIRMATION_REQUIRED:['请输入当前邮箱以确认删除账号。','Enter your current email to confirm deletion.'],
 INVALID_EMAIL:['请输入有效邮箱。','Enter a valid email.'],INVALID_PASSWORD:['密码需要 12–128 个字符。','Use 12–128 characters.'],INVALID_NAME:['昵称需要 1–60 个字符。','Use a name of 1–60 characters.'],
 INVALID_BIO:['简介不能超过 160 个字符。','Keep your bio within 160 characters.'],INVALID_WEBSITE:['请输入有效的 http 或 https 网站地址。','Enter a valid http or https website address.'],INVALID_PROFILE:['资料格式不正确，请检查后重试。','Check your profile fields and try again.'],
 INVALID_CODE:['验证码错误、过期或尝试次数过多，请重新发送。','Code incorrect, expired or locked. Request a new code.'],EMAIL_NOT_VERIFIED:['注册验证已失效，请重新验证邮箱。','Registration verification expired. Verify your email again.'],INVALID_RESET:['重置验证已失效，请重新验证邮箱。','Reset verification expired. Verify your email again.'],
 ACCOUNT_EXISTS:['此邮箱已注册，请登录。','This email is registered. Please sign in.'],INVALID_CREDENTIALS:['邮箱或密码错误。','Incorrect email or password.'],RATE_LIMITED:['操作过于频繁，请稍后重试。','Too many attempts. Please try again later.'],
 INCORRECT_CURRENT_PASSWORD:['当前密码不正确，请重新输入。','Your current password is incorrect. Try again.'],PASSWORD_UNCHANGED:['新密码不能与当前密码相同。','Choose a different new password.'],PASSWORD_CHANGED:['密码已在其他请求中修改，请重新登录。','Your password changed elsewhere. Sign in again.'],PASSWORD_MISMATCH:['两次输入的新密码不一致。','The new passwords do not match.'],
 CODE_SUPERSEDED:['验证码已更新，请使用最新邮件或重新发送。','Use the latest code or request another.'],ORIGIN_DENIED:['认证请求来源不匹配，请联系管理员。','Authentication origin mismatch. Contact the administrator.'],HTTPS_REQUIRED:['请通过 HTTPS 网站登录。','Please sign in over HTTPS.'],EMAIL_UNAVAILABLE:['邮件服务暂不可用，请稍后重试。','Email is unavailable. Please try later.'],
 UNAUTHENTICATED:['登录已过期，请重新登录。','Your session expired. Sign in again.'],
};
export const words=language=>(zh,en)=>language==='en'?en:zh;
export function errorText(error,language){return messages[error.message]?.[language==='en'?1:0]||words(language)('请求失败，请检查网络后重试。','Request failed. Check your connection and retry.')}
export function Avatar({name,url,large=false}){
 const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[url]);
 const first=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(name?.trim()||'')[Symbol.iterator]().next().value?.segment;
 const initial=first?.toLocaleUpperCase();
 return <span className={`account-avatar${large?' large':''}`} aria-hidden="true">{url&&!failed?<img src={url} alt="" onError={()=>setFailed(true)}/>:initial||<UserRound size={16}/>}</span>;
}
export function Modal({title,language,opener,onClose,busy,children,className=''}){
 const dialog=useRef(null),titleId=useId(),closeRef=useRef(onClose);closeRef.current=onClose;
 useEffect(()=>{
  const element=dialog.current;element.showModal();
  return()=>{element.close();opener.current?.focus()};
 },[opener]);
 const t=words(language);
 return <dialog ref={dialog} className={`auth-dialog ${className}`} aria-labelledby={titleId}
  onCancel={e=>{e.preventDefault();if(!busy)closeRef.current()}}
  onClick={e=>{if(e.target===dialog.current&&!busy)closeRef.current()}}>
  <button className="auth-close circle-button" disabled={busy} onClick={onClose} aria-label={t('关闭','Close')}><X size={18}/></button>
  <h2 id={titleId}>{title}</h2>{children}
 </dialog>;
}
// Each panel owns its in-flight request. Unmount and identity changes cannot apply old responses.
export function useTask(language,onUnauthorized){
 const {epoch,isCurrent}=useAuth(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const active=useRef(true),controller=useRef(null),locked=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort()}},[]);
 const run=async work=>{
  if(locked.current)return;
  locked.current=true;setBusy(true);setError('');controller.current=new AbortController();
  const api=async(route,body,options)=>{
   const data=await request(route,body,{...options,signal:controller.current.signal});
   if(!active.current||!isCurrent(epoch))throw new DOMException('Cancelled','AbortError');return data;
  };
  try{await work(api)}catch(e){
   if(!active.current||!isCurrent(epoch)||e.name==='AbortError')return;
   if(e.status===401&&onUnauthorized){onUnauthorized(epoch);return}
   setError(errorText(e,language));return e;
  }finally{locked.current=false;if(active.current)setBusy(false)}
 };
 return {busy,error,setError,run};
}
export function Feedback({error,notice}){return <>{error&&<p className="auth-error" role="alert">{error}</p>}{notice&&<p className="auth-notice" role="status">{notice}</p>}</>}
