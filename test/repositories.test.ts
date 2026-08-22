import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AppDatabase } from "../src/main/db/app-database.js";
import { AgentRepository } from "../src/main/repositories/agent-repository.js";
import { ArtifactRepository } from "../src/main/repositories/artifact-repository.js";
import { ExecutionRepository } from "../src/main/repositories/execution-repository.js";
import { OutboxRepository } from "../src/main/repositories/outbox-repository.js";
import { ProjectRegistryRepository } from "../src/main/repositories/project-registry-repository.js";
import { TaskRepository } from "../src/main/repositories/task-repository.js";
import { TranscriptRepository } from "../src/main/repositories/transcript-repository.js";
import { UserFactRepository } from "../src/main/repositories/user-fact-repository.js";

let tempRoot: string;
let database: AppDatabase;
let registry: ProjectRegistryRepository;
let tasks: TaskRepository;
let agents: AgentRepository;
let executions: ExecutionRepository;
let artifacts: ArtifactRepository;
let userFacts: UserFactRepository;
let transcripts: TranscriptRepository;
let outbox: OutboxRepository;

const projectId = "project_demo";

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-repositories-"));
  database = new AppDatabase({ appDataPath: tempRoot });
  registry = new ProjectRegistryRepository(database);
  tasks = new TaskRepository(database);
  agents = new AgentRepository(database);
  executions = new ExecutionRepository(database);
  artifacts = new ArtifactRepository(database);
  userFacts = new UserFactRepository(database);
  transcripts = new TranscriptRepository(database);
  outbox = new OutboxRepository(database);

  const now = new Date().toISOString();
  registry.upsertProject({ id: projectId, title: "Demo Thesis", rootPath: path.join(tempRoot, "demo"), createdAt: now, updatedAt: now });
});

