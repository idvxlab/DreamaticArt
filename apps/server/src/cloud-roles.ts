export type CloudRole = 'user' | 'admin' | 'super_admin';
export type CloudPermission = 'roles.manage' | 'system.configure' | 'gallery.manage' | 'users.manage' | 'operations.resolve' | 'audit.read' | 'audit.full';
const business: CloudPermission[] = ['gallery.manage', 'users.manage', 'operations.resolve', 'audit.read'];
export function rolePermissions(role: CloudRole): CloudPermission[] {
    return role === 'super_admin' ? [...business, 'roles.manage', 'system.configure', 'audit.full'] : role === 'admin' ? [...business] : [];
}
export function roleCan(role: CloudRole, permission: CloudPermission) { return rolePermissions(role).includes(permission); }
