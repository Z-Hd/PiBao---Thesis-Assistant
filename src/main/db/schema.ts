// ============================================================================
// 数据库 Schema（仿塔罗数据库建设方案）
// ----------------------------------------------------------------------------
// 三条独立数据流，不能互相代替：
//   1. 业务事实流：projects / tasks / agents / executions / task_executions /
//      artifacts / user_inputs / user_confirmations
//   2. 运行时观察事件流：events（Transactional Outbox，按 bucket 分桶，
//      bucket_seq 在 (bucket_kind, bucket_id) 内单调递增）
//   3. Agent-模型对话事实流：runs / transcript_items / runtime_events，
//      transcript_id 直接使用 owner 的 ID（execution.id）
//
// 内部账本：data_migrations（记录已完成的一次性保数据迁移）
//
// 约定：
//   - 时间戳一律 INTEGER epoch 毫秒；ISO 字符串只出现在 domain 接口层，
//     由 repository 边界转换。
//   - 实体表独立，跨域归属一律走关系表（task_executions），不为查询方便
//     向实体表添加跨域外键；引用列（如 executions.agent_id）为普通 TEXT。
//   - 平权 Agent 通过持久化产出物（artifacts）与任务事实协作，
//     不走 Agent-to-Agent 直接 IPC。
// ============================================================================

export const schemaSql = `
-- ----------------------------------------------------------------------------
-- 数据迁移账本：记录已完成的一次性保数据迁移，防止重复执行
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS data_migrations (
  id TEXT PRIMARY KEY,
  completed_at INTEGER NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

-- ----------------------------------------------------------------------------
-- 项目注册表：论文项目在本机 SQLite 的索引，真源仍是文件项目空间
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  root_path TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ----------------------------------------------------------------------------
-- Task：论文写作任务规划层（状态表达规划/交付，不代表 Agent 执行事实）
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_status
  ON tasks (project_id, status, updated_at);

-- ----------------------------------------------------------------------------
-- Agent：开放注册表。角色清单是数据不是代码，role 开放取值不做枚举约束
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('builtin', 'user')),
  prompt_config_json TEXT NOT NULL DEFAULT '{}',
  input_contract_json TEXT NOT NULL DEFAULT '{}',
  output_contract_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- ----------------------------------------------------------------------------
-- Execution：一次 Agent 执行事实。agent_id 为引用列（实体表独立，不带跨域 FK）
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  started_at INTEGER,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_executions_project_status
  ON executions (project_id, status, updated_at);

-- ----------------------------------------------------------------------------
-- Task ↔ Execution 关系表：跨域归属一律走关系表
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS task_executions (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  execution_id TEXT NOT NULL UNIQUE REFERENCES executions(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, execution_id)
);

-- ----------------------------------------------------------------------------
-- Artifact：Agent 产出物，平权 Agent 的协作介质，带完整溯源链
--   agent_id    生产者 Agent
--   source_refs_json 输入来源 id 数组（asset / artifact / user_input）
--   chapter_ref 文件项目空间 chapter-map.json 的章节 id（不建跨库外键）
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  execution_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  content_ref_json TEXT NOT NULL DEFAULT '{}',
  source_refs_json TEXT NOT NULL DEFAULT '[]',
  chapter_ref TEXT,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'consumed', 'superseded', 'rejected')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_artifacts_project_kind
  ON artifacts (project_id, kind, created_at);

-- ----------------------------------------------------------------------------
-- 用户事实：用户交互 Agent 收到的想法，以及关键内容的用户确认门
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS user_inputs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'acknowledged', 'consumed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_inputs_project
  ON user_inputs (project_id, created_at);

CREATE TABLE IF NOT EXISTS user_confirmations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  artifact_id TEXT,
  subject TEXT NOT NULL,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  note TEXT,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_confirmations_project
  ON user_confirmations (project_id, status);

-- ----------------------------------------------------------------------------
-- 事件 outbox（Transactional Outbox，一张表 events）：
--   bucket_kind ∈ {projects, project, assets, tasks, ...}
--   bucket_seq 在 (bucket_kind, bucket_id) 内单调递增
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  bucket_kind TEXT NOT NULL,
  bucket_id TEXT NOT NULL,
  bucket_seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_events_bucket_seq
  ON events (bucket_kind, bucket_id, bucket_seq);

CREATE INDEX IF NOT EXISTS idx_events_kind
  ON events (kind, created_at);

-- ----------------------------------------------------------------------------
-- Agent-模型对话事实流：transcript_id 直接使用 owner 的 ID（execution.id）
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  transcript_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_session_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  input_tokens INTEGER,
  output_tokens INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_transcript
  ON runs (transcript_id, created_at);

CREATE TABLE IF NOT EXISTS transcript_items (
  id TEXT PRIMARY KEY,
  transcript_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  type TEXT NOT NULL,
  content_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'complete',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transcript_items_transcript_seq
  ON transcript_items (transcript_id, seq);

CREATE TABLE IF NOT EXISTS runtime_events (
  id TEXT PRIMARY KEY,
  transcript_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runtime_events_transcript_seq
  ON runtime_events (transcript_id, seq);
`;
