import { z } from "zod"
import { Profile, ProfileSchema } from "./types"
import * as fs from "fs"
import * as path from "path"
import { execSync } from "child_process"

export const ProfileDetectionResultSchema = z.object({
  profile: ProfileSchema,
  confidence: z.number().min(0).max(1),
  reason: z.string(),
  signals: z.array(z.string()),
})

export type ProfileDetectionResult = z.infer<typeof ProfileDetectionResultSchema>

interface DetectionContext {
  prompt: string
  projectPath: string
  hasExistingCode?: boolean
  gitInfo?: GitInfo
}

interface GitInfo {
  hasRepo: boolean
  branchName?: string
  hasUncommittedChanges?: boolean
  recentCommitMessages?: string[]
  changedFiles?: string[]
}

const PROFILE_KEYWORDS: Record<Profile, { patterns: RegExp[]; weight: number }> = {
  greenfield: {
    patterns: [
      /新功能/,
      /新项目/,
      /从头/,
      /从零/,
      /greenfield/i,
      /new\s+project/i,
      /create\s+new/i,
      /start\s+fresh/i,
      /scaffold/i,
      /初始化/,
      /搭建/,
    ],
    weight: 1.0,
  },
  fix: {
    patterns: [
      /修复/,
      /fix/i,
      /bug/i,
      /问题/,
      /错误/,
      /error/i,
      /issue/i,
      /崩溃/,
      /crash/i,
      /broken/i,
      /不工作/,
      /doesn'?t\s+work/i,
      /报错/,
      /异常/,
    ],
    weight: 1.0,
  },
  refactor: {
    patterns: [
      /重构/,
      /refactor/i,
      /重写/,
      /rewrite/i,
      /改写/,
      /restructure/i,
      /重新设计/,
      /redesign/i,
      /clean\s*up/i,
      /整理/,
    ],
    weight: 0.9,
  },
  improve: {
    patterns: [
      /优化/,
      /improve/i,
      /改进/,
      /enhance/i,
      /增强/,
      /提升/,
      /boost/i,
      /性能/,
      /performance/i,
      /faster/i,
      /更快/,
      /better/i,
    ],
    weight: 0.8,
  },
  add_feature: {
    patterns: [
      /添加/,
      /增加/,
      /新增/,
      /add/i,
      /implement/i,
      /实现/,
      /支持/,
      /support/i,
      /enable/i,
      /引入/,
      /introduce/i,
    ],
    weight: 0.7,
  },
  iterate: {
    patterns: [
      /修改/,
      /更新/,
      /update/i,
      /change/i,
      /调整/,
      /tweak/i,
      /改/,
      /alter/i,
    ],
    weight: 0.5,
  },
}

const BRANCH_PATTERNS: Record<string, Profile> = {
  "^(feature|feat)[/-]": "add_feature",
  "^fix[/-]": "fix",
  "^bugfix[/-]": "fix",
  "^hotfix[/-]": "fix",
  "^refactor[/-]": "refactor",
  "^improve[/-]": "improve",
  "^perf[/-]": "improve",
  "^chore[/-]": "iterate",
  "^docs[/-]": "iterate",
}

function getGitInfo(projectPath: string): GitInfo {
  try {
    const gitDir = path.join(projectPath, ".git")
    if (!fs.existsSync(gitDir)) {
      return { hasRepo: false }
    }

    let branchName: string | undefined
    let hasUncommittedChanges = false
    let recentCommitMessages: string[] = []
    let changedFiles: string[] = []

    try {
      branchName = execSync("git rev-parse --abbrev-ref HEAD", {
        cwd: projectPath,
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
      }).trim()
    } catch {
      // ignore
    }

    try {
      const status = execSync("git status --porcelain", {
        cwd: projectPath,
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
      }).trim()
      hasUncommittedChanges = status.length > 0
      changedFiles = status
        .split("\n")
        .filter(line => line.length > 0)
        .map(line => line.slice(3))
    } catch {
      // ignore
    }

    try {
      const logs = execSync("git log --oneline -5 --format=%s", {
        cwd: projectPath,
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
      }).trim()
      recentCommitMessages = logs.split("\n").filter(line => line.length > 0)
    } catch {
      // ignore
    }

    return {
      hasRepo: true,
      branchName,
      hasUncommittedChanges,
      recentCommitMessages,
      changedFiles,
    }
  } catch {
    return { hasRepo: false }
  }
}

function detectFromPrompt(prompt: string): { profile: Profile; score: number; signals: string[] } {
  const lower = prompt.toLowerCase()
  const scores: Record<Profile, { score: number; signals: string[] }> = {
    greenfield: { score: 0, signals: [] },
    iterate: { score: 0, signals: [] },
    refactor: { score: 0, signals: [] },
    add_feature: { score: 0, signals: [] },
    improve: { score: 0, signals: [] },
    fix: { score: 0, signals: [] },
  }

  for (const [profile, config] of Object.entries(PROFILE_KEYWORDS) as [Profile, typeof PROFILE_KEYWORDS[Profile]][]) {
    for (const pattern of config.patterns) {
      if (pattern.test(lower) || pattern.test(prompt)) {
        scores[profile].score += config.weight
        scores[profile].signals.push(`关键词匹配: ${pattern.source}`)
      }
    }
  }

  const best = Object.entries(scores).reduce(
    (acc, [profile, data]) => {
      if (data.score > acc.score) {
        return { profile: profile as Profile, score: data.score, signals: data.signals }
      }
      return acc
    },
    { profile: "iterate" as Profile, score: 0, signals: [] as string[] },
  )

  return best
}

