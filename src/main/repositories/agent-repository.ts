import type { AgentRecord, RegisterAgentInput, UpdateAgentInput } from "../../domain/index.js";
import type { AppDatabase } from "../db/app-database.js";
import {
  booleanValue,
  createId,
  numberValue,
  optionalString,
  parseJson,
  stringValue,
  toIso,
  type Row,
} from "../db/row-helpers.js";

// ============================================================================
// AgentRepository（表：agents）
// ----------------------------------------------------------------------------
// 开放 Agent 注册表：角色清单是数据不是代码，新增角色不改代码。
// ============================================================================

const agentColumns = `id, name, role, description, source, prompt_config_json, input_contract_json, output_contract_json, enabled, created_at, updated_at`;

export class AgentRepository {
  constructor(private readonly database: AppDatabase) {}

  insert(input: RegisterAgentInput): AgentRecord {
    const now = Date.now();
    const id = createId("agent");
    this.database.db
      .prepare(
        `INSERT INTO agents (id, name, role, description, source, prompt_config_json, input_contract_json, output_contract_json, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.role,
        input.description ?? null,
        input.source ?? "user",
        JSON.stringify(input.promptConfig ?? {}),
        JSON.stringify(input.inputContract ?? {}),
        JSON.stringify(input.outputContract ?? {}),
        now,
        now,
      );
    return this.get(id);
  }

  get(agentId: string): AgentRecord {
    const row = this.database.db.prepare(`SELECT ${agentColumns} FROM agents WHERE id = ?`).get(agentId) as Row | undefined;
    if (row === undefined) throw new Error(`Agent not found: ${agentId}`);
    return mapAgentRow(row);
  }

  getByName(name: string): AgentRecord | undefined {
    const row = this.database.db.prepare(`SELECT ${agentColumns} FROM agents WHERE name = ?`).get(name) as Row | undefined;
    return row === undefined ? undefined : mapAgentRow(row);
  }

  list(options: { includeDisabled?: boolean } = {}): AgentRecord[] {
    const sql = options.includeDisabled === true
      ? `SELECT ${agentColumns} FROM agents ORDER BY created_at ASC`
      : `SELECT ${agentColumns} FROM agents WHERE enabled = 1 ORDER BY created_at ASC`;
    const rows = this.database.db.prepare(sql).all() as Row[];
    return rows.map(mapAgentRow);
  }

  update(agentId: string, input: UpdateAgentInput): AgentRecord {
    const current = this.get(agentId);
    const next = {
      name: input.name ?? current.name,
      role: input.role ?? current.role,
      description: input.description ?? current.description ?? null,
      promptConfig: input.promptConfig ?? current.promptConfig,
      inputContract: input.inputContract ?? current.inputContract,
      outputContract: input.outputContract ?? current.outputContract,
    };
    this.database.db
      .prepare(
        `UPDATE agents
         SET name = ?, role = ?, description = ?, prompt_config_json = ?, input_contract_json = ?, output_contract_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.role,
        next.description,
        JSON.stringify(next.promptConfig),
        JSON.stringify(next.inputContract),
        JSON.stringify(next.outputContract),
        Date.now(),
        agentId,
      );
    return this.get(agentId);
  }

  setEnabled(agentId: string, enabled: boolean): AgentRecord {
    const result = this.database.db
      .prepare("UPDATE agents SET enabled = ?, updated_at = ? WHERE id = ?")
      .run(enabled ? 1 : 0, Date.now(), agentId);
    if (result.changes === 0) throw new Error(`Agent not found: ${agentId}`);
    return this.get(agentId);
  }
}

function mapAgentRow(row: Row): AgentRecord {
  const description = optionalString(row, "description");
  return {
    id: stringValue(row, "id"),
    name: stringValue(row, "name"),
    role: stringValue(row, "role"),
    ...(description !== undefined ? { description } : {}),
    source: stringValue(row, "source") as AgentRecord["source"],
    promptConfig: parseJson<Record<string, unknown>>(row.prompt_config_json, {}),
    inputContract: parseJson<Record<string, unknown>>(row.input_contract_json, {}),
    outputContract: parseJson<Record<string, unknown>>(row.output_contract_json, {}),
    enabled: booleanValue(row, "enabled"),
    createdAt: toIso(numberValue(row, "created_at")),
    updatedAt: toIso(numberValue(row, "updated_at")),
  };
}
