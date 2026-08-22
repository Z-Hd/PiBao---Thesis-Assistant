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
import { TranscriptRepository } from "../src/main/repositories/transcript-repository.js";
import { UserFactRepository } from "../src/main/repositories/user-fact-repository.js";
import { builtinAgents, seedBuiltinAgents } from "../src/main/services/agent-seeds.js";
import { ExecutionService } from "../src/main/services/execution-service.js";
import { OutboxService } from "../src/main/services/outbox-service.js";

let tempRoot: string;
let database: AppDatabase;
let agents: AgentRepository;
let executionsRepo: ExecutionRepository;
let artifactsRepo: ArtifactRepository;
let userFacts: UserFactRepository;
let transcripts: TranscriptRepository;
let service: ExecutionService;

const projectId = "project_exec";

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-execution-service-"));
  database = new AppDatabase({ appDataPath: tempRoot });
  agents = new AgentRepository(database);
  executionsRepo = new ExecutionRepository(database);
  artifactsRepo = new ArtifactRepository(database);
  userFacts = new UserFactRepository(database);
  transcripts = new TranscriptRepository(database);
  service = new ExecutionService(
    agents,
    executionsRepo,
    artifactsRepo,
    userFacts,
    transcripts,
    new OutboxService(new OutboxRepository(database)),
    { mockStepDelayMs: 10 },
  );

  const now = new Date().toISOString();
  new ProjectRegistryRepository(database).upsertProject({
    id: projectId,
    title: "Demo Thesis",
    rootPath: path.join(tempRoot, "demo"),
    createdAt: now,
    updatedAt: now,
  });
});

afterEach(async () => {
  database.close();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("builtin agent seeding", () => {
  it("seeds builtin agents exactly once", () => {
    seedBuiltinAgents(agents);
    seedBuiltinAgents(agents);

    const registered = agents.list({ includeDisabled: true });
    assert.equal(registered.length, builtinAgents.length);
    assert.deepEqual(
      registered.map((agent) => agent.name),
      builtinAgents.map((input) => input.name),
    );
    assert.ok(registered.every((agent) => agent.source === "builtin"));
  });
});

describe("ExecutionService mock run", () => {
  it("runs the full collaboration chain for a writing agent", async () => {
    seedBuiltinAgents(agents);
    const writer = agents.getByName("draft-writer");
    assert.ok(writer);
    const userInput = userFacts.insertInput(projectId, "我想强调工程实现部分");

    const execution = service.startMockExecution(projectId, writer.id, { userInputId: userInput.id });
    assert.equal(execution.status, "running");

    await waitFor(() => executionsRepo.get(execution.id).status === "completed");

    const completed = executionsRepo.get(execution.id);
    assert.notEqual(completed.completedAt, undefined);
    assert.deepEqual(completed.output.artifactId !== undefined, true);

    const artifacts = artifactsRepo.listByProject(projectId);
    assert.equal(artifacts.length, 1);
    assert.equal(artifacts[0]?.status, "ready");
    assert.equal(artifacts[0]?.kind, "chapter-draft");
    assert.deepEqual(artifacts[0]?.sourceRefs, [userInput.id]);
    assert.equal(artifacts[0]?.executionId, execution.id);

    const items = transcripts.listItemsByTranscript(execution.id);
    assert.deepEqual(
      items.map((item) => item.seq),
      [1, 2],
    );
    assert.equal(transcripts.listRunsByTranscript(execution.id)[0]?.status, "completed");

    const pending = service.listPendingConfirmations(projectId);
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.subject, "草稿要点确认");
    assert.equal(pending[0]?.artifactId, artifacts[0]?.id);
  });

  it("skips the confirmation gate for non-writing agents", async () => {
    seedBuiltinAgents(agents);
    const researcher = agents.getByName("deep-researcher");
    assert.ok(researcher);

    const execution = service.startMockExecution(projectId, researcher.id);
    await waitFor(() => executionsRepo.get(execution.id).status === "completed");

    assert.equal(artifactsRepo.listByProject(projectId)[0]?.kind, "literature-survey");
    assert.equal(service.listPendingConfirmations(projectId).length, 0);
  });
});

describe("ExecutionService events and decisions", () => {
  it("keeps bucket seq monotonic and exposes snapshot/live contract", async () => {
    seedBuiltinAgents(agents);
    const writer = agents.getByName("draft-writer");
    assert.ok(writer);

    const execution = service.startMockExecution(projectId, writer.id);
    await waitFor(() => executionsRepo.get(execution.id).status === "completed");

    const events = service.executionsLive(projectId, 0);
    const kinds = events.map((event) => event.kind);
    assert.deepEqual(kinds, ["execution.started", "artifact.created", "execution.completed", "confirmation.requested"]);
    assert.deepEqual(
      events.map((event) => event.bucketSeq),
      [1, 2, 3, 4],
    );

    const snapshot = service.executionsSnapshot(projectId);
    assert.deepEqual(snapshot.bucket, { kind: "executions", id: projectId });
    assert.equal(snapshot.cursor, 4);
    assert.equal(snapshot.items.length, 1);
  });

  it("decides confirmations and emits confirmation.decided", async () => {
    seedBuiltinAgents(agents);
    const writer = agents.getByName("draft-writer");
    assert.ok(writer);

    const execution = service.startMockExecution(projectId, writer.id);
    await waitFor(() => service.listPendingConfirmations(projectId).length === 1);
    const confirmation = service.listPendingConfirmations(projectId)[0];
    assert.ok(confirmation);

    const decided = service.decideConfirmation(confirmation.id, "confirmed", "要点没问题");
    assert.equal(decided.status, "confirmed");
    assert.equal(service.listPendingConfirmations(projectId).length, 0);

    const latest = service.executionsLive(projectId, 0).at(-1);
    assert.equal(latest?.kind, "confirmation.decided");
    assert.deepEqual(latest?.payload, { projectId, confirmationId: confirmation.id, status: "confirmed" });
  });

  it("toggles agent enabled state", () => {
    seedBuiltinAgents(agents);
    const reader = agents.getByName("code-reader");
    assert.ok(reader);

    const disabled = service.toggleAgent(reader.id);
    assert.equal(disabled.enabled, false);
    assert.equal(service.listAgents().length, builtinAgents.length - 1);
    assert.equal(service.listAgents({ includeDisabled: true }).length, builtinAgents.length);

    const reenabled = service.toggleAgent(reader.id);
    assert.equal(reenabled.enabled, true);
  });
});
