# 数据库与数据存储设计

> 本文档描述 Thesis Assistant 的持久化层设计与实现，供新接入的开发者理解与审查。
> 产品定位、架构决策的背景见根目录 `PROJECT_BOOK.md`（Decision Log 是决策的唯一真源，本文档只描述"当前是什么样、为什么这样"）。

## 1. 总览：两套存储各司其职

系统有**两套互不替代**的持久化：

| 存储 | 位置 | 职责 | 真源地位 |
| --- | --- | --- | --- |
| **文件项目空间** | 用户论文目录下 `.thesis/` 及 `draft/`、`references/` 等 | 用户论文资产本体：profile、inventory、chapter-map、草稿、评审报告 | **论文资产的真源**，用户可直接用其他工具查看编辑 |
| **SQLite 数据库** | Electron `userData` 目录下 `thesis-assistant.sqlite3` | 跨项目的机器级事实层：项目注册索引、任务、Agent 注册表、执行事实、产出物、用户事实、事件流、对话流 | **协作与运行时状态的真源** |

划分原则：**用户拥有的内容留在文件里，系统内部的协作与观察状态进数据库**。SQLite 中只保存指向文件资产的 id/路径引用（如 `artifacts.chapter_ref` 指向 `chapter-map.json` 的章节 id），不建跨库外键、不复制正文。

技术选型：Node.js 内置 `node:sqlite`（`DatabaseSync`），不引入 ORM（对齐参考项目"塔罗"的做法，也避免新依赖）。

## 2. 设计约定（全面对齐塔罗）

以下约定是强制性的，新增表和代码时必须遵守：

1. **时间戳**：DB 一律 `INTEGER` epoch 毫秒。domain/TS 接口保持 ISO 字符串，转换只发生在 repository 边界（`toIso` / `millisFromIso`，见 `src/main/db/row-helpers.ts`）。
2. **ID**：`TEXT`，由 `createId(prefix)` 生成 `prefix_xxxxxx`（randomBytes 6 位字母数字），如 `task_8jrebf`、`evt_a1b2c3`。全项目只用共享 helper，不允许私有 id 生成。
3. **JSON 列**：命名一律 `*_json`，`TEXT NOT NULL DEFAULT '{}'`（数组默认 `'[]'`），由 repository 负责 `JSON.stringify` / `parseJson`。
4. **实体表独立**：跨域归属走关系表（如 `task_executions`），不为查询方便向实体表加跨域外键；引用列（如 `executions.agent_id`）是普通 `TEXT`，不做 FK。
5. **项目域 FK**：`project_id` 是各业务表唯一的级联外键（`REFERENCES projects(id) ON DELETE CASCADE`），删除项目即级联清理全部从属事实。
6. **保留数据，禁止自动删库重建**：初始化失败时只关闭连接并抛错（附带原因），数据库文件原样保留，等待显式 migration 修复。
7. **平权协作**：Agent 之间不直接通信，一律通过持久化事实（`artifacts`、`tasks`、`user_confirmations`）协作。

## 3. 三条独立数据流

SQLite 内的 13 张表按数据流划分为四组，**三条业务数据流不能互相替代**：

```text
┌─ 基建 ────────────────────────────────────────────────────────┐
│ data_migrations          迁移账本                              │
├─ ① 业务事实流 ────────────────────────────────────────────────┤
│ projects                 项目注册表（文件空间的机器侧索引）      │
│ tasks                    论文写作任务规划层                     │
│ agents                   Agent 开放注册表（角色是数据不是代码）  │
│ executions               一次 Agent 执行事实                   │
│ task_executions          Task ↔ Execution 关系表               │
│ artifacts                Agent 产出物 / 协作介质（带溯源链）     │
│ user_inputs              用户想法                              │
│ user_confirmations       用户确认门                            │
├─ ② 运行时观察事件流（Transactional Outbox）────────────────────┤
│ events                   统一事件表，按 bucket 分桶、桶内 seq 单调│
├─ ③ Agent-模型对话事实流 ──────────────────────────────────────┤
│ runs                     一次模型调用                          │
│ transcript_items         对话条目（消息/工具调用等）             │
│ runtime_events           运行时细粒度事件（token 用量等）        │
└───────────────────────────────────────────────────────────────┘
```

