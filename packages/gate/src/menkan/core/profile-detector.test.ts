import { describe, it, expect } from "vitest"
import {
  detectProfile,
  detectProfileFromPrompt,
  formatDetectionResult,
} from "./profile-detector"

describe("profile-detector", () => {
  describe("detectProfile", () => {
    it("should detect greenfield profile from keywords", () => {
      const result = detectProfile({
        prompt: "新项目，从头开始搭建用户系统",
        projectPath: "/nonexistent/path",
        hasExistingCode: false,
      })
      
      expect(result.profile).toBe("greenfield")
      expect(result.confidence).toBeGreaterThan(0)
    })

    it("should detect fix profile from keywords", () => {
      const result = detectProfile({
        prompt: "修复登录页面的 bug，用户无法登录",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("fix")
    })

    it("should detect refactor profile from keywords", () => {
      const result = detectProfile({
        prompt: "重构认证模块，提升代码可维护性",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("refactor")
    })

    it("should detect improve profile from keywords", () => {
      const result = detectProfile({
        prompt: "优化数据库查询性能",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("improve")
    })

    it("should detect add_feature profile from keywords", () => {
      const result = detectProfile({
        prompt: "添加用户头像上传功能",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("add_feature")
    })

    it("should detect iterate profile from keywords", () => {
      const result = detectProfile({
        prompt: "修改用户配置页面的布局",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("iterate")
    })

    it("should default to greenfield when no existing code", () => {
      const result = detectProfile({
        prompt: "做一个系统",
        projectPath: "/nonexistent/path",
        hasExistingCode: false,
      })
      
      expect(result.profile).toBe("greenfield")
    })

    it("should detect from git branch name", () => {
      const result = detectProfile({
        prompt: "处理这个功能",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
        gitInfo: {
          hasRepo: true,
          branchName: "fix/login-error",
        },
      })
      
      expect(result.profile).toBe("fix")
      expect(result.signals.some(s => s.includes("分支名匹配"))).toBe(true)
    })

    it("should detect from feature branch", () => {
      const result = detectProfile({
        prompt: "实现这个功能",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
        gitInfo: {
          hasRepo: true,
          branchName: "feature/user-avatar",
        },
      })
      
      expect(result.profile).toBe("add_feature")
    })

    it("should detect from recent commit messages", () => {
      const result = detectProfile({
        prompt: "继续之前的工作",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
        gitInfo: {
          hasRepo: true,
          branchName: "main",
          recentCommitMessages: ["fix: login bug", "fix: session timeout"],
        },
      })
      
      expect(result.profile).toBe("fix")
    })

    it("should combine multiple signals", () => {
      const result = detectProfile({
        prompt: "修复用户登录问题",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
        gitInfo: {
          hasRepo: true,
          branchName: "fix/auth-issue",
          recentCommitMessages: ["fix: temporary workaround"],
        },
      })
      
      expect(result.profile).toBe("fix")
      expect(result.confidence).toBeGreaterThan(0.5)
      expect(result.signals.length).toBeGreaterThan(1)
    })
  })

  describe("detectProfileFromPrompt", () => {
    it("should work as shorthand for detectProfile", () => {
      const result = detectProfileFromPrompt("新建一个项目", "/nonexistent/path")
      
      expect(result.profile).toBeDefined()
      expect(result.confidence).toBeDefined()
      expect(result.reason).toBeDefined()
    })
  })

  describe("formatDetectionResult", () => {
    it("should format result as readable string", () => {
      const result = {
        profile: "fix" as const,
        confidence: 0.8,
        reason: "修复问题",
        signals: ["关键词匹配: fix", "分支名匹配: fix/bug"],
      }
      
      const formatted = formatDetectionResult(result)
      
      expect(formatted).toContain("fix")
      expect(formatted).toContain("修复问题")
      expect(formatted).toContain("80%")
      expect(formatted).toContain("关键词匹配")
    })

    it("should limit signals shown", () => {
      const result = {
        profile: "greenfield" as const,
        confidence: 0.9,
        reason: "新建项目",
        signals: Array(10).fill("signal"),
      }
      
      const formatted = formatDetectionResult(result)
      const signalMatches = formatted.match(/signal/g)
      
      expect(signalMatches?.length).toBeLessThanOrEqual(5)
    })
  })

  describe("English keywords", () => {
    it("should detect fix from English keywords", () => {
      const result = detectProfile({
        prompt: "Fix the bug in authentication module",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("fix")
    })

    it("should detect refactor from English keywords", () => {
      const result = detectProfile({
        prompt: "Refactor the database layer",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("refactor")
    })

    it("should detect improve from performance keywords", () => {
      const result = detectProfile({
        prompt: "Improve performance of the API",
        projectPath: "/nonexistent/path",
        hasExistingCode: true,
      })
      
      expect(result.profile).toBe("improve")
    })

    it("should detect greenfield from new project keywords", () => {
      const result = detectProfile({
        prompt: "Create new project from scratch",
        projectPath: "/nonexistent/path",
        hasExistingCode: false,
      })
      
      expect(result.profile).toBe("greenfield")
    })
  })
})
