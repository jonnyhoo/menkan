/**
 * Environment context detection and platform-specific guidelines
 * Automatically injected into subagent prompts to prevent cross-platform command errors
 */

import { platform, tmpdir, homedir } from "node:os"

export interface EnvironmentContext {
  platform: "Windows" | "macOS" | "Linux"
  shell: string
  tempDir: string
  homeDir: string
  pathSeparator: string
}

/**
 * Detect current environment context
 */
export function detectEnvironment(): EnvironmentContext {
  const os = platform()
  
  let platformName: EnvironmentContext["platform"]
  let shell: string
  
  switch (os) {
    case "win32":
      platformName = "Windows"
      shell = process.env.PSModulePath ? "PowerShell" : "cmd"
      break
    case "darwin":
      platformName = "macOS"
      shell = process.env.SHELL || "zsh"
      break
    default:
      platformName = "Linux"
      shell = process.env.SHELL || "bash"
  }
  
  return {
    platform: platformName,
    shell,
    tempDir: tmpdir(),
    homeDir: homedir(),
    pathSeparator: os === "win32" ? "\\" : "/",
  }
}

/**
 * Generate platform-specific command guidelines
 */
export function getPlatformGuidelines(env: EnvironmentContext): string {
  if (env.platform === "Windows") {
    return `## ENVIRONMENT CONTEXT
**Platform**: Windows
**Shell**: ${env.shell}
**Temp Directory**: ${env.tempDir}
**Home Directory**: ${env.homeDir}

## WINDOWS COMMAND GUIDELINES (CRITICAL)
You are running on **Windows**. Use Windows/PowerShell commands:

| Task | ❌ WRONG (Unix) | ✅ CORRECT (Windows) |
|------|----------------|---------------------|
| List files | \`ls\`, \`ls -la\` | \`Get-ChildItem\` or \`dir\` |
| View file | \`cat\`, \`head\`, \`tail\` | \`Get-Content\` or use read_file tool |
| Search text | \`grep\` | Use built-in grep tool, or \`Select-String\` |
| Delete | \`rm -rf\` | \`Remove-Item -Recurse -Force\` |
| Create dir | \`mkdir -p\` | \`New-Item -ItemType Directory -Force\` |
| Chain commands | \`&&\` | \`;\` or separate calls |
| Temp dir | \`/tmp\`, \`$TMPDIR\` | \`$env:TEMP\` |
| Env vars | \`$HOME\`, \`$PATH\` | \`$env:USERPROFILE\`, \`$env:PATH\` |

**BEST PRACTICE**: Prefer cross-platform tools (git, bun, node, gh CLI) and built-in tools (grep, glob, read_file) over shell commands.

**NEVER**: Use Unix-only commands like \`ls\`, \`cat\`, \`find\`, \`rm\` on Windows.`
  }
  
  if (env.platform === "macOS") {
    return `## ENVIRONMENT CONTEXT
**Platform**: macOS
**Shell**: ${env.shell}
**Temp Directory**: ${env.tempDir}
**Home Directory**: ${env.homeDir}

## macOS COMMAND GUIDELINES
Standard Unix commands available. Prefer built-in tools (grep, glob, read_file) for cross-platform compatibility.`
  }
  
  // Linux
  return `## ENVIRONMENT CONTEXT
**Platform**: Linux
**Shell**: ${env.shell}
**Temp Directory**: ${env.tempDir}
**Home Directory**: ${env.homeDir}

## LINUX COMMAND GUIDELINES
Standard Unix commands available. Prefer built-in tools (grep, glob, read_file) for cross-platform compatibility.`
}

/**
 * Build environment context section for subagent prompts
 */
export function buildEnvironmentContext(): string {
  const env = detectEnvironment()
  return getPlatformGuidelines(env)
}

/**
 * Get MCP server names from opencode.json config
 */
export function getOpencodeMcpServerNames(): Set<string> {
  const names = new Set<string>()
  
  // Try to read opencode.json from user config directory
  const configPaths = [
    `${homedir()}/.config/opencode/opencode.json`,
    `${homedir()}/AppData/Roaming/opencode/opencode.json`, // Windows alternative
  ]
  
  for (const configPath of configPaths) {
    try {
      const fs = require("fs")
      if (!fs.existsSync(configPath)) continue
      
      const content = fs.readFileSync(configPath, "utf-8")
      // Remove comments (// style) before parsing
      const cleanedContent = content.replace(/\/\/.*$/gm, "")
      const config = JSON.parse(cleanedContent)
      
      if (!config?.mcp) continue
      
      for (const [name, serverConfig] of Object.entries(config.mcp)) {
        const cfg = serverConfig as { enabled?: boolean }
        if (cfg.enabled !== false) {
          names.add(name)
        }
      }
    } catch {
      continue
    }
  }
  
  return names
}
