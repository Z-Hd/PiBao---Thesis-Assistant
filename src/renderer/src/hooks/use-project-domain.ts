import { useMemo, useState } from "react";
import type { OutboxEvent } from "../../../main/services/outbox-service.js";
import { trpc } from "../trpc.js";

export function useProjectsDomain() {
  const snapshot = trpc.projects.snapshot.useQuery();
  const [liveCursor, setLiveCursor] = useState(0);
  const afterSeq = snapshot.data?.cursor ?? liveCursor;

  trpc.projects.live.useSubscription(
    { afterSeq },
    {
      enabled: snapshot.data !== undefined,
      onData(event) {
        const outboxEvent = event as OutboxEvent;
        setLiveCursor((current) => Math.max(current, outboxEvent.bucketSeq));
        void snapshot.refetch();
      },
    },
  );

  return useMemo(
    () => ({
      projects: snapshot.data?.items ?? [],
      cursor: Math.max(snapshot.data?.cursor ?? 0, liveCursor),
      isLoading: snapshot.isLoading,
      error: snapshot.error,
      refetch: snapshot.refetch,
    }),
    [snapshot.data?.items, snapshot.data?.cursor, snapshot.isLoading, snapshot.error, snapshot.refetch, liveCursor],
  );
}

export function useProjectDomain(projectId: string | undefined) {
  const utils = trpc.useUtils();
  const snapshot = trpc.project.snapshot.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });
  const [liveCursor, setLiveCursor] = useState(0);
  const afterSeq = snapshot.data?.cursor ?? liveCursor;

  trpc.project.live.useSubscription(
    { projectId: projectId ?? "", afterSeq },
    {
      enabled: projectId !== undefined && snapshot.data !== undefined,
      onData(event) {
        const outboxEvent = event as OutboxEvent;
        setLiveCursor((current) => Math.max(current, outboxEvent.bucketSeq));
        void snapshot.refetch();
        if (projectId !== undefined) void utils.drafts.get.invalidate({ projectId });
      },
    },
  );

  return useMemo(
    () => ({
      project: snapshot.data?.project,
      cursor: Math.max(snapshot.data?.cursor ?? 0, liveCursor),
      isLoading: snapshot.isLoading,
      error: snapshot.error,
      refetch: snapshot.refetch,
    }),
    [snapshot.data?.project, snapshot.data?.cursor, snapshot.isLoading, snapshot.error, snapshot.refetch, liveCursor],
  );
}

export function useAssetsDomain(projectId: string | undefined) {
  const snapshot = trpc.assets.snapshot.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });
  const [liveCursor, setLiveCursor] = useState(0);
  const afterSeq = snapshot.data?.cursor ?? liveCursor;

  trpc.assets.live.useSubscription(
    { projectId: projectId ?? "", afterSeq },
    {
      enabled: projectId !== undefined && snapshot.data !== undefined,
      onData(event) {
        const outboxEvent = event as OutboxEvent;
        setLiveCursor((current) => Math.max(current, outboxEvent.bucketSeq));
        void snapshot.refetch();
      },
    },
  );

  return useMemo(
    () => ({
      assets: snapshot.data?.inventory.assets ?? [],
      cursor: Math.max(snapshot.data?.cursor ?? 0, liveCursor),
      isLoading: snapshot.isLoading,
      error: snapshot.error,
      refetch: snapshot.refetch,
    }),
    [snapshot.data?.inventory.assets, snapshot.data?.cursor, snapshot.isLoading, snapshot.error, snapshot.refetch, liveCursor],
  );
}
export function useTasksDomain(projectId: string | undefined) {
  const snapshot = trpc.tasks.snapshot.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });
  const [liveCursor, setLiveCursor] = useState(0);
  const afterSeq = snapshot.data?.cursor ?? liveCursor;

  trpc.tasks.live.useSubscription(
    { projectId: projectId ?? "", afterSeq },
    {
      enabled: projectId !== undefined && snapshot.data !== undefined,
      onData(event) {
        const outboxEvent = event as OutboxEvent;
        setLiveCursor((current) => Math.max(current, outboxEvent.bucketSeq));
        void snapshot.refetch();
      },
    },
  );

  return useMemo(
    () => ({
      tasks: snapshot.data?.items ?? [],
      cursor: Math.max(snapshot.data?.cursor ?? 0, liveCursor),
      isLoading: snapshot.isLoading,
      error: snapshot.error,
      refetch: snapshot.refetch,
    }),
    [snapshot.data?.items, snapshot.data?.cursor, snapshot.isLoading, snapshot.error, snapshot.refetch, liveCursor],
  );
}

export function useExecutionsDomain(projectId: string | undefined) {
  const utils = trpc.useUtils();
  const snapshot = trpc.executions.snapshot.useQuery({ projectId: projectId ?? "" }, { enabled: projectId !== undefined });
  const [liveCursor, setLiveCursor] = useState(0);
  const afterSeq = snapshot.data?.cursor ?? liveCursor;

  trpc.executions.live.useSubscription(
    { projectId: projectId ?? "", afterSeq },
    {
      enabled: projectId !== undefined && snapshot.data !== undefined,
      onData(event) {
        const outboxEvent = event as OutboxEvent;
        setLiveCursor((current) => Math.max(current, outboxEvent.bucketSeq));
        void snapshot.refetch();
        if (projectId !== undefined) {
          void utils.executions.artifacts.invalidate({ projectId });
          void utils.executions.pendingConfirmations.invalidate({ projectId });
        }
      },
    },
  );

  return useMemo(
    () => ({
      executions: snapshot.data?.items ?? [],
      cursor: Math.max(snapshot.data?.cursor ?? 0, liveCursor),
      isLoading: snapshot.isLoading,
      error: snapshot.error,
      refetch: snapshot.refetch,
    }),
    [snapshot.data?.items, snapshot.data?.cursor, snapshot.isLoading, snapshot.error, snapshot.refetch, liveCursor],
  );
}
