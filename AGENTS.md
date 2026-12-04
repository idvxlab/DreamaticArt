# Dreamatic development rules

Dreamatic is migrating to an application-owned design Harness. Follow
`docs/系统改造.md` and record evidence in `docs/HARNESS-IMPLEMENTATION-STATUS.md`.
Researcher, Designer and document/image/showcase workflows use the native session entry; legacy execution and editing modules
still contain Pi dependencies until their migration is complete. Old project and
session compatibility is not required; never delete user data as part of the switch.
Do not copy or fork Pi runtime internals into this repo.

## Boundaries

- `apps/web`: React product UI and canvas only.
- `apps/server`: transport, session registry, assets, application policy, and native design runtime.
- `packages/project-data`: configuration validation and historical project display/export helpers; no agent execution.
- `.pi/skills`: reusable design knowledge; no old runtime tool contracts.
- `workspace`: runtime output; never commit generated runs.

Implement finite domain actions and the model loop from Dreamatic contracts.
Do not add new Pi runtime dependencies or claim complete removal while imports
remain. Designer evaluates planning only; Builder outputs do not feed its loop.
Keep user requirements separate from revisable assumptions. Reuse existing UI,
configuration, media, preview, export, and version services at their boundaries.


Use Markdown for model-readable context and stage handoffs. Do not ask models
to emit nested JSON plans or quote long design prose inside JSON strings. Compile
explicit Markdown nodes/dependencies into the validated internal execution DAG.
Keep JSON/JSONL for provider/API protocols and program-owned durable state only.

Researcher clarification has no question-count or conversation-round ceiling.
Ask progressively whenever intent or design-relevant details remain unclear.
Silence, partial answers and "continue" do not authorize default assumptions.
Automatic-call limits are per accepted user turn; retain cumulative usage.
