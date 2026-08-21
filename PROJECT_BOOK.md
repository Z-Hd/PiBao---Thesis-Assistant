# Thesis Assistant Project Book

> 本项目书是本系统的长期约束文件。后续产品、架构、Agent、数据模型、UI 和技术决策必须持续记录在这里，避免开发方向漂移。

## 1. Project Origin

本系统面向已经基本完成毕业设计的研究生。目标用户通常已经具备以下基础：

- 对毕业论文选题有清晰认知。
- 已经完成主要实验或工程实现。
- 已经拥有项目代码、实验结果、参考文献、已有草稿或导师反馈。
- 主要困难不在“从零开始科研”，而在把已有研究资产组织成结构完整、论证清楚、格式规范、引用可信的硕士毕业论文。

系统定位为本地优先的 Electron 桌面论文撰写助手，而不是自动科研系统。它帮助用户整理材料、搭建论文结构、生成可修改草稿、审查一致性，并辅助形成最终论文与答辩材料。

## 2. Product Boundaries

### In Scope

- 创建和维护本地论文项目空间。
- 导入或登记用户已有材料，包括代码、实验结果、参考文献、已有草稿、学校模板或导师要求。
- 基于已有材料生成论文画像、目录结构、章节目标和材料映射。
- 辅助生成分章 Markdown 草稿。
- 分析代码库并提炼系统设计、模块职责、关键实现和可写入论文的工程贡献。
- 分析实验结果并生成实验章节的解释、对比、图表需求和结论表达。
- 检查题目、摘要、贡献、方法、实验、结论之间的一致性。
- 记录 Agent 任务过程和用户确认状态，保证关键内容可追溯。

### Out of Scope for v1

- 自动替用户完成科研选题。
- 自动补做实验或伪造结果。
- 一键生成不可审阅的终稿。
- 云端多用户协作、账号体系、在线同步、支付系统。
- 复杂 Word 模板排版和学校最终格式完全适配。
- 将前端直接暴露给本地文件系统。

## 3. Target User Journey

1. 用户创建论文项目，填写题目、专业方向、学校要求和论文类型。
2. 用户导入或登记已有材料：代码目录、实验结果、参考文献、已有草稿、模板文件。
3. 系统生成论文画像：研究目标、技术路线、已有材料、可支撑贡献、缺口清单。
4. Thesis Architect Agent 生成目录结构和章节目标。
5. Code Reader、Experiment Analyst、Literature Alignment Agents 分别整理代码、实验、文献材料。
6. 系统生成材料到章节的映射表。
7. 用户选择章节，Writing Reviewer Agent 生成草稿并标记依据来源和待确认问题。
8. 系统生成一致性审查报告，提示引用缺失、材料不足、论证断裂和术语不一致。
9. 用户持续编辑、确认、重跑 Agent 任务，逐步形成论文草稿。

## 4. v1 MVP

v1 必须先完成一个可演示闭环：

- 项目创建与基本信息维护。
- 材料导入或登记。
- 论文画像生成。
- 论文目录生成。
- 材料到章节映射。
- 指定章节草稿生成。
- 一致性审查报告。
- Electron Renderer UI 展示上述过程和结果。

v1 的验收样例应来自一个真实或半真实的毕业设计项目，至少包含：

- 论文题目和研究方向。
- 一个代码仓库或代码目录。
- 一份实验结果文件。
- 若干参考文献或文献笔记。
- 一个章节要求或学校模板说明。

## 5. System Architecture

系统采用 Electron 桌面应用架构，Main 进程即后端：

```text
Electron Renderer Process
  React UI
  typed tRPC client
        |
Electron Preload
  secure IPC bridge
        |
tRPC over Electron IPC
        |
Electron Main Process
  tRPC router
  Application Services
    |-- Project Storage Service
    |-- Asset Inventory Service
    |-- Agent Task Service
    |-- Draft Service
    |-- Review Service
    |-- SQLite Index Service
    |-- PI Agent Adapter
        |
PI SDK / PI Agent Runtime
```

