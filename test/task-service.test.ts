import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AppDatabase } from "../src/main/db/app-database.js";
import { OutboxRepository } from "../src/main/repositories/outbox-repository.js";
import { ProjectRegistryRepository } from "../src/main/repositories/project-registry-repository.js";
import { TaskRepository } from "../src/main/repositories/task-repository.js";
import { OutboxService } from "../src/main/services/outbox-service.js";
import { ProjectService } from "../src/main/services/project-service.js";
import { TaskService } from "../src/main/services/task-service.js";

let tempRoot: string;
let database: AppDatabase;
let outbox: OutboxService;
let projects: ProjectService;
let tasks: TaskService;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-task-service-"));
  database = new AppDatabase({ appDataPath: path.join(tempRoot, "app-data") });
  outbox = new OutboxService(new OutboxRepository(database));
  projects = new ProjectService(new ProjectRegistryRepository(database), outbox);
  tasks = new TaskService(new TaskRepository(database), outbox, projects, { autoRunMock: false });
});

afterEach(async () => {
  database.close();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("TaskService", () => {
  it("starts a project intake workflow and exposes snapshot/live events", async () => {
    const project = await projects.createProject({ rootPath: path.join(tempRoot, "demo"), title: "Demo Thesis" });
    await projects.registerAsset(project.profile.id, { type: "code", title: "代码库", sourcePath: tempRoot });

    const created = await tasks.startProjectIntake(project.profile.id);

    assert.equal(created.length, 3);
    assert.deepEqual(
      created.map((task) => task.status),
      ["running", "queued", "queued"],
    );
    assert.deepEqual(
      created.map((task) => task.title),
      ["解析论文模板", "阅读代码库", "生成论文画像"],
    );

    const snapshot = tasks.tasksSnapshot(project.profile.id);
    assert.equal(snapshot.items.length, 3);
    assert.equal(snapshot.cursor, 4);
    assert.equal(snapshot.items[0]?.input.assetCount, 1);

    const replayed = tasks.tasksLive(project.profile.id, 0);
    assert.deepEqual(
      replayed.map((event) => event.kind),
      ["task.created", "task.created", "task.created", "tasks.intake.started"],
    );
  });

  it("updates task status and emits an incremental task event", async () => {
    const project = await projects.createProject({ rootPath: path.join(tempRoot, "demo"), title: "Demo Thesis" });
    const [firstTask] = await tasks.startProjectIntake(project.profile.id);
    assert.ok(firstTask);

    const updated = tasks.updateTaskStatus(project.profile.id, firstTask.id, "completed", { summary: "done" });

    assert.equal(updated.status, "completed");
    assert.deepEqual(updated.output, { summary: "done" });
    const latestEvent = tasks.tasksLive(project.profile.id, 4).at(-1);
    assert.equal(latestEvent?.kind, "task.status.changed");
    assert.deepEqual(latestEvent?.payload, {
      projectId: project.profile.id,
      taskId: firstTask.id,
      status: "completed",
      title: "解析论文模板",
    });
  });

  it("does not duplicate intake tasks when started again", async () => {
    const project = await projects.createProject({ rootPath: path.join(tempRoot, "demo"), title: "Demo Thesis" });

    const firstRun = await tasks.startProjectIntake(project.profile.id);
    const secondRun = await tasks.startProjectIntake(project.profile.id);

    assert.equal(firstRun.length, 3);
    assert.equal(secondRun.length, 3);
    assert.deepEqual(
      secondRun.map((task) => task.id),
      firstRun.map((task) => task.id),
    );
    assert.equal(tasks.tasksSnapshot(project.profile.id).items.length, 3);
  });
});
