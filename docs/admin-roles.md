# Administrator roles

Deployed on 2026-12-11 at 20:09:24 Asia/Shanghai as
`20261211T120342Z-admin-roles` in both repositories. The verified
`nan.cao@gmail.com` account was initialized as the sole super administrator
by stable user ID. Other users and their allowances were retained.

## Roles and authority

Art's `cloud_users.role` is the sole role authority:

| Capability | user | admin | super_admin |
| --- | --- | --- | --- |
| Own Art workspace, existing generation allowance | Yes | Yes | Yes |
| Gallery review, visibility, return and physical deletion | No | Yes | Yes |
| Ordinary-user allowance and generation suspension | No | Yes | Yes |
| Administrator allowance and generation suspension | No | No | Yes |
| Task review and settlement | No | Yes | Yes |
| Business audit | No | Yes | Yes |
| Shared model configuration, connection test, diagnostics | No | No | Yes |
| Grant/revoke administrator; full configuration/role audit | No | No | Yes |

One super administrator is enforced with a unique partial index. Web role changes
accept only `user` and `admin`, never `super_admin`. Protected root cannot be
suspended or demoted through the standard API or legacy operator flag command.
Super-administrator transfer is an explicit offline operator procedure. There is
no automatically privileged email: email is used once to find an existing verified
Cloud user, and the resulting stable user ID owns the role. Email/profile changes
preserve this ID and role; registering the same mailbox under a new ID cannot
inherit it. Privileges do not grant free generation or access to private workspaces.

Art validates current roles on each management request. Role changes additionally
recheck the actor inside BEGIN IMMEDIATE, before replaying any idempotency receipt.
They require a role revision, reason and Idempotency-Key. Conflicting revisions
return ROLE_REVISION_CONFLICT; changed payloads with the same key return conflict.
Role changes and audit writes are atomic. Audit includes request_id (the role
operation idempotency key), actor, target, before/after, reason and timestamp.

Legacy `admin` is retained only for old response/tool compatibility; effective
access and capabilities derive from role. Writing admin alone cannot grant access.
The migration is additive and transactional: legacy admin=1 becomes admin; other
users remain user. role_revision starts at 1. role_receipts records safe retries.
No passwords, projects, Gallery state or generation ledger is migrated.

## User interface

Users & allowances shows the role under each user's identity, a role filter and,
only for the super administrator, Make admin/Revoke admin and Add administrator.
Add administrator performs an exact verified-email lookup, shows the resolved name,
email and stable ID, then requires a separate reason and confirmation. Lookup is
read-only; grant creates a previously unused Art account in the role transaction,
with the existing default allowance exactly once. New users cannot be nominated by
self-declared user IDs.

Normal administrators default to Gallery. Model settings are neither mounted nor
requested for this role. They cannot modify another administrator or root's quota
or suspension state. After revocation, the next protected request fails immediately;
existing identity refresh, focus and permission-error events update the UI. A role
revocation does not log the account out of its ordinary workspace. Business audit
filters configuration, connection and role-management records for ordinary admins.

## New API capabilities

| Route | Permission | Purpose |
| --- | --- | --- |
| GET /api/cloud/me | Signed in | Current role, revision and derived permissions |
| GET /api/admin/users?role=... | users.manage | Existing search/page plus role filter |
| GET /api/admin/accounts/lookup?email=... | roles.manage | Exact verified Cloud identity; revision 0 if never initialized in Art |
| POST /api/admin/users/:id/role | roles.manage | role, revision, reason; Idempotency-Key required |
| GET /api/cloud/account-protection | Signed in | Own stable ID and protected-root flag, for Cloud account deletion |
| GET Cloud /internal/art/accounts?email=... or id=... | Trusted Art service plus live web session | Verified public identity only, no password/session/role data |

Cloud does not get a second administrator list. Gallery continues to trust only
Art's server-authorized proxy and its private service credential. Internal Art
account lookup remains covered by the existing Nginx /internal/art/ denial.
Exact account lookup is rate limited by actor in Art. Role promotion verifies the
account afresh; auth-service errors reject the grant. Existing Origin and CSRF
policy applies to management writes.

