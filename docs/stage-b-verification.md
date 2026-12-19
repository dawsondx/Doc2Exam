# 题印公开版阶段 B 验证记录

2026-12-19，Windows 11，分支 `dawsondx/v2-public-ux`，基线 `37fd68a`。先更新根目录规格书，再修改公开版与共用审校组件。保留本地版八步流程、旧 IndexedDB 版本和历史导出批次。仅使用项目夹具与 Mock AI，未调用真实 AI，未推送或部署。

## 关键行为

- 公开版首页合并上传、已有文档选择和三类题量。AI 配置使用全局抽屉，发送前需确认。准备草稿仅在当前标签保存文档 ID、题量和模式，业务数据仍从 IndexedDB 读取。
- 默认抽取结束后直接做一对一匹配并生成，短章节标题降低优先级。缺口按最大匹配未覆盖的题型计算，不足时允许增选或调低数量。手动模式可先核对考点。下游生成任务 ID 随抽取结果保存，刷新和历史导航不发起生成。
- 静态地址使用 `#/prepare`、`#/task/<id>`、`#/review/<id>` 和 `#/export/<id>`。无效地址给出返回入口，空地址不跳最近试卷。审校页支持 J/K 切题，窄屏原文在题卡内展开。高亮只标出原文可定位的片段，忽略空白差异并保留原始字符。
- 导出阶段可提前查看进度、缺失题和待复核题号。导出双 Word 仍校验全部题型、题量、程序校验和人工复核状态。可选标题随成功导出保存。

## 实际执行

| 检查 | 结果 |
|---|---|
| `uv sync --project backend --locked`、`npm --prefix frontend ci` | 通过，未修改锁文件 |
| `uv run --project backend ruff check backend/app backend/tests`、`uv run --project backend mypy backend/app` | 通过，mypy 检查 58 个文件 |
| `uv run --project backend pytest backend/tests -q` | 71 通过，默认跳过的基准模块已单独运行 |
| 设置 `AI_QUIZ_BENCH=1` 和 `AI_QUIZ_MOCK_AI=1` 后运行 `uv run --project backend pytest backend/tests/integration/test_benchmarks.py -s -q` | 3 通过。20 页 PDF 解析 0.47 秒，20 题双 Word 0.45 秒，1,000 条历史首屏 17 毫秒。设备为 Core Ultra 7 155H、约 32 GB 内存、1 TB SSD |
| 在 frontend 下运行 `node_modules/.bin/tsc.cmd -b`、`npm run lint`、`npm run test` | 类型与 Lint 通过，Vitest 3 个文件 15 项通过。覆盖匹配缺口、重复提交、撤销授权、取消、无效抽取、并发及重试 |
| `npm run build:site`、`npm run build` | 公开静态版与本地版构建成功。另在 Chromium 用静态产物拦截供给页面，未配置时上传 PDF、打开配置、关闭并刷新保留草稿，390 px 抽屉无水平溢出 |
| `node node_modules/@playwright/test/cli.js test -c playwright.public.config.ts --output=../data/temp/stage-b/evidence --workers=2` | 公开版 Chromium Mock E2E 5 项通过。1440、768、390 px 均走通一键与先审两条路径，准备、考点、审校、导出无水平滚动，控制台无 error。另测抽取和生成中断恢复、原位重生成滚动与筛选、手填、驳回补题、授权撤销、考点不足复用、旧卷精确恢复及无效链接 |
| `npm run e2e` | 本地版构建及 Mock E2E 4 项通过，含主流程、三档响应式、历史恢复、配置编辑撤销删除 |
| Word 文件复验 | 用 python-docx 重开浏览器下载的 4 题双版本，题干题号一致，单选选项与填空下划线存在。题目版无答案侧标签，答案版每题均含答案、解析、来源文件、段落和原文。Microsoft Word 16.0 只读打开并重排，题目版 1 页 18 段，答案版 2 页 34 段，题干东亚字体均为微软雅黑 |

## 缺陷修复与边界

首轮浏览器检查发现授权确认后立即刷新可能丢状态，已在写操作返回前等待持久化队列。重生成提示改变题卡高度曾触发浏览器自动滚动，已限制审校区的滚动锚定并保留原测试的 5 px 断言。调整了窄屏出处换行和下载名称，并修正了公开版 Word 正文原先使用宋体的问题。

本机证据在项目内 `data/temp/stage-b/screens/`，包含 `prepare`、`points`、`review`、`export` 四类页面的三档截图及 `unconfigured.png`。生成文件和测试证据按仓库规则未提交。截图只含项目测试夹具和空配置。

此次不评价真实模型语义质量、跨域兼容、成本或耗时。未做人工逐页排版签收、实机触屏或跨浏览器验证。公开版浏览器测试拦截非回环请求，未对整台机器实施网络隔离。npm ci 报告已有依赖 18 项漏洞提示（12 中、4 高、2 严重），构建提示存在大分块，本轮未自动升级依赖或调整分包。
