import React,{createContext,useContext} from 'react';
export const AccountContext=createContext(null);
export const useAuth=()=>useContext(AccountContext);
export async function request(route,body,{method=body?'POST':'GET',signal}={}){
 const response=await fetch(`/api/auth/${route}`,{method,credentials:'same-origin',cache:'no-store',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.code),{status:response.status,retryAfter:data.retryAfter});return data;
}
