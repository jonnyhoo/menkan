import {
  State,
  STATE_ORDER,
  Strictness,
  WorkItem,
  Evidence,
  Transition,
  TransitionRequirement,
  CheckKind,
  Profile,
} from "./types"

export function isStateBefore(current: State, target: State): boolean {
  return STATE_ORDER[current] < STATE_ORDER[target]
}

export function isStateAfter(current: State, target: State): boolean {
  return STATE_ORDER[current] > STATE_ORDER[target]
}

export function getNextState(current: State): State | null {
  const order = STATE_ORDER[current]
  const states = Object.entries(STATE_ORDER)
    .sort(([, a], [, b]) => a - b)
    .map(([state]) => state as State)
  return states[order + 1] ?? null
}

export function getPreviousState(current: State): State | null {
  const order = STATE_ORDER[current]
  if (order === 0) return null
  const states = Object.entries(STATE_ORDER)
    .sort(([, a], [, b]) => a - b)
    .map(([state]) => state as State)
  return states[order - 1] ?? null
}

const STRICTNESS_CHECKS: Record<Strictness, CheckKind[]> = {
  low: ["tests", "typecheck"],
  medium: ["tests", "typecheck", "build"],
  high: ["tests", "typecheck", "build", "lint", "lsp_diagnostics"],
}

const STRICTNESS_ENFORCE: Record<Strictness, { prd: boolean; design: boolean; tasks: boolean }> = {
  low: { prd: false, design: false, tasks: false },
  medium: { prd: true, design: true, tasks: false },
  high: { prd: true, design: true, tasks: true },
}

export function getRequiredChecks(strictness: Strictness): CheckKind[] {
  return STRICTNESS_CHECKS[strictness]
}

export function getEnforceRules(strictness: Strictness) {
  return STRICTNESS_ENFORCE[strictness]
}

export function getDefaultTransitionRequirements(strictness: Strictness): TransitionRequirement[] {
  const checks = getRequiredChecks(strictness)
  const enforce = getEnforceRules(strictness)

  const requirements: TransitionRequirement[] = []

  if (enforce.prd) {
    requirements.push({
      from: "INIT",
      to: "PRD_READY",
      requiredEvidence: { artifacts: ["PRD.md"] },
    })
  }

  if (enforce.design) {
    requirements.push({
      from: "PRD_READY",
      to: "DESIGN_READY",
      requiredEvidence: { artifacts: ["DESIGN.md"] },
    })
  }

  if (enforce.tasks) {
    requirements.push({
      from: "DESIGN_READY",
      to: "TASKS_READY",
      requiredEvidence: { artifacts: ["TASKS.md"] },
    })
  }

  requirements.push({
    from: "TASKS_READY",
    to: "CODE_READY",
    requiredEvidence: { checks },
  })

  requirements.push({
    from: "CODE_READY",
    to: "REVIEW_PASSED",
    requiredEvidence: { approvals: 1 },
  })

  return requirements
}

export function getStartingState(profile: Profile, strictness: Strictness): State {
  const enforce = getEnforceRules(strictness)

  if (profile === "fix") {
    return "TASKS_READY"
  }

  if (profile === "iterate" || profile === "improve") {
    if (!enforce.design) return "TASKS_READY"
    return "DESIGN_READY"
  }

  return "INIT"
}

export interface ValidationResult {
  valid: boolean
  missing: {
    checks?: CheckKind[]
    artifacts?: string[]
    approvals?: number
  }
  message?: string
}

