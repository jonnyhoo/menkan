import { z } from "zod"
import * as fs from "fs"
import * as path from "path"
import { MenkanCheckSpec, CheckKind } from "./types"

export const ProjectTypeSchema = z.enum([
  "bun",
  "node",
  "python",
  "go",
  "rust",
  "monorepo",
  "unknown",
])

export type ProjectType = z.infer<typeof ProjectTypeSchema>

export const WorkspaceInfoSchema = z.object({
  path: z.string(),
  projectType: ProjectTypeSchema,
  suggestedChecks: z.array(z.custom<MenkanCheckSpec>()),
})

export type WorkspaceInfo = z.infer<typeof WorkspaceInfoSchema>

export const RepoDiscoveryResultSchema = z.object({
  projectType: ProjectTypeSchema,
  suggestedChecks: z.array(z.custom<MenkanCheckSpec>()),
  detectedFrom: z.array(z.string()),
  workspaces: z.array(WorkspaceInfoSchema).optional(),
})

export type RepoDiscoveryResult = z.infer<typeof RepoDiscoveryResultSchema>

const PROJECT_MARKERS: Record<ProjectType, string[]> = {
  bun: ["bun.lockb", "bunfig.toml"],
  node: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "package.json"],
  python: ["pyproject.toml", "setup.py", "requirements.txt", "Pipfile", "poetry.lock"],
  go: ["go.mod", "go.sum"],
  rust: ["Cargo.toml", "Cargo.lock"],
  monorepo: ["pnpm-workspace.yaml", "lerna.json"],
  unknown: [],
}

const MONOREPO_MARKERS = ["pnpm-workspace.yaml", "lerna.json"]

function fileExists(filePath: string): boolean {
  try {
    return fs.existsSync(filePath)
  } catch {
    return false
  }
}

function readJsonFile(filePath: string): unknown {
  try {
    const content = fs.readFileSync(filePath, "utf-8")
    return JSON.parse(content)
  } catch {
    return null
  }
}

