import type { DatabaseSync } from "node:sqlite";

// ============================================================================
// 显式 migration 基建（仿塔罗）
// ----------------------------------------------------------------------------
// 原则（保留本地数据、不允许自动删库重建）：
//   - 每个 migration 必须幂等，并在事务内执行；
//   - 完成后写入 data_migrations 账本，防止重复执行；
//   - schema 变更必须同时更新 schema.ts 建表定义与此处的显式 migration。
// ============================================================================

interface ExplicitMigration {
  id: string;
  run: (db: DatabaseSync) => void;
}

/** 当前无存量数据，migration 列表为空；机制就位供后续 schema 演进使用。 */
const explicitMigrations: ExplicitMigration[] = [];

export function runExplicitMigrations(db: DatabaseSync): void {
  if (explicitMigrations.length === 0) return;
  ensureMigrationsLedger(db);
  for (const migration of explicitMigrations) {
    if (hasCompletedMigration(db, migration.id)) continue;
    db.exec("BEGIN");
    try {
      migration.run(db);
      recordDataMigration(db, migration.id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function ensureMigrationsLedger(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS data_migrations (
      id TEXT PRIMARY KEY,
      completed_at INTEGER NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}'
    );
  `);
}

export function hasCompletedMigration(db: DatabaseSync, migrationId: string): boolean {
  ensureMigrationsLedger(db);
  const row = db.prepare("SELECT 1 AS value FROM data_migrations WHERE id = ?").get(migrationId);
  return row !== undefined;
}

export function recordDataMigration(db: DatabaseSync, migrationId: string, metadata: Record<string, unknown> = {}): void {
  db.prepare("INSERT OR IGNORE INTO data_migrations (id, completed_at, metadata_json) VALUES (?, ?, ?)").run(
    migrationId,
    Date.now(),
    JSON.stringify(metadata),
  );
}

export function readTableColumnNames(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const names = new Set<string>();
  for (const row of rows) {
    const name = (row as Record<string, unknown>).name;
    if (typeof name === "string") names.add(name);
  }
  return names;
}

export function readTableIndexNames(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA index_list(${tableName})`).all();
  const names = new Set<string>();
  for (const row of rows) {
    const name = (row as Record<string, unknown>).name;
    if (typeof name === "string") names.add(name);
  }
  return names;
}
