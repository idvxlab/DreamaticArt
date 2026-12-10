# 自动重连前端回滚（2026-12-10）

按用户要求恢复新增自动重连功能上线前的前端入口，恢复源为 `/opt/dreamatic-art/backups/20261210T111002Z-auto-reconnect/index.html`。

- 前端回滚标识：`20261210T142102Z-manual-reconnect`。
- 后端仍为 `20261210T102339Z-jpg-storage`，PID 未改变，无服务重启。
- 当前 HTML 引用 `index-D_plX-I-.js`、`index-wcUfJdVP.css`，HTTPS 页面及资源验证通过，健康检查正常。
- 新增自动重连协调器下线；原有定时数据刷新与浏览器 EventSource 默认行为按旧版本保留，不能表述为关闭所有自动网络请求。
- 未写数据库或模型配置，未调用真实模型，JPG 保存、单 Key 调用及任务保持现状。
- 回滚前入口备份：`/opt/dreamatic-art/backups/20261210T142102Z-manual-reconnect`；线上报告 `/opt/dreamatic-art/manual-reconnect-rollback.json`。
- 本次仅恢复线上静态入口；本地自动重连源码尚未同步回退，现有生产基准已不代表线上当前前端。后续不得直接本地构建部署而意外重新启用，需先核对并同步源码。
- 已打开页面需刷新以加载旧前端。

后续更新（2026-12-11）：本地自动重连源码现已同步移除；生产基准更新至预览修复后端及本次手动重连前端，125 项文件校验一致。上文“本地尚未同步”为当时历史状态。
