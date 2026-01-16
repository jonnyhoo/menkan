import { describe, expect, test } from "bun:test"
import { createBuiltinMcps } from "./index"

/**
 * NOTE: Built-in MCPs have been removed. All MCPs should be configured in opencode.json.
 * These tests verify that createBuiltinMcps returns an empty object.
 */
describe("createBuiltinMcps", () => {
  test("should return empty object (no built-in MCPs)", () => {
    //#given
    const disabledMcps: string[] = []

    //#when
    const result = createBuiltinMcps(disabledMcps)

    //#then - all MCPs removed, configure in opencode.json instead
    expect(Object.keys(result)).toHaveLength(0)
  })

  test("should return empty object regardless of disabled_mcps", () => {
    //#given
    const disabledMcps = ["context7", "websearch"]

    //#when
    const result = createBuiltinMcps(disabledMcps)

    //#then
    expect(Object.keys(result)).toHaveLength(0)
  })

  test("should return empty object when called with no arguments", () => {
    //#given
    //#when
    const result = createBuiltinMcps()

    //#then
    expect(Object.keys(result)).toHaveLength(0)
  })
})
