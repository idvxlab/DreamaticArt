# Publication and sharing state correction

Deployed on 2026-12-11 at 20:54:29 Asia/Shanghai.
Both repositories use `20261211T125157Z-publication-share`.

## Cause

Cloud's authenticated owner receipt returned approval state but no approved
preview URL. Art reconstructed and persisted this receipt without previewUrl.
Consequently a project could show Published while Showcase disabled Share because
it lacked a link. Publish checked final selection/build eligibility but did not
exclude an unchanged approved or already-pending snapshot.

## Behavior

- Same approved version: Publish disabled; Share opens the current approved
  official Gallery presentation in a separate window/tab with noopener,noreferrer.
  Existing optional copy-link behavior is retained.
- Modified/new final version: eligible for publishing; a pending version is never
  shared as approved. A pending submission of that same version disables duplicate
  submission through the button. Returned candidates can be revised and submitted.
- A pending/returned update preserves the public approved version. Share is enabled
  when viewing that approved version, not a different pending version.
- Blocked, physically returned, deleting or deleted projects have no public share
  link. Loading or status-query errors prevent actions based on stale state.

Cloud returns approvedSubmissionId/pendingSubmissionId and previewUrl only while
publicState is published with an approved version. It uses the same approved entry
as existing public asset routing. Art verifies the response project ID, validates
the link is within that exact publication's /gallery-assets/ path on the configured
site, and makes it absolute. External origins, path escapes, queries and fragments
are not accepted as share URLs.

Art records submission-to-solution-version mappings in its existing private
publication ledger. They allow the latest submitted and currently approved
versions to differ without confusing the two. For existing approved submissions,
the saved most-recent version can be mapped when the same submission is returned
by the owner-status endpoint. If an older approved snapshot cannot be proven to
match a local solution, publishedVersionKnown is false and Share stays disabled
for that version rather than linking unrelated pending work. New uploads record
the mapping with their receipt. No historical work files or Gallery data migration
is required. Legacy local/desktop immediate-public receipts remain supported.

## Changed files

Art: project-publish.ts, api.ts, Showcase.tsx, App.tsx, project-publish.test.mjs,
showcase.test.mjs and publication-actions.test.mjs.
Cloud: lib/gallery-moderation.mjs and test/gallery-moderation.test.mjs.

## Verification

- Art server type check and frontend production build passed.
- Art publication server suite: 15 passed, including repeated status refresh,
  approved-vs-pending version mapping, blocked state, deleted identity and URL
  validation.
- Two browser suites passed: unchanged publication disable/enable state, page
  refresh, separate share window and opener isolation, changed/pending versions,
  existing preview/replacement and author attribution workflows.
- Cloud full suite: 104 passed, 1 optional registry snapshot skipped, no failures.
  New receipt tests cover pending, approval, pending update, return candidate,
  block/restore and physical return cleanup.
- Tests used simulated suppliers, temporary workspaces and mocked auth; no real
  account/publication operation or model call was made.

Deploy Cloud and Art backend/frontend together. No new schema or secrets are
required. Existing authentication, review gates, roles and physical cleanup policy
must be retained. Production staging passed 17 Art and 16 Cloud tests, both services restarted,
and public build hashes plus service/access checks passed. Live authenticated
publish/share interactions were tested with fixtures, not real user actions.
