# Gallery review production activation

Release: `20261211T043512Z-gallery-review`, activated 2026-12-11 (Asia/Shanghai).
Art and Cloud both point to this release. The user explicitly approved the
20-item historical registration after reviewing its dry-run summary.

## Migration and protection

- 20 prior public projects registered as historical approved publications.
- 2 retained verified owners; 18 remain unowned and administrator-managed.
- No hidden works; no ambiguous legacy upload/staging directories found.
- 2 older image-only `final/artifacts` projects required migration entry discovery;
  compatibility was added and tested before activation. Their public URLs remain.
- 1150 historical files matched their pre-activation SHA-256; no content, metadata,
  branding or source projects were rewritten or physically deleted.
- No running/waiting/review generation operations existed at switching checks.
- Gallery reads/uploads were coordinated during activation; no model calls made.

Server tests used Node 22.23.3 and isolated synthetic workspaces. Initial Linux
publication tests could not run because zip was absent. Installed zip and updated
the existing unzip package, then reran successfully. The staging script was also
adjusted to the server's Python 3.6 subprocess API before dry-run completed.

## Configuration and acceptance

- Private persistent review DB: `/opt/dreamatic-site/data/gallery-moderation`.
- Separate shared Gallery management credential generated in server memory and
  stored only in the protected Art service.env and Cloud auth.env files; no value
  is present in code, frontend, this document or command output.
- Cloud and Art continue listening only on loopback backend ports.
- New Art Nginx include rejects `/internal/gallery/` publicly.
- Service health, public HTML/main JS/CSS and Gallery list checks passed.
- All 20 historical IDs remained public; an original image and derived thumbnail
  were fetched successfully.
- Public anonymous upload returned 401, anonymous Art management returned 401,
  direct internal management returned 404. An authenticated internal service
  list check returned the same 20 records without modifying them.
- All 226 package code/build/test/doc files matched staged SHA-256 after activation.
- Art, Cloud and Nginx reported active. No real submission, approval, block, return
  or physical-delete operation was performed as a production smoke test.

Local pre-deploy verification: Cloud 97 passed/1 optional paired-registry snapshot
skipped; Art 27 selected tests passed. The image-only migration compatibility test
and Gallery UI regression subsequently passed locally and in the server staging
suite where applicable. No Docker container build or real-account administrator
UI workflow is claimed from these checks.

## Backup and rollback

Restricted backup directory:
`/opt/dreamatic-site/backups/20261211T043512Z-gallery-review`.
It contains transactional Art/auth/views SQL snapshots with integrity checks,
Gallery file archive and hash manifest, previous release pointers, protected
configuration snapshots, migration result and activation report. Access is root
only (directory 700; files 600). Existing operator backup retention still applies;
this deployment did not create a per-deletion website recycle bin.

Previous Art: `/opt/dreamatic-art/releases/20261211T004933Z-project-admission`.
Previous Cloud: `/opt/dreamatic-site/releases/20261210T172019Z-audit-fixes`.

Do not simply switch these older public handlers back on after review decisions
exist. Keep the review-aware public gate, or put Gallery reads/uploads/admin writes
behind maintenance 503 while recovering code. Never expose pending directories,
reopen an immediate-public upload route, or restore old databases over newer
review/deletion/ownership decisions. Physical deletion cannot be undone by code
rollback. Replay a current deletion ledger before reopening any restored backup;
see `docs/gallery-moderation.md`.

The activation script includes failure recovery with Gallery maintenance gating,
preserves the new moderation database and avoids data rollback. No failure recovery
was needed during final activation. No Git commit or push was performed.

Post-activation Chrome checks completed for desktop (1440 px) and narrow (390 px)
layouts across `/`, `/gallery` and `/art/`: six page checks, no script errors and
no observed HTTP 5xx responses. These are public/unauthenticated checks; live
administrator changes and real user publication approval/deletion were not used
as smoke tests. New management interactions were exercised with simulated data.


## Gallery management UI update — 2026-12-11

Frontend release: `20261211T051054Z-gallery-ui`, activated at 13:17:26
Asia/Shanghai. Backend base remains `20261211T043512Z-gallery-review`.

- Independently scrolling project list, fixed filters/pagination, responsive rows.
- Accessible modal details with a fixed header and scrollable versions/history.
- Existing review, private-preview sandbox and physical-delete safeguards retained.
- Production build and bilingual Chrome regression passed at 1440×1000 and
  390×844, including 25 rows, 18 versions, long history, focus restoration,
  private preview, approval payload and deletion confirmation using test fixtures.
