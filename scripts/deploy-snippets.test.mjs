// The first-boot snippets people paste into a provider's form (deploy/cloud-init.yaml, deploy/user-data.sh) and the
// copies of them in docs/deploy.md must stay the same: a guide that shows an older snippet installs something else.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const code = (text) => text.split('\n').filter((l) => l.trim() && !l.startsWith('# ') && l !== '#').join('\n')

test('docs/deploy.md shows deploy/user-data.sh as it is', () => {
  const doc = read('docs/deploy.md')
  const block = doc.match(/```bash\n(#!\/bin\/bash\n[\s\S]*?)```/)
  assert.ok(block, 'a ```bash block with the script')
  assert.equal(code(block[1]), code(read('deploy/user-data.sh')))
})

test('docs/deploy.md shows deploy/cloud-init.yaml as it is', () => {
  const doc = read('docs/deploy.md')
  const block = doc.match(/```yaml\n(#cloud-config\n[\s\S]*?)```/)
  assert.ok(block, 'a ```yaml block with the cloud-config')
  assert.equal(code(block[1]), code(read('deploy/cloud-init.yaml')))
})

test('both snippets install on the Taskdesk network from taskdesk.dev', () => {
  for (const f of ['deploy/user-data.sh', 'deploy/cloud-init.yaml']) {
    const t = read(f)
    assert.match(t, /TASKDESK_NETWORK=mesh/, f)
    assert.match(t, /https:\/\/taskdesk\.dev\/install\.sh \| bash/, f)
  }
  assert.ok(read('deploy/user-data.sh').startsWith('#!/bin/bash\n'), 'a script needs #!/bin/bash first (Hostinger)')
})