### Architecture Principles

- Renderer 只负责 UI，不直接访问本地文件系统、数据库或 PI SDK。
- Main 进程承担全部业务逻辑、本地数据库、文件系统访问和 PI SDK 调用；业务层通过 `piAgentService` 或等价适配层调用 PI。
- Renderer 与 Main 通过 tRPC over Electron IPC 通信；长任务进度通过 tRPC subscription 或等价 IPC event 流传递。
- 所有 Agent 输出必须写回项目空间，而不是只留在聊天上下文中。
- 用户确认过的事实、材料映射、章节草稿和审查报告必须持久化。
- 本项目从 v1 开始即为 Electron 桌面应用，不引入本地 HTTP server。

## 6. Technology Defaults

- Repository: 独立仓库，默认路径 `F:\Scott\Agent\thesis-assistant`。
- PI Base: 开发期使用相邻目录 `F:\Scott\Agent\pi` 作为本地 PI 基座。
- Runtime: Node.js `>=22.19.0`。
- Language: TypeScript。
- Renderer: React + Vite。
- Backend: Electron Main process。
- Agent Runtime: `@earendil-works/pi-coding-agent` SDK，通过本地路径依赖接入。
- Main/Renderer Contract: tRPC over Electron IPC。
- Storage v1: 本地文件目录，JSON + Markdown；中期引入 SQLite 作为索引与运行时状态层。
- Draft Format v1: Markdown。
- Desktop Runtime: Electron；Main 进程即后端。

## 7. PI Dependency Strategy

开发期使用本地路径依赖：

```json
{
  "dependencies": {
    "@earendil-works/pi-ai": "file:../pi/packages/ai",
    "@earendil-works/pi-agent-core": "file:../pi/packages/agent",
    "@earendil-works/pi-coding-agent": "file:../pi/packages/coding-agent",
    "@earendil-works/pi-tui": "file:../pi/packages/tui"
  }
}
```

项目内部必须封装 PI 调用边界：

- UI 不直接 import PI SDK。
- API route 不直接散落 PI SDK 调用。
- 统一由 Agent Adapter 或 Agent Service 创建 session、发送 prompt、监听事件和归档结果。
- 后续如果 PI SDK 切换为 npm 稳定版本，只修改依赖声明和适配层，不影响 UI 和业务服务。

## 8. Local Project Space

每个用户论文项目使用如下结构：

```text
.thesis/
  profile.json
  inventory.json
  chapter-map.json
  tasks.json
  review-report.md
draft/
  chapter-1-introduction.md
  chapter-2-related-work.md
  chapter-3-method.md
  chapter-4-system.md
  chapter-5-experiments.md
references/
  papers/
  notes/
experiments/
figures/
```

### Core Files

- `.thesis/profile.json`: 题目、专业、学校、导师要求、研究类型、论文状态。
- `.thesis/inventory.json`: 已导入或登记的材料清单。
- `.thesis/chapter-map.json`: 代码、实验、文献、草稿到章节的映射。
- `.thesis/tasks.json`: Agent 任务记录、状态、输入、输出路径、错误信息。
- `.thesis/review-report.md`: 一致性审查和风险提示。
- `draft/*.md`: 用户可编辑章节草稿。
- `references/`: 文献文件与文献卡片。
- `experiments/`: 实验结果、指标表、日志或截图说明。
- `figures/`: 图表产物和可复现脚本。

## 8.1 Storage Evolution Strategy

当前项目采用渐进式存储策略：