- All 11 installed frontend/source/test files and 122 backend baseline files
  passed SHA-256 verification. Every new public build file matched its checksum
  when fetched through production HTTPS.
- Homepage, Gallery, Art and health returned 200; anonymous admin returned 401;
  internal management returned 404. Art, Cloud and Nginx remained active.
- No restart, migration, model calls or real-project management action performed.
  Authenticated production administrator interaction was not used as a smoke test.
- Existing hashed assets were retained for open tabs. Assets were copied before
  atomically replacing index.html. Source snapshots were updated alongside them.

Payload, activation report and previous entry/source snapshots are under
`/opt/dreamatic-art/ui-releases/20261211T051054Z-gallery-ui` (backup subdirectory
is root-only). For frontend rollback, restore the saved index and source files
from `backup` according to `backup/existed.json`; retained old hashed assets
allow the previous entry to load. No database rollback is needed or appropriate.
The Art release symlink remains on the backend base; the frontend overlay is
identified by the UI release and local production-code-baseline.json.


## Gallery inline actions and physical return cleanup — 2026-12-11

Release: `20261211T053830Z-gallery-actions`.
Cloud: `/opt/dreamatic-site/releases/20261211T053830Z-gallery-actions`.
Art backend remains `/opt/dreamatic-art/releases/20261211T043512Z-gallery-review`,
with the new frontend/source overlay. Art was not restarted. Cloud was restarted;
Nginx briefly gated Gallery publishing/management during activation and is restored.

The moderation database received the additive, idempotent deletions.target column.
No historical migration or real approval/block/return/delete operation was performed.
Database snapshots (moderation, auth, views), prior entry/source files, old release
pointer, Nginx configuration and hosted-content hash inventory are root-protected in
`/opt/dreamatic-site/backups/20261211T053830Z-gallery-actions`.

Server Python 3.6 lacks Connection.backup. The first attempt safely restored the old
service before any switch. The retry took SQL-based SQLite snapshots while Cloud
was stopped and checked their integrity. A final probe initially saw the Nginx
reload's old maintenance worker; a subsequent independent check confirmed normal
routing, maintenance removed, admin 401 and internal route 404.

All 18 payload files matched installed SHA-256. Production HTTPS served each new
Art build file with its expected digest. Linux staging tests: 31 passed. Local
Art browser tests covered inline actions and preview security; Cloud suite was
101 passed/1 optional skipped before deployment. See gallery-row-actions.md for
behavior and the required target-aware rollback boundary. Never roll back to the
previous cleanup worker while return-target jobs can exist; retain the new worker
and current moderation records. No database restore was performed.

Final independent acceptance confirmed 20 public projects, all 1150 hosted files
and existing moderation rows unchanged; the only moderation schema change was
additive. Read-only Chrome checks passed for `/`, `/gallery` and `/art/` at 1440 px
and 390 px (six page checks), with no observed JavaScript errors or HTTP 5xx.
Authenticated production management interactions were not performed; those actions
were tested with synthetic fixtures and the deployed assets were hash-verified.


## Preview opens separately — 2026-12-11

Frontend overlay `20261211T055444Z-gallery-preview-tab` activated at 13:55:01
Asia/Shanghai. Gallery preview links use target=_blank and noopener noreferrer;
the administrator page stays open. Existing protected preview policy is retained.
The updated bilingual browser regression verified a real popup and null opener.
All nine installed files and 122 backend baseline files passed verification.
Production HTTPS build resources matched their expected hashes; health and
anonymous admin/internal endpoint checks passed. No restart or data change.
Rollback entry/source snapshots are under
`/opt/dreamatic-art/ui-releases/20261211T055444Z-gallery-preview-tab/backup`.
Cloud remains `20261211T053830Z-gallery-actions`; Art backend remains the
`20261211T043512Z-gallery-review` base with the newer frontend overlay.


## Review card and centered loading — 2026-12-11

Frontend overlay `20261211T061040Z-review-card-loading` activated at 14:11:12
Asia/Shanghai. Includes the redesigned PublicationReview component and the eager,
centered AdminLoading fallback, with reduced-motion support. Review feedback,
collapsible history, long-content scrolling and private-preview security remain.

Production build and three browser regressions passed (review card, admin loading,
and Gallery inline actions; Chinese/English and desktop/mobile fixtures). All 15
installed payload files and 122 backend baseline files matched SHA-256. All public
frontend HTTPS files matched the new build; homepage, Gallery, Art and health
returned 200, anonymous admin 401, internal management 404. All three services
remained active, with no restart, migration or real content/management changes.
Authenticated production interaction was not used as a smoke test.

