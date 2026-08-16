import { createRequire } from "node:module";
import { join } from "node:path";
import { BrowserWindow, app, shell } from "./electron.js";
import type { createIPCHandler as createIPCHandlerType } from "trpc-electron/main";

const require = createRequire(import.meta.url);
const { createIPCHandler } = require("trpc-electron/main") as {
  createIPCHandler: typeof createIPCHandlerType;
};
import { getAppServices } from "./services/app-services.js";
import { appRouter } from "../trpc/router.js";

const ipcHandler = createIPCHandler({
  router: appRouter,
  createContext: async ({ event }) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window === null ? { services: getAppServices() } : { services: getAppServices(), window };
  },
});

function createMainWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "PiBao Thesis Assistant",
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  ipcHandler.attachWindow(mainWindow);
  mainWindow.on("closed", () => ipcHandler.detachWindow(mainWindow));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});