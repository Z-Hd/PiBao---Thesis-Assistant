import type { AppDatabase } from "../db/app-database.js";
import { createId, numberValue, optionalString, parseJson, stringValue, toIso, type Row } from "../db/row-helpers.js";

// ============================================================================
// OutboxRepository（基建层，纯净）
// ----------------------------------------------------------------------------
// 事件 outbox 持久化（Transactional Outbox 模式）。一张 events 表，按
// (bucket_kind, bucket_id) 分桶；bucket_seq 在桶内单调递增。
//
// 事务边界：只有 append 使用 BEGIN IMMEDIATE；service 层不得在调用
// repository 前后自开事务。
// ============================================================================

export interface EventBucket {
  kind: string;
  id: string;
}

export interface OutboxAppendInput {
  bucket: EventBucket;
  kind: string;
  payload: Record<string, unknown>;
  refId?: string;
}

export interface OutboxRow {
  id: string;
  bucketKind: string;
  bucketId: string;
  bucketSeq: number;
  kind: string;
  refId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export class OutboxRepository {
  constructor(private readonly database: AppDatabase) {}

  /** 在指定桶追加一行；返回桶内单调递增的 bucketSeq。 */
  append(input: OutboxAppendInput): OutboxRow {
    const db = this.database.db;
    const id = createId("evt");
    const now = Date.now();
    let bucketSeq = 0;

    db.exec("BEGIN IMMEDIATE");
    try {
      bucketSeq = this.nextSeq(input.bucket.kind, input.bucket.id);
      db.prepare(
        `INSERT INTO events (id, bucket_kind, bucket_id, bucket_seq, kind, ref_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.bucket.kind,
        input.bucket.id,
        bucketSeq,
        input.kind,
        input.refId ?? null,
        JSON.stringify(input.payload),
        now,
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return {
      id,
      bucketKind: input.bucket.kind,
      bucketId: input.bucket.id,
      bucketSeq,
      kind: input.kind,
      ...(input.refId !== undefined ? { refId: input.refId } : {}),
      payload: input.payload,
      createdAt: toIso(now),
    };
  }

  listAfter(bucket: EventBucket, afterSeq: number): OutboxRow[] {
    const rows = this.database.db
      .prepare(
        `SELECT id, bucket_kind, bucket_id, bucket_seq, kind, ref_id, payload_json, created_at
         FROM events
         WHERE bucket_kind = ? AND bucket_id = ? AND bucket_seq > ?
         ORDER BY bucket_seq ASC`,
      )
      .all(bucket.kind, bucket.id, afterSeq) as Row[];
    return rows.map(mapOutboxRow);
  }

  lastSeq(bucket: EventBucket): number {
    const row = this.database.db
      .prepare("SELECT MAX(bucket_seq) AS seq FROM events WHERE bucket_kind = ? AND bucket_id = ?")
      .get(bucket.kind, bucket.id) as Row;
    return numberValue(row, "seq");
  }

  private nextSeq(bucketKind: string, bucketId: string): number {
    const row = this.database.db
      .prepare("SELECT COALESCE(MAX(bucket_seq), 0) AS seq FROM events WHERE bucket_kind = ? AND bucket_id = ?")
      .get(bucketKind, bucketId) as Row;
    return numberValue(row, "seq") + 1;
  }
}

function mapOutboxRow(row: Row): OutboxRow {
  const refId = optionalString(row, "ref_id");
  return {
    id: stringValue(row, "id"),
    bucketKind: stringValue(row, "bucket_kind"),
    bucketId: stringValue(row, "bucket_id"),
    bucketSeq: numberValue(row, "bucket_seq"),
    kind: stringValue(row, "kind"),
    ...(refId !== undefined ? { refId } : {}),
    payload: parseJson<Record<string, unknown>>(row.payload_json, {}),
    createdAt: toIso(numberValue(row, "created_at")),
  };
}