## Account deletion protection

Cloud requires this deployment configuration when Art is enabled:

```dotenv
ART_ACCOUNT_PROTECTION_URL=http://127.0.0.1:4310/api/cloud/account-protection
```

Before account deletion Cloud calls Art with the current HttpOnly session cookie,
checks matching stable user ID and a boolean protection result, and checks again
after password/security-code validation. Root deletion returns
SUPER_ADMIN_PROTECTED. A missing or unavailable endpoint fails closed with
ROLE_PROTECTION_UNAVAILABLE. Ordinary account deletion retains its password,
security-code and confirmation requirements. Configure the endpoint only over
private loopback HTTP or trusted HTTPS. This adds no background polling.

For an offline root transfer, put auth account deletion and admin role writes into
maintenance and stop the Art writer before transferring; do not race a live account
deletion with the offline operator command. Resume after validating the target
account still exists. No public API transfers root.

## Migration and initialization

Use production paths only on the server, with services coordinated and backups
made. The following is a deployment procedure, not a command already executed.

1. Stage both repositories; build and test. Back up Art cloud.sqlite and Cloud
   auth.sqlite consistently. List old administrators and record the change that
   legacy admins will lose model configuration capability.
2. Before activating new services, run the read-only dry run with the staged tool:

```sh
node scripts/cloud-super-admin.mjs /ABS/AUTH.sqlite /ABS/ART-cloud.sqlite nan.cao@gmail.com
```

3. Verify the printed stable target ID, verified account and role inventory, then
   initialize using the staged code while the Art writer is stopped:

```sh
node scripts/cloud-super-admin.mjs /ABS/AUTH.sqlite /ABS/ART-cloud.sqlite nan.cao@gmail.com --apply
```

This explicitly applies the additive role schema and creates exactly one protected
super administrator; repeat execution for the same ID is idempotent. It does not
reset any allowance. Dry-run opens databases read-only and does not migrate them.
If another root already exists, the tool refuses an implicit replacement. Transfer
requires `--transfer-from EXISTING_ROOT_USER_ID --apply`; old root becomes admin,
new verified root is installed in one transaction. Both changes are audited.

4. Set ART_ACCOUNT_PROTECTION_URL in Cloud's protected environment. Deploy Cloud's
   lookup/deletion protection and Art's role-aware backend/frontend together.
   Initialize root before reopening management. Do not rely on a first login to
   bootstrap privilege. Validate public internal routes remain 404.
5. Smoke-test permissions with synthetic accounts; do not promote, suspend or
   delete unrelated real users as a test. Check Gallery and quota compatibility.
6. Retain the new role-aware authorization gate during rollback. Old code trusts
   admin alone and would expose configuration to every admin. Do not run it against
   current roles with management open. Do not overwrite newer role/audit records
   with an older database. Keep the root-aware account deletion guard active.

## Files and verification

Art: cloud-roles.ts, cloud-store.ts, cloud-runtime.ts; CloudApp, cloud-client,
cloud-api, admin-permissions, AdminConsole, AdminRoleDialog and cloud.css;
cloud-super-admin.mjs; role/store/HTTP/browser regressions and updated fixtures.
Cloud: lib/auth.mjs, .env.example, test/art-identity.test.mjs.

Tests use temporary databases, fake authentication services and mock accounts.
Production dry-run, backups, explicit root initialization and coordinated service
restart were completed. No other real account was granted or revoked as a test. Browser screenshots cover both
languages and desktop/mobile layouts. Linux production staging remains a deployment
check. Existing bundle size warnings are unrelated to role authorization.

Final local verification: Art affected server suites 32/32 passed; five browser
suites passed (roles, login/settings/quota, loading, Gallery and publication review).
Cloud full suite: 103 passed, 1 optional paired-registry snapshot skipped, no
failures. Both production builds and type/syntax checks passed. New account-deletion
protection messages are localized in both account UIs. Login identity-query 401 no
longer invalidates its own loading request epoch; the existing quota UI fixture now
models the authoritative server's QUOTA_EXHAUSTED response for project creation.
