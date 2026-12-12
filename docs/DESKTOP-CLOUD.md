# DreamaticArt 云端桌面版

## 使用与开发

`npm run desktop`（Windows 同样可用）直接启动 Electron，连接官方 HTTPS `/art/`。无需构建本地服务或设置供应商 Key。首次使用必须登录 Cloud 账号；桌面会话与系统浏览器独立。

新版数据目录是系统 appData 下的 `DreamaticCloudDesktop`，会话位于专用 partition。旧版本地 `Dreamatic` 目录不会删除、迁移或上传。新版 appId 为 `design.dreamatic.cloud.desktop`，不能使用旧版安装包和更新 feed 覆盖升级。

开发模拟服务可通过 `DREAMATIC_CLOUD_ORIGIN=http://127.0.0.1:端口` 指定；只在未打包时允许回环 HTTP，正式包固定官方来源。`DREAMATIC_DESKTOP_TEST_DATA` 用于隔离测试数据目录。

新增 Web 桌面适配需要部署对应 Web 构建：

```sh
DREAMATIC_WEB_BASE=/art/ npm run build -w @dreamatic/web
npm run desktop
```

当前未部署生产，旧线上前端仍可作为云端页面加载，但不会具备本次全部桌面界面适配。不要将本地测试截图当作生产界面。

## 交互与安全

macOS 关闭最后窗口后应用继续保留，通过 Dock 重开；Windows 关闭最后窗口即退出。两者退出均不取消已接受的云端任务。菜单支持重新连接、检查更新、新建项目（Cmd/Ctrl+N）及搜索（Cmd/Ctrl+K）。窗口位置在屏幕范围内恢复，侧栏开合与最近项目按账号记录；只恢复云端项目列表仍存在的项目。

云端模式检查失败显示本地无权限连接页。菜单重新连接重新核验模式，再加载工作台。会话每15秒及焦点恢复时校验，休眠唤醒时先隐藏私有工作台再重新校验。生成请求结果不明时沿用云端幂等与任务记录，不自动重发生成。

主窗口只有 `/art/` 与 `/art/admin` 顶层 frame 能调用有限 IPC。官网首页可用于注册和找回账号，但没有原生桥接。预览使用同一认证 session、独立无 preload 窗口，并继续遵守服务端沙箱。下载只接受可信同源链路或工作台 blob，使用保存对话框，保存完成后可显示文件位置。

退出服务端请求失败时保留页面并提示重试，不伪报撤销成功；成功后清除专用 session 站点数据、缓存和预览窗口。无本地密码或 Token 存储实现。草稿不持久化，输入区有未发送内容时离开需确认。

## 打包

```sh
npm run desktop:package             # macOS arm64 + x64，DMG 与 ZIP
npm run desktop:package:win         # Windows x64 NSIS，在 Windows 构建
```

配置位于 `apps/desktop/builder-cloud.cjs`，产物位于 `release/cloud/`，无本地 runtime extraResources。品牌图标来自既有 SVG 对应图标。首次构建需要下载目标 Electron 和平台打包工具；有网络要求。

在本机使用已安装的同架构 Electron 进行测试打包：

```sh
node node_modules/electron-builder/cli.js --config apps/desktop/builder-cloud.cjs --config.electronDist=node_modules/electron/dist --mac --arm64 --dir --publish never
```

**仅在已安装 Electron 与目标架构一致时使用此覆盖参数。** 支持目标为 macOS 12+（arm64/x64）、Windows 10+（x64）；最低版本与 Intel/Windows 实机尚需验收。Windows ARM64 不在首版范围。签名和公证使用 electron-builder 官方环境配置；真实凭据不得提交仓库。

原本地版打包保留为 `desktop:package:legacy` 与 `desktop:package:win:legacy`，其运行时和相关测试仍保留。原本地 UI 测试脚本仅供历史实现维护，不代表新版验收。

## 更新与回滚

独立 `cloud-release.json` 默认禁用更新；不会访问原本地版 feed，也不在退出时自动安装。新的固定 feed 路径为 `/api/releases/cloud-desktop/`，尚未发布；当前版本显示“更新尚未发布”。实现已解除对本地服务、worker IPC 与任务 gate 的依赖。

正式启用前需另行批准发布：准备独立元数据和制品、签名与公证、对应架构验证、首次升级和回滚演练，再将 release 配置 enabled 改为 true 并重建。云端包与网页更新相互独立。更新下载需用户同意，元数据必须包含大小与 sha512，下载和重定向限定独立可信 feed，禁止降级；安装前再次确认完成上传和草稿保存。更新全过程不得请求取消云端任务。

回滚测试版只替换桌面安装文件，不恢复或覆盖云端数据库。保留账号会话目录和旧本地数据，不向旧版本地应用更新源发布云端包。

## 检查与验收

```sh
npm run desktop:test
DREAMATIC_WEB_BASE=/art/ npm run build -w @dreamatic/web
npm run desktop:test:ui
node --test --test-concurrency=2 apps/web/test/*.test.mjs
```

测试需要监听本机回环端口并启动浏览器。桌面 UI 测试使用本机模拟 API 和假账号，不调用生产生成接口。

当前测试涵盖登录、失效后的私有界面卸载、退出 Cookie 清理、生成预览无桥接、云端模式 fail-closed、URL/IPC 信任边界、窗口恢复、缓存隔离、幂等保留和 SSE 重连。

