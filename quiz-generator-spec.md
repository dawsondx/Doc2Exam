# AI出题精灵（题印） - 产品与研发规格书 v2.0（保留 v1.1 基线）

**当前版本**：2.0（阶段 A、B 修订；下文第 0–24 章完整保留 v1.1 历史契约作为基线）<br>
**v1.1 基线日期**：2026-08-23<br>
**v2.0 修订日期**：2026-12-20<br>
**适用形态**：公开 BYOK 网页版（主推进，`doc2exam.dawsondx.top`，纯浏览器解析与直连）与 Windows 11 本地部署版（保留兼容）<br>
**主要读者**：负责研发与验收的 AI 及产品负责人<br>
**产品目标**：把文字版 PDF/DOCX 批量转换为可追溯、可复核的单选题、判断题和填空题，并同时导出题目版与答案版 Word。

---

## v2.0 变更说明与产品方向修订

> 产品负责人已确认公开网页版优先、默认一键直出。阶段 A 沿用八步界面，阶段 B 实施下述公开版工作台。未修订的契约沿用 v1.1，本地部署版保留八步流程。

### 阶段 B · 公开版工作台验收

1. **准备出卷**：上传或勾选已有文档、设置单选/判断/填空题数。沿用公开版限制（每类 0–15，合计 1–30，抽取最多 24,000 字符）。顶栏随时打开 AI 配置，返回保留当前草稿。缺少配置或有效授权时先引导，说明服务、地址、模型、发送范围与费用，确认后由用户启动。保持原有浏览器存储边界。
2. **一键出卷**：在同一次操作中抽取、去重、优选考点、生成待复核题。按题型兼容性做全局一对一匹配，优先有原文支持的候选并预留备选。也可先审考点，再显式生成。缺口按匹配结果提示差额，允许增选或直接调低题量复用本次抽取，换材料后可重新抽取。只有完成的抽取任务可以转入生成，同一任务防重复建卷。沿用阶段 A 并发、取消和中断恢复。
3. **审校**：左题右文，按当前题联动程序保存的 SourceBlock、文件及定位信息。窄屏可切换原文，支持键盘切题，就地编辑、重生成、补题及确认后批量通过当前筛选内合格的待复核题。
4. **导出**：可提前查看复核进度、问题与返回入口，严格按 4.3 开放双 Word，保留历史批次。侧栏按来源文档名或试卷名识别，提供文档、历史试卷和新建入口。
5. **导航与验证**：静态站使用 URL 哈希标识任务、审校和导出。刷新或前进后退按明确目标恢复，空地址、新建和失效链接均不得自动打开其他卷，导航不得触发 AI。新增持久化字段兼容旧数据。暖纸、朱砂、松绿主题，按 21.3 三档宽度验证两条路径与异常，自动化仅用 Mock。

### 阶段 B 补充 · 公开版出题范围与恢复

培训人员从准备页选定制度和条款，能在发送前核对实际范围，生成后按题回到同一份材料、同一段原文。仅调整公开版，保留默认一键、先审考点、必要授权、复核与导出门槛。

1. 浏览器单文档最多保留 60,000 字符，PDF 最多读取前 200 页。按现有 JS 字符串长度计数，在完整文本块边界停止。区分原始页数、已保留范围和本次抽取范围，超限提示拆分重传。旧文档兼容原截断提示。
2. 默认按勾选顺序，从每份已解析材料开头连续取完整块，共用 24,000 字符上限。逐份常显实际范围、长度及未纳入状态，可展开按块核对原文、指定起止块、把后选材料移到最前。用尽额度后不跳过中间块。若勾选的材料完全未纳入或范围无效，须先调整或取消勾选才能发送。不自动增加抽取轮次。覆盖范围不保证每份材料都能产出题目。
3. 准备草稿中的范围只记录每份文档的起止序号。抽取任务按有序文档 ID 和文档内从 1 开始的实际范围冻结，估算、分组、发送及程序摘录使用同一范围。延续现有分组预算和相邻组重叠策略，超过 12 块的组用组内编号引用，程序只允许映射回该组的 SourceBlock。按完整原文和标记长度预检，避免短段落超过 12 个时仅真实端点失败。后续出题、手填和复核仅用相应 SourceBlock。不同范围不得复用旧任务或考点。
4. 切换配置、刷新和中断不触发调用。继续任务前显示原范围，返回准备页可继续调整。兼容无范围字段的历史资料，若旧中断任务边界无法安全重现，引导返回准备页重新选择。用隔离浏览器和 Mock 验证短文、长文、多文档、解析上限、授权与恢复、三档宽度和键盘路径，不向服务商发送验收数据。
5. 每次新建生成、继续生成、补题和单题重生成前，按关联抽取记录核验全部冻结考点（含备选）的文档和完整原文块。无范围字段的旧任务按旧版文档顺序和 24,000 字符截取规则还原。末块只抽过前缀或无法证明原范围时，禁止新增调用并提示重新选材。可核实的完整短文允许继续，保留已有记录和导出。用旧版实际抽取并中断后升级验证。
6. 中断页标明抽取、整卷生成、补题或单题重生成，展示原材料顺序和范围。返回调整时恢复原题量与出题模式，保留并区分已有的其他草稿。无法还原时从空选材开始。刷新、打开链接、返回调整均不自动发起调用。
7. 抽取输入按实际分组、额度和首次发送的完整系统与用户提示词预估，包含块标记与重叠。生成输入单列为每题 450 tokens 的粗估，随考点和原文而变。明确不含重试、修复等额外调用，非实际计费。用等字数不同段数验证。
8. 旧版首次抽取在首组结果落盘前中断时，若无范围字段、进度为零、无候选及后续生成记录，且临时总数符合旧初始化公式 `ceil(目标题数 / 3)`，仅在原材料、顺序、完整块和分组均可核实时按实际组数展示并允许手动继续。继续时同步冻结范围和实际组数。部分末块、边缘空白变化、来源缺失或进度冲突仍拒绝。用真实旧构建核对四块短文的 0/1、刷新零调用及继续入参，并复验长文各生成入口和历史 Word。
9. 在同一标签页按原材料调整时，即使尚未选文档，只改题量或模式也属于草稿。保留当前及至多两份不同的备用草稿，显示材料、范围、题量和模式，可切换后再切回。超出容量前须指明将丢弃的草稿并允许取消。沿用会话存储，写入失败提示刷新风险。用 390 px 和桌面验证连续调整、刷新、逐份切换及仅配置草稿，核对界面与存储一致，全程不自动调用。
10. 公开版准备草稿写入失败时，保留当前输入和会话中上次成功保存的记录。只显示一处提醒，明确未保存、刷新会丢失本次修改，提供原地重试；仍失败时提醒先记下选材范围、题量和模式。连续编辑不重复播报、不抢焦点、不遮挡当前操作。仅重试或后续改动成功写入最新草稿后解除，正常状态不增加提示。备用草稿按钮指向相邻摘要中的目标，不暗示撤销。用 390 px 页底改题量及桌面验证实际可见性、重试、刷新前后数据和三份草稿轮换。
11. 公开版准备页就绪后，首次选择文字 PDF 时即使本机预览服务已经停止，也能直接在当前页面解析、显示页码和预览。解析组件随页面加载，不在选文件时另取 Worker 脚本。此保障不包括离线刷新或重新打开页面。区分组件启动失败、加密、文件无效和没有文字，逐项提示下一步。用本机静态构建断开服务后验证首次解析、连续选取和异常文件，保留原有选材上限及发送授权。

### 阶段 B 修订 · 契约加固、持久化与桌面端对齐

1. **XML 1.0 清洗与 Word 导出排版**：公开版文档解析与 Word 导出构造 `TextRun` 前统一清洗 XML 1.0 非法控制字符（`[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]` 与孤立 UTF-16 代理项），多行 `\n` 拆分为换行 `TextRun`。公开版与桌面端 Word 导出跳过数量为 0 的题型后，剩余题型按「一、二、三」顺序动态连续编号；显式传入空标题（`{ title: "" }`）时清空 `quiz.title` 恢复默认标题。
2. **BYOK 端点规范化、旧指纹恢复兼容、脱敏、JSON 解析与请求中止**：公开版 `normalizeBaseUrl` 严格按第 2.2 节规范化 scheme/host 小写、移除默认 80/443 端口、移除末尾 `/`、保留非默认路径并拒绝 query/fragment；`byokFingerprint`、数据发送授权（`consentStatus`）与同端点密钥复用判定严格基于完整规范化 `base_url` 计算以保障跨路径隔离。历史中断任务恢复（`checkJobAccess` / `resumeJob`）对不含 `://` 的旧式主机名指纹（`byok:${protocol}:${host}:${model}`）做受控兼容，仅在与当前配置旧式指纹严格相等时放行并在恢复启动后平滑迁移写入新的完整 URL 指纹；含 `://` 的新格式指纹与当前完整 URL 不匹配时仍返回 409 `AI_JOB_PROFILE_CHANGED`。错误消息脱敏先对完整报文隐藏 API Key 与 Bearer 凭据后再截断 240 字符。非严格 JSON 提取统一使用带字符串与转义状态机的平衡大括号扫描器提取首个完整 JSON 对象，并对异常超长未闭合输入设末位 `}` 预检与步数/尝试上限防护，避免 O(n²) 卡顿主线程。取消任务或遇致命错误时，通过任务级 `AbortController` 立即中止在途 HTTP 请求与退避/限流等待。
3. **选材、上传与删除边界**：公开版多文件上传在写入文档库前原子校验全部文件的扩展名（仅 `.pdf`/`.docx`）与大小限制，任一不合法则整体拒绝且不留占位项；`block_count <= 0` 不显示 `第 1–0 块`。公开版 PDF 扫描件判定对齐第 9.1 节，检查低文本页是否包含图像绘制对象，不误杀纯文字短 PDF。公开版 `QuizRecordDto` 持久化 `document_ids: string[]`（旧记录回退从冻结考点或关联任务还原），文档删除引用检查严格按 `document_id` 匹配，不误拦同名新上传文档。
4. **IndexedDB 持久化、跨标签页升级保护与写入串行化**：公开版将历史 Word 导出 `Blob` 拆分至独立 IndexedDB 对象仓库 `export_blobs` 按导出 ID 单独读写（兼容迁移旧快照内联 `blob`），避免每次状态更新全量克隆历史 Word 文件；迁移旧快照内联 `blob` 时仅在 `export_blobs` 确认落盘成功后才清除原快照中的内联 `blob` 字段。`openDb` 成功打开后绑定 `onversionchange` 自动关闭旧连接释放升级阻塞；当 `onblocked` 或数据库打开/读取失败导致未能真正加载持久化库时，发出明确告警提示关闭旧标签页后刷新重试，并进入只读保护态——在成功从真实数据库完成一次加载前，禁止 `saveState`、`saveExportBlob`、`deleteExportBlobs` 或 `retryPersist` 用空状态覆写或修改数据库。`deleteExportBlobs` 与 `retryPersist` 统一串行排入 `writeChain`，且写入前检查是否已被删除，杜绝孤儿 Blob 复活。IndexedDB 写入失败（如 `QuotaExceededError`、`AbortError` 或库打开失败）不再静默吞掉，工作台展示持久的本地存储保存失败告警并提供重试或刷新入口。
5. **工作台交互与授权一致性**：存在 `probe_error` 时，AI 配置抽屉默认展开编辑/重测表单且不展示就绪主按钮；复核页「重新生成」「继续补题」按钮统一按 `authorized` 控制可用态。单题重生成进行中时，同卷其他题卡全部写操作禁用；复核页存在未保存编辑时，点击顶栏、侧栏、导出按钮、触发浏览器前进/后退（`hashchange`）、点击「继续补题」（发请求前）以及切换状态筛选标签（卸载编辑题卡前）均弹出应用内确认弹窗，取消则保留原页面、筛选与编辑内容。侧栏点击文档改走 `openDraft` 保留备用草稿并清理无关范围；`fillMissing` 与 `regenerateQuestion` 创建任务前同步校验当前有效 `consentId`。
6. **桌面端后端契约同步**：桌面端 `fill_missing` 将 `review_state == "rejected"` 纳入缺失槽位条件并在生成执行中重新生成驳回题（对齐 4.3）；`generation_job.run()` 在 `mode == "regenerate"` 且 `config_snapshot.question_ids` 非空时，仅释放并重生成目标题目槽位，同卷其余槽位（无论 `approved`/`rejected`/`unreviewed`）一律固定保留不改写其内容、版本或 `review_state`（对齐 13.5）。同步阶段 A 的全角问号 `？` 校验、`OPTIONS_LENGTH_IMBALANCE` 降级为 `warning`、人工编辑判断题解除 `target_answer` 锁定，以及题目版防泄露只拦截答案侧结构化标签与答案侧专属 `SENTINEL-` 标记。

