# 验收与最小修复

## 必做证据

内容：源目录/页范围对照、各类原题独立计数、每题小问/数据/图表/答案来源。定义、条件、推导、解答及材料论证进行语义核查并逐范围登记，不能只写“全通过”。若只检查代表章，其他章标未核查。

资料融合另查：所有模式逐主题对读各资料中要求纳入学习的实质条目与成品实际讲解，记录来源定位、讲解位置和修复结果；检查导读、总结和重点是否体现用户约定的资料作用，不能只查页数、链接和映射数量。资料明确只用于存档或对照时按其用途验收。已约定后续补资料的章节如实显示待补并保留现有内容；补入后复核受影响的讲解、总结、重点、练习关联与旧入口。课件主导才核查是否采用课堂主线；其他模式按各自约定主线验收，不以原页显示成功判定融合通过。

功能：各章独立、搜索、知识点往返、所有题型/小问可答、默认隐藏答案、AI标记、同题三次新增、草稿/公式/矩阵/表格/图片恢复、刷新、实际浏览器关闭重开、离线冷启动、完整备份及重复导入、冲突、不同教材隔离、内容升级后旧记录快照、存储拒绝/空间不足、无远程资源。

错题本另查客观错误与显式标记、手动撤销、正确重做保留记录、新错答恢复待复习、分章筛选、附件导出与完整备份恢复、版本不混并、ID迁移/删题以及只读禁写。旧模糊判分不因出现“不正确”三个字就自动收录。

视觉：实际浏览器宽屏与390px窄屏，公式/矩阵/长表格/折叠/输入，截图人工查看，不只测DOM。长表格可在内部横向滚动，不让全页溢出。记录浏览器版本、file://或HTTP、测试文件SHA。HTTP只能证明HTTP，不替代双击文件。

章首检查主要学习路径与复习、原资料入口是否层次清楚；目录较长时查看完整目录，不能仅凭首屏截图判定布局。若补充资料使用折叠，须从搜索、题目知识点和旧链接实际跳转，验证目标可见且往返草稿仍保留。

安全：把含脚本/事件属性/闭合script标签的内容与输入作为测试数据；不执行。备份不安全字段、跨书、缺附件和冲突应拒绝，原数据保留。不要使用真实作答记录做公开测试。

## 任务约定与审校时效的反例

新v2数据必须覆盖：混合资料未定主次不猜PPT优先；已有organization及章计划被尊重；用途引用非法源/章、重叠用途或主资料冲突被拒绝；只附原页不能标为integrated；仅对照的资料不能被当作主线。正文、相关来源、任务用途或融合处理改动后，旧pass必须失效；重新实际审查并绑定后才恢复通过。保持记录与目标ID不变也不能绕过时效检查。

review-binding只计算指纹，不能创建pass；review-state不能替代完整validate或实际语义对读。v1兼容构建应显示legacy-unverified，不自动转换为新审校通过。v1→v2用隔离浏览器验证旧草稿与提交快照，不能使用真实学生记录作为公开样本。

独立抽检必须先持久化原文观察，再提供生成内容；已有语义pass、生成者自述和修复结论不进入原文先读请求。参考用途不强求融合；未映射条目不得从样本候选中消失。计划、原文观察、题设或统一试卷条件变化时，检查旧结论失效。样本通过与全文完成分开显示。章级状态须验证缺证据、部分范围、旧渲染器、无效融合和仅参考原页的分支，不能根据下载成功或全局构建结果补画通过。

## 可运行测试

转换成品优先使用 `node /技能绝对路径/tests/runtime-check.cjs /工作区/教材.html /工作区/checks/runtime-report.json`，它读取本次教材真实 ID 与题型；`pass` 退出 0，`fail` 退出 1，缺能力等 `unverified` 退出 2。报告中的 `not_applicable` 不计为通过。真实截图仍需查看。Playwright 可放在工作区的 node_modules 或技能根目录，或使用 PLAYWRIGHT_MODULE 的绝对路径；浏览器用 BROWSER_EXECUTABLE 指定。

