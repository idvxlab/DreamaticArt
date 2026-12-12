# Gallery inline management actions

This update was deployed to production on 2026-12-11 (Asia/Shanghai).
Release: `20261211T053830Z-gallery-actions`. Cloud uses a new release directory; Art receives
a frontend overlay without restarting its generation service.

## Administrator workflow

The public project list exposes Preview, Block/Restore, Return and Delete on one
row. No detail dialog or embedded preview is opened. Published preview links use
the current approved Gallery entry in a new browser tab/window with noopener and noreferrer. Nonpublic/review
versions use the existing authenticated private preview route and sandbox headers.
Pending review still has explicit Approve and Return candidate controls; returning
an update candidate continues to preserve the existing approved publication.

Block removes public visibility and denies public asset access without deleting
files. Restore is available for blocked projects with an approved version.

Return (take_down) now immediately denies public access, enqueues durable physical
cleanup, and finishes as returned. It removes all website-hosted public/private
versions and derived files using the existing bounded deletion worker. It retains
owner, update credential, project title and creator, return reason, submission
metadata and audit history. Removed submissions have empty entries/covers and zero
stored bytes, so their old preview links are unavailable and storage reconciliation
does not mistake these intentional removals for corruption. Art source projects
are never touched. A revised submission retains the publication identity, requires
fresh approval, and cannot reuse an old approved snapshot.

Return requires a verified owner and the exact project title plus a reason. Legacy
unowned projects show a disabled Return control with an explanation; Block and
Delete remain available. Delete keeps its existing permanent tombstone behavior,
reason and exact-title confirmation. There is no bulk destructive action.

## State and failure handling

The shared worker uses the existing deleting/delete_failed states with an added
`deletions.target` column (`returned` or `deleted`; old blank values mean deleted).
The additive, idempotent schema upgrade is performed by the existing store setup.
During cleanup, uploads, approvals, restores and previews remain unavailable.
Failure remains private and can retry the same target through Retry removal.
A new permanent delete cannot silently change an incomplete return's target.
Completed cleanup records can be replaced by a subsequent deliberate cleanup job,
allowing permanent deletion after a returned project is resubmitted and approved.

Owner status includes the cleanup target. Art explains the return/file cleanup and
blocks resubmission until it completes. Afterward the author can see the reason
and submit revised work through the existing publication workflow.

Backup deletion ledgers now include current returned-cleanup decisions and their
target. Replaying them denies access before removing restored files again. It
retains ownership for returns; ordinary deletion ledger records still permanently
delete. The ledger format remains schemaVersion 1 with optional target, defaulting
to deleted for earlier records. New schema must be initialized before exporting a
ledger with the updated tool.

## Validation and deployment boundaries

- Art type checking and production build with `/art/` base passed.
- Chrome mock-data tests cover Chinese/English, 1440/900/390 px layouts, 25-row
  scrolling, one-row button placement, new-tab shared preview (admin page retained, opener isolated), no detail modal,
  blocking/restoring, ownerless return restrictions, exact-title destructive
  confirmations and fixed candidate ID/digest approval.
- Cloud syntax checks and build passed. Full Cloud suite: 101 passed, 1 optional
  paired-registry snapshot test skipped, no failures.
- Cloud regressions exercise all-version physical return cleanup, sibling
  protection, retained ownership/credential, reasons, idempotency, revised
  submission and approval, subsequent deletion, unsafe-path failure/retry, and
  target-aware backup replay.
- Tests use temporary files/mocked accounts and no real model calls or real
  project deletion.

Deploy the Cloud backend and Art frontend together; this is no longer a
frontend-only update. Back up the moderation database before the schema upgrade.
Do not roll back to a worker that ignores cleanup target: it would treat a pending
return as permanent deletion. Keep the target-aware worker and visibility gate
when rolling back presentation changes. Do not overwrite newer moderation or
cleanup decisions with an older database. Physical file removal is irreversible
through code rollback. This work does not authorize deleting or returning real
projects as deployment smoke tests.
