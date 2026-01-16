import { v4 as uuidv4 } from "uuid"
import {
  WorkItem,
  Evidence,
  State,
  Profile,
  Strictness,
  MenkanConfig,
  MenkanConfigSchema,
  StateSchema,
  ProfileSchema,
  EvidenceTypeSchema,
} from "../menkan/core/types"
import {
  createWorkItem,
  validateTransition,
  createTransition,
  applyTransition,
  addEvidence,
  getDefaultTransitionRequirements,
  getRequiredChecks,
  ValidationResult,
} from "../menkan/core/state-machine"
import {
  createStorageContext,
  saveWorkItem,
  loadWorkItem,
  listWorkItems,
  saveEvidenceLog,
  getCurrentCommit,
  computeFileHash,
  StorageContext,
} from "../menkan/core/storage"

export interface GateContext {
  storage: StorageContext
  config: MenkanConfig
}

export function createGateContext(
  configInput: unknown,
  projectPath: string,
): GateContext {
  const config = MenkanConfigSchema.parse(configInput)
  const storage = createStorageContext(config, projectPath)

  return { storage, config }
}

export interface CreateWorkItemParams {
  id: string
  profile?: string
}

export interface CreateWorkItemResult {
  success: boolean
  workItem?: WorkItem
  error?: string
}

export function gateCreateWorkItem(
  ctx: GateContext,
  params: CreateWorkItemParams,
): CreateWorkItemResult {
  const existing = loadWorkItem(ctx.storage.storagePath, params.id)
  if (existing) {
    return { success: false, error: `WorkItem ${params.id} already exists` }
  }

  const profile = params.profile
    ? ProfileSchema.parse(params.profile)
    : ("greenfield" as Profile)

  const workItem = createWorkItem(params.id, profile, ctx.config.strictness)
  saveWorkItem(ctx.storage.storagePath, workItem)

  return { success: true, workItem }
}

export interface GetStateParams {
  id: string
}

export interface GetStateResult {
  success: boolean
  workItem?: WorkItem
  missingForNext?: ValidationResult["missing"]
  nextState?: State | null
  error?: string
}

export function gateGetState(ctx: GateContext, params: GetStateParams): GetStateResult {
  const workItem = loadWorkItem(ctx.storage.storagePath, params.id)
  if (!workItem) {
    return { success: false, error: `WorkItem ${params.id} not found` }
  }

  const requirements = getDefaultTransitionRequirements(ctx.config.strictness)
  const states: State[] = ["INIT", "PRD_READY", "DESIGN_READY", "TASKS_READY", "CODE_READY", "REVIEW_PASSED", "MERGED"]
  const currentIndex = states.indexOf(workItem.state)
  const nextState = currentIndex < states.length - 1 ? states[currentIndex + 1] : null

  let missingForNext: ValidationResult["missing"] | undefined
  if (nextState) {
    const validation = validateTransition(workItem, nextState, requirements)
    if (!validation.valid) {
      missingForNext = validation.missing
    }
  }

  return { success: true, workItem, nextState, missingForNext }
}

export interface ValidateTransitionParams {
  id: string
  targetState: string
}

export interface ValidateTransitionResult {
  success: boolean
  valid?: boolean
  missing?: ValidationResult["missing"]
  message?: string
  error?: string
}

export function gateValidateTransition(
  ctx: GateContext,
  params: ValidateTransitionParams,
): ValidateTransitionResult {
  const workItem = loadWorkItem(ctx.storage.storagePath, params.id)
  if (!workItem) {
    return { success: false, error: `WorkItem ${params.id} not found` }
  }

  const targetState = StateSchema.parse(params.targetState)
  const requirements = getDefaultTransitionRequirements(ctx.config.strictness)
  const result = validateTransition(workItem, targetState, requirements)

  return {
    success: true,
    valid: result.valid,
    missing: result.missing,
    message: result.message,
  }
}

export interface TransitionParams {
  id: string
  targetState: string
  actor?: string
  reason?: string
}

export interface TransitionResult {
  success: boolean
  workItem?: WorkItem
  error?: string
}

export function gateTransition(ctx: GateContext, params: TransitionParams): TransitionResult {
  const workItem = loadWorkItem(ctx.storage.storagePath, params.id)
  if (!workItem) {
    return { success: false, error: `WorkItem ${params.id} not found` }
  }

  const targetState = StateSchema.parse(params.targetState)
  const requirements = getDefaultTransitionRequirements(ctx.config.strictness)
  const validation = validateTransition(workItem, targetState, requirements)

  if (!validation.valid) {
    return { success: false, error: validation.message || "Transition not allowed" }
  }

  const actor = (params.actor as "skill" | "user" | "system") || "user"
  const evidenceIds = workItem.evidence.map(e => e.id)
  const transition = createTransition(
    workItem.state,
    targetState,
    evidenceIds,
    actor,
    params.reason,
  )

  const updated = applyTransition(workItem, transition)
  saveWorkItem(ctx.storage.storagePath, updated)

  return { success: true, workItem: updated }
}

