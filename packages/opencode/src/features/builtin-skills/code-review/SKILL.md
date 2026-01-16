---
name: code-review
description: "Multi-agent PR code review with confidence scoring. Uses 5 parallel Sonnet agents for deep analysis + Haiku agents for eligibility checks and scoring. MUST HAVE gh CLI installed. Triggers: 'review PR', 'code review', 'check PR #123'."
allowed-tools: ["Bash(gh issue view:*)", "Bash(gh search:*)", "Bash(gh issue list:*)", "Bash(gh pr comment:*)", "Bash(gh pr diff:*)", "Bash(gh pr view:*)", "Bash(gh pr list:*)"]
---

# Code Review Agent

Provide thorough code reviews for pull requests using a multi-agent workflow with confidence scoring to filter false positives.

---

## PREREQUISITES

- `gh` CLI must be installed and authenticated
- Run `gh auth status` to verify authentication before proceeding

---

## WORKFLOW OVERVIEW

```
Step 1: [Haiku] Eligibility Check
Step 2: [Haiku] Find CLAUDE.md files
Step 3: [Haiku] Summarize PR changes
Step 4: [5x Sonnet] Parallel deep review
Step 5: [Haiku per issue] Confidence scoring
Step 6: Filter issues < 80 confidence
Step 7: [Haiku] Re-check eligibility
Step 8: Post comment via gh CLI
```

---

## STEP 1: ELIGIBILITY CHECK (Haiku Agent)

<eligibility_check>
**Use a Haiku agent to check if the PR should be reviewed.**

Check these conditions - if ANY are true, DO NOT PROCEED:

```
SKIP CONDITIONS:
□ PR is closed
□ PR is a draft
□ PR is automated (dependabot, renovate, etc.)
□ PR is trivially simple (e.g., typo fix, version bump only)
□ PR already has your code review comment from earlier
```

**Commands to gather info:**
```bash
# Get PR state and author
gh pr view <PR_NUMBER> --json state,isDraft,author,labels,body,title

# Check for existing review comments
gh pr view <PR_NUMBER> --json comments --jq '.comments[].body' | grep -i "code review"
```

**IF ANY SKIP CONDITION IS TRUE:**
- Report why the PR was skipped
- Do not proceed to next steps
</eligibility_check>

---

## STEP 2: FIND CLAUDE.md FILES (Haiku Agent)

<find_claude_md>
**Use a Haiku agent to locate relevant CLAUDE.md files.**

Find:
1. Root CLAUDE.md file (if exists)
2. CLAUDE.md files in directories modified by the PR

**Commands:**
```bash
# Get list of changed files
gh pr diff <PR_NUMBER> --name-only

# Check for root CLAUDE.md
ls CLAUDE.md 2>/dev/null || echo "No root CLAUDE.md"

# For each modified directory, check for CLAUDE.md
# Example: if src/components/Button.tsx changed, check src/components/CLAUDE.md
```

**Output format:**
```
CLAUDE.md FILES FOUND:
- /path/to/repo/CLAUDE.md (root)
- /path/to/repo/src/CLAUDE.md
- /path/to/repo/src/components/CLAUDE.md
```
</find_claude_md>

---

## STEP 3: SUMMARIZE PR CHANGES (Haiku Agent)

<summarize_changes>
**Use a Haiku agent to create a concise summary of the PR.**

**Commands:**
```bash
# Get PR diff
gh pr diff <PR_NUMBER>

# Get PR metadata
gh pr view <PR_NUMBER> --json title,body,additions,deletions,changedFiles
```

**Output format:**
```
PR SUMMARY:
Title: <PR title>
Files changed: N
Lines: +X / -Y

CHANGES:
- <Brief description of change 1>
- <Brief description of change 2>
- ...
```
</summarize_changes>

---

## STEP 4: PARALLEL DEEP REVIEW (5 Sonnet Agents)

<parallel_review>
**Launch 5 parallel Sonnet agents, each with a specific focus.**

### Agent #1: CLAUDE.md Compliance
```
TASK: Audit changes against CLAUDE.md guidelines

INPUT:
- List of CLAUDE.md files from Step 2
- PR diff

INSTRUCTIONS:
1. Read all relevant CLAUDE.md files
2. Extract applicable guidelines (not all will apply to code review)
3. Check each change against guidelines
4. Report violations with specific CLAUDE.md quotes

OUTPUT FORMAT:
CLAUDE.md COMPLIANCE ISSUES:
- Issue: <description>
  CLAUDE.md: "<exact quote from CLAUDE.md>"
  File: <path>
  Line: <number>
  Reason: CLAUDE.md adherence
```