以下固定样本脚本用于开发回归；从安装目录外调用时给脚本、输入和输出传绝对路径，并用 PLAYWRIGHT_MODULE 指定现有模块。工作文件不要放进只读安装目录。

- `python3 -m unittest discover -s tests -p 'test_*.py'`：结构反例、公式拒绝、嵌入、安全、增量影响、跨目录/编码、环境失败和发布包隐私边界。
- `node tests/browser.cjs <通用样本HTML> <报告路径>`：独立临时profile、file://断网、三次提交、附件、关闭重开、备份、故障注入。
- `node tests/components.cjs <组件样本HTML> <报告路径>`：矩阵/公式/分录/表格/选择、不同教材与内容版本回溯（按实际脚本参数运行）。
- `python3 tests/make_components.py work/components` 生成合成组件三版本；再对其中components.html运行组件测试。
- `node tests/navigation.cjs <组件样本HTML> <报告路径>`：整卷入口、精确位置、连续刷新与跨章往返；异步存储条件必须逐次await，不把Promise当布尔通过。
- `node tests/assurance.cjs <旧v1HTML> <当前v2HTML> <过期审校HTML> <新构建v1HTML> <报告路径>`：合成样本验证v1→v2记录恢复、任务用途与融合位置展示、当前/过期/旧版状态及离线运行；截图另行人工核查。
- `node tests/grading.cjs`：规则缺项、精度丢失、数值格式和十进制容差边界；`tests/grading-ui.cjs`验证真实页面中格式错误不产生误判提交，具体参数见脚本。
- `node tests/demo.cjs <示例HTML> <输出目录>`：自编示例的实际作答、公式预览、20个字体离线加载、备份下载及宽窄屏截图。
- `node tests/mistakes.cjs` 与 `node tests/mistakes-ui.cjs <自写示例HTML> <输出目录>`：错题规则与真实离线复习、导出、迁移、只读故障；详见[错题本](mistakes.md)。
- `node tests/quality-ui.cjs <示例HTML> <输出目录>`：首页紧凑状态、章首默认折叠、展开范围、来源表及真实导航；宽窄屏完整截图需另行实际查看，脚本不替代视觉结论。
- 测试不自动证明真实教材完整，须另有 source-inventory 与语义审查。

存储故障回归必须保留已有历史及图片：分别注入启动写失败、启动读回失败和运行中配额失败，核对只读时仍能导出完整已保存记录、未保存草稿另行导出，不能提交/导入或误报成功，刷新恢复后重新探测。不能只测“报错文字出现”。环境检测另查工作区失败不连带误报Node/公式失败；字体打包逐文件核对字节和字体族/字重/样式，并实际在断网浏览器加载。

## 修复闭环

`{issueId,observed,evidence,component/source,minimalFix,round,retest,regression,status}` 保存到工作区。结构、渲染、引用、资源与确定计算可在生成副本修复；缺材料/歧义/冲突只能标记或补材料。默认同类问题三轮仍失败就停该修复链，输出具体阻塞与可用部分；用户明确要求继续时遵从后续指令，持续定位与复测，不以次数代替解决问题。

禁止删除难题、题设/测试断言、关闭保存、隐藏公式或换成联网资源来通过测试。升级旧HTML先备份，再核对ID、数据库和导入格式，迁移测试必须有旧样本和恢复路径。报告分 pass/fail/unverified，不把静态代码检查称为浏览器通过。自检只在本次调用执行，不承诺后台监控。


1.4.0 增量验收：资源报告须以最终HTML实际UTF-8字节核对，分项相加等于总字节；超限和报告路径错误不得覆盖既有HTML或源图片。图片副本除摘要和尺寸检查，还须实际查看细字、线条、公式和颜色；透明图、动画与特殊色彩模式不能静默丢失。

