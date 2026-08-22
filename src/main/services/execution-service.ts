import type { AgentExecution, AgentRecord, Artifact, UserConfirmation } from "../../domain/index.js";
import type { AgentRepository } from "../repositories/agent-repository.js";
import type { ArtifactRepository } from "../repositories/artifact-repository.js";
import type { ExecutionRepository } from "../repositories/execution-repository.js";
import type { TranscriptRepository } from "../repositories/transcript-repository.js";
import type { UserFactRepository } from "../repositories/user-fact-repository.js";
import type { EventBucket, OutboxEvent } from "./outbox-service.js";
import { OutboxService } from "./outbox-service.js";

// ============================================================================
// ExecutionService：Agent 执行事实的编排层（当前由 mock runner 驱动）
// ----------------------------------------------------------------------------
// 写库路径与事件语义即 Milestone 4 PI Adapter 的骨架：届时只替换
// mock 执行体，repository 写入与 outbox 事件不变。
// 事务约定：本层不自开事务，写入均委托 repository。
// ============================================================================

export interface ExecutionServiceOptions {
  mockStepDelayMs?: number;
}

export interface StartMockExecutionOptions {
  userInputId?: string;
}

export interface ExecutionsSnapshot {
  bucket: EventBucket;
  cursor: number;
  items: AgentExecution[];
}

const artifactKindByRole: Record<string, string> = {
  "deep-research": "literature-survey",
  "code-reader": "code-analysis",
  diagram: "diagram-spec",
  writing: "chapter-draft",
  "user-interaction": "interaction-summary",
};

function executionsBucket(projectId: string): EventBucket {
  return { kind: "executions", id: projectId };
}

export class ExecutionService {
  private readonly mockStepDelayMs: number;

  constructor(
    private readonly agents: AgentRepository,
    private readonly executions: ExecutionRepository,
    private readonly artifacts: ArtifactRepository,
    private readonly userFacts: UserFactRepository,
    private readonly transcripts: TranscriptRepository,
    private readonly outbox: OutboxService,
    options: ExecutionServiceOptions = {},
  ) {
    this.mockStepDelayMs = options.mockStepDelayMs ?? 600;
  }

  listAgents(options: { includeDisabled?: boolean } = {}): AgentRecord[] {
    return this.agents.list(options);
  }

  toggleAgent(agentId: string): AgentRecord {
    const current = this.agents.get(agentId);
    return this.agents.setEnabled(agentId, !current.enabled);
  }

  startMockExecution(projectId: string, agentId: string, options: StartMockExecutionOptions = {}): AgentExecution {
    const agent = this.agents.get(agentId);
    const execution = this.executions.insert({ projectId, agentId, status: "running", input: { agentRole: agent.role } });

    this.outbox.append(executionsBucket(projectId), "execution.started", {
      projectId,
      executionId: execution.id,
      agentId,
      agentName: agent.name,
    });

    this.scheduleMockRun(projectId, agent, execution.id, options.userInputId);
    return execution;
  }

  executionsSnapshot(projectId: string): ExecutionsSnapshot {
    return {
      bucket: executionsBucket(projectId),
      cursor: this.outbox.latestSeq(executionsBucket(projectId)),
      items: this.executions.listByProject(projectId),
    };
  }

  executionsLive(projectId: string, afterSeq: number): OutboxEvent[] {
    return this.outbox.listAfter(executionsBucket(projectId), afterSeq);
  }

  onExecutionsEvent(projectId: string, listener: (event: OutboxEvent) => void): () => void {
    return this.outbox.subscribe(executionsBucket(projectId), listener);
  }

  listArtifacts(projectId: string): Artifact[] {
    return this.artifacts.listByProject(projectId);
  }

  listPendingConfirmations(projectId: string): UserConfirmation[] {
    return this.userFacts.listConfirmations(projectId, { status: "pending" });
  }

  decideConfirmation(confirmationId: string, decision: "confirmed" | "rejected", note?: string): UserConfirmation {
    const current = this.userFacts.getConfirmation(confirmationId);
    const decided = this.userFacts.decideConfirmation(
      confirmationId,
      decision,
      ...(note !== undefined ? [note] : []),
    );
    this.outbox.append(executionsBucket(current.projectId), "confirmation.decided", {
      projectId: current.projectId,
      confirmationId,
      status: decision,
    });
    return decided;
  }

  private scheduleMockRun(projectId: string, agent: AgentRecord, executionId: string, userInputId?: string): void {
    const steps: Array<() => void> = [
      () => this.mockTranscriptStep(projectId, executionId, agent),
      () => this.mockArtifactStep(projectId, executionId, agent, userInputId),
    ];

    steps.forEach((step, index) => {
      const timer = setTimeout(() => {
        try {
          step();
        } catch (error) {
          this.failExecution(projectId, executionId, error);
        }
      }, this.mockStepDelayMs * (index + 1));
      timer.unref?.();
    });
  }

  private mockTranscriptStep(projectId: string, executionId: string, agent: AgentRecord): void {
    const run = this.transcripts.startRun({ transcriptId: executionId, provider: "mock" });
    this.transcripts.appendItems([
      {
        transcriptId: executionId,
        runId: run.id,
        seq: 1,
        role: "user",
        type: "message",
        content: { text: `请执行 ${agent.role} 任务` },
      },
      {
        transcriptId: executionId,
        runId: run.id,
        seq: 2,
        role: "assistant",
        type: "message",
        content: { text: `已按 ${agent.role} 角色完成 mock 执行` },
      },
    ]);
    this.transcripts.appendEvents([
      { transcriptId: executionId, runId: run.id, seq: 1, type: "token.usage", payload: { input: 32, output: 48 } },
    ]);
  }

  private mockArtifactStep(projectId: string, executionId: string, agent: AgentRecord, userInputId?: string): void {
    const kind = artifactKindByRole[agent.role] ?? "note";
    const artifact = this.artifacts.insert({
      projectId,
      agentId: agent.id,
      executionId,
      kind,
      title: `${agent.name} 的 mock 产出`,
      contentRef: { summary: `由 ${agent.role} 角色 mock 生成的${kind}产出` },
      ...(userInputId !== undefined ? { sourceRefs: [userInputId] } : {}),
    });

    this.outbox.append(executionsBucket(projectId), "artifact.created", {
      projectId,
      executionId,
      artifactId: artifact.id,
      kind,
    });

    const run = this.transcripts.listRunsByTranscript(executionId).at(-1);
    if (run !== undefined) this.transcripts.updateRun(run.id, { status: "completed" });

    this.executions.update(executionId, { status: "completed", output: { artifactId: artifact.id } });
    this.outbox.append(executionsBucket(projectId), "execution.completed", {
      projectId,
      executionId,
      status: "completed",
    });

    if (agent.role === "writing") {
      const confirmation = this.userFacts.insertConfirmation({
        projectId,
        artifactId: artifact.id,
        subject: "草稿要点确认",
        question: "以下 mock 草稿要点是否准确，可以作为后续写作的事实？",
      });
      this.outbox.append(executionsBucket(projectId), "confirmation.requested", {
        projectId,
        confirmationId: confirmation.id,
        artifactId: artifact.id,
      });
    }
  }

  private failExecution(projectId: string, executionId: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.executions.update(executionId, { status: "failed", error: message });
    this.outbox.append(executionsBucket(projectId), "execution.completed", {
      projectId,
      executionId,
      status: "failed",
      error: message,
    });
  }
}
