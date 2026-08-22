import type { Artifact, ArtifactStatus, CreateArtifactInput } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import {
  createId,
  numberValue,
  optionalString,
  parseJson,
  stringValue,
  toIso,
  type Row,
} from "../db/row-helpers.js";

// ============================================================================
// ArtifactRepository（表：artifacts）
// ----------------------------------------------------------------------------
// Agent 产出物是平权 Agent 的协作介质：记录生产者、输入来源（溯源链）、
// 消费状态和到章节的映射。chapter_ref 指向文件项目空间的章节 id。
// ============================================================================

const artifactColumns = `id, project_id, agent_id, execution_id, kind, title, content_ref_json, source_refs_json, chapter_ref, status, created_at, updated_at`;

export class ArtifactRepository {
  constructor(private readonly database: AppDatabase) {}

  insert(input: CreateArtifactInput): Artifact {
    const now = Date.now();
    const id = createId("art");
    this.database.db
      .prepare(
        `INSERT INTO artifacts (id, project_id, agent_id, execution_id, kind, title, content_ref_json, source_refs_json, chapter_ref, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.agentId,
        input.executionId ?? null,
        input.kind,
        input.title,
        JSON.stringify(input.contentRef ?? {}),
        JSON.stringify(input.sourceRefs ?? []),
        input.chapterRef ?? null,
        now,
        now,
      );
    return this.get(id);
  }

  get(artifactId: string): Artifact {
    const row = this.database.db.prepare(`SELECT ${artifactColumns} FROM artifacts WHERE id = ?`).get(artifactId) as
      | Row
      | undefined;
    if (row === undefined) throw new Error(`Artifact not found: ${artifactId}`);
    return mapArtifactRow(row);
  }

  listByProject(projectId: string, options: { kind?: string } = {}): Artifact[] {
    if (options.kind !== undefined) {
      const rows = this.database.db
        .prepare(`SELECT ${artifactColumns} FROM artifacts WHERE project_id = ? AND kind = ? ORDER BY created_at ASC`)
        .all(projectId, options.kind) as Row[];
      return rows.map(mapArtifactRow);
    }
    const rows = this.database.db
      .prepare(`SELECT ${artifactColumns} FROM artifacts WHERE project_id = ? ORDER BY created_at ASC`)
      .all(projectId) as Row[];
    return rows.map(mapArtifactRow);
  }

  updateStatus(artifactId: string, status: ArtifactStatus): Artifact {
    const result = this.database.db
      .prepare("UPDATE artifacts SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, Date.now(), artifactId);
    if (result.changes === 0) throw new Error(`Artifact not found: ${artifactId}`);
    return this.get(artifactId);
  }
}

function mapArtifactRow(row: Row): Artifact {
  const executionId = optionalString(row, "execution_id");
  const chapterRef = optionalString(row, "chapter_ref");
  return {
    id: stringValue(row, "id"),
    projectId: stringValue(row, "project_id"),
    agentId: stringValue(row, "agent_id"),
    ...(executionId !== undefined ? { executionId } : {}),
    kind: stringValue(row, "kind"),
    title: stringValue(row, "title"),
    contentRef: parseJson<Record<string, unknown>>(row.content_ref_json, {}),
    sourceRefs: parseJson<string[]>(row.source_refs_json, []),
    ...(chapterRef !== undefined ? { chapterRef } : {}),
    status: stringValue(row, "status") as ArtifactStatus,
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
