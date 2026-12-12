# New-project admission while generation is active

Cloud mode admits one generation workflow per account. New project creation now
checks the authoritative operations ledger before writing a session or draft.
`running` includes queued/provider-retry/cancelling work until confirmed settlement;
`waiting` and `review` also prevent creation. Terminal operations and idle drafts
do not. Account suspension and allowance checks still apply when there is no
blocking operation. Local/desktop behavior is unchanged.

A 409 `PROJECT_IN_PROGRESS` includes only the current user's blocking project ID
and state. The workbench shows a bilingual modal with return-to-project and close
controls, Escape support, and focus restoration. Creation is checked on each POST
rather than trusting a cached balance or cached running state. Unavailable auth or
other failures do not proceed with creation. No automatic retry, stop-and-create,
queueing, additional quota reservation or model invocation is introduced.

Draft admission is guarded for the duration of filesystem writes; `reserve()`
checks the same account guard before starting new work. The guard is released in
finally. This relies on the existing single execution instance and shared
CloudStore, and must be replaced with cross-instance coordination before scaling
Art to multiple execution processes. SQLite still serializes generation quota
transactions. The new guard creates no schema or persistent quota records.

Existing drafts remain readable/editable. Rejected instruction submissions retain
text and attachments: composer clearing occurs only after a successful server
response. Busy/review errors include the blocker and open the same modal rather
than an unrelated connection or zero-balance warning. Local optimistic message
entries are removed if the request was not accepted.

Validation uses mock identity/providers and temporary databases. Store/HTTP tests
cover running/waiting/review, task-before-quota precedence, isolation, terminal
release, concurrent admission versus reserve, and unchanged project counts/quota
on rejection. Browser regression `apps/web/test/project-busy.test.mjs` covers both
languages, a zero available balance with a reservation, blocked new creation,
retained instruction input and return action. These implementation tests did not deploy or call real models. Subsequent
authorized production activation is recorded below.

## Deployment

Released `20261211T004933Z-project-admission` to Art on 2026-12-11
(Asia/Shanghai). Previous release:
`/opt/dreamatic-art/releases/20261210T172019Z-audit-fixes`.
Cloud remained on its existing release and its service PID did not change.

Before activation, no running/waiting/review operations existed. The new Linux
release directory passed store/HTTP/policy/recovery tests using simulated identity
and temporary files. Activation checks passed health, public `/art/` HTML and
main JS/CSS, and anonymous requests to identity/sessions/projects/admin returned
401. All 117 payload files matched their hashes; quota/user/receipt/operation
records were unchanged across activation. No migration or real model call occurred.

Restricted backup and deployment report:
`/opt/dreamatic-art/backups/20261211T004933Z-project-admission`.
A consistent transactional SQL snapshot and previous release pointer are retained.
Rollback should restore only the previous Art code symlink in a controlled window,
after checking unsettled operations; do not restore old quota/account data over
new activity. The deployment script automatically restores previous code if its
activation checks fail.

The local production-code baseline now reflects this release. No Git commit or
push has been performed.

Public browser sweep limitation: the broader post-deployment sweep timed out
navigating to the unchanged Gallery page. Server-side public HTTP checks for
Gallery and Art returned 200. This timeout is not counted as a passed browser
check; authenticated live task creation was intentionally not exercised.
The focused Art browser navigation retry also timed out from the local browser.
Consequently no post-deployment public browser pass is claimed. Linux isolation,
mock browser behavior, server-side public HTML/assets/auth checks, file hashes and
service health passed; client-network/browser reachability remains unverified.
