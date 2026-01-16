import { z } from "zod"

export const StateSchema = z.enum([
  "INIT",
  "PRD_READY",
  "DESIGN_READY",
  "TASKS_READY",
  "CODE_READY",
  "REVIEW_PASSED",
  "MERGED",
])

export type State = z.infer<typeof StateSchema>

export const STATE_ORDER: Record<State, number> = {
  INIT: 0,
  PRD_READY: 1,
  DESIGN_READY: 2,
  TASKS_READY: 3,
  CODE_READY: 4,
  REVIEW_PASSED: 5,
  MERGED: 6,
}

export const ProfileSchema = z.enum([
  "greenfield",
  "iterate",
  "refactor",
  "add_feature",
  "improve",
  "fix",
])

export type Profile = z.infer<typeof ProfileSchema>

export const StrictnessSchema = z.enum(["low", "medium", "high"])

export type Strictness = z.infer<typeof StrictnessSchema>

export const CheckKindSchema = z.enum([
  "tests",
  "test-exists",
  "typecheck",
  "build",
  "lint",
  "lsp_diagnostics",
])

export type CheckKind = z.infer<typeof CheckKindSchema>

export const EvidenceTypeSchema = z.enum([
  "artifact",
  "ci",
  "review",
  "approval",
  "scan",
  "delta",
])

export type EvidenceType = z.infer<typeof EvidenceTypeSchema>

export const EvidenceSchema = z.object({
  id: z.string(),
  type: EvidenceTypeSchema,
  ref: z.string(),
  produced_by: z.string(),
  timestamp: z.string(),
  commit: z.string().optional(),
  hash: z.string().optional(),
  reqIds: z.array(z.string()).optional(),
  metadata: z.object({
    checkId: z.string().optional(),
    command: z.array(z.string()).optional(),
    exitCode: z.number().optional(),
    durationMs: z.number().optional(),
    logsPath: z.string().optional(),
    constitutionRef: z.string().optional(),
  }).passthrough(),
})

export type Evidence = z.infer<typeof EvidenceSchema>

export const TransitionActorSchema = z.enum(["skill", "user", "system"])

export type TransitionActor = z.infer<typeof TransitionActorSchema>

export const TransitionSchema = z.object({
  from: StateSchema,
  to: StateSchema,
  evidenceIds: z.array(z.string()),
  timestamp: z.string(),
  actor: TransitionActorSchema,
  reason: z.string().optional(),
})

export type Transition = z.infer<typeof TransitionSchema>

export const WorkItemSchema = z.object({
  id: z.string(),
  profile: ProfileSchema,
  state: StateSchema,
  evidence: z.array(EvidenceSchema),
  history: z.array(TransitionSchema),
  created_at: z.string(),
  updated_at: z.string(),
})

export type WorkItem = z.infer<typeof WorkItemSchema>

export const CheckExecutorSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("command"),
    command: z.array(z.string()),
    cwd: z.union([z.literal("repo"), z.string()]).optional(),
    timeoutMs: z.number().optional(),
  }),
  z.object({
    type: z.literal("tool"),
    toolName: z.string(),
    args: z.record(z.string(), z.unknown()).optional(),
  }),
])

export type CheckExecutor = z.infer<typeof CheckExecutorSchema>

export const MenkanCheckSpecSchema = z.object({
  id: z.string(),
  kind: CheckKindSchema,
  label: z.string().optional(),
  executor: CheckExecutorSchema,
  requiredIn: z.array(StrictnessSchema).optional(),
  requiredIfAvailable: z.boolean().optional(),
  blocksTransition: z.boolean().optional(),
})

export type MenkanCheckSpec = z.infer<typeof MenkanCheckSpecSchema>

export const TransitionRequirementSchema = z.object({
  from: StateSchema,
  to: StateSchema,
  requiredEvidence: z.object({
    checks: z.array(CheckKindSchema).optional(),
    approvals: z.number().optional(),
    artifacts: z.array(z.string()).optional(),
  }),
})

export type TransitionRequirement = z.infer<typeof TransitionRequirementSchema>

export const CheckResultSchema = z.object({
  passed: z.boolean(),
  exitCode: z.number().optional(),
  output: z.string().optional(),
  durationMs: z.number().optional(),
  errors: z.array(z.string()).optional(),
})

export type CheckResult = z.infer<typeof CheckResultSchema>

export const CodeQualityResultSchema = z.object({
  passed: z.boolean(),
  score: z.number(),
  checks: z.record(CheckKindSchema, CheckResultSchema),
  optional: z.object({
    coverage: CheckResultSchema.optional(),
    security: CheckResultSchema.optional(),
  }).optional(),
  blockers: z.array(z.string()),
  warnings: z.array(z.string()),
})

export type CodeQualityResult = z.infer<typeof CodeQualityResultSchema>

export const RalphIntegrationSchema = z.object({
  enabled: z.boolean().default(false),
  allowed_in_phases: z.array(StateSchema).default(["TASKS_READY"]),
  require_gate_after: z.boolean().default(true),
  default_max_iterations: z.number().default(30),
  completion_promise_template: z.string().optional(),
})

export type RalphIntegration = z.infer<typeof RalphIntegrationSchema>

export const SemanticValidationConfigSchema = z.object({
  enabled: z.boolean().default(false),
  threshold: z.number().default(7),  // 1-10, minimum score to pass
  timeoutMs: z.number().default(30000),
})

export type SemanticValidationConfig = z.infer<typeof SemanticValidationConfigSchema>

export const MenkanConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["full", "quality-only", "loop-detect-only"]).default("quality-only"),
  strictness: StrictnessSchema.default("low"),
  quality_threshold: z.number().default(0.7),
  enforce_prd: z.boolean().default(false),
  enforce_design: z.boolean().default(false),
  enforce_tasks: z.boolean().default(false),
  auto_create_workitem: z.boolean().default(true),
  loop_detection: z.boolean().default(true),
  debate_on_conflict: z.boolean().default(false),
  evidence_storage: z.enum(["user", "repo"]).default("user"),
  repo_storage_path: z.string().default("spec/.menkan/"),
  cross_review: z.object({
    enabled: z.boolean().default(false),
    max_file_lines: z.number().default(500),
    skip_generated_files: z.boolean().default(true),
    skip_patterns: z.array(z.string()).default(["*.min.js", "*.d.ts", "vendor/*"]),
  }).optional(),
  ralph_integration: RalphIntegrationSchema.optional(),
  semantic_validation: SemanticValidationConfigSchema.optional(),
})

export type MenkanConfig = z.infer<typeof MenkanConfigSchema>
