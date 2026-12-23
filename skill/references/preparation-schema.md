# 备考数据与公共组件（2.0.0）

继续使用课程 `schemaVersion:2`。学习目的与资料组织是两条轴：`organization.mode` 仍为 textbook/slides/outline/combined；可选 `course.preparation` 激活备考首页、单元和阅读队列。教材课程不添加该字段即可保留原流程。

```json
{
  "version": 1,
  "mode": "exam-prep",
  "learner": "零基础，主要用电脑和平板；先覆盖约定题库再复习困难题",
  "coverageGoal": "all-provided",
  "bankSourceIds": ["bank"],
  "targetQuestionIds": ["q1", "q2"],
  "units": [{
    "id": "u1", "title": "比例：先找基数", "goal": "区分比例差与相对变化",
    "sectionIds": ["ratio"], "prerequisiteIds": [],
    "representativeQuestionIds": ["q1"], "questionIds": ["q1", "q2"],
    "minutes": {"learn": 8, "scan": 4, "practice": 4, "review": 2}
  }],
  "schedule": [{"id": "session1", "title": "第一次学习", "unitIds": ["u1"],
    "availableMinutes": 30, "extraMinutes": 5}]
}
```

此片段只演示配置；ID必须引用本次真实课程。完整可运行的**自编测试数据**是 `tests/fixtures/preparation.json` 及相邻 `preparation-inventory.json`、`preparation-source.txt`，不代表任何官方比赛内容。

- `mode`：`exam-prep` 或 `targeted-review`；后一种用于从记录挑出的题目专题。
- `coverageGoal`：`all-provided` 要求目标集合等于指定 `bankSourceIds` 在课程题目来源中的全集；`selected` 用于用户选定范围/学习记录清单。独立来源清单继续负责发现原资料提取遗漏，不能从course自身题数证明题库完整。
- 每题只有一个主单元，单元 `questionIds` 的并集等于目标集合。题号与题ID不重编；`knowledgeIds` 可跨多个主题，但至少有一个指向主单元讲解。
- 单元 `sectionIds` 引用已有实质讲解，正文与公式继续放标准blocks，不复制进配置。原题来源可用 `role:question_bank`；`origin` 沿用已有枚举，不发明构建器不识别的类型。
- 单元按前置关系顺序排列，`prerequisiteIds` 引用前面的单元。代表题来自该单元题目，详细解释依照备考制作规则。
- `minutes` 四项为有限非负数、合计为正。`schedule` 可为空；有日程时各单元安排一次且尊重前置顺序。需要跨天的长单元先按方法拆分。`extraMinutes` 包含单元外的模拟、间隔回顾或休息等，要在任务说明中解释。
- 时间是估算。`report_preparation` 的 `budgetFeasible` 仅表示估算加总未超预算，不证明真人可按时掌握；无预算为null。超限警告在CLI和首页都显示，题目完整保留。

## 验证与构建

```sh
python3 /技能目录/scripts/preparation.py /工作区/course.json --out /工作区/checks/preparation.json
python3 /技能目录/scripts/pipeline.py validate /工作区/course.json --inventory /工作区/source-inventory.json --out /工作区/checks/structure.json
```

`preparation.py` 退出0为结构有效且没有时间超限警告，2为计划超限需处理，1为结构/输入错误。它不生成讲解或语义通过记录。主pipeline也验证该字段；非法配置不能用 `--allow-incomplete` 带入会崩溃的页面。构建仍按SKILL中的标准命令，自动内嵌 `assets/preparation.js/css`，不需要复制旧项目的冲刺脚本。

## 学习状态与备份

新增事件：`type:prep-reading`，字段 `questionId,questionVersion,answerVersion,value`，`value` 为 `unseen|seen|understood|unclear`；ID、courseId、at由现有存储服务添加。UI只统计当前版本匹配的状态；冲突需明确重新选择，不用随机ID猜用户操作先后。显示已看覆盖、看懂和仍不懂；答对仍以提交判断为准。

题页状态栏是 `main` 的直接子级，滚动题目与长解析时吸附在视窗顶部，按钮触控区域至少44px。单元说明与覆盖统计留在普通文档流，不把整块说明固定在屏幕上。

当前题目渲染、滚动位置恢复后，前台页签中实际进入正文视窗的题目自动记为seen；只看到操作栏、后台打开或在显示前离开不计。自动浏览不代表掌握、答对或完成作答。同次访问显式改回unseen后停止自动标记；再次打开并浏览会重新记录seen。understood、unclear及冲突状态不由自动浏览替换。

事件追加，完整备份仍为 `digital-textbook-backup` formatVersion 1，不改数据库版本或旧题快照。“看过并下一题”在同一事务内只把未看状态改为seen，不能覆盖另一个页面刚标的不懂或看懂。自动浏览另以观察到的最新事件ID作事务条件，保留其他页面刚做的显式重置；自动保存期间仍可点选理解状态，手动操作排队保存。所有写入纳入导航与备份等待，失败保留已持久化状态并允许手动重试。所有新状态使用现有备份导入/导出，存储不可用时不显示保存成功。

读取已导出记录使用 [复盘流程](learning-record-review.md) 的只读提取器。该工具兼容已知旧 `sprint-reading` 事件；其他旧格式先检查真实结构，再做专用适配，不根据字段名字猜语义。

## 维护验证

改备考配置运行 `tests/test_preparation.py`；改阅读事件运行 `tests/preparation-records.cjs`；改记录筛选运行 `tests/test_select_learning_records.py`。组件变化运行 `node tests/preparation-ui.cjs <合成测试HTML> <报告目录>`，用隔离profile检查file://离线、阅读标记、解析暴露、导航保存和备份。只对开发合成数据运行，不把用户题库/作答放入技能包。
