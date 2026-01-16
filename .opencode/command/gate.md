# /gate - 门禁工作流管理命令

管理 Menkan Gate 工作流状态，包括状态查询、转换、强制跳过、历史记录和检查执行。

## 子命令

### /gate status [workitem-id]
查看当前工作项状态和缺失的必需证据。

**参数:**
- `workitem-id` (可选): 工作项 ID，不提供则显示当前活动的工作项

**示例输出:**
```
📦 WorkItem: feature-login
状态: TASKS_READY (3/6)
Profile: greenfield
证据存储: ~/.config/opencode/menkan/abc123/
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ PRD.md 已生成
✅ DESIGN.md 已生成
✅ TASKS.md 已生成
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
上次检查结果:
✅ test-exists: 8/8 文件有测试
✅ tests: 12/12 passed (1.2s)
❌ typecheck: 2 errors
⏳ build: 未运行
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
推进到 CODE_READY 还缺:
❌ typecheck 失败 (2 errors)
❌ build 未运行

一键命令:
  - 修复后重跑失败项: /gate run checks --failed
  - 运行全部必需项: /gate run checks --required
```

### /gate transition <target-state> [workitem-id]
手动转换工作项状态。如果证据不足则阻断并提示。

**参数:**
- `target-state` (必需): 目标状态，可选值: PRD_READY, DESIGN_READY, TASKS_READY, CODE_READY, REVIEW_PASSED, MERGED
- `workitem-id` (可选): 工作项 ID

**行为:**
- 证据齐全 → 允许 transition
- 证据缺失/失败 → 阻断 + 输出"缺什么、怎么补齐"

**示例:**
```
/gate transition CODE_READY
/gate transition DESIGN_READY feature-auth
```

### /gate override <reason> [workitem-id]
强制跳过当前状态到下一状态。必须提供原因，系统会自动记录技术债。

**参数:**
- `reason` (必需): 跳过原因
- `workitem-id` (可选): 工作项 ID

**示例输出:**
```
✅ 强制跳过成功
原因: "紧急修复，后补 DESIGN"
技术债 TODO 已添加: 补写 spec/feature-x/DESIGN.md
```

### /gate history [workitem-id]
查看工作项的状态转换历史。

**参数:**
- `workitem-id` (可选): 工作项 ID

**示例输出:**
```
📜 WorkItem: feature-login 状态历史
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
[1] INIT → PRD_READY
    时间: 2025-01-12 10:30:00
    执行者: skill (menkan-prd-generator)
    证据: PRD.md

[2] PRD_READY → DESIGN_READY
    时间: 2025-01-12 11:15:00
    执行者: skill (menkan-design-generator)
    证据: DESIGN.md

[3] DESIGN_READY → TASKS_READY
    时间: 2025-01-12 11:45:00
    执行者: user
    证据: TASKS.md
```

### /gate run checks [options]
运行代码质量检查。

**选项:**
- `--all`: 运行所有检查（包括可选项）
- `--failed`: 只重跑上次失败的检查项
- `--required`: 只跑当前 strictness 必需的检查项（默认）
- `--check <name>`: 只运行指定的检查，可多次使用

**检查项 (CheckKind):**
- `tests`: 单元测试
- `test-exists`: 检查测试文件存在
- `typecheck`: 类型检查
- `build`: 构建检查
- `lint`: 代码风格检查
- `lsp_diagnostics`: LSP 错误检查

**示例:**
```
/gate run checks                    # 运行必需检查
/gate run checks --all              # 运行所有检查
/gate run checks --failed           # 重跑失败项
/gate run checks --check tests      # 只运行测试
/gate run checks --check tests --check typecheck  # 运行测试和类型检查
```

**输出示例:**
```
🔍 运行检查 (strictness: medium)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⏳ tests...
✅ tests: 12/12 passed (1.2s)

⏳ typecheck...
✅ typecheck: 0 errors (0.8s)

⏳ build...
✅ build: success (2.1s)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 结果: 3/3 通过
状态: 可以推进到 CODE_READY
```

### /gate list
列出当前项目的所有工作项。

**示例输出:**
```
📋 工作项列表
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. feature-login     TASKS_READY    greenfield    2025-01-12
2. feature-auth      CODE_READY     add_feature   2025-01-11
3. fix-bug-123       REVIEW_PASSED  fix           2025-01-10
```

### /gate create <workitem-id> [--profile <profile>]
手动创建工作项。

**参数:**
- `workitem-id` (必需): 工作项 ID
- `--profile` (可选): 工作模式，可选值: greenfield, iterate, refactor, add_feature, improve, fix

**示例:**
```
/gate create feature-payment
/gate create fix-memory-leak --profile fix
```

## 配置

在 `oh-my-opencode.json` 或 `.opencode/config.json` 中配置 Menkan:

```json
{
  "menkan": {
    "enabled": true,
    "strictness": "medium",
    "evidence_storage": "user"
  }
}
```

### strictness 级别

| 级别 | 流程强制 | 必须通过的 Checks |
|------|----------|------------------|
| low | 不强制 PRD/DESIGN/TASKS | tests + typecheck（如存在）|
| medium | 强制 PRD + DESIGN | tests + typecheck + build |
| high | 强制 PRD + DESIGN + TASKS | tests + typecheck + build + lint + LSP |

## 工作流示例

### 标准开发流程
```
/gate create feature-login --profile greenfield
# 生成 PRD
/gate transition PRD_READY
# 生成 DESIGN
/gate transition DESIGN_READY
# 分解任务
/gate transition TASKS_READY
# 编写代码...
/gate run checks --required
/gate transition CODE_READY
# 代码审查通过
/gate transition REVIEW_PASSED
# 合并
/gate transition MERGED
```

### 紧急修复流程
```
/gate create fix-critical-bug --profile fix
# fix profile 自动从 TASKS_READY 开始
# 修复代码...
/gate run checks
/gate transition CODE_READY
/gate transition REVIEW_PASSED
/gate transition MERGED
```

### 跳过流程（技术债）
```
/gate status
# 发现需要 DESIGN，但时间紧急
/gate override "紧急上线，后补设计文档"
# 继续开发，系统已记录技术债
```
