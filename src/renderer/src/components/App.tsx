import {
  ArrowUp,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  Code2,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  LayoutDashboard,
  Library,
  MessageSquarePlus,
  MoreHorizontal,
  Palette,
  Plus,
  Search,
  Settings,
  TerminalSquare,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { AgentExecutionStatus, AgentTaskStatus, ArtifactStatus, AssetType } from "../../../domain/index.js";
import { useAssetsDomain, useExecutionsDomain, useProjectDomain, useProjectsDomain, useTasksDomain } from "../hooks/use-project-domain.js";
import { trpc } from "../trpc.js";

type SetupAssetKey = "code" | "template" | "experiment" | "reference";

interface SetupAssetConfig {
  key: SetupAssetKey;
  assetType: AssetType;
  title: string;
  description: string;
  mode: "file" | "directory";
  required: boolean;
  icon: typeof Code2;
  accent: string;
  examples: string;
}

const setupAssets: SetupAssetConfig[] = [
  {
    key: "code",
    assetType: "code",
    title: "代码库",
    description: "选择毕业设计项目源码目录，用于系统设计、实现细节、模块说明和代码阅读 Agent。",
    mode: "directory",
    required: true,
    icon: Code2,
    accent: "blue",
    examples: "例如：前后端源码、训练脚本、算法实现",
  },
  {
    key: "template",
    assetType: "template",
    title: "论文模板",
    description: "选择学校模板、格式要求或已有论文结构，帮助生成符合要求的章节框架。",
    mode: "file",
    required: true,
    icon: FileText,
    accent: "ink",
    examples: "例如：Word 模板、写作规范、目录样例",
  },
  {
    key: "experiment",
    assetType: "experiment",
    title: "实验结果",
    description: "可选。导入指标表、日志、截图或结果文件；也可以后续在聊天中补充。",
    mode: "file",
    required: false,
    icon: FlaskConical,
    accent: "green",
    examples: "例如：CSV、Excel、评估报告、消融结果",
  },
  {
    key: "reference",
    assetType: "reference",
    title: "参考文献",
    description: "可选。导入自己的论文、参考论文或文献资料，后续可继续追加。",
    mode: "file",
    required: false,
    icon: Library,
    accent: "gold",
    examples: "例如：PDF、BibTeX、文献笔记、综述材料",
  },
];

const defaultTitle = "面向论文写作的多 Agent 系统设计与实现";

function formatProjectDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "刚刚";
  return date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

function compactPath(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 2) return path;
  return `.../${parts.slice(-2).join("/")}`;
}

