# 原生 Harness 实施记录

日期：2026-12-03。实施规范：`docs/系统改造.md`。

## 当前状态

**当前新建对话已接通原生 Researcher → Designer → 程序化 Builder → 结构化版本提交。** 文档与静态 Showcase 已通过模拟模型的端到端测试，图片工作流复用现有请求服务并通过本地假响应验证；文字生成视频已接通现有作业服务；关闭、缺配置或参数冲突时阻塞，引用帧模式仍未开放。Pi 依赖仍在旧流水线、编辑及部分共享模块中，尚不是零 Pi 发行版。下文前两批记录为实施过程快照，最新进度以文末日期记录为准。

本轮没有改动用户已有的文档删除，也未修改已有项目数据。

## 已核对的入口与依赖

- `session-registry.ts → design-pipeline.ts → agent-session.ts → @earendil-works/pi-coding-agent` 是当前执行链；注册表初始化还读取 Pi 历史会话。
- `solution-intent.ts`、`solution-model.ts`、`solution-revision.ts`、`solution-showcase.ts`、`solution-video-revision.ts`、`image-edit-base.ts`、`video-edit.ts`、`editor-agent.ts` 需要替换调用器。
- `skill-policy.ts` 和 `showcase.ts` 使用 Pi 工具/技能类型及工厂，必须解耦后才能移除包；不能直接删包导致现有产品无法构建。
- 复用入口已确认：`AgentPanel`、`ProjectOverview`、`DocumentViewer`、`RunStatus`、`CompletionSummary`、`Canvas`。当前尚未改动这些界面。

## 本轮已新增

- `native/contracts.ts`：独立领域类型、任务状态、产物规格、契约和评估。
- `native/validation.ts`：规范化哈希、DAG 校验、端口/引用校验、三维检查与能力门禁。
- `native/plan-actions.ts`：内容修订与评价事件分离、修改后评价失效、冻结检查、状态操作映射。
- `native/store.ts`：单实例串行写入、同步落盘日志、快照缓存、命令去重、序号与 fencing 校验、哈希链校验、尾部不完整记录隔离。**尚未实现跨实例文件锁或进程租约，暂不可用于多写者部署。**
- `native/model-client.ts`：有限非流式 Chat Completions / Responses 请求、超时与取消、有限响应体、截断拒绝、原始 usage 保留。**流式输出、视觉输入、预算账本和响应空闲计时尚未接入，不能替换当前产品调用器。**
- `native/builder.ts`：固定规格调度、依赖等待、并发上限、验收后成功、缓存验证及未知远程作业拒绝盲目重发。**尚无真实媒体工作流、远程作业查询、重试策略、资源分类配额和正式交付提交。**

## 验证证据

- 改动前 `npm run check`：通过。
- 新增模块后 `npm run check -w @dreamatic/server`：通过。
- `npm run build -w @dreamatic/server`：通过。
- `node --test apps/server/test/native-foundation.test.mjs`：5 项通过。
- 测试包含损坏日志/不完整尾恢复、冲突命令、重复命令、过期 owner、评价门禁、图变更失效、依赖循环、并发调度、缓存失效、未知远程作业、两种模拟 HTTP 协议与截断/过大响应。
- 未执行真实付费调用；未宣称完成 UI 或安装包验收。

## 尚需完成（不属于已交付功能）

P0 清单需要继续核对所有 CLI/桌面和资产入口。P1 需完成进程锁/租约、对象耐久顺序、状态转换校验和预算账本。P2/P3 需实现有界 Researcher/Designer 动作循环、研究报告与技能读取，再接原对话。P4 需接真实媒体工作流、人工验收、版本服务 DeliveryBundle。P5 需接事件投影、NDJSON/SSE 重连、工作文件预览与原生总结。P6 需实现新索引隔离、替换全部编辑调用、移除 Pi 直接和间接包。P7 需完整检查、UI 观察、干净安装和桌面包扫描。

在上述事项完成前，不修改 AGENTS.md 宣称 Pi 已被移除，不提供虚假的 native 默认入口或成功占位产物。


## 第二批：原生 Researcher 纵向接线

### 已实现

- SessionRegistry 不再 import Pi 或 design-pipeline，不再扫描旧注册表及 Pi 会话；新对话写 `native-sessions.json`。
- Researcher 实现有限 JSON 动作：关键问题、搜索来源、报告提交。多轮会话、问题、搜索预算、调用预算和未知用量记录写入任务日志，重启重放。
- 复用现有配置及自定义模型能力校验。模型 HTTP 仍为非流式请求，前端收到的是已提交状态快照。
- 主消息接口传 requestId；已接受请求去重，停止保留输入与调用记录，失败调用不退还已计调用次数。
- 原生 workspace 单写者文件锁，活 owner 拒绝第二进程，死本机进程锁可恢复；不宣称分布式租约。损坏锁与恢复锁残留需要检查，不盲目覆盖。
- 现有 AgentPanel 澄清卡直接展示原生问题，关闭后可以重新展开。规范 workflow_snapshot 更新现有消息列表，不伪造 Pi 工具事件。
- 报告与研究草稿写入 `context/native/tasks/<sessionId>/research.md`，现有文件索引和文档查看器可读取；另提供同目录 `run-summary.md` 阶段记录。
- 项目 Brief 同步保留用户原始输入与后续补充。上下文、错误及调用数量通过原生公开视图显示。
- 旧 Pi 澄清解析辅助与相关旧注册表恢复测试删除，替换为“旧会话不导入、原文件不改写”的测试。
- AGENTS.md 更新为准确的迁移中状态，不宣称 Pi 已清除。

### 验证

- `npm run check`：通过（根级四个工作区检查）。
- 服务端构建：通过。
- foundation / researcher / session-registry 原生定向测试：11 项通过，包含两轮澄清、重启、文件索引、取消、请求去重、预算计数、引用验证与第二写者拒绝。
- 配置与旧流水线定向回归：12 项通过。
- 前端全量回归最初 20/21 通过，失败项是自定义模型能力校验遗漏；修复后该前端配置测试单独重跑通过。
- 服务端全量回归发现 Brief 同步缺失（已修复并定向通过），以及旧流水线检查点清理断言一次失败（定向重跑通过）。不能据此宣称最终全量回归已完全通过。
- 测试本地监听需要 sandbox 外执行；初次 sandbox 内 EPERM 不是已通过的验证。
- 未使用用户密钥发起真实付费调用；未完成真实模型、多媒体或用户界面的人工目视验收。

### 当前明确限制与下一步

1. 目前原生入口不支持图片附件，收到图片会明确拒绝，不会静默忽略。需补视觉输入、附件持久引用与模型能力预检。
2. Researcher 支持检索片段，未实现正文 read_source；参考目录明确标注检索片段和缺失作者元数据，不宣称全文核验。
3. 预算目前只有累计调用/搜索数量与保守调用预留，没有金额/token 账本及完整预算调整 UI。
4. 研究结束暂时 blocked，显示下一阶段尚未接入；不生成最终设计文件。下一批应接 Designer 契约与动作循环，再连接已登记的真实 Builder 工作流。
5. 阶段总结目前为可预览 Markdown，不是完整原生 CompletionSummary 卡；尚未实现完整 SSE 水位重放、新项目索引全入口隔离、编辑互斥与发行依赖清理。
6. Pi 包仍未删除。全仓与打包清零必须在全部旧调用替换后进行。


## 第三批：Designer、基础 Builder、版本交付与原生总结

### 已实现

