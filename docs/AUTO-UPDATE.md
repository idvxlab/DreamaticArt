# Desktop automatic updates

Automatic updates are available only in the Windows and macOS desktop applications. Source Web/dev installations retain their original startup and manual maintenance workflow: no updater UI, version polling, administrator tokens, source replacement, or managed launcher.

## User interface

Open Settings → System updates, a separate tab beside System parameters. The page shows the installed version, update status, release notes, automatic-checking switch, last check and manual Check for updates. It uses the existing Settings palette, typography and controls. Preferences apply immediately; the update tab has no Save configuration button. System parameter fields, examples, advanced section and persistence behavior remain the same as origin/dev.

Desktop checks the official website about 15 seconds after launch and every six hours. Checks request metadata only. A small application notice announces a new release without taking focus. Download and update explicitly authorizes download, verification, installation and restart once work is saved. Remind me later delays reminders 24 hours; Skip this version suppresses that release until a manual check.

Download progress reports actual transferred bytes. Unquantified preparation/installation uses indeterminate progress. Cancel download or Return to editing is available before installation begins. No deployment administrator token is needed. Operating-system permission dialogs, if required by the installation location or installer, are not bypassed.

## Installation support

| Installation | Automatic installation |
| --- | --- |
| macOS arm64 installed official signed app | electron-updater / Squirrel.Mac with signed ZIP |
| Windows x64 installed NSIS | electron-updater with publisher signature verification |
| Application running from mounted DMG | Move to Applications before updating |
| Unwritable installation directory | Correct permissions before retrying |
| Windows portable ZIP | Install the official NSIS version first |
| Electron development run | Checking allowed; installation disabled |
| Other architecture | Disabled unless an exact supported package is published |
| Source Web/dev | No update feature; existing source workflow unchanged |

An old app without this updater must first be manually upgraded to a release containing it. Historic releases without complete updater metadata remain available for manual download but cannot be installed automatically.

## Safety and persistence

Checks, downloads and install state belong to Electron's main process. A narrow IPC bridge validates the main application frame and origin before accepting commands. The renderer cannot supply installer URLs, local paths or shell commands. Desktop pages acknowledge saved work over IPC; there are no Web update HTTP endpoints.

The local desktop server waits for design/editor tasks, publications, exports and active requests to finish. Editing freezes briefly while pending canvas writes flush. Failed saves, unsubmitted settings and text drafts block restart. Return to editing lets the user finish and save. After all acknowledgements, the task barrier seals new operations, the service exits gracefully and the native updater installs/relaunches the app. .env, credentials, workspace, projects and media remain in the external application data directory.

Update state is persisted in the desktop data directory. After interrupted preparation it reports a retryable error; after launching the target version with a healthy local service it reports success. Native integrity/signature errors prevent installation. Detected install errors restart the app with an error state. This is not a general binary/data rollback system: if a newly installed version cannot start, close it and reinstall the previous official signed installer while preserving the external data directory.

Only data schema 1 and releases declaring migrations:false are accepted. Automatic irreversible data migration is not implemented.

## Official release metadata

The application reads `https://www.dreamatic.art/api/releases/latest`. The website preserves its original download fields and adds `update` when the corresponding GitHub stable release has a valid `dreamatic-update.json`:

```json
{
  "schemaVersion": 1,
  "version": "2.4.2",
  "tag": "v2.4.2",
  "revision": "<40 lowercase hex characters>",
  "publishedAt": "<ISO date>",
  "notes": "Plain text release notes",
  "releaseUrl": "https://github.com/idvxlab/DreamaticArt/releases/tag/v2.4.2",
  "compatibility": { "dataSchema": 1, "migrations": false },
  "assets": [{
    "name": "DreamaticArt-2.4.2-mac-arm64.zip",
    "platform": "darwin", "arch": "arm64", "kind": "mac-zip",
    "size": 123456,
    "sha512": "<base64 SHA-512>",
    "url": "https://github.com/idvxlab/DreamaticArt/releases/download/v2.4.2/DreamaticArt-2.4.2-mac-arm64.zip"
  }]
}
```

