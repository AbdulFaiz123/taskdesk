import { ARM_MS, confirmState, hostOf, originOf, pairUrl } from './shared.js'

const $ = (id) => document.getElementById(id)

// Inside a frame a hostile page could lay this page, invisible, over a button of its own: show nothing at all.
const framed = (() => { try { return window.top !== window } catch { return true } })()

async function main() {
  if (framed) { document.documentElement.textContent = ''; return }
  // Read the code once and drop it from the address bar and history.
  const params = new URLSearchParams(location.hash.slice(1))
  history.replaceState(null, '', location.pathname)
  const server = params.get('s') || ''
  const code = params.get('c') || ''
  const tab = await chrome.tabs.getCurrent().catch(() => null)
  const now = await chrome.runtime.sendMessage({ type: 'status' }).catch(() => null)
  const st = confirmState({ framed, inTab: !!tab, server, code, current: now?.configured ? now.server : '' })

  if (st.state === 'no-tab') { $('notab').hidden = false; return }
  if (st.state === 'bad') { $('bad').hidden = false; return }

  // The primary button stays off until the page was visible for ARM_MS (no fast-click into it), and again after it hid.
  let armed = null
  let timer = 0
  const arm = (btn) => {
    armed = btn
    btn.disabled = true
    clearTimeout(timer)
    if (document.visibilityState === 'visible') timer = setTimeout(() => { btn.disabled = false }, ARM_MS)
  }
  document.addEventListener('visibilitychange', () => { if (armed && !armed.dataset.busy) arm(armed) })

  $('host').textContent = originOf(server)
  $('ask').hidden = false
  if (st.state === 'replace') {
    $('replaceNote').hidden = false
    $('oldHost').textContent = st.replaces
    $('ok').textContent = 'Continue'
  }
  arm($('ok'))

  const pair = async (btn, err) => {
    btn.dataset.busy = '1'
    btn.disabled = true
    $(err).hidden = true
    try {
      // text/plain keeps this a simple request (no preflight); the server answers with CORS for extension origins.
      const r = await fetch(pairUrl(server), { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ code }), credentials: 'omit' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || typeof j.token !== 'string' || j.token.length < 32) throw new Error(j.error || `Taskdesk answered ${r.status}.`)
      await chrome.storage.local.set({ server, token: j.token, off: false })
      $('ask').hidden = true
      $('replace').hidden = true
      $('doneHost').textContent = hostOf(server)
      $('done').hidden = false
      armed = null
    } catch (e) {
      $(err).textContent = `Could not connect: ${e.message || e}`
      $(err).hidden = false
      delete btn.dataset.busy
      btn.disabled = false
    }
  }

  $('ok').addEventListener('click', () => {
    if (st.state !== 'replace') return void pair($('ok'), 'err')
    // The second, explicit step: name both servers once more.
    $('ask').hidden = true
    $('oldHost2').textContent = st.replaces
    $('newHost2').textContent = originOf(server)
    $('replace').hidden = false
    arm($('ok2'))
  })
  $('ok2').addEventListener('click', () => void pair($('ok2'), 'err2'))
  for (const id of ['cancel', 'cancel2', 'close']) $(id).addEventListener('click', () => window.close())
}

main()