- Researcher 保存结构化需求与交付类型；缺省 document/image/showcase，可按明确用户需要请求视频或排除媒体。Designer 根据研究版本建立固定契约，动作不能修改契约。
- Designer 执行有界 replace_plan / record_review / propose_skill / finalize_plan。规划动作验证修订号、需求引用、DAG、端口；三维评价绑定当前内容哈希。评估证据必须引用实际节点或决策。
- 广度、深度、具体度分别通过；所有确认需求有覆盖、所有必需产物有对应类型节点；规定输出端口、参数、工作流版本、具体内容、备选权衡风险与展示依赖；缺失能力在调用规划模型前阻塞。
- 仅 finalize_plan 校验通过才写 frozenPlanHash，恢复 Builder 也核对其与实际规范化计划哈希一致，不能凭三个评价对象绕过冻结。
- 记录预测与实际评价，完整三维评价周期用于无进展检查；项目内技能候选不晋升生产库。读取少量内置设计方法 Markdown，不调用 Pi 技能加载器。
- contract.json、plan.md、plan.json、review.md 与 build-progress.json 在现有项目文件预览中可见；原对话显示修订、评价分值与构建结果。
- 新增程序化 document/image/showcase 工作流。文档使用完整冻结内容，图片调用现有 requestImage 并验证尺寸/哈希，showcase 从实际上游文件安全转义构建，不执行模型 HTML/脚本。
- Builder 成功产物可复用，已运行但结果未知的作业拒绝盲目重发；并发与依赖调度沿用已有原生执行器。不得把生成图片反馈给 Designer。
- solution-versions 新增结构化 DeliveryBundle 提交函数，不解析 Markdown 标题反推执行 DAG。先提交不可变版本，后更新正式文件投影；文件与清单内容哈希校验通过才登记 delivered。
- 复用现有 CompletionSummary 组件呈现独立 native schemaVersion 2 数据：真实结果、模型调用、产物链接、已报告 Token 和未知项。耗时未完整计量时显示未知；图片用量未汇总时明确提示。失败/受阻不能显示“设计完成”。旧组件路径暂留是现有编辑流程未迁移的过渡状态，不是最终兼容目标。
- README 与 AGENTS.md 更新当前状态，未宣称彻底清除 Pi。

### 验证

- 根级 npm run check：通过；根级 npm run build：通过。前端构建保留已有的 bundle 大于 500 kB 提示，不作为功能成功证据。
- 原生定向测试：16 项通过。新增完整无媒体链路：原对话 → 研究 → 规划 → 三维评价 → 文档/Showcase → 现有方案版本读取；同时断言原生总结结果与未知耗时/用量。
- 图片工作流测试使用本地生成的 PNG 假响应，验证请求尺寸、文件哈希、尺寸验收和损坏产物拒绝；没有真实付费媒体请求。
- 服务端完整回归：229 项通过；前端完整回归：21 项通过（均在总结卡补接之前执行）。总结卡补接后再次完成根构建、类型检查与原生定向测试；另增加原生总结卡 Chromium 渲染测试：1 项通过，覆盖未完成/交付状态、未知用量与产物链接。测试断言使用现有英文翻译 Runtime Summary。
- 未进行真实外部模型设计质量验证、真实图片生成、视频、桌面包零依赖验收或公网发布。

### 尚需完成

1. 视频工作流及远程作业查询/取消/恢复，完整资源配额与重试策略；当前必需视频阻塞，未知运行作业不自动重发。
2. 正文资料读取、附件视觉输入、Designer 反向澄清、完整领域问题/决策模型及更细的完备性量表。
3. 金额与 token 预算账本、价格未知策略、预算调整 UI、阶段时长区间计量及图片/视频 usage 汇总。
4. 新项目索引全入口隔离、完整 SSE 水位重放、设计/编辑统一准入、暂停后允许操作的完整服务端门禁。
5. 更具设计表达力的 Showcase 工作流及作品语义质量验收；当前自动验收仅覆盖已登记的文件、尺寸、哈希和结构规则，不等于工程或美学质量认证。
6. 全量替换旧编辑/修订/skill-policy/showcase 等 Pi 包装，删除直接和间接依赖，再做干净安装和桌面打包扫描。本轮未删包。
7. 版本正式入口、最终方案指针和导出服务需要继续收敛为单一版本读取；现已先提交不可变版本，根目录 convenience 文件逐项原子更新，仍不是多文件原子事务。

- 原生运行产生的 sessions/project 索引和进程锁已加入 .gitignore；没有删除运行中的本地文件，也未提交 workspace 产物。


## 2026-12-04：上次真实运行失败诊断

- 项目：project-2026-12-03-db2916ec；输入“设计一艘豪华邮轮”，随后“继续完成”。日志记录最后更新时间 2026-12-03 14:30:47 UTC，即北京时间 22:30:47。
- 证据：run-state.json 为 nativeStatus=failed；research-view.json 与 8 条持久化事件记录一致，两次尝试均报 Configure custom model context window and output limit in System Settings；没有研究报告或规划。
- 当前模型 qwen3.7-plus。只读取非敏感配置后确认：没有 DREAMATIC_CONTEXT_WINDOW、DREAMATIC_MAX_TOKENS，也没有相应显式模型能力声明。未输出、修改任何密钥。
- 根因：旧 agent-session 可以查询 Pi ModelRuntime 的模型目录；新原生配置解析只读取显式能力和配置，不再查询目录，但仍要求输入/输出限制。旧配置未完成这部分切换，导致请求前的本地校验失败；这不是已经收到的 provider 网络报错，也不是 Designer/Builder 失败。
- 连带缺陷：本地配置解析发生在调用次数预留后，使两次未发出的请求错误计入 calls/unknown usage；run-state 将失败映射为 interrupted，掩盖失败类别。
- 修复：Researcher 与 Designer 在预留模型调用前解析配置；参数必须为正整数，输出限制须小于上下文窗口；错误指明确切环境项，设置说明不再暗示原生入口会查询 Pi 目录。保留 Designer 的能力检查先于模型配置检查，避免不支持的交付在模型调用之前却报无关的认证错误。
- 修复：failed 映射为 error；规划/构建失败记录到对应阶段，避免覆盖研究阶段的错误归属。
- 新增回归：缺配置时不保存调用预留，不产生 unknown provider call；通过真实 SessionRegistry 入口验证 calls=0 与 status=error；显式限制和模型能力声明两种配置均可解析；无输入空间的输出限制被拒绝。
- 原始运行日志与 .env 均未改写，历史错误计数保留为原始证据。未重新发起付费设计任务。
- 要恢复实际任务，仍需在系统设置提供服务商所支持的上下文窗口和输出上限（或显式模型能力）；本次没有猜测 qwen3.7-plus 的规格。服务重启加载修复后可在原项目继续。


## 2026-12-04：Researcher 跳过检索的修复

- 真实证据：project-2026-12-04-19be4f5a 研究阶段 calls=3、searches=0、sources=0，但 report 已存在且进入 planning。
- 原因：search_sources 仅作为可选 JSON 动作暴露，submit_research 允许空 findings，无程序化检索前置条件。这是 Harness 的研究阶段门禁遗漏。
- 修复：提示明确要求关键需求澄清后检索；宿主在未完成任何搜索时拒绝提前提交，并根据 Brief/需求实际调用搜索服务，再要求模型依据结果重新提交报告。日志中只有 running 的尝试不算已完成搜索。
- 来源非空时，报告必须引用相关 findings，或逐项记录全部无关来源的排除理由；不强迫模型为无关结果编造论断。无结果或搜索失败时可输出受限报告，但保留检索记录、失败原因和证据局限。
- 每次搜索在 HTTP 前保存 query/status，成功/失败后保存结果；现有对话新增 search_sources 工具卡，报告增加检索执行记录。仍复用 Serper/DuckDuckGo 搜索，不依赖 Pi 工具执行。
- 验证：根级 npm run check、服务端构建通过；原生定向测试 19 项通过，覆盖直接提交触发搜索、搜索失败、引用、澄清、预算、Designer/Builder 链路。所有 fake model 用例显式注入 fake search，测试不访问真实搜索或付费模型。
- 未自动停止现有规划、改写旧报告或重启运行中的服务。服务重新加载后，新研究阶段使用此门禁；原先缺少检索的报告不因此获得补做研究或来源核验的资格。


