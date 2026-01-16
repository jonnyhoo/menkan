import { describe, it, expect } from "vitest"
import {
  isStateBefore,
  isStateAfter,
  getNextState,
  getPreviousState,
  getRequiredChecks,
  getEnforceRules,
  getDefaultTransitionRequirements,
  getStartingState,
  validateTransition,
  createTransition,
  applyTransition,
  addEvidence,
  createWorkItem,
} from "./state-machine"
import type { State, WorkItem, Evidence } from "./types"

describe("state-machine", () => {
  describe("isStateBefore", () => {
    it("should return true when current is before target", () => {
      expect(isStateBefore("INIT", "PRD_READY")).toBe(true)
      expect(isStateBefore("PRD_READY", "DESIGN_READY")).toBe(true)
      expect(isStateBefore("INIT", "MERGED")).toBe(true)
    })

    it("should return false when current is equal or after target", () => {
      expect(isStateBefore("PRD_READY", "PRD_READY")).toBe(false)
      expect(isStateBefore("DESIGN_READY", "PRD_READY")).toBe(false)
      expect(isStateBefore("MERGED", "INIT")).toBe(false)
    })
  })

  describe("isStateAfter", () => {
    it("should return true when current is after target", () => {
      expect(isStateAfter("PRD_READY", "INIT")).toBe(true)
      expect(isStateAfter("MERGED", "CODE_READY")).toBe(true)
    })

    it("should return false when current is equal or before target", () => {
      expect(isStateAfter("INIT", "INIT")).toBe(false)
      expect(isStateAfter("INIT", "PRD_READY")).toBe(false)
    })
  })

  describe("getNextState", () => {
    it("should return next state in sequence", () => {
      expect(getNextState("INIT")).toBe("PRD_READY")
      expect(getNextState("PRD_READY")).toBe("DESIGN_READY")
      expect(getNextState("DESIGN_READY")).toBe("TASKS_READY")
      expect(getNextState("TASKS_READY")).toBe("CODE_READY")
      expect(getNextState("CODE_READY")).toBe("REVIEW_PASSED")
      expect(getNextState("REVIEW_PASSED")).toBe("MERGED")
    })

    it("should return null for final state", () => {
      expect(getNextState("MERGED")).toBeNull()
    })
  })

  describe("getPreviousState", () => {
    it("should return previous state in sequence", () => {
      expect(getPreviousState("MERGED")).toBe("REVIEW_PASSED")
      expect(getPreviousState("PRD_READY")).toBe("INIT")
    })

    it("should return null for initial state", () => {
      expect(getPreviousState("INIT")).toBeNull()
    })
  })

  describe("getRequiredChecks", () => {
    it("should return correct checks for low strictness", () => {
      const checks = getRequiredChecks("low")
      expect(checks).toContain("tests")
      expect(checks).toContain("typecheck")
      expect(checks).not.toContain("build")
    })

    it("should return correct checks for medium strictness", () => {
      const checks = getRequiredChecks("medium")
      expect(checks).toContain("tests")
      expect(checks).toContain("typecheck")
      expect(checks).toContain("build")
      expect(checks).not.toContain("lint")
    })

    it("should return correct checks for high strictness", () => {
      const checks = getRequiredChecks("high")
      expect(checks).toContain("tests")
      expect(checks).toContain("typecheck")
      expect(checks).toContain("build")
      expect(checks).toContain("lint")
      expect(checks).toContain("lsp_diagnostics")
    })
  })

  describe("getEnforceRules", () => {
    it("should not enforce anything for low strictness", () => {
      const rules = getEnforceRules("low")
      expect(rules.prd).toBe(false)
      expect(rules.design).toBe(false)
      expect(rules.tasks).toBe(false)
    })

    it("should enforce prd and design for medium strictness", () => {
      const rules = getEnforceRules("medium")
      expect(rules.prd).toBe(true)
      expect(rules.design).toBe(true)
      expect(rules.tasks).toBe(false)
    })

    it("should enforce all for high strictness", () => {
      const rules = getEnforceRules("high")
      expect(rules.prd).toBe(true)
      expect(rules.design).toBe(true)
      expect(rules.tasks).toBe(true)
    })
  })

  describe("getStartingState", () => {
    it("should return TASKS_READY for fix profile", () => {
      expect(getStartingState("fix", "low")).toBe("TASKS_READY")
      expect(getStartingState("fix", "high")).toBe("TASKS_READY")
    })

    it("should return TASKS_READY for iterate/improve with low strictness", () => {
      expect(getStartingState("iterate", "low")).toBe("TASKS_READY")
      expect(getStartingState("improve", "low")).toBe("TASKS_READY")
    })

    it("should return DESIGN_READY for iterate/improve with medium/high strictness", () => {
      expect(getStartingState("iterate", "medium")).toBe("DESIGN_READY")
      expect(getStartingState("improve", "high")).toBe("DESIGN_READY")
    })

    it("should return INIT for greenfield profile", () => {
      expect(getStartingState("greenfield", "low")).toBe("INIT")
      expect(getStartingState("greenfield", "high")).toBe("INIT")
    })
  })

  describe("createWorkItem", () => {
    it("should create work item with correct initial state", () => {
      const workItem = createWorkItem("test-feature", "greenfield", "low")
      
      expect(workItem.id).toBe("test-feature")
      expect(workItem.profile).toBe("greenfield")
      expect(workItem.state).toBe("INIT")
      expect(workItem.evidence).toEqual([])
      expect(workItem.history).toEqual([])
    })

    it("should set starting state based on profile and strictness", () => {
      const fixItem = createWorkItem("fix-bug", "fix", "high")
      expect(fixItem.state).toBe("TASKS_READY")

      const iterateItem = createWorkItem("iterate-feature", "iterate", "medium")
      expect(iterateItem.state).toBe("DESIGN_READY")
    })
  })

  describe("validateTransition", () => {
    const createTestWorkItem = (state: State): WorkItem => ({
      id: "test",
      profile: "greenfield",
      state,
      evidence: [],
      history: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })

    it("should reject backward transitions", () => {
      const workItem = createTestWorkItem("DESIGN_READY")
      const requirements = getDefaultTransitionRequirements("low")
      const result = validateTransition(workItem, "PRD_READY", requirements)
      
      expect(result.valid).toBe(false)
      expect(result.message).toContain("backward")
    })

    it("should reject skipping states", () => {
      const workItem = createTestWorkItem("INIT")
      const requirements = getDefaultTransitionRequirements("low")
      const result = validateTransition(workItem, "DESIGN_READY", requirements)
      
      expect(result.valid).toBe(false)
      expect(result.message).toContain("skip")
    })

    it("should allow valid transition with no requirements", () => {
      const workItem = createTestWorkItem("INIT")
      const requirements = getDefaultTransitionRequirements("low")
      const result = validateTransition(workItem, "PRD_READY", requirements)
      
      expect(result.valid).toBe(true)
    })

    it("should report missing checks", () => {
      const workItem = createTestWorkItem("TASKS_READY")
      const requirements = getDefaultTransitionRequirements("medium")
      const result = validateTransition(workItem, "CODE_READY", requirements)
      
      expect(result.valid).toBe(false)
      expect(result.missing.checks).toBeDefined()
      expect(result.missing.checks?.length).toBeGreaterThan(0)
    })

    it("should pass when checks evidence exists", () => {
      const workItem: WorkItem = {
        ...createTestWorkItem("TASKS_READY"),
        evidence: [
          { id: "1", type: "ci", ref: "log1", produced_by: "check", timestamp: new Date().toISOString(), metadata: { checkId: "tests" } },
          { id: "2", type: "ci", ref: "log2", produced_by: "check", timestamp: new Date().toISOString(), metadata: { checkId: "typecheck" } },
          { id: "3", type: "ci", ref: "log3", produced_by: "check", timestamp: new Date().toISOString(), metadata: { checkId: "build" } },
        ],
      }
      const requirements = getDefaultTransitionRequirements("medium")
      const result = validateTransition(workItem, "CODE_READY", requirements)
      
      expect(result.valid).toBe(true)
    })
  })

  describe("createTransition", () => {
    it("should create transition with correct fields", () => {
      const transition = createTransition("INIT", "PRD_READY", ["ev1", "ev2"], "user", "Manual transition")
      
      expect(transition.from).toBe("INIT")
      expect(transition.to).toBe("PRD_READY")
      expect(transition.evidenceIds).toEqual(["ev1", "ev2"])
      expect(transition.actor).toBe("user")
      expect(transition.reason).toBe("Manual transition")
      expect(transition.timestamp).toBeDefined()
    })
  })

  describe("applyTransition", () => {
    it("should update work item state and history", () => {
      const workItem = createWorkItem("test", "greenfield", "low")
      const transition = createTransition("INIT", "PRD_READY", [], "user")
      
      const updated = applyTransition(workItem, transition)
      
      expect(updated.state).toBe("PRD_READY")
      expect(updated.history).toHaveLength(1)
      expect(updated.history[0]).toEqual(transition)
      expect(updated.updated_at).not.toBe(workItem.updated_at)
    })
  })

  describe("addEvidence", () => {
    it("should append evidence to work item", () => {
      const workItem = createWorkItem("test", "greenfield", "low")
      const evidence: Evidence = {
        id: "ev1",
        type: "artifact",
        ref: "spec/test/PRD.md",
        produced_by: "menkan-prd-generator",
        timestamp: new Date().toISOString(),
        metadata: {},
      }
      
      const updated = addEvidence(workItem, evidence)
      
      expect(updated.evidence).toHaveLength(1)
      expect(updated.evidence[0]).toEqual(evidence)
      expect(updated.updated_at).not.toBe(workItem.updated_at)
    })
  })
})
