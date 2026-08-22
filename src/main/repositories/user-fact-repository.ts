import type {
  CreateConfirmationInput,
  UserConfirmation,
  UserConfirmationStatus,
  UserInput,
  UserInputStatus,
} from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import {
  createId,
  numberValue,
  optionalIso,
  optionalString,
  stringValue,
  toIso,
  type Row,
} from "../db/row-helpers.js";

// ============================================================================
// UserFactRepository（表：user_inputs + user_confirmations）
// ----------------------------------------------------------------------------
// 用户交互 Agent 收到的想法，以及关键内容（创新点、结论等）的用户确认门。
// 确认后才成为其他 Agent 可消费的事实。
// ============================================================================

export class UserFactRepository {
  constructor(private readonly database: AppDatabase) {}

  insertInput(projectId: string, content: string): UserInput {
    const now = Date.now();
    const id = createId("uinp");
    this.database.db
      .prepare("INSERT INTO user_inputs (id, project_id, content, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)")
      .run(id, projectId, content, now, now);
    return this.getInput(id);
  }

  getInput(inputId: string): UserInput {
    const row = this.database.db
      .prepare("SELECT id, project_id, content, status, created_at, updated_at FROM user_inputs WHERE id = ?")
      .get(inputId) as Row | undefined;
    if (row === undefined) throw new Error(`User input not found: ${inputId}`);
    return mapInputRow(row);
  }

  listInputs(projectId: string, options: { status?: UserInputStatus } = {}): UserInput[] {
    if (options.status !== undefined) {
      const rows = this.database.db
        .prepare(
          "SELECT id, project_id, content, status, created_at, updated_at FROM user_inputs WHERE project_id = ? AND status = ? ORDER BY created_at ASC",
        )
        .all(projectId, options.status) as Row[];
      return rows.map(mapInputRow);
    }
    const rows = this.database.db
      .prepare(
        "SELECT id, project_id, content, status, created_at, updated_at FROM user_inputs WHERE project_id = ? ORDER BY created_at ASC",
      )
      .all(projectId) as Row[];
    return rows.map(mapInputRow);
  }

  updateInputStatus(inputId: string, status: UserInputStatus): UserInput {
    const result = this.database.db
      .prepare("UPDATE user_inputs SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, Date.now(), inputId);
    if (result.changes === 0) throw new Error(`User input not found: ${inputId}`);
    return this.getInput(inputId);
  }

  insertConfirmation(input: CreateConfirmationInput): UserConfirmation {
    const now = Date.now();
    const id = createId("ucfm");
    this.database.db
      .prepare(
        `INSERT INTO user_confirmations (id, project_id, artifact_id, subject, question, status, note, decided_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      )
      .run(id, input.projectId, input.artifactId ?? null, input.subject, input.question, null, null, now, now);
    return this.getConfirmation(id);
  }

  getConfirmation(confirmationId: string): UserConfirmation {
    const row = this.database.db
      .prepare(
        "SELECT id, project_id, artifact_id, subject, question, status, note, decided_at, created_at, updated_at FROM user_confirmations WHERE id = ?",
      )
      .get(confirmationId) as Row | undefined;
    if (row === undefined) throw new Error(`User confirmation not found: ${confirmationId}`);
    return mapConfirmationRow(row);
  }

  listConfirmations(projectId: string, options: { status?: UserConfirmationStatus } = {}): UserConfirmation[] {
    if (options.status !== undefined) {
      const rows = this.database.db
        .prepare(
          `SELECT id, project_id, artifact_id, subject, question, status, note, decided_at, created_at, updated_at
           FROM user_confirmations WHERE project_id = ? AND status = ? ORDER BY created_at ASC`,
        )
        .all(projectId, options.status) as Row[];
      return rows.map(mapConfirmationRow);
    }
    const rows = this.database.db
      .prepare(
        `SELECT id, project_id, artifact_id, subject, question, status, note, decided_at, created_at, updated_at
         FROM user_confirmations WHERE project_id = ? ORDER BY created_at ASC`,
      )
      .all(projectId) as Row[];
    return rows.map(mapConfirmationRow);
  }

  decideConfirmation(
    confirmationId: string,
    status: Extract<UserConfirmationStatus, "confirmed" | "rejected">,
    note?: string,
  ): UserConfirmation {
    const now = Date.now();
    const result = this.database.db
      .prepare("UPDATE user_confirmations SET status = ?, note = ?, decided_at = ?, updated_at = ? WHERE id = ?")
      .run(status, note ?? null, now, now, confirmationId);
    if (result.changes === 0) throw new Error(`User confirmation not found: ${confirmationId}`);
    return this.getConfirmation(confirmationId);
  }
}

function mapInputRow(row: Row): UserInput {
  return {
    id: stringValue(row, "id"),
    projectId: stringValue(row, "project_id"),
    content: stringValue(row, "content"),
    status: stringValue(row, "status") as UserInputStatus,
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}

function mapConfirmationRow(row: Row): UserConfirmation {
  const artifactId = optionalString(row, "artifact_id");
  const note = optionalString(row, "note");
  const decidedAt = optionalIso(row.decided_at);
  return {
    id: stringValue(row, "id"),
    projectId: stringValue(row, "project_id"),
    ...(artifactId !== undefined ? { artifactId } : {}),
    subject: stringValue(row, "subject"),
    question: stringValue(row, "question"),
    status: stringValue(row, "status") as UserConfirmationStatus,
    ...(note !== undefined ? { note } : {}),
    ...(decidedAt !== undefined ? { decidedAt } : {}),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
