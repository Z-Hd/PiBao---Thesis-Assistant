# Thesis Assistant

本仓库是一个本地优先的硕士毕业论文撰写助手原型，基于 PI Agent SDK 构建 Electron 桌面应用。

目标用户是已经基本完成毕业设计的研究生：他们已有选题、项目代码、实验结果和参考材料，但需要把这些研究资产组织成结构完整、论证清楚、引用可信的毕业论文。

## Relationship to PI

本项目不是 PI monorepo 的内部包，也不是 PI CLI 插件。PI 作为 Electron Main 进程侧的底层 Agent Runtime / SDK 基座使用。

开发期默认依赖相邻目录中的 PI 源码：

```json
{
  "@earendil-works/pi-ai": "file:../pi/packages/ai",
  "@earendil-works/pi-agent-core": "file:../pi/packages/agent",
  "@earendil-works/pi-coding-agent": "file:../pi/packages/coding-agent",
  "@earendil-works/pi-tui": "file:../pi/packages/tui"
}
```

应用代码必须通过内部 Agent Adapter 调用 PI SDK，避免 UI 或业务服务直接绑定 PI 类型。

## Current Status

当前阶段是项目初始化与项目书固化。第一交付物是 `PROJECT_BOOK.md`，它记录产品定位、技术路线、v1 范围、Agent 分工、数据模型、UI 架构和长期决策日志。

## Planned Development

1. 本地项目存储：创建论文项目、登记材料、保存草稿。
2. Web UI 原型：项目首页、材料中心、论文大纲、章节编辑器、Agent 工作台。
3. Electron Main + tRPC over IPC：项目、材料、草稿、任务和进度事件。
4. PI SDK 集成：封装 Agent Adapter 和论文写作工作流。
5. 演示闭环：材料导入、目录生成、章节草稿、一致性审查。

## Development

Requires Node.js `>=22.19.0`.

```powershell
npm install --ignore-scripts
npm run check
```

具体开发决策以 `PROJECT_BOOK.md` 为准。
