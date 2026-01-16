import { describe, it, expect, beforeEach, afterEach } from "vitest"
import * as fs from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import {
  menkanRuleValidator,
  parseConstitution,
  loadConstitution,
  resetValidatorState,
  type Constitution,
  type ConstitutionRule,
} from "./index"
import type { HookContext } from "../types"
import type { MenkanConfig } from "../../menkan/core/types"

const createMockConfig = (overrides?: Partial<MenkanConfig>): MenkanConfig => ({
  enabled: true,
  mode: "full",
  strictness: "medium",
  quality_threshold: 0.7,
  enforce_prd: true,
  enforce_design: true,
  enforce_tasks: false,
  auto_create_workitem: true,
  loop_detection: true,
  debate_on_conflict: false,
  evidence_storage: "user",
  repo_storage_path: "spec/.menkan/",
  ...overrides,
})

describe("menkan-rule-validator", () => {
  let testProjectPath: string

  beforeEach(() => {
    testProjectPath = fs.mkdtempSync(path.join(os.tmpdir(), "menkan-rule-test-"))
  })

  afterEach(() => {
    resetValidatorState(testProjectPath)
    if (fs.existsSync(testProjectPath)) {
      fs.rmSync(testProjectPath, { recursive: true, force: true })
    }
  })

  describe("hook metadata", () => {
    it("should have correct name", () => {
      expect(menkanRuleValidator.name).toBe("menkan-rule-validator")
    })

    it("should trigger on session-start, pre-tool-use, post-tool-use", () => {
      expect(menkanRuleValidator.triggers).toContain("session-start")
      expect(menkanRuleValidator.triggers).toContain("pre-tool-use")
      expect(menkanRuleValidator.triggers).toContain("post-tool-use")
    })

    it("should have high priority (200)", () => {
      expect(menkanRuleValidator.priority).toBe(200)
    })
  })

  describe("enabled", () => {
    it("should be enabled when menkan is enabled", () => {
      const config = createMockConfig({ enabled: true })
      expect(menkanRuleValidator.enabled(config)).toBe(true)
    })

    it("should be disabled when menkan is disabled", () => {
      const config = createMockConfig({ enabled: false })
      expect(menkanRuleValidator.enabled(config)).toBe(false)
    })
  })

  describe("parseConstitution", () => {
    it("should parse meta section", () => {
      const content = `
# Project Constitution

## Meta
version: 2.0
mode: enforce

## Rules
`
      const result = parseConstitution(content)
      expect(result.version).toBe("2.0")
      expect(result.mode).toBe("enforce")
    })

    it("should default to warn-only mode", () => {
      const content = `# Project Constitution\n## Rules`
      const result = parseConstitution(content)
      expect(result.mode).toBe("warn-only")
    })

    it("should parse rule headers and attributes", () => {
      const content = `
# Project Constitution

## Meta
version: 1.0
mode: warn-only

## Rules

### [no-console] Forbid console.log
- **severity**: warning
- **check**: content-pattern
- **pattern**: console\\.log\\(
- **message**: Use logger instead of console.log
`
      const result = parseConstitution(content)
      expect(result.rules).toHaveLength(1)
      expect(result.rules[0]).toMatchObject({
        id: "no-console",
        title: "Forbid console.log",
        severity: "warning",
        check: "content-pattern",
        pattern: "console\\.log\\(",
        message: "Use logger instead of console.log",
      })
    })

    it("should parse multiple rules", () => {
      const content = `
## Rules

### [rule-1] First Rule
- **severity**: error
- **check**: tool-restriction

### [rule-2] Second Rule
- **severity**: info
- **check**: file-pattern
`
      const result = parseConstitution(content)
      expect(result.rules).toHaveLength(2)
      expect(result.rules[0].id).toBe("rule-1")
      expect(result.rules[1].id).toBe("rule-2")
    })

    it("should parse tools list", () => {
      const content = `
### [restrict-tools] Restrict Tools
- **severity**: error
- **check**: tool-restriction
- **tools**: run_shell_command, execute_command
`
      const result = parseConstitution(content)
      expect(result.rules[0].tools).toEqual(["run_shell_command", "execute_command"])
    })

    it("should strip backticks from values", () => {
      const content = `
### [test] Test Rule
- **pattern**: \`console\\.log\`
`
      const result = parseConstitution(content)
      expect(result.rules[0].pattern).toBe("console\\.log")
    })
  })

  describe("loadConstitution", () => {
    it("should load CONSTITUTION.md from project root", () => {
      const constitutionContent = `
## Meta
version: 1.0
mode: warn-only

## Rules

### [test-rule] Test Rule
- **severity**: warning
`
      fs.writeFileSync(
        path.join(testProjectPath, "CONSTITUTION.md"),
        constitutionContent
      )

      const result = loadConstitution(testProjectPath)
      expect(result).not.toBeNull()
      expect(result!.mode).toBe("warn-only")
      expect(result!.rules).toHaveLength(1)
    })

    it("should load from .menkan/CONSTITUTION.md as fallback", () => {
      const menkanDir = path.join(testProjectPath, ".menkan")
      fs.mkdirSync(menkanDir, { recursive: true })
      fs.writeFileSync(
        path.join(menkanDir, "CONSTITUTION.md"),
        "## Rules\n### [fallback] Fallback Rule\n- **severity**: info"
      )

      const result = loadConstitution(testProjectPath)
      expect(result).not.toBeNull()
      expect(result!.rules[0].id).toBe("fallback")
    })

    it("should return null if no constitution file exists", () => {
      const result = loadConstitution(testProjectPath)
      expect(result).toBeNull()
    })
  })

  describe("session-start handler", () => {
    it("should load constitution on session start", async () => {
      fs.writeFileSync(
        path.join(testProjectPath, "CONSTITUTION.md"),
        "## Meta\nmode: warn-only\n## Rules\n### [r1] Rule 1\n- **severity**: warning"
      )

      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "session-start",
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.data?.constitution_loaded).toBe(true)
      expect(result.data?.mode).toBe("warn-only")
      expect(result.data?.rules_count).toBe(1)
    })
  })

  describe("pre-tool-use handler (warn-only mode)", () => {
    beforeEach(() => {
      // Setup constitution with tool restriction rule
      const content = `
## Meta
mode: warn-only

## Rules

### [no-rm-rf] No dangerous rm
- **severity**: error
- **check**: tool-restriction
- **tools**: run_shell_command
- **pattern**: rm -rf
- **message**: Dangerous rm command detected
`
      fs.writeFileSync(path.join(testProjectPath, "CONSTITUTION.md"), content)
    })

    it("should warn but not block in warn-only mode", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "pre-tool-use",
        toolName: "run_shell_command",
        toolArgs: { command: "rm -rf /tmp/test" },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.blocked).toBe(false)
      expect(result.data?.validation?.violations).toHaveLength(1)
      expect(result.message).toContain("warn-only")
    })

    it("should not trigger for non-matching tools", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "pre-tool-use",
        toolName: "read_file",
        toolArgs: { path: "/some/file.txt" },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.blocked).toBe(false)
      expect(result.data?.validation).toBeUndefined()
    })
  })

  describe("pre-tool-use handler (enforce mode)", () => {
    beforeEach(() => {
      const content = `
## Meta
mode: enforce

## Rules

### [no-rm-rf] No dangerous rm
- **severity**: error
- **check**: tool-restriction
- **tools**: run_shell_command
- **pattern**: rm -rf
- **message**: Dangerous rm command detected
`
      fs.writeFileSync(path.join(testProjectPath, "CONSTITUTION.md"), content)
    })

    it("should block in enforce mode", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "pre-tool-use",
        toolName: "run_shell_command",
        toolArgs: { command: "rm -rf /tmp/test" },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.blocked).toBe(true)
      expect(result.data?.validation?.violations).toHaveLength(1)
      expect(result.message).toContain("阻断")
    })
  })

  describe("post-tool-use handler (content-pattern)", () => {
    beforeEach(() => {
      const content = `
## Meta
mode: warn-only

## Rules

### [no-console] No console.log
- **severity**: warning
- **check**: content-pattern
- **pattern**: console\\.log\\(
- **file_filter**: *.ts
- **message**: Use logger instead
`
      fs.writeFileSync(path.join(testProjectPath, "CONSTITUTION.md"), content)
    })

    it("should detect content pattern violations", async () => {
      // First load constitution
      await menkanRuleValidator.execute({
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "session-start",
      })

      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "write_file",
        toolArgs: {
          path: "/src/app.ts",
          content: 'console.log("debug")',
        },
        toolResult: { success: true },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.blocked).toBe(false)  // Never block post-tool-use
      expect(result.data?.validation?.warnings).toHaveLength(1)
    })

    it("should not trigger for non-matching file filter", async () => {
      await menkanRuleValidator.execute({
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "session-start",
      })

      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "post-tool-use",
        toolName: "write_file",
        toolArgs: {
          path: "/src/app.js",  // .js not .ts
          content: 'console.log("debug")',
        },
        toolResult: { success: true },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.data?.validation).toBeUndefined()
    })
  })

  describe("file-pattern rules", () => {
    beforeEach(() => {
      const content = `
## Meta
mode: enforce

## Rules

### [no-vendor] No vendor edits
- **severity**: error
- **check**: file-pattern
- **pattern**: vendor/
- **action**: forbid
- **message**: Do not edit vendor files
`
      fs.writeFileSync(path.join(testProjectPath, "CONSTITUTION.md"), content)
    })

    it("should block forbidden file patterns", async () => {
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "pre-tool-use",
        toolName: "edit_file",
        toolArgs: { path: "/project/vendor/lib.js" },
      }

      const result = await menkanRuleValidator.execute(ctx)
      expect(result.blocked).toBe(true)
      expect(result.data?.validation?.violations[0].ruleId).toBe("no-vendor")
    })
  })

  describe("state management", () => {
    it("should reset state", async () => {
      fs.writeFileSync(
        path.join(testProjectPath, "CONSTITUTION.md"),
        "## Rules\n### [r1] R1\n- **severity**: warning"
      )

      // Load state
      await menkanRuleValidator.execute({
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "session-start",
      })

      // Reset
      resetValidatorState(testProjectPath)

      // Should reload on next call
      const ctx: HookContext = {
        config: createMockConfig(),
        projectPath: testProjectPath,
        trigger: "pre-tool-use",
        toolName: "test",
        toolArgs: {},
      }
      const result = await menkanRuleValidator.execute(ctx)
      // Should work without errors (lazy loads)
      expect(result.blocked).toBe(false)
    })
  })
})
