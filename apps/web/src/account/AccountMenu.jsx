import React,{useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {UserRound,LockKeyhole,LogOut,Check} from 'lucide-react';
import {Avatar,Feedback,words} from './primitives';

export function AccountMenu({id,user,language,trigger,onClose,onSelect,onLogout,busy,error,initialFocus}){
 const menu=useRef(null),[position,setPosition]=useState(null),t=words(language);
 useLayoutEffect(()=>{
  const place=()=>{
   const anchor=trigger.current?.getBoundingClientRect(),panel=menu.current;if(!anchor||!panel)return;
   const width=Math.min(296,window.innerWidth-24),height=panel.offsetHeight;
   setPosition({width,left:Math.max(12,Math.min(anchor.right-width,window.innerWidth-width-12)),top:Math.max(12,Math.min(anchor.bottom+10,window.innerHeight-height-12))});
  };
  place();window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
  const outside=e=>{if(!menu.current?.contains(e.target)&&!trigger.current?.contains(e.target))onClose(false)};
  document.addEventListener('pointerdown',outside,true);
  return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);document.removeEventListener('pointerdown',outside,true)};
 },[trigger,onClose,initialFocus,error]);
 useLayoutEffect(()=>{
  if(!position)return;
  const items=menu.current.querySelectorAll('[role=menuitem]');items[initialFocus==='last'?items.length-1:0]?.focus();
 },[Boolean(position),initialFocus]);
 const keydown=e=>{
  const items=Array.from(menu.current.querySelectorAll('[role=menuitem]:not(:disabled)'));
  const index=items.indexOf(document.activeElement);
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
   e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next]?.focus();
  }else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose(true)}
  else if(e.key==='Tab'){trigger.current?.focus();onClose(false)}
 };
 return createPortal(<div id={id} ref={menu} className="account-menu" style={{...position,visibility:position?'visible':'hidden'}} role="menu" aria-label={t('账号菜单','Account menu')} onKeyDown={keydown}>
  <div className="account-menu-summary" role="presentation"><Avatar name={user.name} url={user.avatarUrl} large/><div><strong>{user.name}</strong><span className="account-email">{user.email}</span><span className="account-verified"><Check size={12}/>{t('邮箱已验证','Email verified')}</span></div></div>
  <div className="account-menu-actions" role="presentation">
   <button role="menuitem" disabled={busy} onClick={()=>onSelect('profile')}><UserRound size={17}/>{t('个人资料','Personal profile')}</button>
   <button role="menuitem" disabled={busy} onClick={()=>onSelect('security')}><LockKeyhole size={17}/>{t('账号安全','Account security')}</button>
   <div className="account-menu-divider" role="separator"/>
   <button role="menuitem" disabled={busy} onClick={onLogout}><LogOut size={17}/>{busy?t('正在退出…','Signing out…'):t('退出登录','Sign out')}</button>
  </div><Feedback error={error}/>
 </div>,document.body);
}