- **①业务事实流**回答"系统当前是什么状态"，可增删改；
- **②事件流**回答"发生过什么、Renderer 需要知道什么"，只追加（append-only），是 UI 实时更新的唯一通道；
- **③对话流**回答"Agent 和模型之间说了什么"，只追加，`transcript_id` 直接取 `execution.id`，按 execution 分流。

### 3.1 events 表（②）的关键机制

```sql
events (id, bucket_kind, bucket_id, bucket_seq, kind, ref_id, payload_json, created_at)
UNIQUE (bucket_kind, bucket_id, bucket_seq)
```

- 按 `(bucket_kind, bucket_id)` 分桶（如 `{kind:"tasks", id:projectId}`），`bucket_seq` 在桶内单调递增，由 `OutboxRepository.append` 在 `BEGIN IMMEDIATE` 事务内取 `max(seq)+1` 写入。
- `kind` 是事件语义（如 `task.created`、`draft.saved`），`ref_id` 携带事件主体 id，`payload_json` 携带增量内容。
- Renderer 消费模型 = **snapshot + live**：先取全量 snapshot 和当时的 cursor（`latestSeq`），再通过 `listAfter(cursor)` 追增量 + EventEmitter 实时通知。断线重连只需重放 `listAfter`，天然可恢复。

## 4. 初始化流程与 Schema 治理

入口：`src/main/db/app-database.ts` 的 `AppDatabase` 类（`new AppDatabase({appDataPath})` → `.db` / `.close()`）。

```text
打开 sqlite 文件
  → PRAGMA journal_mode = WAL
  → PRAGMA foreign_keys = ON
  → runExplicitMigrations(db)      # 显式幂等 migration，账本防重
  → exec(schemaSql)                # 集中式建表（全部 CREATE TABLE IF NOT EXISTS）
  → assertCurrentSchema(db)        # 逐表校验必需列 + 关键索引，缺列即抛错
失败 → 关闭连接、保留数据库文件、抛"初始化本地数据库失败…请先执行显式 schema migration 后重试"（原因在 error.cause）
```

相关文件：

| 文件 | 职责 |
| --- | --- |
| `src/main/db/schema.ts` | **唯一的建表真源**：`schemaSql` 导出全部 13 张表 + 索引，头部注释说明表系划分 |
| `src/main/db/migrations.ts` | 显式 migration 注册表（当前为空，机制就位）+ `data_migrations` 账本读写 + `readTableColumnNames/IndexNames` 内省工具 |
| `src/main/db/row-helpers.ts` | `createId`、`parseJson`/`jsonOrNull`、`toIso`/`millisFromIso`、行取值 helper |
| `src/main/db/app-database.ts` | 打开/初始化/校验；`schemaExpectations` 数组声明 13 表的必需列与索引清单 |

### Schema 演进工作流（强制）

SQLite 的 `CREATE TABLE IF NOT EXISTS` **无法**给既有表加列。因此任何表结构变更必须**同时**做两件事：

1. 更新 `schema.ts` 的建表定义（保证新装环境拿到新结构）；
2. 在 `migrations.ts` 注册一个幂等 migration（保证存量库原地升级），并在 `schemaExpectations` 中补充新列/索引的校验项。

migration 在事务内执行，完成后写 `data_migrations` 账本，重复启动自动跳过。

## 5. Repository 层

位置：`src/main/repositories/`，每个 repository 构造注入 `AppDatabase`，只负责 SQL 与行映射，不含业务编排。

| Repository | 表 | 主要方法 |
| --- | --- | --- |
| `OutboxRepository` | events | `append`（BEGIN IMMEDIATE 内分配 seq）/ `listAfter` / `lastSeq` |
| `ProjectRegistryRepository` | projects | `upsertProject`（ON CONFLICT(id) DO UPDATE）/ `listProjects` / `getProject` |
| `TaskRepository` | tasks | `insertTask` / `getTask` / `listByProject` / `updateStatus`（changes===0 抛 Task not found） |
| `AgentRepository` | agents | `insert` / `get` / `getByName` / `list({includeDisabled})` / `update` / `setEnabled` |
| `ExecutionRepository` | executions + task_executions | `insert` / `get` / `listByProject` / `update`（自动维护 started_at/completed_at）/ `linkTask` / `listByTask` |
| `ArtifactRepository` | artifacts | `insert`（默认 status=ready）/ `get` / `listByProject({kind})` / `updateStatus` |
| `UserFactRepository` | user_inputs + user_confirmations | inputs/confirmations 的 insert、list、status 推进、`decideConfirmation` |
| `TranscriptRepository` | runs + transcript_items + runtime_events | `startRun` / `updateRun` / `appendItems` / `appendEvents` 及按 transcript 查询 |

