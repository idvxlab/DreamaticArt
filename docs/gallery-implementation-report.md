# Gallery moderation implementation report

Status: local implementation complete; not deployed. No production content was
read for migration, moderated or deleted. Existing working-tree changes from
previous tasks were preserved; no commit/push was made.

## Delivered

- Art's live administrator check proxies Gallery administration to Cloud; no
  duplicate administrator list. Permission revocation is covered by HTTP tests.
- Existing admin navigation adds Public project management, public/review tabs,
  covers, search, states, pagination, version details, audit and private preview.
  Both languages, title-confirmed destructive action and narrow layout tested.
- Cloud stores immutable private candidates in its own SQLite-governed storage.
  Upload acceptance returns pending, never an approval or public pending URL.
  Original approved versions survive new/returned candidates; blocked state
  survives approval. Decisions bind revision, candidate digest and idempotency key.
- Authenticated owner state replaces inference from the public list. Users see
  review states, reasons/history/private previews and explicit new-ID consent
  after deletion. Direct anonymous uploads cannot use the formal site path.
- Physical deletion is a durable bounded job, not a hidden flag or trash move:
  upload/read/thumbnail coordination, per-project removal, absence verification,
  metadata/view cleanup, failure retry and restart recovery. Art originals stay.
- Explicit migration dry-run/apply, read-only storage reconciliation, deletion
  ledger export/replay, private configuration and public internal-route denial.

## Validation performed

- Cloud syntax check and production build passed.
- Cloud full suite: 98 tests; 97 passed, 1 skipped, zero failures. The skipped test
  is the existing optional paired development taxonomy snapshot, not moderation.
- Art server/web cloud build passed (`DREAMATIC_WEB_BASE=/art/`).
- Art selected suite: 37 passed, zero failures; covers publication receipts,
  administrator proxy/revocation, store quota/policy/recovery and browser controls.
- Strict noUnused/noEmit checks passed for Art server and web. No whitespace errors.
- Migration dry-run produced no private DB; apply/repeat preserved hidden/owned
  state and tombstones in temporary directories. Deletion-ledger replay kept old
  restored work nonpublic until physical cleanup. All temporary fixtures cleaned
  by tests. No production dry-run result exists and no production counts claimed.
- Inspected `/private/tmp/gallery-manager-zh.png`; bilingual browser regression
  checked navigation, reason/title requirements, request idempotency and narrow
  layout. Not a live production browser acceptance of the new feature.

## Principal changed files for this feature

DreamaticCloud:

- `lib/gallery-moderation.mjs`: persistent state, content hash, admission, revision/
  idempotency decisions, deletion jobs and recovery.
- `lib/gallery-management.mjs`: authenticated owner endpoints, internal admin
  endpoints and sandboxed preview resources.
- `lib/publish.mjs`, `lib/gallery.mjs`, `lib/thumbnails.mjs`, `lib/views.mjs`,
  `server.mjs`: formal production wiring, gating and cleanup.
- `scripts/migrate-gallery-moderation.mjs`, `scripts/gallery-storage-audit.mjs`,
  `scripts/gallery-deletion-ledger.mjs`: explicit operations tools.
- `test/gallery-moderation.test.mjs`, `test/gallery-management-http.test.mjs`,
  `test/gallery-migration.test.mjs`: isolated behavior/safety/recovery coverage.
- `.env.example`, Dockerfile, compose.yaml, package.json: deployment/check support.

DreamaticArt:

- `apps/server/src/cloud-runtime.ts`: administrator-only internal proxy.
- `apps/server/src/project-publish.ts`, `apps/server/src/index.ts`: authenticated
  status and moderated receipts, explicit renewal after deletion.
- `apps/web/src/components/GalleryManager.tsx`, `gallery-manager.css`,
  `AdminConsole.tsx`: unified administration interface.
- `apps/web/src/components/PublishDialog.tsx`, `apps/web/src/api.ts`,
  `cloud-api.ts`, `cloud-client.ts`: submission UI, types, errors and idempotency.
- `apps/server/test/cloud-http.test.mjs`, `project-publish.test.mjs`,
  `apps/web/test/gallery-manager.test.mjs`: proxy, status and browser verification.
- `deploy/cloud/cloud.env.example`, nginx-systemd.locations.conf: distinct service
  credential and internal-route denial; no secrets entered.

## Deployment prerequisites and material limitations

See `docs/gallery-moderation.md` for final defaults, states, routes and commands.
Review a real migration dry-run and configure persistent private storage plus the
separate server-only service credential before any authorized production switch.
Historical registration must be coordinated with activating the public gate, or
unregistered old projects will correctly be hidden. Never restore old immediate-
public routes as rollback. No automatically generated secrets were imported.

Approval/publication and deletion coordination currently assumes one Cloud
execution process. Do not deploy multiple writers until cross-process locking is
implemented. Public resource cache revocation cannot recall already downloaded
copies; CDN purge is not integrated and requires verification if a CDN is used.
Offline backups remain subject to operator retention and deletion-ledger replay.

The storage audit reports unknown temporary/orphaned directories without deleting
them. A crash before a registered candidate commit can leave private orphaned
files; these need operator reconciliation, not automatic inference of ownership.
Deletion covers registered project versions, its legacy public directory, active
associated uploads and derived data. Unknown legacy backup directories cannot be
safely attributed without an explicit inventory; reconcile these before production
physical deletion is declared exhaustive.

The database is authoritative for admitted metadata and version selection. File
hashes are rechecked at approval/restore; deployment must keep accepted private
versions writable only by the application/authorized operator, not untrusted
external processes. Real disk-failure, OS-level process kill at every I/O point,
all video codec variants and the production Linux container have not been tested.
Production migration/deletion/deployment require separate authorization.

Subsequent authorized deployment: see `docs/gallery-production-deployment.md`.
Both services now run `20261211T043512Z-gallery-review`; the 20-item production
historical registration was separately approved and executed without rewriting
historical files. The earlier local-only status describes implementation time.