- JSON/Markdown 是 v1 初期的项目空间真源，用于快速固化领域模型，并保持用户可读、可备份、可版本管理。
- 用户可见资产继续以文件形式保存，包括章节草稿、参考文献、实验材料、图表和审查报告。
- SQLite 从 Milestone 3 或 Milestone 4 开始引入，作为索引、任务事件、材料映射、审查发现、引用链接、草稿版本和未来 RAG 元数据的结构化存储。
- 引入 SQLite 后，不应把用户可直接编辑的论文资产完全封闭进数据库；数据库负责查询、索引、历史和运行时状态。
- 后续如需向量检索，可在 SQLite 扩展、LanceDB、Chroma 或其他本地向量索引之间评估，但必须保持本地优先和可迁移原则。

目标结构：

```text
.thesis/
  profile.json
  thesis.db
  review-report.md
draft/
references/
experiments/
figures/
```
## 9. Main/Renderer Contract

Renderer 与 Main 之间通过 tRPC over Electron IPC 通信。Renderer 只调用 typed client，不直接访问 Node API、文件系统、数据库或 PI SDK。

v1 router 能力：

- `projects.create`: 创建论文项目。
- `projects.get`: 读取项目状态。
- `assets.register`: 登记或导入材料。
- `tasks.start`: 启动 Agent 工作流。
- `tasks.events`: 订阅任务进度。
- `outline.get`: 读取论文大纲。
- `drafts.save`: 保存章节草稿。
- `drafts.get`: 读取章节草稿。
- `review.get`: 读取审查报告。

Contract 设计必须遵守：

- 文件路径输入必须在 Main 进程校验和规范化。
- 任务接口只返回任务 ID，不阻塞等待长任务完成。
- Agent 中间状态通过 tRPC subscription 或等价 IPC event 流传给 Renderer。
- Agent 结果必须持久化到项目空间。
- Preload 只暴露最小安全桥接能力，不暴露任意 IPC send/invoke。

## 10. UI Information Architecture

### Project Home

展示论文题目、研究方向、材料数量、章节进度、最近 Agent 任务、主要缺口。

### Asset Center

用于导入或登记代码目录、实验结果、参考文献、已有草稿、模板说明。

### Outline View

展示章节树、每章目标、关联材料、写作状态和缺口。

### Writing Editor

左侧章节目录，中间 Markdown 编辑器，右侧显示 Agent 建议、引用依据、待确认问题和审查提示。

### Agent Workspace

展示 Agent 任务队列、运行状态、实时进度、输出摘要、失败原因和重跑入口。

### Review Report

展示一致性问题、引用缺失、材料不足、术语不统一、实验结论风险。

## 11. Agent Roles

### Thesis Architect Agent

负责论文画像、目录结构、章节目标、贡献表达和写作路线。

### Code Reader Agent

负责阅读代码库，提炼系统架构、模块职责、关键算法、工程实现和可写入论文的实现细节。

### Experiment Analyst Agent

负责分析实验结果，整理指标、对比、消融、图表需求和实验结论。

### Literature Alignment Agent

负责把已有参考文献和论文内容对齐，补充相关工作、方法依据和引用缺口。

### Writing Reviewer Agent

负责基于已确认材料生成章节草稿，并检查章节一致性、术语一致性和论证完整性。

## 12. Data Model Concepts

- Project: 一个论文项目，包含 profile、assets、chapters、tasks、drafts、reports。
- Asset: 用户已有材料，包括 code、experiment、reference、draft、template、note。
- Chapter: 论文章节，包含 title、goal、status、linkedAssets、draftPath。
- Material Mapping: 资产到章节和论点的映射关系。
- Agent Task: 一次 Agent 工作流执行，包含 type、status、input、events、outputs、errors。
- Draft: Markdown 章节草稿。
- Review Report: 一致性审查报告和风险清单。

## 13. Roadmap

### Milestone 0: Project Book and Repository Skeleton

- 创建独立仓库。
- 创建 `PROJECT_BOOK.md`、`README.md`、`package.json`、`src/`、`docs/`、`.gitignore`。
- 记录初始 Decision Log。

### Milestone 1: Local Project Storage

- 实现项目创建和本地项目空间初始化。
- 实现 profile、inventory、chapter map、draft 的读写。
- 添加项目存储单元测试。

