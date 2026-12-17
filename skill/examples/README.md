# 1.6.1 离线示例

两个 HTML 均可独立打开。下载后保存在固定位置，用同一浏览器继续学习。换设备、移动文件或清理浏览器前，先从“备份与恢复”导出记录。截图中的作答均由隔离测试生成，下载文件不含学习记录。

## 教材示例

[下载《记录与测量》](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v1.6.1/demo-general.html)。两章六题，涵盖文字、数值、单选、公式和表格输入。可查看历次记录、筛选错题，导出 Markdown、CSV 或独立复习页。公式与表格题采用对照自评。示例检查了表格合计 800 + 1000 + 1200 = 3000。

原文为本项目自编：[标签与记录](../tests/fixtures/general-source.txt)、[课堂编号案例](../tests/fixtures/fusion-supplement.txt)、[旧模板对照](../tests/fixtures/fusion-reference.txt)、[测量与平均值](measurement-source.txt)。数据在[demo-course.json](demo-course.json)，独立清单在[demo-inventory.json](demo-inventory.json)。2026-11-12，维护者对读了四份原文及本示例全部讲解、题目与答案；另一未看过生成内容的审阅上下文先读原文，再核对从11个来源条目中抽取的6个样本。抽检发现“同类对象”放宽了原文“对象、单位和测量口径一致”的前提，已修正并复核受影响的讲解与题目。当前6个样本通过，原失败记录保留为过期记录；该结果不代替其他教材的全文审校。

## 备考示例

[下载《数据计算》](https://github.com/zjyu1712-zjy/digital-textbook-html/releases/download/v1.6.1/demo-preparation.html)。先读“比例变化”或“分组合并”的讲解，再做三道对应练习。全套共六题。滚动时可通过状态栏标记“看懂了”或“仍不懂”，返回首页按状态筛选。“已看过”随浏览记录，理解状态由学习者选择，答题对错单独保留。

[自编题库及答案](../tests/fixtures/preparation-source.txt)与 AI 补充的解析、变式分别标明。参见[备考数据](../tests/fixtures/preparation.json)和[来源清单](../tests/fixtures/preparation-inventory.json)。

## 1.6.1 验收范围

2026-12-17，在 macOS 的 Microsoft Edge 159.0.4402.55 中使用隔离浏览器目录，断网后以 file:// 直接打开。两个示例均复测了草稿、历史、关闭重开和备份。每个文件通用检查 18 项通过，整卷检查因示例未收录整卷而不适用。

| 范围 | 检查结果 |
| --- | --- |
| 教材示例 | 作答与备份 8 项、错题本 17 项、导出和独立复习 7 项、章级状态 9 项通过 |
| 备考示例 | 38 项专项检查通过，另在 390 像素宽度下逐题提交六题、标记并筛选“仍不懂” |
| 独立回归 | 从 1.5.0 升级的 10 项检查通过。模拟存储不可用和写入失败时验证只读提示、草稿导出与恢复 |
| Windows | 见[工作流及证据说明](../references/windows-validation.md)，按提交核对独立报告 |

在 1440 和 390 像素两种宽度下检查三章、两个备考单元和十二道题，共 34 张整页截图。核对了可见正文、输入区、公式、表格和展开的主解析。章级记录绑定写入检查结果前的候选文件。写入记录后重新构建并复测发布文件。折叠详情没有逐项目视检查。Safari、Firefox 以及真实手机设备未在本轮验证。

以下为实际测试截图。独立复习页中的特殊字符和表格公式样例用于核对安全转义，均按普通文本展示。独立复习页的练习和状态单独保存，不回填主教材。

| 页面 | 宽1440像素 | 宽390像素 |
| --- | --- | --- |
| 章节阅读 | [查看](screens/chapter-1440.png) | [查看](screens/chapter-390.png) |
| 公式作答 | [查看](screens/formula-1440.png) | [查看](screens/formula-390.png) |
| 历次记录 | [查看](screens/history-1440.png) | [查看](screens/history-390.png) |
| 备份与恢复 | [查看](screens/backup-1440.png) | [查看](screens/backup-390.png) |
| 错题本（合成作答） | [查看](screens/notebook-1440.png) | [查看](screens/notebook-390.png) |
| 章级状态（展开） | [查看](screens/status-1440.png) | [查看](screens/status-390.png) |
| 独立离线复习页（自编测试错题） | [查看](screens/review-1440.png) | [查看](screens/review-390.png) |
| 备考题页 | [查看](screens/preparation-1440.png) | [查看](screens/preparation-390.png) |

## 从公开数据重建

在技能根目录执行以下命令，将输出路径换成独立工作目录。构建含公式的教材需要 Python 和 Node。浏览器检查还需 Playwright 和 Chromium 系浏览器，可通过 NODE_BINARY、PLAYWRIGHT_MODULE 和 BROWSER_EXECUTABLE 指定本机工具。

```sh
python3 scripts/pipeline.py build examples/demo-course.json --inventory examples/demo-inventory.json --out /工作目录/demo-general.html
python3 scripts/pipeline.py build tests/fixtures/preparation.json --inventory tests/fixtures/preparation-inventory.json --out /工作目录/demo-preparation.html
node tests/demo.cjs /工作目录/demo-general.html /工作目录/checks/demo
node tests/preparation-ui.cjs /工作目录/demo-preparation.html /工作目录/checks/preparation
```
