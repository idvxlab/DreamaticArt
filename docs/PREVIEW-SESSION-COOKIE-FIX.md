# 编辑方案预览图片 401 排查（2026-12-10）

最近编辑方案任务 succeeded，最终选择指向正确的批次版本。以 root 和 Art 服务用户读取新旧版本全部成果均成功，文件摘要和 JPG 解码正常，HTML 引用完整。没有重新生成或修改作品。

根因是版本文件响应的 CSP `sandbox` 缺少 `allow-same-origin`。iframe 文档变为不透明来源，子图片请求不携带 SameSite=Lax 登录 Cookie，云端鉴权返回 401。此前不检查 Cookie 的模拟加载掩盖了问题；加入虚构 Cookie 和鉴权模拟后，新旧版本全部图片均失败，与截图一致。

修复仅针对静态版本文件响应：CSP sandbox 增加 `allow-same-origin`，显式加入 `script-src 'none'` 和 `connect-src 'none'`；原有默认资源、表单和基准 URL 限制继续保留。iframe 不启用脚本，Cookie 仍 HttpOnly，资源仍逐次鉴权和摘要校验。不修改 interactive preview 的脚本沙箱策略，不放开公共静态目录。

服务器实际成果 + 虚构登录 Cookie 浏览器模拟验证：编辑新版本7张图、父版本6张图恢复加载，无控制台错误。新增 `apps/web/test/preview-auth.test.mjs` 验证实际后端构建中的 CSP，图片携带 Cookie、脚本不能执行或调用 API。与版本集成测试合计7项通过。

本地 `apps/server/src/index.ts` 已修改并构建。生产发布被自动审批审查拒绝：用户本轮明确请求排查，尚未明确授权上传部署、停启 Art 和修改生产 CSP。未上传或修改线上代码；需用户确认上线后继续。发布仅需变更一个模块，不应恢复本地未回滚的自动重连前端。准备的脚本会比对除了单处 CSP 外没有其他差异，确认无活动生成任务后短暂重启，核对作品/配置和账本并支持失败回滚。

## 后续授权上线（2026-12-10）

用户明确授权立即上线并重启，已发布 `20261210T144356Z-preview-auth`，仅修改后端 `index.js` 的单处 CSP。部署脚本逐字节确认无其他代码差异，确认无活动生成后重启 Art。Art、Cloud、Nginx 均 active，健康接口通过，公网前端 HTML 不变，匿名受保护接口仍 401。

466 项作品/配置/前端及服务环境指纹、用户额度、任务和幂等收据均核对未变。未调用真实模型，未重生成图片。回滚备份：`/opt/dreamatic-art/backups/20261210T144356Z-preview-auth`；报告：`/opt/dreamatic-art/preview-auth-deployment.json`。此前审批拒绝已由本次用户明确授权解除；没有绕过审批执行。
上线后使用实际已部署 `index.js` 的 CSP、Art 服务用户、真实版本文件及拦截的虚构 Cookie 浏览器测试通过：编辑版本7/7图片、父版本6/6图片加载成功，无控制台错误。HTTP 全部为测试拦截，不使用真实用户身份，不写业务数据。