export interface OverrideParams {
  id: string
  targetState: string
  reason: string
}

export interface OverrideResult {
  success: boolean
  workItem?: WorkItem
  techDebt?: string
  error?: string
}

export function gateOverride(ctx: GateContext, params: OverrideParams): OverrideResult {
  const workItem = loadWorkItem(ctx.storage.storagePath, params.id)
  if (!workItem) {
    return { success: false, error: `WorkItem ${params.id} not found` }
  }

  if (!params.reason) {
    return { success: false, error: "Override requires a reason" }
  }

  const targetState = StateSchema.parse(params.targetState)
  const transition = createTransition(
    workItem.state,
    targetState,
    [],
    "user",
    `[OVERRIDE] ${params.reason}`,
  )

  const updated = applyTransition(workItem, transition)
  saveWorkItem(ctx.storage.storagePath, updated)

  const techDebt = `TODO: ${params.reason} (overridden from ${workItem.state} to ${targetState})`

  return { success: true, workItem: updated, techDebt }
}

export interface AddEvidenceParams {
  id: string
  type: string
  ref: string
  produced_by: string
  checkId?: string
  command?: string[]
  exitCode?: number
  output?: string
  reqIds?: string[]
}

export interface AddEvidenceResult {
  success: boolean
  evidence?: Evidence
  workItem?: WorkItem
  error?: string
}

export function gateAddEvidence(ctx: GateContext, params: AddEvidenceParams): AddEvidenceResult {
  const workItem = loadWorkItem(ctx.storage.storagePath, params.id)
  if (!workItem) {
    return { success: false, error: `WorkItem ${params.id} not found` }
  }

  // Validate evidence type
  const typeResult = EvidenceTypeSchema.safeParse(params.type)
  if (!typeResult.success) {
    const validTypes = EvidenceTypeSchema.options.join(", ")
    return {
      success: false,
      error: `Invalid evidence type "${params.type}". Valid types: ${validTypes}`,
    }
  }

  const evidenceId = uuidv4()
  const commit = getCurrentCommit(ctx.storage.projectPath)
  const hash = params.ref ? computeFileHash(params.ref) : undefined

  let logsPath: string | undefined
  if (params.output) {
    logsPath = saveEvidenceLog(
      ctx.storage.storagePath,
      params.id,
      evidenceId,
      params.output,
    )
  }

  const evidence: Evidence = {
    id: evidenceId,
    type: typeResult.data,
    ref: params.ref,
    produced_by: params.produced_by,
    timestamp: new Date().toISOString(),
    commit: commit ?? undefined,
    hash: hash ?? undefined,
    reqIds: params.reqIds,
    metadata: {
      checkId: params.checkId,
      command: params.command,
      exitCode: params.exitCode,
      logsPath,
    },
  }

  const updated = addEvidence(workItem, evidence)
  saveWorkItem(ctx.storage.storagePath, updated)

  return { success: true, evidence, workItem: updated }
}

export interface ListWorkItemsResult {
  success: boolean
  items: string[]
}

export function gateListWorkItems(ctx: GateContext): ListWorkItemsResult {
  const items = listWorkItems(ctx.storage.storagePath)
  return { success: true, items }
}

export interface GetRequiredChecksResult {
  success: boolean
  checks: string[]
  strictness: Strictness
}

export function gateGetRequiredChecks(ctx: GateContext): GetRequiredChecksResult {
  const checks = getRequiredChecks(ctx.config.strictness)
  return { success: true, checks, strictness: ctx.config.strictness }
}

export const GATE_TOOLS = {
  "gate.create_workitem": {
    description: "Create a new work item for tracking a feature/task through the gate process",
    handler: gateCreateWorkItem,
  },
  "gate.get_state": {
    description: "Get current state of a work item and what's missing for next transition",
    handler: gateGetState,
  },
  "gate.validate_transition": {
    description: "Check if transition to target state is allowed",
    handler: gateValidateTransition,
  },
  "gate.transition": {
    description: "Execute state transition (requires evidence)",
    handler: gateTransition,
  },
  "gate.override": {
    description: "Force skip to target state (records tech debt)",
    handler: gateOverride,
  },
  "gate.add_evidence": {
    description: "Add evidence (artifact, ci result, approval) to work item",
    handler: gateAddEvidence,
  },
  "gate.list_workitems": {
    description: "List all work items in current project",
    handler: gateListWorkItems,
  },
  "gate.get_required_checks": {
    description: "Get required checks for current strictness level",
    handler: gateGetRequiredChecks,
  },
}
