import type { AgentTaskStatus, AgentTaskType } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import type { OutboxEvent } from "./outbox-service.js";
import { OutboxService } from "./outbox-service.js";
import type { ProjectService } from "./project-service.js";

export interface TaskItem {
  id: string;
  projectId: string;
  type: AgentTaskType;
  title: string;
  detail: string;
  status: AgentTaskStatus;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TasksSnapshot {
  bucket: { kind: "tasks"; id: string };
  cursor: number;
  items: TaskItem[];
}

export interface TaskServiceOptions {
  autoRunMock?: boolean;
  mockStepDelayMs?: number;
}

interface TaskRow {
  id: string;
  project_id: string;
  type: AgentTaskType;
  title: string;
  detail: string;
  status: AgentTaskStatus;
  input_json: string;
  output_json: string;
  error: string | null;
  created_at: string;
  updated_at: string;
}

interface IntakeTaskSeed {
  type: AgentTaskType;
  title: string;
  detail: string;
  input: Record<string, unknown>;
}

const intakeTaskSeeds: IntakeTaskSeed[] = [
  {
    type: "intake",
    title: "解析论文模板",
    detail: "提取章节、格式和交付要求",
    input: { domain: "template" },
  },
  {
    type: "map-materials",
    title: "阅读代码库",
    detail: "梳理模块、技术路线和实现证据",
    input: { domain: "code" },
  },
  {
    type: "outline",
    title: "生成论文画像",
    detail: "确认研究问题、贡献点和章节结构",
    input: { domain: "profile" },
  },
];

function nowIso(): string {
  return new Date().toISOString();
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function tasksBucket(projectId: string) {
  return { kind: "tasks", id: projectId };
}

function mapTaskRow(row: TaskRow): TaskItem {
  return {
    id: row.id,
    projectId: row.project_id,
    type: row.type,
    title: row.title,
    detail: row.detail,
    status: row.status,
    input: JSON.parse(row.input_json) as Record<string, unknown>,
    output: JSON.parse(row.output_json) as Record<string, unknown>,
    ...(row.error !== null ? { error: row.error } : {}),
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export class TaskService {
  private readonly autoRunMock: boolean;
  private readonly mockStepDelayMs: number;

  constructor(
    private readonly database: AppDatabase,
    private readonly outbox: OutboxService,
    private readonly projects: ProjectService,
    options: TaskServiceOptions = {},
  ) {
    this.autoRunMock = options.autoRunMock ?? true;
    this.mockStepDelayMs = options.mockStepDelayMs ?? 650;
  }

  async startProjectIntake(projectId: string): Promise<TaskItem[]> {
    const project = await this.projects.getProject(projectId);
    const existing = this.listTasks(projectId);
    const reusable = existing.filter((task) => task.type === "intake" || task.type === "map-materials" || task.type === "outline");
    if (reusable.length > 0) return reusable;

    const created = intakeTaskSeeds.map((seed, index) =>
      this.insertTask({
        projectId,
        type: seed.type,
        title: seed.title,
        detail: seed.detail,
        status: index === 0 ? "running" : "queued",
        input: {
          ...seed.input,
          projectTitle: project.profile.title,
          assetCount: project.inventory.assets.length,
        },
      }),
    );

    this.outbox.append(tasksBucket(projectId), "tasks.intake.started", {
      projectId,
      taskIds: created.map((task) => task.id),
    });

    if (this.autoRunMock) this.scheduleMockIntake(projectId, created.map((task) => task.id));
    return created;
  }

  tasksSnapshot(projectId: string): TasksSnapshot {
    return {
      bucket: { kind: "tasks", id: projectId },
      cursor: this.outbox.latestSeq(tasksBucket(projectId)),
      items: this.listTasks(projectId),
    };
  }

  tasksLive(projectId: string, afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter(tasksBucket(projectId), afterSeq);
  }

  onTasksEvent(projectId: string, listener: (event: OutboxEvent) => void): () => void {
    return this.outbox.subscribe(tasksBucket(projectId), listener);
  }

  listTasks(projectId: string): TaskItem[] {
    const rows = this.database.db
      .prepare(
        "SELECT id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at FROM tasks WHERE project_id = ? ORDER BY created_at ASC",
      )
      .all(projectId) as unknown as TaskRow[];
    return rows.map(mapTaskRow);
  }

  updateTaskStatus(
    projectId: string,
    taskId: string,
    status: AgentTaskStatus,
    output: Record<string, unknown> = {},
    error?: string,
  ): TaskItem {
    const timestamp = nowIso();
    const result = this.database.db
      .prepare("UPDATE tasks SET status = ?, output_json = ?, error = ?, updated_at = ? WHERE project_id = ? AND id = ?")
      .run(status, JSON.stringify(output), error ?? null, timestamp, projectId, taskId);
    if (result.changes === 0) throw new Error(`Task not found: ${taskId}`);

    const task = this.getTask(projectId, taskId);
    this.outbox.append(tasksBucket(projectId), "task.status.changed", {
      projectId,
      taskId,
      status,
      title: task.title,
    });
    return task;
  }

  private insertTask(input: {
    projectId: string;
    type: AgentTaskType;
    title: string;
    detail: string;
    status: AgentTaskStatus;
    input: Record<string, unknown>;
  }): TaskItem {
    const timestamp = nowIso();
    const id = createId("task");
    this.database.db
      .prepare(
        "INSERT INTO tasks (id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        input.projectId,
        input.type,
        input.title,
        input.detail,
        input.status,
        JSON.stringify(input.input),
        JSON.stringify({}),
        null,
        timestamp,
        timestamp,
      );

    const task = this.getTask(input.projectId, id);
    this.outbox.append(tasksBucket(input.projectId), "task.created", {
      projectId: input.projectId,
      taskId: id,
      status: input.status,
      title: input.title,
    });
    return task;
  }

  private getTask(projectId: string, taskId: string): TaskItem {
    const row = this.database.db
      .prepare(
        "SELECT id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at FROM tasks WHERE project_id = ? AND id = ?",
      )
      .get(projectId, taskId) as TaskRow | undefined;
    if (row === undefined) throw new Error(`Task not found: ${taskId}`);
    return mapTaskRow(row);
  }

  private scheduleMockIntake(projectId: string, taskIds: string[]): void {
    const steps: Array<() => void> = [
      () => this.updateTaskStatus(projectId, taskIds[0] ?? "", "completed", { summary: "已完成论文模板结构预解析" }),
      () => this.updateTaskStatus(projectId, taskIds[1] ?? "", "running"),
      () => this.updateTaskStatus(projectId, taskIds[1] ?? "", "completed", { summary: "已完成代码库初始阅读任务" }),
      () => this.updateTaskStatus(projectId, taskIds[2] ?? "", "running"),
      () => this.updateTaskStatus(projectId, taskIds[2] ?? "", "completed", { summary: "已生成论文画像准备任务" }),
    ];

    steps.forEach((step, index) => {
      const timer = setTimeout(() => {
        try {
          step();
        } catch (error) {
          this.outbox.append(tasksBucket(projectId), "tasks.intake.failed", {
            projectId,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }, this.mockStepDelayMs * (index + 1));
      timer.unref?.();
    });
  }
}
