# Performance audit fixes (2026-12-11)

This change preserves authentication, immediate authorization checks, quotas,
model scheduling, recovery, image storage, preview integrity and hidden features.
It does not deploy or modify historical projects.

## Implemented

- Unchanged Cloud identity profiles are read without acquiring an SQLite write
  lock. New/changed profiles still upsert without resetting quota or roles.
  Request limits and quota transactions remain persistent and unchanged.
- Run summaries skip unused document-list construction. File enumeration remains
  necessary for accurate asset counts; this is not a complete scan cache.
- Agent-session presentation cache uses 256-entry LRU eviction; eviction only
  discards derived views, never sessions or task state on disk. This is an entry
  bound, not a byte limit or a tenant lifecycle policy.
- Cloud JSON API requests have a 15-second deadline covering headers and body,
  combined with caller cancellation. No retry or reconnection system was added.
- Removed compiler-confirmed unused bindings/imports. Video-plan validation calls
  remain even when their returned values are unused.
- Companion DreamaticCloud changes use asynchronous bounded ZIP inflation and
  CRC validation yielding every 256 KiB, with periodic yielding while validating
  entry metadata. Existing archive limits, paths, CRC and publication queue remain.
  Its unused private ArrowDown component was removed; hidden download UI remains.

## Validation

Art server build, web production build, strict noUnused server check, and 28
selected quota/policy/recovery/image/project-file/solution-version tests passed.
Cloud production build and 22 publication/identity/queue/thumbnail tests passed.
The new tests verify unchanged identity checks cause zero SQLite row changes,
profile updates retain quota/roles, and large ZIP extraction permits timers to
run while preserving payload bytes.

A single local 32 MiB ZIP comparison on Apple M3 Max / Node 25.6.1 measured
maximum event-loop delay 262.67 ms before and 12.48 ms after, with total extraction
269.75 ms and 250.53 ms respectively. This isolates a blocking mechanism, not
production p95 or a throughput guarantee. Web build retains its existing large
chunk warning. Full repository tests were not run.

## Remaining audit work

Repeated filesystem scans, full reads for authenticated video Range responses,
long-lived tenant registries, global JSONL byte budgets, gallery indexing, and UI
code splitting remain separate work. Do not remove hashes, weaken authorization,
cache revocations, reclaim active/waiting/review tasks, or delete hidden features
as a shortcut. Safe Range streaming requires an explicit immutable-file and
same-open-handle integrity contract first.

Generated local build artifacts now reflect these changes; the checked-in
production baseline intentionally still describes the deployed release. Do not
rewrite that baseline as though a deployment occurred. Deploy only after a fresh
production comparison, retain the previous authenticated release for rollback,
and preserve all runtime data and secrets. No schema migration is required.

## Follow-up

- Overlapping run inventories now share only the in-flight computation keyed by
  workspace, summary mode and project ID. Results are removed on completion or
  failure; this does not cache a completed response or skip authorization.
- The separate historical session-file derived index is also capped at 256 items.
- Identity refresh cancels its prior request and cancels on unmount. Existing
  refresh triggers and authentication failure behavior remain unchanged; no
  automatic retry or reconnect was added.
- Cloud publication now explicitly invalidates its gallery metadata cache. A
  generation marker prevents a scan started before invalidation from repopulating
  the cache; waiting readers recheck after pending work completes. The existing
  five-second TTL remains for changes outside the publishing route.

New regression tests cover concurrent inventory sharing, tenant/options
separation, fresh results after edits, and immediate nested gallery metadata
visibility after explicit invalidation. Completed response caching, persistent
indexes, tenant eviction and integrity-sensitive Range streaming remain deferred
until their invalidation/lifecycle contracts have dedicated verification.

## Retention and loading follow-up

- JSONL indexes retain at most 16 MiB of serialized public source/tail plus 256
  entries, with LRU order. This is a source-byte budget, not an exact heap cap:
  parsed objects and in-flight results add memory. Larger histories are returned
  intact without retention. Append, replacement and truncation semantics remain.
- Cloud tenants are eligible for eviction after 30 minutes without requests.
  Response finish/close tracks references including long streams. Any running,
  waiting or review operation, registry execution or recent request prevents
  eviction. Disposal removes in-memory registry/preview instances only; persistent
  sessions and projects stay intact and initialize again on next access.
- Overlapping reads of the same workspace/project/version/file share a verified
  Buffer. No completed hash result is cached. Sequential requests still rehash;
  single-request Range read amplification remains intentionally unresolved.
- Cloud Gallery and retained desktop downloads are lazy chunks; Art administration
  loads only when opened. Existing download feature switches remain available.
  Initial bundle gzip sizes: Cloud about 95.15 kB (previously 98.63 kB), Art about
  185.41 kB (previously 194.10 kB). These are bundle measurements, not an LCP claim.

Full Range streaming remains a separate integrity design: same-handle streaming
alone cannot prevent bytes changing after a preflight hash. A verified immutable
snapshot or enforced write contract and lifecycle is needed before replacing
Buffer-based verification. Persistent gallery indexes likewise require an update
contract for manual filesystem changes; current TTL and publication invalidation
remain authoritative. No production baseline has been rewritten or deployed.