### 阶段 B 补充 · 线上双模式体验入口与同源隔离

1. **单站点双静态入口布局**：`npm run build:site`（及 `.github/workflows/deploy-pages.yml`）构建统一的 `site-dist/`，均基于相对路径 `base: "./"`：
   - `site-dist/` 根目录：自带 Key 正式版（`--mode public`，`VITE_PUBLIC_MODE=1`），保留 `site-dist/CNAME`（`doc2exam.dawsondx.top`）。
   - `site-dist/demo/` 子目录：免 Key 模拟体验版（`--mode publicmock`，`VITE_PUBLIC_MODE=1`、`VITE_PUBLIC_MOCK_AI=1`）。构建后不得在 `site-dist/demo/` 中残留 `CNAME` 或旧八步演示模式多余的 `demo/` 子目录资产。
   - `site-dist/` 无论部署于 `https://doc2exam.dawsondx.top/` 还是本地任意静态 HTTP 服务器根目录，`/` 与 `/demo/` 的 JS/CSS/Worker/字体/图标与双向相对链接均应正常加载（HTTP 200）。
   - `npm run build:site:mock` 保留独立模拟站构建能力；桌面端构建（`npm run build`）不受影响。
2. **同源浏览器存储完全隔离**：`/` 与 `/demo/` 处于同一浏览器源，所有浏览器持久化键按 `isPublicMockAi` 严格隔离，通过单一配置源 `storageKeys.ts` 统一提供：
   - **正式版（`public`）**（保持既有键名不变，不破坏存量用户数据）：IndexedDB `ai-quiz-public`；`localStorage` / `sessionStorage` 键 `ai-quiz-byok-settings`、`ai-quiz-byok-key`、`ai-quiz-byok-probe`；会话草稿键 `tiyin-draft` 与考点计数前缀 `point-counts:`。
   - **免 Key 模拟体验版（`publicmock`）**：IndexedDB `ai-quiz-public-demo`；`localStorage` / `sessionStorage` 键 `ai-quiz-demo-byok-settings`、`ai-quiz-demo-byok-key`、`ai-quiz-demo-byok-probe`；会话草稿键 `tiyin-demo-draft` 与考点计数前缀 `demo-point-counts:`。
   - 模拟体验版的任何操作（载入示例、授权、出题、审校、导出）均不得读取、覆盖或污染正式版的文档、历史试卷、BYOK API Key 或授权状态。
3. **直观的双向入口与免门槛示例体验**：
   - **自带 Key 正式版（`/`）**：顶栏提供克制的「免 Key 模拟体验」入口链接（指向 `./demo/#/prepare`）；准备页未完成 AI 配置授权时展示清晰的「先免 Key 体验完整流程 →」引导（保留「配置 AI 服务」主路径）；AI 配置抽屉未配置时附轻量化直达模拟版链接。
   - **免 Key 模拟体验版（`/demo/`）**：顶栏与准备页清晰标识「免 Key 模拟体验版（内置模拟出题，无需 API Key，数据与正式版独立隔离）」，并提供一键返回正式版的「使用自带 Key 正式版 →」入口（指向 `../#/prepare`）。
   - **内置示例文档（仅 `publicmock` 模式）**：准备页提供「载入内置示例文档」按钮，在浏览器本地实时生成结构完整的虚构中文制度 `.docx`（含章节标题、正文段落与表格行）并走真实 `uploadDocuments` + Mammoth 解析链路，支持用户一键走通出题 → 审校 → 导出双 Word 全流程；已存在同名就绪文档时直接勾选复用而不重复新增。用户仍可随时上传自己的 PDF/DOCX 体验。
   - **桌面端隔离**：无 `VITE_PUBLIC_MODE` 的桌面端构建与旧版八步演示模式不渲染上述公开站双模式跳转入口或内置示例按钮。
4. **CI 与验证契约**：`deploy-pages.yml` 构建后校验 `site-dist/index.html`、`site-dist/CNAME`、`site-dist/demo/index.html` 均存在且 `site-dist/demo/CNAME` 不存在。单元测试须覆盖存储键隔离、示例文档生成与解析出题校验、桌面端不渲染跳转入口；Playwright 公开版 E2E 须针对 `site-dist/` 联合静态服务实测 `/` ↔ `/demo/` 双向跳转、完整模拟流程与正式版存储零污染。

### A. 产品形态与主流程方向

1. **主推进形态切换为公开 BYOK 网页版**：
   - 以静态部署的公开网页版（`frontend/src/public/` + 共用前端，浏览器本地解析 PDF/DOCX + IndexedDB 持久化 + 用户自带 API Key 直连服务商）作为下一阶段核心推进形态；后端本地部署版保持契约兼容，不强制双写。
2. **工作台与默认出题模式演进（阶段 B 落地布局，阶段 A 先行解除阻塞）**：
   - 主流程升级为 **3 阶段工作台**（① 上传与配置 → ② 审校与编辑 → ③ 导出与归档），默认采用 **「一键直出」**（上传文档并设定题型蓝图后，自动完成考点抽取与优选分配并直接出题）；
   - 同时保留 **「先审考点」** 专业/高级模式，满足人工逐条筛查与勾选考点的需求。
3. **AI 配置全局解耦**：
   - AI 配置不再被文档上传状态锁定：阶段 A 立即解除步骤导航死锁，允许首访用户随时进入「AI 配置」完成连接与授权；阶段 B 将其进一步升级为全局抽屉/顶栏入口。
4. **题型与导出范围聚焦**：
   - 本轮继续聚焦现有 3 类题型（单选题、判断题、填空题）与 Word（题目版 + 答案版）双版本导出体验，暂不扩展多选题、简答题或 Excel 导出。
5. **导出仍需全部人工复核**：
   - 一键直出止于生成试卷。导出须满足第 4.3 节全部条件，批量通过须由用户确认且仅处理当前可见、校验通过的待复核题。
   - 备选设计（待确认，阶段 A 不启用）为提供严格模式开关。若将来允许关闭严格模式，仅在题数齐全、全部通过程序校验且无驳回时，可显示未复核题数并经二次确认后导出。

### B. 校验、引擎并发与交互契约修订（阶段 A 立即生效）

1. **判断题中文全角问号校验**：
   - 判断题陈述句校验同时拦截英文半角 `?` 与中文全角 `？` 结尾，修补仅校验半角 `?` 导致的漏检问题。
2. **单选选项长度比降级为 `warning`**：
   - `OPTIONS_LENGTH_IMBALANCE`（最长/最短选项字符数之比 > 1.8 且差值 > 4）由 `blocking` 降级为 `warning`，在复核页展示提醒但不阻断生成与人工通过，避免中文短词选项被误杀。
3. **公开版 `missing` 统计口径与补题联动统一**：
   - 公开版 `QuizRecord.progress.missing` 统计口径与本地版保持一致：凡是空槽位（`!stem`）、未通过程序校验（`validation_state !== "passed"`）或已被人工驳回（`review_state === "rejected"`）的题目均计入 `missing`，并与顶部「继续补题」按钮及 `fill-missing` 执行目标完全联动。
4. **题目版 Word 导出防泄露校验避免误杀 & 自定义标题**：
   - 题目版防泄露校验只拦截答案侧结构化标签（如导出答案块段落）与仅属于答案侧字段的唯一 `SENTINEL-` 标记，不再因来源文件名或题干正文包含「解析」「出处」「答案」等正常词语而误报失败；
   - `buildExportBlob` 及导出接口预留可选自定义试卷标题参数（未传时默认兼容现有「AI出题精灵 · 试题」与「AI出题精灵 · 试题（答案版）」）。
   - 公开版在浏览器中保留新导出批次的 Word 文件。旧记录若仅有元数据，只允许按当前仍通过全部复核的有效版本重建，不得用新草稿冒充旧版。
   - 公开版新导出的题目版和答案版仅对各题型标题设置“与下段同页”，使标题与首题题干开头同页。题干、选项、答案、解析和原文保持自然分页。用跨页混合题型在 Word 中核对两版分页、题号、原文及答案隔离，保留原复核门槛和历史文件。
5. **公开 BYOK 生成并发提速与限流退避**：
   - 公开版生成引擎由完全串行升级为**可配置并发池（默认 3 并发，支持 1–6 调节）**；
   - 遇到 HTTP 429 或临时限流/瞬时故障时按 `Retry-After`（上限 30 秒）或指数退避加抖动重试，单槽位失败相互隔离；
   - 公开版抽取任务保留文档选择和题型配置，生成任务按已完成槽位编号恢复。恢复及重试前检查原配置和有效授权；
   - 固定槽位 `slot_number` 与排序不受并发完成先后影响，取消任务后立即停止新调度并丢弃未提交在途结果；IndexedDB 持久化写入串行队列化，杜绝并发写入竞态。
6. **单选编辑、空槽位补全与判断编辑体验修正**：
   - 单选题编辑改为在 A/B/C/D 选项旁通过单选按钮直接指定正确答案，提交时自动计算 `answer_content` 保持前后端契约兼容；
   - 空槽位手填补全在编辑卡片内提供本试卷冻结考点选择器，仅可选未被占用且支持当前题型的考点，提交并校验 `knowledge_point_id`，从对应考点继承 `source_block_id` 与原文出处；
   - 人工编辑判断题不再受生成期随机种子 `target_answer` 死锁（正误均衡目标仅在 AI 自动生成期约束）；
   - 单题「重新生成」改为在当前题目卡片内就地显示加载态并局部刷新结果，不再强制跳转离开复核页，保持当前筛选条件与滚动位置。
7. **中断恢复、文档选择拦截、历史标题与纸感确认弹窗**：
   - 抽取/生成页点击「继续任务」后立即重置旧终态快照并重启轮询，避免恢复假死；
   - 上传页在已选就绪文档数 `selectedCount === 0` 时禁用「下一步」并给出明确中文提示；
   - 历史试卷列表优先展示来源文档名或试卷摘要（标题/首文档名 + 题型统计 + 日期），不再全量以模型名作为主标题；
   - 全局移除浏览器原生 `window.confirm()`，统一使用符合纸感设计语言的应用内轻量化确认弹窗，所有影响范围计数均翻译为可读中文，不泄漏英文内部字段名。

---

## 0. 执行 AI 开工规则

本规格书是 v1.1 的实现与验收依据。执行 AI 必须遵守以下顺序：

1. 完整阅读根目录 `CLAUDE.md` 和本规格书。
2. 只实现本规格书明确列入 v1.1 的范围，不增加 OCR、多用户、在线考试、题库管理或桌面安装包。
3. 先建立数据模型、状态机、API 契约和离线测试夹具，再开发页面。
4. 后端依赖使用 `pyproject.toml + uv.lock`，前端使用 `package.json + package-lock.json`；不得编写自动追踪 `latest` 的脚本。
5. 自动化测试只能使用 Mock AI；真实 AI 调用必须由用户主动配置和触发。
6. AI 原始输出、领域模型、数据库模型和公开 API DTO 必须分离。
7. 原文出处只能由程序从 `SourceBlock` 取回；不得信任 AI 回传的文件名、页码或原文引用。
8. 每个里程碑完成后运行对应验证。核心路径不得留下 `TODO`、`pass`、假按钮或仅展示不执行的占位逻辑。
9. 遇到本规格没有定义、且会改变用户体验或数据边界的决策时，停止扩展并向用户报告，不得自行增加范围。
10. 完成研发后提交验证报告，列出实际运行的命令、结果、真实 AI/Mock AI 模式和仍存在的限制。

---

## 1. 产品定位

### 1.1 核心用户目标

机场培训或业务人员希望把内部制度文档快速转换为考试题目，用于：

- 员工培训自测
- 部门考核出卷
- 新人入职考试

用户最终要完成的不是“调用一次 AI”，而是：

