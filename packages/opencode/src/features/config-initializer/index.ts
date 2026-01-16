/**
 * Config Initializer - Auto-create opencode.json on first run
 * 
 * Creates a pre-configured opencode.json template with:
 * - Provider configuration examples
 * - MCP server examples (stdio and remote)
 * - Sensible defaults for permissions
 */

import { existsSync, writeFileSync, mkdirSync } from "node:fs"
import { join, dirname } from "node:path"
import { homedir } from "node:os"

const OPENCODE_CONFIG_TEMPLATE = `{
  "$schema": "https://opencode.ai/config.json",
  
  // ============ 默认模型 ============
  "model": "anthropic/claude-sonnet-4-20250514",
  
  // ============ Provider 配置 ============
  "provider": {
    "anthropic": {
      "models": {
        "claude-opus-4-5": {
          "limit": { "context": 200000, "output": 32000 }
        },
        "claude-sonnet-4-20250514": {
          "limit": { "context": 200000, "output": 16000 }
        }
      }
    },
    "openai": {
      "models": {
        "gpt-5.2": {
          "limit": { "context": 128000, "output": 16000 }
        }
      }
    },
    "google": {
      "models": {
        "gemini-3-pro-preview": {
          "limit": { "context": 2000000, "output": 65536 }
        }
      }
    }
    
    // ============ 自定义 Provider 示例 ============
    // OpenRouter:
    // "openrouter": {
    //   "npm": "@ai-sdk/openai-compatible",
    //   "name": "OpenRouter",
    //   "options": { "baseURL": "https://openrouter.ai/api/v1", "apiKey": "\${env:OPENROUTER_API_KEY}" },
    //   "models": { "anthropic/claude-3.5-sonnet": { "limit": { "context": 200000 } } }
    // }
    
    // Ollama (本地):
    // "ollama": {
    //   "npm": "@ai-sdk/openai-compatible",
    //   "name": "Ollama",
    //   "options": { "baseURL": "http://localhost:11434/v1" },
    //   "models": { "qwen2.5-coder:32b": { "limit": { "context": 32768 } } }
    // }
  },
  
  // ============ MCP Server 配置 ============
  "mcp": {
    // Local MCP (stdio) 示例:
    // "playwright": {
    //   "type": "local",
    //   "command": ["npx", "-y", "@playwright/mcp@latest"],
    //   "enabled": true
    // }
    
    // Remote MCP (HTTP) 示例:
    // "context7": {
    //   "type": "remote",
    //   "url": "https://mcp.context7.com/mcp",
    //   "headers": { "X-Context7-Api-Key": "\${env:CONTEXT7_API_KEY}" },
    //   "enabled": true
    // }
  },
  
  // ============ 权限 ============
  "permission": {
    "edit": "allow",
    "bash": "allow",
    "webfetch": "allow",
    "external_directory": "allow"
  },
  
  "theme": "opencode"
}
`

/**
 * Get the global OpenCode config path
 */
export function getGlobalConfigPath(): string {
  const home = homedir()
  
  // Windows: %USERPROFILE%/.config/opencode/opencode.json
  // Unix: ~/.config/opencode/opencode.json
  return join(home, ".config", "opencode", "opencode.json")
}

/**
 * Initialize OpenCode config if it doesn't exist
 * Called on plugin load
 */
export function initializeOpencodeConfig(): { created: boolean; path: string } {
  const configPath = getGlobalConfigPath()
  
  if (existsSync(configPath)) {
    return { created: false, path: configPath }
  }
  
  try {
    // Ensure directory exists
    const configDir = dirname(configPath)
    if (!existsSync(configDir)) {
      mkdirSync(configDir, { recursive: true })
    }
    
    // Write template
    writeFileSync(configPath, OPENCODE_CONFIG_TEMPLATE, "utf-8")
    
    console.log(`[menkan] Created OpenCode config at: ${configPath}`)
    return { created: true, path: configPath }
  } catch (error) {
    console.error(`[menkan] Failed to create OpenCode config:`, error)
    return { created: false, path: configPath }
  }
}

/**
 * Check if OpenCode config exists
 */
export function hasOpencodeConfig(): boolean {
  return existsSync(getGlobalConfigPath())
}