发布门槛仍包括：真实账号完整生命周期、邮件、上传/媒体/Range/真实云端预览与发布联调、生成与额度实测、签名及公证、Windows/Intel Mac 实机、安装卸载和正式更新回滚。素材库上传已增加逐字节进度、取消和离开保护；其他上传入口继续复用原业务。侧栏支持宽度拖拽和键盘调整。云端模式接口新增兼容的桌面协议范围字段，老服务未声明范围时允许协议1；声明不兼容时客户端只显示升级页。该字段需配套云端发布。不能将未验证项描述为已完成。

## 故障排查

- 连接页：检查 HTTPS、网络及 `/api/cloud/mode` 是否返回 cloud:true；从菜单重试。
- 登录失败：区分凭据错误、身份服务不可用和额度/角色限制；不要将403当成未登录。
- 任务断线：重连后从云端快照恢复，不重复提交。
- 更新不可用：测试构建默认关闭更新，正式签名和独立渠道验收前不能安装更新。
- 无法构建其他架构：检查目标 Electron 下载和平台工具，不用本机 arm64 Electron 冒充 x64 产物。

## 本次执行记录

- 桌面测试19项通过，包含旧生命周期、更新校验和新增来源/IPC/协议边界。
- API、额度和上传测试13项通过；覆盖迟到缓存、SSE退避、上传进度/取消/401及网络失败幂等。
- 本机 Electron 模拟验收通过：登录、重启保留 Cookie、恢复侧栏宽度、失效隐藏工作台、退出清 Cookie、预览无桥接、非云端拒绝打开和不兼容协议提示升级。
- Web 与 server TypeScript 构建通过。根路径构建下本地配置应用测试通过。
- 完成 macOS arm64 未签名 `.app` 与 DMG，ASAR 清单确认无本地 runtime/service。DMG 完整性校验通过。
- 扩大 Web 回归发现旧夹具不匹配：输入区测试未调用现有 accepted 回调，已修正并通过；workbench 仍要求此前已移除的 Export/PDF 按钮，Showcase 旧用例在预览重试流程超时，未改产品行为以迁就旧断言。这两组仍不能记为通过。
- 全量浏览器测试需要按用途区分 `/art/` 和 `/` 构建；用 `/art/` 构建跑本地根路径配置测试会导致资源加载失败，切回根路径构建后已通过。
- 当前没有生产部署、真实账号或供应商请求，没有提交 Git commit，也没有发布安装包或更新渠道。

Windows 构建尝试：默认构建器下载长时间停滞；改用官方 HTTPS 下载并准备 SHA256 清单后，180秒内仅接收约16MB/158MB，下载超时。未使用不完整压缩包，未生成或验收 Windows 安装包。Intel Mac 未构建或实机验收，不能复用 arm64 Electron 冒充 x64。

## 启动页面改版

本地启动页使用随包提供的 SVG 品牌标识、CSS 和脚本，不依赖云端资源。连接中显示旋转等待图标；连接失败后停止动画并提供重新连接和官网入口；协议不兼容时显示检查更新入口。中文与英文单独显示，可切换，并在本次应用会话内保留语言选择。支持系统减少动态效果偏好和键盘焦点。

本地页面仅获得重试、打开固定官网、检查更新三项能力。主进程重复校验主窗口、顶层 frame 和确切本地页面 URL，不授予工作台或文件系统权限。云端页面加载有30秒超时；身份和项目权限仍由云端控制。

`npm run desktop:test:startup` 使用延迟的本机模拟服务验证真实等待动画、品牌资源、失败重试、语言切换、协议升级、900×600布局和桥接隔离。截图位于 `/tmp/dreamatic-startup-loading.png`、`/tmp/dreamatic-startup-error.png`、`/tmp/dreamatic-startup-upgrade.png`。启动测试和原云端登录回归均已通过。

## 登录前白屏修复

此前只等待文档加载事件，不能证明 React 登录界面已渲染。线上匿名只读排查曾观察到空的 `#root` 和较慢的脚本传输，后续一次访问确认真实登录页面结构可以渲染；未提交真实账号，也未将其记为真实登录成功验收。

现在加载云端时使用本地品牌 WebContentsView 覆盖主页面。preload 仅在顶层工作台检测到已启用的密码输入框、明确的错误信息或已渲染的工作台后，发送内部就绪事件。主进程核实来源后移除覆盖层；不再以 HTML 200 或 load 事件直接显示远端文档。45秒内不能就绪则回到本地错误页，提供重试；渲染进程退出也进入可恢复状态。窗口关闭时清理覆盖层和就绪请求，避免遗留等待及销毁对象异常。

`npm run desktop:test:render` 专门模拟：HTML已返回但脚本延迟时品牌等待层保留；登录实际出现后才移除；HTTP200且脚本抛错时能超时退回；重试后能显示登录。此测试、启动页测试、云端会话UI回归和19项桌面测试通过。开发测试可用 `DREAMATIC_DESKTOP_READY_TIMEOUT` 缩短等待，正式包固定45秒。

## Cloud 2.4.3 手动安装预览版

构建使用 Cloud 专用应用标识和 Electron 44.5.1。Cloud 版本通过构建参数 `--config.extraMetadata.version=2.4.3` 指定。打包应用进入官方 `/art/`，因此连接提示和项目资源更新由当前生产工作台提供。

安装包包含 Apple Silicon DMG、Intel Mac DMG、Windows x64 NSIS EXE 和对应的 SHA256 清单。本机测试 20 项通过，另通过登录界面、启动页和渲染就绪三组 Electron 验收。打包后的 Apple Silicon 应用复测进入了真实公网登录界面。Intel Mac 和 Windows 已检查包内架构和完整性，实机安装仍待验证。

macOS 包为 ad-hoc 签名、未公证，Windows 包未做 Authenticode 签名。此渠道提供手动下载，应用内自动更新保持关闭。正式签名、公证和实机验收是启用自动更新前的条件。