### Milestone 2: Local Web UI Prototype

- 搭建 React + Vite UI。
- 实现项目首页、材料中心、论文大纲、章节编辑器基本布局。
- 使用 mock 数据跑通 UI smoke flow。

### Milestone 3: Electron Main, IPC Contract, and Task Events

- 实现 Electron Main 进程 tRPC router。
- 实现 Agent 任务记录和 tRPC over Electron IPC 进度事件流。
- 使用 mock Agent 服务验证 Main/Renderer contract 和任务流。

### Milestone 4: PI SDK Integration

- 封装 PI Agent Adapter。
- 实现 intake、outline、map-materials、draft-chapter、review-consistency 工作流。
- 测试使用 mock session，避免依赖真实付费模型。

### Milestone 5: Demonstration Loop

- 用一个真实毕业设计样例完成材料导入、目录生成、章节草稿和审查报告。
- 整理演示脚本和论文系统设计材料。

## 14. Risk Principles

- 引用真实性优先：不得生成伪造文献或无法追溯的引用。
- 用户确认优先：创新点、实验结论、关键贡献必须由用户确认。
- 隐私优先：v1 默认本地运行，不上传用户材料到自建云端服务。
- 可追溯优先：Agent 输出应记录输入、来源、时间和输出文件。
- 可恢复优先：长任务失败后应保留已完成事件和错误说明。
- 可替换优先：PI SDK 调用必须隔离在适配层。

## 15. Acceptance Criteria

- 独立仓库可单独安装、启动和测试。
- 本地路径依赖 PI SDK 的方式可在 `F:\Scott\Agent\thesis-assistant` 下工作。
- 项目存储测试覆盖创建项目、登记材料、保存草稿。
- API 测试覆盖项目创建、任务启动、SSE 事件订阅。
- Agent 服务使用 mock session 测试，不调用真实付费模型。
- UI smoke case 覆盖创建项目、添加材料、生成大纲、查看草稿。
- 项目书持续更新，并包含影响系统方向的全部关键决策。

## 16. Decision Log

### 2026-08-16: Use an Independent Repository

- Background: 系统要成为独立产品和毕业设计原型，而不是 PI CLI 插件或 PI monorepo 内部包。
- Decision: 建立独立仓库，默认位置为 `F:\Scott\Agent\thesis-assistant`。
- Reason: 独立仓库更适合产品化演示、毕业设计交付、独立 README 和后续部署。
- Impact: 需要通过路径依赖或 npm 包引用 PI SDK。
- Reversible: Yes. 后续可迁移为 monorepo workspace 或发布为独立 npm 项目。

### 2026-08-16: Use Local Path Dependency for PI SDK During Development

- Background: 当前本机已有 PI 源码，且后续可能需要理解或调整 PI 基座。
- Decision: 开发期通过 `file:../pi/packages/coding-agent` 依赖 PI SDK，并显式固定 `pi-ai`、`pi-agent-core`、`pi-tui` 为相邻本地路径依赖。
- Reason: 方便本地联调 PI SDK，同时避免一开始依赖发布版本；显式本地依赖可减少 npm 安装时误用 registry 版本的风险。
- Impact: 开发机需要保持 `pi` 和 `thesis-assistant` 目录相邻。
- Reversible: Yes. 后续可切换为 npm 版本。

### 2026-08-16: Build a Local-First Web App

- Background: 用户希望有独立 UI，而不是 CLI。
- Decision: v1 采用本地 Node 后端 + React Web UI。
- Reason: 本地 Web 适合快速原型、读取本机材料，并为桌面化保留路径。
- Impact: 前端必须通过本地 API 访问文件和 Agent 能力。
- Reversible: Superseded. 该决策已被 2026-08-16 的 Electron Main-as-Backend 决策取代；v1 直接按 Electron 桌面应用执行。

### 2026-08-16: Maintain a Single Project Book