## 2026-12-04：Markdown context 与交接

先分析代码并编写 docs/MARKDOWN-HANDOFF-PLAN.md，再实施。Researcher/Designer 不再生成 JSON 动作，不再把完整嵌套对象序列化为 context；以 Markdown 章节、自然语言正文、编号来源与节点依赖清单交接。宿主填充版本、哈希、端口与工作流默认值，编译成原有内部 Plan，继续校验无环、覆盖、类型、评估和冻结条件。不是回退旧 Markdown Image/Video 标题执行器。

新增 native/markdown.ts，处理代码围栏中的伪标题、重复章节、截断围栏与可选最外层 Markdown 围栏。提示明确正文子标题层级，避免长文引号/换行转义。Researcher 保留必经检索及来源校验，Designer 保留有限动作与评价门禁。

默认预览改为 contract.md、plan.md、review.md、build-progress.md；review.md 不再是 JSON 正文。公开运行视图迁到 native/view.json，summary.json 迁到私有任务目录，旧 context/native JSON 从默认文件预览隐藏但不删除。程序快照、事件 JSONL、Provider/API/媒体协议、版本 manifest 仍是 JSON，由程序产生；这些不作为模型 context。旧 Pi 编辑路径尚未迁移，其工具协议保留，不代表全系统已清除所有 JSON。

验证：根级类型检查和根级构建通过；22 项原生/Markdown 定向测试通过，包含 Markdown 完整设计链、代码块、多行正文、来源和坏依赖。运行中的任务未自动重启或改写；必须重新加载服务后新回合才使用新协议。

本次 Markdown 改造的最终服务端完整回归为 235 项通过、0 失败（包含上述 22 项定向测试）；git diff --check 通过。


## 2026-12-04：Unknown review evidence location 诊断与修复

最新任务 project-2026-12-04-0151fec1 的快照显示 phase=planning、planRevision=1，节点 document/image/showcase、决策 d1/d2/d3 已存在，reviews 为空。该反馈表示 Designer 的评价动作被拒绝，当时不是整项任务已经终止。此前还出现 Missing or stale review，说明未通过评估门禁。

旧校验器仅以 /(node|decision):([a-zA-Z0-9_-]+)/ 匹配，无引用和未知 ID 都报相同错误；Markdown 规划却用 artifact: ID 标记节点，形成协议表达不一致。旧记录没有保存模型被拒绝的评估原文，无法断定这次具体是 artifact 别名、冒号空白、真实错误 ID 还是缺少引用，不把推测当作还原事实。

已兼容 artifact/node 同义节点引用、冒号周围空白、全角冒号及常见反引号；决策仍匹配独立决策集合，绝不把相近名称自动改成有效 ID。增加固定 plan:scope/requirements/nodes/decisions/dependencies 定位缺失项，但评分与冻结门禁不放宽。

错误提示现在指出 check ID、具体未知引用及有效引用列表；模型上下文显式列出当前可引用位置。新增 rejectedAction 保存最后被拒绝的 Markdown（限制 8000 字符）及错误，在反馈和 review.md 中展示，成功动作后清除当前反馈，事件日志仍保留历史。

根级类型检查、服务端构建、git diff --check 通过；24 项原生定向测试通过，含别名/空格/全角冒号、未知节点/错误类型/无引用拒绝，以及无效评估收到具体 Markdown 反馈后修复并通过的完整规划循环。未改写当前运行日志、停止用户任务或发起付费重试；服务重新加载后新调用使用修复。


## 2026-12-04：已删除项目导致启动 ENOENT

根因已核实：project-2026-12-03-db2916ec 已移入 workspace/.trash/runs，但 native-sessions.json 仍引用原路径。initialize 对全部会话无条件恢复，store 还可能先创建缺失项目的运行子目录，随后 project 读取 brief.json 抛出 ENOENT；错误未按会话隔离，导致服务启动失败。

修复：先验证关联项目 Brief 再创建 TaskStore；单条缺失、损坏或无法恢复的会话保留 recoveryError 并隔离，不出现在可用会话列表、不允许执行、不重新创建已删除目录，其他正常会话继续恢复。恢复过程暂停索引投影写入，完成扫描后一次保存，避免恢复一半时把尚未处理的记录丢掉。索引整体损坏仍明确报错，不静默清空。

删除 API 通过 Registry.removeProject 执行：同步占用删除准入、拒绝原生运行中的项目、删除期间拒绝新执行；项目移动到回收站成功后标记关联会话 PROJECT_DELETED 并保存索引。保留原会话消息和回收站数据，不删除用户文件。

验证：根级 npm run check、服务端构建、git diff --check 通过；26 项原生定向测试通过，之后调整恢复期间索引写入并再次通过 3 项会话恢复/删除测试。实际 fork 服务进程使用临时 workspace 和失效会话索引，验证 IPC ready、GET /api/health=true、可用 sessions=[]，并记录孤立会话警告；服务正常启动，进程及临时文件验证后清理。未修改真实项目或回收站记录。需要重启开发服务加载修复。


## 2026-12-04：与 dev 对比的搜索性能优化

对比本地 git dev（未切换分支或覆盖工作区）：dev 的 design-pipeline.ts 搜索工具直接请求同样的 Serper / DuckDuckGo 后返回原始响应，researcher.md 强调只搜高价值资料、无任务相关理由不扩展。当前原生实现已有 20 秒有界网络请求及结果提取；没有证据说明 HTML 解析本身是主要瓶颈。

真实任务 project-2026-12-04-740f0bff 的日志：29 次模型调用（检查时28条 usage）、12次搜索、39个来源；检索词多次同义改写。来源 accessedAt 从 02:07:23 到 02:12:14 UTC，跨度约4分51秒；该跨度包含模型等待，不能当作纯搜索网络时间。所有来源 excerpt 总计约5205字符，因此本次主要问题不是巨大正文，而是重复搜索与模型轮次。旧日志没有逐次 HTTP/model 时长，无法给出其准确耗时比例。

修复：Markdown context 显式包含已用预算、搜索历史和整理报告提示；相同/高度相似成功查询复用当前任务证据，失败不缓存为成功。具体 gap 允许新的针对性查询，避免把必要拓展误去重；数字差异不模糊去重。一次 Markdown 动作支持最多3个独立 query 并行，结果按输入顺序分配稳定来源 ID，仍遵守总预算。

完成3次检索且已有来源后，新增搜索必须说明具体缺口；这是初步覆盖提示，不是证明研究已经充分，也不是固定三次后强制生成完整报告。缺口可继续检索直到总预算。预算耗尽、重复查询或连续错误不再空转到40次模型调用，达到无进展阈值时保留明确失败记录。

新增 searchLog.startedAt/durationMs 和 modelTimings（只统计已观测时间），UI 工具卡显示搜索请求耗时；feedback 跨检查点保存。继续保留真实搜索门禁、来源引用与 Markdown 交接，不恢复 Pi runtime 或原始 HTML context。

