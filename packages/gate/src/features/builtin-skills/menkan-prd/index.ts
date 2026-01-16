import * as path from "path"
import * as fs from "fs"
import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, PrdGeneratorInput } from "../types"

function extractFeatureName(userIntent: string): string {
  const match = userIntent.match(/(?:实现|创建|开发|构建)(.+?)(?:功能|系统|模块|服务)?$/u)
  if (match) {
    return match[1].trim()
  }
  return userIntent.slice(0, 30).replace(/[^\w\u4e00-\u9fa5]/g, "-")
}

function generateReqId(index: number): string {
  return `REQ-${String(index).padStart(3, "0")}`
}

function parseUserIntent(input: PrdGeneratorInput): {
  featureName: string
  overview: string
  requirements: Array<{ id: string; title: string; description: string; acs: string[] }>
  constraints: string[]
} {
  const userIntent = input.userIntent || ""
  const featureName = extractFeatureName(userIntent)
  const overview = userIntent
  
  const requirements = [
    {
      id: generateReqId(1),
      title: "核心功能",
      description: `实现 ${featureName} 的核心业务逻辑`,
      acs: [
        "功能按预期工作",
        "错误情况正确处理",
      ],
    },
    {
      id: generateReqId(2),
      title: "用户接口",
      description: `提供 ${featureName} 的用户交互接口`,
      acs: [
        "接口易于使用",
        "响应及时准确",
      ],
    },
  ]

  const constraints = input.constraints || [
    "遵循项目现有代码规范",
    "保持向后兼容性",
  ]

  return { featureName, overview, requirements, constraints }
}

function generatePrdContent(parsed: ReturnType<typeof parseUserIntent>): string {
  let content = `# PRD - ${parsed.featureName}

## 概述
${parsed.overview}

## 功能需求
`

  for (const req of parsed.requirements) {
    content += `
### ${req.id}: ${req.title}
${req.description}

**AC**:
${req.acs.map((ac, i) => `${i + 1}. ${ac}`).join("\n")}
`
  }

  content += `
## 非功能需求

### NFR-001: 性能
- 响应时间 < 200ms
- 内存占用合理

### NFR-002: 可维护性
- 代码结构清晰
- 有充分的测试覆盖

## 约束条件
${parsed.constraints.map(c => `- ${c}`).join("\n")}

## 验收标准
${parsed.requirements.map(r => `- [ ] ${r.id} 功能实现并测试通过`).join("\n")}
- [ ] 符合 NFR 性能要求
- [ ] 代码审查通过
`

  return content
}

async function execute(ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const prdInput = input as PrdGeneratorInput
  
  if (!prdInput.userIntent) {
    return createErrorOutput("缺少 userIntent 参数")
  }

  const parsed = parseUserIntent(prdInput)
  const content = generatePrdContent(parsed)
  
  const specDir = path.join(ctx.projectPath, "spec", ctx.featureId)
  const prdPath = path.join(specDir, "PRD.md")

  if (!fs.existsSync(specDir)) {
    fs.mkdirSync(specDir, { recursive: true })
  }

  fs.writeFileSync(prdPath, content, "utf-8")

  return createSkillOutput({
    artifacts: [{
      path: prdPath,
      content,
      type: "prd",
    }],
    message: `✅ PRD 已生成: ${prdPath}`,
    data: {
      featureName: parsed.featureName,
      requirementCount: parsed.requirements.length,
      reqIds: parsed.requirements.map(r => r.id),
    },
  })
}

export const menkanPrdGenerator: Skill = {
  name: "menkan-prd-generator",
  description: "生成结构化 PRD 文档",
  execute,
}

export default menkanPrdGenerator
