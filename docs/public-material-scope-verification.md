# 题印公开版选材与原文范围验证

2026-12-20，基线 `177e196`，开发分支 `dawsondx/v2-public-ux`。本轮自查在工作区的隔离副本进行。先修订规格，再改浏览器版。测试使用合成制度、仓库夹具与 Mock AI。抽取范围按调用端收到的原文去重统计，重复的相邻组边界只计一次。没有调用外部模型。

## 复现与结果

| 场景 | 基线实测 | 修改后 |
|---|---|---|
| 夜班交接细则，6 段、113 字符 | 能直接生成，预览只展示开头 | 显示段落 1 至 6，可按块查看，默认一键仍只抽取 1 组。单选、判断、填空各 1 题，3 次生成原文均与抽取块一致 |
| 培训室管理办法，100 段，每段 669 字符 | 解析保留 90 块，抽取到段落 36 的第 585 个字符。让本地 Mock 优先返回每组末块考点，勾选第 36 段生成 1 题时收到整段 669 字符，多出 84 字符 | 解析至第 89 段，显示 60,000 字符限制。抽取至第 35 段，共 23,415 字符，仍是 8 组。预览可直接改从第 36 块开始 |
| 先传管理办法，再传访客登记要求 | 两份勾选，访客排第一行，实际只抽管理办法。访客 0 字符、0 考点 | 前一份占满时明确标示访客未纳入，不能直接出卷。点「优先使用」后访客 49 字符、管理办法 23,415 字符，共 8 组，分别得到 2 和 8 个 Mock 考点。3 次生成都取自已抽原文 |
| 201 页文字 PDF，每页一条记录 | 显示 201 页和 200 块，没有常显截止页。代码检查另发现原请求构造拒绝超过 12 块，Mock 绕过了这一检查 | 常显仅解析至第 200 页。逐块核对请求中 200 个组内编号及原文，11,492 字符共 1 组，可生成并回查。另测拒绝越界编号，合法编号恢复原 SourceBlock ID |

按已选顺序连续取完整块，剩余空间放不下下一块时停止。选中但完全未纳入的材料需调整或取消勾选。调整范围、打开配置和导航都不会启动生成。任务按文档内序号冻结范围，不依赖跨文档累加的旧 ordinal。只在本机保存范围数据，服务端兼容接口和 IndexedDB 版本不变。旧中断抽取若无法重现完整边界会提示重新选择，已生成历史卷保持原样。

## 验证记录

- 环境为 Windows 11、Core Ultra 7 155H、约 32 GB 内存和 1 TB SSD。锁文件安装使用 `uv sync --project backend --locked` 和 `npm --prefix frontend ci --no-audit --prefer-offline`。构建、服务和本地版端到端清理均在独立副本中运行。测试进程设置离线 uv、非回环 HTTP(S) 代理指向本机未开放端口，公开版浏览器拦截外网。没有变更主机防火墙或用户预览服务。
- `uv run --project backend ruff check backend/app backend/tests`、`uv run --project backend mypy backend/app` 通过。启用 `AI_QUIZ_MOCK_AI=1` 和 `AI_QUIZ_BENCH=1` 执行 `uv run --project backend pytest backend/tests -q -s`，74 项通过。20 页 PDF 解析 0.53 秒，20 题双 Word 0.95 秒，1,000 条历史首屏 36 毫秒。
- 在 frontend 下执行 `npm run lint`、`npm run test`、`npm run build:site`、`npm run build`，均通过。Vitest 4 文件 21 项，含精确边界、整块截断、短编号、重复任务隔离、请求原文、恢复、授权撤销、并发和复核。构建仍有大分块提示。
- `node node_modules/@playwright/test/cli.js test -c playwright.public.config.ts --workers=2` 公开版 Mock 6 项通过。1440、768、390 px 检查一键、先审、复核和导出，未见水平溢出或控制台错误。新用例包括 60,000 和 24,000 精确边界、键盘调整、优先使用、配置开关、刷新、无效范围阻断、换段重新抽取和查看最后试题原文。既有中断用例模拟 IndexedDB 中的未完成状态。另用无配置的新浏览器上下文加载公开静态构建，390 px 选材、改序、开关配置、刷新保留选择和题量。
- `npm run e2e` 本地版 4 项通过，含文档、AI 配置、复核、双 Word 和历史。使用 python-docx 重开公开版下载的双 Word，三题题号和题干一致，四个单选项、填空下划线均存在，题目版无答案侧标签，答案版三条来源分别与合成原文第 1、5、2 段相同。Microsoft Word 16.0 只读重排，均为一页，题干微软雅黑。核对 Word 输出的页面，分组与题号正常。

## 复查材料和限制

本机证据在项目内 `data/temp/scope-11f6/`，遵循项目约定未提交。用 `samples.py` 生成 `samples/` 中的虚构制度，`before/` 和 `after/` 的 short、long、multi、pdf 同名截图供对照。多文档优先顺序见 `after/multi-prioritized.png`，未授权窄屏见 `after/site-scope-390.png`，密集 PDF 组内编号核对以 `pdf.log` 为准。原始 UUID 统计脚本不能识别组内别名。可在 frontend 运行 `node node_modules/@playwright/test/cli.js test -c playwright.public.config.ts materials` 重建核心边界场景。

后续 README 可选用 `samples/夜班交接细则.docx`、`after/short.png`、`after/readme-edited-review.png`、`after/short-export.png` 和 `after/` 下同批双 Word。示例题经页面编辑和复核，需注明「虚构制度，Mock 初稿经编辑」。不代表真实模型效果。长文、PDF 和密集重复段落只用于压力及边界检查。

没有验证真实服务商、费用、语义正确率、跨浏览器或实机触屏。正文长度按 JS 字符串计，token 仍为估算，组间可能重复一个边界块，极密集的短段落如连同标记超限会在发送前拦截。每份材料纳入抽取不保证各自产题。下轮可优先核对多文档试卷审校时按来源统计的需求，避免把抽取覆盖误解为题目覆盖。
