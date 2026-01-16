#!/usr/bin/env node
/**
 * Menkan Gate MCP Server
 * Standard MCP server entry point that wraps GATE_TOOLS
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  GATE_TOOLS,
  createGateContext,
  type GateContext,
} from "./menkan-gate.js";

// Default config - can be overridden via environment
// Note: This should be MenkanConfig format directly, NOT { menkan: { ... } }
const DEFAULT_CONFIG = {
  enabled: true,
  mode: "quality-only" as const,
  strictness: "medium" as const,
  quality_threshold: 0.7,
  enforce_prd: false,
  enforce_design: false,
  enforce_tasks: false,
  auto_create_workitem: true,
  loop_detection: true,
  debate_on_conflict: false,
  evidence_storage: "user" as const,
  repo_storage_path: "spec/.menkan/",
};

// Get project path from environment or use cwd
const PROJECT_PATH = process.env.MENKAN_PROJECT_PATH || process.cwd();

// Create gate context
let ctx: GateContext;

const server = new Server(
  {
    name: "menkan-gate",
    version: "0.1.1",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  const tools = Object.entries(GATE_TOOLS).map(([name, tool]) => ({
    name,
    description: tool.description,
    inputSchema: getInputSchema(name),
  }));
  return { tools };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (!ctx) {
    ctx = createGateContext(DEFAULT_CONFIG, PROJECT_PATH);
    console.error(`[menkan-gate] Context initialized: storagePath=${ctx.storage.storagePath}, projectPath=${ctx.storage.projectPath}`);
  }

  const tool = GATE_TOOLS[name as keyof typeof GATE_TOOLS];
  if (!tool) {
    return {
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
      isError: true,
    };
  }

  console.error(`[menkan-gate] Calling ${name} with args:`, JSON.stringify(args));

  try {
    const result = tool.handler(ctx, args as any);
    console.error(`[menkan-gate] ${name} result:`, JSON.stringify(result).slice(0, 200));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    console.error(`[menkan-gate] ${name} error:`, error);
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

// Input schemas for each tool
function getInputSchema(toolName: string): object {
  const schemas: Record<string, object> = {
    "gate.create_workitem": {
      type: "object",
      properties: {
        id: { type: "string", description: "Unique work item ID" },
        profile: {
          type: "string",
          enum: ["greenfield", "add_feature", "iterate", "refactor", "improve", "fix"],
          description: "Work profile type",
        },
      },
      required: ["id"],
    },
    "gate.get_state": {
      type: "object",
      properties: {
        id: { type: "string", description: "Work item ID" },
      },
      required: ["id"],
    },
    "gate.validate_transition": {
      type: "object",
      properties: {
        id: { type: "string", description: "Work item ID" },
        targetState: {
          type: "string",
          enum: ["INIT", "PRD_READY", "DESIGN_READY", "TASKS_READY", "CODE_READY", "REVIEW_PASSED", "MERGED"],
          description: "Target state to transition to",
        },
      },
      required: ["id", "targetState"],
    },
    "gate.transition": {
      type: "object",
      properties: {
        id: { type: "string", description: "Work item ID" },
        targetState: { type: "string", description: "Target state" },
        actor: { type: "string", description: "Actor performing transition" },
        reason: { type: "string", description: "Reason for transition" },
      },
      required: ["id", "targetState"],
    },
    "gate.override": {
      type: "object",
      properties: {
        id: { type: "string", description: "Work item ID" },
        targetState: { type: "string", description: "Target state to force" },
        reason: { type: "string", description: "Reason for override (required)" },
      },
      required: ["id", "targetState", "reason"],
    },
    "gate.add_evidence": {
      type: "object",
      properties: {
        id: { type: "string", description: "Work item ID" },
        type: {
          type: "string",
          enum: ["artifact", "ci", "review", "approval", "scan", "delta"],
          description: "Evidence type (ci=CI check result, scan=security scan, etc.)",
        },
        ref: { type: "string", description: "Reference path or URL" },
        produced_by: { type: "string", description: "Tool/person that produced evidence" },
        output: { type: "string", description: "Output content to store" },
        checkId: { type: "string", description: "Associated check ID" },
        command: { type: "string", description: "Command that was run" },
        exitCode: { type: "number", description: "Exit code of command" },
        reqIds: {
          type: "array",
          items: { type: "string" },
          description: "Associated requirement IDs",
        },
      },
      required: ["id", "type", "produced_by"],
    },
    "gate.list_workitems": {
      type: "object",
      properties: {},
    },
    "gate.get_required_checks": {
      type: "object",
      properties: {},
    },
  };

  return schemas[toolName] || { type: "object", properties: {} };
}

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Menkan Gate MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