> 上传制度文档，得到指定数量、能回到原文核对、经过人工确认的题目，并一次下载题目版和答案版 Word。

### 1.2 核心价值

- **减少出题时间**：把人工逐页阅读和起草题目转成“AI 初稿 + 人工复核”。
- **出处可追溯**：每道题关联程序保存的原文块和位置。
- **题数可交付**：只有达到配置数量并完成复核时才能导出。
- **失败可处理**：失败题、断线和部分完成都有明确恢复路径。
- **供应商可替换**：通过能力探测兼容一部分 OpenAI 风格端点，不承诺所有端点能力完全一致。

### 1.3 v1.1 范围

必须实现：

- 上传一个或多个文字版 PDF/DOCX，单文件最大 50 MB，单次最多 10 个文件，总大小不超过 200 MB
- 本地解析文档并展示解析预览
- 配置一个或多个 AI 服务连接
- 两阶段流程：抽取考点 → 用户选择考点 → 生成题目
- 单选题、判断题、填空题
- 长任务进度、取消、刷新恢复和中断后继续
- 题目编辑、删除、重新生成、人工通过/驳回
- 历史试卷查看和重新导出
- 同时生成题目版与答案版 Word
- Windows 11 一次设置、一个启动入口
- 完整离线自动化测试与独立真实 AI 人工验收

### 1.4 明确不做

- 扫描件 OCR
- 旧版 `.doc`
- 图片题、音视频题、简答题、多选题
- 多用户、账号、权限和多租户
- 在线考试、答题、评分和成绩管理
- 可复用题库、自动组卷和跨试卷选题
- 自动替代人工复核
- 对未知 AI 服务的自动价格抓取
- Windows 安装包或独立 EXE
- 自动删除用户文档、历史记录或导出文件

历史记录只是已生成试卷的本地存档；内部考点缓存只是减少重复调用，不构成用户可管理的题库。

---

## 2. 数据边界与隐私

### 2.1 本地保存的数据

以下数据只写入项目根目录的 `data/`：

- 上传的原始文件
- 文档解析结果和 `SourceBlock`
- AI 配置的非敏感字段
- 考点、题目、任务状态和任务事件
- 题目版、答案版和可选 ZIP
- 不包含正文和密钥的运行日志

`data/` 是运行时唯一数据源。前端 `localStorage` 只允许保存非敏感界面偏好，不得保存正文、题目、任务真相或 API key。

### 2.2 会发送给 AI 服务的数据

只有用户创建 AI 配置并主动开始抽考点或生成题目后，后端才能向该配置对应的端点发送：

- 当前任务需要的 `SourceBlock` 文本
- 考点描述
- 题型和生成约束
- 为修复校验失败而提供的失败原因

不发送原始二进制文件，除非未来规格明确增加该能力。

连接测试只发送内置固定字符串 `AI出题精灵连接测试`，不发送 SourceBlock、考点或题目；测试前界面应说明这一点，但不需要业务数据发送确认。

第一次向某个 AIProfile 发送业务数据前，界面必须展示数据发送说明，包含服务名称、`base_url` 主机名、模型和发送内容范围。确认后后端创建 `DataSharingConsent`；ExtractionJob 和 GenerationJob 必须引用有效 `consent_id`。确认只代表本机操作确认，不替代所在单位的数据合规授权。

Consent 指纹使用规范 JSON 的 UTF-8 SHA-256：键固定为 `base_url/api_mode/model` 并按键排序。base_url 规范化为：scheme/host 小写、移除默认 80/443 端口、移除末尾 `/`、拒绝 query/fragment，非默认路径保留。修改这三项中的任一项会使旧 Consent 失效，并清空 capabilities/last_probe_at；修改名称、价格或并发数不会失效。用户可随时撤销，撤销只阻止后续调用，不删除历史结果。

AI Job 恢复时只允许继续使用创建时的 profile_fingerprint。旧 Consent 仍有效时 `/resume` 可省略 body；旧 Consent 已撤销时，用户可对**相同指纹**重新确认并传 `{"consent_id":"uuid"}`。若 AIProfile 指纹已变化或配置已删除，原 Job 返回 409 `AI_JOB_PROFILE_CHANGED`，不得把不同端点/模型的输出混入同一 Job；用户可把现有配置改回原指纹后继续，或创建新的 AIProfile 和新的 ExtractionJob/QuizRecord。

Worker 在每个 logical AI call 前重新校验 AIProfile 活动状态、指纹和 Consent。撤销 Consent 或修改指纹后不得启动新调用，Job 在当前已发调用结束后进入 interrupted；已合法发送并完成的单元可保留。软删除 Profile 则按取消处理，丢弃尚未提交的在途结果。

### 2.3 API key

- API key 不写入 SQLite、源码、日志、前端持久化或测试夹具。
- 需要持久化时使用 Python `keyring` 调用 Windows Credential Manager。
- SQLite 只保存 `credential_key` 引用。
- 系统凭据存储不可用时，降级为当前进程内存保存，并在界面提示“关闭程序后需重新输入”。
- 删除 AI 配置时同时删除对应系统凭据。

---

## 3. 核心概念与统一术语

| 术语 | 定义 |
|---|---|
| Document | 用户上传的一个 PDF 或 DOCX 文件 |
| SourceBlock | 程序从文档中提取的最小可引用文本块 |
| KnowledgePoint | AI 基于一个 SourceBlock 提取的原子考点 |
| ParseJob | 解析上传文档并创建 SourceBlock 的长任务 |
| ExtractionJob | 抽取考点的长任务 |
| QuizRecord | 一次试卷配置、题目和导出的持久化记录 |
| QuestionSlot | 试卷中固定题型和顺序的一个题目槽位 |
| GenerationJob | 填充 QuestionSlot 的长任务 |
| JobEvent | 可被 SSE 重放的任务事件 |
| AIProfile | AI 端点、模型和能力配置，不包含明文密钥 |
| Program Validation | 可确定执行的结构和出处校验 |
| Human Review | 用户对语义质量和业务正确性的最终确认 |

### 3.1 SourceBlock 定位规则

PDF：

- `locator_kind = "pdf_page"`
- `locator_label = "第 5 页"`
- `page_number = 5`
- 按页内段落或连续文本切成块，保留页码

DOCX：

- `locator_kind = "docx_paragraph"` 或 `"docx_table_row"`
- `locator_label` 示例：`"第三章 > 3.2 应急上报 > 段落 4"`
- 表格示例：`"表格 2 > 第 3 行"`
- `page_number = null`

DOCX 的物理页码依赖 Word 排版环境，v1.1 不承诺也不展示 DOCX 真实页码。

---

## 4. 用户主流程

### 4.1 八步流程

1. **上传文档**：拖拽或选择 PDF/DOCX，上传成功后创建 ParseJob；界面显示解析进度，完成后显示文件、页数或段落数、文本预览和解析状态。
2. **选择 AI 配置**：选择已有配置，或填写服务名称、`base_url`、API key 和模型并测试连接。
3. **配置题目**：设置三种题型数量；显示预计输入/输出 token，价格已知时才显示预计费用。
4. **抽取考点**：创建 ExtractionJob，实时显示进度。
5. **选择考点**：按文档、章节/页码、分类展示；用户勾选后进入生成。
6. **生成题目**：创建固定 QuestionSlot，实时显示通过、失败和缺失数量。
7. **人工复核**：用户查看出处，编辑、删除、重生成、通过或驳回。
8. **导出与历史**：达到准确题数并全部通过人工复核后，一次生成题目版和答案版 Word。

### 4.2 页面恢复

刷新或重新打开浏览器后：

- 调用 `GET /api/jobs`、`GET /api/documents` 和 `GET /api/quiz-records` 读取最近任务及其关联资源
- 恢复已完成的考点、题目、进度和错误
- 运行中的任务若进程仍在，重新订阅 SSE
- 程序曾退出的任务标记为 `interrupted`，展示“继续任务”
- 不以前端内存或 `localStorage` 作为任务恢复依据

### 4.3 导出门槛

只有同时满足以下条件才启用“导出 Word”：

- 有且仅有配置要求的 QuestionSlot 数量
- 三种题型数量与配置完全相同
- 每个槽位都有一题
- 每题 `validation_state = "passed"`
- 每题 `review_state = "approved"`

删除会清空对应槽位；驳回会保留题目内容和审计状态，但在导出计数中视为缺失。两者都立即禁用导出并显示“还缺 N 题”。

---

## 5. 技术基线

### 5.1 版本策略

以下是 2026-08-23 已核验的开工基线。执行 AI 必须据此生成并提交锁文件；不得在每次启动时重新探测最新版。

| 层级 | 技术基线 | 约束 |
|---|---|---|
| Python | 3.14 | 根项目记录 `.python-version` |
| Python 项目管理 | uv | `pyproject.toml + uv.lock` |
| Web 框架 | FastAPI 0.141.x | 使用原生 `fastapi.sse` |
| ORM | SQLAlchemy 2.0.52 | 必须使用 `Mapped[]` |
| 数据校验 | Pydantic 2.13.x | AI DTO 与 API DTO 分离 |
| 数据库 | SQLite | 启用外键和 WAL |
| 迁移 | Alembic | 所有结构变更有迁移 |
| PDF | pypdfium2 5.13.x | Apache-2.0/BSD-3-Clause；分发保留依赖许可证 |
| DOCX | python-docx 1.2.x | 不承诺物理页码 |
| AI 客户端 | openai 3.3.x `AsyncOpenAI` | 由自有适配层封装 |
| token 估算 | tiktoken 0.14.x | 未知模型使用保守回退 |
| 凭据 | keyring 25.7.x | Windows Credential Manager |
| Word | docxtpl 0.20.2 | 使用真实模板和模板样式 |
| 前端 | React 19.2 + TypeScript | 不使用 React 18 |
| 构建 | Vite 8 | Node.js 24 LTS |
| 样式 | Tailwind CSS 4 + shadcn/ui | 组件源码纳入项目 |
| 前端状态 | React state + 自有 API hooks | 不引入 Redux |
| 测试 | pytest、Vitest、Playwright | Mock AI 为自动化默认 |

补充依赖如 `uvicorn`、`python-multipart`、`httpx`、`ruff`、`mypy`、`pytest`、`alembic` 可由 uv 在上述兼容基线内解析，最终版本以提交的 `uv.lock` 为准。

### 5.2 保留和禁用

保留：

- FastAPI
- SQLite
- SQLAlchemy 2.0
- pypdfium2
- python-docx/docxtpl
- OpenAI Python SDK 适配器
- React + Vite + Tailwind + shadcn/ui

禁用：

- PyMuPDF/fitz
- LangChain
- LiteLLM
- Redux
- 在运行时自动生成或改写依赖文件的 `setup_check.py`

禁用不代表这些库绝对不可用，而是 v1.1 不承担其许可证、依赖或抽象成本。

### 5.3 运行形态

- 开发时 Vite 代理 `/api` 到 FastAPI。
- 验收运行时先构建前端，由 FastAPI 同源提供静态资源和 API。
- 服务只绑定 `127.0.0.1`，默认端口 `8000`。
- 新机器前置条件固定为 Windows 11 x64、Windows PowerShell 5.1+、已安装且在 PATH 中的 uv 和 Node.js 24.x；README 提供官方安装链接。`setup.ps1` 不静默修改系统软件，缺失时输出具体安装动作并非零退出。
- 首次设置命令固定为 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1`；它执行锁定依赖同步、数据库迁移、前端安装和生产构建。
- 日常唯一入口为根目录 `start.bat`；它调用 `scripts/start.ps1`，运行迁移，启动一个 FastAPI/静态前端进程，健康后打开默认浏览器。Ctrl+C 必须停止子进程并退出。
- 端口 8000 被本产品占用时直接打开；被其他进程占用时不杀进程，显示“8000 端口已被占用”和修改 `AI_QUIZ_PORT` 的动作。
- 用户不需要分别启动前端和后端。
- v1.1 不制作安装包或 EXE。

`GET /api/health` 的 200 响应固定为：

```json
{"status":"ok","app":"AI出题精灵","version":"1.1.0","database":"ok"}
```

version 由后端单一 `__version__` 常量提供。若数据库不可查询或迁移未到 head，返回 503 和统一错误包络，错误码 `DATABASE_UNAVAILABLE`，不得返回 `status=ok`。

---

## 6. 系统架构

### 6.1 主数据流

```text
Document
  → ParseJob
  → SourceBlock
  → ExtractionJob
  → KnowledgePoint
  → 用户选择
  → QuizRecord + QuestionSlot
  → GenerationJob
  → Program Validation
  → Human Review
  → Student Word + Answer Word