- Background: 用户希望后续项目决策持续维护，避免开发偏移。
- Decision: 使用单一 `PROJECT_BOOK.md` 作为项目书和 Decision Log。
- Reason: 初期维护成本低，足够约束产品、架构和工程方向。
- Impact: 重大决策必须更新本文件。
- Reversible: Yes. 后续如协作复杂，可拆分 ADR。

### 2026-08-16: Implement Local Project Storage First

- Background: 后续 UI 和 Agent 工作流都需要稳定的论文项目空间作为状态基础。
- Decision: Milestone 1 先实现本地文件存储、领域类型和存储单元测试，不接真实模型和 UI。
- Reason: 先固化项目、材料、草稿、任务的读写边界，降低后续 Agent 输出无处落盘的风险。
- Impact: 后续 API、UI、Agent Adapter 都应复用 `LocalProjectStorage` 或其演进版本。
- Reversible: Partly. 文件格式可演进，但迁移时必须保护已有 `.thesis` 项目数据。
### 2026-08-16: Adopt File-First Storage with SQLite Evolution

- Background: Milestone 1 使用 JSON/Markdown 完成本地项目存储，但后续材料索引、任务事件、审查记录和检索能力会需要数据库。
- Decision: 采用文件优先、SQLite 演进的存储策略；文件系统保存用户可见资产，SQLite 在中期承载索引和运行时状态。
- Reason: JSON/Markdown 适合早期领域模型迭代和用户可读性，SQLite 适合后续结构化查询、任务恢复、历史记录和本地 RAG 元数据。
- Impact: 后续引入数据库时必须保留文件资产作为可迁移真源，不得把草稿、文献和实验材料完全封闭进数据库。
- Reversible: Partly. 可以更换索引数据库，但文件优先的项目空间原则应保持稳定。
### 2026-08-16: Use Electron Main-as-Backend with tRPC over IPC

- Background: 用户明确希望项目成为 Electron 桌面应用，而不是本地 Web 应用或 CLI；同时希望 Renderer 只负责 UI，Main 承担全部业务逻辑和本地数据库。
- Decision: v1 采用 Electron 桌面应用架构，Main 进程即后端，Renderer 通过 tRPC over Electron IPC 与 Main 通信，不引入本地 HTTP server。
- Reason: Electron IPC 更贴近桌面应用权限模型，避免占用本地端口、暴露 localhost API 和处理 CORS，同时保持类型安全的前后端契约。
- Impact: 后续实现应新增 `main`、`preload`、`renderer`、`trpc` 分层；Storage、SQLite、PI SDK 和 Agent Adapter 只能在 Main 进程侧运行。
- Reversible: Partly. 可抽象出 application services 供未来 HTTP 或其他外壳复用，但 v1 产品形态按 Electron 执行。
### 2026-08-16: Scaffold Electron tRPC Desktop Shell

- Background: 需要把 Electron + React + TypeScript、Main-as-backend、tRPC over Electron IPC 的架构约定变成可运行骨架。
- Decision: 使用 electron-vite 搭建 Main、Preload、Renderer 三进程结构；Main 侧装配 SQLite、Outbox、Project service 单例；Renderer 使用 @trpc/react-query 消费 snapshot/live hooks。
- Reason: 该结构直接匹配桌面应用目标，并把业务逻辑、数据库、PI SDK 留在 Main 进程，避免裸 IPC 和 HTTP server。
- Impact: 后续新业务域必须按 service + router + snapshot/live hook 的模式扩展。
- Reversible: Partly. 构建工具可替换，但 Main-as-backend 和 tRPC IPC contract 是 v1 架构约束。
### 2026-08-16: Implement Project Workspace Flow