Windows uses platform win32, arch x64, kind nsis and the exact-version EXE name. No source updater artifact is generated or accepted. All referenced assets must actually exist at official URLs with matching sizes. Missing platform packages, stale cache, unknown schema/compatibility or invalid hashes disable installation. Version comparison is numeric; historical vX.Y.Z-release and vX.Y.Z-release-tag are stable aliases, while actual prereleases and downgrades are excluded.

The website provides a pinned generic updater feed at `/api/releases/update/:tag/:platform/:arch/latest-mac.yml` (macOS) or `latest.yml` (Windows). JSON output is YAML-compatible. Electron verifies that the feed's exact version, file, size and SHA-512 match the approved release before downloading. If latest changes while preparing, the old pinned tag fails closed and the user checks again.

HTTPS official metadata is the release-authority trust anchor. SHA-512 verifies integrity and platform code signatures authenticate binaries. Downloads are restricted to the official website, official GitHub release paths and reviewed GitHub asset CDN hosts. Website `lib/update-protocol.mjs` must remain synchronized with Art's `apps/server/src/update/protocol.mjs`.

## Release preparation (operator only)

1. Commit matching root/desktop versions and lockfile and tag the exact clean release revision. Runtime version comes from the built application, not README.
2. On arm64 macOS run `npm run release:mac`. It produces the existing verified DMG plus the ZIP required for Squirrel.Mac. Use real Developer ID signing (CSC_NAME / CSC_LINK / CSC_KEY_PASSWORD) and notarization (APPLE_API_KEY / APPLE_API_KEY_ID / APPLE_API_ISSUER). Keep app ID, signing team and designated requirement continuous. Ad-hoc builds cannot install updates.
3. On x64 Windows run `npm run release:win`. Configure electron-builder signing credentials and set DREAMATIC_WINDOWS_PUBLISHER to the exact certificate publisher. Keep identity continuous. Signature verification is enabled.
4. Collect exact-version mac ZIP and Windows EXE files in release/, write release/release-notes.txt, and run `npm run release:manifest -- <tag>`. This creates dreamatic-update.json with SHA-512 checksums; it does not generate source upgrade archives or upload anything. Confirm all intended platform assets are included.
5. Test an old signed installation upgrading to the signed candidate on each real OS, including system permissions, file occupancy, busy tasks, failed saves and installation failure. Upload all referenced desktop artifacts and the manifest to the same stable release as a separate operator step. Deploy the website API separately. Never mutate published assets.

The release commands disable publishing. This work does not deploy the website, create a release, install into the current application or modify real user projects.

Implementation reference: [electron-builder v26 automatic update documentation](https://www.electron.build/v26/docs/features/auto-update/). Desktop dependency: electron-updater 6.8.9.

## 系统参数与 dev 分支对齐

已获取并核对 origin/dev（3b43f43d），系统参数的字段定义保持一致。桌面端基础区为：DreamaticSite 地址、工作区目录、任务期间防止闲置休眠（Web 端沿用原逻辑隐藏此桌面选项）。

高级区保留全部 14 项：按角色批准的 Skill 路径、Builder 生成超时、模型生成超时、模型总响应超时、服务端口、图片生成重试次数、图片生成超时、图片响应体闲置超时、图片批次并发数、全局图片并发数、模型首次输出超时、Researcher 首次输出超时、模型流式闲置超时、图片响应字节上限。

显示方式保留 dev 的双列表单、字段环境变量名、示例、帮助文字、原有输入/下拉控件和“高级”折叠区；窄屏沿用单列布局。系统更新为桌面端独立 Tab，更新偏好即时生效，不进入参数保存表单。更新页与提示使用既有字体、灰绿背景、深色主按钮及绿色状态提示；不会更改其他模块的通用状态词翻译。
