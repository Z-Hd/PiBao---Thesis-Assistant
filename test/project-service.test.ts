import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { LocalProjectStorage } from "../src/storage/index.js";
import { AppDatabase } from "../src/main/db/app-database.js";
import { OutboxRepository } from "../src/main/repositories/outbox-repository.js";
import { ProjectRegistryRepository } from "../src/main/repositories/project-registry-repository.js";
import { OutboxService } from "../src/main/services/outbox-service.js";
import { ProjectService } from "../src/main/services/project-service.js";

let tempRoot: string;
let database: AppDatabase;
let outbox: OutboxService;
let projects: ProjectService;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), "thesis-project-service-"));
  database = new AppDatabase({ appDataPath: path.join(tempRoot, "app-data") });
  outbox = new OutboxService(new OutboxRepository(database));
  projects = new ProjectService(new ProjectRegistryRepository(database), outbox);
});

afterEach(async () => {
  database.close();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("ProjectService", () => {
  it("creates a project, registers it in SQLite, and emits project events", async () => {
    const project = await projects.createProject({
      rootPath: path.join(tempRoot, "demo"),
      title: "Demo Thesis",
      field: "Computer Science",
    });

    const snapshot = projects.projectsSnapshot();
    assert.equal(snapshot.items.length, 1);
    assert.equal(snapshot.items[0]?.id, project.profile.id);
    assert.equal(snapshot.items[0]?.title, "Demo Thesis");
    assert.equal(snapshot.cursor, 1);

    const projectEvents = projects.projectLive(project.profile.id, 0);
    assert.equal(projectEvents.length, 1);
    assert.equal(projectEvents[0]?.kind, "project.snapshot.changed");
    assert.deepEqual(projectEvents[0]?.payload, { id: project.profile.id, reason: "project.created" });
  });

  it("opens an existing thesis project and upserts it into the registry", async () => {
    const rootPath = path.join(tempRoot, "existing");
    const storage = new LocalProjectStorage();
    const existing = await storage.createProject({ rootPath, profile: { title: "Existing Thesis" } });

    const opened = await projects.openExistingProject(rootPath);

    assert.equal(opened.profile.id, existing.profile.id);
    assert.equal(opened.profile.title, "Existing Thesis");
    assert.equal(projects.projectsSnapshot().items[0]?.rootPath, opened.rootPath);
    assert.equal(projects.projectLive(opened.profile.id, 0)[0]?.kind, "project.snapshot.changed");
  });

  it("saves and reads drafts through the service layer", async () => {
    const project = await projects.createProject({ rootPath: path.join(tempRoot, "demo"), title: "Demo Thesis" });

    const saved = await projects.saveDraft(project.profile.id, {
      chapterId: "chapter-1-introduction",
      content: "# Introduction\n",
    });
    const loaded = await projects.getDraft(project.profile.id, "chapter-1-introduction");

    assert.equal(saved.draftPath, "draft/chapter-1-introduction.md");
    assert.equal(loaded.content, "# Introduction\n");
    const latestEvent = projects.projectLive(project.profile.id, 1).at(-1);
    assert.equal(latestEvent?.kind, "draft.saved");
  });

  it("registers assets through the service layer", async () => {
    const project = await projects.createProject({ rootPath: path.join(tempRoot, "demo"), title: "Demo Thesis" });

    const asset = await projects.registerAsset(project.profile.id, {
      type: "reference",
      title: "Core paper",
      projectPath: "references/notes/core-paper.md",
      tags: ["related-work"],
    });
    const loaded = await projects.getProject(project.profile.id);

    assert.equal(loaded.inventory.assets[0]?.id, asset.id);
    assert.equal(loaded.inventory.assets[0]?.title, "Core paper");
    assert.equal(projects.projectLive(project.profile.id, 1).at(-1)?.kind, "asset.registered");
    const assetsSnapshot = await projects.assetsSnapshot(project.profile.id);
    assert.equal(assetsSnapshot.inventory.assets.length, 1);
    assert.equal(assetsSnapshot.cursor, 1);
    assert.equal(projects.assetsLive(project.profile.id, 0)[0]?.kind, "asset.registered");
  });
});