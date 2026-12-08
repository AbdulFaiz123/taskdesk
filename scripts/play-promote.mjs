#!/usr/bin/env node
// Promotes an Android build that is already in Google Play (uploaded to internal testing by android-release.yml) to
// another track: `beta` (open testing, the beta channel) or `production` (the stable channel). Run by
// .github/workflows/promote.yml with an access token of the Play service account (Workload Identity Federation, no key).
// Play Developer API edits: the track's release becomes this build (status completed), with the release notes the
// build had on its track before.
// Env: PLAY_TOKEN (OAuth access token, scope androidpublisher), TRACK (beta or production), VERSION_NAME,
//      VERSION_CODE, PLAY_PACKAGE (default dev.taskdesk.mobile).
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
  const code = String(VERSION_CODE)
  const target = tracks.find((t) => t.track === TRACK)
  if (target?.releases?.some((r) => r.status === 'completed' && r.versionCodes?.includes(code))) {
    console.log(`Android: ${VERSION_NAME} (${code}) is already the ${TRACK} release.`)
    await api('DELETE', `/edits/${edit}`).catch(() => {})
    process.exit(0)
  }
  // The build's release on another track (internal, mostly): its name and notes go along.
  const from = tracks.flatMap((t) => t.releases ?? []).find((r) => r.versionCodes?.includes(code))
  if (!from) console.log(`::warning::Android: versionCode ${code} is on no track yet; Play refuses it when it was never uploaded.`)
  const release = { name: from?.name || VERSION_NAME || code, versionCodes: [code], status: 'completed', ...(from?.releaseNotes ? { releaseNotes: from.releaseNotes } : {}) }
  await api('PUT', `/edits/${edit}/tracks/${TRACK}`, { track: TRACK, releases: [release] })
  await api('POST', `/edits/${edit}:commit`)
  console.log(`Android: ${release.name} (versionCode ${code}) is the ${TRACK} release now${TRACK === 'beta' ? ' (open testing)' : ''}. Google reviews it before it reaches people.`)
} catch (e) {
  if (edit) await api('DELETE', `/edits/${edit}`).catch(() => {})
  console.error(`::error::${explain(e)}`)
  console.log(explain(e))
  process.exit(1)
}
