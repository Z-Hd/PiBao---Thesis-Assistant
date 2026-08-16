import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { LocalProjectStorage, StoragePathError } from "../src/storage/index.js";

let tempRoot: string;
let projectRoot: string;
let storage: LocalProjectStorage;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-storage-"));
  projectRoot = path.join(tempRoot, "demo-thesis");
  storage = new LocalProjectStorage();
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe("LocalProjectStorage", () => {
  it("creates the thesis project directory structure and default files", async () => {
    const project = await storage.createProject({
      rootPath: projectRoot,
      profile: {
        title: "面向论文写作的多 Agent 系统设计与实现",
        field: "Computer Science",
        school: "Example University",
      },
    });

    assert.equal(project.profile.title, "面向论文写作的多 Agent 系统设计与实现");
    assert.equal(project.profile.status, "drafting");
    assert.deepEqual(project.inventory.assets, []);
    assert.deepEqual(project.chapterMap.chapters, []);
    assert.deepEqual(project.tasks.tasks, []);

    for (const relativePath of [
      ".thesis",
      "draft",
      path.join("references", "papers"),
      path.join("references", "notes"),
      "experiments",
      "figures",
    ]) {
      const entry = await stat(path.join(projectRoot, relativePath));
      assert.equal(entry.isDirectory(), true);
    }

    for (const relativePath of [
      path.join(".thesis", "profile.json"),
      path.join(".thesis", "inventory.json"),
      path.join(".thesis", "chapter-map.json"),
      path.join(".thesis", "tasks.json"),
      path.join(".thesis", "review-report.md"),
    ]) {
      const entry = await stat(path.join(projectRoot, relativePath));
      assert.equal(entry.isFile(), true);
    }
  });

  it("does not overwrite existing project data when createProject is called again", async () => {
    const first = await storage.createProject({
      rootPath: projectRoot,
      profile: { title: "Original Title" },
    });

    await storage.registerAsset(projectRoot, {
      type: "experiment",
      title: "Baseline metrics",
      projectPath: "experiments/baseline.csv",
      tags: ["baseline"],
    });

    const second = await storage.createProject({
      rootPath: projectRoot,
      profile: { title: "Replacement Title" },
    });

    assert.equal(second.profile.id, first.profile.id);
    assert.equal(second.profile.title, "Original Title");
    assert.equal(second.inventory.assets.length, 1);
    assert.equal(second.inventory.assets[0]?.title, "Baseline metrics");
  });

  it("registers assets in inventory.json", async () => {
    await storage.createProject({ rootPath: projectRoot, profile: { title: "Demo" } });

    const asset = await storage.registerAsset(projectRoot, {
      type: "code",
      title: "Backend source code",
      sourcePath: "F:/example/backend",
      notes: "核心工程实现",
      tags: ["system", "implementation"],
    });

    const inventory = await storage.readInventory(projectRoot);
    assert.equal(inventory.assets.length, 1);
    assert.equal(inventory.assets[0]?.id, asset.id);
    assert.equal(inventory.assets[0]?.type, "code");
    assert.deepEqual(inventory.assets[0]?.tags, ["system", "implementation"]);
  });

  it("saves and reads chapter drafts", async () => {
    await storage.createProject({ rootPath: projectRoot, profile: { title: "Demo" } });

    const relativePath = await storage.saveDraft(projectRoot, {
      chapterId: "chapter-1-introduction",
      content: "# 绪论\n\n这里是第一章草稿。\n",
    });

    assert.equal(relativePath, "draft/chapter-1-introduction.md");
    assert.equal(await storage.readDraft(projectRoot, "chapter-1-introduction"), "# 绪论\n\n这里是第一章草稿。\n");
    assert.equal(await readFile(path.join(projectRoot, relativePath), "utf8"), "# 绪论\n\n这里是第一章草稿。\n");
  });

  it("appends agent tasks to tasks.json", async () => {
    await storage.createProject({ rootPath: projectRoot, profile: { title: "Demo" } });

    const task = await storage.appendTask(projectRoot, {
      type: "outline",
      status: "queued",
      input: { projectId: "demo" },
      events: [{ at: new Date(0).toISOString(), message: "queued" }],
      outputPaths: [],
    });

    const taskLog = await storage.readTasks(projectRoot);
    assert.equal(taskLog.tasks.length, 1);
    assert.equal(taskLog.tasks[0]?.id, task.id);
    assert.equal(taskLog.tasks[0]?.type, "outline");
  });

  it("rejects unsafe project-relative paths and chapter ids", async () => {
    await storage.createProject({ rootPath: projectRoot, profile: { title: "Demo" } });

    await assert.rejects(
      () =>
        storage.registerAsset(projectRoot, {
          type: "draft",
          title: "Escaping asset",
          projectPath: "../outside.md",
        }),
      StoragePathError,
    );

    await assert.rejects(
      () => storage.saveDraft(projectRoot, { chapterId: "../outside", content: "bad" }),
      StoragePathError,
    );
  });
});