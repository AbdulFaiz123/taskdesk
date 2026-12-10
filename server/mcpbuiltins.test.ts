// A folder rule may also name which of Taskdesk's own connectors its sessions get (McpRule.builtins, mcp.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-mcpb-'));
process.env.TASKDESK_DATA = data;
process.on('exit', () => fs.rmSync(data, { recursive: true, force: true }));
const { cleanMcp, saveSettings } = await import('./settings.ts');
const { builtinsFor, isBuiltinServer } = await import('./mcp.ts');

test('cleanMcp keeps builtins only when given, as a list of names', () => {
  const c = cleanMcp({ rules: [{ folder: '/a', servers: ['github'], builtins: ['browser', 3, ' cua_mac '] }, { folder: '/b', servers: [] }], default: null });
  assert.deepEqual(c.rules[0].builtins, ['browser', 'cua_mac']);
  assert.equal('builtins' in c.rules[1], false);
});

test('builtinsFor: the longest matching rule, null without the field or a rule', () => {
  saveSettings({ mcp: cleanMcp({ rules: [{ folder: '/w', servers: [] }, { folder: '/w/app', servers: ['github'], builtins: ['browser'] }], default: null }) });
  assert.deepEqual(builtinsFor('/w/app/src', null), ['browser']);
  assert.equal(builtinsFor('/w/other', null), null);
  assert.equal(builtinsFor('/elsewhere', null), null);
});

test('isBuiltinServer: the server browser, its profiles, the computer browser and computer use', () => {
  for (const n of ['browser', 'browser_mac', 'browser_work', 'cua_mac', 'cua_pc']) assert.equal(isBuiltinServer(n), true, n);
  for (const n of ['github', 'linear', 'browserstack', 'cua-driver']) assert.equal(isBuiltinServer(n), false, n);
});