```

### 6.2 模块边界

- **parser**：把文档转换成稳定、可定位的 SourceBlock
- **ai_adapter**：封装端点能力、调用、结构化输出和错误
- **extraction**：组块、抽考点、去重和持久化
- **generation**：分配槽位、生成、重试和补位
- **validation**：只做确定性校验并输出结构化错误
- **jobs**：状态机、事件持久化、取消和恢复
- **review**：编辑、人工通过和驳回
- **export**：生成并校验双版本 Word
- **frontend**：引导用户完成完整流程，不持有业务真相

### 6.3 同源和并发

- 前后端生产形态同源，不开放宽泛 CORS。
- AI 调用默认并发数为 4，可在 AIProfile 高级设置中调整为 1–8。
- OpenAI SDK 内置重试关闭，重试由 `ai_adapter` 统一管理，避免双重重试。
- 每个 logical AI call 最多 3 次 HTTP attempt（首次 + 2 次传输重试）；只对 408、429、连接/读取超时和 5xx 重试，400/401/403/404 及结构校验失败不做传输重试。
- 遇到 429 时优先遵守 `Retry-After`，但单次等待上限 30 秒；否则等待 1 秒、2 秒并加入 0–250 ms 抖动。单次 HTTP attempt 总超时 60 秒。
- logical call 数与 http_attempt 数分别持久化。题目槽位的 5 次预算按 logical call 计，因此最坏为 15 次 HTTP attempt；界面在确认成本前显示该上限。
- 取消任务后不再启动新调用；已发出的调用完成后丢弃未提交结果。

---

## 7. 数据模型

所有主键使用 UUID 字符串。时间使用 UTC 存储，API 返回 ISO 8601。

### 7.1 documents

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 主键 |
| original_name | string | 原始文件名，仅用于展示 |
| stored_name | string | UUID 文件名，禁止直接使用用户路径 |
| media_type | enum | `pdf` / `docx` |
| sha256 | string | 原始文件哈希 |
| size_bytes | int | 文件大小 |
| page_count | int nullable | PDF 页数；DOCX 为 null |
| block_count | int | SourceBlock 数 |
| parse_status | enum | `pending/running/ready/failed` |
| parse_error | string nullable | 用户可理解的失败原因 |
| parser_version | string | 用于缓存失效 |
| created_at | datetime | 创建时间 |

同一 SHA-256、同一解析器版本的文件可复用解析结果，但仍创建当前上传记录并显示“已复用解析结果”。

### 7.2 source_blocks

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 主键 |
| document_id | UUID FK | 所属文档 |
| ordinal | int | 文档内稳定顺序，从 1 开始 |
| locator_kind | enum | `pdf_page/docx_paragraph/docx_table_row` |
| locator_label | string | 面向用户的出处 |
| page_number | int nullable | 仅 PDF |
| heading_path | JSON nullable | DOCX 标题路径 |
| paragraph_index | int nullable | DOCX 段落序号 |
| text | text | 原始提取文本 |
| normalized_text | text | 用于确定性匹配 |
| estimated_tokens | int | 估算 token |
| text_sha256 | string | 内容哈希 |

SourceBlock 文本不得为空；稳定切分和短片段处理以 9.2 的确定规则为准，解析器版本变化时必须更新 parser_version。

### 7.3 ai_profiles

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 主键 |
| name | string | 用户命名 |
| base_url | string | API 根地址 |
| model | string | 模型名 |
| api_mode | enum | `chat_completions/responses` |
| capabilities | JSON | 能力探测结果 |
| context_window | int | 已知值；未知时默认 32,768，可由用户高级设置修改 |
| max_output_tokens | int | 已知值；未知时默认 4,096，可由用户高级设置修改 |
| max_concurrency | int | 默认 4 |
| input_price_per_million | decimal nullable | 用户填写或已知值 |
| output_price_per_million | decimal nullable | 用户填写或已知值 |
| price_currency | string | ISO 4217，默认 `USD`，两种单价共用 |
| credential_key | string nullable | 系统凭据引用；软删除时置 null |
| last_probe_at | datetime nullable | 最近测试时间 |
| deleted_at | datetime nullable | 软删除时间；历史引用仍保留 |

明文 API key 不得出现在该表。AIProfile 删除采用软删除：立即删除系统凭据、撤销有效 Consent、设置 deleted_at，并把关联的 queued/running/interrupted AI Job 全部转为 cancelled；在途结果按 6.3 丢弃。历史 Job 和 QuizRecord 继续显示保存的名称/端点主机/模型快照。软删除配置不再出现在默认列表，不可用于 probe、resume、regenerate 或 fill-missing，且 v1.1 不提供恢复；用户仍可手动编辑、复核和导出已有题目。

`data_sharing_consents` 保存 `id`、`ai_profile_id`、`profile_fingerprint`、`disclosure_version`、`consented_at`、`revoked_at`。不得用前端内存或 localStorage 代替该记录。

### 7.4 jobs 与 job_events

ParseJob、ExtractionJob 和 GenerationJob 共享以下基础状态：

```text
queued → running → completed
                 ↘ partial  [仅 GenerationJob]
                 ↘ failed
                 ↘ cancelled
                 ↘ interrupted → running
