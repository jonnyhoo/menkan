import * as path from "path"
import * as fs from "fs"
import { Skill, SkillContext, SkillOutput, createSkillOutput, createErrorOutput, DesignGeneratorInput } from "../types"

interface ParsedPrd {
  featureName: string
  requirements: Array<{ id: string; title: string }>
  nfrs: string[]
}

function parsePrdContent(content: string): ParsedPrd {
  const featureMatch = content.match(/^#\s*PRD\s*-\s*(.+)$/m)
  const featureName = featureMatch ? featureMatch[1].trim() : "Unknown Feature"

  const requirements: ParsedPrd["requirements"] = []
  const reqMatches = content.matchAll(/###\s*(REQ-\d+):\s*(.+)$/gm)
  for (const match of reqMatches) {
    requirements.push({ id: match[1], title: match[2].trim() })
  }

  const nfrs: string[] = []
  const nfrSection = content.match(/##\s*非功能需求[\s\S]*?(?=##|$)/i)
  if (nfrSection) {
    const nfrMatches = nfrSection[0].matchAll(/###\s*NFR-\d+:\s*(.+)$/gm)
    for (const match of nfrMatches) {
      nfrs.push(match[1].trim())
    }
  }

  return { featureName, requirements, nfrs }
}

function generateDesignContent(prd: ParsedPrd, techStack: string[]): string {
  const stackList = techStack.length > 0 ? techStack : ["TypeScript", "Node.js"]
  
  let content = `# DESIGN - ${prd.featureName}

## 技术栈
${stackList.map(s => `- ${s}`).join("\n")}

## 架构设计

### 整体架构
\`\`\`
┌─────────────────────────────────────┐
│            用户接口层                │
├─────────────────────────────────────┤
│            业务逻辑层                │
├─────────────────────────────────────┤
│            数据访问层                │
└─────────────────────────────────────┘
\`\`\`

### 模块划分
`

  for (const req of prd.requirements) {
    content += `
#### ${req.id} - ${req.title}
- 职责: 实现 ${req.title} 相关功能
- 依赖: 基础设施模块
`
  }

  content += `
## 接口设计

### API 接口
\`\`\`typescript
interface ${prd.featureName.replace(/[^\w]/g, "")}Service {
  // 主要操作
  execute(input: Input): Promise<Output>
  
  // 查询操作
  query(params: QueryParams): Promise<QueryResult>
}
\`\`\`

### 数据模型
\`\`\`typescript
interface ${prd.featureName.replace(/[^\w]/g, "")}Entity {
  id: string
  createdAt: Date
  updatedAt: Date
  // 业务字段
}
\`\`\`

## 安全考虑

### 输入验证
- 所有外部输入必须通过 schema 验证
- 使用 zod 进行类型安全的验证

### 权限控制
- 实现基于角色的访问控制
- 敏感操作需要认证

## 错误处理

### 错误分类
- 业务错误: 返回明确的错误码和消息
- 系统错误: 记录日志，返回通用错误

### 重试策略
- 网络错误: 指数退避重试
- 业务错误: 不重试

## 性能考虑
`

  for (const nfr of prd.nfrs) {
    content += `- ${nfr}: 通过缓存/优化实现\n`
  }

  content += `
## 测试策略

### 单元测试
- 覆盖所有核心业务逻辑
- 使用 mock 隔离外部依赖

### 集成测试
- 测试模块间交互
- 测试 API 端到端流程

## 需求追溯
${prd.requirements.map(r => `- ${r.id}: ${r.title}`).join("\n")}
`

  return content
}

async function execute(ctx: SkillContext, input: Record<string, unknown>): Promise<SkillOutput> {
  const designInput = input as DesignGeneratorInput
  
  const prdPath = designInput.prdPath || path.join(ctx.projectPath, "spec", ctx.featureId, "PRD.md")
  
  if (!fs.existsSync(prdPath)) {
    return createErrorOutput(`PRD 文件不存在: ${prdPath}`)
  }

  const prdContent = fs.readFileSync(prdPath, "utf-8")
  const parsedPrd = parsePrdContent(prdContent)
  
  const techStack = designInput.techStack || []
  const content = generateDesignContent(parsedPrd, techStack)
  
  const specDir = path.dirname(prdPath)
  const designPath = path.join(specDir, "DESIGN.md")

  fs.writeFileSync(designPath, content, "utf-8")

  return createSkillOutput({
    artifacts: [{
      path: designPath,
      content,
      type: "design",
    }],
    message: `✅ DESIGN 已生成: ${designPath}`,
    data: {
      featureName: parsedPrd.featureName,
      requirementCount: parsedPrd.requirements.length,
      referencedReqs: parsedPrd.requirements.map(r => r.id),
    },
  })
}

export const menkanDesignGenerator: Skill = {
  name: "menkan-design-generator",
  description: "基于 PRD 生成技术设计文档",
  execute,
}

export default menkanDesignGenerator
