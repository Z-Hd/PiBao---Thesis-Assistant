import type { BrowserWindow } from "../main/electron.js";
import { initTRPC } from "@trpc/server";
import superjson from "superjson";
import type { AppServices } from "../main/services/app-services.js";

export interface TRPCContext {
  services: AppServices;
  window?: BrowserWindow;
}

const t = initTRPC.context<TRPCContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;