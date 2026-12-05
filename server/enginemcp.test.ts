// The connectors of a task for Codex and Antigravity (enginemcp.ts): an SDK server served by JSON-RPC message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { dropEngineServers, engineServerNames, handleEngineMcp, registerEngineServers, splitMcpTool, type SdkServer } from './enginemcp.ts';

/** A fake SDK server like proxyServer's: answers tools/list and tools/call, out of order. */
function fake(name: string): SdkServer & { calls: string[] } {
  const calls: string[] = [];
  return {
    type: 'sdk',
    name,
    calls,
    instance: {
      async connect(t: Transport) {
        t.onmessage = (m) => {
          const r = m as { id: number; method: string; params?: { name?: string } };
          calls.push(r.method);
          const result = r.method === 'tools/list' ? { tools: [{ name: 'click' }] } : { content: [{ type: 'text', text: `${name}:${r.params?.name}` }] };
          // The slow call answers after the fast one.
          setTimeout(() => void t.send({ jsonrpc: '2.0', id: r.id, result } as never), r.params?.name === 'slow' ? 30 : 1);
        };
        await t.start();
      },
    },
  };
}

test('a registered connector answers with the caller\'s id; unknown ones and notifications too', async () => {
  const cua = fake('cua_mac');
  assert.deepEqual(registerEngineServers('t1', { cua_mac: cua, browser: fake('browser'), bad: {} as SdkServer }), ['cua_mac', 'browser']);
  assert.deepEqual(engineServerNames('t1'), ['cua_mac', 'browser']);
  const list = await handleEngineMcp('t1', 'cua_mac', { jsonrpc: '2.0', id: 'a', method: 'tools/list' });
  assert.deepEqual(list, { jsonrpc: '2.0', id: 'a', result: { tools: [{ name: 'click' }] } });
  // Two calls at once with the same id from two clients: each gets its own answer.
  const [slow, fast] = await Promise.all([
    handleEngineMcp('t1', 'cua_mac', { id: 7, method: 'tools/call', params: { name: 'slow' } }),
    handleEngineMcp('t1', 'browser', { id: 7, method: 'tools/call', params: { name: 'fast' } }),
  ]);
  assert.equal((slow!.result as { content: { text: string }[] }).content[0].text, 'cua_mac:slow');
  assert.equal((fast!.result as { content: { text: string }[] }).content[0].text, 'browser:fast');
  assert.equal(slow!.id, 7);
  assert.equal(await handleEngineMcp('t1', 'cua_mac', { method: 'notifications/initialized' }), null);
  assert.equal((await handleEngineMcp('t1', 'nope', { id: 1, method: 'tools/list' }))!.error!.code, -32601);
  assert.equal((await handleEngineMcp('t2', 'cua_mac', { id: 1, method: 'tools/list' }))!.error!.code, -32601);
  // The next turn replaces the set; the end of the turn drops it.
  registerEngineServers('t1', { browser: fake('browser') });
  assert.deepEqual(engineServerNames('t1'), ['browser']);
  dropEngineServers('t1');
  assert.deepEqual(engineServerNames('t1'), []);
});

test('splitMcpTool reads server names with "_" whole', () => {
  assert.deepEqual(splitMcpTool('mcp_cua_mac_click', ['taskdesk', 'cua_mac', 'browser']), { server: 'cua_mac', tool: 'click' });
  assert.deepEqual(splitMcpTool('mcp_browser_new_page', ['browser', 'browser_mac']), { server: 'browser', tool: 'new_page' });
  assert.deepEqual(splitMcpTool('mcp_browser_mac_new_page', ['browser', 'browser_mac']), { server: 'browser_mac', tool: 'new_page' });
  assert.deepEqual(splitMcpTool('mcp_linear_list_issues', []), { server: 'linear', tool: 'list_issues' });
  assert.equal(splitMcpTool('run_command', ['browser']), null);
});