根级类型检查、服务端构建、git diff --check 通过；29项定向测试通过，含重复查询只请求一次、批次并行、乱序完成来源 ID 稳定、预算耗尽及时停止。后续针对性 gap/数字保护改动继续执行定向验证。没有宣称真实提供商耗时已实测降低，也未改写或重跑当前付费任务。


## 2026-12-04：研究报告 Invalid deliverables 失败

真实任务 project-2026-12-04-55bc4d58：phase=failed、researchCalls=5、searches=3，未进入 Designer。三个查询并行执行，耗时3026/1981/3424ms；一条无结果，两条各5个来源。随后反馈依次出现 Invalid deliverables、Unknown evidence source、Invalid deliverables，达到3次无进展门禁后停止。不是搜索接口超时。

旧实现要求 deliverables 的 Markdown bullet 值必须等于四个英文裸类型，不能处理带反引号、说明、常用中文名称、编号列表或类别组合；错误只有泛化字符串。旧 Researcher 没保存失败报告原文，所以不能还原具体错项，不能声称确定是某一种排版。Unknown evidence source 则说明模型至少一次引用了来源集合之外的编号，继续保留严格拦截。

新增 research-deliverables.ts：明确映射可识别标签与类别前缀，兼容标准 Markdown 列表和全为已知类型的类别组合，按类别去重；未知能力（如 interactive prototype）仍拒绝并指出原条目。提示说明一行一个交付类别。来源错误同时列出无效编号、实际可用编号和不得重新编号的说明。

Researcher 持久记录最后被拒绝的 Markdown（最多8000字符）和具体错误，research-validation.md 可在现有预览中读取；校验成功后文档显示已修正，原事件保留。无须模型重复修正纯排版或类别说明，但不放松实际能力或来源验证。

根级类型检查、服务端构建、32项原生/Markdown/恢复定向测试及 git diff --check 通过。新测试覆盖交付类型排版兼容、未知能力拒绝、具体引用反馈、失败动作保存与3次停止。未重跑真实付费任务、重写原报告或重置原计数；重新加载服务后新调用使用修复。


## 2026-12-04：模型传输 fetch failed

两次真实失败分别为 project-2026-12-04-541c13e5（第1次模型调用，314ms）及 project-2026-12-04-1b2fa463（前两次32852/22450ms成功，3次检索取得15个来源，下一次模型调用550ms失败）。错误为 TypeError: fetch failed，均在 Researcher，尚未进入 Designer。这与之前的交付格式/引用错误不同，也不符合600000ms总超时触发。

当前配置使用第三方 OpenAI-compatible 网关。旧错误没有保留 cause.code、阶段或请求ID，所以不能据此断言是 DNS、连接重置、TLS 或服务端拒绝中的哪一种。只读且不带鉴权访问网关 /v1/models 做3次连通探测，分别466/545/505ms收到401；证明检查时网络路径与HTTP服务可达，不验证密钥/模型路由，也不证明过去没有瞬时故障。探测不生成模型内容、不发送密钥。

新增 model-transport.ts 与 ModelTransportError：仅记录允许字符的底层网络错误码、request/body阶段、网关主机名、尝试数和受校验请求ID。不记录原始异常消息，避免URL/提示词/密钥进入日志。响应体读取故障单独标记 body，HTTP错误附服务端请求ID。

只有可判断发生于建立连接前的 EAI_AGAIN、ECONNREFUSED、ENETUNREACH、EHOSTUNREACH、UND_ERR_CONNECT_TIMEOUT 自动退避重试，最多3次，仍共享原始请求总时限和取消信号。不自动重试 ECONNRESET/UND_ERR_SOCKET、响应体中断、TLS证书错误或未知异常，避免重复可能已受理的付费生成。逻辑调用仍保守记账；未知usage不填零。

已完成根级类型检查、服务端构建、36项原生定向测试；随后补充重试上限和证书/未知错误测试，6项网络专项通过。完整服务端回归251项通过、0失败（该轮开始后新增的2项测试另在6项网络专项中通过）；git diff --check 通过。运行服务尚未重启，未重跑用户付费任务、未修改原任务日志或密钥。该修复提升可诊断性及安全的瞬时连接恢复，不等于已修复第三方网络本身；再次失败将能得到具体错误码。


## 2026-12-04：Designer 预测加工审查与对话状态

专项审查写入 docs/DESIGNER-PREDICTIVE-PROCESSING-AUDIT.md。结论：原循环有预测/规划动作/三维评估，但预测历史未反馈进 context，差距隐含，没有明确误差总结门禁，因此不能声称完整实现方案。仍是预测加工启发的工程近似，不是自由能模型或可证明最优设计。

新增 planning-progress.ts：从当前契约与评估产生缺口（空图/缺失评价均非零差距），保存公共状态事件。Designer context 加入差距和预测历史，三维评估后需要 reflect_prediction 的 difference/lesson 才允许修订或冻结。该总结是公开结果与下一步，非私有思维链。无内容变化不生成新的预测项；Builder 输出依旧不反馈到循环，通用 Skill 晋升未自动开放。

现有对话显示规划初始化、每次模型等待/计时、动作完成及节点依赖数量、三维评估、差距、预测偏差经验、校验失败、冻结。公共事件按稳定 ID 保存到任务状态，刷新可恢复。等待时使用现有 agent 卡计时，结果后结束等待；恢复时清理过期等待，避免永久转圈。规划状态卡默认显示180字符摘要，可展开依据；未输出假百分比或 ETA。

修复 workflow SSE 只监听旧 bus.jsonl 的问题：增加有界1秒 native/view.json 更新检查，防重入、断开清理，仅变化才发布规范快照。没有宣称实现完整游标重放。其他项目事件保持由原项目订阅隔离。

验证：根级类型检查通过；39项原生定向测试通过；完整服务端回归252项通过。新增测试确认反思门禁、等待开始/结束、预测差距反馈与对话状态持久投影。Chromium 新增 Designer 状态测试通过（实际等待计时更新、折叠摘要、无虚构 Orchestrator 派发标题）。前端全量22项中21通过，画布媒体元数据一次超时，单独重跑通过；不把全量失败隐瞒为全通过。最终 UI 摘要调整后再次根级类型检查通过，git diff --check 通过。

未自动重启正在运行的服务、改变用户任务状态或触发付费模型；重启后新回合使用增强闭环。剩余细粒度动作序列、量化预测校准、独立评价与跨任务 Skill 验证的差距见审查文档。


## 2026-12-04：原生文字视频工作流与恢复

本次检查确认工作区已有 Markdown 规划/研究协议、预测反思门禁和恢复修复，保留既有改动，不重新引入模型嵌套 JSON。继续实现视频链路，未重启服务或改写正在运行的任务。

