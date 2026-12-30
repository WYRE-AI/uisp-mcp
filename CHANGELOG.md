# Changelog

All notable changes to this project will be documented in this file. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/).

Per-version release notes for tagged releases are published on the [GitHub Releases page](https://github.com/WYRE-AI/uisp-mcp/releases) - `semantic-release` generates them from commit history at release time.

## [Unreleased]

### Security

- Pin both Dockerfile stages (builder and production) to `node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33` to replace the floating `node:26-alpine` base. The floating base can resolve to Node 26.0.0 through 26.15.0, which are affected by CVE-2026-143945.
- Bump vite to 7.3.8 (via vitest ^3.2.4) to fix CVE-2026-140097 / GHSA-p4f5-76q4-ffq7 in the dev server (WYREAI-2194).

### Fixed

- **The HTTP transport no longer exits on a malformed request (WYREAI-741).** The request
  target was parsed against the client-supplied `Host` header, and a value that does not parse
  (or a target such as `//`) threw inside the request listener before authentication. The
  target is now parsed against a fixed base, so `Host` is no longer consulted, and a target
  that still cannot be parsed gets a `400` JSON response while the server keeps running.

### Added

- Initial v1 release: 27 read-only tools covering sites, devices, outages (the alerting surface), the event/audit log, data links, gateways, background tasks, available firmware, and speed tests, against Ubiquiti UISP's REST API (`/nms/api/v2.1`). Static account-token + per-instance base URL authentication (UISP has no shared multi-tenant endpoint; every deployment, including Ubiquiti's own hosted-cloud tier, runs at its own instance FQDN). See README's Scope section for the full list of deliberately excluded write/administration/credential-vault endpoints.
