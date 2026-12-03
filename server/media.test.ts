import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homeMediaRoots } from './routes/media.ts';

test('card media in a person\'s home: both folders the tools name are served (walkthroughs and ~/.taskdesk/uploads)', () => {
  assert.deepEqual(homeMediaRoots('/home/td-alice'), ['/home/td-alice/ui-walkthroughs', '/home/td-alice/.taskdesk/uploads']);
});

test('a card shows only media files in the media folders; another folder is refused (no broken image on the card)', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-media-'));
  process.env.TASKDESK_DATA ??= data;
  const { DATA_DIR } = await import('./store.ts');
  const { mediaServable } = await import('./routes/media.ts');
  fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
  const ok = path.join(DATA_DIR, 'uploads', 'shot.png');
  const txt = path.join(DATA_DIR, 'uploads', 'notes.txt');
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-elsewhere-')), 'shot.png');
  for (const f of [ok, txt, outside]) fs.writeFileSync(f, 'x');
  assert.equal(mediaServable(ok), true);
  assert.equal(mediaServable(txt), false);
  assert.equal(mediaServable(outside), false);
  assert.equal(mediaServable(path.join(DATA_DIR, 'uploads', 'missing.png')), false);
});
