import { z } from "zod"

export const FilterResultSchema = z.object({
  filtered: z.string(),
  hadIssues: z.boolean(),
  removedCount: z.number(),
  issues: z.array(z.string()),
})

export type FilterResult = z.infer<typeof FilterResultSchema>

export function createFilterResult(partial: Partial<FilterResult> & { filtered: string }): FilterResult {
  return {
    hadIssues: false,
    removedCount: 0,
    issues: [],
    ...partial,
  }
}
