import type { CloudAccount } from './cloud-client';
export function canAdmin(account: CloudAccount | undefined, permission: string) {
  return account?.permissions?.includes(permission) === true;
}
export function roleName(role: string | undefined, language: string) {
  const names: Record<string, [string,string]> = {user:['普通用户','User'],admin:['管理员','Administrator'],super_admin:['超级管理员','Super administrator']};
  return names[role ?? 'user']?.[language==='zh'?0:1] ?? role;
}
