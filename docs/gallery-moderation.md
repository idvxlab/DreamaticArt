# Gallery moderation and physical deletion

## Scope and deployment status

Implemented locally across DreamaticArt and DreamaticCloud. No production
migration, content moderation, real deletion, restart, deployment, commit or push
was performed for this feature. Existing unrelated working-tree changes were
preserved. The production-code baseline still describes the deployed release,
not these new build artifacts.

Art administrators are the only Gallery administrators. Art checks the live
session and current CloudStore administrator flag on every management request;
revoking the Art flag removes Gallery access. Cloud stores no second admin list.
The internal service credential and actor ID are generated/forwarded by Art, never
by the browser. This is a single-server, single-execution-process design.

## Defaults and states

- Authenticated submissions only, including direct website upload requests.
  Anonymous legacy clients cannot publish to the formal website. Local/desktop
  generation and export are unaffected; submission to the site requires login.
- Moderation does not spend generation quota. Actual generation still does.
- Administrator submissions require an explicit approval action too.
- One pending candidate per publication. Same-content retries reuse that candidate;
  replacement requires overwrite confirmation and supersedes the old candidate.
- Per-owner pending limit: 10. Recorded submission storage limit: 1 GiB. Upload
  admission defaults to 20/hour per owner unless configured. Existing archive,
  expanded-size, file-count, ZIP validation and bounded queue protections remain.
- Publication ID and stable user ID determine ownership. Existing update-token
  protection remains; update tokens never approve, restore or unblock content.

Submission states: pending -> approved / returned / superseded.
Publication states: unpublished / published / blocked / returned / deleting /
delete_failed / deleted. Approval binds candidate ID, digest and expected revision.
Different actions or stale revisions conflict; actor-scoped idempotency receipts
prevent repeated decisions. Approval hashes include display metadata and content.

An approved version remains public while an update is pending or returned.
Approval changes the database version pointer, rather than replacing the live
content directory. Blocking survives approval of an update. Restore requires a
valid approved snapshot; delete states cannot restore. Taking down an existing
public work is distinct from returning its pending candidate.

## Storage and public access

Cloud uses GALLERY_MODERATION_DIR, outside Gallery and dist:

- moderation.sqlite (+ WAL/SHM) contains projects, submissions, decisions, receipts,
  and persistent deletion jobs.
- projects/<publication>/versions/<submission>/ contains immutable accepted packages.
- uploads/ and staging/ contain private temporary work. Unknown leftovers are
  reported by a read-only reconciliation command, never blindly deleted on startup.

No directory membership alone grants publication. Main Gallery lists and asset
routes use the moderation database. Unknown directories remain isolated; the
independent showcase route is intentionally unchanged. Homepage and Gallery share
this governed dataset. Metadata cache invalidation preserves its generation guard.
Private owner/admin previews revalidate permission, use private no-store responses,
read-only CSP with scripts/connect disabled and per-request asset authorization.
HTML relative resources remain under the same protected preview route. Video
Range handling uses sendFile/proxy forwarding. Thumbnails recheck access after
encoding; deletion drains in-flight encoders and clears only the affected tree.

Public asset responses revalidate state before cache serving; blocked/deleted/
unapproved resources return 404. Previously downloaded third-party copies cannot
be recalled. There is no CDN API integrated; deployment must confirm no unmanaged
long-lived CDN cache or supply a verified purge procedure before enabling one.

## Physical deletion and recovery

An administrator must enter a reason and the exact project title. A 202 response
means accepted, not completed. The durable job first blocks public reads and
updates. It aborts registered uploads, destroys tracked responses, drains derived
image work, removes private versions and legacy public project directories, checks
absence, deletes submission metadata and view counts, then marks deleted and
records completion. There is no recoverable website trash copy.

Art source projects, accounts, quotas and unrelated/shared files are not deleted.
Files are isolated by project directory. Deletion refuses unsafe root links and
does not follow nested symlinks. Minimal publication ID, owner linkage, deletion
reason/actor and state records remain to allow authenticated status and reject old
upload credentials. Title, creator snapshot, candidate packages and file contents
are removed. This is filesystem deletion, not forensic secure erasure.

Failed deletion remains nonpublic, records a diagnostic code, retries with a
60-second delay and a three-attempt limit, and exposes manual retry. A process
restart resumes an interrupted running attempt, including its final attempt.
No old approved version is made public to compensate for failure.

An interrupted submission can leave an orphan private directory if a process dies
between rename and SQLite commit. It is never public and is reported for operator
reconciliation; do not automatically infer approval or delete unknown files.

## APIs

Browser -> Art (current session/admin authorization on every request):

- GET /api/admin/gallery?tab=public|review&q=&state=&offset= (25/page)
- GET /api/admin/gallery/:id
- POST /api/admin/gallery/:id/actions (Idempotency-Key, expected revision,
  action, reason, optional internal note; candidate ID/digest for review;
  exact title confirmation for delete)
