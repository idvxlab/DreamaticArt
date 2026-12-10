> 历史记录：本地运行代码已按 2026-12-10 线上单 Key 版本重新对齐。本文中的后续实现或发布不能视为当前启用状态，请以 [本地与线上对齐记录](LOCAL-PRODUCTION-SYNC.md) 为准。

# 云端生图地址授权修复

## 原因

`https://api.openai-hub.net/v1` 是合法 HTTPS API 地址。云端 `CloudRuntime.validateConfig` 除字段格式校验外，还按部署变量 `DREAMATIC_PROVIDER_ORIGINS` 验证目标 URL 的 origin。生产此前仅允许 `https://api.openai.com,https://apicz.boyuerichdata.com`，缺少该新服务。保存及连接测试会在发起上游调用前返回 `PROVIDER_ORIGIN_DENIED`，这不是供应商返回的错误，也不是 API Key 内容问题。本地 dev 模式不经过云端管理员入口，因此行为不同。

## 计划与修复

1. 为生产允许列表追加用户指定的精确 origin `https://api.openai-hub.net`；界面仍可填写完整 API base `https://api.openai-hub.net/v1`。
2. 新增 `apps/server/src/provider-origins.ts`，统一配置保存和只读连接检测校验，允许列表项两端空格及根路径尾斜杠；继续拒绝未知域名、相似域名、不同协议/端口、嵌入凭据和非 HTTP(S) 地址。
3. 不接受带业务路径的允许列表项，不开放通配符，不绕过部署授权。新供应商仍由部署人员明确加入允许列表。
4. 为前端 `PROVIDER_ORIGIN_DENIED` 增加中英文可操作提示，解释 origin 与 `/v1` 区别。
5. 通过模拟测试后发布，备份原服务环境文件，验证重启后实际进程加载新允许列表；保持模型 Key、现有生图地址、额度及历史作品不变。

## 验证

- 新增域名策略测试 3 项：合法 `/v1` 及接口路径、空格/尾斜杠归一化、拒绝越权地址、云端图片地址与自定义接口使用一致校验。
- 云端 HTTP 与额度前端测试 7 项通过。
- 服务器构建、Web 类型检查、`/art/` 生产前端构建及 `git diff --check` 通过。前端保留原有包体积提示。
- 未向该供应商发送真实 API Key 或生成请求；供应商模型支持、账户权限及连通性需在保存配置后按实际服务验证。

## 上线结果（2026-12-10）

- 发布版本 `20261210T063918Z-provider-origin`，回滚旧版本 `20261210T055638Z-model-key-pools`。
- 备份 `/opt/dreamatic-art/backups/20261210T063918Z-provider-origin` 含原 `service.env`，权限 600。
- 已读取运行进程的允许列表并验证 `https://api.openai-hub.net/v1` 通过新版策略；未发起供应商请求。
- Art、Cloud、Nginx 全部 active；HTTPS 入口及新静态资源返回 200，匿名访问受保护接口返回 401。
- 1,354 个历史文件、模型配置目录、额度和任务状态保持不变；只有服务环境的供应商允许列表按本次授权增加域名。
