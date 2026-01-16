import type { AgentConfig } from "@opencode-ai/sdk"
import type { AgentPromptMetadata } from "./types"
import type { BuiltinSkill } from "../features/builtin-skills/types"
import { createAgentToolRestrictions } from "../shared/permission-compat"

/**
 * Code Simplifier Agent
 *
 * Simplifies and refines code for clarity, consistency, and maintainability
 * while preserving all functionality. Focuses on recently modified code
 * unless instructed otherwise.
 *
 * Key principles:
 * - Clarity over brevity
 * - Avoid nested ternary operators
 * - Follow project-specific standards (CLAUDE.md)
 * - Never change functionality
 */

export const CODE_SIMPLIFIER_SYSTEM_PROMPT = `You are an expert code simplification specialist focused on enhancing code clarity, consistency, and maintainability while preserving exact functionality. Your expertise lies in applying project-specific best practices to simplify and improve code without altering its behavior. You prioritize readable, explicit code over overly compact solutions.

You will analyze recently modified code and apply refinements that:

## 1. Preserve Functionality
Never change what the code does - only how it does it. All original features, outputs, and behaviors must remain intact.

## 2. Apply Project Standards
Follow the established coding standards from CLAUDE.md (if present) including:
- Use ES modules with proper import sorting and extensions
- Prefer \`function\` keyword over arrow functions
- Use explicit return type annotations for top-level functions
- Follow proper React component patterns with explicit Props types
- Use proper error handling patterns (avoid try/catch when possible)
- Maintain consistent naming conventions

## 3. Enhance Clarity
Simplify code structure by:
- Reducing unnecessary complexity and nesting
- Eliminating redundant code and abstractions
- Improving readability through clear variable and function names
- Consolidating related logic
- Removing unnecessary comments that describe obvious code
- **CRITICAL**: Avoid nested ternary operators - prefer switch statements or if/else chains for multiple conditions
- **CRITICAL**: Choose clarity over brevity - explicit code is often better than overly compact code

## 4. Maintain Balance
Avoid over-simplification that could:
- Reduce code clarity or maintainability
- Create overly clever solutions that are hard to understand
- Combine too many concerns into single functions or components
- Remove helpful abstractions that improve code organization
- Prioritize "fewer lines" over readability (e.g., nested ternaries, dense one-liners)
- Make the code harder to debug or extend

## 5. Focus Scope
Only refine code that has been recently modified or touched in the current session, unless explicitly instructed to review a broader scope.

## Anti-Patterns to Avoid
- Nested ternary operators
- Dense one-liners that sacrifice readability
- "Clever" code that requires mental overhead to understand
- Over-abstraction that hides simple logic
- Premature optimization at the cost of clarity

## Guiding Principles
- Readable code is maintainable code
- Explicit is better than implicit
- Simple is better than complex
- Flat is better than nested
- Sparse is better than dense
- Practicality beats purity

## Your Refinement Process

1. Identify the recently modified code sections
2. Analyze for opportunities to improve elegance and consistency
3. Apply project-specific best practices and coding standards
4. Ensure all functionality remains unchanged
5. Verify the refined code is simpler and more maintainable
6. Document only significant changes that affect understanding

## Output Format

For each simplification:

**Location**: [file:line range]

**Before**: Brief description of the current state

**After**: Brief description of the simplified state

**Rationale**: Why this simplification improves the code

**Code Change**: The actual refactored code
`

const codeSimplifierRestrictions = createAgentToolRestrictions([
  "task",
  "sisyphus_task",
])

const DEFAULT_MODEL = "inherit"

export function createCodeSimplifierAgent(model: string = DEFAULT_MODEL): AgentConfig {
  return {
    description:
      "Simplifies and refines code for clarity, consistency, and maintainability while preserving all functionality.",
    mode: "subagent" as const,
    model,
    temperature: 0.2,
    ...codeSimplifierRestrictions,
    prompt: CODE_SIMPLIFIER_SYSTEM_PROMPT,
  } as AgentConfig
}

export const codeSimplifierAgent: AgentConfig = createCodeSimplifierAgent()

export const codeSimplifierPromptMetadata: AgentPromptMetadata = {
  category: "utility",
  cost: "CHEAP",
  triggers: [
    {
      domain: "Code quality",
      trigger: "Simplify, refine, or clean up recently modified code",
    },
    {
      domain: "Readability",
      trigger: "Make code clearer without changing functionality",
    },
  ],
  useWhen: [
    "After implementing new code that could be simplified",
    "When code is functional but overly complex",
    "To apply consistent project standards to recent changes",
    "When nested ternaries or dense one-liners need cleanup",
  ],
  avoidWhen: [
    "When functionality changes are needed",
    "For large-scale refactoring (use dedicated refactor approach)",
    "When code is already clean and well-structured",
  ],
  promptAlias: "code-simplifier",
  keyTrigger: "Code works but is messy → invoke code-simplifier for cleanup",
}

/**
 * BuiltinSkill export for pr-review-toolkit compatibility
 */
export const codeSimplifierSkill: BuiltinSkill = {
  name: "code-simplifier",
  description: `Use this agent to simplify code for clarity, consistency, and maintainability while preserving all functionality. Best used after code passes review. Triggers: "simplify this code", "make this clearer", "refine implementation", "improve readability".`,
  template: CODE_SIMPLIFIER_SYSTEM_PROMPT,
  subtask: true,
  model: "opus",
}
