import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readTableColumnNames, readTableIndexNames, runExplicitMigrations } from "./migrations.js";
import { schemaSql } from "./schema.js";

export interface AppDatabaseOptions {
  appDataPath: string;
}

const databaseFileName = "thesis-assistant.sqlite3";

export class AppDatabase {
  readonly path: string;
  readonly db: DatabaseSync;

  constructor(options: AppDatabaseOptions) {
    mkdirSync(options.appDataPath, { recursive: true });
    this.path = path.join(options.appDataPath, databaseFileName);
    this.db = openInitializedDatabase(this.path);
  }

  close(): void {
    this.db.close();
  }
}

function openInitializedDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  try {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    runExplicitMigrations(db);
    db.exec(schemaSql);
    assertCurrentSchema(db);
    return db;
  } catch (error) {
    closeDatabase(db);
    throw new Error("初始化本地数据库失败，本地数据已保留；请先执行显式 schema migration 后重试", {
      cause: error,
    });
  }
}

function closeDatabase(db: DatabaseSync): void {
  try {
    db.close();
  } catch {
    // 初始化失败时仍尽力释放连接，保留数据库文件供后续迁移或排查。
  }
}

interface SchemaExpectation {
  tableName: string;
  requiredColumns: string[];
  requiredIndexes?: string[];
}

const schemaExpectations: SchemaExpectation[] = [
  {
    tableName: "data_migrations",
    requiredColumns: ["id", "completed_at", "metadata_json"],
  },
  {
    tableName: "projects",
    requiredColumns: ["id", "title", "root_path", "created_at", "updated_at"],
  },
  {
    tableName: "tasks",
    requiredColumns: [
      "id",
      "project_id",
      "type",
      "title",
      "detail",
      "status",
      "input_json",
      "output_json",
      "error",
      "created_at",
      "updated_at",
    ],
    requiredIndexes: ["idx_tasks_project_status"],
  },
  {
    tableName: "agents",
    requiredColumns: [
      "id",
      "name",
      "role",
      "description",
      "source",
      "prompt_config_json",
      "input_contract_json",
      "output_contract_json",
      "enabled",
      "created_at",
      "updated_at",
    ],
  },
  {
    tableName: "executions",
    requiredColumns: [
      "id",
      "project_id",
      "agent_id",
      "status",
      "input_json",
      "output_json",
      "error",
      "started_at",
      "completed_at",
      "created_at",
      "updated_at",
    ],
    requiredIndexes: ["idx_executions_project_status"],
  },
  {
    tableName: "task_executions",
    requiredColumns: ["task_id", "execution_id"],
  },
  {
    tableName: "artifacts",
    requiredColumns: [
      "id",
      "project_id",
      "agent_id",
      "execution_id",
      "kind",
      "title",
      "content_ref_json",
      "source_refs_json",
      "chapter_ref",
      "status",
      "created_at",
      "updated_at",
    ],
    requiredIndexes: ["idx_artifacts_project_kind"],
  },
  {
    tableName: "user_inputs",
    requiredColumns: ["id", "project_id", "content", "status", "created_at", "updated_at"],
    requiredIndexes: ["idx_user_inputs_project"],
  },
  {
    tableName: "user_confirmations",
    requiredColumns: [
      "id",
      "project_id",
      "artifact_id",
      "subject",
      "question",
      "status",
      "note",
      "decided_at",
      "created_at",
      "updated_at",
    ],
    requiredIndexes: ["idx_user_confirmations_project"],
  },
  {
    tableName: "events",
    requiredColumns: ["id", "bucket_kind", "bucket_id", "bucket_seq", "kind", "ref_id", "payload_json", "created_at"],
    requiredIndexes: ["idx_events_bucket_seq", "idx_events_kind"],
  },
  {
    tableName: "runs",
    requiredColumns: [
      "id",
      "transcript_id",
      "provider",
      "provider_session_id",
      "status",
      "input_tokens",
      "output_tokens",
      "created_at",
      "updated_at",
    ],
    requiredIndexes: ["idx_runs_transcript"],
  },
  {
    tableName: "transcript_items",
    requiredColumns: ["id", "transcript_id", "run_id", "seq", "role", "type", "content_json", "status", "created_at"],
    requiredIndexes: ["idx_transcript_items_transcript_seq"],
  },
  {
    tableName: "runtime_events",
    requiredColumns: ["id", "transcript_id", "run_id", "seq", "type", "payload_json", "created_at"],
    requiredIndexes: ["idx_runtime_events_transcript_seq"],
  },
];

function assertCurrentSchema(db: DatabaseSync): void {
  for (const expectation of schemaExpectations) {
    const columns = readTableColumnNames(db, expectation.tableName);
    for (const column of expectation.requiredColumns) {
      if (!columns.has(column)) {
        throw new Error(`数据库表 ${expectation.tableName} 缺少列 ${column}`);
      }
    }

    const indexes = readTableIndexNames(db, expectation.tableName);
    for (const indexName of expectation.requiredIndexes ?? []) {
      if (!indexes.has(indexName)) {
        throw new Error(`数据库表 ${expectation.tableName} 缺少索引 ${indexName}`);
      }
    }
  }
}
