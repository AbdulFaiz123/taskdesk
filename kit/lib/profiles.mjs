// Where profiles live. The kit's own folder (KIT/profiles) comes first; more folders can hold private
// profiles that do not belong in the kit (a team's or a person's own): config.json `profileDirs` (a list)
// and the environment variable TASKDESK_PROFILE_DIRS (folders separated by ":"), searched in that order.
// The first folder that has <name>/profile.json wins. Every place that reads a profile goes through here.
import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR, HOME, KIT, readJson } from './util.mjs'

const expand = p => path.resolve(p.replace(/^~(?=\/|$)/, HOME))
const validName = n => typeof n === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(n) && !n.includes('..')

/** The profile folders, in search order. opts: { kit, config, env } (tests). */
export function profileRoots({ kit = KIT, config, env = process.env } = {}) {
  config ??= readJson(path.join(CONFIG_DIR, 'config.json'), {})
  const extra = [...(Array.isArray(config?.profileDirs) ? config.profileDirs : []), ...String(env.TASKDESK_PROFILE_DIRS ?? '').split(':')]
  const roots = [path.join(kit, 'profiles'), ...extra.filter(d => typeof d === 'string' && d.trim()).map(d => expand(d.trim()))]
  return [...new Set(roots)]
}

/** The folder of profile `name` (the first root that has its profile.json), else null. */
export function profileDir(name, opts) {
  if (!validName(name)) return null
  for (const root of profileRoots(opts)) {
    const dir = path.join(root, name)
    if (fs.existsSync(path.join(dir, 'profile.json'))) return dir
  }
  return null
}

/** The parsed profile.json of `name`; `fallback` when the profile is missing or unreadable. */
export function profileJson(name, opts, fallback = {}) {
  const dir = profileDir(name, opts)
  return dir ? (readJson(path.join(dir, 'profile.json'), fallback) ?? fallback) : fallback
}

/** All profile names found in every root, sorted. */
export function availableProfiles(opts) {
  const names = new Set()
  for (const root of profileRoots(opts)) {
    let list = []
    try {
      list = fs.readdirSync(root)
    } catch {}
    for (const p of list) if (validName(p) && fs.existsSync(path.join(root, p, 'profile.json'))) names.add(p)
  }
  return [...names].sort()
}

/** The names of `profiles` no root has (a private profile folder not cloned or not configured). */
export const missingProfiles = (profiles, opts) => (profiles ?? []).filter(p => !profileDir(p, opts))

/** A one-line note for missing profiles, or null. */
export function missingNote(profiles, opts) {
  const missing = missingProfiles(profiles, opts)
  if (!missing.length) return null
  return `profile${missing.length > 1 ? 's' : ''} ${missing.join(', ')} not found in ${profileRoots(opts).map(r => r.replace(HOME, '~')).join(', ')}; skipped (add its folder: config.json "profileDirs" or TASKDESK_PROFILE_DIRS)`
}
