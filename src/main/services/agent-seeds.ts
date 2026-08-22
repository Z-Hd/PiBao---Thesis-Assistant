import type { RegisterAgentInput } from "../../domain/index.js";
import type { AgentRepository } from "../repositories/agent-repository.js";

// ============================================================================
// builtin Agent 播种
// ----------------------------------------------------------------------------
// 平权注册表的初始编制：角色清单是数据不是代码。按 name 幂等播种，
// 用户停用或删除后不会自动复活。
// ============================================================================

export const builtinAgents: RegisterAgentInput[] = [
  {
    name: "deep-researcher",
    role: "deep-research",
    description: "收集国内外研究现状与文献资料，产出研究综述素材",
    source: "builtin",
    promptConfig: { style: "survey", citationRequired: true },
  },
  {
    name: "code-reader",
    role: "code-reader",
    description: "阅读代码库，提炼模块结构、技术路线与实现证据",
    source: "builtin",
    promptConfig: { style: "evidence-based" },
  },
  {
    name: "diagram-maker",
    role: "diagram",
    description: "根据研究内容产出图表规格与绘图说明",
    source: "builtin",
    promptConfig: { style: "figure-spec" },
  },
  {
    name: "draft-writer",
    role: "writing",
    description: "撰写科研/毕业论文文本草稿，关键要点需用户确认",
    source: "builtin",
    promptConfig: { style: "academic", confirmationRequired: true },
  },
  {
    name: "user-interaction",
    role: "user-interaction",
    description: "接收用户想法并转述系统进展，是用户与事实层的接口",
    source: "builtin",
    promptConfig: { style: "conversational" },
  },
];

export function seedBuiltinAgents(agents: AgentRepository): void {
  for (const input of builtinAgents) {
    if (agents.getByName(input.name) === undefined) {
      agents.insert(input);
    }
  }
}
