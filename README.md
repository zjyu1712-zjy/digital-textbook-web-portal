# 书页 · 数字教材与备考

使用者打开网站，选择数字教材、比赛／考试备考或学习记录复盘，上传对应资料，下载可离线学习的 HTML。无需安装 Codex、配置模型密钥或启动本机服务器。

**网页端 0.23.0，随包技能 3.6.0。** 通过本地 HTTP 上传和下载自编资料，检查生成的 HTML 及离线交互。验证使用模拟模型回复，详见[验收记录](ACCEPTANCE.md)。模拟回复只用于测试。

本版接入 [数字教材 3.6.0](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/tag/v3.6.0)，[原始提交 a6a9b99](https://github.com/zjyu1712-zjy/digital-textbook-html/commit/a6a9b99665cae94c8f9ba82f57b7656179b8b5db) 与随包文件逐项对应。同一个 HTML 可以按章完整学习、一次专注读一节，或按章节、薄弱点、收藏快速复习。右上角可设置五种主题、字号、段落间距和公式大小。首页能回到上次位置，查看阅读进度和未提交练习。掌握程度由学习者标记，题目对错单独记录。

新教材使用[第 11 版原页扫描](skill/references/sources36.md)。先核对原件中的图表、同句多次出现的位置、双栏和跨页续题，再按组别及父子问关联题干、作答区和解析。即使一页的题干以句号结束，下一页也可能接着给数据。标题、页眉或范围外的内容须记录排除理由。页首页尾反复出现的适用条件仍须保留。检查续页数据和证明任务，单独提取父问中的求解要求。题尾限定须对应到指定组别的小问，保留有效数字与小数位的区别。核对跨页读数及万人、百分点等单位。反复出现的固定条件或抽样规则仍需对照原文。按父问和子问区分“前者”“后者”和前置例外，逐个检查并列终值、误差和区间端点。

制作过程中[对照原图和文字](skill/references/verification34.md)，检查图例归属、斜率、交点、曲线移动和表格中的对象、读数、单位换算及极值。按题意核对每个小问的结论、出处及验证、精度和方法等要求。[逐步复算](skill/references/grade36.md)覆盖正文、解答和补充讲解等位置。计算时对照原数、中间小计、大小关系、量纲和复核结论。先按表头、年份、季度、测次和对象定位，再比较读数与单位。计算加权平均时逐组核对取数、权重和分母，检查每个中间式。[独立抽检](skill/references/verification36.md)先读原件，每项观察另记实际引文、位置和对应依据。解答还需定位到所属小问。复核说明会与引文对照，检查否定词、取数和分母等差异。需要另行核实的关系须逐一记录原式、位置、核查方法和结果。缺少依据或复用空泛结论会触发重新核查。未解决的疑点会阻止完整成品下载。自动检查无法保证识别全部复杂版面或判断学科结论。

展开「换个条件」可以先预测，再核对推理和适用范围。带有「我卡在这里」的小节还可回看具体推理，换一个例子，练习其中一步。预测、订正和局部练习随完整备份保存，不增加独立答对次数。作答期间在同一浏览器的另一标签页展开同版解析，会影响[独立作答判断](skill/references/learning36.md)。继续旧草稿时按实际查看的答案版本和时间判断。交卷后才重看解析不会改写原成绩。旧备份中未记录的查看行为无法追溯。

在原有讲解中展开“这一步为什么成立？”，对照推理和自检。原题、交卷结果、作答历史和书内错题回看共用同版提示。查看解析时，命中核实过的典型错答才会出现针对本题的小问讲解。单独导出的错题页保留原解与自评。同一小问有多个输入框时，可逐项展开错答说明或自查提示。检测里一格未填，另一格的明确错误仍会让对应小问回到待复测。未填本身不判错。限时检测到期后未再编辑且时间可信时，延迟保存仍按锁卷时间排列学习证据。到期锁定后才查看解析，不影响此前的独立作答记录。先核对本题原解与数据，再按需跳转到另一组数据做实验。答错前就已填写的检测即使稍后交卷，也不能证明已经独立订正。复测按小问首次实质作答的时间判断，提前写好再延迟交卷不会算作到期后首次作答。首次无提示答对的变式按换数、条件、解法和综合应用区分。学习时可以从知识点跳到相关题目，长表可放大，历史记录可翻页。同一题关联多个知识点时，按实际小问区分学习证据。提前答对保留原定的正式复测机会。曾经答错的题，使用提示或先看解析后答对仍会留在待复测范围。曾错题需要在不同日期独立答对两次，且达到设定的间隔才算通过复测。默认间隔 12 小时，可在今日学习中调整。自评和缺少辅助信息的旧记录单独保留。学习计划支持周末及指定日期的时长，长题可先做一部分，下次继续草稿。

正文中的[分层讲解](skill/references/deep-reading.md)按需展开。遇到支持联动的实验，可以先预测，再把题设应用到实验，比较不同选择的理由，再回到相关练习。混合题可以分问核对客观部分，主观部分保留自评。选择易混辨析、薄弱点或考前检测时只使用已收录的题目，交卷后可针对具体小问补练。提前复习不会推迟原到期日。导入记录前可预览备份，适合单独保留的冲突笔记可以选择另存一份。

打开[今日学习](skill/references/planning.md)可按 10、30 或 60 分钟安排复习和新课，也能自定时长、考试日和章节范围。阅读器按本机日期与学习记录给出复习建议。学习报告分开显示自评、独立作答、提示使用和跨日表现。首页给出建议先做的一项，详细计划和报告按需展开。休息日可以指定为零分钟，今天跳过的任务留在后续安排中。

同一小节可有多道[知识点回忆题](skill/references/recall-training.md)。遇到困难时可先补基础，再带着草稿回来。按实际错因和小问定位补练，缺少对应题时回看原文。[混合练习与独立检测](skill/references/quiz.md)从现有题库选取整题，可选限时。检测交卷后统一核对。完整备份包括计划、训练和检测的修订记录。每本教材单独保存。

阅读前可以先预测，切换到“主动回忆”后先写或口述，再核对讲解。打开题目下方的“试着练一练”，可按需查看提示、拆解步骤、对照变式或记录错因。知识库里的划线与笔记可以做成回忆卡。七类训练记录随完整备份导出，原题单独提交。旧版没有记录提示使用情况的作答会保留原状态。

转换时按资料选择合适的[主动学习训练](skill/references/active-learning.md)。模型先提出练习，在后续核查中逐项给出对读依据。无法核对的部分需要补充资料或修正。专项训练不计入原文、原题或小问覆盖。没有专项训练的小节也可使用原文对照。

每条知识点回忆题都需要本小节来源、独立核查依据和内容版本。生成模型不能签发自己的核查记录。网页端将有依据的前置题关联限制在当前制作单元，以便使用同一组原页交叉核查。初稿和最终下载文件均运行随包的 `tests/training-runtime.cjs`，按训练类型抽查首、中、末适用章节。报告与成品摘要不符、检查缺失或抽检失败都会阻止下载。训练抽样只验证选中的交互，教学内容仍须逐项对读。

在正文选中文字即可划线、加书签、写笔记或记录疑问。[我的知识库](skill/references/knowledge-management.md)支持按标签与章节查找、返回原文、管理收藏夹和导出复习清单。可对照最近作答情况，分别为小节和有资料依据的细分知识点标记掌握度。

学习记录保存在本机浏览器。换设备、换文件或更新前，请从原学习页导出完整备份。复习清单无法替代完整备份。正文发生变化时，无法唯一匹配的摘录会列入“待定位”。如两份备份各自修改了同一条笔记，先分别保留两份备份，核对版本后再整理。

切换模式、调整字号或旋转屏幕时尽量保留正在读的段落。快速复习记住筛选条件，从练习查看知识点后可以回到原题。小屏目录和设置面板独立滚动。复盘时会核对所选手写附件的图片格式、字节数和内容摘要，旧备份缺少这些字段时仍按实际图片校验。

保留问题导读、术语、分步推导、关系图和五类离线演示。学习者可以拖动向量观察行列式与面积、切换现购与赊购核对余额、逐段对照论据、调整投资观察均衡，或改变一个样本值比较均值和中位数。仅在原资料和模型条件合适时选用。主资料的条件、证明、例题与原解仍需完整保留。已有下载文件不会自动更新，请先备份学习记录。

可以先下载自编示例试读，无需配置服务器或模型。[数据计算](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.6.0/demo-preparation.html)可拖动占比并试用独立检测，[五门课，五个小实验](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.6.0/demo-subjects.html)可切换专注学习、试用五种演示和十二个小问，[记录与测量](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v3.6.0/demo-general.html)可体验一题三问、单位换算和理由自评。

备考与学习记录复盘的题页提供吸附状态栏：滚动长题和解析时可随手标记理解状态、切换题目；题目在前台实际显示后自动记录“已看过”。已懂、仍不懂与作答对错分别保存。

本仓库包含网页、任务后台、转换流程、检查工具与 Docker Compose 部署配置。仅需在 Codex 中使用 Skill 时，可使用独立的 [digital-textbook-html 仓库](https://github.com/zjyu1712-zjy/digital-textbook-html)。本工程随附 `skill/`，部署时不需要安装 Codex，也不需要从另一仓库临时下载组件。

中国大陆、月预算 200 元以内的试用部署，先看 [国内上线步骤](docs/mainland-deployment.md)：阿里云账号、百炼北京模型 API、轻量服务器与域名备案。对应配置为 `.env.bailian.example`；无需使用者安装 Codex。

[下载网页端 0.23.0 部署包](https://github.com/zjyu1712-zjy/digital-textbook-web-portal/releases/download/v0.23.0/digital-textbook-web-portal-0.23.0.zip) · [发布说明与校验值](https://github.com/zjyu1712-zjy/digital-textbook-web-portal/releases/tag/v0.23.0)

解压后进入工程根目录，按所选模型服务复制配置示例为 `.env`。也可以使用 Git 获取同一版本。

```sh
git clone --branch v0.23.0 https://github.com/zjyu1712-zjy/digital-textbook-web-portal.git
cd digital-textbook-web-portal
cp .env.example .env
```

也可以在 GitHub 仓库页面选择 **Code → Download ZIP** 后解压。填写 `.env` 后，按照下面的步骤部署；将代码上传到 GitHub 本身不会启动转换服务，GitHub Pages 也不能运行本工程的后台。

## 三种学习任务

| 任务 | 上传内容 | 生成结果 |
|---|---|---|
| 数字教材 | 教材、课件、提纲、解析和真题，可指定主次 | 按资料范围展开的讲解与练习 |
| 比赛／考试备考 | 至少一份标为“题库”的资料，可另配大纲、样卷和教材 | 按知识单元连接基础讲解、代表题、全部题库与复习日程 |
| 学习记录复盘 | 一份完整学习备份 JSON，以及对应的课程 JSON 或学习 HTML/HTM | 提取当前标为“仍不懂”的题，保留原题与原作答，生成独立复盘专题 |

备考和复盘可填写学习基础、设备、天数与每天时间。题库允许单独输入，不强制附教材。学习日程保留全部目标题；超出时间预算时明确提示，不删题凑进度，也不把“看过”算作“掌握”。

复盘目前接收本技能的 `digital-textbook-backup` v1 完整备份与 schema 1/2 课程。完整备份可能含个人笔记、划线和图片，提交前请确认可上传。若只想恢复原有记录，请在原学习页使用“备份与恢复”。按题目和答案版本选取“仍不懂”，同时区分已提交与未提交；后续已标为懂的题不再选入。缺失快照、版本冲突、无法还原的题图或附件会说明原因，不能用当前题替换旧题。上传的 HTML 只解析内嵌课程数据，不执行其中脚本。原文件与原记录不改写；专题有独立课程身份，原答案与新增 AI 解析分开标明。旧系统的任意 JSON、截图或错题 CSV 不能替代完整备份。

## 网站管理者上线

准备一台可访问模型服务的 Linux 服务器、Docker Compose、指向服务器的域名，以及模型 API 凭据。支持阿里云百炼北京业务空间（视觉输入、非思考 JSON mode）或 OpenAI Responses（视觉输入、JSON mode）。模型调用与服务器费用由管理者承担；ChatGPT/Codex 登录状态不会自动变成此网站的 API 凭据。建议先限量试用，通过短教材实际转换再开放。

1. 在服务器下载本工程。百炼复制 `.env.bailian.example` 为 `.env`，填写业务空间、模型与 API Key；OpenAI 使用 `.env.example`。两者都要填写 `PORTAL_DOMAIN` 及一致的 HTTPS `PORTAL_PUBLIC_ORIGIN`。不要把密钥发到聊天、前端代码或分享包里。
2. 可设置 `PORTAL_ACCESS_CODE`，先让使用者凭共享访问码进入转换。访问码不是模型密钥，也不是账号系统。未设置访问码时，知道网站地址的人均可提交并消耗模型费用；仍有任务、文件、调用和存储限额。
3. 确认域名已经解析，80/443 端口可达，然后在该目录执行：

   ```sh
   docker compose up --build -d
   docker compose exec portal python scripts/preflight.py --browser
   ```

   Caddy 提供 HTTPS。后台不直接公开 8000 端口。必须保持 Gunicorn **一个进程**，线程可以处理上传与查询；另有一个串行后台工作线程。SQLite 与任务文件使用持久卷。多副本、跨机器队列未实现。

   默认资料总量 60 MiB，上传编码后更大，代理限额设为 96 MiB。若调整 `PORTAL_MAX_TOTAL_BYTES`，同步调整 `Caddyfile` 的 `max_size`，至少预留原文件总量的 4/3 和请求元数据空间。

4. 打开你的 HTTPS 地址，先上传 `skill/tests/fixtures/general-source.txt` 自编短样本。它将通过真实模型处理，检查后下载 HTML。核查内容、答案标签和保存恢复，再用代表性 PDF（含扫描页、公式、图表和练习）验证。预检不调用模型，不等于 API 权限和真实转换已验证。
5. 分享网站地址；普通使用者只需要网页。下载后离线阅读、作答和备份，不依赖网站继续运行。

不要未经备份执行 `docker compose down -v`，这会删除任务数据卷。普通 `down`/`up` 保留卷；运行中任务重启后标为已中断，使用者点“继续/重试”，已通过的模型调用按输入、规则、模型和图片摘要从检查点复用。

## 本机查看网页

无需填写密钥即可看上传界面，但提交会明确禁用。

```sh
python3 -m portal --port 8000
```

打开 `http://127.0.0.1:8000`。此开发入口只监听本机，不能把它当作公网发布方式。手动运行转换时，Python 需 3.12 或更新版，安装 `requirements.txt`、Node/Playwright 和可用 Chromium 浏览器；可设置 `NODE_BINARY`、`PLAYWRIGHT_MODULE`、`BROWSER_EXECUTABLE`。容器使用 Python 3.12、Node 24 和 Linux Chromium；各版本的容器检查结果见发布记录。手动运行需 Node 20 或更新版；Node 18 无法启动当前 Playwright。

## 转换与检查

- 上传时可为辅料选择补充解释、例证、题目解析或仅对照，并填写具体要求；角色名称不会自动决定主次。计划阶段记录逐份资料用途与章节重点，生成阶段记录真正融入讲解、总结与重点的位置。
- 新任务生成 schema v2；独立请求实际审查通过后，才把审查记录绑定到最终题目、答案、来源、用途和融合内容。审查之后的知识内容变化不能靠重新计算绑定掩盖。
- 在逐单元核查之外增加先读来源的独立抽检：按章节、来源和内容类型选样，每个样本先用独立无会话请求读取原页并保存观察，再另行对照生成的讲解、总结、重点和题目。原页不可定位、必要条件缺失或抽检不通过时停止交付。这里的“独立”指请求与上下文分开，仍使用同一模型，不代表不同模型或人工复核；抽样通过也不代表全文无误。
- 章节页分别展示内容、审校、抽检、离线和视觉检查的实际状态。离线证据绑定到当前章节内容与实际检查文件，只覆盖打开的小节、题目及实际输入恢复的题目；共享存储检查不扩大为每题作答通过，未覆盖的视觉检查保持未验证。旧任务即使已可下载，也不会自动补成新增抽检阶段已通过。
- 下载的 HTML 内嵌错题本：归集明确判错的客观题和手动标记的题目，主观题不自动判错；支持按章筛选、查看解析与历次作答、重做、待复习/已掌握、导出和题目版本追溯。重做不覆盖旧记录，题目变更后保留旧版本关联。这些功能随成品离线运行。
- 直接加载随包 `skill/` 的质量要求、个人学习偏好、资料模式、学科细则和数据契约，调用原 Python 构建器、公式检查器与学习组件。没有为五门课重写五套网页。
- PDF 逐页提取文字并渲染原页供模型核查。扫描 PDF 可走视觉识别；模糊、损坏、缺页或无法确认的资料停为待核对。TXT/MD 必须 UTF-8。简单 DOCX/PPTX 可读取；有图片、公式、图表、表格、备注、脚注或复杂绘图时，明确要求从原应用导出**包含相关内容**的 PDF，不能静默丢弃。PPT 备注应使用备注页导出。
- 在写课程之前独立生成逐页来源清单；按真实章节组织，长章按小节处理。讲解与答案由模型构建，另一次请求对照原页做语义核查，结构计数不冒充学术正确。原答案/教师答案/未知参考/AI答案分别标记。
- 每处理单元至多八个原页，超大单元或上下文上限明确阻塞，不截断、不把后续章压成摘要。极长目录规划或跨章索引仍可能达到处理上限，此时保留检查点并报告，不保证任意长度教材都可一次处理。
- 单元结构/公式或语义错误至多自动修复三轮，失败保留问题。来源缺失、全局映射冲突、公共组件或视觉失败不会凭猜测发布；需要补资料或维护后重试。原页、用户输入、修复记录和各阶段结果在当前任务目录保存，最终只下载一个 HTML。
- 成品记录实际资源体积；默认超过60MiB提醒、100MiB停止交付，体积分项报告与最大图片列表留在任务检查目录。学习首页显示按当前内容与审校证据计算的可用范围。
- 打包后实际以 `file://` 断网打开，检查真实章节、题型、默认隐藏答案、三次提交、草稿/附件恢复、备份重复导入与冲突、记录隔离、版本追溯及宽窄屏。截图另送模型审查可见区域。验收说明写入 HTML 后再次测试最终文件并记录 SHA-256。
- 同一主资料、相同范围和模式使用稳定教材命名空间，内容与答案版本由内容摘要确定。复盘以原课程和所选题目版本生成独立专题；上传旧 HTML 用于读取原课程数据，不会迁移或覆盖原学习系统的存储。

## 数据与边界

模型密钥只保留在服务器环境中，浏览器与生成 HTML 不包含密钥。上传时页面显示当前服务商（阿里云百炼或 OpenAI），由使用者勾选同意；服务只访问所选服务商的固定官方地址，不接受自定义转发地址，不跟随模型 API 重定向。百炼配置不会读取 OpenAI 密钥，反向亦然。任务会绑定提交时授权的服务商；管理员切换服务商后，旧任务不能向新的服务商发送资料，需使用者重新上传并授权。OpenAI 请求使用 `store:false`，仅关闭 Responses 应用状态保存；百炼不使用该参数。两者均不能据此宣称服务商无日志或零保留，应核对各自数据规则。

任务访问凭据随机生成，服务端只存凭据哈希；每个任务隔离。网页将任务编号和凭据存入当前浏览器，刷新或重开可恢复。清理浏览器或丢失这些凭据后，当前没有账号找回机制。凭据不出现在下载 URL，可见范围内的使用者应保护自己的浏览器。

默认自提交起保留 24 小时，定时清理；可主动删除，进行中的调用会在安全检查点停止后清理。本服务删除不等于撤销服务商既有处理。模型调用/服务器宕机期间不能承诺永久运行或即时停止。共享访问码、HTTPS、任务限额用于小范围部署；大规模公开运营前还需要实际压力测试、速率治理、费用预算与运维。

## 测试与维护

```sh
python3 -m unittest discover -s tests -p 'test_*.py' -v
python3 -m unittest discover -s skill/tests -p 'test_*.py' -v
node tests/portal.e2e.cjs /absolute/evidence/portal
node tests/learning-ui.cjs /absolute/evidence/learning
node tests/estimation.e2e.cjs /absolute/evidence/estimation
node tests/runtime-check.cjs /absolute/path/to/generated.html /absolute/path/to/report.json
python3 skill/scripts/pipeline.py build skill/examples/subjects-course.json --inventory skill/examples/subjects-inventory.json --strict-integrity --out /absolute/evidence/demo-subjects.html
node skill/tests/experiments-ui.cjs /absolute/evidence/demo-subjects.html /absolute/evidence/experiments
python3 tests/run_subject_browser.py /absolute/evidence/subject-flow
node skill/tests/experiments-ui.cjs /absolute/evidence/subject-flow/subjects.html /absolute/evidence/subject-interactions
python3 tests/run_learning_browser.py /absolute/evidence/flows
node tests/download-26.cjs /absolute/evidence
```

最后一项检查打开四种实际下载的成品，验证 320 和 1240 像素下的逐问来源、分层讲解、复习日期与七日安排。运行前请使用新的输出目录。

五学科回归使用自编 TXT、独立临时服务和模型替身。请先为 subject-flow 选择一个尚不存在的输出目录。它会检查下载文件是否保留五类图解、五道练习及十二个小问，再用浏览器核对图形数值与复位操作。

网页端到端测试说明见 `tests/portal.e2e.cjs`，使用固定自编来源、依赖注入和临时隔离目录，明确不算真实模型联调。`tests/serve_ui_fixture.py` 不会打进生产容器。

新增任务可运行 `node tests/learning-ui.cjs /absolute/evidence/ui` 检查网页表单，或 `python3 tests/run_learning_browser.py /absolute/evidence/flows` 检查教材、备考和专题复盘的真实 HTTP、构建、下载与离线浏览器。后者只使用自编测试输入和模型替身，需 Node、Playwright、Chromium，测试时自动选择空闲的本机端口。结果保存在指定目录，不放入仓库。另用 `python3 tests/run_subject_browser.py /absolute/evidence/subjects` 核对五学科示例及细分点与题目的关联。

[阅读与学习方式](skill/references/study.md)和[快速复习](skill/references/recap.md)说明内容组织、旧记录和阅读设置。初次与最终 HTML 均会断网检查每章专注正文是否完整，以及快速复习是否覆盖全部小节并能回到原文。两次构建还分别检查本书一个小节中的笔记能否在重启浏览器后定位到原文。阅读偏好和标记沿用同一本书的本地存储与备份格式，换入口前请从旧 HTML 导出完整备份。

用户偏好位于 `skill/references/preferences.md`；质量策略位于 `skill/references/quality.md`，页面样式位于 `static/`，成品的阅读、图解与分步样式位于 `skill/assets/reading.css`、`skill/assets/labs.css` 和 `skill/assets/story.css`。调整偏好不要修改记录存储或稳定 ID。网页副本现在由主技能的固定版本生成，版本与全部文件摘要记录在 `skill-lock.json`；勿直接修改 `skill/`。旧网页补丁记录保留在 `evidence/quality/repair-record.json`，对应修复已包含在新版公共组件。

`ACCEPTANCE.md` 记录开发阶段的验收范围，`docs/publication-check.md` 记录本公开副本的复测。原始浏览器运行目录、截图和完整日志保留在本地开发工作区，未随仓库发布；修复摘要中的报告路径仅用于追溯，公开仓库提供可重新运行的测试代码。`.env`、任务数据库、上传教材、用户作答、依赖缓存均不属于发布内容。

可在 GitHub Actions 手动运行 **Container check (no model calls)**，构建实际 Dockerfile 并在断网容器检查两套测试、持久卷、Linux Chromium 和 HTTP 服务。该流程不读取真实密钥、不调用模型、不部署网站。

百炼 API 实现依据：[首次调用与北京业务空间](https://help.aliyun.com/zh/model-studio/first-api-call-to-qwen)、[兼容接口](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)、[视觉输入](https://help.aliyun.com/zh/model-studio/vision/)、[JSON 模式](https://help.aliyun.com/zh/model-studio/qwen-structured-output)。

OpenAI API 实现依据：[Responses JSON 模式](https://developers.openai.com/api/docs/guides/structured-outputs#json-mode)、[视觉输入](https://developers.openai.com/api/docs/guides/images-vision#analyze-images)、[数据控制](https://developers.openai.com/api/docs/guides/your-data)。


## 固定技能版本与升级

页面底部显示当前实际技能版本。`skill/` 是受管理的上游副本；服务就绪检查、部署打包及容器构建均核对 `skill-lock.json`，有文件漂移就停止，而不是继续使用未知组件。

先取得经过核对的固定上游版本，在门户目录执行：

```sh
python3 scripts/sync_skill.py --source /absolute/path/digital-textbook-html --upstream-ref 84781a568c140674c27efbacca6160e858500577
python3 scripts/sync_skill.py
python3 scripts/sync_skill.py --check-source /absolute/path/digital-textbook-html
```

同步工具不联网、不追随最新主分支；只复制 `PACKAGE_FILES.json` 中列出的文件。目标有清单外文件时会停下，供维护者核对和备份。正式更新宜将 `--upstream-ref` 固定到完整提交摘要。GitHub 的 `Pinned skill consistency` 检查会取出锁定的上游快照，逐文件比较，不只相信本仓库自写的摘要。

升级先备份部署数据并停止正在处理的工作，再更新工程及技能。已下载 HTML 和学习备份不会因升级网站而被重写；服务端旧成品仍保留原版本记录。重试未完成旧任务时重新走 v2 流程，模型缓存以转换修订号和实际技能摘要隔离，旧 v1 缓存不会被当作当前已审内容，调用预算继续累计。题目和书的稳定标识算法保持兼容。界面用途说明会进入新任务；旧任务缺少用途说明时仍保留原主资料选择，辅料按学习补充处理，不能自动降为仅存档。

本次同步验收使用自编资料、模型测试替身和实际浏览器。每节讲解和每道题都必须关联来源。初次打包和写入验收说明后，后台分别检查本次范围内的章节状态。缺少必要材料或有效审校时暂停交付，注明理由的可选补充材料不影响已完成章节。真实模型、目标服务器和公网部署需另行验证。

## 估算与恢复

页面按已读取资料、章节规划和抽样计划更新剩余调用区间。每张有高风险排除的页面另做一次审阅。在这一步完成前，估算保留已知部分的下界，调用上限、时间和费用显示未知。实际请求和重试计入任务限额。管理员可配置真实日志形成的阶段校准与明确价格，详见[成本与恢复](docs/cost-and-resume.md)。旧任务继续保留实际调用计数；缓存、失败重试和中断结果分别记录。