- GET /api/admin/gallery/:id/submissions/:version/files/*asset

Art -> Cloud uses the equivalent /internal/gallery/admin route, a separate
X-Gallery-Service-Token and server-derived X-Gallery-Actor. Nginx must reject this
internal prefix publicly; the standalone compose port is loopback-only. Art
forwards Range but does not expose the service credential in responses.

Users:

- POST /api/gallery/publish: authenticated ZIP with X-Dreamatic-Publication-Id,
  existing update credential, Origin/session checks or trusted Art service identity.
- GET /api/gallery/submissions/:id: owner-only status/history, including returned,
  blocked and deleted states; absence in public lists is not submission failure.
- GET /api/gallery/submissions/:id/submissions/:version/files/*asset: owner-only preview.

Art publishing now accepts pending receipts without public URLs. Its modal says
Submit for review, displays status/reasons/history, and requires explicit consent
to allocate a new publication identity after deletion. Prior deleted IDs cannot be
revived. Unknown historical submission status is not silently treated as deletion.

## Administration UI

The existing administration rail adds Public project management. Public projects
and Publication review use tabs with search, status filters, pagination, covers,
creator, version availability and date information. Details distinguish the
approved snapshot and pending candidates, with private previews and audit history.
Block/restore/take-down actions stay separate; destructive deletion is under
Dangerous actions. Dialogs require reasons, support keyboard/Escape/focus restore,
and prevent repeated submission while in progress. Both languages and narrow
layouts use existing panel/button/notice styles. Internal notes never enter the
owner/public status response.

## Migration: explicit operator action only

Use actual persistent paths. Do not run apply against production until its dry-run
project list is reviewed and production migration is explicitly authorized.

```sh
node scripts/migrate-gallery-moderation.mjs --gallery /PATH/gallery --private /PATH/gallery-moderation
# On a reviewed backup/copy first, then production only after authorization:
node scripts/migrate-gallery-moderation.mjs --gallery /PATH/gallery --private /PATH/gallery-moderation --apply
node scripts/gallery-storage-audit.mjs /PATH/gallery-moderation
```

Dry-run does not create the moderation database. Explicit registration preserves
legacy project IDs/URLs and view counts, keeps hidden works blocked, preserves
trusted owners only, and does not claim unowned historical publications. Existing
records, including tombstones, are never overwritten by repeated migration.
Unsafe/invalid directory entries are reported and prevent apply. Unowned works
remain administrator-managed; anonymous authors cannot claim them by name/token.

## Configuration and rollout

- Art: DREAMATIC_GALLERY_SERVICE_TOKEN, a separate deployment secret.
- Cloud: GALLERY_SERVICE_TOKEN, same value; GALLERY_MODERATION_DIR on persistent
  private storage, outside gallery/dist. Do not put either credential in model
  settings, frontend env, logs or exports.
- Shared Compose template documents both variables. Standalone Cloud port binds
  127.0.0.1. Systemd/internal-network listeners must likewise be private.
- Public Nginx rejects /internal/gallery/. Art cloud frontend builds require
  DREAMATIC_WEB_BASE=/art/. No actual credentials were generated or imported.

Rollout must coordinate both services and review-aware public access. Before any
switch: compare source/build/production baselines, check active generation,
upload/approval/delete work, stop public submission writes, take consistent SQLite
and file snapshots, rehearse migration on copies, review dry-run and explicitly
register historical content. Without historical registration old works are
intentionally not public; do not activate the new public gate prematurely.

After activation verify owner status, admin revoke, pending isolation, approved
assets/Range, blocked 404 and private preview. Use synthetic staging publications
for deletion verification; do not delete a real user project as a smoke test.

## Backups and safe rollback

Default recommended backup retention: 30 days, encrypted/access-controlled and
separate from serving paths. Confirm the operator policy before production. No
new full-content recycle bin is created for per-project deletion.

Export minimal deletion records alongside backups and retain subsequent records:

```sh
node scripts/gallery-deletion-ledger.mjs --private /PATH/gallery-moderation > deletions.json
# After restoring a copy, keep public traffic and writes closed:
node scripts/gallery-deletion-ledger.mjs --private /RESTORED/private --gallery /RESTORED/gallery --restore deletions.json
node scripts/gallery-deletion-ledger.mjs --private /RESTORED/private --gallery /RESTORED/gallery --restore deletions.json --apply
```

Replay locks affected projects in deleting state and queues physical cleanup.
Start only the review-aware service and wait for cleanup before reopening traffic.
Never restore old DBs over later accounts, reviews or deletion decisions. Website
physical deletion cannot remove historical offline backups or external copies;
backup erasure, if required, needs its own authorized procedure.

Do not roll back to upload-immediately-public routes. A safe rollback keeps the
review-aware public gate and disables submission/admin writes if an older writer
cannot understand the schema. Physical deletion is not undone by a code rollback.
Maintain both current databases and a tested code rollback artifact.

## Validation and known limits

Automated tests use temporary directories and simulated identities/providers.
New tests cover private pending/upload routes, exact approval, metadata/media
integrity, superseded candidates, old-approved update retention, persistent block,
physical deletion, unsafe-path retry, interrupted deletion recovery, explicit
migration, backup deletion-ledger replay, ownership and live Art administrator
revocation. Browser tests cover unified admin navigation, both languages, required
reason/title before deletion and a narrow layout; screenshots were inspected.

Single-process locks coordinate publication updates, approval and deletion. Do not
scale Cloud writers to multiple processes without replacing these locks with
cross-process coordination. A 1GiB registered submission cap excludes unregistered
legacy filesystem bytes; monitor free disk and reconciliation results. List/details
bound history to recent pages; audit retains minimal management metadata.

No real production migration/deletion, end-user account verification, production
Linux container build, CDN purge or recovery of real backups has been performed.
There are no email notifications or batch destructive operations in this release.

## Subsequent authorized production activation

The implementation-phase status above is superseded for deployment purposes by
`docs/gallery-production-deployment.md`: release `20261211T043512Z-gallery-review`
is now active in Art and Cloud after explicit approval of the 20 historical
registrations. No actual Gallery deletion/return/block was performed by this
activation. The operational limitations and safe rollback rules above still apply.
