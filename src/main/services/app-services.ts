import { app } from "../electron.js";
import { AppDatabase } from "../db/app-database.js";
import { DialogService } from "./dialog-service.js";
import { OutboxService } from "./outbox-service.js";
import { ProjectService } from "./project-service.js";
import { TaskService } from "./task-service.js";

export interface AppServices {
  database: AppDatabase;
  dialogs: DialogService;
  outbox: OutboxService;
  projects: ProjectService;
  tasks: TaskService;
}

let services: AppServices | undefined;

export function createAppServices(appDataPath = app.getPath("userData")): AppServices {
  const database = new AppDatabase({ appDataPath });
  const outbox = new OutboxService(database);
  const projects = new ProjectService(database, outbox);
  return {
    database,
    dialogs: new DialogService(),
    outbox,
    projects,
    tasks: new TaskService(database, outbox, projects),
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