afterEach(async () => {
  database.close();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("ProjectRegistryRepository", () => {
  it("upserts and reads projects with ISO timestamps", () => {
    const createdAt = "2026-08-22T00:00:00.000Z";
    registry.upsertProject({ id: "project_a", title: "First", rootPath: "/tmp/a", createdAt, updatedAt: createdAt });
    registry.upsertProject({ id: "project_a", title: "Renamed", rootPath: "/tmp/a", createdAt, updatedAt: createdAt });

    const loaded = registry.getProject("project_a");
    assert.equal(loaded.title, "Renamed");
    assert.equal(loaded.createdAt, createdAt);
    assert.equal(registry.listProjects().filter((row) => row.id === "project_a").length, 1);
  });
});

describe("AgentRepository", () => {
  it("registers, lists, updates, and toggles agents", () => {
    const researcher = agents.insert({
      name: "deep-researcher",
      role: "deep-research",
      description: "收集国内外研究现状",
      source: "builtin",
      promptConfig: { temperature: 0.2 },
    });
    agents.insert({ name: "draft-writer", role: "writing" });

    assert.match(researcher.id, /^agent_/);
    assert.equal(researcher.enabled, true);
    assert.deepEqual(researcher.promptConfig, { temperature: 0.2 });
    assert.equal(agents.getByName("deep-researcher")?.id, researcher.id);
    assert.equal(agents.list().length, 2);

    const updated = agents.update(researcher.id, { role: "literature-survey" });
    assert.equal(updated.role, "literature-survey");
    assert.equal(updated.name, "deep-researcher");

    agents.setEnabled(researcher.id, false);
    assert.equal(agents.list().length, 1);
    assert.equal(agents.list({ includeDisabled: true }).length, 2);
  });
});

describe("ExecutionRepository", () => {
  it("tracks execution lifecycle and links executions to tasks", () => {
    const agent = agents.insert({ name: "code-reader", role: "code-reader" });
    const task = tasks.insertTask({
      projectId,
      type: "intake",
      title: "阅读代码库",
      detail: "梳理模块",
      status: "running",
      input: {},
    });

    const execution = executions.insert({ projectId, agentId: agent.id, status: "running", input: { scope: "all" } });
    assert.match(execution.id, /^exec_/);
    assert.notEqual(execution.startedAt, undefined);
    assert.equal(execution.completedAt, undefined);

    executions.linkTask(task.id, execution.id);
    assert.equal(executions.listByTask(task.id)[0]?.id, execution.id);

    const completed = executions.update(execution.id, { status: "completed", output: { summary: "done" } });
    assert.equal(completed.status, "completed");
    assert.notEqual(completed.completedAt, undefined);
    assert.deepEqual(completed.output, { summary: "done" });
    assert.equal(executions.listByProject(projectId).length, 1);
  });
});

describe("ArtifactRepository", () => {
  it("stores artifacts with source refs and filters by kind", () => {
    const agent = agents.insert({ name: "draft-writer", role: "writing" });
    const execution = executions.insert({ projectId, agentId: agent.id });

    const survey = artifacts.insert({
      projectId,
      agentId: agent.id,
      executionId: execution.id,
      kind: "literature-survey",
      title: "研究现状初稿",
      contentRef: { path: "draft/chapter-2-survey.md" },
      sourceRefs: ["uinp_seed"],
      chapterRef: "chapter-2",
    });
    artifacts.insert({ projectId, agentId: agent.id, kind: "outline", title: "章节大纲" });

    assert.match(survey.id, /^art_/);
    assert.equal(survey.status, "ready");
    assert.deepEqual(survey.sourceRefs, ["uinp_seed"]);
    assert.equal(artifacts.listByProject(projectId).length, 2);
    assert.equal(artifacts.listByProject(projectId, { kind: "outline" }).length, 1);

    const consumed = artifacts.updateStatus(survey.id, "consumed");
    assert.equal(consumed.status, "consumed");
  });
});

describe("UserFactRepository", () => {
  it("records user inputs and confirmation gates", () => {
    const input = userFacts.insertInput(projectId, "我想强调工程实现部分");
    assert.match(input.id, /^uinp_/);
    assert.equal(input.status, "pending");
    assert.equal(userFacts.updateInputStatus(input.id, "acknowledged").status, "acknowledged");
    assert.equal(userFacts.listInputs(projectId, { status: "pending" }).length, 0);

    const confirmation = userFacts.insertConfirmation({
      projectId,
      subject: "创新点",
      question: "以下创新点表述是否准确？",
    });
    assert.match(confirmation.id, /^ucfm_/);
    assert.equal(confirmation.status, "pending");

    const decided = userFacts.decideConfirmation(confirmation.id, "confirmed", "表述没问题");
    assert.equal(decided.status, "confirmed");
    assert.equal(decided.note, "表述没问题");
    assert.notEqual(decided.decidedAt, undefined);
    assert.equal(userFacts.listConfirmations(projectId, { status: "pending" }).length, 0);
  });
});

describe("project cascade cleanup", () => {
  it("removes dependent facts when the project row is deleted", () => {
    const agent = agents.insert({ name: "draft-writer", role: "writing" });
    const execution = executions.insert({ projectId, agentId: agent.id });
    artifacts.insert({ projectId, agentId: agent.id, kind: "outline", title: "大纲" });
    userFacts.insertInput(projectId, "想法");
    userFacts.insertConfirmation({ projectId, subject: "结论", question: "是否确认？" });

    database.db.prepare("DELETE FROM projects WHERE id = ?").run(projectId);

    assert.equal(executions.listByProject(projectId).length, 0);
    assert.equal(artifacts.listByProject(projectId).length, 0);
    assert.equal(userFacts.listInputs(projectId).length, 0);
    assert.equal(userFacts.listConfirmations(projectId).length, 0);
    assert.throws(() => executions.get(execution.id), /Execution not found/);
  });
});

describe("TranscriptRepository", () => {
  it("appends runs, items, and runtime events per transcript", () => {
    const agent = agents.insert({ name: "draft-writer", role: "writing" });
    const execution = executions.insert({ projectId, agentId: agent.id });

    const run = transcripts.startRun({ transcriptId: execution.id, provider: "pi" });
    assert.match(run.id, /^run_/);
    assert.equal(run.status, "queued");

    transcripts.appendItems([
      { transcriptId: execution.id, runId: run.id, seq: 1, role: "user", type: "message", content: { text: "写引言" } },
      { transcriptId: execution.id, runId: run.id, seq: 2, role: "assistant", type: "message", content: { text: "好的" } },
    ]);
    transcripts.appendEvents([{ transcriptId: execution.id, runId: run.id, seq: 1, type: "token.usage", payload: { input: 10 } }]);

    const updated = transcripts.updateRun(run.id, { status: "completed", inputTokens: 10, outputTokens: 8 });
    assert.equal(updated.status, "completed");
    assert.equal(updated.inputTokens, 10);

    assert.equal(transcripts.listRunsByTranscript(execution.id).length, 1);
    const items = transcripts.listItemsByTranscript(execution.id);
    assert.deepEqual(
      items.map((item) => item.seq),
      [1, 2],
    );
    assert.equal(items[0]?.content.text, "写引言");
    assert.equal(transcripts.listEventsByTranscript(execution.id)[0]?.type, "token.usage");
  });
});

describe("OutboxRepository", () => {
  it("keeps bucket seq monotonic and supports listAfter replay", () => {
    const bucket = { kind: "executions", id: projectId };
    const first = outbox.append({ bucket, kind: "execution.started", payload: { id: "exec_1" }, refId: "exec_1" });
    const second = outbox.append({ bucket, kind: "execution.completed", payload: { id: "exec_1" }, refId: "exec_1" });

    assert.equal(first.bucketSeq, 1);
    assert.equal(second.bucketSeq, 2);
    assert.match(first.id, /^evt_/);
    assert.equal(outbox.lastSeq(bucket), 2);

    const replayed = outbox.listAfter(bucket, 1);
    assert.equal(replayed.length, 1);
    assert.equal(replayed[0]?.refId, "exec_1");
    assert.deepEqual(replayed[0]?.payload, { id: "exec_1" });
  });
});
