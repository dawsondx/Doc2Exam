# <img src="./docs/logo/svg/07-ti-seal.svg" width="36" alt="题字朱印"> 题印 · Doc2Exam

上传 PDF 或 DOCX 制度文档，让 AI 起草单选题、判断题和填空题。讲师逐题对照原文，改好后导出两份 Word，**题目版发给学员，答案版留作讲评**。

[在线体验](https://doc2exam.dawsondx.top/) · [免 Key 模拟版](https://doc2exam.dawsondx.top/demo/) · [下载题目版](./docs/readme/题目版.docx?raw=true) · [下载答案版](./docs/readme/答案版.docx?raw=true)

**借用展具，至少要提前多久提交申请？** 切到这道题，就能看到《展具借用办法》第 1 段。答案是“两个工作日”，少了“工作”两字就可能算错日期。

开发版实测 · 虚构材料 · 模拟出题后人工编辑

<picture>
  <source media="(max-width: 640px)" srcset="./docs/readme/phone.png">
  <img src="./docs/readme/proof.png" width="100%" alt="第 1 题选 B，两个工作日。原文对照显示《展具借用办法》第 1 段，题目已通过程序校验，仍待人工复核。">
</picture>

三道题都在审校页人工改过。文档解析和 Word 导出均为实测，样张不代表真实模型的出题质量。

## 在线体验（自带 Key 正式版 + 一键免 Key 模拟）

- **主在线体验入口（自带 Key 正式版）**：**<https://doc2exam.dawsondx.top/>**
  - 点开即可使用新版「准备出卷 → 审校 → 导出」工作台。填入你自己的 API Key，即可在浏览器本地解析文档并直连服务商真实出题。
  - **暂未准备 API Key？** 打开正式版后，点击顶栏或准备页醒目的 **「免 Key 模拟体验」** 按钮，即可**一键跳转**到免 Key 模拟体验版，直接体验完整步骤与双 Word 导出效果。
- **直达免 Key 模拟体验版**：<https://doc2exam.dawsondx.top/demo/>
  - 无需填写 API Key，内置本地模拟出题引擎，不访问任何外部模型、不产生费用。
  - 准备页提供 **「载入内置示例文档」** 按钮（《展具借用管理办法（示例）.docx》），点一下即可走通出题 → 审校 → 导出双 Word 全流程，也支持上传你自己的 PDF / DOCX。
  - 页面顶部与准备页提供 **「使用自带 Key 正式版 →」** 按钮，可随时顺畅切回正式版。
- **数据完全本地运行与隔离**：两个版本虽在同一域名下，但使用完全独立的 IndexedDB 数据库（正式版 `ai-quiz-public` / 模拟版 `ai-quiz-public-demo`）与独立的 `localStorage`、`sessionStorage` 键前缀。模拟体验的文档、试卷、授权状态不会读取、覆盖或污染正式版的历史数据与 API Key。

### 本地预览双入口站点（可选，基于 `main` 分支）

准备好 Git 和 Node.js 24（含 npm），在仓库根目录的 `frontend` 目录下执行：

```powershell
cd frontend
npm.cmd ci
npm.cmd run build:site
npm.cmd run preview -- --outDir ../site-dist --host 127.0.0.1 --port 42739 --strictPort
```

保持窗口开启，访问 <http://127.0.0.1:42739/> 即可打开自带 Key 正式版，点击「免 Key 模拟体验」跳转到 <http://127.0.0.1:42739/demo/#/prepare> 确认顶栏显示 **「免 Key 模拟体验版」**。按 Ctrl+C 停止服务。若端口被占用，把命令和地址中的 `42739` 换成同一个空闲端口。

### 1　选出要考的三段

在免 Key 模拟体验版中，可以直接点击 **「载入内置示例文档」** 快速开始；如果想验证自定义选材范围，也可以上传 [展具借用办法.docx](./docs/readme/展具借用办法.docx?raw=true)（克隆后也可直接选 `docs/readme` 下的同名文件）。这份文档有标题、三段正文和一条附注。展开「预览与调整范围」，把起始块设为 **2**，期望结束块设为 **4**，只考正文。

> 借用展具须至少提前两个工作日提交申请。<br>
> 每次借用最多可续借一次，须在到期前办理。<br>
> 归还时，借用人和库管员须共同核对配件清单。

<picture>
  <source media="(max-width: 640px)" srcset="./docs/readme/scope-phone.png">
  <img src="./docs/readme/scope.png" width="100%" alt="本次选用第 2 至 4 块，共 60 字符。预览第 2 块可看到提交申请的时限。">
</picture>

### 2　决定是否先看考点

把三种题型各设为 **1 题**。点「配置 AI 服务」，确认是本地模拟服务，选择「同意并继续」。回到准备页后，按需要选择出题方式。

- **一键出卷**会自动抽取并分配考点，生成待复核的试卷。上面的样张用的是这条路径，实际分配的题型和选项顺序可能不同。
- **先审考点**适合有指定考核重点的培训。勾选后点「抽取考点」，展开「对照原文」，选好考点再生成。若某类题的考点不够，可以增选或调低题数，沿用本次抽取结果。

### 3　对照原文，改好再通过

模拟初稿的四个选项只换了前缀，内容几乎相同，仍然通过了程序校验。示例中把选项改为一个、两个、三个和五个工作日，再把 B 设为正确答案。

程序会检查单选项是否重复、填空题是否只留一处空白、填空答案能否在原文中找到。**题意是否准确、干扰项是否合理，需要人来判断。** 例如第 2 题把续借次数改成了两次，即使在到期前办理，也应判错。

- **找依据**　桌面上按 J / K 切到下一题或上一题，窄屏点「展开原文」。出处来自解析时保存的文本块。PDF 标页码，DOCX 用标题路径和段落号，表格用表号和行号。
- **编辑填空题**　用四个半角下划线 `____` 表示一处空白。例如第 3 题把「库管员」换成 `____`，答案填「库管员」。
- **改题和复核**　点「编辑」并保存，程序会重新校验。也可以单题重新生成，或用「继续补题」处理缺题和驳回题。核对无误再点「通过」，改动过的题要重新复核。

### 4　下载两份 Word

题型和题数符合设置、每道题都通过程序校验和人工复核后，进入「导出」页。可先填试卷标题，再点「导出 Word」，再从「当前版本」分别下载两份文件。

- **[题目版](./docs/readme/题目版.docx?raw=true)** 供学员作答，不附逐题答案、解析或原文。卷首会列出来源文件名，发卷前请检查。
- **[答案版](./docs/readme/答案版.docx?raw=true)** 供讲师讲评，每题附答案、解析、出处和原文。下面是实测导出的第 2 题。

<img src="./docs/readme/answer-example.png" width="610" alt="答案版第 2 题判错。《展具借用办法》第 2 段规定每次最多续借一次，且须在到期前办理。">

## 换成自己的材料

支持**能选中文字的 PDF 和 DOCX**。扫描件请先做 OCR，旧版 `.doc` 请先另存为 `.docx`。题印用于出卷，不提供在线考试或自动评分。

### 网页工作台的限制

- 每次最多上传 3 份，每份不超过 15 MB，浏览器内最多保留 9 份。每份最多保留 60,000 字符，PDF 最多读取前 200 页。解析按完整文本块停止，未解析的后文请拆分后重新上传。
- 一次抽取共用 **24,000 字符**，按材料顺序连续取完整块。先核对每份材料的实际范围。若显示「未纳入」，可缩小前一份范围、将后面的材料设为「优先使用」，或取消勾选。其余内容需另行选取，系统不会自动分批出完整套卷。
- 每类 0–15 题，合计 1–30 题。纳入抽取范围的每一段都可能发给服务商，但不一定都会出题。

### 使用真实 AI 前

真实出题需要自备 API Key（BYOK）。在顶栏「AI 配置」核对服务地址、协议和模型，填入 Key，点「保存并测试连接」。测试使用固定提示词。确认发送范围后，即可在准备页启动出题。

- **谁收到数据**　浏览器直接请求所选服务商或中转站，Key 随请求发送用于认证。原始文件在浏览器解析，抽取和生成会发送所需的材料文本、考点、题型要求及必要的校验反馈。短文可能全文发送。请先脱敏，只使用获准外发的材料和可信端点。
- **费用与连接**　服务商可能对测试、生成和重试收费。页面估算不含重试与修复，以服务商账单为准。网页版支持 OpenAI 兼容的 Chat Completions、Anthropic Messages 和 Gemini generateContent，端点还需允许浏览器跨域访问（CORS）。连接失败时先核对地址、模型权限和跨域策略。
- **浏览器里留下什么**　Key 默认存于当前标签页的 `sessionStorage`，勾选「记住」后存入 `localStorage`。共享电脑请勿勾选。准备草稿保存在当前标签页，解析文本、考点、试卷和新版导出批次保存在当前站点的 IndexedDB。清除站点数据会丢失本地记录，重要试卷请及时下载。

## 部署与开发

**静态网页版**使用 React、TypeScript 和 Vite，在浏览器里用 PDF.js、Mammoth 解析材料，用 docx 生成 Word。在 `frontend` 下装好依赖后，运行 `npm.cmd run build:site` 会一次性构建双入口 `site-dist/`：根目录为自带 Key 正式版（保留 `CNAME`），`/demo/` 子目录为免 Key 模拟体验版（移除多余 `CNAME`）。两者同源部署时使用完全隔离的 IndexedDB 与 Web Storage 键。

**Windows 11 本地版**保留八步流程，适合需要本机文件和历史记录的场景。安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 和 [Node.js 24](https://nodejs.org/)，在仓库根目录用 PowerShell 安装并启动。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1
.\start.bat
```

以后双击 `start.bat` 即可。FastAPI 在 <http://127.0.0.1:8000/> 提供服务，数据存入项目的 `data/`（SQLite 和文件）。每批最多 10 份，单份不超过 50 MB，合计不超过 200 MB。Key 使用 Windows 凭据管理器保存，不可用时仅存于进程内存。**本地部署仍会由后端向所选 AI 端点发送任务文本**，支持 Chat Completions 和 Responses。

[产品与接口规格](./quiz-generator-spec.md) · [工作台验证](./docs/stage-b-verification.md) · [选材验证](./docs/public-material-scope-verification.md) · [任务恢复验证](./docs/public-recovery-verification.md) · [本地版验证](./VERIFICATION.md)

由 [Dawson](https://view.dawsondx.top/) 维护 · 公众号「Dawson聊AI提效」