- 新增 native/video.ts：复用 videoSettings，按启用、密钥、模型、协议判断可用性；仅文字模式、无音频、无引用帧。能力明确禁用时拒绝；未知可选能力不自动开启。
- Markdown artifact 新增 duration/mode/ratio/resolution 字段，编译到程序拥有的 contentSpec。Designer 上下文以 Markdown 提供默认请求值、已声明能力与数量/总秒数限制；未知能力不声称已验证支持。
- finalize_plan 和 Builder 启动均检查视频参数与总预算。配置不可用、参数不在声明列表、数量/时长超限则阻塞，不自动替换必需交付物。
- nativeWorkflows.video 复用 generateVideo 的远端任务记录、查询/取消/下载与未知提交保护，不增加新的远端作业协调器。输出复制为原生内容寻址文件，校验哈希并调用现有 ffprobe/ffmpeg 验证可解码、时长容差、分辨率及画幅。
- Builder 增加显式 reconcile 注册口，仅提供恢复实现的工作流可恢复 running/failed 节点。恢复先匹配原节点执行键，视频通过既有任务记录继续查询；未知提交仍由原服务禁止重发。图片等未注册恢复实现的工作流仍拒绝未知 running 状态，不盲目重生成。已阻塞后继重新按依赖判断。
- 视频任务使用 task+node 稳定 ID，配置指纹记录视频端点、模型、协议与能力；只有含视频的计划添加此指纹，不无故使现有非视频任务失效。
- Showcase 使用原生 video controls、媒体 CSP 和安全资源路径；版本 DeliveryBundle 正式登记 videos，旧 UI 可识别为视频媒体。

验证：根级类型检查通过；39项原生定向测试通过（最后新增的 Markdown 视频往返测试另在10项 video/foundation 专项中通过）。新测试覆盖能力绑定、预算、真实本地 MP4 的尺寸/时长验收、Showcase 播放标签、结构化视频版本与注册工作流恢复。使用本地 ffmpeg 假媒体和注入作业结果，没有调用真实付费视频服务。

尚未完成：首尾帧/图片参考/音频、视频封面接入原生版本封面、UI 远端详细进度、金额/token 完整预算与统计、所有编辑路径 Pi 清理及最终包零依赖验收。恢复尝试数是调度尝试而非付费提交次数；远端真实提交状态以 video-tasks 记录为准。当前验收容差为时长1秒、画幅比0.02，分辨率按短边严格匹配，供应商输出不符将如实失败。

完整服务端回归：256项通过、0失败（最后的非视频指纹隔离调整及 Markdown 视频往返测试随后以10项专项通过）；git diff --check 通过。没有进行真实提供商生成或公网发布，也未宣称已清除 Pi。


## 2026-12-04：Researcher 应问尽问与多轮澄清

先对照 git dev 与当前方案，专项报告见 docs/RESEARCHER-CLARIFICATION-AUDIT.md。dev 的 Orchestrator 每卡最多10题，当前原生每卡最多5题且任务累计40次调用，构成显式/间接限制；虽原生已能多轮，但不满足本次无限轮次和深入细节要求。

移除卡片题数上限，强化意图/场景/体验/约束/细节的分层与拓展追问；未答、继续、关闭卡片不当作授权默认。自然语言委托仅在明确范围内采纳，不要求无限重复已答问题。提示要求持续维护 Markdown understanding/unresolved，报告声明存在未解决意图时不能提交。语义是否完全清楚仍需模型判断与任务质量抽查，不宣称数学保证问尽所有未知。

调用预算改为每个已接受用户回合的 turnCalls，答复后重置本回合额度，累计calls/usage不清零；搜索预算不限制提问。clarificationRound/history持久保存问题及真实回复；新回复清除过期格式反馈，不误用上一轮修复指令。长对话工作context有界并透明说明截断，原始消息不删除，必要时重新确认早期细节。

现有卡片使用textarea支持多行细节，允许部分提交，未答项明确写尚未回答、不视为授权默认。状态文档显示累计调用、本回合调用和无固定上限的澄清轮次，不再误显示超过40次就是超预算。

验证：根级类型检查与服务端构建通过；46项原生定向测试通过，新增16题解析、同任务42轮（calls=42/turnCalls=1、保留41条历史回复、不生成报告）、unresolved阻止提交、上下文有界不改原始历史。前端浏览器完整回归24项通过，包含12题、多行自由回答和部分提交。最终服务端完整回归与根构建结果另记。未修改用户运行数据、重置历史计费计数或发起付费模型请求。服务重新加载后新回合生效。

本次最终检查：服务端完整回归259项通过、前端完整回归24项通过、根级 npm run build 通过、git diff --check 通过。


## 2026-12-04：Designer 状态卡单字折行与多动作响应

按用户要求先检查截图、当前任务日志及代码，计划记录 docs/DESIGNER-STATUS-FIX-PLAN.md 后实施。

布局根因：workflow-node 只有22px图标列与内容列，新增planning摘要作为第三个直接grid child，导致details自动落到下一行图标列；因此标题及详情被压到22px，中文单字折行。这不是模型输出导致的竖排。修复为icon+workflow-event-content两个子项，摘要/details同处可收缩内容容器；长文本自然换行、字号沿用对话状态风格。

测试漏检原因：此前native-designer-status浏览器fixture没加载styles.css，只验证文字存在；已改为加载真实CSS，覆盖1100px/375px视口、中文长摘要、展开详情，断言grid直接子项数量、内容宽度、位置、无溢出及等待计时。截图 /tmp/dreamatic-designer-status-fixed.png 已实际查看，确认恢复横向卡片布局；临时截图不作为workspace产物提交。

独立运行错误：最新project-2026-12-04-8dc9c01d仍planning且feedback为Return exactly one Markdown action；project-2026-12-04-38e9fbd0已budget_exhausted。同一被拒绝响应包含replace_plan、record_review、reflect_prediction、finalize_plan，反复触发单动作协议，而非后台绘制CSS。

firstDesignAction现在仅接受首个明确动作，识别时忽略代码围栏内标题；尾随预测评估/反思/冻结不执行，反馈明确说明下一轮应以实际状态继续。没有把一次模型自预测的所有动作当成有效三维评价，没有绕过hash、反思或冻结门禁。新增测试断言尾随finalize不冻结、下一轮reviews仍为空、后续逐轮评价后才可完成。未重置已耗尽任务预算或篡改日志。

验证：根级类型检查通过、服务端构建通过；47项原生/会话定向测试通过。带真实CSS的状态浏览器测试通过并目视检查截图。根构建及完整前端回归结果后记。服务重新加载后使用新动作解析；前端刷新加载新样式，运行任务未自动重新启动。

本次最终验证：根级 npm run build、git diff --check 通过；完整前端浏览器回归24项通过（含真实CSS状态卡布局回归）。服务端按改动范围验证47项定向测试，未将其宣称为本轮服务端全量回归。


## 2026-12-04：项目概览直接显示 DAG

已先分析 ProjectOverview、workflow/SSE 与 TaskSnapshot.plan，计划见 docs/OVERVIEW-DAG-PLAN.md，再实施。现有 Canvas 管理可编辑版本/媒体，不用于修改运行计划。

新增 packages/project-data 的纯展示 PlanningGraph 类型；native/graph-view.ts 从当前已接受 Plan 投影决策、产物与两类边。决策/产物加命名空间，避免ID碰撞；只公开标题、简短说明、关联需求、交付标记、构建状态和修订冻结信息，不暴露prompt、内部配置或文件路径。投影包含projectId/taskId；概览只接受归属当前项目的图。

投影通过原native/view.json→workflowInventory→已有workflow snapshot/SSE接入，不增加模型调用或单独图API。空规划显示等待第一版；改变修订/构建状态后由同一快照刷新，重启恢复测试检查投影一致。问题节点尚不是当前领域契约的一部分，因此没有为了图示虚构问题节点；图包含实际决策关联与产物执行DAG。

PlanningDag 使用本地确定性拓扑分层、SVG实线/虚线箭头和HTML按钮节点。支持点击/键盘选中、前后置节点详情、关联需求、状态图例、缩放/复位、可聚焦的双向滚动视口；空图/坏边/环/重复节点有明确提示，不渲染错误依赖。点击查看规划文档走现有context导航。只读组件没有改图或调度权限。项目切换重置视图选择，不展示其他项目的迟到图。未新增图形依赖。

