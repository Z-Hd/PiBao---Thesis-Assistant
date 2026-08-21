import { observable } from "@trpc/server/observable";
import { z } from "zod";
import type { AssetType } from "../domain/index.js";
import { publicProcedure, router } from "./context.js";

const assetTypeSchema = z.enum(["code", "experiment", "reference", "draft", "template", "note"] satisfies [AssetType, ...AssetType[]]);

const projectIdInput = z.object({ projectId: z.string().min(1) });
const liveInput = z.object({ afterSeq: z.number().int().nonnegative().default(0) });
const projectLiveInput = projectIdInput.extend({ afterSeq: z.number().int().nonnegative().default(0) });

export const appRouter = router({
  health: publicProcedure.query(() => ({ status: "ok" as const, now: new Date() })),

  projects: router({
    chooseRoot: publicProcedure.mutation(({ ctx }) => ctx.services.dialogs.chooseProjectRoot(ctx.window)),

    create: publicProcedure
      .input(
        z.object({
          rootPath: z.string().min(1),
          title: z.string().min(1),
          field: z.string().optional(),
          school: z.string().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.services.projects.createProject({
          rootPath: input.rootPath,
          title: input.title,
          ...(input.field !== undefined ? { field: input.field } : {}),
          ...(input.school !== undefined ? { school: input.school } : {}),
        }),
      ),

    openExisting: publicProcedure
      .input(z.object({ rootPath: z.string().min(1) }))
      .mutation(({ ctx, input }) => ctx.services.projects.openExistingProject(input.rootPath)),

    get: publicProcedure.input(projectIdInput).query(({ ctx, input }) => ctx.services.projects.getProject(input.projectId)),

    snapshot: publicProcedure.query(({ ctx }) => ctx.services.projects.projectsSnapshot()),

    live: publicProcedure.input(liveInput).subscription(({ ctx, input }) =>
      observable((emit) => {
        for (const event of ctx.services.projects.projectsLive(input.afterSeq)) emit.next(event);
        return ctx.services.projects.onProjectsEvent((event) => emit.next(event));
      }),
    ),
  }),

  project: router({
    snapshot: publicProcedure
      .input(projectIdInput)
      .query(({ ctx, input }) => ctx.services.projects.projectSnapshot(input.projectId)),

    live: publicProcedure.input(projectLiveInput).subscription(({ ctx, input }) =>
      observable((emit) => {
        for (const event of ctx.services.projects.projectLive(input.projectId, input.afterSeq)) emit.next(event);
        return ctx.services.projects.onProjectEvent(input.projectId, (event) => emit.next(event));
      }),
    ),
  }),

  assets: router({
    choosePath: publicProcedure
      .input(z.object({ mode: z.enum(["file", "directory"]), title: z.string().optional() }))
      .mutation(({ ctx, input }) =>
        ctx.services.dialogs.chooseAssetPath(
          {
            mode: input.mode,
            ...(input.title !== undefined ? { title: input.title } : {}),
          },
          ctx.window,
        ),
      ),

    snapshot: publicProcedure
      .input(projectIdInput)
      .query(({ ctx, input }) => ctx.services.projects.assetsSnapshot(input.projectId)),

    live: publicProcedure.input(projectLiveInput).subscription(({ ctx, input }) =>
      observable((emit) => {
        for (const event of ctx.services.projects.assetsLive(input.projectId, input.afterSeq)) emit.next(event);
        return ctx.services.projects.onAssetsEvent(input.projectId, (event) => emit.next(event));
      }),
    ),

    register: publicProcedure
      .input(
        projectIdInput.extend({
          type: assetTypeSchema,
          title: z.string().min(1),
          sourcePath: z.string().optional(),
          projectPath: z.string().optional(),
          notes: z.string().optional(),
          tags: z.array(z.string()).optional(),
        }),
      )
      .mutation(({ ctx, input }) => {
        return ctx.services.projects.registerAsset(input.projectId, {
          type: input.type,
          title: input.title,
          ...(input.sourcePath !== undefined ? { sourcePath: input.sourcePath } : {}),
          ...(input.projectPath !== undefined ? { projectPath: input.projectPath } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
        });
      }),
  }),


  tasks: router({
    startIntake: publicProcedure
      .input(projectIdInput)
      .mutation(({ ctx, input }) => ctx.services.tasks.startProjectIntake(input.projectId)),

    snapshot: publicProcedure
      .input(projectIdInput)
      .query(({ ctx, input }) => ctx.services.tasks.tasksSnapshot(input.projectId)),

    live: publicProcedure.input(projectLiveInput).subscription(({ ctx, input }) =>
      observable((emit) => {
        for (const event of ctx.services.tasks.tasksLive(input.projectId, input.afterSeq)) emit.next(event);
        return ctx.services.tasks.onTasksEvent(input.projectId, (event) => emit.next(event));
      }),
    ),
  }),

  drafts: router({
    save: publicProcedure
      .input(projectIdInput.extend({ chapterId: z.string().min(1), content: z.string() }))
      .mutation(({ ctx, input }) => ctx.services.projects.saveDraft(input.projectId, input)),

    get: publicProcedure
      .input(projectIdInput.extend({ chapterId: z.string().min(1) }))
      .query(({ ctx, input }) => ctx.services.projects.getDraft(input.projectId, input.chapterId)),
  }),
});

export type AppRouter = typeof appRouter;
