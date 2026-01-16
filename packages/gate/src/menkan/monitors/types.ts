import { z } from "zod"

export const MonitorStatusSchema = z.enum(["ok", "warning", "critical", "tripped"])

export type MonitorStatus = z.infer<typeof MonitorStatusSchema>

export const MonitorResultSchema = z.object({
  status: MonitorStatusSchema,
  message: z.string(),
  shouldBlock: z.boolean(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export type MonitorResult = z.infer<typeof MonitorResultSchema>

export function createMonitorResult(partial?: Partial<MonitorResult>): MonitorResult {
  return {
    status: "ok",
    message: "",
    shouldBlock: false,
    ...partial,
  }
}
