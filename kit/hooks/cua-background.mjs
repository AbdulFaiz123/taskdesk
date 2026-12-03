#!/usr/bin/env node
// claude-kit cua-background: a PreToolUse hook for Cua Driver (`mcp__cua-driver__*`, `mcp__cua_mac__*`).
// Cua Driver must work in the background while the person uses the Mac: no foreground delivery, no
// desktop-scoped pointer or keyboard actions, no bring_to_front, no set_window_frame (rule and reasons in
// lib/cuabackground.mjs, the same rule Taskdesk's cua_mac proxy uses). A hit exits 2: the call does not run,
// and stderr tells Claude how to stay in the background. Everything else exits 0.
// Turned on by a profile that lists "cua-background" under "hooks" (profiles/team).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bareTool, realPointerUse, refusalText } from '../lib/cuabackground.mjs'

const CUA = /^mcp__(?:cua-driver|cua_mac|cua_driver|cua)__/

/** Why this tool call is refused, or null when it may run. */
export function check(call) {
  const name = String(call?.tool_name ?? '')
  if (!CUA.test(name)) return null
  return realPointerUse(bareTool(name), call?.tool_input)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  let call = {}
  try {
    call = JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  } catch {
    process.exit(0)
  }
  const why = check(call)
  if (why) {
    process.stderr.write(`Blocked by claude-kit (cua-background): ${refusalText(why)}\n`)
    process.exit(2)
  }
  process.exit(0)
}
