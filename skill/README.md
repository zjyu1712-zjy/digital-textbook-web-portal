# 数字教材与备考 · digital-textbook-html

将教材、课程组合资料、比赛/考试题库或学习记录，组织成可离线阅读、作答并保存学习记录的交互 HTML。

**3.7.0** · [今日学习与间隔复习](references/planning.md) · [混合练习与检测](references/quiz.md) · [主动学习](references/active-learning.md) · [个人知识库](references/knowledge-management.md) · [阅读设置与学习模式](references/study.md) · [三个离线示例的重建方法](examples/README.md)

3.7.0 增加[原页和分量检查](references/sources37.md)、[量级换算和读表](references/grade37.md)、[复核说明对读](references/verification37.md)和[近期复现与分格提示](references/learning37.md)。升级前导出完整学习备份。

3.6.0 提供[原件扫描与逐项核查](references/sources36.md)、[加权复算与复合表头核查](references/grade36.md)、[复核记录矛盾检查](references/verification36.md)和[多格作答与自查](references/learning36.md)。升级前保留旧文件并导出完整学习备份。

3.5.0 增加[跨页和逐问核查](references/sources35.md)、[逐笔复算和读表](references/grade35.md)、[抽检证据定位](references/verification35.md)及[交卷提示和复测修复](references/learning35.md)。先备份学习记录再升级。

3.4.0 使用[新版原页与分问核查](references/sources34.md)，加强[复算](references/grade34.md)、[审阅与图表核对](references/verification34.md)和[跨版本作答与错题辅导](references/learning34.md)。先用本题的数据解释，再按需打开另例。

3.3.0 增加[多页与分问](references/sources33.md)、[计算复核](references/grade33.md)、[图表与局部练习](references/understanding33.md)和[查看解析与复测](references/learning33.md)。

3.2.0 加强[续题、排除与分问](references/sources32.md)、[图文与推理](references/understanding32.md)、[等式和取数](references/grade32.md)、[独立作答](references/learning32.md)。

3.1 加强[重复原句和跨页接续](references/sources31.md)、[图表与逐步讲解](references/understanding31.md)、[分问要求及等式复算](references/grade31.md)、[复测与草稿](references/learning31.md)。保留先前的教材身份和备份格式。

3.0 新增[逐图逐表核查](references/sources30.md)、[逐问要求与复算](references/grade30.md)、[难点讲解与局部修订](references/understanding30.md)。阅读时可在投资乘数讲解里调整消费倾向，比较各轮产出的变化。

2.9 增加[关键内容与判分复核](references/precision29.md)，按小问追踪复测，保留有效时刻前的练习。试试在对比讲解中先猜再验证，或在《记录与测量》中打开“少测一次，结果会变吗？”。

2.8 把原文逐段对应到正文和题目，逐问检查理由、计算、条件等作答要求。打开小节的分层讲解，可换一个条件试想，再对照推理。混合题可以分问反馈，主观部分保留自评。复测区分跨日与实际间隔，读者可设休息日、调整复测间隔，回到首页能看到建议先做的一项。

2.7 会检查跨页题和未编号的图表，核对每个小问的结论与出处。展开解析可定位到对应结论。复习时能区分看过提示后答对和隔天独立答对，按已确认的错因找同类题。长题可保存草稿分次完成，大表可放大，作答历史按页查看。

2.6 的[原页反查与小问核对](references/source-integrity.md)会提示疑似漏页、跳号与缺解，支持对指定数字和表格[重新计算](references/discipline-checks.md)。学习时可展开[图解、推导与先修知识](references/deep-reading.md)。复习可以提前，原到期日不会因此推迟。交卷后可定位到具体小问，按错因补练，重新独立检测。恢复备份前先预览，符合条件的笔记冲突可保留两份。

从首页“今日学习”进入按天安排的任务。可更改可用时间，调整复习先后，或进入独立检测，交卷后统一核对。复习、训练和检测与原题历史分开保存。

