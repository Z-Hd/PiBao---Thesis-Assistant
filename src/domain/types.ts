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