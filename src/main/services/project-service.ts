import type { AgentTask, AssetInventory, ProjectSummary, RegisterAssetInput } from "../../domain/index.js";
import { LocalProjectStorage } from "../../storage/index.js";
import type { ProjectRegistryRepository } from "../repositories/project-registry-repository.js";
import type { OutboxEvent } from "./outbox-service.js";
import { OutboxService } from "./outbox-service.js";

export interface ProjectRegistryItem {
  id: string;
  title: string;
  rootPath: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectsSnapshot {
  bucket: { kind: "projects"; id: "all" };
  cursor: number;
  items: ProjectRegistryItem[];
}

export interface ProjectSnapshot {
  bucket: { kind: "project"; id: string };
  cursor: number;
  project: ProjectSummary;
}

export interface AssetsSnapshot {
  bucket: { kind: "assets"; id: string };
  cursor: number;
  inventory: AssetInventory;
}

interface ProjectRow {
  id: string;
  title: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
}

function mapProjectRow(row: ProjectRow): ProjectRegistryItem {
  return {
    id: row.id,
    title: row.title,
    rootPath: row.rootPath,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

export class ProjectService {
  private readonly storage = new LocalProjectStorage();

  constructor(
    private readonly registry: ProjectRegistryRepository,
    private readonly outbox: OutboxService,
  ) {}

  async createProject(input: { rootPath: string; title: string; field?: string; school?: string }): Promise<ProjectSummary> {
    const project = await this.storage.createProject({
      rootPath: input.rootPath,
      profile: {
        title: input.title,
        ...(input.field !== undefined ? { field: input.field } : {}),
        ...(input.school !== undefined ? { school: input.school } : {}),
      },
    });

    this.upsertProjectRegistry(project, "project.created");
    return project;
  }

  async openExistingProject(rootPath: string): Promise<ProjectSummary> {
    const project = await this.storage.readProject(rootPath);
    this.upsertProjectRegistry(project, "project.opened");
    return project;
  }

  async getProject(projectId: string): Promise<ProjectSummary> {
    const registryItem = this.getRegistryItem(projectId);
    return this.storage.readProject(registryItem.rootPath);
  }

  projectsSnapshot(): ProjectsSnapshot {
    return {
      bucket: { kind: "projects", id: "all" },
      cursor: this.outbox.latestSeq({ kind: "projects", id: "all" }),
      items: this.listProjects(),
    };
  }

  async projectSnapshot(projectId: string): Promise<ProjectSnapshot> {
    return {
      bucket: { kind: "project", id: projectId },
      cursor: this.outbox.latestSeq({ kind: "project", id: projectId }),
      project: await this.getProject(projectId),
    };
  }

  async assetsSnapshot(projectId: string): Promise<AssetsSnapshot> {
    const project = await this.getProject(projectId);
    return {
      bucket: { kind: "assets", id: projectId },
      cursor: this.outbox.latestSeq({ kind: "assets", id: projectId }),
      inventory: project.inventory,
    };
  }

  projectsLive(afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter({ kind: "projects", id: "all" }, afterSeq);
  }

  projectLive(projectId: string, afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter({ kind: "project", id: projectId }, afterSeq);
  }

  assetsLive(projectId: string, afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter({ kind: "assets", id: projectId }, afterSeq);
  }

  onProjectsEvent(listener: (event: OutboxEvent) => void): () => void {
    return this.outbox.subscribe({ kind: "projects", id: "all" }, listener);
  }

  onProjectEvent(projectId: string, listener: (event: OutboxEvent) => void): () => void {
    return this.outbox.subscribe({ kind: "project", id: projectId }, listener);
  }

  onAssetsEvent(projectId: string, listener: (event: OutboxEvent) => void): () => void {
    return this.outbox.subscribe({ kind: "assets", id: projectId }, listener);
  }

  async registerAsset(projectId: string, input: RegisterAssetInput) {
    const project = await this.getProject(projectId);
    const asset = await this.storage.registerAsset(project.rootPath, input);
    const payload = { assetId: asset.id, type: asset.type, title: asset.title };
    this.outbox.append({ kind: "assets", id: projectId }, "asset.registered", payload);
    this.outbox.append({ kind: "project", id: projectId }, "asset.registered", payload);
    return asset;
  }

  async saveDraft(projectId: string, input: { chapterId: string; content: string }): Promise<{ draftPath: string }> {
    const project = await this.getProject(projectId);
    const draftPath = await this.storage.saveDraft(project.rootPath, input);
    this.outbox.append({ kind: "project", id: projectId }, "draft.saved", {
      chapterId: input.chapterId,
      draftPath,
    });
    return { draftPath };
  }

  async getDraft(projectId: string, chapterId: string): Promise<{ content: string }> {
    const project = await this.getProject(projectId);
    return { content: await this.storage.readDraft(project.rootPath, chapterId) };
  }

  async appendTask(projectId: string, task: Omit<AgentTask, "id" | "createdAt" | "updatedAt">): Promise<AgentTask> {
    const project = await this.getProject(projectId);
    const nextTask = await this.storage.appendTask(project.rootPath, task);
    this.outbox.append({ kind: "project", id: projectId }, "task.appended", { taskId: nextTask.id, type: nextTask.type });
    return nextTask;
  }

  private upsertProjectRegistry(project: ProjectSummary, reason: "project.created" | "project.opened"): void {
    const timestamp = new Date().toISOString();
    this.registry.upsertProject({
      id: project.profile.id,
      title: project.profile.title,
      rootPath: project.rootPath,
      createdAt: project.profile.createdAt,
      updatedAt: timestamp,
    });

    this.outbox.append({ kind: "projects", id: "all" }, "project.upserted", {
      id: project.profile.id,
      title: project.profile.title,
      rootPath: project.rootPath,
      reason,
    });
    this.outbox.append({ kind: "project", id: project.profile.id }, "project.snapshot.changed", {
      id: project.profile.id,
      reason,
    });
  }

  private listProjects(): ProjectRegistryItem[] {
    return this.registry.listProjects().map(mapProjectRow);
  }

  private getRegistryItem(projectId: string): ProjectRegistryItem {
    return mapProjectRow(this.registry.getProject(projectId));
  }
}