在同一个 HTML 中切换完整学习、专注学习、快速复习与主动回忆。顶栏可调整五种主题、字号、行距、段距、宽度、字体、公式和标题比例。个人首页可直接回到上次位置，查看未完成练习、标记与收藏。

保留[五类学科演示](references/experiments.md)。改变矩阵向量、比较采购结算方式、核对材料与原理、调整投资，或比较样本变化。所有示例都能用随包数据重建。

保留问题导读、点按术语、关系图、逐步推导和可调参数的图解。请按[阅读设计](references/reading.md)选择与材料匹配的组件。新增内容单独标明依据，原文和原题仍需逐项核对。

教材模式按章节学习。只有题库或考试提纲时，也可以直接[制作备考单元](references/exam-preparation.md)。在备考与专题复盘页面，滚动长题时仍可切换题目、标记理解状态。打开题目后会自动记录“已看过”，“看懂”和“仍不懂”由你选择。

**这是跨平台 Agent Skill，不限于 Codex。** 同一套规则、构建器与学习组件可安装到支持 [Agent Skills](https://agentskills.io/specification) 的 AI 助手。Claude Code、Cursor、GitHub Copilot CLI、Gemini CLI 和 Codex 的接入方式见下表。`agents/openai.yaml` 只是可选的 Codex 界面信息，不要求使用 OpenAI 模型或 API。

“支持安装插件”不等于“支持这个技能格式”。AI 还要获准读取资料、写文件、执行 Python/Node、查看原页并检查浏览器。只有聊天功能，或仅支持 MCP/其他专有插件格式的产品，不能仅上传本包就完成转换；需要相应执行环境或另外开发适配。**打开 HTML 模板也不会自动识别教材。** 教材理解、来源匹配、答案推导与语义核查由调用技能的模型完成。

## 先看成品

选中正文即可划线、写笔记，也可以把段落和题目加入收藏夹。在“我的知识库”中按章节、标签或颜色查找摘录，点开即可回到原文。自评和练习表现分开显示，便于整理复习清单。

升级教材前请导出完整备份并保留原 HTML。新版沿用旧作答和阅读记录。无法唯一匹配的摘录会放进“待定位”，确认原文后可手动重新关联。

在首页展开“先预测，再读讲解”，也可以切换到主动回忆。在题目下方展开“试着练一练”，按需查看提示、分步核对或练习变式。训练单独记录，导出完整备份时一并保存。

三个示例均可用随包数据重建。升级同一本书前，请先导出旧版完整备份。

试用新版时，可以从五门课示例中的“同样的面积，符号从哪里来？”开始。选择一种判断，再展开推理和适用范围。

[下载 3.7.0 安装包](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.7.0/digital-textbook-html-3.7.0.zip) · [示例重建方法](examples/README.md) · [上版 3.6.0](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/tag/v3.6.0)

下列三个示例均可下载后直接打开。可在首页进入“今日学习”，选择 10 分钟体验复习计划。在右上角切换阅读主题，进入小节后试试专注学习、收藏与快速复习。

- [五门课，五个小实验](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.7.0/demo-subjects.html) 拖动向量、比较两笔业务、点选理论材料、调整投资或样本值，再试做五道练习。
- [教材示例 · 记录与测量](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.7.0/demo-general.html) 含两章六道原有题和一道 AI 补练。试试单位换算、逐问反馈、公式和表格作答，再导出完整备份。
- [备考示例 · 数据计算](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.7.0/demo-preparation.html) 包含两个单元六题，可从讲解进入练习，标记“仍不懂”后集中复习。

| 章节阅读（宽屏） | 公式作答（宽屏） | 备份与恢复（390px） |
| --- | --- | --- |
| ![章节阅读](examples/screens/chapter-1440.png) | ![公式作答](examples/screens/formula-1440.png) | ![备份与恢复](examples/screens/backup-390.png) |

这是自编节选，不是完整出版教材，也不代表所有学科已完成验证。截图与本轮实际验证条件、原文及重建方法见 [示例说明](examples/README.md)。

## 安装与调用

两种方式任选其一。使用生成后的 HTML 不需要 Python、Node 或安装技能。

**方式一　手动安装。** 解压 digital-textbook-html-3.7.0.zip，将完整 digital-textbook-html 目录放入 AI 助手的技能目录。升级前备份已有安装，先比对本地改动。各平台目录见[跨平台说明](references/platform-compatibility.md)。

**方式二　安装仓库中的公开版本。** 安装前先核对公开仓库的版本。

```sh
node -v  # skills CLI 要求 Node.js 22.20+
npx skills add zjyu1712-zjy/digital-textbook-html --skill digital-textbook-html
```

[skills CLI](https://github.com/vercel-labs/skills) 默认安装到当前项目；跨项目使用加 `--global`。如果 Node 版本较低或安装器无法运行，可以直接使用方式一，不必为了安装技能强制升级运行环境。生成端与浏览器验收的要求见下方版本矩阵。

可明确指定目标，例如：

```sh
npx skills add zjyu1712-zjy/digital-textbook-html --skill digital-textbook-html --agent claude-code
```

| 你的 AI | `--agent` 参数 | 安装后如何调用 |
| --- | --- | --- |
| Claude Code | `claude-code` | `/digital-textbook-html` 或自然语言指定 |
| Cursor Agent | `cursor` | 输入 `/`，选择 `digital-textbook-html` |
| GitHub Copilot CLI | `github-copilot` | `/digital-textbook-html`；可用 `/skills info digital-textbook-html` 查看 |
| Gemini CLI | `gemini-cli` | `/skills list` 查看，再用自然语言要求使用该技能 |
| Codex | `codex` | `$digital-textbook-html` 或自然语言指定 |

安装后可以直接说：

> 使用 digital-textbook-html 数字教材转换技能，按其中的学习习惯，把我上传的教材转换成完整交互 HTML。先盘点资料与运行环境，再转换、核查和修复，最后交付一个可离线打开的 HTML。

只有一本教材也能开始；没有真题不会生成假真题。分批上传时先说“还没发齐，先不要转换”，发齐后再开始。若宿主没有识别技能，先检查其技能列表、安装目录与权限，不把“复制了文件”等同于“模型已调用”。

技能包是标准 Agent Skills 目录，不是任意平台通用的插件商店包；只在目标产品支持此格式时上传。不要只复制 `SKILL.md`，需保留 scripts、references、assets、tests 和 examples。

## 能力与质量

- **资料组织：**教材主导、教师课件主导、提纲主导、组合资料；主次和用途按使用者要求确定，不因提供PPT就默认课件主导。
- **内容融合：**纳入学习的资料须实际融入知识点讲解、总结和重点呈现；后续补资料同步更新受影响内容，不能仅附上文件或原页。明确仅作存档或对照的资料按指定用途保留。
- **任务资料约定：**逐份记录用途、适用章节和用户要求；混合资料未定主次时不按PPT类型猜测。
- **融合与审校证据：**记录知识点实际进入讲解、总结和重点的位置；审校绑定当时内容及相关来源，变化后提示复核。脚本检查绑定时效，不自动判断知识正确。
- **学科策略：**数学与推导、理论与论述、模型与图形、会计业务与表格、数据与统计、通用教材，可组合使用。
- **学习页面：**独立章节、搜索、知识点与题目跳转、原例题/原练习、真题整卷入口、隐藏答案及来源标记。
- **作答与记录：**文字、填空、数值、选择、多选、公式、矩阵、分录、表格；图片附件、草稿自动保存、追加历次作答、完整备份导入导出。
- **错题复习：**明确的客观错答和手动标记进入错题本；按章筛选、重做、标记掌握并导出JSON、Markdown、CSV或单文件离线复习页。复习页记录独立保存，主教材的历史不被覆盖。不同题目/答案版本分别保留，正确重做不删除过去的错误。
- **独立抽检：**按原资料清单抽取跨章节、来源与类型的样本，先独立读原文，再检查生成讲解、总结与重点。保存原文观察和逐样本依据；内容变化后旧结论过期，抽样通过不冒充全文通过。
- **章级状态：**分别显示内容整理、审校、抽检、离线功能和视觉检查的范围；没有实际证据时显示未验证。首页显示本次可学习章数、从首章开始的连续范围和其他可用段，缺章保留具体待补说明。
- **体积管理：**构建报告正文数据、图片、字体和脚本的实际占用；默认60MiB提醒、100MiB阻断。可选图片工具只生成副本，保留原件和摘要，使用前须核对可读性。

- **工作量估算：**按实际页数、处理单元和抽样计划列出调用区间；未知时间和费用不填零。可从真实调用日志校准，明确缓存复用与恢复边界，见[说明](references/cost-and-resume.md)。
- **明确学科检查：**对声明的真实表格/矩阵检查借贷、合计、百分比、频数与维度，定位不一致的行列；未配置不算通过，不替代语义审校，见[规则](references/discipline-checks.md)。

原题、原答案与 AI 参考答案分别标记。缺页、模糊题设、版本冲突和无法确认的答案须明确报告；不能用摘要、原创自测或编造内容代替教材。更换 AI 不改变这些标准，也不保证不同模型的教学质量相同。

## 运行环境

| 用途 | 所需环境 |
| --- | --- |
| 下载 ZIP、手动安装 | 不要求 Node |
| 使用 skills CLI 安装 | Node 22.20+（外部安装器要求） |
| 构建无公式内容 | Python 3.9+ |
| 构建含公式内容 | Python 3.9+、Node；推荐已验证的 Node 24 |
| 浏览器验收 | Node 20+、Playwright、可用的 Chromium 系浏览器 |
| 打开生成的 HTML | 浏览器，无需安装上述生成工具 |

原资料读取、PDF/扫描件识别和查看原页由宿主提供，本仓库不内置万能 OCR，也不自动购买或调用第三方模型。

在任意工作目录，以技能的实际绝对路径检测环境：

```sh
python3 /path/to/digital-textbook-html/scripts/doctor.py --workspace /path/to/textbook-work --out /path/to/textbook-work/checks/environment.json
```

检测器不安装软件、不改全局配置、不联网。`buildReady` 只表示基础构建环境就绪；原页识别、语义核查、真实浏览器存储及视觉检查仍须实际执行，不能用环境检测代替验收。`NODE_BINARY`、`PLAYWRIGHT_MODULE`、`BROWSER_EXECUTABLE` 可以指向宿主已有工具。

**最终学习 HTML 无需上述依赖：**正文、图片、数学资源、样式与脚本均内嵌，可在浏览器离线打开。记录存于当前浏览器，不会写回 HTML；换浏览器、设备或文件入口，以及清理浏览器前，应导出完整备份。存储只读时仍可查看和导出已有记录，新作答不能保存或提交。不同浏览器的 file:// 隔离方式可能不同，相同书ID不保证跨文件共享；实测范围见[示例说明](examples/README.md)。

## 验证与维护

[1.1.0 验收记录](references/release-1.1.0.md) 区分格式核实、安装测试、模型实际调用与成品浏览器测试；不能把安装器成功写成所有 AI 都已完成真实教材转换。

入口是 [SKILL.md](SKILL.md)，偏好是 [references/preferences.md](references/preferences.md)，通用质量与内容结构分别在 [质量契约](references/quality.md)、[数据契约](references/schema.md)。安装目录作为只读资源；需要定制样式时复制到工作区后修改副本，不影响其他项目。

本仓库只包含方法、组件、工具与自编测试资料，不含五门课程私有教材、课件、真实作答记录、密钥或网页部署工程。KaTeX 与字体保留 [第三方许可证](assets/vendor/KaTeX-LICENSE.txt)。1.2.0新制作采用内容结构v2；旧v1仍可读取和构建，但未绑定的旧审校记录明确标为待核查。升级说明见 [任务资料约定与审校时效](references/task-contract-and-review.md)。学习存储键、题目 ID 和备份格式不变。