Previous entry/source backups and activation report:
`/opt/dreamatic-art/ui-releases/20261211T061040Z-review-card-loading`.
Retained old hashed assets permit frontend rollback using the saved entry.
Cloud remains on its target-aware `20261211T053830Z-gallery-actions` release;
Art backend remains on the `20261211T043512Z-gallery-review` base.

## Tiered administrator roles — 2026-12-11

Both services switched to `20261211T120342Z-admin-roles` at 20:09:24
Asia/Shanghai. The verified `nan.cao@gmail.com` account (stable ID
`311c2395-9ef9-4d08-8b2e-50feaa412ce9`) is the sole super administrator.
There are four ordinary users; no other user was promoted/revoked for testing.

Linux staged suites passed: Art 31, Cloud 54. The read-only initialization dry run
confirmed the verified target, one legacy administrator and no existing root.
No unsettled generation or cleanup jobs existed at switching checks. APIs were
briefly placed in maintenance, both writers were stopped, and consistent SQLite
snapshots passed integrity checks before explicit role initialization. Services
were then switched together and restarted. Cloud's protected environment includes
ART_ACCOUNT_PROTECTION_URL pointing to the loopback Art role authority.

All 150 payload files matched their installed SHA-256. Production HTTPS build
resources matched their new hashes. The API health and public pages returned 200;
anonymous management/lookup returned 401; private internal routes returned 404.
The role inventory independently confirmed one super administrator and four users.
All three services were active and Nginx's original configuration was restored.
The deployment preserved the preexisting five account profiles/allowances,
generation operations/receipts, all Cloud authentication and Gallery moderation
records, 19 public project IDs and 1160 hosted files. Inventory reflects the live
state immediately before this deployment; no earlier historical count was assumed.

Root-only backup, previous pointers/configuration, snapshots, file hashes,
initialization output and activation report:
`/opt/dreamatic-site/backups/20261211T120342Z-admin-roles`.
No API keys or session tokens are included in this document. The initialization
first attempted least-privileged execution, then used the offline operator path
because Art cannot read Cloud's private authentication database. Art database
ownership was restored/verified for the service account before startup.

Do not switch back to old admin-bit authorization with management open: retain
role-aware gates and the account-deletion guard, or use maintenance while repairing
code. Do not restore an older permissions database over newer role/audit decisions.
See admin-roles.md for the operator recovery/transfer procedure.

An initial public Chrome smoke run timed out waiting for network-idle on homepage
media. HTTP, build hashes and service checks passed; browser acceptance was retried
using rendered heading readiness. No authenticated real-user UI grants/deletions
were performed. Local fixture tests exercised the role management interaction.

Final rendered-page Chrome acceptance passed all six desktop/mobile checks
(1440 px and 390 px; homepage, Gallery, Art entry). Each returned 200 and no
JavaScript error or HTTP 5xx was observed. Local production-code verification
matched 130 files against `20261211T120342Z-admin-roles`.

## Publish and Share state correction — 2026-12-11

Both services switched to `20261211T125157Z-publication-share` at 20:54:29
Asia/Shanghai. Cloud now returns the approved share link and distinct approved/
pending IDs; Art retains a submission/version mapping and disables unchanged
approved or same-pending publication. Share opens the approved official page in a
separate window/tab. No database schema, secret or role configuration changed.

Staged Linux tests passed: Art 17 and Cloud 16. No unsettled generation or cleanup
operation existed at switching checks. APIs were briefly gated; both services
stopped, consistent Art/auth/moderation/views snapshots passed integrity checks,
then release pointers switched and services restarted. No model or real publication
operation was used to test the deployment.

All 18 payload files and public frontend HTTPS resources matched their expected
hashes. The approved presentation link was checked through a read-only trusted
management list request. Public health and access restrictions passed; both API
maintenance and temporary Nginx configuration were removed. All three services
were active. SQLite tables, 19 public project IDs and all 1160 hosted Gallery files
matched the pre-deployment snapshots. Existing roles and root protection remain.

Backups, old pointers/configuration, content hash inventory and activation report:
`/opt/dreamatic-site/backups/20261211T125157Z-publication-share` (root-only).
Rollback may switch to the preceding role-aware, cleanup-target-aware release,
without restoring any databases or historical work files. Prior hashed assets
remain available in the release for open browser tabs. Local compiled production
verification matched 130 files against the new release.