缺章验收用 `tests/make_partial.py 工作目录/partial` 生成七章三缺章的明确合成样本，再运行 `node tests/learning-range-ui.cjs 工作目录/partial/partial.html 工作目录/checks/ranges`。确认前两章连续可用、第三至第五章待补、后两章单独列出，首章待补时不虚构起始可用段。Windows流程与实际范围见[Windows验收](windows-validation.md)。

1.5.0 另执行 `node tests/mistake-exports.cjs`、真实下载与重开的 `tests/mistake-exports-ui.cjs`，以及估算和学科规则回归。独立复习 HTML 必须在 file:// 断网检查公式、历史图片、持久化、存储失败仍能导出及不改写主教材。成本校准只接受真实测量；合成日志仅验证算法。

## 2.1 学科组件验收

按 [示例重建说明](../examples/README.md) 生成 demo-subjects.html。运行 tests/experiments-ui.cjs，逐个试键盘、预设、复位、原始数据与作答隔离，核对 1440、390 和 320 像素放大布局下的数值与图文。查看完整章节和展开答案。再对实际交付 HTML 执行 runtime-check.cjs。两种报告都要核对页面错误、外部请求与文件摘要。

运行 test_experiments.py、test_contexts.py、test_quant.py 及其余完整回归，保留非法字段、越界、漏正文和占位符混入的反例。单元测试不代替对照原文。

## 讲解与交互

- 每本新书运行 tests/runtime-check.cjs，检查它实际配置的图解、术语、反思与正文。结合源材料对读图示的轴、量纲、分母、有效区间、边界和条件。单独核算图形随参数变化的结果。自动检查不承担这部分工作。
- 改动公共组件后，按 examples/README.md 重建三个自编示例并运行 tests/reading-ui.cjs。连续切换选项并标注阅读状态时，最后一次写入完成前不能显示成功，刷新后两项都要恢复。可在命令最后追加 2.4.0、2.3.0、2.2.1、2.2.0、2.1.1、2.1.0、2.0.0 或 1.6.1 的 demo-preparation.html，验证同一文件位置的旧版历史、草稿和理解标记。缺少旧文件时单列升级未验证。
- 桌面与窄屏分别试用键盘、预设、复位、字号、导航、回到习题和从头读完正文。查看截图中的分栏、公式、表格数字、图例、题目反馈与答案，确认未因折叠、重排或增加图解而丢失内容。另核查未配置新组件的旧结构。
- 新增讲解的边界和非法输入见 test_reading.py、test_story.py 与 test_labs.py。更改渲染器后，按新文件复测再更新章节证据。

## 备考与当前不懂专题（1.6.1）

