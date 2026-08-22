import { EventEmitter } from "node:events";
import type { EventBucket, OutboxRepository } from "../repositories/outbox-repository.js";

// ============================================================================
// OutboxService：事件 outbox 的订阅分发层
// ----------------------------------------------------------------------------
// 持久化全部委托 OutboxRepository；本层只负责 EventEmitter 实时通知。
// ============================================================================

export type { EventBucket };

export interface OutboxEvent<TPayload = unknown> {
  id: string;
  bucketKind: string;
  bucketId: string;
  bucketSeq: number;
  kind: string;
  refId?: string;
  payload: TPayload;
  createdAt: Date;
}

function bucketKey(bucket: EventBucket): string {
  return `${bucket.kind}:${bucket.id}`;
}

export class OutboxService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly outbox: OutboxRepository) {}

  append(bucket: EventBucket, kind: string, payload: unknown, refId?: string): OutboxEvent {
    const row = this.outbox.append({
      bucket,
      kind,
      payload: payload as Record<string, unknown>,
      ...(refId !== undefined ? { refId } : {}),
    });

    const event: OutboxEvent = {
      id: row.id,
      bucketKind: row.bucketKind,
      bucketId: row.bucketId,
      bucketSeq: row.bucketSeq,
      kind: row.kind,
      ...(row.refId !== undefined ? { refId: row.refId } : {}),
      payload,
      createdAt: new Date(row.createdAt),
    };
    this.emitter.emit(bucketKey(bucket), event);
    return event;
  }

  latestSeq(bucket: EventBucket): number {
    return this.outbox.lastSeq(bucket);
  }

  listAfter(bucket: EventBucket, afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter(bucket, afterSeq).map((row) => ({
      id: row.id,
      bucketKind: row.bucketKind,
      bucketId: row.bucketId,
      bucketSeq: row.bucketSeq,
      kind: row.kind,
      ...(row.refId !== undefined ? { refId: row.refId } : {}),
      payload: row.payload,
      createdAt: new Date(row.createdAt),
    }));
  }

  subscribe(bucket: EventBucket, listener: (event: OutboxEvent) => void): () => void {
    const key = bucketKey(bucket);
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }
}
