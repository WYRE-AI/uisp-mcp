# Changelog

All notable changes to this project will be documented in this file. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/).

Per-version release notes for tagged releases are published on the [GitHub Releases page](https://github.com/WYRE-AI/uisp-mcp/releases) - `semantic-release` generates them from commit history at release time.

## [Unreleased]

### Security

- The HTTP transport refuses to start when `CONDUIT_S2S_SECRET` is missing, empty, whitespace-only, or a known placeholder (CWE-306), except that an empty secret is allowed for local development with `MCP_ALLOW_INSECURE_DEV=1`. `MCP_ALLOW_INSECURE_DEV=1` does not allow placeholder secrets. HMAC verification uses the exact configured secret, including any leading or trailing whitespace. `/health` and `/healthz` no longer read or report credentials.

- Bump vite to 7.3.8 (via vitest ^3.2.4) to fix CVE-2026-140097 / GHSA-p4f5-76q4-ffq7 in the dev server (WYREAI-2194).

### Changed

- `MCP_ALLOW_INSECURE_DEV=1` is the only way to start HTTP without `CONDUIT_S2S_SECRET`. It binds `127.0.0.1` only, and a non-loopback `MCP_HTTP_HOST` stops startup.
- `AUTH_MODE=gateway` returns 401 when `X-UISP-Api-Key` or `X-UISP-Base-URL` is missing. It no longer falls back to `UISP_*` environment variables.
- `docker-compose.yml` requires `CONDUIT_S2S_SECRET` and sets no static UISP credentials. `.env.example` leaves the secret empty.

### Removed

- The exported `startHttpServer()` function. Use `startHttpTransport()`, which returns a Promise.

### Fixed

- **The HTTP transport no longer exits on a malformed request (WYREAI-741).** The request
  target was parsed against the client-supplied `Host` header, and a value that does not parse
  (or a target such as `//`) threw inside the request listener before authentication. The
  target is now parsed against a fixed base, so `Host` is no longer consulted, and a target
  that still cannot be parsed gets a `400` JSON response while the server keeps running.

### Added

- Initial v1 release: 27 read-only tools covering sites, devices, outages (the alerting surface), the event/audit log, data links, gateways, background tasks, available firmware, and speed tests, against Ubiquiti UISP's REST API (`/nms/api/v2.1`). Static account-token + per-instance base URL authentication (UISP has no shared multi-tenant endpoint; every deployment, including Ubiquiti's own hosted-cloud tier, runs at its own instance FQDN). See README's Scope section for the full list of deliberately excluded write/administration/credential-vault endpoints.