export function App() {
  const utils = trpc.useUtils();
  const { projects, isLoading, error } = useProjectsDomain();
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>();
  const [isCreatingProject, setIsCreatingProject] = useState(projects.length === 0);
  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? projects[0];
  const { project } = useProjectDomain(isCreatingProject ? undefined : selectedProject?.id);
  const activeProjectId = isCreatingProject ? undefined : selectedProject?.id;
  const { assets } = useAssetsDomain(activeProjectId);
  const { tasks } = useTasksDomain(activeProjectId);

  const chooseRoot = trpc.projects.chooseRoot.useMutation();
  const chooseAssetPath = trpc.assets.choosePath.useMutation();
  const createProject = trpc.projects.create.useMutation();
  const registerAsset = trpc.assets.register.useMutation();
  const startIntake = trpc.tasks.startIntake.useMutation();

  const [title, setTitle] = useState(defaultTitle);
  const [rootPath, setRootPath] = useState("F:/Scott/Agent/thesis-demo-project");
  const [setupPaths, setSetupPaths] = useState<Record<SetupAssetKey, string>>({
    code: "",
    template: "",
    experiment: "",
    reference: "",
  });
  const [setupError, setSetupError] = useState<string | undefined>();
  const [chatInput, setChatInput] = useState("");

  const missingRequired = useMemo(
    () => setupAssets.filter((asset) => asset.required && setupPaths[asset.key].trim().length === 0),
    [setupPaths],
  );
  const selectedCount = useMemo(
    () => setupAssets.filter((asset) => setupPaths[asset.key].trim().length > 0).length,
    [setupPaths],
  );

  useEffect(() => {
    if (projects.length === 0) {
      setIsCreatingProject(true);
      return;
    }
    if (selectedProject !== undefined && selectedProjectId === undefined) setSelectedProjectId(selectedProject.id);
  }, [projects.length, selectedProject, selectedProjectId]);

  async function selectProjectRoot(): Promise<void> {
    const result = await chooseRoot.mutateAsync();
    if (!result.canceled && result.path !== undefined) setRootPath(result.path);
  }

  async function selectSetupAsset(asset: SetupAssetConfig): Promise<void> {
    const result = await chooseAssetPath.mutateAsync({ mode: asset.mode, title: `选择${asset.title}` });
    if (!result.canceled && result.path !== undefined) {
      setSetupPaths((current) => ({ ...current, [asset.key]: result.path ?? "" }));
    }
  }

  async function confirmCreateProject(): Promise<void> {
    setSetupError(undefined);
    if (title.trim().length === 0) {
      setSetupError("请先填写论文题目。");
      return;
    }
    if (rootPath.trim().length === 0) {
      setSetupError("请先选择本地项目目录。");
      return;
    }
    if (missingRequired.length > 0) {
      setSetupError(`请先选择${missingRequired.map((asset) => asset.title).join("、")}。`);
      return;
    }

    const created = await createProject.mutateAsync({ title, rootPath });
    for (const asset of setupAssets) {
      const sourcePath = setupPaths[asset.key].trim();
      if (sourcePath.length === 0) continue;
      await registerAsset.mutateAsync({
        projectId: created.profile.id,
        type: asset.assetType,
        title: asset.title,
        sourcePath,
        tags: [asset.key, asset.required ? "required" : "optional"],
      });
    }

    await startIntake.mutateAsync({ projectId: created.profile.id });

    setSelectedProjectId(created.profile.id);
    setIsCreatingProject(false);
    void utils.projects.snapshot.invalidate();
    void utils.assets.snapshot.invalidate({ projectId: created.profile.id });
    void utils.project.snapshot.invalidate({ projectId: created.profile.id });
  }

  return (
    <main className="app-layout">
      <aside className="project-sidebar">

        <button type="button" className={isCreatingProject ? "new-project-button active" : "new-project-button"} onClick={() => setIsCreatingProject(true)}>
          <MessageSquarePlus size={18} />
          新建项目
        </button>

        <button type="button" className="search-button">
          <Search size={18} />
          搜索项目
        </button>

        <section className="project-section">
          <div className="section-caption">项目</div>
          {isLoading ? <p className="sidebar-note">正在读取项目...</p> : null}
          {error ? <p className="sidebar-error">{error.message}</p> : null}
          <div className="project-folder-row">
            <Folder size={16} />
            <span>本地论文项目</span>
          </div>
          <div className="conversation-list">
            {projects.map((item) => (
              <button
                key={item.id}
                type="button"
                className={!isCreatingProject && item.id === selectedProject?.id ? "conversation-item active" : "conversation-item"}
                onClick={() => {
                  setSelectedProjectId(item.id);
                  setIsCreatingProject(false);
                }}
              >
                <span>{item.title}</span>
                <small>{formatProjectDate(item.updatedAt)}</small>
              </button>
            ))}
            {projects.length === 0 && !isLoading ? <p className="sidebar-note">暂无项目。先从“新建项目”开始。</p> : null}
          </div>
        </section>

        <button type="button" className="settings-button">
          <Settings size={18} />
          设置
        </button>
      </aside>

      {isCreatingProject ? (
        <ProjectCreationView
          title={title}
          rootPath={rootPath}
          setupPaths={setupPaths}
          selectedCount={selectedCount}
          setupError={setupError}
          isBusy={createProject.isPending || registerAsset.isPending || startIntake.isPending}
          onTitleChange={setTitle}
          onChooseRoot={() => void selectProjectRoot()}
          onChooseAsset={(asset) => void selectSetupAsset(asset)}
          onConfirm={() => void confirmCreateProject()}
        />
      ) : (
        <WorkspaceView
          projectId={activeProjectId}
          projectTitle={project?.profile.title ?? selectedProject?.title ?? "新建项目"}
          rootPath={project?.rootPath ?? selectedProject?.rootPath}
          assetsCount={assets.length}
          tasks={tasks}
          chatInput={chatInput}
          onChatInputChange={setChatInput}
        />
      )}
    </main>
  );
}

