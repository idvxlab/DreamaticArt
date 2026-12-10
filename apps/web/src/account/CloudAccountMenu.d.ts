export interface AccountUser {id:string;name:string;email:string;avatarUrl?:string|null;bio?:string;website?:string;emailVerified?:boolean;emailVerifiedAt?:string|null}
export function CloudAccountMenu(props:{user:AccountUser;language:'zh'|'en';onUserChanged:(user:AccountUser)=>void;onLogout:()=>Promise<void>;onSessionExpired:()=>void}):import('react').ReactElement;
