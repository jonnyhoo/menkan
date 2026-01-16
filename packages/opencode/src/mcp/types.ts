import { z } from "zod"

// No built-in MCPs - all MCPs should be configured in opencode.json
export const McpNameSchema = z.never()

export type McpName = z.infer<typeof McpNameSchema>

export const AnyMcpNameSchema = z.string().min(1)

export type AnyMcpName = z.infer<typeof AnyMcpNameSchema>
