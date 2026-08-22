import type { AgentTaskStatus, AgentTaskType } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import { createId, numberValue, optionalString, parseJson, stringValue, toIso, type Row } from "../db/row-helpers.js";

// ============================================================================
// TaskRepository（表：tasks）
// ----------------------------------------------------------------------------
// 论文写作任务规划层的持久化。状态推进由 service 编排，这里只负责 SQL。
// ============================================================================

export interface TaskRow {
  id: string;
  projectId: string;
  type: AgentTaskType;
  title: string;
  detail: string;
  status: AgentTaskStatus;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InsertTaskInput {
  projectId: string;
  type: AgentTaskType;
  title: string;
  detail: string;
  status: AgentTaskStatus;
  input: Record<string, unknown>;
}

export class TaskRepository {
  constructor(private readonly database: AppDatabase) {}

  insertTask(input: InsertTaskInput): TaskRow {
    const now = Date.now();
    const id = createId("task");
    this.database.db
      .prepare(
        `INSERT INTO tasks (id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        now,
        now,
      );
    return this.getTask(input.projectId, id);
  }

  getTask(projectId: string, taskId: string): TaskRow {
    const row = this.database.db
      .prepare(
        `SELECT id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at
         FROM tasks WHERE project_id = ? AND id = ?`,
      )
      .get(projectId, taskId) as Row | undefined;
    if (row === undefined) throw new Error(`Task not found: ${taskId}`);
    return mapTaskRow(row);
  }

  listByProject(projectId: string): TaskRow[] {
    const rows = this.database.db
      .prepare(
        `SELECT id, project_id, type, title, detail, status, input_json, output_json, error, created_at, updated_at
         FROM tasks WHERE project_id = ? ORDER BY created_at ASC, rowid ASC`,
      )
      .all(projectId) as Row[];
    return rows.map(mapTaskRow);
  }

  updateStatus(
    projectId: string,
    taskId: string,
    status: AgentTaskStatus,
    output: Record<string, unknown> = {},
    error?: string,
  ): void {
    const result = this.database.db
      .prepare("UPDATE tasks SET status = ?, output_json = ?, error = ?, updated_at = ? WHERE project_id = ? AND id = ?")
      .run(status, JSON.stringify(output), error ?? null, Date.now(), projectId, taskId);
    if (result.changes === 0) throw new Error(`Task not found: ${taskId}`);
  }
}

function mapTaskRow(row: Row): TaskRow {
  const error = optionalString(row, "error");
  return {
    id: stringValue(row, "id"),
    projectId: stringValue(row, "project_id"),
    type: stringValue(row, "type") as AgentTaskType,
    title: stringValue(row, "title"),
    detail: stringValue(row, "detail"),
    status: stringValue(row, "status") as AgentTaskStatus,
    input: parseJson<Record<string, unknown>>(row.input_json, {}),
    output: parseJson<Record<string, unknown>>(row.output_json, {}),
    ...(error !== undefined ? { error } : {}),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
