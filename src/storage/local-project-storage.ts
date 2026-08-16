import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  AgentTask,
  AgentTaskLog,
  AssetInventory,
  ChapterMap,
  CreateProjectProfileInput,
  ProjectSummary,
  RegisterAssetInput,
  ThesisAsset,
  ThesisProfile,
} from "../domain/index.js";

export interface CreateProjectInput {
  rootPath: string;
  profile: CreateProjectProfileInput;
}

export interface SaveDraftInput {
  chapterId: string;
  content: string;
}

export class StoragePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoragePathError";
  }
}

const thesisDir = ".thesis";
const profileFile = path.join(thesisDir, "profile.json");
const inventoryFile = path.join(thesisDir, "inventory.json");
const chapterMapFile = path.join(thesisDir, "chapter-map.json");
const tasksFile = path.join(thesisDir, "tasks.json");
const reviewReportFile = path.join(thesisDir, "review-report.md");

const projectDirectories = [
  thesisDir,
  "draft",
  path.join("references", "papers"),
  path.join("references", "notes"),
  "experiments",
  "figures",
] as const;

const defaultChapterMap: ChapterMap = {
  version: 1,
  chapters: [],
  mappings: [],
};

const defaultInventory: AssetInventory = {
  version: 1,
  assets: [],
};

const defaultTasks: AgentTaskLog = {
  version: 1,
  tasks: [],
};

function nowIso(): string {
  return new Date().toISOString();
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function ensureSafeSegment(value: string, label: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value)) {
    throw new StoragePathError(`${label} must be a safe slug containing only letters, numbers, underscores, or hyphens.`);
  }
}

function resolveInside(rootPath: string, relativePath: string): string {
  if (path.isAbsolute(relativePath)) {
    throw new StoragePathError(`Expected a project-relative path, received absolute path: ${relativePath}`);
  }

  const root = path.resolve(rootPath);
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    return resolved;
  }

  throw new StoragePathError(`Path escapes the thesis project root: ${relativePath}`);
}

async function readJsonFile<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function ensureJsonFile<T>(rootPath: string, relativePath: string, initialValue: T): Promise<void> {
  const filePath = resolveInside(rootPath, relativePath);
  try {
    await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await writeJsonFile(filePath, initialValue);
  }
}

async function ensureTextFile(rootPath: string, relativePath: string, initialValue: string): Promise<void> {
  const filePath = resolveInside(rootPath, relativePath);
  try {
    await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await writeFile(filePath, initialValue, "utf8");
  }
}

export class LocalProjectStorage {
  async createProject(input: CreateProjectInput): Promise<ProjectSummary> {
    const rootPath = path.resolve(input.rootPath);
    await mkdir(rootPath, { recursive: true });
    for (const directory of projectDirectories) {
      await mkdir(resolveInside(rootPath, directory), { recursive: true });
    }

    const profilePath = resolveInside(rootPath, profileFile);
    try {
      await readFile(profilePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const timestamp = nowIso();
      const profile: ThesisProfile = {
        id: createId("project"),
        title: input.profile.title,
        ...(input.profile.field !== undefined ? { field: input.profile.field } : {}),
        ...(input.profile.school !== undefined ? { school: input.profile.school } : {}),
        ...(input.profile.advisorRequirements !== undefined
          ? { advisorRequirements: input.profile.advisorRequirements }
          : {}),
        ...(input.profile.thesisType !== undefined ? { thesisType: input.profile.thesisType } : {}),
        status: "drafting",
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await writeJsonFile(profilePath, profile);
    }

    await ensureJsonFile(rootPath, inventoryFile, defaultInventory);
    await ensureJsonFile(rootPath, chapterMapFile, defaultChapterMap);
    await ensureJsonFile(rootPath, tasksFile, defaultTasks);
    await ensureTextFile(rootPath, reviewReportFile, "# Review Report\n\nNo review has been generated yet.\n");

    return this.readProject(rootPath);
  }

  async readProject(rootPath: string): Promise<ProjectSummary> {
    const root = path.resolve(rootPath);
    return {
      rootPath: root,
      profile: await this.readProfile(root),
      inventory: await this.readInventory(root),
      chapterMap: await this.readChapterMap(root),
      tasks: await this.readTasks(root),
    };
  }

  async readProfile(rootPath: string): Promise<ThesisProfile> {
    return readJsonFile(resolveInside(rootPath, profileFile));
  }

  async readInventory(rootPath: string): Promise<AssetInventory> {
    return readJsonFile(resolveInside(rootPath, inventoryFile));
  }

  async readChapterMap(rootPath: string): Promise<ChapterMap> {
    return readJsonFile(resolveInside(rootPath, chapterMapFile));
  }

  async readTasks(rootPath: string): Promise<AgentTaskLog> {
    return readJsonFile(resolveInside(rootPath, tasksFile));
  }

  async registerAsset(rootPath: string, input: RegisterAssetInput): Promise<ThesisAsset> {
    if (input.projectPath !== undefined) resolveInside(rootPath, input.projectPath);

    const inventory = await this.readInventory(rootPath);
    const timestamp = nowIso();
    const asset: ThesisAsset = {
      id: createId("asset"),
      type: input.type,
      title: input.title,
      ...(input.sourcePath !== undefined ? { sourcePath: input.sourcePath } : {}),
      ...(input.projectPath !== undefined ? { projectPath: input.projectPath } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      tags: input.tags ?? [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    inventory.assets.push(asset);
    await writeJsonFile(resolveInside(rootPath, inventoryFile), inventory);
    return asset;
  }

  async saveDraft(rootPath: string, input: SaveDraftInput): Promise<string> {
    ensureSafeSegment(input.chapterId, "chapterId");
    const relativePath = path.join("draft", `${input.chapterId}.md`);
    const filePath = resolveInside(rootPath, relativePath);
    await writeFile(filePath, input.content, "utf8");
    return relativePath.replaceAll(path.sep, "/");
  }

  async readDraft(rootPath: string, chapterId: string): Promise<string> {
    ensureSafeSegment(chapterId, "chapterId");
    return readFile(resolveInside(rootPath, path.join("draft", `${chapterId}.md`)), "utf8");
  }

  async appendTask(rootPath: string, task: Omit<AgentTask, "id" | "createdAt" | "updatedAt">): Promise<AgentTask> {
    const taskLog = await this.readTasks(rootPath);
    const timestamp = nowIso();
    const nextTask: AgentTask = {
      ...task,
      id: createId("task"),
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    taskLog.tasks.push(nextTask);
    await writeJsonFile(resolveInside(rootPath, tasksFile), taskLog);
    return nextTask;
  }
}