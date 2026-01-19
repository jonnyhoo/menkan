import * as p from "@clack/prompts"
import color from "picocolors"
import type { InstallArgs } from "./types"
import {
  addPluginToOpenCodeConfig,
  writeOmoConfig,
  isOpenCodeInstalled,
  getOpenCodeVersion,
  detectCurrentConfig,
} from "./config-manager"

const SYMBOLS = {
  check: color.green("✓"),
  cross: color.red("✗"),
  arrow: color.cyan("→"),
  bullet: color.dim("•"),
  info: color.blue("ℹ"),
  star: color.yellow("★"),
}

function formatConfigSummary(): string {
  const lines: string[] = []
  const defaultModel = "glm-4.7-free"

  lines.push(color.bold(color.white("Agent Configuration")))
  lines.push("")
  lines.push(`  ${SYMBOLS.bullet} Sisyphus     ${SYMBOLS.arrow} ${color.cyan(defaultModel)}`)
  lines.push(`  ${SYMBOLS.bullet} Oracle       ${SYMBOLS.arrow} ${color.cyan(defaultModel)}`)
  lines.push(`  ${SYMBOLS.bullet} Librarian    ${SYMBOLS.arrow} ${color.cyan(defaultModel)}`)
  lines.push(`  ${SYMBOLS.bullet} Explore      ${SYMBOLS.arrow} ${color.cyan(defaultModel)}`)
  lines.push("")
  lines.push(color.dim("Edit oh-my-opencode.json to customize models"))

  return lines.join("\n")
}

function printHeader(isUpdate: boolean): void {
  const mode = isUpdate ? "Update" : "Install"
  console.log()
  console.log(color.bgMagenta(color.white(` oMoMoMoMo... ${mode} `)))
  console.log()
}

function printStep(step: number, total: number, message: string): void {
  const progress = color.dim(`[${step}/${total}]`)
  console.log(`${progress} ${message}`)
}

function printSuccess(message: string): void {
  console.log(`${SYMBOLS.check} ${message}`)
}

function printError(message: string): void {
  console.log(`${SYMBOLS.cross} ${color.red(message)}`)
}

