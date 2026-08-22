import { app } from "../electron.js";
import { AppDatabase } from "../db/app-database.js";
import { AgentRepository } from "../repositories/agent-repository.js";
import { ArtifactRepository } from "../repositories/artifact-repository.js";
import { ExecutionRepository } from "../repositories/execution-repository.js";
import { OutboxRepository } from "../repositories/outbox-repository.js";
import { ProjectRegistryRepository } from "../repositories/project-registry-repository.js";
import { TaskRepository } from "../repositories/task-repository.js";
import { TranscriptRepository } from "../repositories/transcript-repository.js";
import { UserFactRepository } from "../repositories/user-fact-repository.js";
import { DialogService } from "./dialog-service.js";
import { ExecutionService } from "./execution-service.js";
import { OutboxService } from "./outbox-service.js";
import { seedBuiltinAgents } from "./agent-seeds.js";
import { ProjectService } from "./project-service.js";
import { TaskService } from "./task-service.js";

// ============================================================================
// Composition root：统一装配 repositories → services。
// repositories 同时对外暴露，供 Milestone 4 的 Agent 执行层复用。
// ============================================================================

export interface AppRepositories {
  outbox: OutboxRepository;
  projectRegistry: ProjectRegistryRepository;
  tasks: TaskRepository;
  agents: AgentRepository;
  executions: ExecutionRepository;
  artifacts: ArtifactRepository;
  userFacts: UserFactRepository;
  transcripts: TranscriptRepository;
}

export interface AppServices {
  database: AppDatabase;
  repositories: AppRepositories;
  dialogs: DialogService;
  outbox: OutboxService;
  projects: ProjectService;
  tasks: TaskService;
  executions: ExecutionService;
}

let services: AppServices | undefined;

export function createAppServices(appDataPath = app.getPath("userData")): AppServices {
  const database = new AppDatabase({ appDataPath });

  const repositories: AppRepositories = {
    outbox: new OutboxRepository(database),
    projectRegistry: new ProjectRegistryRepository(database),
    tasks: new TaskRepository(database),
    agents: new AgentRepository(database),
    executions: new ExecutionRepository(database),
    artifacts: new ArtifactRepository(database),
    userFacts: new UserFactRepository(database),
    transcripts: new TranscriptRepository(database),
  };

  const outbox = new OutboxService(repositories.outbox);
  seedBuiltinAgents(repositories.agents);
  const projects = new ProjectService(repositories.projectRegistry, outbox);
  return {
    database,
    repositories,
    dialogs: new DialogService(),
    outbox,
    projects,
    tasks: new TaskService(repositories.tasks, outbox, projects),
    executions: new ExecutionService(
      repositories.agents,
      repositories.executions,
      repositories.artifacts,
      repositories.userFacts,
      repositories.transcripts,
      outbox,
    ),
  };
}

export function getAppServices(): AppServices {
  services ??= createAppServices();
  return services;
}

export function resetAppServicesForTests(nextServices?: AppServices): void {
  services?.database.close();
  services = nextServices;
}
