import type { StartRunInput, TranscriptItem, TranscriptRun, TranscriptRuntimeEvent } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import {
  createId,
  numberValue,
  optionalNumber,
  optionalString,
  parseJson,
  stringValue,
  toIso,
  type Row,
} from "../db/row-helpers.js";

// ============================================================================
// TranscriptRepository（表：runs / transcript_items / runtime_events）
// ----------------------------------------------------------------------------
// Agent-模型对话事实流。transcript_id 直接使用 owner 的 ID（execution.id），
// 按 transcript_id 分流。Milestone 4 由 PI Adapter 写入。
// ============================================================================

export interface AppendTranscriptItemInput {
  transcriptId: string;
  runId: string;
  seq: number;
  role: string;
  type: string;
  content?: Record<string, unknown>;
  status?: string;
}

export interface AppendRuntimeEventInput {
  transcriptId: string;
  runId: string;
  seq: number;
  type: string;
  payload?: Record<string, unknown>;
}

export class TranscriptRepository {
  constructor(private readonly database: AppDatabase) {}

  startRun(input: StartRunInput): TranscriptRun {
    const now = Date.now();
    const id = createId("run");
    this.database.db
      .prepare(
        `INSERT INTO runs (id, transcript_id, provider, provider_session_id, status, input_tokens, output_tokens, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.transcriptId,
        input.provider,
        input.providerSessionId ?? null,
        input.status ?? "queued",
        null,
        null,
        now,
        now,
      );
    return this.getRun(id);
  }

  getRun(runId: string): TranscriptRun {
    const row = this.database.db
      .prepare(
        "SELECT id, transcript_id, provider, provider_session_id, status, input_tokens, output_tokens, created_at, updated_at FROM runs WHERE id = ?",
      )
      .get(runId) as Row | undefined;
    if (row === undefined) throw new Error(`Run not found: ${runId}`);
    return mapRunRow(row);
  }

  updateRun(runId: string, input: { status?: string; inputTokens?: number; outputTokens?: number }): TranscriptRun {
    const current = this.getRun(runId);
    this.database.db
      .prepare("UPDATE runs SET status = ?, input_tokens = ?, output_tokens = ?, updated_at = ? WHERE id = ?")
      .run(
        input.status ?? current.status,
        input.inputTokens ?? current.inputTokens ?? null,
        input.outputTokens ?? current.outputTokens ?? null,
        Date.now(),
        runId,
      );
    return this.getRun(runId);
  }

  listRunsByTranscript(transcriptId: string): TranscriptRun[] {
    const rows = this.database.db
      .prepare(
        "SELECT id, transcript_id, provider, provider_session_id, status, input_tokens, output_tokens, created_at, updated_at FROM runs WHERE transcript_id = ? ORDER BY created_at ASC",
      )
      .all(transcriptId) as Row[];
    return rows.map(mapRunRow);
  }

  appendItems(items: AppendTranscriptItemInput[]): void {
    const statement = this.database.db.prepare(
      `INSERT INTO transcript_items (id, transcript_id, run_id, seq, role, type, content_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of items) {
      statement.run(
        createId("titem"),
        item.transcriptId,
        item.runId,
        item.seq,
        item.role,
        item.type,
        JSON.stringify(item.content ?? {}),
        item.status ?? "complete",
        Date.now(),
      );
    }
  }

  listItemsByTranscript(transcriptId: string): TranscriptItem[] {
    const rows = this.database.db
      .prepare(
        "SELECT id, transcript_id, run_id, seq, role, type, content_json, status, created_at FROM transcript_items WHERE transcript_id = ? ORDER BY seq ASC",
      )
      .all(transcriptId) as Row[];
    return rows.map(mapItemRow);
  }

  appendEvents(events: AppendRuntimeEventInput[]): void {
    const statement = this.database.db.prepare(
      "INSERT INTO runtime_events (id, transcript_id, run_id, seq, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const event of events) {
      statement.run(
        createId("revt"),
        event.transcriptId,
        event.runId,
        event.seq,
        event.type,
        JSON.stringify(event.payload ?? {}),
        Date.now(),
      );
    }
  }

  listEventsByTranscript(transcriptId: string): TranscriptRuntimeEvent[] {
    const rows = this.database.db
      .prepare("SELECT id, transcript_id, run_id, seq, type, payload_json, created_at FROM runtime_events WHERE transcript_id = ? ORDER BY seq ASC")
      .all(transcriptId) as Row[];
    return rows.map(mapRuntimeEventRow);
  }
}

function mapRunRow(row: Row): TranscriptRun {
  const providerSessionId = optionalString(row, "provider_session_id");
  const inputTokens = optionalNumber(row, "input_tokens");
  const outputTokens = optionalNumber(row, "output_tokens");
  return {
    id: stringValue(row, "id"),
    transcriptId: stringValue(row, "transcript_id"),
    provider: stringValue(row, "provider"),
    ...(providerSessionId !== undefined ? { providerSessionId } : {}),
    status: stringValue(row, "status"),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}

function mapItemRow(row: Row): TranscriptItem {
  return {
    id: stringValue(row, "id"),
    transcriptId: stringValue(row, "transcript_id"),
    runId: stringValue(row, "run_id"),
    seq: numberValue(row, "seq"),
    role: stringValue(row, "role"),
    type: stringValue(row, "type"),
    content: parseJson<Record<string, unknown>>(row.content_json, {}),
    status: stringValue(row, "status"),
    createdAt: toIso(numberValue(row, "created_at")),
  };
}

function mapRuntimeEventRow(row: Row): TranscriptRuntimeEvent {
  return {
    id: stringValue(row, "id"),
    transcriptId: stringValue(row, "transcript_id"),
    runId: stringValue(row, "run_id"),
    seq: numberValue(row, "seq"),
    type: stringValue(row, "type"),
    payload: parseJson<Record<string, unknown>>(row.payload_json, {}),
    createdAt: toIso(numberValue(row, "created_at")),
  };
}
