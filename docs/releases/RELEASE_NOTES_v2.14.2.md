# AnchorDesk 2.14.2 — Streamable HTTP for MCP (patch)

Clients that require Streamable HTTP can now connect to `/mcp/http`. AnchorDesk authenticates each request, advertises the matching OAuth resource, and applies the existing staff role and audit rules. Existing SSE clients can keep their current configuration.

Upgrade the backend and web client together. No schema migration or new environment variables are required. See [MCP setup](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.14.2/docs/mcp-auth.md) for Antigravity CLI instructions and reverse proxy requirements.
