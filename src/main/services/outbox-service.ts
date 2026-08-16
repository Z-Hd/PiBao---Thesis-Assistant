import { EventEmitter } from "node:events";
import type { AppDatabase } from "../db/app-database.js";

export interface EventBucket {
  kind: string;
  id: string;
}

export interface OutboxEvent<TPayload = unknown> {
  id: number;
  bucketKind: string;
  bucketId: string;
  bucketSeq: number;
  eventType: string;
  payload: TPayload;
  createdAt: Date;
}

interface OutboxRow {
  id: number;
  bucket_kind: string;
  bucket_id: string;
  bucket_seq: number;
  event_type: string;
  payload_json: string;
  created_at: string;
}

function bucketKey(bucket: EventBucket): string {
  return `${bucket.kind}:${bucket.id}`;
}

function mapRow(row: OutboxRow): OutboxEvent {
  return {
    id: row.id,
    bucketKind: row.bucket_kind,
    bucketId: row.bucket_id,
    bucketSeq: row.bucket_seq,
    eventType: row.event_type,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: new Date(row.created_at),
  };
}

export class OutboxService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly database: AppDatabase) {}

  append(bucket: EventBucket, eventType: string, payload: unknown): OutboxEvent {
    const now = new Date().toISOString();
    let event: OutboxEvent;
    this.database.db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.database.db
        .prepare("SELECT COALESCE(MAX(bucket_seq), 0) AS seq FROM event_outbox WHERE bucket_kind = ? AND bucket_id = ?")
        .get(bucket.kind, bucket.id) as { seq: number };
      const nextSeq = current.seq + 1;

      const result = this.database.db
        .prepare(
          "INSERT INTO event_outbox (bucket_kind, bucket_id, bucket_seq, event_type, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(bucket.kind, bucket.id, nextSeq, eventType, JSON.stringify(payload), now);

      event = {
        id: Number(result.lastInsertRowid),
        bucketKind: bucket.kind,
        bucketId: bucket.id,
        bucketSeq: nextSeq,
        eventType,
        payload,
        createdAt: new Date(now),
      };
      this.database.db.exec("COMMIT");
    } catch (error) {
      this.database.db.exec("ROLLBACK");
      throw error;
    }
    this.emitter.emit(bucketKey(bucket), event);
    return event;
  }

  latestSeq(bucket: EventBucket): number {
    const row = this.database.db
      .prepare("SELECT COALESCE(MAX(bucket_seq), 0) AS seq FROM event_outbox WHERE bucket_kind = ? AND bucket_id = ?")
      .get(bucket.kind, bucket.id) as { seq: number };
    return row.seq;
  }

  listAfter(bucket: EventBucket, afterSeq: number): OutboxEvent[] {
    const rows = this.database.db
      .prepare(
        "SELECT id, bucket_kind, bucket_id, bucket_seq, event_type, payload_json, created_at FROM event_outbox WHERE bucket_kind = ? AND bucket_id = ? AND bucket_seq > ? ORDER BY bucket_seq ASC",
      )
      .all(bucket.kind, bucket.id, afterSeq) as unknown as OutboxRow[];
    return rows.map(mapRow);
  }

  subscribe(bucket: EventBucket, listener: (event: OutboxEvent) => void): () => void {
    const key = bucketKey(bucket);
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }
}