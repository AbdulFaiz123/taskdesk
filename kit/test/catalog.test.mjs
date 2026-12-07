// Connector names from the official MCP registry (lib/catalog.mjs registryId). Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registryId } from '../lib/catalog.mjs'

test('registryId: the title without mcp/server words', () => {
  assert.equal(registryId('com.figma.mcp/mcp', 'figma-mcp-server'), 'figma')
  assert.equal(registryId('com.netlify/mcp', 'netlify-mcp'), 'netlify')
  assert.equal(registryId('io.github.zoom/zoom-meetings', 'Zoom Meetings MCP Server'), 'zoom-meetings')
  assert.equal(registryId('com.posthog/mcp', 'PostHog'), 'posthog')
})

test('registryId: a title that is only "mcp" takes the publisher (never a bare "mcp")', () => {
  assert.equal(registryId('com.cloudflare.mcp/mcp', 'mcp'), 'cloudflare')
  assert.equal(registryId('com.notion/mcp', 'mcp'), 'notion')
  assert.equal(registryId('com.stripe/mcp', 'MCP Server'), 'stripe')
  assert.equal(registryId('io.github.acme/mcp', 'mcp'), 'acme')
})
