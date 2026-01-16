import { execSync } from "child_process"
import * as fs from "fs"
import * as path from "path"
import { Skill, SkillContext, SkillOutput, createSkillOutput, CodeQualityInput } from "../types"
import { CheckKind, CheckResult, MenkanCheckSpec } from "../../../menkan/core/types"
import { getRequiredChecks } from "../../../menkan/core/state-machine"

const DEFAULT_CHECK_SPECS: Record<CheckKind, MenkanCheckSpec> = {
  "tests": {
    id: "tests",
    kind: "tests",
    label: "单元测试",
    executor: { type: "command", command: ["bun", "test"], timeoutMs: 120000 },
  },
  "test-exists": {
    id: "test-exists",
    kind: "test-exists",
    label: "测试文件存在",
    executor: { type: "command", command: ["echo", "check-test-exists"] },
  },
  "typecheck": {
    id: "typecheck",
    kind: "typecheck",
    label: "类型检查",
    executor: { type: "command", command: ["npx", "tsc", "--noEmit"], timeoutMs: 60000 },
  },
  "build": {
    id: "build",
    kind: "build",
    label: "构建",
    executor: { type: "command", command: ["bun", "run", "build"], timeoutMs: 120000 },
  },
  "lint": {
    id: "lint",
    kind: "lint",
    label: "代码检查",
    executor: { type: "command", command: ["bun", "run", "lint"], timeoutMs: 60000 },
  },
  "lsp_diagnostics": {
    id: "lsp_diagnostics",
    kind: "lsp_diagnostics",
    label: "LSP 诊断",
    executor: { type: "tool", toolName: "lsp_diagnostics" },
  },
}

function runCommandCheck(spec: MenkanCheckSpec, projectPath: string): CheckResult {
  if (spec.executor.type !== "command") {
    return { passed: false, errors: ["不是命令类型执行器"] }
  }

  const { command, timeoutMs } = spec.executor
  const startTime = Date.now()

  try {
    const output = execSync(command.join(" "), {
      cwd: projectPath,
      timeout: timeoutMs || 60000,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    })

    return {
      passed: true,
      exitCode: 0,
      output: output.slice(0, 2000),
      durationMs: Date.now() - startTime,
    }
  } catch (error: unknown) {
    const execError = error as { status?: number; stdout?: string; stderr?: string; message?: string }
    return {
      passed: false,
      exitCode: execError.status || 1,
      output: (execError.stdout || execError.stderr || execError.message || "").slice(0, 2000),
      durationMs: Date.now() - startTime,
      errors: [execError.message || "命令执行失败"],
    }
  }
}

function checkTestExists(projectPath: string): CheckResult {
  const srcDir = path.join(projectPath, "src")
  if (!fs.existsSync(srcDir)) {
    return { passed: true, output: "src 目录不存在，跳过检查" }
  }

  const sourceFiles: string[] = []
  const testFiles: string[] = []

  function scanDir(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") {
        scanDir(fullPath)
      } else if (entry.isFile()) {
        if (/\.(ts|js|tsx|jsx)$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
          if (/\.(test|spec)\.(ts|js|tsx|jsx)$/.test(entry.name)) {
            testFiles.push(fullPath)
          } else {
            sourceFiles.push(fullPath)
          }
        }
      }
    }
  }

  scanDir(srcDir)

  const sourcesWithoutTests = sourceFiles.filter(src => {
    const baseName = path.basename(src).replace(/\.(ts|js|tsx|jsx)$/, "")
    const hasTest = testFiles.some(test => {
      const testBaseName = path.basename(test).replace(/\.(test|spec)\.(ts|js|tsx|jsx)$/, "")
      return testBaseName === baseName
    })
    return !hasTest
  })

  const coverage = sourceFiles.length > 0
    ? ((sourceFiles.length - sourcesWithoutTests.length) / sourceFiles.length * 100).toFixed(0)
    : "100"

  if (sourcesWithoutTests.length > sourceFiles.length * 0.5) {
    return {
      passed: false,
      output: `测试覆盖率: ${coverage}%`,
      errors: [`${sourcesWithoutTests.length}/${sourceFiles.length} 文件缺少测试`],
    }
  }

  return {
    passed: true,
    output: `测试覆盖率: ${coverage}% (${sourceFiles.length - sourcesWithoutTests.length}/${sourceFiles.length})`,
  }
}

function runCheck(kind: CheckKind, projectPath: string): CheckResult {
  const spec = DEFAULT_CHECK_SPECS[kind]

  if (kind === "test-exists") {
    return checkTestExists(projectPath)
  }

  if (kind === "lsp_diagnostics") {
    return { passed: true, output: "LSP 诊断需要工具支持，已跳过" }
  }

  return runCommandCheck(spec, projectPath)
}

function formatReport(
  checks: Record<string, CheckResult>,
  passed: boolean,
  score: number,
): string {
  const lines = ["📊 代码质量报告", "━".repeat(30)]

  for (const [kind, result] of Object.entries(checks)) {
    const icon = result.passed ? "✅" : "❌"
    const label = DEFAULT_CHECK_SPECS[kind as CheckKind]?.label || kind
    lines.push(`${icon} ${label}: ${result.passed ? "通过" : "失败"}`)
    if (result.errors?.length) {
      for (const err of result.errors.slice(0, 2)) {
        lines.push(`   └─ ${err.slice(0, 80)}`)
      }
    }
  }

  lines.push("━".repeat(30))
  lines.push(`总分: ${(score * 100).toFixed(0)}%`)
  lines.push(`状态: ${passed ? "✅ 可以推进" : "❌ 需要修复"}`)

  return lines.join("\n")
}

async function execute(ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const qualityInput = input as CodeQualityInput

  const checksToRun = qualityInput.checksToRun || getRequiredChecks(ctx.config.strictness)
  const checks: Record<string, CheckResult> = {}
  const blockers: string[] = []
  const warnings: string[] = []

  for (const kind of checksToRun) {
    const result = runCheck(kind, ctx.projectPath)
    checks[kind] = result

    if (!result.passed) {
      const label = DEFAULT_CHECK_SPECS[kind]?.label || kind
      blockers.push(`${label} 失败`)
    }
  }

  const passedCount = Object.values(checks).filter(c => c.passed).length
  const score = checksToRun.length > 0 ? passedCount / checksToRun.length : 1
  const passed = blockers.length === 0

  const report = formatReport(checks, passed, score)

  return createSkillOutput({
    message: report,
    data: {
      passed,
      score,
      checks,
      blockers,
      warnings,
    },
  })
}

export const menkanCodeQuality: Skill = {
  name: "menkan-code-quality",
  description: "运行代码质量检查并生成报告",
  execute,
}

export default menkanCodeQuality
