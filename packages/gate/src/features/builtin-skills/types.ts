import { z } from "zod"
import { MenkanConfig, WorkItem, CheckKind, CheckResult } from "../../menkan/core/types"

export const SkillInputSchema = z.object({
  workItemId: z.string(),
  featureId: z.string().optional(),
  projectPath: z.string(),
  config: z.record(z.string(), z.unknown()),
  context: z.record(z.string(), z.unknown()).optional(),
})

export type SkillInput = z.infer<typeof SkillInputSchema>

export const SkillOutputSchema = z.object({
  success: z.boolean(),
  artifacts: z.array(z.object({
    path: z.string(),
    content: z.string(),
    type: z.enum(["prd", "design", "tasks", "code", "test", "other"]),
  })).optional(),
  message: z.string().optional(),
  error: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
})

export type SkillOutput = z.infer<typeof SkillOutputSchema>

export interface SkillContext {
  config: MenkanConfig
  projectPath: string
  workItem?: WorkItem
  featureId: string
}

export interface Skill {
  name: string
  description: string
  execute: (ctx: SkillContext, input: Record<string, unknown>) => Promise<SkillOutput>
}

export function createSkillOutput(partial?: Partial<SkillOutput>): SkillOutput {
  return {
    success: true,
    ...partial,
  }
}

export function createErrorOutput(error: string): SkillOutput {
  return {
    success: false,
    error,
  }
}

export interface PrdGeneratorInput {
  userIntent?: string
  existingContext?: string
  constraints?: string[]
}

export interface DesignGeneratorInput {
  prdPath?: string
  techStack?: string[]
  constraints?: string[]
}

export interface SpecQualityInput {
  filePath?: string
  specType?: "prd" | "design" | "tasks"
}

export interface SpecQualityOutput extends SkillOutput {
  data: {
    score: number
    issues: string[]
    suggestions: string[]
    passed: boolean
  }
}

export interface DebateInput {
  topic?: string
  options?: string[]
  criteria?: string[]
}

export interface DebateOutput extends SkillOutput {
  data: {
    comparison: Array<{
      option: string
      pros: string[]
      cons: string[]
      score: number
    }>
    recommendation: string
    reasoning: string
  }
}

export interface TaskDecomposerInput {
  designPath?: string
  maxTasks?: number
}

export interface CodeQualityInput {
  workItemId?: string
  checksToRun?: CheckKind[]
  runAll?: boolean
}

export interface CodeQualityOutput extends SkillOutput {
  data: {
    passed: boolean
    score: number
    checks: Record<string, CheckResult>
    blockers: string[]
    warnings: string[]
  }
}

export interface CodeReviewInput {
  files?: string[]
  focusAreas?: string[]
}

export interface CodeReviewOutput extends SkillOutput {
  data: {
    reviews: Array<{
      file: string
      issues: Array<{
        line?: number
        severity: "blocker" | "warning" | "info"
        message: string
        suggestion?: string
      }>
    }>
    summary: string
    blockers: string[]
  }
}