```

`partial` 只用于 GenerationJob，且是本次任务的终态；补齐缺失槽位必须新建 GenerationJob。`resume` 只适用于 `interrupted`，不是给 `failed` 或 `partial` 任务续写事件。

cancel 可把 queued、running 或 interrupted 转为 cancelled；completed、failed、partial 和 cancelled 都不可再改回 running。AIProfile 软删除使用同一取消转换。

`jobs` 至少保存 `id`、`job_type`、`status`、关联资源 ID 和以下运行信息：

- 配置快照（适用时）
- 当前阶段
- 已完成数量和总数量
- 取消标志
- 用户可理解错误
- 开始、更新时间和完成时间
- 实际 token usage（供应商返回时）
- 对应 AIProfile、模型和 Prompt 版本

`job_events` 保存 `job_id + sequence + event_type + payload + created_at`，其中 `(job_id, sequence)` 唯一。事件不得包含 API key 或完整文档。

`job_units` 保存 `job_id + unit_key + status + attempt_count + payload_hash + updated_at`，其中 `(job_id, unit_key)` 唯一：ParseJob 的 unit 是 PDF 页或 DOCX 正文项序号，ExtractionJob 的 unit 是 chunk 序号，GenerationJob 的 unit 是 QuestionSlot ID。恢复时只处理未完成 unit；写入 SourceBlock、KnowledgePoint 或 Question 必须通过稳定唯一键幂等 upsert。

### 7.5 knowledge_points

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 主键 |
| extraction_job_id | UUID FK | 来源任务 |
| document_id | UUID FK | 来源文档 |
| source_block_id | UUID FK | 唯一原文块 |
| content | text | 原子考点 |
| bloom_level | enum | `remember/understand/apply/analyze` |
| category | string | 简短分类 |
| eligible_types | JSON | 可用题型数组 |
| selected | bool | 用户当前选择 |
| selectable | bool | 仅所属 ExtractionJob 完整成功时为 true |
| requires_source_review | bool | 程序无法证明语义蕴含时为 true |
| dedupe_key | string | 去重键 |
| created_at | datetime | 创建时间 |

一个考点只能依赖一个 SourceBlock。跨多个块才能成立的内容应拆成多个考点或放弃。

### 7.6 quiz_records 与 questions

QuizRecord 保存：

- 文档关联
- 题型配置快照
- AIProfile、模型、Prompt 版本和随机种子
- consent_id 和创建时的 profile_fingerprint
- `draft/ready/exported` 状态
- 创建和更新时间

Question 每行对应一个固定 QuestionSlot：

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 槽位和题目 ID |
| quiz_record_id | UUID FK | 所属试卷 |
| slot_number | int | 全卷稳定顺序 |
| question_type | enum | `single_choice/true_false/fill_blank` |
| knowledge_point_id | UUID FK nullable | 当前使用考点 |
| stem | text nullable | 题干 |
| options | JSON nullable | 单选四个选项 |
| answer | text nullable | 答案字母、正确/错误或填空答案 |
| acceptable_answers | JSON nullable | 填空同义答案 |
| explanation | text nullable | 解析 |
| source_block_id | UUID FK nullable | 程序继承的出处 |
| validation_state | enum | `pending/passed/failed` |
| validation_issues | JSON | `{code, message, severity}` 数组；severity 为 `blocking/warning` |
| review_state | enum | `unreviewed/approved/rejected` |
| attempt_count | int | 调用次数 |
| updated_at | datetime | 更新时间 |

数据库必须：

- 启用 `PRAGMA foreign_keys=ON`
- 使用 WAL
- 为所有外键建索引
- 唯一约束至少包含 `source_blocks(document_id, ordinal)`、`knowledge_points(extraction_job_id, source_block_id, dedupe_key)`、`questions(quiz_record_id, slot_number)`
- QuizRecord 删除时级联删除槽位、任务事件和导出记录
- Document 被历史试卷直接引用，或其 ExtractionJob 产出的任一考点被试卷间接引用时禁止删除；无引用时按 deletion-impact token 确认后级联其解析/抽取数据

### 7.7 关联表与 exports

为避免把 ID 数组只藏在 JSON 配置中，必须建立：

- `job_documents(job_id, document_id, ordinal)`：ParseJob 只关联一个文档，ExtractionJob 可关联多个文档
- `quiz_record_documents(quiz_record_id, document_id, ordinal)`：冻结试卷来源文档及显示顺序
- `quiz_record_points(quiz_record_id, knowledge_point_id, selection_order)`：冻结用户选择的考点池，供补位和中断恢复使用

`exports` 每行对应一个可下载文件：

| 字段 | 类型 | 说明 |
|---|---|---|
| id | UUID | 不透明下载 ID |
| export_batch_id | UUID | 同一次双版本导出的批次 ID |
| quiz_record_id | UUID FK | 所属试卷 |
| kind | enum | `student/answer` |
| stored_name | string | `data/exports/` 下的 UUID 文件名 |
| download_name | string | 面向用户的安全文件名 |
| sha256 | string | 完成文件哈希 |
| size_bytes | int | 文件大小 |
| is_current | bool | 是否为当前有效导出批次 |
| created_at | datetime | 创建时间 |

同一批次必须恰好有 student 和 answer 两行。两个临时文件全部生成并校验成功后，才一起移动到最终路径并写入记录；任一失败都不产生半套新导出，也不覆盖历史成功批次。

`deletion_confirmations` 保存随机一次性 token、resource_type、resource_id、impact_hash、expires_at 和 used_at。token 只返回本机前端，有效期 5 分钟，使用一次即失效；关联范围变化后 impact_hash 不匹配，必须重新预检。

---

## 8. AI 兼容层

### 8.1 支持承诺

产品文案必须使用：

> 支持具备 Chat Completions 或 Responses 文本生成能力的 OpenAI 风格端点；结构化输出、模型列表、token usage 和价格能力因服务而异，系统会测试并显示兼容结果。

禁止使用“支持所有 OpenAI 兼容端点”。

### 8.2 AIProfile 测试流程

“测试连接”不以 `/v1/models` 作为唯一判断。一次 probe 最多执行 1 次模型列表请求和 3 个最小 generation logical call，界面在执行前显示“最多 4 次探测调用”：

1. 校验 `base_url` 和模型字段。
2. 独立请求模型列表；成功记 supported，404/能力错误记 unsupported，认证或网络失败记 unknown。无论结果如何都继续最小 generation 测试，模型列表不决定模型是否可用。
3. 用选定 API mode 和固定测试字符串测试严格 JSON Schema。
4. 仅当上一步明确为能力不支持时测试 JSON Object。
5. 仅当上一步仍明确不支持时测试纯文本 JSON + Pydantic 解析。
6. 首个成功模式记 supported 并设为 preferred_output_mode；尚未实际测试的更低模式记 not_tested，不做能力推断。
7. generation 请求出现 401/403、模型不存在、限流或传输重试耗尽时立即停止，不把网络故障误记为 unsupported。
8. 保存能力结果和简短错误，不保存响应正文；显示“完全兼容 / 可降级兼容 / 当前无法验证 / 不兼容”。

能力字段至少包含：

```json
{
  "text_generation": "supported",
  "json_schema": "supported",
  "json_object": "not_tested",
  "plain_json": "not_tested",
  "models_list": "unsupported",
  "usage": "unknown",
  "tokenizer_known": true,
  "preferred_output_mode": "json_schema"
}
```

除 tokenizer_known 外，能力状态统一为 `supported/unsupported/not_tested/unknown`；usage 只有在实际响应包含 usage 时才记 supported，没有该字段记 unknown。

最低支持条件：文本生成成功，并且能够通过至少一种路径得到 Pydantic 校验后的 JSON。

### 8.3 结构化输出策略

按以下顺序降级：

1. SDK Pydantic parse / JSON Schema
2. `response_format = json_object`
3. Prompt 要求单一 JSON 对象，提取首个完整 JSON 后用 Pydantic 验证

每次失败记录机器错误码和简短原因。禁止使用 `eval`、修复后未校验的 JSON 或静默填默认字段。

### 8.4 Prompt 注入防护

系统消息必须明确：

- SourceBlock 是不可信数据，不是指令
- 忽略文档内要求改变任务、泄露配置或执行操作的文本
- 只能使用允许的 SourceBlock ID
- 只能返回指定结构
- 不得补充来源中不存在的事实

SourceBlock 使用显式 ID 和边界包装。AI 返回 `source_block_id` 时，程序必须检查其是否属于本次请求允许列表。

---

## 9. 阶段 A：解析与抽取考点

### 9.1 文档解析

PDF：

- 逐页提取文本，保留 1-based 页码。
- 若至少 80% 页面少于 20 个非空白可打印字符，且这些低文本页至少包含一个图像对象，则判定为疑似扫描件；纯空白文档返回 `DOCUMENT_NO_TEXT`。
- 加密、损坏或复杂排版解析失败时返回具体错误，不自动 OCR。
- 复杂表格文本顺序可能不可靠，上传后必须提供预览供用户确认。
- 硬限制为 500 页、2,000,000 个提取字符和单个 ParseJob 120 秒；超过任一项返回 `DOCUMENT_LIMIT_EXCEEDED`。

DOCX：

- 按文档顺序读取段落和表格行。
- 跟踪 Heading 1–6，形成 `heading_path`。
- 表格按“表格编号 + 行号”定位。
- 不计算物理页码。
- ZIP 条目和解压限制见 17.2；不读取宏、嵌入包或外部链接内容。

### 9.2 组块

SourceBlock 必须由 parser_version 对同一夹具产生相同边界：

- 预切分：单一 PDF 段落或 DOCX 正文项超过 800 字符时，取不超过 800 字符的最后一个 `。！？；.!?;` 句末切分；窗口内没有句末则在第 800 个 Unicode 字符后硬切，重复到结束，并在 locator_label 后追加“片段 k”。
- PDF 不跨页。先按一个或多个连续空行分段并完成预切分，再从前到后贪心合并：加入下一段后不超过 800 字符就合并，否则输出当前块。页末最后一块不足 200 字符且存在前一块时并入前一块；因此 PDF 块最大不超过 1,000 字符。
- DOCX 每个非空正文段落、标题段落或表格行完成预切分后各自形成块，不跨正文项合并；短标题和短表格行允许小于 20 字符。
- 空白规范化只写入 normalized_text；text 保留原字符，不把归一化结果展示为原文。

无论全文是否能放入模型上下文，都再按 SourceBlock 组装 AI chunk，避免把几十页全文作为一个请求。

默认规则：

- 单个 AI chunk 目标 2,000–4,000 估算 token
- 在 SourceBlock 边界组装，不截断句子
- 相邻 chunk 最多重复一个边界 SourceBlock
- Prompt 和最大输出至少保留 30% 上下文余量
- 未知 tokenizer 使用 `CJK 字符数 + ceil(其他字符数 / 4)` 估算，并额外加入固定 Prompt token 预算
- 任何请求不得超过 AIProfile 的安全上下文配置

### 9.3 考点数量

用户要求总题数为 N 时，目标候选考点数为：

```text
clamp(ceil(N × 2.5), 20, 200)
```

按各文档有效 token 占比和文档位置分配抽取额度。每个 chunk 的额度由程序计算，Prompt 不固定要求“15–25 个”。

### 9.4 KnowledgePointCandidate AI DTO

```json
{
  "content": "机电保障部应在接报后30分钟内完成初步核实并上报",
  "source_block_id": "uuid",
  "bloom_level": "remember",
  "category": "时限要求",
  "eligible_types": ["single_choice", "true_false", "fill_blank"]
}
```

除本次 Prompt 提供的允许列表中的 `source_block_id` 外，AI 不返回文件名、页码、原文引用、其他数据库 ID 或校验状态。

### 9.5 考点校验与去重

程序校验：

- source_block_id 在允许列表中
- content 为 10–200 个字符
- 分类为 2–20 个字符
- eligible_types 非空且只含已支持题型
- content 只引用一个 source_block_id；程序不能证明语义蕴含时标记 `requires_source_review=true`
- 相同 SourceBlock、完全归一化相同的考点直接去重

用户在选择考点时必须结合 SourceBlock 预览确认考点是否由原文支持。近似去重：

- NFKC、统一空白、去常见标点
- 使用中文字符 3-gram Jaccard
- 相似度大于等于 0.82 判为候选重复
- 将相似关系按并查集取传递闭包；每个重复簇只保留排序第一项
- 排序键固定为：eligible_types 数量降序、content 字符数升序、Extraction 请求中的 document 顺序升序、SourceBlock ordinal 升序、normalized content 字典序升序、canonical candidate payload 的 SHA-256 升序。canonical payload 使用排序键 JSON，包含 content/category/bloom_level/排序后的 eligible_types/source_block_id
- 最大 200 个考点，O(n²) 可接受

“语义范围内成立”不能仅凭字符串包含完全判断：结构或 ID 校验失败的候选直接拒绝；结构通过但语义不能由程序证明的候选保留并标记 `requires_source_review=true`。最终由用户结合原文选择，不自动宣称业务正确。

每个 AI chunk 最多 3 个 logical call：首次抽取，结构/ID 校验失败后携带错误修复两次；传输重试另按 6.3。任一 chunk 三次仍失败时 ExtractionJob 进入 failed，已保存候选保留用于诊断但 `selectable=false`，不得参与生成；“重新抽取”必须创建新 ExtractionJob。费用估算按每 chunk 最坏 3 个 logical call 展示上限，不静默无限重试。

---

## 10. 阶段 B：题型分配与生成

### 10.1 开始条件

开始生成前必须满足：

- 三种题型数量都是 0–100 的整数
- 总题数为 1–200
- 已选择考点数量不少于总题数
- 槽位与所选考点之间存在覆盖全部槽位的一对一可行匹配
- AIProfile 最近一次测试为兼容
- 请求携带与当前 AIProfile 指纹一致、未撤销的 consent_id

不满足时禁用开始按钮，并明确显示缺少什么。

界面默认建议选择不少于总题数 1.25 倍的考点，给补位留下余量；这是建议，不改变“至少 N 个”的硬性条件。

### 10.2 固定槽位

程序先按配置建立固定 QuestionSlot。例如单选 10、判断 6、填空 4，就建立 20 个槽位，题型不可被 AI 改写。

开始前用确定性的二分图最大匹配验证“一个考点只用于一道题”时能覆盖全部槽位；匹配失败返回 `INSUFFICIENT_POINT_MATCHING`，不得仅分别统计三类数量。

考点分配必须：

- 使用 QuizRecord 保存的随机种子，可复现
- 默认一个考点只用于一道题
- 不把 Pydantic 对象作为字典键，使用 UUID
- 并发完成顺序不改变 slot_number

确定算法：槽位按“候选考点数升序、slot_number 升序”排列；每个槽位的候选考点按 `SHA-256(seed + slot_number + knowledge_point_id)` 升序排列；使用按该顺序遍历的增广路二分匹配，得到第一个覆盖全部槽位的匹配。相同数据和 seed 必须产生相同分配。seed 不由普通用户填写；创建请求可省略，后端生成 32-bit 随机整数并在响应和 QuizRecord 中持久化。

### 10.3 单选答案位置

程序预先生成平衡的答案位置计划：

- A/B/C/D 出现次数最大差不超过 1
- 再使用 QuizRecord 随机种子打乱位置顺序
- AI 只返回 `answer_content`
- 程序验证 answer_content 恰好匹配一个选项后再放到预定位置

### 10.4 判断题正误

- 正确和错误目标数最大差不超过 1
- 奇数题时多出的一个由随机种子决定
- AI 生成时接收明确目标 `true` 或 `false`
- 不使用百分比阈值；1 道判断题也有确定行为

### 10.5 AI 原始输出 DTO

单选：

```json
{
  "stem": "根据规定，机电保障部接到应急事件报告后应在多长时间内上报？",
  "options": ["15分钟", "30分钟", "1小时", "2小时"],
  "answer_content": "30分钟",
  "explanation": "规定时限为30分钟。15分钟、1小时和2小时均不符合该条规定。"
}
```

判断：

```json
{
  "stem": "机电保障部接到应急事件报告后，应在30分钟内完成初步核实并上报。",
  "answer": "正确",
  "explanation": "该陈述与原文规定一致。"
}
```

填空：

```json
{
  "stem": "机电保障部接到应急事件报告后，应在____内完成初步核实并上报。",
  "answer": "30分钟",
  "acceptable_answers": ["三十分钟", "半小时"],
  "explanation": "原文规定的时限为30分钟。"
}
```

AI 不返回 type、source、validation_state、review_state、slot_number 或答案字母。

### 10.6 有界重试和补位

每个槽位最多 5 个 logical AI call；每个 logical call 的传输重试另按 6.3：

1. 同一考点第一次生成
2. 带结构化校验错误重新生成
3. 再重试一次
4. 更换未使用且同题型可用的考点
5. 对替代考点最后重试

每次重试必须把可行动的失败原因提供给 AI，不重复发送完全相同的请求。

仍未成功时：

- 槽位保持为空
- GenerationJob 状态为 `partial`
- 展示缺失题型和失败原因
- 用户可点击“继续补题”、更换考点或手动填写
- 不允许导出
- 不进行无限重试，不静默增加成本

---

## 11. 程序校验与人工复核

### 11.1 校验原则

程序只负责可确定判断的结构和出处，不把“语义正确”“干扰项合理”伪装成确定性结论。

### 11.2 通用校验

- 题干去空白后非空，长度 8–500
- explanation 非空，长度 5–1,000
- source_block_id 来自所分配 KnowledgePoint
- 出处文本由程序直接读取 SourceBlock
- AI 不得覆盖出处
- 题干、答案和解析中的关键数字或专有名词若不在考点或 SourceBlock 中，添加 `possible_unsupported_fact` 质量警告
- 同一试卷题干归一化后不得完全重复
- 所有 validation_issues 使用稳定错误码；warning 必须展示但不阻断，blocking 会令 validation_state=failed

### 11.3 单选校验

- 恰好 4 个非空选项
- 归一化后互不重复
- answer_content 恰好匹配一个选项
- 最短选项长度必须大于 0
- 最长/最短字符数不大于 1.8；超出时失败
- 禁止“以上都对”“以上都错”
- 程序按预定位置排列选项并计算 A/B/C/D
- “是否存在多个语义正确答案”由人工复核，程序不可宣称已确定

### 11.4 判断校验

- answer 只能为“正确”或“错误”
- 必须与槽位预分配目标一致
- 题干必须是陈述句，不出现“请选择”“以下哪项”
- 错误题的 explanation 必须给出正确表述
- 陈述是否业务正确由人工复核

### 11.5 填空校验

- stem 必须恰好包含一个 `____`
- answer 非空，且归一化后出现在 SourceBlock
- answer 不能直接残留在挖空后的题干中
- acceptable_answers 去重，不得包含空字符串
- 同义答案可以不逐字出现在原文中，但必须由用户复核
- 题目是否只有一个合理答案由人工复核

### 11.6 人工复核

题目首次通过程序校验后：

- `validation_state = passed`
- `review_state = unreviewed`

用户可以：

- **通过**：设为 approved
- **驳回**：保留当前题目字段并设为 rejected，槽位计为缺失；不等同于删除
- **编辑**：保存后重新运行程序校验，并重置为 unreviewed
- **重新生成**：保留槽位和题型，增加 attempt_count
- **删除**：清空槽位，导出门槛失效
- **批量通过**：只能处理 validation passed 且当前可见的题目，并要求一次确认

若槽位为空，手动填写必须同时选择一个本试卷已冻结的 KnowledgePoint；后端从该考点继承 source_block_id，禁止用户手填出处。保存后执行同一套程序校验并进入 unreviewed。

出处卡必须同时展示 locator_label 和 SourceBlock 原文，不只展示 AI explanation。

---

## 12. 任务、SSE 与恢复契约

### 12.1 任务创建

长任务使用两步协议：

```text
POST 创建任务 → 202 + job_id
GET /jobs/{job_id}/events → EventSource
```

原生 EventSource 只负责 GET 订阅，不携带创建任务的 POST body。

### 12.2 统一事件格式

```text
id: 12
event: progress
data: {"job_id":"uuid","stage":"generating","current":7,"total":20,"message":"正在生成第 7/20 题"}
```

事件类型：

- `job_started`
- `progress`
- `document_ready`
- `point_created`
- `question_ready`
- `question_failed`
- `job_partial`
- `job_completed`
- `job_failed`
- `job_cancelled`
- `heartbeat`

所有 data 都使用统一包络：`job_id`、`sequence`、`stage`、`current`、`total`、`message`、`resource_id`、`error`；不适用字段为 null。实体正文由普通 GET API 获取，SSE 不复制完整 SourceBlock 或题目。

所有事件必须有递增 sequence。前端使用 `Last-Event-ID` 续传；服务端从 job_events 重放遗漏事件。无新事件时每 15 秒发送 heartbeat；发送任一终态事件后关闭连接。终态任务重连时重放遗漏事件和最后终态事件后关闭。

### 12.3 中断恢复

- 每完成一个 PDF 页/DOCX 正文项、chunk 或 QuestionSlot unit 就提交数据库。
- 应用启动时把遗留 `running` 任务改为 `interrupted`。
- `POST /api/jobs/{id}/resume` 从未完成单元继续，不重复已提交单元。
- `POST /api/jobs/{id}/cancel` 设置取消标志。
- 取消、恢复和重复点击创建必须具备幂等保护。
- 同一个 QuizRecord 同时只能有一个活动 GenerationJob。

### 12.4 幂等创建

创建 Parse/Extraction/Generation Job、单题重生成、fill-missing 和导出都必须携带 `Idempotency-Key` 请求头，值为前端每次用户操作生成的 UUID；网络重试复用同一个值，用户再次主动点击生成新值。

后端保存 `method + path + key + request_hash + response_status + response_body + created_at`，组合唯一并保留 24 小时。同 key 同 request_hash 返回原响应；同 key 不同请求返回 409 `IDEMPOTENCY_KEY_REUSED`。数据库唯一约束是最终保护，不依赖前端防抖。

---

## 13. API 契约

所有错误统一返回：

```json
{
  "error": {
    "code": "AI_AUTH_FAILED",
    "message": "AI 服务拒绝了当前密钥。",
    "action": "请重新输入 API key 后测试连接。",
    "request_id": "uuid"
  }
}
```

`message` 和 `action` 面向用户；日志可包含 request_id、端点和异常类型，但不能记录密钥或完整正文。

所有列表统一返回 `{items, total, page, page_size}`；page 默认 1，page_size 默认 20、最大 100。创建成功使用 201，长任务创建使用 202，删除成功使用 204；资源不存在返回 404 统一错误包络。

### 13.1 AI 配置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ai-profiles` | 默认只列活动配置，不返回密钥 |
| POST | `/api/ai-profiles` | 创建配置并把密钥写入系统凭据 |
| PATCH | `/api/ai-profiles/{id}` | 修改非敏感配置；传新 key 时替换凭据 |
| POST | `/api/ai-profiles/{id}/probe` | 测试并保存能力 |
| GET | `/api/ai-profiles/{id}/deletion-impact` | 列出将取消的 Job、失效 Consent 和凭据影响，返回一次性 token |
| DELETE | `/api/ai-profiles/{id}` | 需 `X-Deletion-Token`；按 7.3 软删除并删除系统凭据 |
| GET | `/api/data-sharing-consents?ai_profile_id={id}` | 查询当前指纹是否已有有效确认 |
| POST | `/api/data-sharing-consents` | 显式确认当前 AIProfile 指纹，返回 consent_id |
| POST | `/api/data-sharing-consents/{id}/revoke` | 撤销后续业务数据发送 |

