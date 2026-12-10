# 额度提醒与作品品牌署名

## 行为

- 云端生成不再弹出额度预占确认。有可用次数时直接提交。
- 可用次数和预占次数均为零时，提交生成提示额度已用完。已有任务的补充输入仍由服务端确认授权，避免预占最后一次额度后无法继续任务。
- 保留账号暂停、并发、服务端额度校验，以及网络重试的幂等键机制。
- 工作台作品预览、网站作品列表和详情、ZIP 展示页面与 PDF 页脚统一使用 `Design by Dreamatic·Art`。
- 展示署名不再列出推理或生图模型名称；作者、日期与分页保留。
- 模型调用记录和项目元数据继续保留。此修改针对展示署名，不属于删除模型元数据或修改管理员配置。
- ZIP 在校验原始输出后修改导出副本，替换带 `data-dreamatic-models` 标记的历史署名；原项目及校验凭据不修改。重复添加品牌署名不会重复出现。

## 验证

- `node --test apps/web/test/cloud-generation.test.mjs apps/server/test/design-credit.test.mjs apps/server/test/project-export.test.mjs`
- `node --test apps/web/test/showcase.test.mjs`（需要本地端口与 Chromium）
- Cloud 仓库：`node --test test/design-credit.test.mjs test/models.test.mjs test/publish.test.mjs`
- 两个仓库的相关类型检查与构建。

## 发布范围

已于 2026-12-10（北京时间）部署上线，版本 `20261209T181824Z-brand-credit`。网站作品列表与详情使用新署名；未批量改写已发布的静态 HTML、旧 ZIP 或旧 PDF。历史文件保持原样，新导出或重新发布的副本使用新署名。内部元数据仍可能包含模型信息。


## 线上发布记录

- Art：`/opt/dreamatic-art/releases/20261209T181824Z-brand-credit`，`current` 已切换到此版本。
- 前一 Art 版本保留在 `/opt/dreamatic-art/releases/20261209T151936Z-cloud-art`。
- 备份：`/opt/dreamatic-art/backups/20261209T181824Z-brand-credit`，包含网站旧前端归档和历史文件摘要。
- 仅更新两个前端和三个后端编译模块；未改认证、管理员身份、额度账本、模型配置或数据库结构。
- 发布时短暂停止并重启 Art 服务；Cloud 与 Nginx 保持运行。三个服务均为 active。
- 前后核对 1,146 个历史文件的 SHA-256，全部一致；首页及 Art 的新版 JS、CSS 返回 200，匿名私有接口返回 401。
- 服务器报告：`/opt/dreamatic-art/brand-credit-deployment.json`。
- 回滚时先确认无活动任务，停止 Art，将 `current` 原子切回前一版本；从备份 `cloud-dist.tgz` 恢复 Cloud 的 `dist/index.html`，再启动 Art 并复查健康与登录保护。旧静态资源保留，无需删除或恢复业务数据。不要将旧代码覆盖到持久数据目录。
- 线上浏览器验证：1440px 桌面与 390px 手机登录页正常，作品目录各检查 18 项品牌署名；无横向溢出或脚本错误。实际部署模块的署名替换、PDF 页脚及前端额度提示文案检查通过，未调用真实生成服务。