**事务边界约定**：只有 `OutboxRepository.append` 和 migration 执行自开事务；service 层禁止在调用 repository 前后自开事务（约定写在各 repository 头注释）。

### Service 与装配

- `OutboxService` 在 `OutboxRepository` 之上加 EventEmitter 实时分发；`ProjectService` / `TaskService` 的 SQL 全部下沉 repository，只保留编排与事件语义。
- 事件接口形状：`OutboxEvent { id, bucketKind, bucketId, bucketSeq, kind, refId?, payload, createdAt: Date }`（历史字段 `eventType` 已更名 `kind`）。
- Composition root：`src/main/services/app-services.ts` 统一装配 8 个 repositories → services；`AppServices.repositories` 对外暴露，供 Milestone 4 的 Agent 执行层复用。tRPC router 不直连 repository。

## 6. Agent 协作事实层（平权多 Agent 的落点）

数据库为"平权多 Agent"架构提供持久化支撑（背景见 PROJECT_BOOK §11）：

- **`agents` 是开放注册表**：角色清单是数据不是代码，`role` 开放取值不做枚举约束；`source` 区分 `builtin`/`user`；`prompt_config_json` 与输入/输出契约随注册记录走。新增角色 = 插一条记录，不改代码。
- **`executions` 记录执行事实**：与规划层 `tasks` 分离（tasks 表达"计划做什么"，executions 表达"实际发生了什么"）；一次执行可经 `task_executions` 挂到多个任务。
- **`artifacts` 是协作介质**：`source_refs_json` 记录输入来源 id 数组（asset / artifact / user_input）形成**溯源链**；`chapter_ref` 落到文件空间章节；`status`（ready/consumed/superseded/rejected）表达消费状态。任何产出都可追溯"谁、哪次执行、基于什么输入"。
- **`user_confirmations` 是确认门**：创新点、结论等关键内容须经用户确认（confirmed）才成为其他 Agent 可消费的事实。
- 当前状态：新域只落地到 Repository + 测试层，尚未接 tRPC/UI，留给 Milestone 4 的 PI Adapter。

## 7. 测试与验证

| 测试文件 | 覆盖点 |
| --- | --- |
| `test/app-database.test.ts` | 13 表 + 关键索引齐全；INTEGER 时间戳约定；重开幂等；不兼容 schema 时中止初始化且**保留文件**（错误经 `error.cause` 暴露"缺少列"）；迁移账本幂等 |
| `test/repositories.test.ts` | agents/executions/artifacts/user facts 的 CRUD 与状态机；删除 project 级联清理全部从属事实；transcript 三表 append 与按 transcript_id 查询；events 桶内 seq 单调与 listAfter 续传 |
| `test/outbox-service.test.ts` `test/project-service.test.ts` `test/task-service.test.ts` | repositories 注入装配下的 snapshot/live 事件语义 |

回归命令：`npm run check`（tsc --noEmit）+ `npm run test`（tsx --test）。

## 8. 审查清单（给 Reviewer）

审查涉及数据库的改动时，请核对：

- [ ] 表结构变更是否同时更新了 `schema.ts` + `migrations.ts` + `schemaExpectations`？
- [ ] 新表/新列是否遵守：INTEGER 时间戳、`*_json` 命名、TEXT 短 id、实体表不带跨域 FK？
- [ ] SQL 是否下沉到 repository？service 是否自开了事务？
- [ ] 事件是否走 `events` outbox（而不是直接 IPC 推送）？桶划分是否合理？
- [ ] 是否引入"自动删库重建"或绕过 `data_migrations` 账本的破坏性操作？
- [ ] 新域是否只在 Repository 层落地、未擅自接 tRPC（M4 之前）？

## 9. 已知边界与后续

- `migrations.ts` 的 migration 列表当前为空（项目无存量数据），首次 schema 演进时才启用。
- `runs` / `transcript_items` / `runtime_events` 目前无写入方，Milestone 4 由 PI Adapter 写入。
- 四个 PI `file:` 依赖当前临时放在 `optionalDependencies`（本机无相邻 PI 源码时的安装解法），PI Adapter 接入前需恢复为正式依赖。
- `chapter_ref` 指向文件空间 `chapter-map.json` 的章节 id，属跨库弱引用，不做一致性校验，由写入方保证。
