# Markdown 交接改造计划

## 代码分析

当前 Researcher 把对话、来源与反馈 JSON.stringify 后作为 context，要求模型输出 JSON 动作，再把 JSON 中的字符串拼成研究报告。Designer 更严重：完整研究、规划、评价、Skill 每轮转成嵌套 JSON；模型必须生成带长篇 Markdown 字符串的 Plan JSON。引号、换行、嵌套结构错误会被当作动作失败，重复消耗调用预算。session-registry 的 review.md 甚至直接放 JSON 正文；公开中间文件还有 contract.json、plan.json、build-progress.json。

## 迁移原则

模型可读上下文、推理内容及阶段交接一律优先 Markdown。Researcher 报告、Designer 内容和评估直接用 Markdown，不再套 JSON 字符串。程序负责把最少元数据编译为现有类型契约，不要求模型复制版本、哈希、schema、默认端口和工作流版本。

执行 DAG 必须保留：Markdown 是模型交接与人读视图，应用从命名交付节点及依赖列表编译结构化图，再执行原有无环、覆盖、类型和冻结校验。不退回旧 design.md 标题解析执行逻辑。

必须保留 JSON 的范围：模型供应商 HTTP、前后端 API、会话快照、事件 JSONL、哈希与幂等数据、内部执行 DAG、媒体 API、版本 manifest。它们由程序生成，不回灌为模型的大段 context，不展示为默认中间文档。

## 实施顺序

1. 增加有界 Markdown 章节读取与输出协议：单一动作标题、命名字段章节、自然语言正文和列表；忽略代码围栏中的伪章节，拒绝重复关键章节，不要求模型转义内容。
2. Researcher 的对话/来源/context 改 Markdown，搜索、澄清、报告改 Markdown 动作；保留真实检索门禁与稳定引用编号。
3. Designer context 改研究原文、契约清单、当前规划 Markdown、评估、Skill；Markdown 节点与依赖编译为原有 Plan；评估绑定当前请求快照，仍通过原门禁。
4. 中间预览改 contract.md、plan.md、review.md、build-progress.md；JSON 状态保留私有运行目录，前端公开状态 API 不改。
5. 转换模拟模型 fixtures 为 Markdown，验证多行正文、引号、代码块、坏依赖、引用、旧评价失效、搜索必经及完整设计链。执行类型检查、构建和适当回归。

## 验收

原生模型提示和 context 不含序列化的嵌套 JSON；新默认预览不以 JSON 展示契约/评价/构建进度。模型不再负责填充程序派生字段。DAG、版本、检索、预算及冻结校验继续有效。不自动修改正在运行的任务或既有产物；运行服务须重新加载新协议。