顺带把概览总结接入已存在nativeCompletion，与原对话的原生总结卡复用同一组件；不新增另一份计量。

验证：根级类型检查、根级构建、49项原生/会话定向测试通过。图投影测试覆盖ID重名隔离、真实状态、空图、不修改原计划及不泄露prompt；完整链路测试验证workflow与重启恢复图一致。新增Chromium概览测试加载真实CSS，验证分叉合并和两类边、点击详情/文档、键盘、缩放、375px/1100px布局、实时状态变化、项目隔离、空图、异常图、中英文与无浏览器错误。实际查看 /tmp/dreamatic-overview-dag.png，确认嵌入原概览。最终完整服务端回归262项通过，完整前端浏览器回归25项通过，git diff --check通过。根构建仍有原有单chunk大于500kB的提示，未新增大型图形依赖。

边界：图展示已接受计划及文件执行状态，不表示美学/工程语义质量已全部验证；逻辑边来自当前决策→产物关联，不代表模型内部思维链。无历史版本编辑/拖拽写入。未重启用户服务、发起付费生成、发布或修改workspace运行结果。


## 2026-12-04：真实三维评估 Markdown 行内字段与分组修复

按用户要求先读取最新任务状态与rejectedAction，编写 docs/DESIGNER-REVIEW-PARSE-FIX-PLAN.md 后改代码。最新修改任务 project-2026-12-04-8dc9c01d 的最后状态 interrupted，最后design.error为Stopped; progress retained；不是服务崩溃。停止前9次Designer调用，反馈 Missing Markdown section: dimension。原始被拒绝动作是 # record_review 内的 ## dimension: breadth/depth/detail 三组，且部分旧任务还使用 ### score: 1 / ### evidence: 文本。原解析只支持标题下另起正文，并对重复dimension或跨维度检查标题混合拒绝，造成无意义修格式及预算损耗。

新增 review-markdown.ts，定向处理dimension/score/evidence的半角/全角冒号行内标量，围栏内容不改写。把不同维度分组后生成同一当前planHash的Review列表，逐组校验于克隆next状态，全部通过才提交；第三组失败不会留下前两组。重复维度、未知维度、未知/重复/缺失检查ID、非法score/证据仍拒绝。recordReview在有契约时提前检查检查项集合，避免到freeze才发现遗漏。三维评价成功后仍执行reflect_prediction门禁；replace_plan同一响应携带的其他动作仍不执行。

真实只读重放：从上述任务snapshot取原rejectedAction，在内存克隆中设planning并依次调用parseDesignAction/recordReview，实际得到breadth/depth/detail全部通过、planRevision保持1；原磁盘状态仍为interrupted，未落盘、不调用模型、不修改计数或自动冻结。该结果直接验证修复覆盖本次实际错误。

验证：根级npm run check、服务端构建和git diff --check通过；51项原生/会话定向测试通过。新增inline/block等价、多维分组、重复/未知维度拒绝、围栏伪字段保护，以及第三组坏引用整批失败→修复→三维评价→反思→冻结的循环。最终完整服务端回归264项全部通过、根级npm run build通过；前端代码本轮未修改。未重跑付费模型或自动重置预算；需重新加载服务后再继续原任务。


## 2026-12-04：13:55/13:56 dimension 报错属于旧运行进程

按用户要求分析后判断：不需再次修改解析器。详见 docs/DESIGNER-RUNTIME-VERSION-DIAGNOSIS.md（证据、是否修改与处理计划）。真实任务4f2a1318的seq34/37报错原文已在当前构建只读重放，三维全部通过。当前PID47701启动13:41:58，修复文件13:46:47构建，scripts/dev.mjs无后端热重载；因此该进程仍执行旧实现。两条历史拒绝后任务逐维修复，13:58:30冻结并进入building，当前不是评估失败状态。

没有修改源代码放宽规则、强制停止构建、篡改日志或重置用量；本次仅补诊断文档。待任务结束/明确停止后重启npm run dev加载已有修复。新增运行时热重载不在本次实施，防止打断媒体请求或造成重复费用。本次Markdown与Designer专项15项通过，git diff --check通过。

## 2026-12-04：交付展示页契约及规划门禁诊断修复

先读取真实任务快照与 journal，记录 `docs/DELIVERY-SHOWCASE-CONTRACT-FIX-PLAN.md` 后实施。矿车任务 0bbb3960 的 document/image 均成功，但报告与 Contract 未要求 showcase，版本提交却要求恰好一个展示页，最终 Invalid delivery manifest；不是媒体失败。邮轮任务 1d665f51 检查时仍在 planning，error 为空；最近规划拒绝是另一原因。将 journal 修订 1/2 在当前诊断函数只读重放：修订 1 图片缺 title；修订 2 又把 image 节点改为 video。旧统一报错 Capabilities or budget unavailable 导致模型误判图片能力，反复评估与改动。

新契约在应用层去重并追加 showcase；Researcher 用户需求与 deliverables 保持原样，不伪造用户意图。Designer 使用冻结 Contract 检查能力；planningIssues 逐项说明缺失产物、ID/kind 错配、展示页数量与依赖、工作流、输出端口、title/content、文档取舍风险、图片参数和视频约束。在 replace_plan 接受前和 finalize_plan 冻结前均校验，避免无效规划消耗整轮三维评估。Markdown context 声明实际支持种类；指令明确图片/视频也必须 title。不把规范缺失等同于服务/预算故障。

已冻结无展示页任务的恢复不修改 DAG/hash/评估，不回流 Builder 结果给 Designer。native/delivery.ts 本地复用 showcase 工作流，对已验证的构建产物装配项目页，另存 application-publishing 来源、输入指纹、输出摘要；写入 Markdown 装配说明及版本 manifest。沿现有会话快照显示装配事件和文件、运行总结纳入该页；DAG 不虚构新增规划节点。重试验证输入与已存装配输出，修改即拒绝；版本提交仍拒绝缺少/多个 showcase、重复 ID、路径或摘要错误，并明确说明原因。恢复构建开始清除当前 design.error，历史事件保留。

验证：新增临时项目恢复测试，预先构建文档/图片后种入交付失败状态；继续任务不调用 Researcher/Designer，原 build 记录（含图片尝试次数）、plan、planHash、累计调用均保持；交付成功、错误清空、来源记录与原有预览/总结完整。另测本地装配确定性、标题转义、输入/输出篡改拒绝、契约去重、展示页数量、kind 错配及早期字段拒绝后修正完成。13 项交付/Designer 专项通过。

实际产物离线验证：仅复制矿车任务现有文档/图片到临时项目，验证摘要后本地组装并保存一个版本（3 个交付物），模型调用 0；临时目录随后清理，原任务状态/日志/产物不修改。未重启或中断用户服务，未触发付费媒体请求，未自动扩预算。修复需安全重启后端加载；继续原失败任务走正常入口，可复用原媒体。

最终验证：完整服务端回归 268/268 通过；根级 `npm run check`、`npm run build`、`git diff --check` 通过。构建仍提示既有前端 chunk 超过 500 kB，本轮没有新增前端依赖或修改界面组件。

## 2026-12-04：计划执行——视频伴随封面与活跃区间计量

先编写 `docs/HARNESS-NEXT-STEPS.md`，规定视频封面链路的输入、运行逻辑、验收与后续批次，再实施本批。新模型上下文/交接继续使用 Markdown；没有修改冻结计划、让 Builder 结果进入 Designer 或新增 Pi 调用。

