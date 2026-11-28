// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
let server;
let origin;

beforeAll(async () => {
  for (const key of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'BLOB_READ_WRITE_TOKEN']) {
    vi.stubEnv(key, undefined);
  }
  server = await createServer({
    root, configFile: root + 'vite.config.ts', envDir: false, logLevel: 'silent',
    server: { host: '127.0.0.1', hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen(0);
  origin = 'http://127.0.0.1:' + server.httpServer.address().port;
});

afterAll(async () => {
  try { await server?.close(); } finally { vi.unstubAllEnvs(); }
});

it('reports the same model availability as the unconfigured production handler', async () => {
  const response = await fetch(origin + '/api/agent');
  expect(await response.json()).toEqual({ available: false, model: 'deepseek-flash' });
});

it('passes POST bodies to the agent and preserves trace rewrites and headers', async () => {
  const badOp = await fetch(origin + '/api/agent', { method: 'POST', body: '{}' });
  expect(badOp.status).toBe(400);
  expect(await badOp.json()).toEqual({ error: 'Unknown op' });
  const trace = await fetch(origin + '/api/traces/bot/invalid.json');
  expect(trace.status).toBe(404);
  expect(await trace.json()).toEqual({ error: 'Expected /api/traces/bot/<receiptId>.json' });
  expect(trace.headers.get('Access-Control-Allow-Origin')).toBe('*');
});
