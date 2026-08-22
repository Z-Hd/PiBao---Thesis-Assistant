import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AppDatabase } from "../src/main/db/app-database.js";
import { hasCompletedMigration, readTableColumnNames, recordDataMigration } from "../src/main/db/migrations.js";

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-app-database-"));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe("AppDatabase", () => {
  it("initializes the full schema with all tables and key indexes", () => {
    const database = new AppDatabase({ appDataPath: tempRoot });
    try {
      const tables = database.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all()
        .map((row) => (row as { name: string }).name);

      for (const expected of [
        "data_migrations",
        "projects",
        "tasks",
        "agents",
        "executions",
        "task_executions",
        "artifacts",
        "user_inputs",
        "user_confirmations",
        "events",
        "runs",
        "transcript_items",
        "runtime_events",
      ]) {
        assert.ok(tables.includes(expected), `missing table ${expected}`);
      }

      const indexes = database.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all()
        .map((row) => (row as { name: string }).name);
      assert.ok(indexes.includes("idx_events_bucket_seq"));
      assert.ok(indexes.includes("idx_artifacts_project_kind"));
    } finally {
      database.close();
    }
  });

  it("uses INTEGER epoch timestamps and TEXT ids per tarot conventions", () => {
    const database = new AppDatabase({ appDataPath: tempRoot });
    try {
      const columns = readTableColumnNames(database.db, "events");
      assert.ok(columns.has("ref_id"));
      assert.ok(columns.has("bucket_seq"));

      database.db
        .prepare("INSERT INTO events (id, bucket_kind, bucket_id, bucket_seq, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run("evt_1", "tasks", "p1", 1, "task.created", "{}", Date.now());
      const row = database.db.prepare("SELECT created_at FROM events WHERE id = ?").get("evt_1") as { created_at: number };
      assert.equal(typeof row.created_at, "number");
    } finally {
      database.close();
    }
  });

  it("reopens the same database idempotently", () => {
    const first = new AppDatabase({ appDataPath: tempRoot });
    first.db.prepare("INSERT INTO agents (id, name, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "agent_1",
      "Deep Research Agent",
      "deep-research",
      Date.now(),
      Date.now(),
    );
    first.close();

    const second = new AppDatabase({ appDataPath: tempRoot });
    try {
      const row = second.db.prepare("SELECT name FROM agents WHERE id = ?").get("agent_1") as { name: string };
      assert.equal(row.name, "Deep Research Agent");
    } finally {
      second.close();
    }
  });

  it("aborts initialization on an incompatible schema and preserves the database file", async () => {
    const dbPath = path.join(tempRoot, "thesis-assistant.sqlite3");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec("CREATE TABLE projects (id TEXT PRIMARY KEY)");
    legacy.close();

    assert.throws(
      () => new AppDatabase({ appDataPath: tempRoot }),
      (error: Error) => {
        assert.match(error.message, /初始化本地数据库失败/);
        assert.ok(error.cause instanceof Error);
        assert.match(error.cause.message, /缺少列/);
        return true;
      },
    );
    await access(dbPath);

    const inspector = new DatabaseSync(dbPath);
    try {
      const columns = readTableColumnNames(inspector, "projects");
      assert.ok(columns.has("id"));
      assert.equal(columns.has("title"), false);
    } finally {
      inspector.close();
    }
  });

  it("records data migrations in the ledger exactly once", () => {
    const database = new AppDatabase({ appDataPath: tempRoot });
    try {
      assert.equal(hasCompletedMigration(database.db, "demo_migration_v1"), false);
      recordDataMigration(database.db, "demo_migration_v1", { rows: 3 });
      recordDataMigration(database.db, "demo_migration_v1", { rows: 9 });
      assert.equal(hasCompletedMigration(database.db, "demo_migration_v1"), true);

      const row = database.db.prepare("SELECT metadata_json FROM data_migrations WHERE id = ?").get("demo_migration_v1") as {
        metadata_json: string;
      };
      assert.deepEqual(JSON.parse(row.metadata_json), { rows: 3 });
    } finally {
      database.close();
    }
  });
});