- Background: Electron 骨架已具备 Main/Renderer/tRPC/SQLite/outbox 基础，但桌面应用还需要真实的项目选择、打开、详情和草稿闭环。
- Decision: 新增目录选择 dialog service、`projects.openExisting`、项目详情 snapshot/live 消费、草稿 save/get UI，并用 ProjectService 测试覆盖 registry、open existing、draft 和 asset 行为。
- Reason: 项目工作区是后续材料中心和 Agent 工作流的基础，先打通可用闭环能降低后续 UI 与业务服务对接风险。
- Impact: Renderer 仍只通过 tRPC 调 Main；项目路径选择由 Main 进程 dialog 负责，SQLite registry 负责项目列表索引。
- Reversible: Partly. UI 可迭代，但 project workspace flow 是后续能力入口。
### 2026-08-16: Pin Electron Runtime and Clear Node Mode Env

- Background: 本机环境设置了 `ELECTRON_RUN_AS_NODE=1`，会导致 Electron 以 Node 模式运行；Electron 43 与当前 `trpc-electron`/Electron API 解析组合不兼容。
- Decision: 开发期固定 Electron 35.x，并通过 `scripts/electron-vite.mjs` 在启动 electron-vite 前清理 `ELECTRON_RUN_AS_NODE`。
- Reason: 确保 Electron Main 进程能访问 `app`、`BrowserWindow`、`ipcMain` 等运行时 API，并保证桌面窗口可启动。
- Impact: `npm run dev/build/preview` 必须通过包装脚本进入 electron-vite，不能直接调用全局 electron-vite。
- Reversible: Yes. 后续升级 Electron 时需要重新验证 `trpc-electron`、Electron API 解析和 IPC 桥接行为。
### 2026-08-16: Implement Asset Center Flow

- Background: 项目工作区已能创建、打开、展示项目并保存草稿，后续 Agent 分析需要用户先登记代码、实验、文献、模板等材料。
- Decision: 新增 Asset Center，Main 提供文件/目录选择和 `assets.snapshot/live/register`，Renderer 提供材料登记表单和材料列表。
- Reason: 材料中心是 Code Reader、Experiment Analyst 和 Literature Alignment 等 Agent 的输入基础。
- Impact: Asset 域拥有独立 `assets:{projectId}` outbox bucket，同时继续向 project bucket 发送变更事件以刷新项目详情。
- Reversible: Partly. UI 可调整，但材料登记作为 Agent 输入入口应保持。
### 2026-08-16: Redesign Renderer as Desktop Workspace

- Background: 初版 Renderer 更像功能验证页，表单堆叠明显，不符合桌面论文工作台的长期产品体验。
- Decision: 将 UI 重构为左侧项目栏、顶部项目状态、中部指标卡、材料中心、项目概览和右侧草稿编辑器的桌面工作台布局，并引入 lucide 图标。
- Reason: 论文助手应优先支持扫描、比较和持续编辑，而不是营销式大横幅或临时表单页。
- Impact: 后续功能应延续当前信息架构，新增能力优先接入工作台区域，而不是继续堆叠整页表单。
- Reversible: Yes. 视觉细节可继续迭代，但桌面工作台方向保持。
### 2026-08-21: Add SQLite-backed Task Runtime Before PI SDK Integration

- Background: UI 已进入 Electron 形态，新建项目确认后需要真实后台任务流，而不是 Renderer 写死的看板占位。
- Decision: 在 Main 进程新增 SQLite `tasks` 表和 `TaskService`，通过 `tasks.snapshot` + `tasks.live` 暴露任务状态；新建项目后启动 mock intake 工作流。
- Reason: 先验证任务创建、状态推进、outbox 增量续传和 Renderer 看板消费链路，再接入 PI Agent SDK，可降低后续长任务和断线重放风险。
- Impact: 任务运行时状态以 SQLite 为准；用户可见论文资产仍保留在文件项目空间中。后续 PI Adapter 应接入 `TaskService`，不要绕过任务表或裸 IPC。
- Reversible: Partly. mock worker 可替换为真实 PI Agent workflow；任务表结构可迁移，但 snapshot/live contract 应保持稳定。