function detectFromBranch(branchName: string): { profile: Profile | null; signal: string } {
  for (const [pattern, profile] of Object.entries(BRANCH_PATTERNS)) {
    if (new RegExp(pattern, "i").test(branchName)) {
      return { profile, signal: `分支名匹配: ${branchName} → ${profile}` }
    }
  }
  return { profile: null, signal: "" }
}

function detectFromCommitMessages(messages: string[]): { profile: Profile | null; signal: string } {
  const combined = messages.join(" ").toLowerCase()
  
  if (/fix|bug|修复|问题/.test(combined)) {
    return { profile: "fix", signal: "近期提交含修复相关内容" }
  }
  if (/refactor|重构/.test(combined)) {
    return { profile: "refactor", signal: "近期提交含重构相关内容" }
  }
  if (/feat|feature|add|新增|添加/.test(combined)) {
    return { profile: "add_feature", signal: "近期提交含新功能相关内容" }
  }
  
  return { profile: null, signal: "" }
}

function hasExistingCodebase(projectPath: string): boolean {
  const srcDirs = ["src", "lib", "app", "packages"]
  
  for (const dir of srcDirs) {
    const fullPath = path.join(projectPath, dir)
    if (fs.existsSync(fullPath)) {
      try {
        const entries = fs.readdirSync(fullPath)
        if (entries.some(e => /\.(ts|js|py|go|rs)$/.test(e))) {
          return true
        }
      } catch {
        // ignore
      }
    }
  }
  
  return false
}

export function detectProfile(ctx: DetectionContext): ProfileDetectionResult {
  const signals: string[] = []
  const weights: Record<Profile, number> = {
    greenfield: 0,
    iterate: 0,
    refactor: 0,
    add_feature: 0,
    improve: 0,
    fix: 0,
  }

  const promptResult = detectFromPrompt(ctx.prompt)
  if (promptResult.score > 0) {
    weights[promptResult.profile] += promptResult.score * 2
    signals.push(...promptResult.signals)
  }

  const gitInfo = ctx.gitInfo ?? getGitInfo(ctx.projectPath)

  if (gitInfo.hasRepo && gitInfo.branchName) {
    const branchResult = detectFromBranch(gitInfo.branchName)
    if (branchResult.profile) {
      weights[branchResult.profile] += 1.5
      signals.push(branchResult.signal)
    }
  }

  if (gitInfo.recentCommitMessages && gitInfo.recentCommitMessages.length > 0) {
    const commitResult = detectFromCommitMessages(gitInfo.recentCommitMessages)
    if (commitResult.profile) {
      weights[commitResult.profile] += 0.5
      signals.push(commitResult.signal)
    }
  }

  const hasCode = ctx.hasExistingCode ?? hasExistingCodebase(ctx.projectPath)
  
  if (!hasCode) {
    weights.greenfield += 2
    signals.push("项目无现有代码 → 倾向 greenfield")
  } else {
    weights.iterate += 0.5
    signals.push("项目有现有代码 → 倾向 iterate")
  }

  const PROFILE_TIEBREAK: Record<Profile, number> = {
    fix: 6,
    refactor: 5,
    add_feature: 4,
    improve: 3,
    iterate: 2,
    greenfield: 1,
  }

  const best = Object.entries(weights).reduce(
    (acc, [profile, weight]) => {
      const p = profile as Profile

      if (weight > acc.weight) {
        return { profile: p, weight }
      }

      // Tie-break: prefer more "specific" intents (e.g. fix/refactor) over generic iterate.
      if (weight === acc.weight && weight > 0 && PROFILE_TIEBREAK[p] > PROFILE_TIEBREAK[acc.profile]) {
        return { profile: p, weight }
      }

      return acc
    },
    { profile: "iterate" as Profile, weight: 0 },
  )

  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0)
  const confidence = totalWeight > 0 ? Math.min(best.weight / totalWeight, 1) : 0.5

  const reasons: Record<Profile, string> = {
    greenfield: "新建项目",
    iterate: "迭代现有功能",
    refactor: "重构代码",
    add_feature: "添加新功能",
    improve: "性能/质量优化",
    fix: "修复问题",
  }

  return {
    profile: best.profile,
    confidence,
    reason: reasons[best.profile],
    signals,
  }
}

export function detectProfileFromPrompt(prompt: string, projectPath: string): ProfileDetectionResult {
  return detectProfile({ prompt, projectPath })
}

export function formatDetectionResult(result: ProfileDetectionResult): string {
  const lines = [
    `📊 Profile 检测结果`,
    `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
    `推荐: ${result.profile} (${result.reason})`,
    `置信度: ${(result.confidence * 100).toFixed(0)}%`,
  ]

  if (result.signals.length > 0) {
    lines.push(``, `📌 检测信号:`)
    for (const signal of result.signals.slice(0, 5)) {
      lines.push(`  - ${signal}`)
    }
  }

  return lines.join("\n")
}