export function validateTransition(
  workItem: WorkItem,
  targetState: State,
  requirements: TransitionRequirement[],
): ValidationResult {
  const currentOrder = STATE_ORDER[workItem.state]
  const targetOrder = STATE_ORDER[targetState]

  if (targetOrder <= currentOrder) {
    return {
      valid: false,
      missing: {},
      message: `Cannot transition backward from ${workItem.state} to ${targetState}`,
    }
  }

  if (targetOrder - currentOrder > 1) {
    return {
      valid: false,
      missing: {},
      message: `Cannot skip states: ${workItem.state} -> ${targetState}`,
    }
  }

  const requirement = requirements.find(
    r => r.from === workItem.state && r.to === targetState,
  )

  if (!requirement) {
    return { valid: true, missing: {} }
  }

  const missing: ValidationResult["missing"] = {}
  const evidenceCheckIds = new Set(
    workItem.evidence
      .filter(e => e.type === "ci" && e.metadata.checkId)
      .map(e => e.metadata.checkId),
  )

  if (requirement.requiredEvidence.checks) {
    const missingChecks = requirement.requiredEvidence.checks.filter(
      check => !evidenceCheckIds.has(check),
    )
    if (missingChecks.length > 0) {
      missing.checks = missingChecks
    }
  }

  if (requirement.requiredEvidence.artifacts) {
    const artifactRefs = new Set(
      workItem.evidence
        .filter(e => e.type === "artifact")
        .map(e => e.ref),
    )
    const missingArtifacts = requirement.requiredEvidence.artifacts.filter(
      artifact => !Array.from(artifactRefs).some(ref => ref.endsWith(artifact)),
    )
    if (missingArtifacts.length > 0) {
      missing.artifacts = missingArtifacts
    }
  }

  if (requirement.requiredEvidence.approvals) {
    const approvalCount = workItem.evidence.filter(e => e.type === "approval").length
    if (approvalCount < requirement.requiredEvidence.approvals) {
      missing.approvals = requirement.requiredEvidence.approvals - approvalCount
    }
  }

  const hasMissing = Object.keys(missing).length > 0

  return {
    valid: !hasMissing,
    missing,
    message: hasMissing ? formatMissingMessage(missing) : undefined,
  }
}

function formatMissingMessage(missing: ValidationResult["missing"]): string {
  const parts: string[] = []

  if (missing.checks?.length) {
    parts.push(`缺少检查: ${missing.checks.join(", ")}`)
  }
  if (missing.artifacts?.length) {
    parts.push(`缺少文件: ${missing.artifacts.join(", ")}`)
  }
  if (missing.approvals) {
    parts.push(`还需 ${missing.approvals} 个审批`)
  }

  return parts.join("; ")
}

export function createTransition(
  from: State,
  to: State,
  evidenceIds: string[],
  actor: "skill" | "user" | "system",
  reason?: string,
): Transition {
  return {
    from,
    to,
    evidenceIds,
    timestamp: new Date().toISOString(),
    actor,
    reason,
  }
}

function nextUpdatedAt(previousIso: string | undefined): string {
  const nowMs = Date.now()
  if (!previousIso) return new Date(nowMs).toISOString()

  const prevMs = Date.parse(previousIso)
  if (!Number.isFinite(prevMs)) return new Date(nowMs).toISOString()

  // Ensure monotonicity even when multiple updates occur within the same millisecond.
  return new Date(Math.max(nowMs, prevMs + 1)).toISOString()
}

export function applyTransition(workItem: WorkItem, transition: Transition): WorkItem {
  return {
    ...workItem,
    state: transition.to,
    history: [...workItem.history, transition],
    updated_at: nextUpdatedAt(workItem.updated_at),
  }
}

export function addEvidence(workItem: WorkItem, evidence: Evidence): WorkItem {
  return {
    ...workItem,
    evidence: [...workItem.evidence, evidence],
    updated_at: nextUpdatedAt(workItem.updated_at),
  }
}

export function createWorkItem(
  id: string,
  profile: Profile,
  strictness: Strictness,
): WorkItem {
  const startingState = getStartingState(profile, strictness)
  const now = new Date().toISOString()

  return {
    id,
    profile,
    state: startingState,
    evidence: [],
    history: [],
    created_at: now,
    updated_at: now,
  }
}
