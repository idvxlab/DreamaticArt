# 官网首页登录跳转上线（2026-12-11）

官网首页顶部登录成功与“开始创造”登录成功统一跳转固定站内地址 `/art/`。已登录用户主动访问首页不强制跳转；Gallery 普通登录行为不变。首页注册成功建立会话也沿用认证成功回调。

- 官网源代码：`DreamaticCloud/src/Auth.jsx`；本地中英文、桌面/手机及 Gallery 回归通过，构建、检查、diff 检查通过。
- 前端发布标识 `20261210T162154Z-home-login-art`（UTC），北京时间 2026-12-11。
- 官网服务代码发布目录仍为 `/opt/dreamatic-site/releases/20261210T081205Z-performance`，只更新 dist 当前 HTML 和新哈希资源。
- 入口备份 `/opt/dreamatic-site/backups/20261210T162154Z-home-login-art`，报告 `/opt/dreamatic-site/home-login-art-deployment.json`。
- 当前官网资产 `index-BTSGdNvk.js`、`index-B3eHspp-.css`，公网 HTML/资源200，受保护接口匿名401。
- 官网和 Art 服务 PID 均不变；不改后端、配置或业务数据库，不发起模型请求，保留现有 JPG 与预览修复。
