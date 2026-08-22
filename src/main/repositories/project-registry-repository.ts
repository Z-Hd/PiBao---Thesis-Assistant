import type { AppDatabase } from "../db/app-database.js";
import { millisFromIso, stringValue, toIso, numberValue, type Row } from "../db/row-helpers.js";

// ============================================================================
// ProjectRegistryRepository（表：projects）
// ----------------------------------------------------------------------------
// 项目在本机 SQLite 的注册索引；论文项目真源仍是文件项目空间（.thesis/）。
// ============================================================================

export interface UpsertProjectInput {
  id: string;
  title: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRegistryRow {
  id: string;
  title: string;
  rootPath: string;
  createdAt: string;
  updatedAt: string;
}

export class ProjectRegistryRepository {
  constructor(private readonly database: AppDatabase) {}

  upsertProject(input: UpsertProjectInput): void {
    this.database.db
      .prepare(
        `INSERT INTO projects (id, title, root_path, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           root_path = excluded.root_path,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.id,
        input.title,
        input.rootPath,
        millisFromIso(input.createdAt) ?? Date.now(),
        millisFromIso(input.updatedAt) ?? Date.now(),
      );
  }

  listProjects(): ProjectRegistryRow[] {
    const rows = this.database.db
      .prepare("SELECT id, title, root_path, created_at, updated_at FROM projects ORDER BY updated_at DESC")
      .all() as Row[];
    return rows.map(mapProjectRow);
  }

  getProject(projectId: string): ProjectRegistryRow {
    const row = this.database.db
      .prepare("SELECT id, title, root_path, created_at, updated_at FROM projects WHERE id = ?")
      .get(projectId) as Row | undefined;
    if (row === undefined) throw new Error(`Project not found: ${projectId}`);
    return mapProjectRow(row);
  }
}

function mapProjectRow(row: Row): ProjectRegistryRow {
  return {
    id: stringValue(row, "id"),
    title: stringValue(row, "title"),
    rootPath: stringValue(row, "root_path"),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
