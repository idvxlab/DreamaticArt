# Video generation and editing

Configure **Settings → Video model** with a Seedance Ark v3 base URL (including `/api/v3`), an independent key and the provider's exact model ID. Generation is disabled by default. No other service's API key is sent to the video endpoint. Saving configuration performs no paid generation.

Defaults (5 seconds, 16:9, 720p) are requests, not model capability claims. Optional capabilities are declared with exact `baseUrl` and `model` bindings in the advanced capabilities JSON; switching either invalidates the declaration. Native editing requires verified `videoEdit` and the Seedance 2.5 protocol family; video-reference regeneration requires `videoReference`. These are different operations. Models and proxies may reject unsupported requests.

Designer can plan images, videos or a mixed solution. Video sections contain Title, Introduction, Parameters JSON and Prompt. Image and first/last-frame modes reference planned image IDs; referenced images are delivered first. Seedance 2.5 first-frame generation follows the source image aspect ratio. The server rejects a conflicting requested ratio before submission. Posters are extracted locally and are not extra design works.

Builder calls `video_generate` for planned IDs. Task records in each run's `video-tasks` retain endpoint/model, redacted parameter snapshots, remote ID, status and local output hashes. Successful downloads are verified and reused. Interrupted polling/download resumes the same task. A submission with an unknown outcome is not automatically resubmitted: consult the provider's task list before starting a new revision. Cancellation is confirmed only when the remote API accepts it; running tasks may continue at the provider. Task records distinguish this from stopping local waiting. Explicit terminal remote failures require a new revision/task, rather than an implicit duplicate submission.

The editor accepts natural-language requests and explicit commands:

- `/trim START END` — seconds, exactly one video; produces a new MP4.
- `/mute` — removes audio in a new MP4.
- `/cover SECONDS` — keeps the original video bytes and associates a new poster.
- `/video DESCRIPTION` — generate video from one image, when verified.
- `/regenerate DESCRIPTION` — create a new video using a source video as reference, when verified.

The video tools panel provides trim and cover time controls and a mute action. Multiple inputs are not implicitly concatenated. Native modification and reference regeneration require distinct capabilities and clarification when ambiguous. No professional timeline, multi-track editing, subtitles or music mixing is implemented. Native Seedance 2.5 editing requires a 4–30 second source, adaptive ratio and duration `-1`; an explicit duration/ratio change is rejected. The actual downloaded geometry, duration and sound presence are validated, and unsupported preservation is reported rather than silently accepted. Inline generation references are limited to 30 MB. MP4/WebM/MOV import does not guarantee playback in every browser; trim/mute outputs use H.264/AAC MP4.

FFmpeg and FFprobe are packaged as platform npm dependencies, with optional executable path overrides. Media processing runs with argument arrays, no shell interpolation, a deadline and output limits. Generated downloads use public HTTPS addresses only, bounded sizes and no provider authorization headers. Local source files are not exposed on a public server.

Solutions publish all media and posters atomically into new versions. Recompose reuses files; other mixed-media revisions explicitly list reuse/edit/generate actions, retain unaffected materials and assign videos deliberately in fusion/split. Local cover edits retain their chosen poster when integrated into a solution. HTML/ZIP exports include local video and poster files; PDF renders video posters with a Video label. Publication still uses the existing 128 MB ZIP limit. The companion DreamaticSite checkout was unavailable in this workspace, so its receiving API/browser compatibility has not been verified.

Protocol references: [create task](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh), [query task](https://docs.volcengine.com/docs/ark/get-video-generation-task-api?lang=zh).

Validation uses real tiny media fixtures and mocked provider responses. It does not establish successful generation against a configured paid Seedance endpoint.


## CZ-API / New API compatibility

The supplied API token PDF documents `POST /v1/video/generations` with `prompt`, `images` (first/last-frame order), `duration` and a `metadata` object. Select `newapi-video` and an HTTPS base URL ending in `/v1` to use this contract. `seedance` continues to use the native task contract and provider-specific prefix, including a base ending in `/doubao/api/v3` for CZ-API. Do not combine a `/v1` base with the native task suffix unless the provider explicitly documents that route.

Both protocols accept flat or `data`-wrapped task responses, relay status aliases such as `submitted`, `NOT_START`, `IN_PROGRESS`, `SUCCESS`, and native lowercase statuses. Polling preserves the remote ID. Official `metadata.url` or native `content.video_url` links, including nested task data, take priority over relay download URLs. A missing/unrecognized state gets bounded polling rather than an immediate resubmission. Real progress is displayed only when reported. Definitive 4xx submission errors retain a safe provider explanation and stop repeated posts; Builder pauses on video tool failure rather than asking the model to skip missing works.

The workbench's Generated works card now includes native video players; manifest-linked posters are auxiliary covers and are excluded from the independent work list. `/assets/` supports byte ranges for local video playback and seeking. Historical successful videos and their existing native task records remain usable without regeneration.


When video is disabled or its model/API key is missing, new designs continue as image-only deliveries, even if video was requested. The enabled switch alone does not make generation available. The workflow converts unexpected, ungenerated Video sections into static key visuals with stable IDs and a supported image size. Resume applies the same fallback to saved plans and drafts; verified existing video assets remain reusable. No video generation tool is exposed to Builder while the service is unavailable. Mixed-media solution revisions likewise convert new video generation actions into images while retaining existing videos.
