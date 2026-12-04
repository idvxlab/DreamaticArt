# Designer 评估 Markdown 格式修复计划

## 证据

最新修改任务 project-2026-12-04-8dc9c01d 的最后状态为 interrupted，原因是 Stopped; progress retained。停止前第8/9次Designer调用反馈 Missing Markdown section: dimension。rejectedAction实际含 ## dimension: breadth / depth / detail 以及各自检查项。另一个旧任务budget_exhausted仍保留较早单动作错误，不将其误报为本次新故障。

## 原因

当前record_review解析固定只读标题dimension对应的正文，不能接受行内值；同时actionDocument对多组dimension或重复check标题按重复字段拒绝。score/evidence行内写法也会失败。含义清楚的Markdown变体触发无价值纠错，消耗token。

## 实施

1. 只对record_review协议字段normalize dimension/score/evidence的行内值，支持半角/全角冒号；忽略代码围栏内文本，不宽泛改写设计正文。
2. 同一record_review可包含不同维度的多组检查。逐维分组，所有评价绑定请求时已接受planHash；在克隆状态中全部校验通过才统一保存，任一组失败则不提交部分评价。重复维度、未知检查、缺检查、非法分数仍拒绝。
3. 多动作响应仍只执行首个动作，不能在replace_plan的同一响应执行附带的自评或冻结。批量三维评价不是批量运行整个工作流。
4. 评价完成后反思门禁、差距反馈、当前规划哈希与冻结能力门禁继续生效。
5. 对真实失败原文、inline字段、重复组、非法check、部分失败不落盘和评估/反思完整链路做回归。不得重写用户任务、重置预算或付费重跑。
