# DreamaticArt 云端上线计划

日期：2026-12-09（北京时间）

## 授权与目标

用户已授权部署上线，并指定 `nan.cao@gmail.com` 为管理员。

使用现有生产域名 `https://www.dreamatic.art`，工作台入口 `/art/`。服务器来自已有部署记录：`47.82.84.11`，官网使用 `/opt/dreamatic-site/current`、`dreamatic-site.service` 与 Nginx。实际现状须通过 SSH 重新核实，不能用历史文档替代上线检查。

## 当前进度

- 两仓库检查和生产构建通过，已按 `/art/` 发布。
- 生产服务、数据备份、Linux运行依赖与公网路由均已完成。
- 指定账号已核实为既有、邮箱已验证账号，并授予管理员权限；密码、稳定ID和默认3次额度保留。
- 生产Chromium桌面和手机浏览器验收通过，登录与后台保护、官网及Gallery正常，无页面脚本异常。
- 发布：`20261209T151936Z-cloud-art`；备份：`/opt/dreamatic-site/backups/cloud-art-20261209T151936Z-cloud-art`。
- 账号库和额度库完整性正常，现有官网及Gallery保持可用；未登录私有接口401，内部接口404。
- 模型Key尚未配置，应由管理员在后台设置；本次没有执行真实付费生成或发送测试邮件。
- 下方步骤保留为发布过程和后续运维参考；当前SSH访问已恢复，不再受认证阻塞。

## 上线步骤与验收门槛

### 1. 服务器检查

核实系统、CPU/内存/磁盘、Node、依赖、服务、端口、当前发布、证书和代理配置。通过只读 SQL 查找目标邮箱对应的用户 ID、昵称和验证状态，不读取密码哈希或会话令牌。

若目标账号不存在或邮箱未验证，报告具体情况，由账号所有者完成注册验证；不得创建弱密码账号或绕过邮箱验证。

### 2. 暂存与备份

将两仓库白名单发布包上传至独立暂存目录，验证 SHA-256，在新发布目录安装 Linux 生产依赖。构建或依赖验证失败时不得切换服务。

使用现有 SQLite 在线 backup 工具备份 Cloud 数据库并校验完整性，保存官网发布链接、受保护环境文件、服务单元与 Nginx 配置。若已有 Art 数据，按停写窗口做一致性备份。私密备份权限700，配置和数据库600。

### 3. 内网启动

沿用现有 systemd/Nginx，不迁移 Cloud 的账号库、Gallery、邮件配置或证书。

Art 使用专用用户，代码位于 `/opt/dreamatic-art/releases/`，持久配置位于 `/opt/dreamatic-art/config/`，工作区位于 `/opt/dreamatic-art/data/workspace/`，仅监听 `127.0.0.1:4310`。

在服务器本地生成共享服务凭据，不打印、不下载。启用 Cloud 的 Art 认证接入，为 Art 配置内部身份验证地址。保留既有生产 SMTP；不默认上传本地 `.env` 或模型 Key。

确认 Linux 上 sharp、FFmpeg 和必要浏览器依赖可用。内网健康检查、未登录拒绝访问、内部接口凭据校验均须通过。

### 4. 授予管理员

仅在目标账号核实及备份成功后执行：

```sh
node scripts/cloud-bootstrap-admin.mjs \
  /opt/dreamatic-site/data/auth.sqlite \
  /opt/dreamatic-art/data/workspace/cloud.sqlite \
  nan.cao@gmail.com

node scripts/cloud-bootstrap-admin.mjs \
  /opt/dreamatic-site/data/auth.sqlite \
  /opt/dreamatic-art/data/workspace/cloud.sqlite \
  nan.cao@gmail.com --apply
```

第一条仅核验账号，不创建 Art 数据库。第二条幂等授权管理员并记录审计；不增加既有额度、不修改密码。新启用用户仍默认3次。修正新建 Art 文件的服务用户归属。

### 5. 接入公网

在既有 HTTPS server 中包含 `deploy/cloud/nginx-systemd.locations.conf`。保留证书、官网根路由及已有域名跳转。

先执行 `nginx -t`，通过后再 reload。路由包括 `/art/`、Art API、私有成果和预览；Cloud 的认证、Gallery、showcase、releases 继续交由 Cloud。对外拒绝 `/internal/art/`。

### 6. 公网验收

- 官网首页、Gallery、下载及公开 API 正常。
- `/art/` 显示登录页，资源 URL 正确使用 `/art/ui/`。
- 未登录的项目、文件、生成、管理接口均拒绝访问。
- 内部身份接口不对公网开放。
- 管理员稳定 ID 与指定邮箱一致，角色为管理员；普通用户不具备管理权限。
- 用户实际登录后可打开后台；需要账号所有者自行登录，不伪造其生产会话。
- 默认3次额度、Key不回显、暂停和额度调整按先前测试契约工作。
- 未配置生产模型 Key 时明确说明生成服务尚需后台配置，不声称已完成真实生成验收。

### 7. 发布记录与回滚

记录发布目录、备份位置、服务状态、验证结果和管理员授权结果。

若切换失败，先移除新增公网 Art 路由并恢复此前可用 Cloud 发布及匹配配置；不无条件恢复账号数据库，避免丢失发布期间注册或密码变更。保留失败发布和数据库快照。任何数据恢复前先停写并核对账号撤销及额度记录。

## SSH 访问参考

通过 SSH 私钥，或由用户在本机终端建立共享 SSH 会话：

```sh
ssh -M -S /private/tmp/dreamatic-deploy-control \
  -o ControlPersist=1h -fN root@47.82.84.11
```

密码仅输入终端，不写入聊天、脚本或配置文件。此次实际使用带保活参数的 `/private/tmp/dreamatic-deploy-control-v2` 连接完成发布。
