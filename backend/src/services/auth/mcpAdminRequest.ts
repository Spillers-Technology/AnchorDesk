import { IncomingMessage } from 'node:http';

// Fastify injection uses this prototype for internal MCP admin requests.
// Authentication still runs normally. Network requests cannot set this marker.
export class McpAdminRequest extends IncomingMessage {}
