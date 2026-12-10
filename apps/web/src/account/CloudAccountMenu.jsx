import React,{useCallback,useEffect,useId,useRef,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {AccountContext} from './AuthSession';
import {AccountMenu} from './AccountMenu';
import {ProfileDialog} from './AccountDialogs';
import {SecurityDialog} from './SecurityDialog';
import {Avatar} from './primitives';
import './account.css';

export function CloudAccountMenu({user,language,onUserChanged,onLogout,onSessionExpired}){
 const trigger=useRef(null),id=useId(),[menu,setMenu]=useState(false),[view,setView]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[initialFocus,setInitialFocus]=useState('first');
 const identity=useRef(user),revision=useRef(0),live=useRef(true);identity.current=user;
 const previousId=useRef(user.id);if(previousId.current!==user.id){revision.current++;previousId.current=user.id;}
 const epoch=revision.current;
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const isCurrent=useCallback(value=>live.current&&value===revision.current,[]);
 const update=useCallback((data,expected)=>{if(expected!==undefined&&!isCurrent(expected))return false;if(data?.user)onUserChanged(data.user);return true;},[isCurrent,onUserChanged]);
 const closeMenu=useCallback((focus=false)=>{setMenu(false);if(focus)trigger.current?.focus()},[]);
 const unauthorized=()=>{setMenu(false);setView(null);onSessionExpired();};
 const open=focus=>{setInitialFocus(focus);setError('');setMenu(true)};
 const logout=async()=>{setBusy(true);setError('');try{await onLogout();}catch(reason){setError(language==='zh'?'退出失败，请重试。':'Could not sign out. Please try again.');}finally{if(live.current)setBusy(false);}};
 return <AccountContext.Provider value={{user,epoch,update,isCurrent}}>
  <button ref={trigger} type="button" data-testid="cloud-account-trigger" className="auth-trigger signed-in cloud-account-trigger" disabled={busy}
   aria-label={language==='zh'?`账号菜单：${user.name}`:`Account menu: ${user.name}`} aria-haspopup="menu" aria-expanded={menu} aria-controls={menu?id:undefined}
   onClick={()=>menu?closeMenu():open('first')} onKeyDown={event=>{if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();open(event.key==='ArrowUp'?'last':'first')}}}>
   <Avatar name={user.name} url={user.avatarUrl}/><span className="cloud-account-copy"><strong>{user.name}</strong><small>{user.email}</small></span><ChevronDown size={13} className="account-chevron"/>
  </button>
  {menu&&<AccountMenu id={id} user={user} language={language} trigger={trigger} initialFocus={initialFocus} onClose={closeMenu} onSelect={value=>{setMenu(false);setView(value)}} onLogout={logout} busy={busy} error={error}/>}
  {view==='profile'&&<ProfileDialog language={language} opener={trigger} onClose={()=>setView(null)} onUnauthorized={unauthorized}/>}
  {view==='security'&&<SecurityDialog language={language} opener={trigger} onClose={()=>setView(null)} onUnauthorized={unauthorized} onChanged={()=>{setView(null);onSessionExpired();window.location.assign('/');}}/>}
 </AccountContext.Provider>;
}