有preparation时另按 [备考制作的验收](exam-preparation.md#6-先试完整单元再扩展与验收) 走完整学习任务；知识映射、答案暴露和组内连续学习须实测。`test_preparation.py` 检查全题覆盖/先修/时间预算，`preparation-records.cjs` 检查备份阅读状态校验，`test_select_learning_records.py` 检查最新状态与版本快照提取。`preparation-ui.cjs` 使用合成课程检查离线阅读、标记、快导航、解析追踪和备份，报告不替代真实用户体验或iPad实机验证。

阅读组件修改另验收：820/1024/1440宽度的长题中段、底部用视窗坐标直接点击状态按钮（不能让自动滚动掩盖按钮离屏）；实际浏览自动seen，后台/未显示不计，同次访问手动unseen保留，自动写入时手动意图排队，多页面更新保护，失败不显示已保存。可见性模拟与平板视窗分别标明，不代替真实iPad验证。

## 2.2 阅读与记录

按 [阅读与学习方式](study.md) 的复测说明执行。普通教材和备考分别验证 2.3.0 的同路径升级，可用 2.2.1、2.2.0 和 2.1.1 二次交叉检查。没有上一版时单列未验证。更换字号、切换专注、从题目往返、关闭浏览器重开后对照段落位置。读写失败时不误报保存，重复导入不重复计数。手工核对学科重点和正文条件，抽查深色大字号的首屏、长公式、长表、分录和图解。

## 2.3.0 知识库验收

除原有项目外，执行[标注与迁移验收](knowledge-management.md)。用发布版 2.3.0 和 2.2.1 的原文件验收，另查选区在重复、移动、删除、改版后的处理，禁止用直接改写旧记录解决冲突。

## 2.4.0 主动学习

运行 tests/test_active.py，以及 tests/{practice,recall}-ui.cjs（依次传教材、五学科、备考 HTML 和输出目录）、tests/active-store-ui.cjs（依次传当前与旧版通用教材 HTML、输出目录。2.3.0 验证尚无提示跟踪的历史，2.4.0 还要验证七类训练的原位恢复、备份往返和追加自评，两版分别跑）、tests/precision-ui.cjs（传五学科 HTML 和输出目录）。检查每个报告的输入摘要、错误、远程请求、实际浏览器和截图。无适用内容或未运行时单独说明。

## 2.5.0 复习和检测

使用包内的三份自编示例以及 2.4.0 正式版通用示例。测试输出保存在技能目录以外。先跑原有全量回归，再运行新增用例。以下命令在技能目录执行，BOOK、SUBJECTS、PREP 和 OLD 分别为重建的通用、五学科、备考 HTML 及原版通用 HTML，OUT 为新建的独立输出目录。

```sh
node tests/plan.cjs
node tests/plan-ui.cjs "$BOOK" "$OLD" "$OUT/plan"
node tests/evidence-ui.cjs "$SUBJECTS" "$OUT/evidence"
node tests/recall-items-ui.cjs "$BOOK" "$SUBJECTS" "$PREP" "$OUT/points"
node tests/quiz-ui.cjs "$BOOK" "$SUBJECTS" "$PREP" "$OUT/quiz"
node tests/long-book.cjs "$BOOK" "$OUT/large"
node tests/training-runtime.cjs "$BOOK" "$OUT/general"
node tests/training-runtime.cjs "$PREP" "$OUT/prep"
node tests/training-runtime.cjs "$SUBJECTS" "$OUT/subjects" accounting
```

实际成书也运行 training-runtime.cjs。它按存在的训练类型选取前、中、后章节，可追加变化章节 ID 核对样本，记录题目与范围；没有适用训练须说明。核对前隐藏状态、真实写入、路线、报告和截图。数学条件、解释与原题的关系仍要对照资料检查。原阅读、全书内容、可作答性和资料来源等验收全部保留。大书脚本仅用自编样本外壳和合成记录测量耗时，不能替代实际教材复测。更换设备或浏览器后使用独立配置和完整备份实测恢复。

## 2.6.0 防漏、联动与排期

先在原页与独立清单上模拟同步漏题、跨页缺问、遗漏答案块、错误来源和数值错误，确认会被拦截。见 [分页核查](source-integrity.md) 与 [指定复算](discipline-checks.md)。完整运行 Python 测试后，另在独立目录对三个自编成品验证下列脚本。对实际教材另检查适用的原页、答案、交互、记录和视图。

```sh
node tests/plan26.cjs
node tests/quiz-paths.cjs
node tests/plan-ui.cjs 通用.html 旧版通用.html 结果/复习
node tests/deep-reading-ui.cjs 通用.html 五学科.html 备考.html 结果/讲解
node tests/quiz-paths-ui.cjs 通用.html 五学科.html 备考.html 结果/补练
node tests/upgrade26-ui.cjs 通用.html 结果/恢复
```

核对旧记录导入、提前和按期复习、提示与错误、计划中的短时学习、关闭个人估时、笔记分支保留两份、逐问出处、用时与错误记录的备份。只把实际检查的浏览器、样本和交互列为已验证。

## 2.7 原页、定位与学习证据

新教材与升级到新版核查的课程执行 `--strict-integrity --require-profile 3.5`。对照原页检查不同编号、夹在两页小问之间的材料、同页多图、共同推导、结论错位及答案来源。全套 Python 测试包含漏题、漏图、错位、推导与数字错误等反例。对应检查不能替代逐问对读。

在原有全套回归基础上追加下列测试，分别使用随包数据生成的离线示例和独立空目录。浏览器直接打开本地文件，切勿使用含个人记录的环境。

```sh
node tests/learning27.cjs
node tests/learning27-ui.cjs 通用.html 五学科.html 结果/学习
node tests/location27-ui.cjs 五学科.html 结果/定位
node tests/reader27-ui.cjs 通用.html 五学科.html 结果/阅读
node tests/long-book.cjs 通用.html 结果/压力 --large
```

实际课程验证各问结论跳转、搜索别名、静态公式笔记、跨日独立复测、看过解析后答对、同日重复、旧记录辅助信息未知、日期例外、草稿续做和题目版本变化。导入旧备份前预览，恢复后复查版本、笔记、附件和草稿，重复导入确认未新增重复记录。查看窄屏长表放大与关闭、历史分页、正文定位和返回题目。大档合成 52 章、624 节、2,496 题、5,616 个公式、10,000 次作答、2,000 条笔记及 32 个微型 PNG。记录首中尾章、搜索、翻页、导出导入与冲突结果。该档不代表手机实机、大图或真实教材的审校结果。

## 2.8 逐段与逐问、间隔复测和讲解

运行全套 Python 测试，包括删段、错绑、缺少理由、误用旧核查、不同版本答案、无效选项和混合题判定的反例。以本包的三个自编示例断网复测。浏览器测试均使用全新的临时档案和独立的输出目录。

```sh
node tests/grading28.cjs
node tests/learning28.cjs
node tests/grading28-ui.cjs 通用.html 结果/判分/report.json
node tests/learning28-ui.cjs 通用.html 五学科.html 结果/学习28
node tests/coach28-ui.cjs 通用.html 五学科.html 备考.html 结果/讲解28
```

检查混合题分问结果和整题自评，数学负号及受控分数，跨午夜短间隔、跳过任务、休息日、变式重做和备份恢复。讲解在 320 与 1240 像素宽度下应默认折叠，各选项反馈和推理可读，练习跳转不泄露答案或产生作答。真实教材另须核对原段阅读顺序、排除理由、题设和每问应答要素。

## 2.9 新增验收

新制内容使用扫描版本 10 和 `--strict-integrity --require-profile 3.5`。保留旧版测试，另运行以下用例。检查上游和当前教材的真实题目，原页、语义审校、浏览器与视觉范围分别记录。三个自编示例不含整卷真题。

```sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
node tests/grading29.cjs
node tests/learning29.cjs
node tests/learning29-ui.cjs demo-subjects.html checks/time
node tests/reader29-ui.cjs demo-general.html demo-subjects.html demo-preparation.html checks/reader
node tests/mixed29-ui.cjs demo-general.html checks/mixed
```

复测共同题干、题后统一要求、遗漏否定和单位、映射复用、判分与解析冲突、提前练习、休息日、主客观混合题、旧记录、知识点独立性、预测和返回、搜索与笔记。对照备份原始记录，检查未改动题目的作答快照、提示与训练版本。测试反例包含故意错误的输入，不能从包内删除。章节无关的排版备注不应使整本教学审阅失效。

## 3.0 新增验收

执行全部 Python 测试及既有浏览器、备份和迁移检查。额外运行下列脚本，三个参数依次指重建的通用、五学科和备考示例，结果目录在技能目录外。实际教材仍要逐项检查原页、符号、图表、答案和交互。

```sh
node tests/learning30.cjs
node tests/learning30-ui.cjs 五学科.html 检查目录/时点
node tests/reader30-ui.cjs 通用.html 五学科.html 备考.html 检查目录/讲解
```

覆盖符号丢失、图表错配、题后指令和嵌套编号、取数重复、错误分母和单位、时间回拨及延迟提交。长书测试分别记录合成压力和真实材料核查范围，不把合成负载当作学科验收。

## 3.1 回归

先运行全部 test_*.py，并检查 tests/learning31.cjs。新用例覆盖重复及错位、分栏与续页、标签错线、分问指令、等式中间项、异常时间草稿、错前填写与提示后的延迟提交。合法重排需要核实依据。另用独立浏览器配置执行下列脚本并检查报告和截图。

```sh
node tests/reader31-ui.cjs demo-general.html demo-subjects.html demo-preparation.html checks/reader31
node tests/learning31-ui.cjs demo-subjects.html checks/learning31
```

以 3.0.0 正式版 HTML 为迁移基线。用合成作答验证原位升级、导出到新配置导入、重复导入、复测和答题历史。记录补练中修订的解答版本，保留旧尝试里的旧快照。不要把没有真实扫描件的测试扩展为 OCR 通过。

## 3.2 回归

以 3.1.0 正式版为本轮迁移基线，保留早期版本测试。新增测试先验证缺陷，再运行全部单元测试和浏览器回归。使用真实 file:// 文件，临时浏览器配置，断网检查。核对每个报告、输入摘要、脚本错误、外部请求、未适用与未执行项。双标签页共用同一浏览器存储，检查检测前后查看原题解析及旧历史、草稿、复习安排、重复导入和统计一致性。

~~~sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
node tests/learning32.cjs
node tests/reader32-ui.cjs demo-general.html demo-subjects.html demo-preparation.html checks/reader32
node tests/learning32-ui.cjs demo-subjects.html checks/learning32
~~~

按 [来源检查](sources32.md) 构造错排页眉的教学条件、句号后的续题、重复编号、引用第一问、共同精度指令等反例。图注改变语序、曲线标签对调、表列错序、算式结果正确但取数有误、错用量纲、讲解出现错误结论，都应触发复核或报错。逐一检查正文和折叠区。没有可比依据时标为待核。样本验证不代表新教材已通过。

## 3.3 回归

完整保留前述旧版用例，在独立输出目录额外执行以下检查。

```sh
python3 -B -m unittest discover -s tests -p 'test_*33.py'
node tests/learning33.cjs
node tests/reader33-ui.cjs demo-general.html demo-subjects.html demo-preparation.html checks/reader33
node tests/learning33-ui.cjs demo-subjects.html checks/learning33
```

先用原件逐条核对排除短句、页末材料、父问、尾部共同要求、读数单位和计算来源。用错数值、错单位、重复说明、旧结论制作反例。检查单页和多页题、单标签及多标签作答。分别测试直接刷新、重新打开、同书备份导入、不同讲解版本、空间不足和旧记录恢复。在宽屏与窄屏复看讲解和原题。只能为真实执行过的项目填写验收结果。

## 3.4 回归

保留上面的完整套件。原页漏段、跨页任务、父子问、精度、步骤验算、图文、凭据失效及讲解定位追加下列检查。浏览器用例见 tests/learning34-ui.cjs 文件头和参数，使用本地生成的五学科成品。交卷前后的解析查看、旧草稿、双标签、刷新与备份导入分别核对。保留旧书原配置验收，未迁移副本应无法冒用 3.4。
~~~sh
python3 -B -m unittest discover -s tests -p 'test_*34.py'
node tests/learning34.cjs
~~~

## 3.5 回归

在原套件上增加以下检查。原件中的限制条件、单位与整组指令，误差或区间两端，取数顺序与次数，跨列错位，重复引用和错问引文均须有会失败的用例。用完全相同的教材 ID 测试升级和备份。对照部分作答、超时、交卷、查看答案和重测的实际顺序。

~~~sh
python3 -B -m unittest discover -s tests -p 'test_*35.py'
node tests/learning35.cjs
node tests/learning35-ui.cjs demo-subjects.html checks/learning35
~~~

正式样本检查用 3.5 校验与第 10 版扫描。独立导出的错题副本仍保留原解析与自评。书内核查讲解是否只在对应题、对应小问及已核实的错答上出现。