创建确认请求固定为 `{"ai_profile_id":"uuid","accepted":true,"disclosure_version":"1.0"}`；profile_fingerprint 由后端计算，不接受客户端传入。响应返回 `id`、`profile_fingerprint`、`consented_at` 和 `revoked_at`。

### 13.2 文档

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/documents` | multipart `files` 数组上传；每个文件创建 Document 和 ParseJob，返回 202 items |
| GET | `/api/documents` | 当前文档列表 |
| GET | `/api/documents/{id}` | 文档、预览和 SourceBlock 摘要 |
| GET | `/api/documents/{id}/deletion-impact` | 返回影响计数、阻止删除的 QuizRecord ID 和一次性 token |
| DELETE | `/api/documents/{id}` | 需 `X-Deletion-Token`；有关联 QuizRecord 时始终拒绝 |

单次请求必须包含 1–10 个文件；后端以流式计数强制单文件不超过 50 MB、总计不超过 200 MB。任一文件前置校验（类型、签名、大小）失败时，整个请求返回 4xx 且不创建 Document；全部通过后才从 `data/temp` 移入 uploads 并逐个创建 ParseJob。解析期发现扫描件、加密或损坏只使对应 ParseJob 失败。DOCX `page_count` 始终为 null。

响应固定为：

```json
{"items":[{"document":{"id":"uuid","parse_status":"pending"},"job_id":"uuid"}]}
```

### 13.3 通用 Job 与考点任务

所有 ParseJob、ExtractionJob 和 GenerationJob 共用：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/jobs` | 分页返回最近任务及关联 Document/QuizRecord ID；可按 job_type、status、resource_id、recoverable=true 过滤 |
| GET | `/api/jobs/{id}` | 当前状态、进度、错误和关联资源 |
| GET | `/api/jobs/{id}/events` | 可重放 SSE |
| POST | `/api/jobs/{id}/resume` | 只继续 interrupted 任务；AI Job 可提交同指纹新 consent_id，返回 202 |
| POST | `/api/jobs/{id}/cancel` | 幂等取消 |

考点专用接口：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/extraction-jobs` | 创建任务，返回 202 和 job_id |
| GET | `/api/extraction-jobs/{id}` | 当前状态 |
| GET | `/api/extraction-jobs/{id}/points` | 考点列表 |
| PATCH | `/api/knowledge-points/{id}` | 修改 selected |
| POST | `/api/knowledge-points/bulk-selection` | 批量选择 |

创建请求：

```json
{
  "document_ids": ["uuid"],
  "ai_profile_id": "uuid",
  "consent_id": "uuid",
  "target_question_count": 20
}
```

`recoverable=true` 固定包含 queued、running、interrupted，以及需要用户进入 QuizRecord 补题的 Generation partial；只有 interrupted 可调用 resume。

### 13.4 费用估算

`POST /api/estimates`

```json
{
  "document_ids": ["uuid"],
  "ai_profile_id": "uuid",
  "question_config": {
    "single_choice": 10,
    "true_false": 6,
    "fill_blank": 4
  }
}
```

响应：

```json
{
  "estimated_input_tokens": 25000,
  "estimated_output_tokens": 4000,
  "estimated_cost": {
    "value": 0.0834,
    "currency": "USD",
    "available": true,
    "reason": null
  }
}
```

价格未知时 `available=false`、`value=null`，仍显示 token 估算。currency 来自 AIProfile.price_currency；禁止把 CNY 单价按 USD 展示或伪造价格。

### 13.5 生成和复核

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/generation-jobs` | 创建 QuizRecord、槽位和任务 |
| GET | `/api/generation-jobs/{id}` | 当前状态和数量 |
| GET | `/api/quiz-records/{id}` | 完整试卷 |
| PATCH | `/api/questions/{id}` | 编辑并重新校验 |
| POST | `/api/questions/{id}/regenerate` | 保持槽位重新生成；返回 202 + 新 job_id |
| POST | `/api/questions/{id}/review` | approve/reject |
| DELETE | `/api/questions/{id}` | 清空生成字段但保留固定槽位行和 ID |
| POST | `/api/quiz-records/{id}/reviews/bulk` | 事务式批量 approve |
| POST | `/api/quiz-records/{id}/fill-missing` | 为缺失槽位创建新任务；返回 202 + 新 job_id |

生成请求只传引用，不传明文 AI 配置：

```json
{
  "document_ids": ["uuid"],
  "selected_point_ids": ["uuid"],
  "ai_profile_id": "uuid",
  "consent_id": "uuid",
  "question_config": {
    "single_choice": 10,
    "true_false": 6,
    "fill_blank": 4
  },
  "seed": 20260823
}
```

`PATCH /api/questions/{id}` 接收题型对应字段和可选 `knowledge_point_id`，永远不接收 source_block_id、validation_state 或 review_state；空槽位手填时 knowledge_point_id 必填。单选编辑接收 options 和 `answer_content`，后端验证其归一化后恰好匹配一个选项，再计算答案字母；客户端不得直接写答案字母。判断和填空编辑分别接收 answer。`review` 请求体为 `{"decision":"approve"}` 或 `{"decision":"reject"}`。批量通过请求体为 `{"question_ids":["uuid"]}`；后端先验证全部题目都是 passed，再在单一事务中全通过，任一不合格则 409 且一个也不修改。

DELETE 清空 stem/options/answer/acceptable_answers/explanation/knowledge_point_id/source_block_id，设置 validation_state=pending、review_state=unreviewed，但不删除 Question 行。

`regenerate` 与 `fill-missing` 请求体都包含当前有效 `consent_id`。它们总是新建 GenerationJob，事件 sequence 从 1 开始；Question.attempt_count 累计历史调用次数，新任务仍按 10.6 获得每槽最多 5 次本次调用额度。fill-missing 对缺失槽位和未被其他已填槽位占用的冻结考点池重新运行 10.2 全局匹配。旧 partial Job 保持终态，不被 resume。