function readYamlFile(filePath: string): unknown {
  try {
    const content = fs.readFileSync(filePath, "utf-8")
    const lines = content.split("\n")
    const result: Record<string, string[]> = {}
    let currentKey = ""
    
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.endsWith(":")) {
        currentKey = trimmed.slice(0, -1)
        result[currentKey] = []
      } else if (trimmed.startsWith("- ") && currentKey) {
        result[currentKey].push(trimmed.slice(2).replace(/['"]/g, ""))
      }
    }
    
    return result
  } catch {
    return null
  }
}

function detectProjectTypeFromDir(dirPath: string): { type: ProjectType; markers: string[] } {
  const foundMarkers: string[] = []
  
  for (const marker of PROJECT_MARKERS.bun) {
    if (fileExists(path.join(dirPath, marker))) {
      foundMarkers.push(marker)
      return { type: "bun", markers: foundMarkers }
    }
  }
  
  for (const marker of PROJECT_MARKERS.go) {
    if (fileExists(path.join(dirPath, marker))) {
      foundMarkers.push(marker)
      return { type: "go", markers: foundMarkers }
    }
  }
  
  for (const marker of PROJECT_MARKERS.rust) {
    if (fileExists(path.join(dirPath, marker))) {
      foundMarkers.push(marker)
      return { type: "rust", markers: foundMarkers }
    }
  }
  
  for (const marker of PROJECT_MARKERS.python) {
    if (fileExists(path.join(dirPath, marker))) {
      foundMarkers.push(marker)
      return { type: "python", markers: foundMarkers }
    }
  }
  
  for (const marker of PROJECT_MARKERS.node) {
    if (fileExists(path.join(dirPath, marker))) {
      foundMarkers.push(marker)
      return { type: "node", markers: foundMarkers }
    }
  }
  
  return { type: "unknown", markers: [] }
}

function getChecksForProjectType(projectType: ProjectType): MenkanCheckSpec[] {
  switch (projectType) {
    case "bun":
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["bun", "test"], timeoutMs: 120000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "typecheck",
          kind: "typecheck" as CheckKind,
          label: "类型检查",
          executor: { type: "command", command: ["bun", "run", "tsc", "--noEmit"], timeoutMs: 60000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "build",
          kind: "build" as CheckKind,
          label: "构建检查",
          executor: { type: "command", command: ["bun", "run", "build"], timeoutMs: 120000 },
          requiredIn: ["medium", "high"],
        },
        {
          id: "lint",
          kind: "lint" as CheckKind,
          label: "代码风格",
          executor: { type: "command", command: ["bun", "run", "lint"], timeoutMs: 60000 },
          requiredIn: ["high"],
        },
      ]
      
    case "node":
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["npm", "test"], timeoutMs: 120000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "typecheck",
          kind: "typecheck" as CheckKind,
          label: "类型检查",
          executor: { type: "command", command: ["npx", "tsc", "--noEmit"], timeoutMs: 60000 },
          requiredIn: ["low", "medium", "high"],
          requiredIfAvailable: true,
        },
        {
          id: "build",
          kind: "build" as CheckKind,
          label: "构建检查",
          executor: { type: "command", command: ["npm", "run", "build"], timeoutMs: 120000 },
          requiredIn: ["medium", "high"],
        },
        {
          id: "lint",
          kind: "lint" as CheckKind,
          label: "代码风格",
          executor: { type: "command", command: ["npm", "run", "lint"], timeoutMs: 60000 },
          requiredIn: ["high"],
        },
      ]
      
    case "python":
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["pytest"], timeoutMs: 120000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "typecheck",
          kind: "typecheck" as CheckKind,
          label: "类型检查",
          executor: { type: "command", command: ["mypy", "."], timeoutMs: 60000 },
          requiredIn: ["medium", "high"],
          requiredIfAvailable: true,
        },
        {
          id: "lint",
          kind: "lint" as CheckKind,
          label: "代码风格",
          executor: { type: "command", command: ["ruff", "check", "."], timeoutMs: 60000 },
          requiredIn: ["high"],
        },
      ]
      
    case "go":
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["go", "test", "./..."], timeoutMs: 120000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "build",
          kind: "build" as CheckKind,
          label: "构建检查",
          executor: { type: "command", command: ["go", "build", "./..."], timeoutMs: 60000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "lint",
          kind: "lint" as CheckKind,
          label: "代码风格",
          executor: { type: "command", command: ["golangci-lint", "run"], timeoutMs: 120000 },
          requiredIn: ["high"],
        },
      ]
      
    case "rust":
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["cargo", "test"], timeoutMs: 180000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "build",
          kind: "build" as CheckKind,
          label: "构建检查",
          executor: { type: "command", command: ["cargo", "build"], timeoutMs: 180000 },
          requiredIn: ["low", "medium", "high"],
        },
        {
          id: "lint",
          kind: "lint" as CheckKind,
          label: "代码风格",
          executor: { type: "command", command: ["cargo", "clippy"], timeoutMs: 120000 },
          requiredIn: ["high"],
        },
      ]
      
    default:
      return [
        {
          id: "tests",
          kind: "tests" as CheckKind,
          label: "单元测试",
          executor: { type: "command", command: ["npm", "test"], timeoutMs: 120000 },
          requiredIn: ["low", "medium", "high"],
          requiredIfAvailable: true,
        },
      ]
  }
}

function detectMonorepoWorkspaces(repoRoot: string): string[] | null {
  const pnpmWorkspacePath = path.join(repoRoot, "pnpm-workspace.yaml")
  if (fileExists(pnpmWorkspacePath)) {
    const content = readYamlFile(pnpmWorkspacePath) as Record<string, string[]> | null
    if (content?.packages) {
      return expandGlobPatterns(repoRoot, content.packages)
    }
  }
  
  const lernaPath = path.join(repoRoot, "lerna.json")
  if (fileExists(lernaPath)) {
    const content = readJsonFile(lernaPath) as { packages?: string[] } | null
    if (content?.packages) {
      return expandGlobPatterns(repoRoot, content.packages)
    }
  }
  
  const packageJsonPath = path.join(repoRoot, "package.json")
  if (fileExists(packageJsonPath)) {
    const content = readJsonFile(packageJsonPath) as { workspaces?: string[] | { packages?: string[] } } | null
    if (content?.workspaces) {
      const workspaces = Array.isArray(content.workspaces) 
        ? content.workspaces 
        : content.workspaces.packages || []
      return expandGlobPatterns(repoRoot, workspaces)
    }
  }
  
  return null
}

