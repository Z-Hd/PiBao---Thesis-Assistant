import type { BrowserWindow, OpenDialogOptions } from "electron";
import { dialog } from "../electron.js";

export interface ChooseProjectRootResult {
  canceled: boolean;
  path?: string;
}

export interface ChooseAssetPathInput {
  mode: "file" | "directory";
  title?: string;
}

export interface ChooseAssetPathResult {
  canceled: boolean;
  path?: string;
}

export class DialogService {
  async chooseProjectRoot(parentWindow?: BrowserWindow): Promise<ChooseProjectRootResult> {
    const options: OpenDialogOptions = {
      title: "选择论文项目目录",
      properties: ["openDirectory", "createDirectory"],
    };
    const result = parentWindow ? await dialog.showOpenDialog(parentWindow, options) : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths[0] === undefined) {
      return { canceled: true };
    }

    return { canceled: false, path: result.filePaths[0] };
  }

  async chooseAssetPath(input: ChooseAssetPathInput, parentWindow?: BrowserWindow): Promise<ChooseAssetPathResult> {
    const options: OpenDialogOptions = {
      title: input.title ?? (input.mode === "directory" ? "选择材料目录" : "选择材料文件"),
      properties: input.mode === "directory" ? ["openDirectory"] : ["openFile"],
    };
    const result = parentWindow ? await dialog.showOpenDialog(parentWindow, options) : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths[0] === undefined) {
      return { canceled: true };
    }

    return { canceled: false, path: result.filePaths[0] };
  }
}
