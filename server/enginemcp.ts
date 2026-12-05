// The connectors of a task for engines that are not the Claude Agent SDK (Codex, Google Antigravity).
//
// A Claude Code session gets its connectors as in-process SDK servers (mcpproxy.ts: the server browser, cua_mac, the
// kit's connectors, the protected ones). Codex and agy run as their own processes and only take MCP servers they can
// reach themselves, so Taskdesk serves the same SDK servers over HTTP at /mcp/<task>/<server> (index.ts, with the
// task's token). One registered set per task, replaced at every turn: every engine sees the same tools, and a task
// keeps them when it switches provider.

import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type Answer = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string; data?: unknown } };
/** An in-process MCP server as the Claude Agent SDK takes it (`{ type: 'sdk', name, instance }`). */
export type SdkServer = { type?: string; name?: string; instance: { connect(t: Transport): Promise<void> } };

/** A connected in-memory link to one SDK server: requests go in with an id of our own, answers come back by it. */
class Link implements Transport {
  onmessage?: (m: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (e: Error) => void;
  private next = 1;
  private readonly waiting = new Map<number, (a: Answer) => void>();
  readonly ready: Promise<void>;
  constructor(server: SdkServer) {
    this.ready = server.instance.connect(this);
  }
  async start() {}
  async close() {
    for (const [, done] of this.waiting) done({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Taskdesk: the connector closed.' } });
    this.waiting.clear();
  }
  /** Answers from the server. */
  async send(m: JSONRPCMessage) {
    const id = (m as { id?: unknown }).id;
    if (typeof id !== 'number') return; // notifications and requests from the server: not passed on over plain HTTP
    const done = this.waiting.get(id);
    if (!done) return;
    this.waiting.delete(id);
    done(m as unknown as Answer);
  }
  async request(msg: Rpc): Promise<Answer> {
    await this.ready;
    const id = this.next++;
    const out = new Promise<Answer>((resolve) => this.waiting.set(id, resolve));
    this.onmessage?.({ jsonrpc: '2.0', id, method: msg.method ?? '', ...(msg.params ? { params: msg.params } : {}) } as JSONRPCMessage);
    const a = await out;
    return { ...a, id: msg.id ?? null };
  }
}

const sets = new Map<string, Map<string, Link>>();

/** The connectors of a task's turn (replaces the earlier set). Names are what the engine shows as the server. */
export function registerEngineServers(taskId: string, servers: Record<string, SdkServer>): string[] {
  dropEngineServers(taskId);
  const links = new Map<string, Link>();
  for (const [name, s] of Object.entries(servers)) if (s && typeof s === 'object' && s.instance) links.set(name, new Link(s));
  sets.set(taskId, links);
  return [...links.keys()];
}

/** The turn ended: its connectors go (the upstream processes stay shared in mcpproxy.ts). */
export function dropEngineServers(taskId: string) {
  const old = sets.get(taskId);
  sets.delete(taskId);
  for (const l of old?.values() ?? []) void l.close();
}

export function engineServerNames(taskId: string): string[] {
  return [...(sets.get(taskId)?.keys() ?? [])];
}

/** One JSON-RPC message for /mcp/<task>/<server>; null for a notification (HTTP 202). */
export async function handleEngineMcp(taskId: string, server: string, msg: Rpc): Promise<Answer | null> {
  if (msg.id === undefined || msg.id === null) return null;
  const link = sets.get(taskId)?.get(server);
  if (!link) return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Taskdesk: no connector "${server}" in this task's turn.` } };
  return link.request(msg);
}

/** Which MCP server an agy tool name (`mcp_<server>_<tool>`) belongs to: the longest known server name wins, so a
 *  server with "_" in its name (cua_mac) is not cut at its first "_". */
export function splitMcpTool(name: string, servers: string[]): { server: string; tool: string } | null {
  if (!name.startsWith('mcp_')) return null;
  const rest = name.slice(4);
  const known = [...servers].sort((a, b) => b.length - a.length).find((s) => rest.startsWith(`${s}_`));
  if (known) return { server: known, tool: rest.slice(known.length + 1) };
  const m = /^([^_]+)_(.+)$/.exec(rest);
  return m ? { server: m[1], tool: m[2] } : null;
}
