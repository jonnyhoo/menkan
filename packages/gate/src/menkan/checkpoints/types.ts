import { z } from "zod"

export const CheckpointDataSchema = z.object({
  sessionId: z.string(),
  messageCount: z.number(),
  timestamp: z.string(),
  summary: z.string().optional(),
  keyDecisions: z.array(z.string()).optional(),
  currentState: z.record(z.string(), z.unknown()).optional(),
})

export type CheckpointData = z.infer<typeof CheckpointDataSchema>

export const CheckpointMetaSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  createdAt: z.string(),
  messageCount: z.number(),
  size: z.number(),
})

export type CheckpointMeta = z.infer<typeof CheckpointMetaSchema>