function expandGlobPatterns(repoRoot: string, patterns: string[]): string[] {
  const result: string[] = []
  
  for (const pattern of patterns) {
    const cleanPattern = pattern.replace(/\/\*$/, "").replace(/\*\*?/g, "")
    
    if (cleanPattern) {
      const dirPath = path.join(repoRoot, cleanPattern)
      if (fileExists(dirPath)) {
        try {
          const entries = fs.readdirSync(dirPath, { withFileTypes: true })
          for (const entry of entries) {
            if (entry.isDirectory()) {
              const fullPath = path.join(cleanPattern, entry.name)
              const packageJsonExists = fileExists(path.join(repoRoot, fullPath, "package.json"))
              const cargoTomlExists = fileExists(path.join(repoRoot, fullPath, "Cargo.toml"))
              const goModExists = fileExists(path.join(repoRoot, fullPath, "go.mod"))
              
              if (packageJsonExists || cargoTomlExists || goModExists) {
                result.push(fullPath)
              }
            }
          }
        } catch {
          // ignore read errors
        }
      }
    }
  }
  
  return result
}

export function discoverRepoChecks(repoRoot: string): RepoDiscoveryResult {
  const { type: rootProjectType, markers } = detectProjectTypeFromDir(repoRoot)
  const workspacePaths = detectMonorepoWorkspaces(repoRoot)
  
  if (workspacePaths && workspacePaths.length > 0) {
    const workspaces: WorkspaceInfo[] = workspacePaths.map(wsPath => {
      const fullPath = path.join(repoRoot, wsPath)
      const { type: wsType } = detectProjectTypeFromDir(fullPath)
      return {
        path: wsPath,
        projectType: wsType,
        suggestedChecks: getChecksForProjectType(wsType),
      }
    })
    
    const monorepoMarkers = MONOREPO_MARKERS.filter(m => fileExists(path.join(repoRoot, m)))
    
    return {
      projectType: "monorepo",
      suggestedChecks: getChecksForProjectType(rootProjectType),
      detectedFrom: [...markers, ...monorepoMarkers],
      workspaces,
    }
  }
  
  return {
    projectType: rootProjectType,
    suggestedChecks: getChecksForProjectType(rootProjectType),
    detectedFrom: markers,
  }
}

export function getTestExistsCheck(projectType: ProjectType): MenkanCheckSpec | null {
  const testPatterns: Record<ProjectType, { pattern: string; description: string } | null> = {
    bun: { pattern: "**/*.test.ts", description: "TypeScript 测试文件" },
    node: { pattern: "**/*.test.{js,ts}", description: "JavaScript/TypeScript 测试文件" },
    python: { pattern: "**/test_*.py", description: "Python 测试文件" },
    go: { pattern: "**/*_test.go", description: "Go 测试文件" },
    rust: { pattern: "**/tests/**/*.rs", description: "Rust 测试文件" },
    monorepo: null,
    unknown: null,
  }
  
  const pattern = testPatterns[projectType]
  if (!pattern) return null
  
  return {
    id: "test-exists",
    kind: "test-exists" as CheckKind,
    label: `检查${pattern.description}存在`,
    executor: { 
      type: "tool", 
      toolName: "file_glob",
      args: { pattern: pattern.pattern },
    },
    requiredIn: ["medium", "high"],
  }
}

export function detectPackageManager(repoRoot: string): "bun" | "pnpm" | "yarn" | "npm" {
  if (fileExists(path.join(repoRoot, "bun.lockb"))) {
    return "bun"
  }
  if (fileExists(path.join(repoRoot, "pnpm-lock.yaml"))) {
    return "pnpm"
  }
  if (fileExists(path.join(repoRoot, "yarn.lock"))) {
    return "yarn"
  }
  return "npm"
}

export function formatDiscoveryResult(result: RepoDiscoveryResult): string {
  const lines: string[] = [
    `🔍 项目检测结果`,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    `类型: ${result.projectType}`,
    `检测依据: ${result.detectedFrom.join(", ") || "无"}`,
    ``,
    `📋 推荐检查项:`,
  ]
  
  for (const check of result.suggestedChecks) {
    const levels = check.requiredIn?.join("/") || "可选"
    lines.push(`  - ${check.label || check.id} (${levels})`)
  }
  
  if (result.workspaces && result.workspaces.length > 0) {
    lines.push(``, `📦 Monorepo 子项目:`)
    for (const ws of result.workspaces) {
      lines.push(`  - ${ws.path} (${ws.projectType})`)
    }
  }
  
  return lines.join("\n")
}
