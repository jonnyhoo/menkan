export * from "./types"

export { menkanPrdGenerator } from "./menkan-prd"
export { menkanDesignGenerator } from "./menkan-design"
export { menkanSpecQuality } from "./menkan-spec-quality"
export { menkanDebate } from "./menkan-debate"
export { menkanTaskDecomposer } from "./menkan-task-decomposer"
export { menkanCodeQuality } from "./menkan-code-quality"
export { menkanCodeReview } from "./menkan-code-review"

import { Skill } from "./types"
import { menkanPrdGenerator } from "./menkan-prd"
import { menkanDesignGenerator } from "./menkan-design"
import { menkanSpecQuality } from "./menkan-spec-quality"
import { menkanDebate } from "./menkan-debate"
import { menkanTaskDecomposer } from "./menkan-task-decomposer"
import { menkanCodeQuality } from "./menkan-code-quality"
import { menkanCodeReview } from "./menkan-code-review"

export const ALL_SKILLS: Skill[] = [
  menkanPrdGenerator,
  menkanDesignGenerator,
  menkanSpecQuality,
  menkanDebate,
  menkanTaskDecomposer,
  menkanCodeQuality,
  menkanCodeReview,
]

export function getSkillByName(name: string): Skill | undefined {
  return ALL_SKILLS.find(skill => skill.name === name)
}

export function listSkillNames(): string[] {
  return ALL_SKILLS.map(skill => skill.name)
}