### 视频封面

原生 Artifact 增加可选 posterPath/posterDigest；video 工作流复用远端服务已有封面，校验路径、哈希、格式和可解码性后保存内容寻址 JPEG。缺失元数据的已有产物保持可读；不为补封面发起模型调用。

Builder 缓存验收、Showcase 消费和 DeliveryBundle 提交都校验伴随封面。Showcase 提供真实 poster URL；纯视频方案的 version.coverPath/heroId 指向视频封面与节点，视频元数据登记 posterPath。版本目录保存封面独立副本及摘要，根目录封面被篡改不改变已保存版本。正式媒体清单复用原 ProjectOverview/文件预览字段，封面从独立图片列表中去重，不额外计入交付图片数量。

新增 artifact-poster.ts 统一校验，拒绝缺一半元数据、越界路径、符号链接逃逸、非图片载荷及摘要不匹配。当前清单索引只读正式 manifest；构建中封面可通过 Showcase/产物数据消费，尚未为未提交版本新增独立媒体清单。

### 活跃区间计量

新增 native/timing.ts，计量属于应用状态，不来自模型输出。每个被接受的执行段使用唯一 ID 和进程单调时钟；TaskStore 每次提交更新已观测时长，正常结束时关闭，下一轮用户回答创建新段。并行节点只占一个外层执行区间，不累加节点时长；等待用户、暂停和离线不纳入执行段。

恢复遇到未闭合段，只保留最后耐久检查点的观测值并标记 incomplete，不用恢复时刻补齐缺失时间。即使崩溃前阶段已经保存为 needs_input/delivered，仍关闭遗留 activeId，同时保留原阶段，不把完成/等待误改成 interrupted。旧任务缺少时长保持 unknown；从中途接入的计量也标为不完整。

NativeRunSummary.durationMs 可为已观测数值或 null，另带 timingIncomplete；原 CompletionSummary 卡展示实际数值与现有“不完整，仅计已观测时间”提示。模型/图片/视频用量和金额预算尚未在本批补齐，缺报继续保留，不虚填零。本计量覆盖执行段，不声称已有分阶段完整耗时或费用账本。

### 验证与边界

封面专项（video/delivery）8 项通过；新增真实本地 ffmpeg 视频/封面、版本独立副本、原媒体索引/文件预览、篡改及路径拒绝断言。封面批完整服务端回归269项通过。计量接入后55项原生专项通过；原总结卡 Chromium 测试通过，覆盖未知耗时、已观测数值与 incomplete 提示。根级类型检查及完整构建通过，保留既有前端 chunk 大于500kB提示。最终完整回归结果随后补记。

没有重启正在运行的服务，没有修改用户任务日志、扩展付费预算或调用真实生成接口。仍需媒体 usage/预算策略、受控引用帧、Pi 编辑路径替换和最终零依赖发行验证。

最终完整服务端回归：271/271 通过；`git diff --check` 通过。前端本批未重跑整套 UI 回归，已完成根级类型检查/构建及实际 Chromium 原生总结卡专项，不将其表述为全部 UI 已验收。

## 2026-12-04：分析、计划与媒体用量账本

按 HARNESS-NEXT-STEPS.md 本轮新增的分析/步骤实施。审查确认图片服务在下载前已有 onUsage，原生流程却未接收；原 attempts 混合恢复查询，不能直接称为计费调用。Pi 仍直接存在于 agent-session、design-pipeline、skill-policy、showcase 与多个编辑/修订调用者；本批不以删除或关闭现有能力代替迁移。

### 本批实现

- native/media-usage.ts 定义程序拥有的媒体尝试记录：稳定 ID、image/video、execute/reconcile、reserved/reported/unknown、合法 Token 数值或 null。只接受非负安全整数；优先总数，否则使用完整输入+输出，不把缓存/reasoning 细项重复累计。
- Builder 先在任务日志保存预留，再进入工作流。并行调度共享记录中的预留；缓存验证不会增加执行记录。恢复查询独立计数，旧记录缺少账本部分保守记为 legacyAttempts，不退款、不重置累计消耗。
- 图片工作流接现有 onUsage，响应已接受但下载/解码/验收失败也保留已报告用量。兼容返回值携带 usage 的工作流注入；重复同值回报幂等，冲突回报拒绝，不覆盖原值。
- 程序侧 maxMediaExecutions 限制媒体 execute 次数，默认冻结图中媒体节点数；查询不消耗新生成额度。限额触发时节点 blocked，在副作用之前拒绝。该限制计调度尝试，不保证 provider 内部 HTTP 请求次数，也不是货币预算；视频作业服务的提交/查询事实仍以 video-tasks 为准。
- 原生总结单列模型 Token、媒体已报告 Token、execute/reconcile 数量和缺报。无回报显示 unknown，不填零；实际回报零保持零；视频目前没有统一 usage 接口，保留缺报。旧媒体记录未采集的部分保持 legacy 状态。模型统计复用同一合法数字规范化，不再只识别 total_tokens。
- 前端复用 CompletionSummary 与翻译，不新增控制台。账本是 JSON/JSONL 程序状态，未放入模型 Markdown 交接，没有让 Builder 输出反馈到 Designer。

### 验证与边界

新增5项用量测试：下载前落账、下载失败后保留、重复回报幂等、并行限额、缓存不重复扣、查询不当作生成、缺报和旧记录、数值/细项口径。原生专项60项通过；根级类型检查和完整构建通过；Chromium 总结卡专项通过，断言媒体已报告值、execute/query 数量与原有未知/计时逻辑。最终文案调整后专项再次验证；完整服务端结果另记。

未调用真实模型或媒体接口、未重启服务、未改写用户任务日志或自动增加其预算。金额/token 上限预留结算、价格未知政策、视频提供商计量、全局资源配额和相关配置 UI 尚未完成，因此不能宣称完整预算系统。后续优先建立明确配置及失败保留策略，再迁移全部 Pi 编辑调用、依赖及打包验证。

最终验证：完整服务端回归276/276通过；最终总结卡Chromium专项1/1通过；根级check/build及git diff --check通过。前端未重跑全量UI测试，不将专项验证表述为全部界面已验收。

## 2026-12-04：分析与计划后迁移编辑判断入口

按 HARNESS-NEXT-STEPS.md 的“两个编辑判断入口”计划实施，保留已有工作区改动。分析显示无工具操作分类仍创建 Pi 临时会话，底图语义判断通过 Pi tool-call 获取三个字段；这两条有限判断先迁移，避免直接删除 agent-session 破坏其他编辑/方案工作流。

### 实施

- solution-intent.ts 使用原生一次模型调用，输入为 Markdown 的用户请求、候选与来源，输出 # classify_intent / ## operations。应用限制为已提供的6类操作子集，拒绝未知或重复结果；空列表表示未知；取消前后均检查信号，12秒总截止。不再创建临时目录、Pi 会话或工具。
- image-edit-base.ts 保留单图/明确指定/推定场景的确定性优先与冲突回退；仅剩余语义歧义发起原生 Editor 调用。输出 # select_base_image 的 file_id/evidence/reason，由应用校验真实ID、原请求逐字引用与有界理由。未知、坏ID、虚构证据、非法图片、提供商失败时仍安全回退；外部取消继续抛出，不能假装已选择。
- 视觉输入保留：显式图片经本地有界尺寸/格式检查，最多8张、合计20MB；原生客户端分别编码 Chat Completions text/image_url 和 Responses input_text/input_image。JSON仅作为API传输；模型上下文与选择答复均为Markdown，无伪造工具事件。
- 抽取 native/model-config.ts，按 researcher/designer/editor/builder 读取原配置；Researcher 保留同名导出，避免改变现有调用。显式环境的能力配置不会从 process.env 意外借用。保留模型输出上限、上下文校验和声明的 max_tokens / max_completion_tokens 选择，Responses 保持独立 max_output_tokens。
- 底图响应经现有编辑活动日志保存真实usage；未报告保持未知，已报告零值保留。提供商失败后记录未知调用与失败状态。操作分类仍未接入全局金额/token账本，不宣称完整计费治理。

