import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowUpRight, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { LanguageToggle, useI18n } from '../i18n';

export function CloudLogin({loading,error,ready,onSubmit}:{loading:boolean;error:string;ready:boolean;onSubmit:(event:FormEvent<HTMLFormElement>)=>Promise<void>}){
 const {language}=useI18n(),text=(zh:string,en:string)=>language==='zh'?zh:en;
 const [visible,setVisible]=useState(false);
 return <div className="studio-signin">
  <header className="studio-signin-header"><a className="studio-signin-brand" href="/" aria-label={text('DreamaticArt 首页','DreamaticArt home')}><img src={`${import.meta.env.BASE_URL}dreamatic-logo.svg`} alt=""/><strong>Dreamatic<span>Art</span></strong></a><LanguageToggle/></header>
  <main className="studio-signin-main"><section className="studio-signin-card" aria-labelledby="studio-signin-title">
   <div className="studio-signin-symbol"><LockKeyhole size={21} strokeWidth={1.5}/></div>
   <h1 id="studio-signin-title">{text('登录云端工作台','Sign in to your cloud studio')}</h1>
   <p className="studio-signin-intro">{text('欢迎回来，继续你的设计。','Welcome back. Pick up where inspiration left off.')}</p>
   <form onSubmit={event=>void onSubmit(event)} aria-busy={loading}>
    <label htmlFor="studio-email">{text('邮箱','Email')}<span className="studio-signin-input"><Mail size={16}/><input id="studio-email" name="email" type="email" autoComplete="username" placeholder="you@example.com" required disabled={loading||!ready} aria-describedby={error?'studio-signin-error':undefined}/></span></label>
    <label htmlFor="studio-password"><span className="studio-signin-label">{text('密码','Password')}<a href="/">{text('忘记密码？','Forgot password?')}</a></span><span className="studio-signin-input"><LockKeyhole size={16}/><input id="studio-password" aria-label={text('密码','Password')} name="password" type={visible?'text':'password'} autoComplete="current-password" placeholder={text('输入你的密码','Enter your password')} required disabled={loading||!ready} aria-describedby={error?'studio-signin-error':undefined}/><button type="button" className="studio-password-toggle" aria-label={visible?text('隐藏密码','Hide password'):text('显示密码','Show password')} aria-pressed={visible} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={16}/>:<Eye size={16}/>}</button></span></label>
    {error&&<p id="studio-signin-error" className="studio-signin-error" role="alert">{error}</p>}
    {ready?<button type="submit" className="studio-signin-submit" disabled={loading}>{loading?<><LoaderCircle size={16} className="admin-spin"/>{text('正在连接…','Connecting…')}</>:<>{text('登录','Sign in')}<ArrowUpRight size={16}/></>}</button>:<button type="button" className="studio-signin-submit" onClick={()=>location.reload()}>{text('重试连接','Retry connection')}</button>}
   </form>
   <div className="studio-signin-register"><span>{text('还没有账号？','New to DreamaticArt?')}</span><a href="/">{text('前往官网注册','Create an account')}<ArrowUpRight size={13}/></a></div>
   <div className="studio-signin-trust"><ShieldCheck size={13}/><span>{text('使用 Dreamatic Cloud 账号安全登录','Secure sign-in with your Dreamatic Cloud account')}</span></div>
  </section><a className="studio-signin-back" href="/"><ArrowLeft size={14}/>{text('返回网站首页','Back to the website')}</a></main>
  <footer className="studio-signin-footer"><span>DreamaticArt</span><span>{text('让想法，成为设计。','Turn ideas into design.')}</span></footer>
 </div>;
}
