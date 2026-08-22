export type ProjectStatus = "drafting" | "reviewing" | "ready";

export type AssetType = "code" | "experiment" | "reference" | "draft" | "template" | "note";

export type ChapterStatus = "planned" | "mapped" | "drafting" | "reviewing" | "complete";

export type AgentTaskType = "intake" | "outline" | "map-materials" | "draft-chapter" | "review-consistency";

export type AgentTaskStatus = "queued" | "running" | "completed" | "failed";

export interface ThesisProfile {
  id: string;
  title: string;
  field?: string;
  school?: string;
  advisorRequirements?: string;
  thesisType?: string;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectProfileInput {
  title: string;
  field?: string;
  school?: string;
  advisorRequirements?: string;
  thesisType?: string;
}

export interface ThesisAsset {
  id: string;
  type: AssetType;
  title: string;
  sourcePath?: string;
  projectPath?: string;
  notes?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RegisterAssetInput {
  type: AssetType;
  title: string;
  sourcePath?: string;
  projectPath?: string;
  notes?: string;
  tags?: string[];
}

export interface AssetInventory {
  version: 1;
  assets: ThesisAsset[];
}

export interface Chapter {
  id: string;
  title: string;
  goal: string;
  status: ChapterStatus;
  linkedAssetIds: string[];
  draftPath: string;
}

export interface MaterialMapping {
  id: string;
  assetId: string;
  chapterId: string;
  claim?: string;
  note?: string;
  createdAt: string;
}

export interface ChapterMap {
  version: 1;
  chapters: Chapter[];
  mappings: MaterialMapping[];
}

export interface AgentTaskEvent {
  at: string;
  message: string;
}

export interface AgentTask {
  id: string;
  type: AgentTaskType;
  status: AgentTaskStatus;
  input: Record<string, unknown>;
  events: AgentTaskEvent[];
  outputPaths: string[];
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentTaskLog {
  version: 1;
  tasks: AgentTask[];
}

export interface ProjectSummary {
  rootPath: string;
  profile: ThesisProfile;
  inventory: AssetInventory;
  chapterMap: ChapterMap;
  tasks: AgentTaskLog;
}

// ----------------------------------------------------------------------------
// 平权多 Agent 协作事实层：Agent 注册表 / 执行事实 / 产出物 / 用户事实
// ----------------------------------------------------------------------------

export type AgentSource = "builtin" | "user";

export interface AgentRecord {
  id: string;
  name: string;
  role: string;
  description?: string;
  source: AgentSource;
  promptConfig: Record<string, unknown>;
  inputContract: Record<string, unknown>;
  outputContract: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterAgentInput {
  name: string;
  role: string;
  description?: string;
  source?: AgentSource;
  promptConfig?: Record<string, unknown>;
  inputContract?: Record<string, unknown>;
  outputContract?: Record<string, unknown>;
}

export interface UpdateAgentInput {
  name?: string;
  role?: string;
  description?: string;
  promptConfig?: Record<string, unknown>;
  inputContract?: Record<string, unknown>;
  outputContract?: Record<string, unknown>;
}

export type AgentExecutionStatus = "queued" | "running" | "completed" | "failed";

export interface AgentExecution {
  id: string;
  projectId: string;
  agentId: string;
  status: AgentExecutionStatus;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StartExecutionInput {
  projectId: string;
  agentId: string;
  status?: AgentExecutionStatus;
  input?: Record<string, unknown>;
}

export interface UpdateExecutionInput {
  status?: AgentExecutionStatus;
  output?: Record<string, unknown>;
  error?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface TaskExecutionLink {
  taskId: string;
  executionId: string;
}

export type ArtifactStatus = "ready" | "consumed" | "superseded" | "rejected";

export interface Artifact {
  id: string;
  projectId: string;
  agentId: string;
  executionId?: string;
  kind: string;
  title: string;
  contentRef: Record<string, unknown>;
  sourceRefs: string[];
  chapterRef?: string;
  status: ArtifactStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateArtifactInput {
  projectId: string;
  agentId: string;
  executionId?: string;
  kind: string;
  title: string;
  contentRef?: Record<string, unknown>;
  sourceRefs?: string[];
  chapterRef?: string;
}

export type UserInputStatus = "pending" | "acknowledged" | "consumed";

export interface UserInput {
  id: string;
  projectId: string;
  content: string;
  status: UserInputStatus;
  createdAt: string;
  updatedAt: string;
}

export type UserConfirmationStatus = "pending" | "confirmed" | "rejected";

export interface UserConfirmation {
  id: string;
  projectId: string;
  artifactId?: string;
  subject: string;
  question: string;
  status: UserConfirmationStatus;
  note?: string;
  decidedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateConfirmationInput {
  projectId: string;
  artifactId?: string;
  subject: string;
  question: string;
}

// ----------------------------------------------------------------------------
// Agent-模型对话事实流：transcript_id 直接使用 owner 的 ID（execution.id）
// ----------------------------------------------------------------------------

export interface TranscriptRun {
  id: string;
  transcriptId: string;
  provider: string;
  providerSessionId?: string;
  status: string;
  inputTokens?: number;
  outputTokens?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StartRunInput {
  transcriptId: string;
  provider: string;
  providerSessionId?: string;
  status?: string;
}

export interface TranscriptItem {
  id: string;
  transcriptId: string;
  runId: string;
  seq: number;
  role: string;
  type: string;
  content: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface TranscriptRuntimeEvent {
  id: string;
  transcriptId: string;
  runId: string;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}