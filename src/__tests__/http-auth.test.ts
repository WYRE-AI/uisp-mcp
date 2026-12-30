import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHttpServer } from '../http.js';

const key = 'http-test-signing-key-0123456789';
let server: Server | undefined;

beforeEach(() => {
  vi.stubEnv('MCP_HTTP_PORT', '0');
  vi.stubEnv('MCP_HTTP_HOST', '127.0.0.1');
  vi.stubEnv('AUTH_MODE', undefined);
  vi.stubEnv('CONDUIT_S2S_SECRET', key);
  vi.stubEnv('MCP_ALLOW_INSECURE_DEV', undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

async function listen() {
  server = startHttpServer();
  await once(server, 'listening');
  const { address, port } = server.address() as AddressInfo;
  expect(address).toBe('127.0.0.1');
  return `http://127.0.0.1:${port}`;
}

function expectRefusal(reason: RegExp) {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  expect(() => { server = startHttpServer(); }).toThrow('exit 1');
  expect(log).toHaveBeenCalledWith(expect.stringMatching(reason));
  const secret = process.env.CONDUIT_S2S_SECRET?.trim();
  if (secret) expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
}

function sign(secret: string) {
  const message = `t=${Math.floor(Date.now() / 1000)}`;
  return `${message},v1=${createHmac('sha256', secret).update(message).digest('hex')}`;
}

function listTools(url: string, signature?: string) {
  return fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(signature && { 'X-Gateway-S2S': signature }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
}

describe('HTTP authentication', () => {
  it.each([undefined, '', '   '])('refuses a missing or blank secret (%s)', (secret) => {
    vi.stubEnv('CONDUIT_S2S_SECRET', secret);
    expectRefusal(/CONDUIT_S2S_SECRET is empty/);
  });

  it.each([undefined, '1'])('rejects placeholders with dev flag %s', (flag) => {
    vi.stubEnv('CONDUIT_S2S_SECRET', '  ChangeMe  ');
    vi.stubEnv('MCP_ALLOW_INSECURE_DEV', flag);
    expectRefusal(/CONDUIT_S2S_SECRET is a known placeholder/);
  });

  it.each([undefined, '1'])('rejects 31 characters after trimming with dev flag %s', (flag) => {
    vi.stubEnv('CONDUIT_S2S_SECRET', `  ${'x'.repeat(31)}  `);
    vi.stubEnv('MCP_ALLOW_INSECURE_DEV', flag);
    expectRefusal(/CONDUIT_S2S_SECRET is shorter than 32 characters/);
  });

  it('starts with a 32-character secret', async () => {
    const secret = 'x'.repeat(32);
    vi.stubEnv('CONDUIT_S2S_SECRET', secret);
    expect((await listTools(await listen(), sign(secret))).status).toBe(200);
  });

  it('rejects unknown auth modes', () => {
    vi.stubEnv('AUTH_MODE', 'gatway');
    expectRefusal(/Invalid AUTH_MODE.*env.*gateway/);
  });

  it('allows unsigned local development only on loopback with an empty secret', async () => {
    vi.stubEnv('CONDUIT_S2S_SECRET', '');
    vi.stubEnv('MCP_ALLOW_INSECURE_DEV', '1');
    vi.stubEnv('MCP_HTTP_HOST', '0.0.0.0');
    expect((await listTools(await listen())).status).toBe(200);
  });

  it.each([undefined, '', 'env', 'gateway'])('requires signatures with AUTH_MODE=%s', async (mode) => {
    vi.stubEnv('AUTH_MODE', mode);
    vi.stubEnv('MCP_ALLOW_INSECURE_DEV', '1');
    const url = await listen();
    expect((await fetch(`${url}/health`)).status).toBe(200);
    expect((await listTools(url)).status).toBe(401);
    expect((await listTools(url, sign('wrong-key-'.repeat(4)))).status).toBe(401);
    const response = await listTools(url, sign(key));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { tools: expect.any(Array) } });
  });
});
