import { describe, it, expect } from "vitest"
import { menkanCodeReview } from "./index"
import type { SkillContext } from "../types"
import type { MenkanConfig } from "../../../menkan/core/types"
import * as fs from "fs"
import * as path from "path"
import * as os from "os"

const createMockConfig = (): MenkanConfig => ({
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
})

const createMockContext = (): SkillContext => ({
  config: createMockConfig(),
  projectPath: os.tmpdir(),
  featureId: "test-feature",
})

function createTempFile(content: string, filename: string): string {
  const tmpDir = os.tmpdir()
  const filePath = path.join(tmpDir, `menkan-test-${Date.now()}-${filename}`)
  fs.writeFileSync(filePath, content, "utf-8")
  return filePath
}

function cleanupTempFile(filePath: string): void {
  try {
    fs.unlinkSync(filePath)
  } catch {
    // ignore
  }
}

describe("menkan-code-review", () => {
  describe("metadata", () => {
    it("should have correct name", () => {
      expect(menkanCodeReview.name).toBe("menkan-code-review")
    })

    it("should have description", () => {
      expect(menkanCodeReview.description).toBeDefined()
    })
  })

  describe("existing security patterns", () => {
    it("should detect hardcoded credentials", async () => {
      const content = `const apiKey = "sk-1234567890abcdef";`
      const filePath = createTempFile(content, "credentials.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("硬编码凭证") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect eval usage", async () => {
      const content = `const result = eval("1 + 2");`
      const filePath = createTempFile(content, "eval.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("eval") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect innerHTML assignment", async () => {
      const content = `element.innerHTML = userInput;`
      const filePath = createTempFile(content, "innerhtml.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("innerHTML") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect dangerouslySetInnerHTML", async () => {
      const content = `<div dangerouslySetInnerHTML={{ __html: html }} />`
      const filePath = createTempFile(content, "dangerous.tsx")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("dangerouslySetInnerHTML") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })
  })

  describe("new security patterns from security-guidance", () => {
    it("should detect GitHub Actions workflow injection risk", async () => {
      const content = `
name: CI
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: echo "\${{ github.event.issue.title }}"
`
      const filePath = createTempFile(content, "workflow.yml")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({
            message: expect.stringContaining("GitHub Actions"),
            severity: "blocker",
          })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect child_process.exec command injection", async () => {
      const content = `
import { exec } from "child_process";
child_process.exec(\`ls \${userInput}\`);
`
      const filePath = createTempFile(content, "exec.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("child_process.exec") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect execSync command injection", async () => {
      const content = `const output = execSync(\`cat \${file}\`);`
      const filePath = createTempFile(content, "execsync.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("child_process.exec") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect new Function() code injection", async () => {
      const content = `const fn = new Function("return " + userCode);`
      const filePath = createTempFile(content, "function.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("new Function()") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect document.write XSS risk", async () => {
      const content = `document.write("<script>" + userInput + "</script>");`
      const filePath = createTempFile(content, "docwrite.ts")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("document.write") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect pickle deserialization risk (Python)", async () => {
      const content = `
import pickle
data = pickle.load(open("data.pkl", "rb"))
obj = pickle.loads(user_data)
`
      const filePath = createTempFile(content, "pickle_test.py")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({
            message: expect.stringContaining("pickle"),
            severity: "blocker",
          })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect os.system command injection (Python)", async () => {
      const content = `
import os
os.system("rm -rf " + user_input)
`
      const filePath = createTempFile(content, "ossystem.py")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("os.system") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })

    it("should detect from os import system (Python)", async () => {
      const content = `
from os import system
system("ls " + path)
`
      const filePath = createTempFile(content, "ossystem2.py")

      try {
        const result = await menkanCodeReview.execute(createMockContext(), {
          files: [filePath],
          focusAreas: ["security"],
        })

        expect(result.data?.reviews?.[0]?.issues).toContainEqual(
          expect.objectContaining({ message: expect.stringContaining("os.system") })
        )
      } finally {
        cleanupTempFile(filePath)
      }
    })
  })

  describe("error handling", () => {
    it("should return error when files list is empty", async () => {
      const result = await menkanCodeReview.execute(createMockContext(), {
        files: [],
        focusAreas: ["security"],
      })

      expect(result.success).toBe(false)
      expect(result.error).toContain("缺少")
    })

    it("should handle non-existent files gracefully", async () => {
      const result = await menkanCodeReview.execute(createMockContext(), {
        files: ["/nonexistent/file.ts"],
        focusAreas: ["security"],
      })

      // Should not throw, reviews array should be empty or contain skipped note
      expect(result.success).toBe(true)
    })
  })
})
