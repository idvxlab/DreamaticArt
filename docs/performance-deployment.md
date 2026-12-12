# Performance fixes deployment

Release: `20261210T172019Z-audit-fixes` (2026-12-11, Asia/Shanghai).
Both Art and Cloud now run this release on `www.dreamatic.art`.

No independent staging service was found. Acceptance used isolated local mock
workspaces and Linux tests in new server release directories before switching
production. No production model calls or real-user generation tests were made.

- Art: full build and 43 selected auth/quota/recovery/session/image/preview tests
  passed locally. Cloud: build and syntax checks passed; 87 tests passed, one
  paired-registry snapshot skipped because its expected development repo was absent.
- New Linux directories passed selected Art and Cloud isolation tests with Node
  22.23.3 before activation.
- Public HTML and main JS/CSS checks passed for `/` and `/art/`. Gallery responded.
  Anonymous project/config/admin/identity requests returned 401.
- All 155 payload files matched their local SHA-256 after activation.
- Both services and Nginx reported active; no schema migration was performed.

Initial activation checks caught an incorrect Art build base (`/` rather than
`/art/`). Both attempts automatically restored the old code without restoring old
user data. Art was rebuilt with `DREAMATIC_WEB_BASE=/art/`, and packaging now
asserts the cloud asset prefix. The final activation passed public asset checks.
Future cloud builds must preserve this setting; local/desktop retain their base.

Previous code directories, retained for rollback:

- `/opt/dreamatic-art/releases/20261210T144356Z-preview-auth`
- `/opt/dreamatic-site/releases/20261210T081205Z-performance`

Restricted backup directory:
`/opt/dreamatic-art/backups/20261210T172019Z-audit-fixes`.
It contains consistent transactional SQL snapshots of Art/auth/views databases,
previous release pointers and deployment results. Secrets remain in their original
protected files; this release did not overwrite them or project directories.

Rollback is a code rollback only: first check for running/waiting/review operations,
stop Art and Cloud in a controlled window, atomically point each `current` symlink
to the corresponding previous directory, start Cloud then Art, and recheck health,
public resources and authentication. Do not restore old database snapshots over
current accounts, revocations or quota. No Git commit or push was performed.

The single-request video Range implementation remains unchanged; this release
includes only overlapping verified-read coalescing. Long-term production memory
and latency benefits require monitoring over real usage and are not established
by short acceptance tests.

Post-deploy Chrome verification: desktop (1440 px) and narrow layout (390 px)
loaded homepage, Gallery and the Art sign-in page: six page checks, zero script
errors and zero HTTP 5xx responses observed. Authenticated production generation,
admin editing and a full end-user workflow were not exercised; those remain
covered by mock/local and isolated Linux tests rather than real-user acceptance.
