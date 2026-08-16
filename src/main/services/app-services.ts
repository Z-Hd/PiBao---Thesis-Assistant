import { app } from "../electron.js";
import { AppDatabase } from "../db/app-database.js";
import { DialogService } from "./dialog-service.js";
import { OutboxService } from "./outbox-service.js";
import { ProjectService } from "./project-service.js";

export interface AppServices {
  database: AppDatabase;
  dialogs: DialogService;
  outbox: OutboxService;
  projects: ProjectService;
}

let services: AppServices | undefined;

export function createAppServices(appDataPath = app.getPath("userData")): AppServices {
  const database = new AppDatabase({ appDataPath });
  const outbox = new OutboxService(database);
  return {
    database,
    dialogs: new DialogService(),
    outbox,
    projects: new ProjectService(database, outbox),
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