function printBox(content: string, title?: string): void {
  const lines = content.split("\n")
  const maxWidth = Math.max(...lines.map(l => l.replace(/\x1b\[[0-9;]*m/g, "").length), title?.length ?? 0) + 4
  const border = color.dim("─".repeat(maxWidth))

  console.log()
  if (title) {
    console.log(color.dim("┌─") + color.bold(` ${title} `) + color.dim("─".repeat(maxWidth - title.length - 4)) + color.dim("┐"))
  } else {
    console.log(color.dim("┌") + border + color.dim("┐"))
  }

  for (const line of lines) {
    const stripped = line.replace(/\x1b\[[0-9;]*m/g, "")
    const padding = maxWidth - stripped.length
    console.log(color.dim("│") + ` ${line}${" ".repeat(padding - 1)}` + color.dim("│"))
  }

  console.log(color.dim("└") + border + color.dim("┘"))
  console.log()
}

async function runInstall(isUpdate: boolean): Promise<number> {
  const totalSteps = 3
  let step = 1

  printStep(step++, totalSteps, "Checking OpenCode installation...")
  const installed = await isOpenCodeInstalled()
  if (!installed) {
    printError("OpenCode is not installed on this system.")
    console.log(`${SYMBOLS.info} Visit https://opencode.ai/docs for installation instructions`)
    return 1
  }

  const version = await getOpenCodeVersion()
  printSuccess(`OpenCode ${version ?? ""} detected`)

  printStep(step++, totalSteps, "Adding oh-my-opencode plugin...")
  const pluginResult = addPluginToOpenCodeConfig()
  if (!pluginResult.success) {
    printError(`Failed: ${pluginResult.error}`)
    return 1
  }
  printSuccess(`Plugin ${isUpdate ? "verified" : "added"} ${SYMBOLS.arrow} ${color.dim(pluginResult.configPath)}`)

  printStep(step++, totalSteps, "Writing oh-my-opencode configuration...")
  const omoResult = writeOmoConfig()
  if (!omoResult.success) {
    printError(`Failed: ${omoResult.error}`)
    return 1
  }
  printSuccess(`Config written ${SYMBOLS.arrow} ${color.dim(omoResult.configPath)}`)

  printBox(formatConfigSummary(), isUpdate ? "Updated Configuration" : "Installation Complete")

  console.log(`${SYMBOLS.star} ${color.bold(color.green(isUpdate ? "Configuration updated!" : "Installation complete!"))}`)
  console.log(`  Run ${color.cyan("opencode")} to start!`)
  console.log()

  printBox(
    `${color.bold("Pro Tip:")} Include ${color.cyan("ultrawork")} (or ${color.cyan("ulw")}) in your prompt.\n` +
    `All features work like magic—parallel agents, background tasks,\n` +
    `deep exploration, and relentless execution until completion.`,
    "🪄 The Magic Word"
  )

  console.log(`${SYMBOLS.star} ${color.yellow("If you found this helpful, consider starring the repo!")}`)
  console.log(`  ${color.dim("gh repo star code-yeongyu/oh-my-opencode")}`)
  console.log()
  console.log(color.dim("oMoMoMoMo... Enjoy!"))
  console.log()

  return 0
}

export async function install(args: InstallArgs): Promise<number> {
  const detected = detectCurrentConfig()
  const isUpdate = detected.isInstalled

  if (args.tui) {
    // TUI mode - interactive
    p.intro(color.bgMagenta(color.white(isUpdate ? " oMoMoMoMo... Update " : " oMoMoMoMo... ")))

    const s = p.spinner()
    s.start("Checking OpenCode installation")

    const installed = await isOpenCodeInstalled()
    if (!installed) {
      s.stop("OpenCode is not installed")
      p.log.error("OpenCode is not installed on this system.")
      p.note("Visit https://opencode.ai/docs for installation instructions", "Installation Guide")
      p.outro(color.red("Please install OpenCode first."))
      return 1
    }

    const version = await getOpenCodeVersion()
    s.stop(`OpenCode ${version ?? "installed"} ${color.green("✓")}`)

    s.start("Adding oh-my-opencode to OpenCode config")
    const pluginResult = addPluginToOpenCodeConfig()
    if (!pluginResult.success) {
      s.stop(`Failed to add plugin: ${pluginResult.error}`)
      p.outro(color.red("Installation failed."))
      return 1
    }
    s.stop(`Plugin added to ${color.cyan(pluginResult.configPath)}`)

    s.start("Writing oh-my-opencode configuration")
    const omoResult = writeOmoConfig()
    if (!omoResult.success) {
      s.stop(`Failed to write config: ${omoResult.error}`)
      p.outro(color.red("Installation failed."))
      return 1
    }
    s.stop(`Config written to ${color.cyan(omoResult.configPath)}`)

    p.note(formatConfigSummary(), isUpdate ? "Updated Configuration" : "Installation Complete")

    p.log.success(color.bold(isUpdate ? "Configuration updated!" : "Installation complete!"))
    p.log.message(`Run ${color.cyan("opencode")} to start!`)

    p.note(
      `Include ${color.cyan("ultrawork")} (or ${color.cyan("ulw")}) in your prompt.\n` +
      `All features work like magic—parallel agents, background tasks,\n` +
      `deep exploration, and relentless execution until completion.`,
      "🪄 The Magic Word"
    )

    p.log.message(`${color.yellow("★")} If you found this helpful, consider starring the repo!`)
    p.log.message(`  ${color.dim("gh repo star code-yeongyu/oh-my-opencode")}`)

    p.outro(color.green("oMoMoMoMo... Enjoy!"))
    return 0
  }

  // Non-TUI mode
  printHeader(isUpdate)
  return runInstall(isUpdate)
}
