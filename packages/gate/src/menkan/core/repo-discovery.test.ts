import { describe, it, expect } from "vitest"
import * as path from "path"
import * as fs from "fs"
import * as os from "os"
import {
  discoverRepoChecks,
  detectPackageManager,
  formatDiscoveryResult,
  getTestExistsCheck,
} from "./repo-discovery"

describe("repo-discovery", () => {
  const createTempDir = (): string => {
    const tmpDir = path.join(os.tmpdir(), `menkan-test-${Date.now()}`)
    fs.mkdirSync(tmpDir, { recursive: true })
    return tmpDir
  }

  const cleanupTempDir = (dir: string): void => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore cleanup errors
    }
  }

  describe("discoverRepoChecks", () => {
    it("should detect bun project", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "bun.lockb"), "")
        fs.writeFileSync(path.join(tmpDir, "package.json"), "{}")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("bun")
        expect(result.detectedFrom).toContain("bun.lockb")
        expect(result.suggestedChecks.length).toBeGreaterThan(0)
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect node project", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "package-lock.json"), "{}")
        fs.writeFileSync(path.join(tmpDir, "package.json"), "{}")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("node")
        expect(result.detectedFrom).toContain("package-lock.json")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect python project", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "pyproject.toml"), "")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("python")
        expect(result.detectedFrom).toContain("pyproject.toml")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect go project", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "go.mod"), "module test")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("go")
        expect(result.detectedFrom).toContain("go.mod")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect rust project", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "Cargo.toml"), "[package]")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("rust")
        expect(result.detectedFrom).toContain("Cargo.toml")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should return unknown for empty directory", () => {
      const tmpDir = createTempDir()
      try {
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("unknown")
        expect(result.detectedFrom).toHaveLength(0)
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect monorepo with pnpm-workspace.yaml", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "package.json"), "{}")
        fs.writeFileSync(path.join(tmpDir, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'")
        fs.mkdirSync(path.join(tmpDir, "packages", "api"), { recursive: true })
        fs.writeFileSync(path.join(tmpDir, "packages", "api", "package.json"), "{}")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("monorepo")
        expect(result.workspaces).toBeDefined()
        expect(result.workspaces?.length).toBeGreaterThan(0)
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect monorepo with package.json workspaces", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({
          workspaces: ["packages/*"]
        }))
        fs.mkdirSync(path.join(tmpDir, "packages", "web"), { recursive: true })
        fs.writeFileSync(path.join(tmpDir, "packages", "web", "package.json"), "{}")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.projectType).toBe("monorepo")
        expect(result.workspaces).toBeDefined()
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should suggest correct checks for each project type", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "go.mod"), "module test")
        
        const result = discoverRepoChecks(tmpDir)
        
        expect(result.suggestedChecks.some(c => c.kind === "tests")).toBe(true)
        expect(result.suggestedChecks.some(c => c.kind === "build")).toBe(true)
        
        const testCheck = result.suggestedChecks.find(c => c.kind === "tests")
        expect(testCheck?.executor.type).toBe("command")
        if (testCheck?.executor.type === "command") {
          expect(testCheck.executor.command).toContain("go")
        }
      } finally {
        cleanupTempDir(tmpDir)
      }
    })
  })

  describe("detectPackageManager", () => {
    it("should detect bun", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "bun.lockb"), "")
        
        const result = detectPackageManager(tmpDir)
        expect(result).toBe("bun")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect pnpm", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "pnpm-lock.yaml"), "")
        
        const result = detectPackageManager(tmpDir)
        expect(result).toBe("pnpm")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should detect yarn", () => {
      const tmpDir = createTempDir()
      try {
        fs.writeFileSync(path.join(tmpDir, "yarn.lock"), "")
        
        const result = detectPackageManager(tmpDir)
        expect(result).toBe("yarn")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })

    it("should default to npm", () => {
      const tmpDir = createTempDir()
      try {
        const result = detectPackageManager(tmpDir)
        expect(result).toBe("npm")
      } finally {
        cleanupTempDir(tmpDir)
      }
    })
  })

  describe("getTestExistsCheck", () => {
    it("should return check for bun project", () => {
      const check = getTestExistsCheck("bun")
      
      expect(check).not.toBeNull()
      expect(check?.kind).toBe("test-exists")
      expect(check?.executor.type).toBe("tool")
    })

    it("should return check for python project", () => {
      const check = getTestExistsCheck("python")
      
      expect(check).not.toBeNull()
      expect(check?.kind).toBe("test-exists")
    })

    it("should return null for monorepo", () => {
      const check = getTestExistsCheck("monorepo")
      expect(check).toBeNull()
    })

    it("should return null for unknown", () => {
      const check = getTestExistsCheck("unknown")
      expect(check).toBeNull()
    })
  })

  describe("formatDiscoveryResult", () => {
    it("should format result as readable string", () => {
      const result = {
        projectType: "node" as const,
        suggestedChecks: [
          { id: "tests", kind: "tests" as const, executor: { type: "command" as const, command: ["npm", "test"] }, requiredIn: ["low" as const, "medium" as const] },
        ],
        detectedFrom: ["package.json", "package-lock.json"],
      }
      
      const formatted = formatDiscoveryResult(result)
      
      expect(formatted).toContain("node")
      expect(formatted).toContain("package.json")
      expect(formatted).toContain("tests")
    })

    it("should include workspaces for monorepo", () => {
      const result = {
        projectType: "monorepo" as const,
        suggestedChecks: [],
        detectedFrom: ["pnpm-workspace.yaml"],
        workspaces: [
          { path: "packages/api", projectType: "node" as const, suggestedChecks: [] },
          { path: "packages/web", projectType: "node" as const, suggestedChecks: [] },
        ],
      }
      
      const formatted = formatDiscoveryResult(result)
      
      expect(formatted).toContain("monorepo")
      expect(formatted).toContain("Monorepo")
      expect(formatted).toContain("packages/api")
      expect(formatted).toContain("packages/web")
    })
  })
})