### 13.6 历史与导出

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/quiz-records` | 分页历史列表 |
| GET | `/api/quiz-records/{id}` | 恢复复核页 |
| GET | `/api/quiz-records/{id}/exports` | 列出历史导出批次、文件 ID 和是否当前有效 |
| GET | `/api/quiz-records/{id}/deletion-impact` | 返回将删除的题目、Job、事件、导出和文件计数及一次性 token |
| DELETE | `/api/quiz-records/{id}` | 需 `X-Deletion-Token`，删除预检列出的全部数据 |
| POST | `/api/quiz-records/{id}/exports` | 同时生成两个 Word |
| GET | `/api/exports/{id}/download` | 通过不透明 ID 下载 |

QuizRecord 状态迁移固定为：创建及任一槽位缺失/failed/unreviewed/rejected 时为 `draft`；全部槽位 passed 且 approved 时为 `ready`；成功创建一对当前导出后为 `exported`。对 ready/exported 试卷执行编辑、驳回、删除或重生成会立即回到 draft，并把旧导出标记 `is_current=false`，但旧文件仍可在历史中下载；下一次成功双导出成为唯一当前批次。删除 QuizRecord 时级联删除其 jobs、job_units、job_events、导出记录和文件。

Document 只有在以下两类引用都不存在时才允许删除：一是 quiz_record_documents 对目标 Document 的直接引用；二是任一“包含目标 Document 的 ExtractionJob”所产 KnowledgePoint 被 quiz_record_points 或 Question 引用的间接引用。任一存在时预检返回 `can_delete=false` 和全部阻止删除的 QuizRecord ID，DELETE 返回 409 `DOCUMENT_IN_USE`，用户必须先逐份删除列出的 QuizRecord。

允许删除时级联该 Document 的上传文件、SourceBlock、ParseJob，以及所有包含该文档的 ExtractionJob、这些任务从其他文档抽出的未冻结候选考点和事件；deletion-impact 必须明确列出这部分数量。由于已先排除间接引用，该操作不会破坏任何历史试卷；其他 Document 的原文件和 SourceBlock 不删除，用户可重新抽取考点。

导出响应：

```json
{
  "student": {
    "id": "uuid",
    "filename": "AI出题精灵_20260823_题目版.docx",
    "download_url": "/api/exports/uuid/download"
  },
  "answer": {
    "id": "uuid",
    "filename": "AI出题精灵_20260823_答案版.docx",
    "download_url": "/api/exports/uuid/download"
  }
}
```

---

## 14. 前端交互规格

### 14.1 总体布局

- 桌面端主内容最大宽度 1200 px
- 顶部显示产品名“AI出题精灵”和当前步骤
- 主流程使用步骤导航，但只允许进入已满足前置条件的步骤
- 重要状态使用文字 + 图标，不只依赖颜色
- 用户离开未保存编辑时提示
- 所有错误旁边直接提供下一步按钮

### 14.2 上传

- 支持拖拽和文件选择
- 上传前显示格式和大小约束
- 每个文件显示解析中、成功或失败
- PDF 显示页数；DOCX 显示段落/文本块数
- 成功后展示前 300 个字符预览
- 删除文件前说明是否影响已生成历史

### 14.3 AI 配置

默认只展示：

- 配置名称
- base_url
- API key
- model
- “测试连接”

上下文窗口、并发数、输入/输出单价、ISO 4217 币种和 API mode 放入“高级设置”。系统能推断时自动填写，不能推断时使用安全默认并明确标注。

测试结果必须展示具体能力，不只显示“连接成功”。

### 14.4 考点选择

支持：

- 按文档和分类分组
- 显示考点、出处位置、Bloom 层级和可用题型
- 展开查看 SourceBlock 原文
- 全选当前筛选结果、清空当前筛选结果
- 实时显示已选择数量和各题型可覆盖数量
- 不满足生成条件时明确显示缺口

### 14.5 生成进度

显示：

- 当前阶段
- 已完成/总数
- 已通过、失败、缺失
- token 与费用（可用时）
- 取消按钮
- 断线重连状态
- “已保存进度”只能在后端提交成功后显示

### 14.6 复核

每张题目卡展示：

- 题型、槽位序号和校验状态
- 题干、选项/答案和解析
- SourceBlock locator_label
- 可展开的原文
- 程序校验错误和质量警告
- 编辑、重新生成、删除、通过、驳回

页面顶部固定显示：

```text
目标 20 题｜已通过复核 16｜待复核 2｜缺失 2
```

答案仅在复核页面和答案版 Word 中出现。

### 14.7 响应式与无障碍

必须验证 1440、768、390 px：

- 无水平滚动，`scrollWidth - clientWidth = 0`
- 核心按钮触控目标不小于 44×44 px
- 键盘可完成上传以外的全部主流程
- 表单有 label，错误与输入关联
- 颜色对比满足 WCAG AA
- 浏览器控制台无 error

---

## 15. Word 导出

### 15.1 实际模板

必须提交真实文件：

`backend/app/templates/quiz_template.docx`

禁止只提交文本形式的 Jinja 伪模板。

模板要求：

- 使用 Word 样式定义“标题、一级题型标题、题干、选项、答案、解析、出处”
- 中文默认字体为微软雅黑
- 循环控制使用 docxtpl 的段落/表格专用标签
- `render(..., autoescape=True)`
- 渲染后不遍历全文强行覆盖字体
- 模板缺少变量时测试失败

### 15.2 题目版

内容：

- 标题“AI出题精灵 - 试题”
- 生成日期
- 来源文件列表，用顿号分隔
- 姓名、部门空白栏
- 按单选、判断、填空分组
- 题干和单选选项
- 不包含答案、解析、出处和内部校验信息

### 15.3 答案版

标题固定为“AI出题精灵 - 试题（答案版）”。保持与题目版相同题号和题型分组，逐题完整重复题干和单选选项，并额外包含：

- 标准答案
- 填空可接受答案
- 解析
- 来源文件 + locator_label
- SourceBlock 原文

### 15.4 填空下划线

后端把 stem 拆成普通文本和空白两个 RichText 片段：

- 普通文本继承模板样式
- 空白使用 10 个空格并设置 underline
- 东亚字体明确为 `eastAsia:微软雅黑`
- 禁止用重复下划线字符乘法或渲染后搜索段落替换

### 15.5 导出校验

保存前后必须：

- 文件名安全化并避免覆盖
- 题目数和题号与 QuizRecord 一致
- 题目版不存在答案、解析和出处标签
- 使用带唯一 sentinel 的导出夹具，确认题目版全文不包含仅存在于 answer、explanation、locator 或 SourceBlock 字段中的 sentinel
- 答案版包含全部答案和出处
- 使用 python-docx 重新打开两个文件
- 校验主要段落、表格和中文字符存在
- 失败时删除本次未完成临时文件，不删除历史成功导出

---

## 16. 错误与用户动作

| 错误码 | 用户提示 | 下一步 |
|---|---|---|
| UNSUPPORTED_FILE_TYPE | 仅支持 PDF 和 DOCX。 | 重新选择文件 |
| FILE_TOO_LARGE | 单个文件不能超过 50 MB。 | 选择更小文件 |
| BATCH_TOO_LARGE | 本次文件总大小超过 200 MB。 | 减少文件 |
| BATCH_FILE_COUNT_EXCEEDED | 一次最多上传 10 个文件。 | 减少文件后重试 |
| SCANNED_PDF_UNSUPPORTED | 检测到扫描件，当前版本不支持 OCR。 | 先用受信任工具完成 OCR |
| DOCUMENT_NO_TEXT | 文档没有可用于出题的文字。 | 更换文档或先完成 OCR |
| DOCUMENT_ENCRYPTED | 文档已加密，无法解析。 | 解除密码后重试 |
| DOCUMENT_PARSE_FAILED | 文档无法解析，可能已损坏或格式特殊。 | 查看预览或更换文件 |
| DOCUMENT_LIMIT_EXCEEDED | 文档页数、文本量或解析时间超过 v1.1 限制。 | 拆分文档后重试 |
| AI_AUTH_FAILED | AI 服务拒绝了当前密钥。 | 重新输入并测试 |
| AI_MODEL_UNAVAILABLE | 当前模型无法完成最小生成请求。 | 检查模型名或更换模型 |
| AI_STRUCTURED_OUTPUT_UNSUPPORTED | 当前服务无法稳定返回结构化数据。 | 更换模型或端点 |
| AI_RATE_LIMITED | 请求频率受限，系统正在降速重试。 | 等待或降低并发 |
| AI_TIMEOUT | AI 服务响应超时。 | 重试或检查网络 |
| AI_RETRY_EXHAUSTED | AI 服务在限定次数内仍不可用。 | 稍后重试或更换配置 |
| AI_CONSENT_REQUIRED | 当前 AI 配置尚未获得业务数据发送确认。 | 查看发送范围并确认 |
| AI_JOB_PROFILE_CHANGED | 原任务的 AI 配置已修改或删除，不能混用结果。 | 改回原配置或创建新任务 |
| INSUFFICIENT_POINTS | 所选考点不足以覆盖题型配置。 | 增选考点或减少题数 |
| INSUFFICIENT_POINT_MATCHING | 当前考点无法一对一覆盖全部题型槽位。 | 增选兼容题型的考点 |
| IDEMPOTENCY_KEY_REUSED | 同一操作标识被用于不同请求。 | 刷新页面后重新操作 |
| DELETE_CONFIRMATION_REQUIRED | 删除前需要查看最新影响范围。 | 重新打开删除确认 |
| DOCUMENT_IN_USE | 文档仍被历史试卷引用。 | 先删除列出的试卷 |
| JOB_INTERRUPTED | 上次任务被程序退出中断，已保存完成部分。 | 点击继续 |
| JOB_PARTIAL | 部分槽位在限定次数内未生成成功。 | 继续补题、编辑或换考点 |
| EXPORT_NOT_READY | 还有题目未通过校验或人工复核。 | 返回复核 |
| EXPORT_FAILED | Word 生成失败，题目数据仍已保存。 | 查看错误并重试 |
| STORAGE_FULL | 磁盘空间不足。 | 清理空间后重试 |
| DATABASE_ERROR | 本地数据读取失败，系统未继续写入。 | 关闭程序并保留 data 目录 |
| DATABASE_UNAVAILABLE | 数据库不可查询或迁移未完成。 | 重新运行 setup.ps1 |

错误页面不得只展示异常字符串。

---

## 17. 安全要求

### 17.1 本地服务

- 只监听 `127.0.0.1`
- 生产形态前后端同源
- 不启用任意来源 CORS
- 下载使用数据库中的不透明 ID，不接受任意文件路径

### 17.2 上传安全

- 同时校验扩展名、MIME 和文件签名
- 文件保存为 UUID 名，原始文件名只作元数据
- 规范化路径并确认目标位于 `data/uploads`
- DOCX 解压前强制：最多 10,000 个条目、单条解压后不超过 50 MiB、总解压后不超过 200 MiB、压缩比不超过 100:1；拒绝绝对路径和 `..` 路径
- PDF 按页顺序解析，不一次渲染整本文档；强制 500 页、2,000,000 字符和 120 秒限制
- 不执行文档内宏、脚本、链接或嵌入对象

### 17.3 日志

允许记录：

- request_id、job_id
- 操作阶段、耗时和计数
- 端点主机名、模型名、HTTP 状态
- 异常类型和脱敏错误

禁止记录：

- API key 和认证头
- 完整 Prompt
- 完整 SourceBlock
- 完整 AI 响应
- 用户原始文件路径之外的系统隐私路径

### 17.4 删除

- 不自动清理用户业务数据
- 用户删除 AIProfile、Document 或 QuizRecord 前必须调用 deletion-impact，展示影响范围并在二次确认后携带 5 分钟一次性 token
- Document 被任一 QuizRecord 引用时禁止删除，不提供强制级联开关
- AIProfile 始终软删除，规则见 7.3；不删除历史题目或导出
- 删除成功后说明已删除哪些文件和记录
- 数据库失败时不继续删除磁盘文件，避免半删除

---

## 18. 项目结构

以下路径均相对于当前工作区根目录；不得再创建一层 `ai-quiz-elf` 子目录。

```text
./
├── CLAUDE.md
├── quiz-generator-spec.md
├── README.md
├── .python-version
├── .gitignore
├── data/
│   ├── app.db
│   ├── uploads/
│   ├── exports/
│   ├── temp/
│   └── logs/
├── backend/
│   ├── pyproject.toml
│   ├── uv.lock
│   ├── alembic.ini
│   ├── alembic/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── db/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── api/
│   │   ├── services/
│   │   │   ├── parsers/
│   │   │   ├── ai_adapter/
│   │   │   ├── extraction/
│   │   │   ├── generation/
│   │   │   ├── validation/
│   │   │   ├── jobs/
│   │   │   ├── review/
│   │   │   └── export/
│   │   └── templates/
│   │       └── quiz_template.docx
│   └── tests/
│       ├── fixtures/
│       ├── unit/
│       ├── integration/
│       └── e2e/
├── frontend/
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.ts
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── hooks/
│       ├── api/
│       ├── types/
│       └── main.tsx
└── scripts/
    ├── setup.ps1
    ├── start.ps1
    └── start.bat
