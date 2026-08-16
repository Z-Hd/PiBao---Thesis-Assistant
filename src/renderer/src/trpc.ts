import { QueryClient } from "@tanstack/react-query";
import { createTRPCReact } from "@trpc/react-query";
import { ipcLink } from "trpc-electron/renderer";
import superjson from "superjson";
import type { AppRouter } from "../../trpc/router.js";

export const trpc = createTRPCReact<AppRouter>();
export const queryClient = new QueryClient();

export const trpcClient = trpc.createClient({
  links: [ipcLink({ transformer: superjson })],
});