interface ProjectCreationViewProps {
  title: string;
  rootPath: string;
  setupPaths: Record<SetupAssetKey, string>;
  selectedCount: number;
  setupError: string | undefined;
  isBusy: boolean;
  onTitleChange: (title: string) => void;
  onChooseRoot: () => void;
  onChooseAsset: (asset: SetupAssetConfig) => void;
  onConfirm: () => void;
}

function ProjectCreationView(props: ProjectCreationViewProps) {
  return (
    <section className="creation-surface">
      <div className="creation-stage">

        <section className="material-grid" aria-label="项目材料">
          {setupAssets.map((asset) => {
            const Icon = asset.icon;
            const selectedPath = props.setupPaths[asset.key];
            return (
              <button
                key={asset.key}
                type="button"
                className={selectedPath ? `material-card selected ${asset.accent}` : `material-card ${asset.accent}`}
                onClick={() => props.onChooseAsset(asset)}
              >
                <div className="material-card-top">
                  <span className="material-icon"><Icon size={25} /></span>
                  <span className="material-badge">{asset.required ? "必需" : "可后补"}</span>
                </div>
                <strong>{asset.title}</strong>
                <p>{asset.description}</p>
                <small>{asset.examples}</small>
                <footer>
                  {selectedPath ? (
                    <>
                      <CheckCircle2 size={16} />
                      <span>{compactPath(selectedPath)}</span>
                    </>
                  ) : (
                    <>
                      <Plus size={16} />
                      <span>选择{asset.mode === "directory" ? "目录" : "文件"}</span>
                    </>
                  )}
                </footer>
              </button>
            );
          })}
        </section>

        <footer className="creation-footer">
          <div className="project-basics compact">
            <label>
              <span>论文题目</span>
              <input value={props.title} onChange={(event) => props.onTitleChange(event.target.value)} />
            </label>
            <label>
              <span>本地项目目录</span>
              <div className="path-control">
                <input value={props.rootPath} readOnly />
                <button type="button" onClick={props.onChooseRoot} title="选择项目目录">
                  <FolderOpen size={18} />
                </button>
              </div>
            </label>
          </div>
          <div className="creation-status">
            <strong>{props.selectedCount}/4</strong>
            {props.setupError ? <p>{props.setupError}</p> : <span>材料</span>}
          </div>
          <button type="button" className="confirm-create" onClick={props.onConfirm} disabled={props.isBusy} title="确认创建并开始处理" aria-label="确认创建并开始处理">
            {props.isBusy ? <MoreHorizontal size={18} /> : <ArrowUp size={18} />}
          </button>
        </footer>
      </div>
    </section>
  );
}

interface WorkspaceTaskItem {
  id: string;
  title: string;
  detail: string;
  status: AgentTaskStatus;
}

interface WorkspaceViewProps {
  projectId: string | undefined;
  projectTitle: string;
  rootPath: string | undefined;
  assetsCount: number;
  tasks: WorkspaceTaskItem[];
  chatInput: string;
  onChatInputChange: (value: string) => void;
}

type WorkspaceTab = "board" | "agents";

const taskColumns: Array<{ title: string; statuses: AgentTaskStatus[] }> = [
  { title: "待执行", statuses: ["queued"] },
  { title: "进行中", statuses: ["running"] },
  { title: "已完成", statuses: ["completed"] },
];

