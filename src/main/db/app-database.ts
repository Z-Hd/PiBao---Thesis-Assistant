import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface AppDatabaseOptions {
  appDataPath: string;
}

export class AppDatabase {
  readonly path: string;
  readonly db: DatabaseSync;

  constructor(options: AppDatabaseOptions) {
    mkdirSync(options.appDataPath, { recursive: true });
    this.path = path.join(options.appDataPath, "thesis-assistant.db");
    this.db = new DatabaseSync(this.path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        root_path TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS event_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bucket_kind TEXT NOT NULL,
        bucket_id TEXT NOT NULL,
        bucket_seq INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(bucket_kind, bucket_id, bucket_seq)
      );

      CREATE INDEX IF NOT EXISTS idx_event_outbox_bucket_seq
        ON event_outbox(bucket_kind, bucket_id, bucket_seq);

      CREATE TABLE IF NOT EXISTS ai_stream_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        stream_seq INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(session_id, stream_seq)
      );

      CREATE INDEX IF NOT EXISTS idx_ai_stream_outbox_session_seq
        ON ai_stream_outbox(session_id, stream_seq);

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        status TEXT NOT NULL,
        input_json TEXT NOT NULL,
        output_json TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_project_status
        ON tasks(project_id, status, updated_at);
    `);
  }
}
