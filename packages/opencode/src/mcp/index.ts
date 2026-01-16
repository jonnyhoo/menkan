// MCP integrations removed - configure in opencode.json instead

export { McpNameSchema, type McpName } from "./types"

type RemoteMcpConfig = {
  type: "remote"
  url: string
  enabled: boolean
  headers?: Record<string, string>
}

// No built-in MCPs - all MCPs should be configured in opencode.json
export function createBuiltinMcps(_disabledMcps: string[] = []) {
  const mcps: Record<string, RemoteMcpConfig> = {}
  return mcps
}