function WorkspaceView(props: WorkspaceViewProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("board");

  return (
    <>
      <section className="chat-surface">
        <header className="topbar">
          <div>
            <h1>{props.projectTitle}</h1>
            <span>{props.rootPath ?? "本地论文项目"}</span>
          </div>
          <MoreHorizontal size={20} />
        </header>

        <div className="chat-empty-state">
          <BookOpenText size={32} />
          <h2>项目已创建，正在准备写作上下文</h2>
          <p>你可以直接提出下一步要求，例如生成论文目录、解释代码架构、整理实验章节，或者补充参考文献和实验结果。</p>
        </div>

        <div className="chat-composer">
          <textarea value={props.chatInput} onChange={(event) => props.onChatInputChange(event.target.value)} placeholder="描述需求，输入 @ 引用工作项、任务或文件..." />
          <div className="composer-footer">
            <button type="button" className="composer-plus" title="添加材料">
              <Plus size={18} />
            </button>
            <button type="button" className="model-selector">
              Qwen3.8-Max
              <ChevronDown size={15} />
            </button>
            <button type="button" className="send-button" title="发送">
              <ArrowUp size={18} />
            </button>
          </div>
        </div>

        <footer className="chat-footer">
          <span>
            <Folder size={16} />
            {props.rootPath ? compactPath(props.rootPath) : "未选择项目"}
          </span>
          <span>
            <Library size={16} />
            已登记 {props.assetsCount} 项材料
          </span>
        </footer>
      </section>

      <aside className="workbench-surface">
        <nav className="workbench-tabs" aria-label="工作区">
          <button type="button" className={activeTab === "board" ? "active" : undefined} onClick={() => setActiveTab("board")}>
            <LayoutDashboard size={19} />
            看板
          </button>
          <button type="button" className={activeTab === "agents" ? "active" : undefined} onClick={() => setActiveTab("agents")}>
            <Users size={19} />
            Agent 协作
          </button>
          <button type="button">
            <FolderOpen size={19} />
            文件
          </button>
          <button type="button">
            <Palette size={19} />
            视觉
          </button>
        </nav>

        {activeTab === "agents" ? <AgentCollaborationView projectId={props.projectId} /> : (
        <section className="task-board">
          <header className="task-board-header">
            <h2>任务 <span>{props.tasks.length}</span></h2>
            <MoreHorizontal size={18} />
          </header>
          <div className="task-columns">
            {taskColumns.map((column) => {
              const columnTasks = props.tasks.filter((task) => column.statuses.includes(task.status));
              return (
                <section key={column.title} className="task-column">
                  <header>
                    <div>
                      <span className="status-dot" />
                      <strong>{column.title}</strong>
                      <small>{columnTasks.length}</small>
                    </div>
                    <Plus size={17} />
                  </header>
                  <div className="task-stack">
                    {columnTasks.length > 0 ? (
                      columnTasks.map((task) => (
                        <article key={task.id} className="task-card">
                          <TerminalSquare size={17} />
                          <div>
                            <strong>{task.title}</strong>
                            <p>{task.detail}</p>
                          </div>
                        </article>
                      ))
                    ) : (
                      <div className="empty-column">暂无任务</div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </section>
        )}
      </aside>
    </>
  );
}

const executionStatusText: Record<AgentExecutionStatus, string> = {
  queued: "排队中",
  running: "执行中",
  completed: "已完成",
  failed: "已失败",
};

const artifactStatusText: Record<ArtifactStatus, string> = {
  ready: "待消费",
  consumed: "已消费",
  superseded: "已被替代",
  rejected: "已拒绝",
};

function formatClock(iso: string | undefined): string {
  if (iso === undefined) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

function AgentCollaborationView({ projectId }: { projectId: string | undefined }) {
  const utils = trpc.useUtils();
  const { executions } = useExecutionsDomain(projectId);
  const agentsQuery = trpc.agents.list.useQuery({ includeDisabled: true }, { enabled: projectId !== undefined });
  const artifactsQuery = trpc.executions.artifacts.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });
  const confirmationsQuery = trpc.executions.pendingConfirmations.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });

  const startExecution = trpc.executions.start.useMutation();
  const toggleAgent = trpc.agents.toggle.useMutation();
  const decideConfirmation = trpc.executions.decideConfirmation.useMutation();

  const agents = agentsQuery.data ?? [];
  const enabledAgents = agents.filter((agent) => agent.enabled);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const agentNameById = useMemo(() => new Map(agents.map((agent) => [agent.id, agent.name])), [agents]);

  if (projectId === undefined) {
    return <section className="collab-panel"><div className="empty-column">请先选择项目</div></section>;
  }

  async function runAgent(): Promise<void> {
    if (projectId === undefined || selectedAgentId.length === 0) return;
    await startExecution.mutateAsync({ projectId, agentId: selectedAgentId });
  }

  async function decide(confirmationId: string, decision: "confirmed" | "rejected"): Promise<void> {
    await decideConfirmation.mutateAsync({ confirmationId, decision });
    if (projectId !== undefined) void utils.executions.pendingConfirmations.invalidate({ projectId });
  }

  return (
    <section className="collab-panel">
      <header className="task-board-header">
        <h2>Agent 注册表 <span>{agents.length}</span></h2>
      </header>
      <div className="collab-section">
        {agents.map((agent) => (
          <article key={agent.id} className="collab-row">
            <div className="collab-row-main">
              <strong>{agent.name}</strong>
              <small>{agent.role}</small>
              {agent.source === "builtin" ? <span className="collab-badge">内置</span> : null}
            </div>
            <button
              type="button"
              className="collab-toggle"
              onClick={() => void toggleAgent.mutateAsync({ agentId: agent.id }).then(() => void agentsQuery.refetch())}
            >
              {agent.enabled ? "停用" : "启用"}
            </button>
          </article>
        ))}
        {agents.length === 0 ? <div className="empty-column">暂无已注册 Agent</div> : null}
      </div>

      <header className="task-board-header">
        <h2>执行时间线 <span>{executions.length}</span></h2>
        <div className="collab-run">
          <select value={selectedAgentId} onChange={(event) => setSelectedAgentId(event.target.value)} aria-label="选择 Agent">
            <option value="">选择 Agent…</option>
            {enabledAgents.map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.name}</option>
            ))}
          </select>
          <button type="button" onClick={() => void runAgent()} disabled={selectedAgentId.length === 0 || startExecution.isPending}>
            发起执行
          </button>
        </div>
      </header>
      <div className="collab-section">
        {executions.length > 0 ? (
          executions.map((execution) => (
            <article key={execution.id} className="collab-row">
              <div className="collab-row-main">
                <strong>{agentNameById.get(execution.agentId) ?? execution.agentId}</strong>
                <small>{formatClock(execution.startedAt ?? execution.createdAt)} → {formatClock(execution.completedAt)}</small>
              </div>
              <span className={`collab-badge status-${execution.status}`}>{executionStatusText[execution.status]}</span>
            </article>
          ))
        ) : (
          <div className="empty-column">暂无执行记录，选择 Agent 后点“发起执行”</div>
        )}
      </div>

      <header className="task-board-header">
        <h2>产出物 <span>{artifactsQuery.data?.length ?? 0}</span></h2>
      </header>
      <div className="collab-section">
        {artifactsQuery.data?.map((artifact) => (
          <article key={artifact.id} className="collab-row">
            <div className="collab-row-main">
              <strong>{artifact.title}</strong>
              <small>{artifact.kind} · 溯源 {artifact.sourceRefs.length} 项</small>
            </div>
            <span className="collab-badge">{artifactStatusText[artifact.status]}</span>
          </article>
        )) ?? null}
        {artifactsQuery.data?.length === 0 ? <div className="empty-column">暂无产出物</div> : null}
      </div>

      <header className="task-board-header">
        <h2>待确认 <span>{confirmationsQuery.data?.length ?? 0}</span></h2>
      </header>
      <div className="collab-section">
        {confirmationsQuery.data?.map((confirmation) => (
          <article key={confirmation.id} className="collab-row collab-confirmation">
            <div className="collab-row-main">
              <strong>{confirmation.subject}</strong>
              <small>{confirmation.question}</small>
            </div>
            <div className="collab-actions">
              <button type="button" className="collab-confirm" onClick={() => void decide(confirmation.id, "confirmed")}>确认</button>
              <button type="button" className="collab-toggle" onClick={() => void decide(confirmation.id, "rejected")}>拒绝</button>
            </div>
          </article>
        )) ?? null}
        {confirmationsQuery.data?.length === 0 ? <div className="empty-column">暂无待确认内容</div> : null}
      </div>
    </section>
  );
}