### Agent #2: Shallow Bug Scan (Diff Only)
```
TASK: Find obvious bugs by reading ONLY the diff

INPUT:
- PR diff (DO NOT read additional context)

INSTRUCTIONS:
1. Focus ONLY on changed lines
2. Look for:
   - Logic errors
   - Off-by-one errors
   - Null/undefined handling issues
   - Type mismatches
   - Missing error handling
   - Resource leaks
3. AVOID:
   - Nitpicks
   - Style issues
   - Pre-existing problems
   - Issues linters would catch

OUTPUT FORMAT:
SHALLOW BUG SCAN ISSUES:
- Issue: <description>
  File: <path>
  Line: <number>
  Reason: bug (shallow scan)
```

### Agent #3: Historical Context Bugs
```
TASK: Find bugs using git blame/history context

INPUT:
- PR diff
- Modified file paths

INSTRUCTIONS:
1. For each modified file, run:
   git blame <file>
   git log --oneline -10 -- <file>
2. Understand WHY the code was written this way
3. Identify if the PR breaks historical assumptions
4. Check for patterns the original author established

OUTPUT FORMAT:
HISTORICAL CONTEXT ISSUES:
- Issue: <description>
  File: <path>
  Line: <number>
  History: <relevant git context>
  Reason: historical git context
```

### Agent #4: Previous PR Comments
```
TASK: Check if past PR comments apply to current changes

INPUT:
- Modified file paths

INSTRUCTIONS:
1. For each modified file, find previous PRs:
   gh pr list --state merged --search "<filename>" --limit 5
2. Read comments on those PRs:
   gh pr view <PR_NUMBER> --json comments,reviews
3. Check if any past feedback applies to current changes

OUTPUT FORMAT:
PREVIOUS PR COMMENT ISSUES:
- Issue: <description>
  File: <path>
  Line: <number>
  Source PR: #<number> - "<comment quote>"
  Reason: previous PR comment
```

### Agent #5: Code Comment Compliance
```
TASK: Ensure changes comply with inline code comments

INPUT:
- PR diff
- Full content of modified files

INSTRUCTIONS:
1. Read the full file for each modification
2. Look for inline comments like:
   - // NOTE:
   - // WARNING:
   - // IMPORTANT:
   - // TODO:
   - // HACK:
   - /* ... */
3. Check if PR changes violate any comment guidance

OUTPUT FORMAT:
CODE COMMENT COMPLIANCE ISSUES:
- Issue: <description>
  File: <path>
  Line: <number>
  Comment: "<inline comment>"
  Reason: code comment compliance
```
</parallel_review>

---

## STEP 5: CONFIDENCE SCORING (Haiku Agent per Issue)

<confidence_scoring>
**For EACH issue found in Step 4, launch a parallel Haiku agent to score it.**

**INPUT to each Haiku agent:**
- PR diff
- Issue description and context
- List of CLAUDE.md files

**SCORING RUBRIC (give verbatim to agent):**

```
CONFIDENCE SCALE (0-100):

0 - NOT CONFIDENT AT ALL
    - False positive that doesn't stand up to light scrutiny
    - Pre-existing issue (not introduced by this PR)
    
25 - SOMEWHAT CONFIDENT
    - Might be real, but could be false positive
    - Agent couldn't verify it's actually an issue
    - Stylistic issue NOT explicitly in CLAUDE.md
    
50 - MODERATELY CONFIDENT
    - Verified as real issue
    - But might be a nitpick
    - Won't happen often in practice
    - Not very important relative to rest of PR
    
75 - HIGHLY CONFIDENT
    - Double-checked and verified
    - Very likely to be hit in practice
    - Existing PR approach is insufficient
    - Directly impacts functionality
    - OR explicitly mentioned in CLAUDE.md
    
100 - ABSOLUTELY CERTAIN
    - Double-checked and confirmed
    - Will happen frequently in practice
    - Evidence directly confirms this
```

**CRITICAL for CLAUDE.md issues:**
- If issue flagged for CLAUDE.md, agent MUST verify the CLAUDE.md actually calls out that issue specifically
- Generic guidance doesn't count - must be specific

**OUTPUT FORMAT:**
```
ISSUE: <description>
CONFIDENCE: <0-100>
REASONING: <why this score>
CLAUDE.md VERIFIED: <yes/no/n/a>
```
</confidence_scoring>

---

## STEP 6: FILTER ISSUES

<filter_issues>
**Filter out all issues with confidence < 80**

