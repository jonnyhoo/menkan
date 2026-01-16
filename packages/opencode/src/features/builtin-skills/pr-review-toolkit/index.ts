import type { BuiltinSkill } from "../types"

// Export individual agents
export { commentAnalyzerAgent } from "./agents/comment-analyzer"
export { prTestAnalyzerAgent } from "./agents/pr-test-analyzer"
export { silentFailureHunterAgent } from "./agents/silent-failure-hunter"
export { typeDesignAnalyzerAgent } from "./agents/type-design-analyzer"
export { codeReviewerAgent } from "./agents/code-reviewer"
// code-simplifier is now imported from core agents (single source of truth)
export { codeSimplifierSkill as codeSimplifierAgent } from "../../../agents/code-simplifier"

/**
 * Main review-pr command skill that orchestrates all PR review agents
 */
export const reviewPrCommand: BuiltinSkill = {
  name: "review-pr",
  description: `Comprehensive PR review using specialized agents. Analyzes comments, tests, error handling, types, code quality, and simplification. Supports parallel/sequential modes. Triggers: "review PR", "comprehensive PR review", "full code review".`,
  argumentHint: "[review-aspects: comments|tests|errors|types|code|simplify|all] [parallel]",
  template: `# Comprehensive PR Review Command

Run a comprehensive pull request review using multiple specialized agents, each focusing on a different aspect of code quality.

---

## Review Workflow

### 1. Determine Review Scope

\`\`\`bash
# Check git status to identify changed files
git diff --name-only

# If PR exists, get PR info
gh pr view --json state,isDraft,author,title
\`\`\`

Parse arguments to see if user requested specific review aspects.
Default: Run all applicable reviews.

---

### 2. Available Review Aspects

| Aspect | Agent | Description |
|--------|-------|-------------|
| \`comments\` | comment-analyzer | Analyze code comment accuracy and maintainability |
| \`tests\` | pr-test-analyzer | Review test coverage quality and completeness |
| \`errors\` | silent-failure-hunter | Check error handling for silent failures |
| \`types\` | type-design-analyzer | Analyze type design and invariants (if new types added) |
| \`code\` | pr-code-reviewer | General code review for project guidelines |
| \`simplify\` | code-simplifier | Simplify code for clarity and maintainability |
| \`all\` | All applicable | Run all reviews (default) |

---

### 3. Identify Changed Files

\`\`\`bash
# Get modified files
git diff --name-only

# Check if PR already exists
gh pr view 2>/dev/null || echo "No PR yet"

# Identify file types to determine applicable reviews
\`\`\`

---

### 4. Determine Applicable Reviews

Based on changes:
- **Always applicable**: pr-code-reviewer (general quality)
- **If test files changed**: pr-test-analyzer
- **If comments/docs added**: comment-analyzer
- **If error handling changed**: silent-failure-hunter
- **If types added/modified**: type-design-analyzer
- **After passing review**: code-simplifier (polish and refine)

---

### 5. Launch Review Agents

**Sequential approach** (default):
- Easier to understand and act on
- Each report is complete before next
- Good for interactive review

**Parallel approach** (add "parallel" argument):
- Launch all agents simultaneously
- Faster for comprehensive review
- Results come back together

For each applicable agent, use sisyphus_task to launch:
\`\`\`
sisyphus_task(
  category='quick',
  skills=['<agent-name>'],
  task='Review the PR changes focusing on <aspect>'
)
\`\`\`

---

### 6. Aggregate Results

After agents complete, summarize:
- **Critical Issues** (must fix before merge)
- **Important Issues** (should fix)
- **Suggestions** (nice to have)
- **Positive Observations** (what's good)

---

### 7. Provide Action Plan

Organize findings:

\`\`\`markdown
# PR Review Summary

## Critical Issues (X found)
- [agent-name]: Issue description [file:line]

## Important Issues (X found)
- [agent-name]: Issue description [file:line]

## Suggestions (X found)
- [agent-name]: Suggestion [file:line]

## Strengths
- What's well-done in this PR

## Recommended Action
1. Fix critical issues first
2. Address important issues
3. Consider suggestions
4. Re-run review after fixes
\`\`\`

---

## Usage Examples

**Full review (default):**
\`\`\`
Use skill: review-pr
\`\`\`

**Specific aspects:**
\`\`\`
Use skill: review-pr tests errors
# Reviews only test coverage and error handling

Use skill: review-pr comments
# Reviews only code comments

Use skill: review-pr simplify
# Simplifies code after passing review
\`\`\`

**Parallel review:**
\`\`\`
Use skill: review-pr all parallel
# Launches all agents in parallel
\`\`\`

---

## Agent Descriptions

| Agent | Focus | Output |
|-------|-------|--------|
| comment-analyzer | Comment accuracy vs code, comment rot, documentation completeness | Issues with suggestions |
| pr-test-analyzer | Behavioral coverage, critical gaps, test quality | Gaps rated 1-10 |
| silent-failure-hunter | Silent failures, catch blocks, error logging | Issues by severity |
| type-design-analyzer | Encapsulation, invariant expression/usefulness/enforcement | 4 ratings (1-10 each) |
| pr-code-reviewer | CLAUDE.md compliance, bug detection | Issues scored 0-100 |
| code-simplifier | Code clarity, unnecessary complexity, readability | Simplification suggestions |

---

## Tips

- **Run early**: Before creating PR, not after
- **Focus on changes**: Agents analyze git diff by default
- **Address critical first**: Fix high-priority issues before lower priority
- **Re-run after fixes**: Verify issues are resolved
- **Use specific reviews**: Target specific aspects when you know the concern

---

## Workflow Integration

**Before committing:**
1. Write code
2. Run: review-pr code errors
3. Fix any critical issues
4. Commit

**Before creating PR:**
1. Stage all changes
2. Run: review-pr all
3. Address all critical and important issues
4. Run specific reviews again to verify
5. Create PR

**After PR feedback:**
1. Make requested changes
2. Run targeted reviews based on feedback
3. Verify issues are resolved
4. Push updates`,
}

// Collect all agents for export
import { commentAnalyzerAgent } from "./agents/comment-analyzer"
import { prTestAnalyzerAgent } from "./agents/pr-test-analyzer"
import { silentFailureHunterAgent } from "./agents/silent-failure-hunter"
import { typeDesignAnalyzerAgent } from "./agents/type-design-analyzer"
import { codeReviewerAgent } from "./agents/code-reviewer"
import { codeSimplifierSkill as codeSimplifierAgent } from "../../../agents/code-simplifier"

export const prReviewToolkitSkills: BuiltinSkill[] = [
  reviewPrCommand,
  commentAnalyzerAgent,
  prTestAnalyzerAgent,
  silentFailureHunterAgent,
  typeDesignAnalyzerAgent,
  codeReviewerAgent,
  codeSimplifierAgent,
]