### 验证与限制

迁移后的底图本机模拟模型测试3项通过，保留视觉输入、无效图片、坏ID、虚构证据、冲突/明确引用不发请求、缺配置回退及取消断言，并补提供商失败计量。新意图/配置/传输专项9项通过（其中6项为既有网络传输专项），覆盖候选约束、取消后的迟到结果、环境隔离、两种API视觉编码、数量与角色限制及输出Token字段。

根级check/build与git diff --check通过。完整服务端回归279项通过；之后补充失败计量与Token字段专项再次通过，最终完整回归另记。前端本批没有代码变更，不宣称已做全量UI目视验收；没有用真实密钥请求外部模型、重启运行服务或修改用户任务记录。

两个源文件已无 agent-session、Pi SDK、工具类型或会话API引用。仍有 editor-agent、solution-revision、solution-showcase、solution-video-revision、video-edit、solution-model、design-pipeline、skill-policy 与 showcase 等旧调用/共享包装，Pi依赖未删除。下一批先把这些流程的可执行领域动作从工具包装中抽出，再逐项迁移；完整原生编辑协调、扩展thinking控制、金额预算和发行零依赖门禁尚未完成。

最终完整服务端回归279/279通过；根级构建成功；最终源码与编译JS检查确认两个判断入口不再加载agent-session/Pi，git diff --check通过。其余共享模块和编辑执行器仍需迁移，未删Pi包。

## 2026-12-04：分析与计划后迁移视频编辑规划

先在 HARNESS-NEXT-STEPS.md 追加分析及验收：video-edit 执行已有本地媒体与远程作业服务，规划却为一次操作判断创建 Pi 会话；Showcase 重组仍涉及方向/HTML多阶段检查点，不能粗暴改成无校验生成。本轮先迁移视频规划，保留媒体执行边界及全部既有操作。

### 实施

- 新增 native/edit-call.ts：按 editor/builder 角色配置执行一次有界模型请求，使用 system/context Markdown；具有上下文字符上限、截止及取消传播、真实回报 Token/未知用量活动记录。它不提供通用工具调度、任意文件读取或副作用重试，不模拟 Pi 会话。
- video-edit.ts 不再导入 agent-session、solution-model 或 Pi 工具类型。自然语言规划改用 # plan_video_edit 的操作与参数，或 # request_clarification；模型不执行视频生成或本地剪辑。
- Markdown解析限定字段，验证数值、布尔值、画幅、分辨率及操作参数互斥；保留省略字段的继承语义和显式 audio:false。trim 起止可用小数；生成 duration 为正整数秒。未知字段、重复字段、无效/矛盾值拒绝。
- 配置上下文改为 Markdown，列出启用状态及已验证/未知能力，不把 JSON 能力串作为模型交接。多目标先要求澄清；生成/原生修改/图生视频须配置启用并具备相应明确能力，不把未验证的修改默认为重生成。
- 保留 /trim、/mute、/cover 确定性命令、原 executeVideoEdit 和持久任务服务。实际执行仍检查素材类型、原媒体时长、画幅/音频继承、能力、相关次数/字节限制及远程任务未知状态。规划不重新生成任何媒体。

### 验证与边界

新增3项规划/有限调用测试并与既有 video.test 一起执行：19项通过。覆盖合法/非法Markdown字段、未知操作、冲突参数、显式false和默认继承、clarification、真实零Token/缺报、取消后的迟到结果、本地命令不调模型、未验证能力拦截及多目标无模型调用。测试仅启动本机模拟模型；本地视频由ffmpeg生成，无真实付费请求。

根级check/build通过，保留既有前端chunk大于500kB提示；git diff --check通过。本批没有修改前端组件，不宣称完成新的全套UI目视验收，也未重启用户服务、改写任务日志或重置预算。完整服务端回归结果随后补记。

剩余 Pi 重点：editor-agent 的自然语言协调、solution-revision/video-revision/showcase 多阶段规划、solution-model、旧design-pipeline、skill-policy及showcase工具包装。金额预算、全局配额和高级thinking协议仍未完成。本批迁移的是视频编辑规划，不代表所有编辑执行路径或Pi依赖已经移除。

最终完整服务端回归282/282通过；源码与编译产物确认 video-edit 不再引用 agent-session/solution-model，git diff --check通过。Pi 包仍保留在剩余执行路径中，未宣称零依赖。

## 2026-12-05：Researcher 缺失引用被误报为未知来源

针对 project-2026-12-04-797b9b50 的既有诊断实施。原校验将 sourceIds 为空与引用不存在的 ID 合并到同一条件；因此最终报告第2/3/4段无引用，却显示 Unknown evidence source 后编号为空。最近三次拒绝后触发原无进展停止机制。不是传输失败、搜索未执行或 Designer/Builder 失败。

### 修复

- 新增 research-evidence.ts，把段落引用提取与证据校验单独表达。按 findings / design_implications 记录1起始段落位置。
- 缺少引用输出 Missing evidence citations，统一列出所有缺失段落及各100字符预览；未知编号单独输出 Unknown evidence source、错误编号、可用编号和具体位置。混合错误一次反馈，避免模型修完一处才看到下一处。
- 反馈要求每个事实段落独立引用真实支持材料，不继承上一段引用、不猜测/复制无关引用、不为过校验删除正文。临时判断可明确归入 assumptions，原创建议可由模型显式放入 design_implications，未支持的事实应进入 limitations 并标未核验。
- Researcher 提示同步上述契约。新增可选 Markdown design_implications，并在报告独立展示“模型推导，未经外部验证”，不混入用户已确认需求或外部调研事实。该栏使用引用时仍校验编号；任何栏目迁移都不意味着事实已获验证。
- 应用不会按关键词自动重分类原失败段落，不自动补引用或删段落。搜索与引用门禁、原三次无进展停止逻辑及累计调用均保留。引用ID有效只证明存在于已采集集合，不证明语义支持、工程可行性或事实真实性。

### 验证

新增5项专项：四段实际结构一次指出第2/3/4段、缺失和未知编号同时反馈、显式建议分栏且不变更requirements、模型接收精确反馈后无需重搜即可修正、连续三次坏报告仍停止并保留原文。与Markdown专项合计11项通过；根级check/build通过，前端保留既有chunk大于500kB提示。

真实失败报告仅在内存调用新parseResearchAction：准确报缺失第2/3/4段，未知ID集合为空。重放前后snapshot SHA-256一致，phase仍failed，calls仍10，seq仍52。没有自动重分类、保存修订报告、重新生成/付费调用、重置预算或重启用户后端。修复须后端安全重新加载后用于后续正常回合，不代表旧任务已完成。

原生全套在sandbox内碰到本机监听EPERM，未记作通过；另已请求允许本机监听的完整服务端回归，结果随后补记。代码未修改前端，未运行全套UI测试。

最终完整服务端回归287/287通过；git diff --check通过。真实任务只读重放与专项断言均通过，没有将历史失败状态改成成功。
