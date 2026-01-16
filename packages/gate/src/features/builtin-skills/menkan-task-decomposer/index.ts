import * as path from "path"
import * as fs from "fs"
import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, TaskDecomposerInput } from "../types"

interface ParsedDesign {
  featureName: string
  modules: Array<{ name: string; description: string }>
  referencedReqs: string[]
}

function parseDesignContent(content: string): ParsedDesign {
  const featureMatch = content.match(/^#\s*DESIGN\s*-\s*(.+)$/m)
  const featureName = featureMatch ? featureMatch[1].trim() : "Unknown Feature"

  const modules: ParsedDesign["modules"] = []
  const moduleMatches = content.matchAll(/####\s*(REQ-\d+)\s*-\s*(.+)$/gm)
  for (const match of moduleMatches) {
    modules.push({ name: match[1], description: match[2].trim() })
  }

  if (modules.length === 0) {
    const sectionMatches = content.matchAll(/###\s*(.+)$/gm)
    for (const match of sectionMatches) {
      const name = match[1].trim()
      if (!["整体架构", "API 接口", "数据模型", "需求追溯"].includes(name)) {
        modules.push({ name, description: name })
      }
    }
  }

  const referencedReqs: string[] = []
  const reqMatches = content.matchAll(/REQ-\d+/g)
  for (const match of reqMatches) {
    if (!referencedReqs.includes(match[0])) {
      referencedReqs.push(match[0])
    }
  }

  return { featureName, modules, referencedReqs }
}

function generateTasks(design: ParsedDesign, maxTasks: number): string {
  const tasks: Array<{ title: string; refs: string[]; estimate: string }> = []

  tasks.push({
    title: "项目初始化和依赖配置",
    refs: [],
    estimate: "1h",
  })

  for (const req of design.referencedReqs.slice(0, Math.min(design.referencedReqs.length, maxTasks - 4))) {
    const module = design.modules.find(m => m.name === req)
    const desc = module?.description || req

    tasks.push({
      title: `实现 ${desc} 核心逻辑`,
      refs: [req],
      estimate: "2h",
    })

    tasks.push({
      title: `为 ${desc} 编写单元测试`,
      refs: [req],
      estimate: "1h",
    })
  }

  tasks.push({
    title: "集成测试和端到端验证",
    refs: design.referencedReqs,
    estimate: "2h",
  })

  tasks.push({
    title: "文档更新和代码审查",
    refs: [],
    estimate: "1h",
  })

  const limitedTasks = tasks.slice(0, maxTasks)

  let content = `# TASKS - ${design.featureName}

## 任务清单
`

  for (const task of limitedTasks) {
    const refsStr = task.refs.length > 0 ? `\n  refs: [${task.refs.join(", ")}]` : ""
    content += `
- [ ] ${task.title}${refsStr}
  估时: ${task.estimate}
`
  }

  content += `
## 进度追踪
- 总任务数: ${limitedTasks.length}
- 已完成: 0
- 进行中: 0

## 需求覆盖
${design.referencedReqs.map(r => `- ${r}: 已分解`).join("\n")}
`

  return content
}

async function execute(ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const taskInput = input as TaskDecomposerInput

  const designPath = taskInput.designPath || path.join(ctx.projectPath, "spec", ctx.featureId, "DESIGN.md")

  if (!fs.existsSync(designPath)) {
    return createErrorOutput(`DESIGN 文件不存在: ${designPath}`)
  }

  const designContent = fs.readFileSync(designPath, "utf-8")
  const parsedDesign = parseDesignContent(designContent)

  const maxTasks = taskInput.maxTasks || 20
  const content = generateTasks(parsedDesign, maxTasks)

  const specDir = path.dirname(designPath)
  const tasksPath = path.join(specDir, "TASKS.md")

  fs.writeFileSync(tasksPath, content, "utf-8")

  const taskCount = (content.match(/- \[ \]/g) || []).length

  return createSkillOutput({
    artifacts: [{
      path: tasksPath,
      content,
      type: "tasks",
    }],
    message: `✅ TASKS 已生成: ${tasksPath} (${taskCount} 个任务)`,
    data: {
      featureName: parsedDesign.featureName,
      taskCount,
      referencedReqs: parsedDesign.referencedReqs,
    },
  })
}

export const menkanTaskDecomposer: Skill = {
  name: "menkan-task-decomposer",
  description: "基于 DESIGN 分解为原子任务",
  execute,
}

export default menkanTaskDecomposer
