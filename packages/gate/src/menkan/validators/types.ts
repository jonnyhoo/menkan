import { z } from "zod"

export const ValidatorResultSchema = z.object({
  passed: z.boolean(),
  confidence: z.number().min(0).max(1),
  issues: z.array(z.string()),
  suggestions: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export type ValidatorResult = z.infer<typeof ValidatorResultSchema>

export function createValidatorResult(partial?: Partial<ValidatorResult>): ValidatorResult {
  return {
    passed: true,
    confidence: 1.0,
    issues: [],
    suggestions: [],
    ...partial,
  }
}
