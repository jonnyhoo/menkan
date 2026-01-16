export * from "./types"

export { menkanStateEnforcer } from "./menkan-state-enforcer"
export { menkanQualityGate } from "./menkan-quality-gate"
export { menkanLoopDetector, resetLoopState, getLoopState } from "./menkan-loop-detector"
export { menkanEvidenceCollector } from "./menkan-evidence-collector"
export {
  menkanLessonCapture,
  resetLessonState,
  getLessonState,
  recordAbort,
  readPendingLessons,
  clearPendingLessons,
  appendLesson,
  type PendingLesson,
  type LessonSignalType,
} from "./menkan-lesson-capture"
export {
  menkanRuleValidator,
  parseConstitution,
  loadConstitution,
  resetValidatorState,
  getValidatorState,
  type Constitution,
  type ConstitutionRule,
  type RuleViolation,
  type RuleValidationResult,
  type RuleSeverity,
  type CheckType,
  type ConstitutionMode,
} from "./menkan-rule-validator"
export {
  menkanSemanticValidator,
  setLLMProvider,
  getLLMProvider,
  runSemanticValidation,
  resetSemanticValidatorState,
  getSemanticValidatorState,
  type LLMProvider,
  type SemanticValidationResult,
  type SemanticIssue,
  type IssueSeverity,
  type CheckpointType,
  type CheckpointContext,
} from "./menkan-semantic-validator"

import { Hook } from "./types"
import { menkanStateEnforcer } from "./menkan-state-enforcer"
import { menkanQualityGate } from "./menkan-quality-gate"
import { menkanLoopDetector } from "./menkan-loop-detector"
import { menkanEvidenceCollector } from "./menkan-evidence-collector"
import { menkanLessonCapture } from "./menkan-lesson-capture"
import { menkanRuleValidator } from "./menkan-rule-validator"
import { menkanSemanticValidator } from "./menkan-semantic-validator"

export const ALL_HOOKS: Hook[] = [
  menkanStateEnforcer,
  menkanQualityGate,
  menkanLoopDetector,
  menkanEvidenceCollector,
  menkanLessonCapture,
  menkanRuleValidator,
  menkanSemanticValidator,
].sort((a, b) => b.priority - a.priority)

export function getEnabledHooks(config: Parameters<Hook["enabled"]>[0]): Hook[] {
  return ALL_HOOKS.filter(hook => hook.enabled(config))
}
