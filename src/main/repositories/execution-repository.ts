import type { AgentExecution, StartExecutionInput, TaskExecutionLink, UpdateExecutionInput } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import {
  createId,
  numberValue,
  optionalIso,
  optionalString,
  parseJson,
  stringValue,
  toIso,
  type Row,
} from "../db/row-helpers.js";

// ============================================================================
// ExecutionRepository（表：executions + task_executions 关系表）
// ----------------------------------------------------------------------------
// 一次 Agent 执行事实。agent_id 为引用列；Task ↔ Execution 归属走关系表。
// ============================================================================

const executionColumns = `id, project_id, agent_id, status, input_json, output_json, error, started_at, completed_at, created_at, updated_at`;

export class ExecutionRepository {
  constructor(private readonly database: AppDatabase) {}

  insert(input: StartExecutionInput): AgentExecution {
    const now = Date.now();
    const id = createId("exec");
    const status = input.status ?? "queued";
    this.database.db
      .prepare(
        `INSERT INTO executions (id, project_id, agent_id, status, input_json, output_json, error, started_at, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.agentId,
        status,
        JSON.stringify(input.input ?? {}),
        JSON.stringify({}),
        null,
        status === "running" ? now : null,
        null,
        now,
        now,
      );
    return this.get(id);
  }

  get(executionId: string): AgentExecution {
    const row = this.database.db.prepare(`SELECT ${executionColumns} FROM executions WHERE id = ?`).get(executionId) as
      | Row
      | undefined;
    if (row === undefined) throw new Error(`Execution not found: ${executionId}`);
    return mapExecutionRow(row);
  }

  listByProject(projectId: string): AgentExecution[] {
    const rows = this.database.db
      .prepare(`SELECT ${executionColumns} FROM executions WHERE project_id = ? ORDER BY created_at ASC`)
      .all(projectId) as Row[];
    return rows.map(mapExecutionRow);
  }

  update(executionId: string, input: UpdateExecutionInput): AgentExecution {
    const current = this.get(executionId);
    const now = Date.now();
    const nextStatus = input.status ?? current.status;
    const nextOutput = JSON.stringify(input.output ?? current.output);
    const nextError = input.error ?? current.error ?? null;
    const nextStartedAt = input.startedAt !== undefined ? new Date(input.startedAt).getTime() : current.startedAt !== undefined ? new Date(current.startedAt).getTime() : nextStatus === "running" ? now : null;
    const nextCompletedAt =
      input.completedAt !== undefined
        ? new Date(input.completedAt).getTime()
        : current.completedAt !== undefined
          ? new Date(current.completedAt).getTime()
          : nextStatus === "completed" || nextStatus === "failed"
            ? now
            : null;

    this.database.db
      .prepare(
        `UPDATE executions
         SET status = ?, output_json = ?, error = ?, started_at = ?, completed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextStatus, nextOutput, nextError, nextStartedAt, nextCompletedAt, now, executionId);
    return this.get(executionId);
  }

  linkTask(taskId: string, executionId: string): TaskExecutionLink {
    this.database.db
      .prepare("INSERT OR IGNORE INTO task_executions (task_id, execution_id) VALUES (?, ?)")
      .run(taskId, executionId);
    return { taskId, executionId };
  }

  listByTask(taskId: string): AgentExecution[] {
    const rows = this.database.db
      .prepare(
        `SELECT ${prefixColumns("e")}
         FROM executions e
         JOIN task_executions te ON te.execution_id = e.id
         WHERE te.task_id = ?
         ORDER BY e.created_at ASC`,
      )
      .all(taskId) as Row[];
    return rows.map(mapExecutionRow);
  }
}

function prefixColumns(alias: string): string {
  return executionColumns
    .split(", ")
    .map((column) => `${alias}.${column}`)
    .join(", ");
}

function mapExecutionRow(row: Row): AgentExecution {
  const error = optionalString(row, "error");
  const startedAt = optionalIso(row.started_at);
  const completedAt = optionalIso(row.completed_at);
  return {
    id: stringValue(row, "id"),
    projectId: stringValue(row, "project_id"),
    agentId: stringValue(row, "agent_id"),
    status: stringValue(row, "status") as AgentExecution["status"],
    input: parseJson<Record<string, unknown>>(row.input_json, {}),
    output: parseJson<Record<string, unknown>>(row.output_json, {}),
    ...(error !== undefined ? { error } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {}),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
