import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AppDatabase } from "../src/main/db/app-database.js";
import { OutboxRepository } from "../src/main/repositories/outbox-repository.js";
import { OutboxService } from "../src/main/services/outbox-service.js";

let tempRoot: string;
let database: AppDatabase;
let outbox: OutboxService;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-outbox-"));
  database = new AppDatabase({ appDataPath: tempRoot });
  outbox = new OutboxService(new OutboxRepository(database));
});

afterEach(async () => {
  database.close();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("OutboxService", () => {
  it("increments bucket_seq independently per bucket", () => {
    const first = outbox.append({ kind: "project", id: "a" }, "draft.saved", { chapterId: "chapter-1" });
    const second = outbox.append({ kind: "project", id: "a" }, "asset.registered", { assetId: "asset-1" });
    const otherBucket = outbox.append({ kind: "project", id: "b" }, "draft.saved", { chapterId: "chapter-1" });

    assert.equal(first.bucketSeq, 1);
    assert.equal(second.bucketSeq, 2);
    assert.equal(otherBucket.bucketSeq, 1);
    assert.equal(outbox.latestSeq({ kind: "project", id: "a" }), 2);
    assert.equal(outbox.latestSeq({ kind: "project", id: "b" }), 1);
  });

  it("replays events after a cursor in bucket order", () => {
    outbox.append({ kind: "projects", id: "all" }, "project.upserted", { id: "p1" });
    outbox.append({ kind: "projects", id: "all" }, "project.upserted", { id: "p2" });
    outbox.append({ kind: "projects", id: "all" }, "project.upserted", { id: "p3" });

    const replayed = outbox.listAfter({ kind: "projects", id: "all" }, 1);

    assert.deepEqual(
      replayed.map((event) => event.bucketSeq),
      [2, 3],
    );
    assert.deepEqual(
      replayed.map((event) => event.payload),
      [{ id: "p2" }, { id: "p3" }],
    );
  });

  it("notifies live subscribers for their bucket only", () => {
    const received: number[] = [];
    const unsubscribe = outbox.subscribe({ kind: "project", id: "a" }, (event) => {
      received.push(event.bucketSeq);
    });

    outbox.append({ kind: "project", id: "b" }, "ignored", {});
    outbox.append({ kind: "project", id: "a" }, "accepted", {});
    unsubscribe();
    outbox.append({ kind: "project", id: "a" }, "after-unsubscribe", {});

    assert.deepEqual(received, [1]);
  });
});