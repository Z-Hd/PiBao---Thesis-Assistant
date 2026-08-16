import { createRequire } from "node:module";
import type * as Electron from "electron";

const require = createRequire(import.meta.url);
const electron = require("electron") as typeof Electron;

export const app = electron.app;
export const BrowserWindow = electron.BrowserWindow;
export const dialog = electron.dialog;
export const shell = electron.shell;

export type BrowserWindow = Electron.BrowserWindow;
export type OpenDialogOptions = Electron.OpenDialogOptions;