```
INPUT: All scored issues from Step 5
OUTPUT: Only issues with confidence >= 80
```

**FALSE POSITIVE EXAMPLES (filter these out):**

- Pre-existing issues (code was already like this)
- Something that looks like a bug but isn't
- Pedantic nitpicks a senior engineer wouldn't flag
- Issues linter/typechecker/compiler would catch:
  - Missing/incorrect imports
  - Type errors
  - Broken tests
  - Formatting issues
  - Pedantic style issues (newlines, etc.)
- General code quality (unless explicitly required in CLAUDE.md):
  - Lack of test coverage
  - General security issues
  - Poor documentation
- Issues called out in CLAUDE.md but silenced in code (lint ignore)
- Intentional functionality changes related to the broader PR
- Real issues but on UNMODIFIED lines

**IF NO ISSUES REMAIN AFTER FILTERING:**
- Skip to Step 8 with "No issues found" message
</filter_issues>

---

## STEP 7: RE-CHECK ELIGIBILITY (Haiku Agent)

<recheck_eligibility>
**Use a Haiku agent to repeat the eligibility check from Step 1.**

This guards against:
- PR being closed/merged while review was running
- Someone else posting a review in the meantime

**IF PR IS NO LONGER ELIGIBLE:**
- Do not post comment
- Report that review was aborted
</recheck_eligibility>

---

## STEP 8: POST COMMENT (gh CLI)

<post_comment>
**Use `gh pr comment` to post the review.**

### OUTPUT FORMAT (ISSUES FOUND):

```markdown
### Code review

Found N issues:

1. <brief description of bug> (CLAUDE.md says "<exact quote>")

<link to file and line with full SHA>

2. <brief description of bug> (some/other/CLAUDE.md says "<exact quote>")

<link to file and line with full SHA>

3. <brief description of bug> (bug due to <file and code snippet>)

<link to file and line with full SHA>

🤖 Generated with [Claude Code](https://claude.ai/code)

<sub>- If this code review was useful, please react with 👍. Otherwise, react with 👎.</sub>
```

### OUTPUT FORMAT (NO ISSUES):

```markdown
### Code review

No issues found. Checked for bugs and CLAUDE.md compliance.

🤖 Generated with [Claude Code](https://claude.ai/code)
```

### LINK FORMAT (CRITICAL):

```
https://github.com/{owner}/{repo}/blob/{FULL_40_CHAR_SHA}/{path/to/file}#L{start}-L{end}
```

**REQUIREMENTS:**
- MUST use full 40-character SHA (not abbreviated)
- MUST NOT use bash substitution like `$(git rev-parse HEAD)`
- Get SHA from: `gh pr view <PR_NUMBER> --json headRefOid --jq '.headRefOid'`
- Line range format: `#L10-L15` (with context lines)
- Provide 1+ lines of context before/after the issue

**COMMAND:**
```bash
gh pr comment <PR_NUMBER> --body "<formatted comment>"
```
</post_comment>

---

## NOTES

- Do NOT check build signal or attempt to build/typecheck (CI handles this)
- Use `gh` CLI for all GitHub interactions (not web fetch)
- Create a TODO list first to track progress
- MUST cite and link each bug (if referring to CLAUDE.md, link it)
- Avoid emojis in the review (except the footer)
- Keep output brief and actionable

---

## QUICK REFERENCE

### Commands Cheat Sheet

```bash
# View PR
gh pr view <PR_NUMBER> --json state,isDraft,author,title,body,headRefOid

# Get diff
gh pr diff <PR_NUMBER>

# Get changed files
gh pr diff <PR_NUMBER> --name-only

# Get full SHA
gh pr view <PR_NUMBER> --json headRefOid --jq '.headRefOid'

# Post comment
gh pr comment <PR_NUMBER> --body "..."

# List PRs touching file
gh pr list --state merged --search "filename" --limit 5

# View PR comments
gh pr view <PR_NUMBER> --json comments,reviews
```

### Confidence Score Decision Tree

```
Is it a pre-existing issue?
  YES -> 0 (filter out)
  
Can a linter/compiler catch it?
  YES -> 0 (filter out)
  
Is it a nitpick/stylistic?
  YES + not in CLAUDE.md -> 25 (filter out)
  YES + in CLAUDE.md -> 75+ (keep)
  
Was it verified as real?
  NO -> 25 (filter out)
  YES + rare in practice -> 50 (filter out)
  YES + common in practice -> 75+ (keep)
  
Is it in CLAUDE.md specifically?
  YES + verified quote -> 75+ (keep)
  YES + generic guidance -> 25 (filter out)
```
