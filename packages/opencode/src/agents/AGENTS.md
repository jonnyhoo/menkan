# AGENTS KNOWLEDGE BASE

## OVERVIEW

**Single Entry Point Architecture**: Sisyphus is the ONLY user-facing agent. All other agents are internal specialists accessible only via `sisyphus_task()` delegation.

## ARCHITECTURE

```
┌─────────────────────────────────────────────────────┐
│                    Sisyphus                         │
│              (唯一用户入口，最高权限)                │
├─────────────────────────────────────────────────────┤
│  行为：                                             │
│  • 琐碎任务 → 直接工具                              │
│  • 专业任务 → 派给内部 agent                        │
│  • 规划模式 → 通过 skills=["planning"] 触发        │
│  • 兜底     → agent 失败时自己上                   │
└───────────────────┬─────────────────────────────────┘
                    │ sisyphus_task()
    ┌───────────────┼───────────────┐
    ↓               ↓               ↓
┌────────┐   ┌──────────┐   ┌────────────┐
│ oracle │   │ explore  │   │ librarian  │  ... (内部专家)
└────────┘   └──────────┘   └────────────┘
```

## FILE STRUCTURE

```
agents/
├── orchestrator-sisyphus.ts # Main Sisyphus prompt (full orchestration)
├── sisyphus-junior.ts       # Junior variant for delegated tasks
├── oracle.ts                # Strategic advisor (GPT-5.2)
├── librarian.ts             # Multi-repo research
├── explore.ts               # Fast codebase grep
├── frontend-ui-ux-engineer.ts  # UI generation
├── document-writer.ts       # Technical docs
├── multimodal-looker.ts     # PDF/image analysis
├── metis.ts                 # Plan Consultant (internal)
├── momus.ts                 # Plan Reviewer (internal)
├── code-simplifier.ts       # Code simplification
├── types.ts                 # Type definitions
├── utils.ts                 # createBuiltinAgents()
└── index.ts                 # Internal agents export
```

## AGENT ROLES

| Agent | Access | Purpose |
|-------|--------|--------|
| **Sisyphus** | User-facing | Main orchestrator - delegates or executes directly |
| oracle | Internal | Read-only consultation, architecture decisions |
| librarian | Internal | External docs, OSS research |
| explore | Internal | Codebase exploration |
| frontend-ui-ux-engineer | Internal | Visual/UI work |
| document-writer | Internal | Technical writing |
| multimodal-looker | Internal | PDF/image analysis |
| Metis | Internal | Plan consultation |
| Momus | Internal | Plan review |
| code-simplifier | Internal | Code simplification |

## HOW TO ADD AN AGENT

1. Create `src/agents/my-agent.ts`:
   ```typescript
   import type { AgentConfig } from "@opencode-ai/sdk"
   
   export const myAgent: AgentConfig = {
     model: "provider/model-name",
     temperature: 0.1,
     system: "Agent system prompt...",
     tools: { include: ["tool1", "tool2"] },  // or exclude: [...]
   }
   ```
2. Add to `builtinAgents` in `src/agents/index.ts`
3. Update `types.ts` if adding new config options

## AGENT CONFIG OPTIONS

| Option | Type | Description |
|--------|------|-------------|
| model | string | Model identifier (provider/model-name) |
| temperature | number | 0.0-1.0, most use 0.1 for consistency |
| system | string | System prompt (can be multiline template literal) |
| tools | object | `{ include: [...] }` or `{ exclude: [...] }` |
| top_p | number | Optional nucleus sampling |
| maxTokens | number | Optional max output tokens |

## MODEL FALLBACK LOGIC

`createBuiltinAgents()` in utils.ts handles model fallback:

1. Check user config override (`agents.{name}.model`)
2. Check installer settings (claude max20, gemini antigravity)
3. Use default model

**Fallback order for explore**:
- If gemini antigravity enabled → `google/gemini-3-flash`
- If claude max20 enabled → `anthropic/claude-haiku-4-5`
- Default → `opencode/grok-code` (free)

## ANTI-PATTERNS (AGENTS)

- **High temperature**: Don't use >0.3 for code-related agents
- **Broad tool access**: Prefer explicit `include` over unrestricted access
- **Monolithic prompts**: Keep prompts focused; delegate to specialized agents
- **Missing fallbacks**: Consider free/cheap fallbacks for rate-limited models

## SHARED PROMPTS

- **build-prompt.ts**: Base prompt for build agents (OpenCode default + Sisyphus variants)
- **plan-prompt.ts**: Base prompt for plan agents (legacy)
- **prometheus-prompt.ts**: System prompt for Prometheus (Planner) agent
- **metis.ts**: Metis (Plan Consultant) agent for pre-planning analysis

Used by `src/index.ts` when creating Builder-Sisyphus and Prometheus (Planner) variants.