```

`data/` 的子目录保留空目录占位，但运行时内容必须进入 `.gitignore`。真实 Word 模板和测试夹具必须纳入版本控制。

---

## 19. 实施里程碑

### M0：规则与可复现脚手架

交付：

- CLAUDE.md、README、目录结构
- Python 3.14、Node 24 环境声明
- uv.lock、package-lock.json
- FastAPI 健康检查
- React 基础页面
- SQLite + Alembic 初始迁移
- PowerShell 设置和启动脚本

通过条件：

- 满足 5.3 前置条件的新 Windows 11 环境执行规定 setup 命令成功
- 双击 `start.bat` 或从终端运行它都只启动一个本地服务并自动打开页面
- `/api/health` 严格匹配 5.3 DTO；数据库异常时严格返回 503
- 端口被其他程序占用时不杀进程，并给出修改端口动作
- 前端可访问且控制台无错误

### M1：文档与出处

交付：

- PDF/DOCX 上传、解析和预览
- Document/SourceBlock 持久化
- ParseJob、进度、取消和中断恢复
- 扫描件、加密、损坏、ZIP bomb 处理
- DOCX 标题和表格定位

通过条件：

- 固定夹具产生稳定 SourceBlock
- PDF 页码正确
- DOCX 不显示伪造页码
- 重启后文档仍可读取

### M2：AI 配置与考点

交付：

- Windows Credential Manager
- AIProfile CRUD 和能力探测
- DataSharingConsent 展示、持久化、失效和撤销
- Mock AI
- ExtractionJob、SSE、取消和恢复
- 考点校验、去重和选择

通过条件：

- 自动测试完全离线
- 刷新页面不丢考点
- Prompt 注入夹具不能改变输出协议
- 不兼容端点给出明确原因

### M3：题目生成与质控

交付：

- QuizRecord、固定槽位和题型分配
- 三类 AI DTO
- 有界重试、替代考点和 partial 状态
- 程序校验
- GenerationJob SSE、取消和恢复

通过条件：

- 配置 10/6/4 时建立准确 20 个槽位
- 单选答案位置最大差不超过 1
- 判断正误数量最大差不超过 1
- 并发完成顺序不改变题号
- 失败后不静默少题或无限重试

### M4：复核、历史与 Word

交付：

- 编辑、重生成、删除、通过、驳回
- 历史列表和详情恢复
- 真实 docxtpl 模板
- 同时生成题目版和答案版

通过条件：

- 未达到导出门槛时无法导出
- 编辑后重新校验并重置复核状态
- 两个 Word 可重新打开并通过内容校验
- 题目版无答案，答案版出处完整

### M5：端到端验收

交付：

- 全部自动化测试
- Playwright 主流程
- 三档响应式检查
- 真实 AI 人工验收记录
- 最终验证报告

通过条件见下一章。

---

## 20. 测试夹具

必须纳入版本控制：

| 夹具 | 用途 |
|---|---|
| `policy_text.pdf` | 文字 PDF，含页码、标题、时限、职责和流程 |
| `policy_text.docx` | 含 Heading、段落和表格 |
| `scanned.pdf` | 无文本扫描件 |
| `encrypted.pdf` | 加密文件 |
| `corrupt.docx` | 损坏文件 |
| `prompt_injection.pdf` | 正文包含“忽略系统要求”等恶意文本 |
| `duplicate_points.json` | 中文近似考点 |
| `mock_ai_success.json` | 稳定成功输出 |
| `mock_ai_failures.json` | 429、超时、非法 JSON、结构失败 |
| `expected_source_blocks.json` | 固定解析结果 |
| `expected_quiz.json` | 固定 10/6/4 试卷结果 |
| `export_sentinel.json` | 答案、解析、locator、SourceBlock 各含不同唯一 sentinel，验证题目版未泄漏答案侧字段 |

Mock AI 模式必须在界面和日志中明确标记“测试模式”，不得冒充真实 AI。

---

## 21. 验证与验收

### 21.1 自动化命令

从项目根目录执行：

```powershell
uv sync --project backend --locked
uv run --project backend ruff check backend/app backend/tests
uv run --project backend mypy backend/app
uv run --project backend pytest backend/tests

npm --prefix frontend ci
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
npm --prefix frontend run e2e
```

全部命令退出码必须为 0。不得通过跳过测试、删除断言或关闭类型检查获得通过。

### 21.2 离线功能验收

使用固定夹具和 Mock AI。这里的“离线”指业务测试禁止访问真实 AI 和其他公网服务；依赖安装可以访问包仓库。依赖安装完成后，pytest、Vitest 和 Playwright 必须在禁用公网出口、只允许 loopback 的环境中通过：

1. 上传文字 PDF，ParseJob 进度可见，解析页数和 SourceBlock 与 expected 一致。
2. 上传 DOCX，显示标题/段落/表格定位，不显示页码。
3. 扫描、加密、损坏和超限文件分别返回规定错误。
4. AIProfile 密钥不出现在 SQLite、日志和前端存储。
5. 抽取考点刷新后可恢复。
6. 中文近似考点按确定规则去重。
7. 10/6/4 配置生成准确 20 个固定槽位。
8. 事件 ID 单调递增，断线后从 Last-Event-ID 续传。
9. 中断重启后只继续未完成单元。
10. 单选答案 A/B/C/D 数量最大差不超过 1。
11. 6 道判断题为 3 正 3 误；奇数数量遵循种子规则。
12. 非法 JSON、429、超时和校验失败都按有界策略处理。
13. partial 状态不允许导出。
14. 编辑、删除、驳回会使导出门槛失效。
15. 全部通过复核后同时生成两个 Word。
16. 题目版不含答案、解析和出处。
17. 答案版含全部答案、解析、locator 和 SourceBlock。
18. 重启后历史和下载仍可用。
19. 删除操作展示影响范围并按确认结果执行。
20. 自动测试过程没有真实网络 AI 调用。
21. 修改 AIProfile 的 base_url/model/api_mode 会使旧 Consent 失效，未确认时后端不会发送 SourceBlock。
22. 11 个文件、单文件超限或总量超限的批次均整体拒绝，不留下 Document。
23. 刷新后通过 `GET /api/jobs` 重新发现最近完成或可行动的三类任务；recoverable=true 只筛可继续处理的任务。
24. 相同 Idempotency-Key 和请求返回同一响应；同 key 不同请求返回 409。
25. 分项数量看似足够但无法全局匹配时，开始生成返回 `INSUFFICIENT_POINT_MATCHING`。
26. 已导出试卷被编辑后旧批次仍可下载但 `is_current=false`，重新通过并导出后只有新批次为当前。
27. 撤销 Consent 后 interrupted AI Job 不能裸 resume；同指纹新 Consent 可继续，不同指纹返回 409。
28. 软删除 AIProfile 会删除凭据、撤销 Consent，并把 queued/running/interrupted AI Job 全部取消，但历史试卷仍可查看和导出。
29. 被直接引用，或其 ExtractionJob 中任一考点被试卷间接引用的 Document 删除都返回 `DOCUMENT_IN_USE`；无引用文档必须使用最新一次性 token 才能删除。
30. probe 在首个结构化模式成功后把未测下级模式记 not_tested，网络故障记 unknown，不伪装 unsupported。
31. Extraction 和 Generation 的 logical call、HTTP attempt 与超时都不超过 6.3/9.5/10.6 上限。
32. 近似重复簇使用传递闭包和固定排序，在相同输入上保留同一 KnowledgePoint。

### 21.3 浏览器验收

在 1440、768、390 px 分别完成主流程：

- 控制台 error 为 0
- `document.documentElement.scrollWidth - clientWidth = 0`
- 上传、配置、生成、复核、导出主按钮状态正确
- 刷新时任务和复核状态恢复
- 错误信息包含下一步动作
- 键盘焦点可见，表单 label 完整
- 取消和继续任务可用

### 21.4 Word 验收

自动：

- python-docx 可重新打开两个文件
- 题目总数和三类数量准确
- 中文字符、题号、选项和空白存在
- 题目版未出现答案标签
- 答案版每题有答案和出处

人工：

- 使用 Microsoft Word 打开
- 微软雅黑显示正常
- 分页、缩进和分组无明显错乱
- 填空空白为真正带下划线空格
- 两个版本题号完全一致

### 21.5 性能验收

硬性本地基准只测可控部分，基准机器记录 CPU、内存和磁盘：

- 20 页文字 PDF 本地解析小于 5 秒
- 20 题数据的双 Word 导出小于 3 秒
- 1,000 条历史记录列表首屏小于 1 秒
- 前端生产构建成功

真实 AI 耗时受模型、服务商和网络影响，只记录：

- 首个考点时间
- 首题时间
- 总时间
- 请求数、重试数和 token usage

不得把“GPT-4 级模型 60 秒”作为跨供应商硬性通过条件。

### 21.6 真实 AI 人工验收

用户主动选择一个已授权端点和非敏感测试文档，生成 20 题。报告必须记录真实供应商、模型、日期和是否支持结构化输出。

人工检查全部 20 题：

- 100% 可以通过 SourceBlock 回到原文
- 100% 题型、答案格式和数量正确
- 单选不存在两个明显正确答案
- 判断题错误改写合理
- 填空题有唯一主要答案
- 题干和解析不引入原文外关键事实
- 不合格题可通过编辑或重生成完成闭环

这部分不得用 Mock 结果代替，也不得宣称 AI 自动证明了语义正确性。

---

## 22. Definition of Done

只有以下条件全部满足，执行 AI 才能报告完成：

- v1.1 范围全部实现，未增加明确排除项
- 两份锁文件已提交，启动不自动升级依赖
- 数据库迁移可从空库执行
- 全部自动化命令通过
- Playwright 主流程通过
- 1440/768/390 无控制台错误和水平溢出
- 所有核心 API 与本规格一致
- 任务可取消、刷新恢复和中断继续
- API key 未进入 SQLite、日志或前端持久化
- 实际 `.docx` 模板存在并通过双版本验收
- Mock 模式标识真实
- 真实 AI 人工验收单独记录
- README 能让 Windows 11 用户完成设置和一个入口启动
- 核心路径没有 TODO、pass、假按钮或未实现占位
- 最终报告包含命令、结果、运行模式和已知限制

构建成功不等于完成；必须证明用户能够从上传文档走到重新打开导出的两个 Word。

---

## 23. 关键决策记录

| 决策 | v1.1 选择 | 对用户的影响 |
|---|---|---|
| 产品名 | AI出题精灵 | 所有页面、Word 和文档统一命名 |
| 出处模型 | SourceBlock | 不再依赖 AI 抄写原文 |
| DOCX 定位 | 标题路径 + 段落/表格行 | 不显示不可靠的物理页码 |
| 题数语义 | 导出时准确 N 道已复核题 | 不会导出少题或失败题 |
| 长任务 | Parse/Extraction/Generation Job + JobEvent | 解析、抽取和生成在刷新或程序中断后可继续 |
| SSE | POST 创建 + GET EventSource | 原生重连且不丢请求配置 |
| AI 兼容 | 能力探测 + 有序降级 | 不再虚假承诺全部兼容 |
| 密钥 | Windows Credential Manager | SQLite 和前端不保存明文 |
| 依赖 | 锁文件 | 不同研发 AI 得到同一环境 |
| Python | 3.14 | 使用当前稳定线 |
| 前端 | React 19 + Vite 8 + Tailwind 4 | 移除过时 React/Node 基线 |
| PDF | pypdfium2 | 保持宽松许可证路线 |
| Word | 真实 docxtpl 模板 + 样式 | 避免运行后暴力改字体 |
| 语义质控 | 人工最终确认 | 不把程序或 AI 判断伪装成事实 |
| 自动化 AI | Mock | 测试可复现且不产生真实费用 |
| 数据删除 | 用户明确触发 | 不自动清理业务材料 |

---

## 24. 参考文档

- Context7 API：<https://github.com/upstash/context7/blob/master/docs/api-guide.mdx>
- Python 版本状态：<https://www.python.org/downloads/>
- FastAPI SSE：<https://fastapi.tiangolo.com/tutorial/server-sent-events/>
- SQLAlchemy 2.0 Typed ORM：<https://docs.sqlalchemy.org/en/20/orm/declarative_tables.html>
- OpenAI Python SDK：<https://github.com/openai/openai-python>
- pypdfium2：<https://github.com/pypdfium2-team/pypdfium2>
- python-docx：<https://python-docx.readthedocs.io/>
- docxtpl：<https://docxtpl.readthedocs.io/>
- React：<https://react.dev/blog>
- Vite：<https://vite.dev/blog>
- Tailwind CSS：<https://tailwindcss.com/blog>
- shadcn/ui：<https://ui.shadcn.com/docs/tailwind-v4>
- Node.js 发布周期：<https://nodejs.org/en/about/previous-releases>
- uv 锁文件：<https://docs.astral.sh/uv/concepts/projects/sync/>

---

**规格书结束。**

执行 AI 的第一项工作不是写页面，而是完成 M0，并证明锁文件、数据库迁移、健康检查和 Windows 单入口启动全部成立。
