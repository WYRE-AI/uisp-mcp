import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './server.js';
import { getCredentials, runWithCredentials } from './client.js';
import { logger } from './utils/logger.js';
import { MAX_REQUEST_BODY_BYTES } from './input-limits.js';
import { verifyS2sHeader, S2S_HEADER } from './s2s-verify.js';

const MIN_S2S_SECRET_LENGTH = 32;
const PLACEHOLDER_SECRETS = new Set([
  'replace-with-a-real-secret',
  'your-s2s-secret',
  'your-secret',
  'changeme',
  'change-me',
  'placeholder',
  'secret',
  'example',
  'replace-me',
  's2s-secret',
]);

function refuseStart(reason: string): never {
  console.error(`Refusing to start HTTP transport: ${reason}`);
  process.exit(1);
}

export function startHttpServer(): HttpServer {
  const authMode = process.env.AUTH_MODE || 'env';
  if (authMode !== 'env' && authMode !== 'gateway') {
    refuseStart('Invalid AUTH_MODE. Expected "env" or "gateway".');
  }
  const isGatewayMode = authMode === 'gateway';

  const s2sSecret = (process.env.CONDUIT_S2S_SECRET ?? '').trim();
  if (PLACEHOLDER_SECRETS.has(s2sSecret.toLowerCase())) {
    refuseStart('CONDUIT_S2S_SECRET is a known placeholder.');
  }
  if (s2sSecret && s2sSecret.length < MIN_S2S_SECRET_LENGTH) {
    refuseStart(`CONDUIT_S2S_SECRET is shorter than ${MIN_S2S_SECRET_LENGTH} characters after trimming.`);
  }
  const insecureDev = !s2sSecret && process.env.MCP_ALLOW_INSECURE_DEV === '1';
  if (!s2sSecret && !insecureDev) {
    refuseStart('CONDUIT_S2S_SECRET is empty. Set it or use MCP_ALLOW_INSECURE_DEV=1 for local development only.');
  }
  if (insecureDev) {
    console.warn('Local development only: /mcp accepts unsigned requests on 127.0.0.1.');
  }

  const port = parseInt(process.env.MCP_HTTP_PORT || '8080', 10);
  const host = insecureDev ? '127.0.0.1' : process.env.MCP_HTTP_HOST || '0.0.0.0';

  const httpServer = createHttpServer(async (req, res) => {
    // Only the path is used, so parse against a fixed base rather than the
    // client-supplied Host header. A target that still cannot be parsed (e.g. "//")
    // must answer 400, never throw out of the listener.
    let url: URL;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Bad request' }));
      return;
    }

    if (url.pathname === '/health') {
      // /health is container LIVENESS, not credential-readiness. In gateway
      // mode, credentials arrive per-request via X-UISP-Api-Key/
      // X-UISP-Base-URL, not at startup - checking getCredentials() here
      // would 503 the container permanently regardless of whether any
      // customer has connected yet.
      const creds = getCredentials();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          transport: 'http',
          mode: isGatewayMode ? 'gateway' : 'standalone',
          credentials: { configured: !!creds },
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found', endpoints: ['/mcp', '/health'] }));
      return;
    }

    if (!insecureDev && !verifyS2sHeader(req.headers[S2S_HEADER] as string | undefined, s2sSecret)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'Missing or invalid X-Gateway-S2S header: this endpoint only accepts requests signed by the gateway.',
        })
      );
      return;
    }

    // Body cap runs only after S2S passes so unauthenticated callers still get 401.
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32600, message: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes` },
          id: null,
        })
      );
      return;
    }

    const apiKey = isGatewayMode ? (req.headers['x-uisp-api-key'] as string | undefined) : undefined;
    const baseUrl = isGatewayMode ? (req.headers['x-uisp-base-url'] as string | undefined) : undefined;

    const handle = async () => {
      // SECURITY-CRITICAL invariant: this transport MUST stay stateless
      // (sessionIdGenerator: undefined + enableJsonResponse: true).
      // Per-request tenant credentials are carried in an AsyncLocalStorage
      // context opened by runWithCredentials() below. A stateless
      // request->single-response flow keeps the tool call inside that
      // context - switching to a stateful/SSE transport would let a
      // long-lived connection serve later messages under a stale/foreign
      // credential context.
      const server = createServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
      });
      res.on('close', () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    };

    if (apiKey && baseUrl) {
      await runWithCredentials({ apiKey, baseUrl }, handle);
    } else {
      await handle();
    }
  });

  httpServer.listen(port, host, () => {
    logger.info(`HTTP streaming server listening on ${host}:${port}`);
  });

  return httpServer;
}

if (process.env.VITEST !== 'true') {
  if (process.env.MCP_TRANSPORT === 'http') {
    startHttpServer();
  } else {
    import('./index.js');
  }
}
