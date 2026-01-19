# Menkan-OpenCode 快速开始指南

> 最后更新: 2026-01-15 (v2)

## 概述

menkan-opencode 是一个 OpenCode 插件，提供：
- **多代理系统**: Sisyphus（唯一用户入口）+ 内部专家 agents（Oracle、Metis、Momus、Explore、Librarian 等）
- **编排器**: Sisyphus 自动分派任务给子代理
- **状态机**: menkan-gate 质量门禁 (INIT → PRD → DESIGN → TASKS → CODE → REVIEW → MERGED)

## 项目依赖关系

```
menkan (monorepo)
├── packages/opencode (OpenCode 插件)
└── packages/gate (状态机核心库)
```

## 安装步骤

### 1. 克隆项目

```bash
git clone <menkan-repo> C:\path\to\menkan
```

### 2. 构建项目

```bash
cd C:\path\to\menkan
bun install
bun run build
```

### 3. 创建插件加载器

创建文件: `~/.config/opencode/plugin/menkan-opencode.ts`

```typescript
export { default } from "C:/path/to/menkan/packages/opencode/dist/index.js"
```

> 注意：必须使用 `export default` 的方式导出插件，否则 OpenCode 无法加载该插件。

### 4. 配置文件

创建文件: `~/.config/opencode/oh-my-opencode.jsonc`

```jsonc
{
  "agents": {
    // Sisyphus: 唯一用户入口，拥有最高权限
    "Sisyphus": {
      "permission": { "task": "allow", "call_omo_agent": "allow" }
    }
    // 注意：子代理（oracle、explore 等）不需要配置 model！
    // 它们会自动继承主 agent 的 model
  },

  // Menkan Gate: 状态机 + 质量门禁
  "menkan": {
    "enabled": true,
    "mode": "full",
    "strictness": "medium"
  }
}
```

## Provider 配置

### ❗ 重要说明：桌面版 vs CLI 版

| 客户端 | 子代理支持 | 说明 |
|--------|------------|------|
| **CLI 版** | ✅ 完全支持 | 推荐使用 |
| **桌面版** | ❌ 401 错误 | OpenCode bug，安装 menkan 后无法使用子代理 |

**建议**：使用 CLI 版本的 OpenCode 客户端 (`opencode` 命令)。

### ✅ 子代理现在可以自由配置 Model

子代理（Oracle、Metis、Momus、Librarian、Explore 等）现在可以：

1. **自动继承主 agent 的 model**（默认行为）
2. **单独配置不同的 model**（新功能）

#### 方式一：自动继承（默认，无需配置）

```jsonc
// oh-my-opencode.jsonc
"agents": {
  "Sisyphus": {
    "permission": { "task": "allow", "call_omo_agent": "allow" }
  }
  // 子代理不配置 model → 自动继承主 agent 的 model
}
```

#### 方式二：单独配置子代理 Model

```jsonc
// oh-my-opencode.jsonc
"agents": {
  "Sisyphus": {
    "model": "anthropic/claude-sonnet-4-20250514",
    "permission": { "task": "allow", "call_omo_agent": "allow" }
  },
  // 子代理可以使用不同的 model
  "oracle": {
    "model": "anthropic/claude-opus-4-5"  // 更强的推理模型
  },
  "explore": {
    "model": "openai/gpt-4o"  // 更快的模型
  },
  "librarian": {
    "model": "MyCustomProvider/my-model"  // 自定义 provider
  }
}
```

### 自定义 Provider 配置

如果要给子代理使用自定义 provider，需要两步：

**步骤 1**: 在 `opencode.json` 中定义 provider 详细信息

```json
// ~/.config/opencode/opencode.json
{
  "provider": {
    "MyCustomProvider": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "MyCustomProvider",
      "options": {
        "baseURL": "https://api.example.com/v1",
        "apiKey": "your-api-key"
      },
      "models": {
        "my-model": {
          "limit": { "context": 128000, "output": 16000 }
        }
      }
    }
  }
}
```

**步骤 2**: 在 `oh-my-opencode.jsonc` 中给子代理指定该 model

```jsonc
// ~/.config/opencode/oh-my-opencode.jsonc
"agents": {
  "librarian": {
    "model": "MyCustomProvider/my-model"
  }
}
```

## 使用方法

### 启动 OpenCode

```bash
opencode
```

### 选择代理

按 `Tab` 键切换主代理：
- **Sisyphus** - 唯一用户入口（自动编排子代理）

### Menkan Gate 命令

```bash
# 查看当前状态
/gate status

# 创建工作项
/gate create feature-xxx --profile greenfield

# 状态转换
/gate transition PRD_READY

# 运行检查
/gate run checks --required

# 强制跳过（记录技术债）
/gate override "紧急修复"
```

## 常见问题

### Q: 子代理返回 401 错误

**原因**: 使用的是桌面版 OpenCode，存在 bug

**解决**: 使用 CLI 版本 (`opencode` 命令)

### Q: 子代理返回 "ProviderModelNotFoundError"

**原因**: Provider 未在 opencode.json 中定义，或模型名称错误

**解决**: 
1. 确保 provider 在 `opencode.json` 中正确定义
2. 确保 model 格式为 `provider/model-name`
3. 重启 opencode

### Q: Sisyphus 不调用子代理

**原因**: 权限配置问题

**解决**: 确保 oh-my-opencode.jsonc 中有：
```jsonc
"Sisyphus": {
  "permission": {
    "task": "allow",
    "call_omo_agent": "allow"
  }
}
```

### Q: menkan-gate 不生效

**原因**: 配置未启用

**解决**:
1. 确保 oh-my-opencode.jsonc 中有 `"menkan": { "enabled": true }`

## 配置文件位置汇总

| 文件 | 位置 | 用途 |
|------|------|------|
| opencode.json | ~/.config/opencode/ | OpenCode 主配置（provider、MCP） |
| oh-my-opencode.jsonc | ~/.config/opencode/ | menkan-opencode 插件配置 |
| menkan-opencode.ts | ~/.config/opencode/plugin/ | 插件加载器 |
| auth.json | ~/.local/share/opencode/ | 内置 provider 认证信息 |

## 日志位置

- 插件日志: `%TEMP%\oh-my-opencode.log` (Windows)
- 插件日志: `/tmp/oh-my-opencode.log` (Linux/macOS)

## 技术说明

### 子代理 Model 配置机制

子代理现在支持两种模式：

1. **继承模式**（默认）: 不配置 model 时，自动继承主 agent 的 model
2. **独立模式**: 在 oh-my-opencode.jsonc 中单独配置

```typescript
// packages/opencode/src/tools/sisyphus-task/tools.ts
if (args.subagent_type) {
  // 不设置 categoryModel，让 OpenCode 原生继承机制工作
  // 如果用户在 oh-my-opencode.jsonc 中配置了子代理 model，OpenCode 会使用它
}
```

### 环境上下文注入

子代理现在会自动接收：
- **平台信息**: Windows/macOS/Linux，避免跨平台命令错误
- **可用 MCP 工具**: 自动检测 opencode.json 中配置的 MCP 服务
