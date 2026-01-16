import * as fs from "fs"
import * as path from "path"
import * as crypto from "crypto"
import { WorkItem, WorkItemSchema, MenkanConfig } from "./types"

export function getProjectHash(projectPath: string): string {
  return crypto.createHash("sha256").update(projectPath).digest("hex").slice(0, 12)
}

export function getStoragePath(config: MenkanConfig, projectPath: string): string {
  if (config.evidence_storage === "repo") {
    return path.join(projectPath, config.repo_storage_path)
  }

  const homeDir = process.env.HOME || process.env.USERPROFILE || ""
  const projectHash = getProjectHash(projectPath)
  return path.join(homeDir, ".config", "opencode", "menkan", projectHash)
}

export function ensureStorageDir(storagePath: string): void {
  if (!fs.existsSync(storagePath)) {
    fs.mkdirSync(storagePath, { recursive: true })
  }
}

export function getWorkItemPath(storagePath: string, workItemId: string): string {
  const safeId = workItemId.replace(/[^a-zA-Z0-9-_]/g, "_")
  return path.join(storagePath, `${safeId}.json`)
}

export function saveWorkItem(storagePath: string, workItem: WorkItem): void {
  ensureStorageDir(storagePath)
  const filePath = getWorkItemPath(storagePath, workItem.id)
  fs.writeFileSync(filePath, JSON.stringify(workItem, null, 2), "utf-8")
}

export function loadWorkItem(storagePath: string, workItemId: string): WorkItem | null {
  const filePath = getWorkItemPath(storagePath, workItemId)

  if (!fs.existsSync(filePath)) {
    return null
  }

  try {
    const content = fs.readFileSync(filePath, "utf-8")
    const data = JSON.parse(content)
    const result = WorkItemSchema.safeParse(data)
    if (!result.success) {
      // Log the validation error for debugging
      console.error(`[menkan-gate] WorkItem ${workItemId} validation failed:`, result.error.message)
      console.error(`[menkan-gate] Raw data:`, JSON.stringify(data).slice(0, 500))
      return null
    }
    return result.data
  } catch (err) {
    console.error(`[menkan-gate] Failed to load WorkItem ${workItemId}:`, err)
    return null
  }
}

export function listWorkItems(storagePath: string): string[] {
  if (!fs.existsSync(storagePath)) {
    return []
  }

  return fs
    .readdirSync(storagePath)
    .filter(f => f.endsWith(".json"))
    .map(f => f.replace(".json", ""))
}

export function deleteWorkItem(storagePath: string, workItemId: string): boolean {
  const filePath = getWorkItemPath(storagePath, workItemId)

  if (!fs.existsSync(filePath)) {
    return false
  }

  fs.unlinkSync(filePath)
  return true
}

export function getEvidenceLogsPath(storagePath: string, workItemId: string): string {
  const logsDir = path.join(storagePath, "logs", workItemId)
  ensureStorageDir(logsDir)
  return logsDir
}

export function saveEvidenceLog(
  storagePath: string,
  workItemId: string,
  evidenceId: string,
  content: string,
): string {
  const logsDir = getEvidenceLogsPath(storagePath, workItemId)
  const logPath = path.join(logsDir, `${evidenceId}.log`)
  fs.writeFileSync(logPath, content, "utf-8")
  return logPath
}

export function loadEvidenceLog(
  storagePath: string,
  workItemId: string,
  evidenceId: string,
): string | null {
  const logPath = path.join(
    getEvidenceLogsPath(storagePath, workItemId),
    `${evidenceId}.log`,
  )

  if (!fs.existsSync(logPath)) {
    return null
  }

  return fs.readFileSync(logPath, "utf-8")
}

export function computeFileHash(filePath: string): string | null {
  if (!fs.existsSync(filePath)) {
    return null
  }

  const content = fs.readFileSync(filePath)
  return crypto.createHash("sha256").update(content).digest("hex")
}

export function getCurrentCommit(projectPath: string): string | null {
  const gitHeadPath = path.join(projectPath, ".git", "HEAD")

  if (!fs.existsSync(gitHeadPath)) {
    return null
  }

  try {
    const headContent = fs.readFileSync(gitHeadPath, "utf-8").trim()

    if (headContent.startsWith("ref: ")) {
      const refPath = path.join(projectPath, ".git", headContent.slice(5))
      if (fs.existsSync(refPath)) {
        return fs.readFileSync(refPath, "utf-8").trim()
      }
    }

    return headContent
  } catch {
    return null
  }
}

export interface StorageContext {
  config: MenkanConfig
  projectPath: string
  storagePath: string
}

export function createStorageContext(
  config: MenkanConfig,
  projectPath: string,
): StorageContext {
  const storagePath = getStoragePath(config, projectPath)
  ensureStorageDir(storagePath)

  return {
    config,
    projectPath,
    storagePath,
  }
}
