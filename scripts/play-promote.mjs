#!/usr/bin/env node
// Promotes an Android build that is already in Google Play (uploaded to internal testing by android-release.yml) to
// another track: `beta` (open testing, the beta channel) or `production` (the stable channel). Run by
// .github/workflows/promote.yml with an access token of the Play service account (Workload Identity Federation, no key).
// Play Developer API edits: the track's release becomes this build (status completed), with the release notes the
// build had on its track before. A build Play no longer has (replaced on internal by a newer upload) falls back to the
// newest older build a track still holds (release-lib.mjs playBuildFor).
// Env: PLAY_TOKEN (OAuth access token, scope androidpublisher), TRACK (beta or production), VERSION_NAME,
//      VERSION_CODE, PLAY_PACKAGE (default dev.taskdesk.mobile).
import { playBuildFor } from './release-lib.mjs'

const { PLAY_TOKEN, TRACK, VERSION_NAME, VERSION_CODE } = process.env
const PKG = process.env.PLAY_PACKAGE || 'dev.taskdesk.mobile'
if (!PLAY_TOKEN || !TRACK || !VERSION_CODE) { console.error('PLAY_TOKEN, TRACK and VERSION_CODE are needed.'); process.exit(1) }
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`

async function api(method, path, body) {
  const r = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${PLAY_TOKEN}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  if (!r.ok) { const e = new Error(`${method} ${path}: ${r.status} ${text.slice(0, 400)}`); e.status = r.status; throw e }
  return text ? JSON.parse(text) : null
}

function explain(e) {
  if (e.status === 403 && TRACK === 'production') {
    return `Android: Google Play refused the production release (403). The Play service account may only release to testing tracks: in Play Console › Users and permissions › the service account › App permissions (Taskdesk), add "Release to production, exclude devices, and use Play App Signing", then run the promotion again (or promote ${VERSION_NAME} by hand: Testing › Open testing › Promote release › Production). ${e.message}`
  }
  if (e.status === 403) return `Android: Google Play refused (403): the service account needs "Release apps to testing tracks" for this app. ${e.message}`
  return `Android: ${e.message}`
}

let edit
try {
  edit = (await api('POST', '/edits', {})).id
  const tracks = (await api('GET', `/edits/${edit}/tracks`)).tracks ?? []
  // Play keeps a build only while a track holds it: when a newer upload replaced the planned one on internal, the
  // newest older build a track still holds goes instead (#525).
  const pick = playBuildFor(tracks, TRACK, VERSION_CODE)
  if (!pick) throw new Error(`versionCode ${VERSION_CODE} is on no Play track any more (a newer upload replaced it on internal), and no older build is either. Promote a newer commit, or upload this build again.`)
  const code = String(pick.code)
  const name = pick.release?.name || (pick.fallback ? code : VERSION_NAME || code)
  if (pick.fallback) console.log(`::warning::Android: versionCode ${VERSION_CODE} is no longer in Google Play (a newer upload replaced it on internal); using ${name} (${code}), the newest older build a track still holds.`)
  if (pick.already) {
    console.log(`Android: ${name} (${code}) is already the ${TRACK} release.`)
    await api('DELETE', `/edits/${edit}`).catch(() => {})
    process.exit(0)
  }
  const release = { name, versionCodes: [code], status: 'completed', ...(pick.release?.releaseNotes ? { releaseNotes: pick.release.releaseNotes } : {}) }
  await api('PUT', `/edits/${edit}/tracks/${TRACK}`, { track: TRACK, releases: [release] })
  await api('POST', `/edits/${edit}:commit`)
  console.log(`Android: ${release.name} (versionCode ${code}) is the ${TRACK} release now${TRACK === 'beta' ? ' (open testing)' : ''}. Google reviews it before it reaches people.`)
} catch (e) {
  if (edit) await api('DELETE', `/edits/${edit}`).catch(() => {})
  console.error(`::error::${explain(e)}`)
  console.log(explain(e))
  process.exit(1)
}
