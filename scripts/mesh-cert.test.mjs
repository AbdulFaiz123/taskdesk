// What mesh.sh says and does when Let's Encrypt gave no certificate for the Taskdesk network's name (scripts/server/lib.sh:
// le_kind, le_problem, le_fallback; #1198). Its limit of 5 certificates per name in 7 days (reached by reinstalls on one
// IP, as the default <ip>.sslip.io name stays the same) is named, with another name and the date Let's Encrypt gives;
// the 443/tcp hint only for a connection error; a default name whose limit is used up moves to <ip>.nip.io by itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server', 'lib.sh')

function sh(call, env) {
  const r = spawnSync('bash', ['-c', `set -euo pipefail; . "${LIB}"; ${call}`], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}
const problem = (host, ip, log) => sh('le_problem "$H" "$I" "$L"', { H: host, I: ip, L: log })
const kind = (log) => sh('le_kind "$L"', { L: log })
const fallback = (host, def, chosen, ip, log) => sh('le_fallback "$H" "$D" "$C" "$I" "$L"', { H: host, D: def, C: chosen, I: ip, L: log })

// Headscale's line for the limit: long, with the words well past the first 240 characters mesh.sh shows.
const RATE_LIMITED =
  'Dec 10 09:12:03 vps headscale[812]: 2026-12-10T09:12:03Z ERR ../../../go/pkg/mod/golang.org/x/crypto/acme/autocert/autocert.go:400 > ' +
  'error="acme: error: 429 :: POST :: https://acme-v02.api.letsencrypt.org/acme/new-order :: urn:ietf:params:acme:error:rateLimited :: ' +
  'too many certificates (5) already issued for this exact set of identifiers in the last 168h0m0s, retry after 2026-12-12 07:41:09 UTC: ' +
  'see https://letsencrypt.org/docs/rate-limits/#new-certificates-per-exact-set-of-identifiers"'
const RATE_LIMITED_NO_DATE =
  'Dec 10 09:12:03 vps headscale[812]: http: TLS handshake error: 429 urn:ietf:params:acme:error:rateLimited: Error creating new order :: too many certificates already issued for exact set of domains'
const CLOSED_PORT =
  'Dec 10 09:12:03 vps headscale[812]: acme/autocert: unable to satisfy "https://acme-v02.api.letsencrypt.org/acme/authz/1" for domain "192-0-2-10.sslip.io": ' +
  'urn:ietf:params:acme:error:connection: 192.0.2.10: Timeout during connect (likely firewall problem)'
const FAILED_AUTHS =
  'Dec 10 09:12:03 vps headscale[812]: 429 urn:ietf:params:acme:error:rateLimited: too many failed authorizations (5) for "192-0-2-10.sslip.io" in the last 1h0m0s, retry after 2026-12-10 10:02:00 UTC'
const CAA = 'Dec 10 09:12:03 vps headscale[812]: acme/autocert: 403 urn:ietf:params:acme:error:caa: CAA record for example.com prevents issuance'

test('the limit per name is named as one, with another name and the date Let\'s Encrypt gives', () => {
  const msg = problem('192-0-2-10.sslip.io', '192.0.2.10', RATE_LIMITED)
  assert.match(msg, /Let's Encrypt has issued too many certificates for 192-0-2-10\.sslip\.io this week/)
  assert.match(msg, /TASKDESK_MESH_HOST=192\.0\.2\.10\.nip\.io/)
  assert.match(msg, /wait until 2026-12-12 07:41 UTC\./)
  assert.doesNotMatch(msg, /443\/tcp/)
})

test('without a date in the error the wait is the 7 days', () => {
  assert.match(problem('192-0-2-10.sslip.io', '192.0.2.10', RATE_LIMITED_NO_DATE), /wait until the 7 days are over\./)
})

test('the limit is found in any of the newest lines, not only the last one', () => {
  assert.equal(kind(`${RATE_LIMITED}\nDec 10 09:12:04 vps headscale[812]: acme: retrying in 1m`), 'ratelimit')
})

test('a name that already is <ip>.nip.io gets the dotted <ip>.sslip.io as the other one', () => {
  assert.match(problem('192.0.2.10.nip.io', '192.0.2.10', RATE_LIMITED), /TASKDESK_MESH_HOST=192\.0\.2\.10\.sslip\.io/)
})

test('without a public IPv4 the other name says where the address goes', () => {
  assert.match(problem('mesh.example.com', '', RATE_LIMITED), /TASKDESK_MESH_HOST=<public IPv4>\.nip\.io/)
})

test('a connection error gets the 443/tcp hint, and only that', () => {
  assert.equal(kind(CLOSED_PORT), 'connection')
  const msg = problem('192-0-2-10.sslip.io', '192.0.2.10', CLOSED_PORT)
  assert.match(msg, /443\/tcp is closed in front of it\. Open 443\/tcp, 3478\/udp and 41642\/udp/)
  assert.doesNotMatch(msg, /too many|TASKDESK_MESH_HOST/)
})

test('too many failed tries points at the closed port, with the time of the next try', () => {
  assert.equal(kind(FAILED_AUTHS), 'failedauth')
  const msg = problem('192-0-2-10.sslip.io', '192.0.2.10', FAILED_AUTHS)
  assert.match(msg, /443\/tcp is closed/)
  assert.match(msg, /after 2026-12-10 10:02 UTC\./)
  assert.doesNotMatch(msg, /TASKDESK_MESH_HOST/)
})

test('another ACME error is named, without the 443/tcp hint', () => {
  const msg = problem('mesh.example.com', '192.0.2.10', CAA)
  assert.match(msg, /refused a certificate for mesh\.example\.com \(caa\)/)
  assert.doesNotMatch(msg, /443\/tcp is closed|too many/)
})

test('no ACME error in the log: no diagnosis, only what to check', () => {
  for (const log of ['', 'Dec 10 09:12:03 vps headscale[812]: listening and serving HTTPS on 192.0.2.10:443']) {
    assert.equal(kind(log), 'none')
    const msg = problem('192-0-2-10.sslip.io', '192.0.2.10', log)
    assert.match(msg, /log names no reason/)
    assert.doesNotMatch(msg, /is closed|too many/)
  }
})

test('the default name moves to <ip>.nip.io by itself when its limit is used up', () => {
  assert.equal(fallback('192-0-2-10.sslip.io', '192-0-2-10.sslip.io', '0', '192.0.2.10', RATE_LIMITED), '192.0.2.10.nip.io')
})

test('no fallback for a chosen name, another problem, or without a public IPv4', () => {
  const def = '192-0-2-10.sslip.io'
  assert.equal(fallback(def, def, '1', '192.0.2.10', RATE_LIMITED), '', 'chosen by the person')
  assert.equal(fallback('mesh.example.com', def, '0', '192.0.2.10', RATE_LIMITED), '', 'not the default name')
  assert.equal(fallback(def, def, '0', '192.0.2.10', CLOSED_PORT), '', 'a closed port')
  assert.equal(fallback(def, def, '0', '192.0.2.10', FAILED_AUTHS), '', 'failed tries: another name does not open the port')
  assert.equal(fallback(def, def, '0', '', RATE_LIMITED), '', 'no public IPv4')
})
