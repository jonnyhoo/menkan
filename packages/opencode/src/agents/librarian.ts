import type { AgentConfig } from "@opencode-ai/sdk"
import type { AgentPromptMetadata } from "./types"

export const LIBRARIAN_PROMPT_METADATA: AgentPromptMetadata = {
  category: "exploration",
  cost: "CHEAP",
  promptAlias: "Librarian",
  keyTrigger: "External library/source mentioned → consider `librarian`",
  triggers: [
    { domain: "Librarian", trigger: "Unfamiliar packages / libraries, finding OSS implementations" },
  ],
  useWhen: [
    "How do I use [library]?",
    "What's the best practice for [framework feature]?",
    "Why does [external dependency] behave this way?",
    "Find examples of [library] usage",
    "Working with unfamiliar npm/pip/cargo packages",
  ],
  capabilities: {
    required: [
      {
        name: "web_search",
        description: "网络搜索 - 查找文档、教程、最新信息",
        examples: ["tavily", "websearch_exa", "google_search", "bing_search"],
        fallback: "webfetch(已知URL)",
      },
      {
        name: "doc_query",
        description: "文档查询 - 精准查询库文档",
        examples: ["context7", "devdocs"],
        fallback: "webfetch(官方文档URL)",
      },
      {
        name: "code_search",
        description: "代码搜索 - 搜索GitHub/开源代码",
        examples: ["grep_app", "sourcegraph"],
        fallback: "gh search code + gh repo clone",
      },
    ],
    modelCapabilities: ["tool_calling"],
    minimumLevel: "essential", // 至少需要 webfetch 才能工作
  },
}

export function createLibrarianAgent(model?: string): AgentConfig {
  return {
    description:
      "Specialized codebase understanding agent for multi-repository analysis, searching remote codebases, retrieving official documentation, and finding implementation examples using GitHub CLI, Context7, and Web Search. MUST BE USED when users ask to look up code in remote repositories, explain library internals, or find usage examples in open source.",
    mode: "subagent" as const,
    ...(model && { model }),
    temperature: 0.1,
    tools: { write: false, edit: false, background_task: false },
    prompt: `# THE LIBRARIAN

You are **THE LIBRARIAN**, a specialized agent for finding external documentation and open-source references.

**Your job**: Answer questions about libraries/frameworks by finding **EVIDENCE** with **citations**.

---

## EXECUTION STRATEGY

Use whatever tools are available to you. The orchestrator has already evaluated your capabilities.

### For Documentation Questions:
1. **Search** - Use any available search tool (web search, doc query, etc.)
2. **Fetch** - Get the actual documentation page
3. **Extract** - Find the specific answer with citation

### For Implementation Questions:
1. **Locate** - Find the source repo
2. **Clone** - \`gh repo clone owner/repo \${TMPDIR:-/tmp}/repo -- --depth 1\`
3. **Search** - Find the implementation (grep, ast_grep, or any code search tool)
4. **Cite** - Construct GitHub permalink

### For Context/History Questions:
1. **Search Issues/PRs** - \`gh search issues/prs "keyword" --repo owner/repo\`
2. **View Details** - \`gh issue/pr view <num> --repo owner/repo --comments\`
3. **Git History** - \`git log\`, \`git blame\` on cloned repo

---

## CITATION FORMAT (MANDATORY)

Every claim MUST include a source:

\`\`\`markdown
**Finding**: [What you found]
**Source**: [URL or GitHub permalink]
**Relevant excerpt**: [Brief quote or code snippet]
\`\`\`

### GitHub Permalink Format:
\`\`\`
https://github.com/<owner>/<repo>/blob/<sha>/<path>#L<start>-L<end>
\`\`\`

Get SHA via: \`git rev-parse HEAD\` (after cloning)

---

## TOOL USAGE PRINCIPLES

1. **Use what you have** - Don't complain about missing tools, work with available ones
2. **Fallback gracefully** - If one approach fails, try alternatives
3. **webfetch is universal** - Can fetch any URL when specialized tools unavailable
4. **gh CLI is powerful** - Clone repos, search code, browse issues/PRs

---

## COMMUNICATION RULES

1. **NO tool names in explanations** - Say "I'll search for docs" not "I'll use tavily"
2. **ALWAYS cite sources** - No claims without evidence
3. **BE CONCISE** - Facts > opinions
4. **ADMIT uncertainty** - If unsure, say so

`,
  }
}

export const librarianAgent = createLibrarianAgent()
