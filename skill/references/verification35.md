# 3.5 抽检证据

沿用[独立阅读流程](independent-review.md)。先锁定原件范围和抽样计划，交给未见过成品的审阅者。先单独读原件，写下定位、可核对的事实与推理，再取出成品对读。审阅者与作者分开登记，同模型另开上下文如实填写 sameModel。没有独立审阅时保留未核查状态。

1. 在 sourceRead.observations 的每行记录 expectedPoints。每项写一个可核查的条件、任务、结论或限制。默认每项为 content。需要单列答案出处时，另填等长的 pointKinds 数组，将该项设为 origin。至少保留一项内容核查。
2. 对照 records[].comparisons 的 point 从 0 计数。targetId 须来自同一抽样项。正文和答案用 path 定位到成品可读字段。根节点 target 指教材目标，guide 指同 ID 的深度讲解。数组下标从 0 开始。可用 scripts/review35.py 的 visible_paths(target, guide) 列出位置。解答块还要给 partId，并逐句确认结论属于该问。不得引用隐藏的评分规则。
3. sourceKey 摘自该条原件观察。quote 是成品原句。quoteKey 取该句中有区分度的片段。why 同时包含两处依据，说明条件和推论如何对应。若不同要点必须共用一句，分别标出不同关键词，后续项再写 sharedReason 说明为什么。来源项仅填 point、targetId、provenance。来源不能替代解答。
4. 核对表格还需对读原始行列、表头与单位，详见[取数与读表](grade35.md)。检查文字与图像含义，不能仅凭摘录存在就判断正确。对不上时用 pending 或 fail，记录具体位置和问题。修订后只重审失效范围。

示例取自教材样本的第二小问。

~~~json
{"point":1,"targetId":"q1","path":["target","answer","blocks",0,"text"],"partId":"b","sourceKey":"相邻样本","quote":"相邻记录不证明采集日期相同","quoteKey":"相邻记录","why":"相邻样本的位置只说明相邻记录的次序，不能据此推出同日采集。"}
~~~

脚本核验范围、归属、引用、重复和版本。独立性、语义是否成立以及未抽中内容仍须另查。3.4 及更早版本按原规则回读。旧结论不能直接改版本后复用。
