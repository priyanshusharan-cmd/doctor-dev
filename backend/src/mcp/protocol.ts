import { VERSION } from '../version';

// The Model Context Protocol over stdio, for a server that only offers tools: one JSON-RPC
// message per line. Two generations are served side by side. Since 2026-07-28 each request
// is self-contained and names its version in `_meta`; earlier clients open the connection
// with an `initialize` handshake.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning

export const MODERN_VERSION = '2026-07-28';
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SUPPORTED = [MODERN_VERSION, ...LEGACY_VERSIONS];

const META = 'io.modelcontextprotocol/';
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const UNSUPPORTED_VERSION = -32022;
/** The tool list only changes with a new release. */
const TOOLS_TTL_MS = 3_600_000;

type Json = Record<string, unknown>;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Json;
}

export interface ToolResult {
  text: string;
  structured?: Json;
  isError?: boolean;
}

export interface ToolHost {
  tools: ToolDefinition[];
  instructions: string;
  /** Run a tool. Bad arguments and failed scans throw; the message reaches the model. */
  call(name: string, args: Json): Promise<ToolResult>;
}

class RpcError extends Error {
  constructor(readonly code: number, message: string, readonly data?: Json) { super(message); }
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every tool only reads the repository and never reaches the network. */
const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** Build the handler that turns one incoming line into zero or one outgoing line. */
export function createMcpHandler(host: ToolHost): (line: string) => Promise<string | null> {
  const serverInfo = { name: 'doctor-dev', title: 'Doctor Dev', version: VERSION };

  /** The era of a request: `_meta` with a protocol version is the current revision, anything else is legacy. */
  function isModern(params: Json): boolean {
    const meta = isObject(params._meta) ? params._meta : {};
    const version = meta[`${META}protocolVersion`];
    if (version === undefined) return false;
    if (version !== MODERN_VERSION) throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', { supported: SUPPORTED, requested: String(version) });
    if (!isObject(meta[`${META}clientCapabilities`])) throw new RpcError(INVALID_PARAMS, `Missing _meta["${META}clientCapabilities"]`);
    return true;
  }

  async function dispatch(method: string, params: Json): Promise<Json> {
    const modern = isModern(params);
    const finish = (result: Json, cache = false): Json => (modern
      ? { resultType: 'complete', ...result, ...(cache ? { ttlMs: TOOLS_TTL_MS, cacheScope: 'public' } : {}), _meta: { [`${META}serverInfo`]: serverInfo } }
      : result);

    switch (method) {
      case 'server/discover':
        if (!modern) throw new RpcError(INVALID_PARAMS, `Missing _meta["${META}protocolVersion"]`);
        return finish({ supportedVersions: SUPPORTED, capabilities: { tools: {} }, instructions: host.instructions }, true);
      case 'initialize': {
        const requested = String(params.protocolVersion ?? '');
        return { protocolVersion: LEGACY_VERSIONS.includes(requested) ? requested : LEGACY_VERSIONS[0], capabilities: { tools: {} }, serverInfo, instructions: host.instructions };
      }
      case 'ping':
        return finish({});
      case 'tools/list':
        return finish({ tools: host.tools.map((t) => ({ ...t, annotations: { title: t.title, ...ANNOTATIONS } })) }, true);
      case 'tools/call': {
        const name = String(params.name ?? '');
        if (!host.tools.some((t) => t.name === name)) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
        const args = params.arguments ?? {};
        if (!isObject(args)) throw new RpcError(INVALID_PARAMS, 'arguments must be an object');
        let result: ToolResult;
        try {
          result = await host.call(name, args);
        } catch (err: unknown) {
          // Reported as a tool result, so the model can read it and try again
          result = { text: err instanceof Error ? err.message : String(err), isError: true };
        }
        return finish({
          content: [{ type: 'text', text: result.text }],
          ...(result.structured ? { structuredContent: result.structured } : {}),
          ...(result.isError ? { isError: true } : {}),
        });
      }
      default:
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  }

  return async (line) => {
    if (!line.trim()) return null;
    const reply = (id: unknown, body: Json): string => JSON.stringify({ jsonrpc: '2.0', id: id ?? null, ...body });
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return reply(null, { error: { code: PARSE_ERROR, message: 'Invalid JSON' } });
    }
    if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      // A response to a request this server never sends needs no answer
      if (isObject(message) && ('result' in message || 'error' in message)) return null;
      return reply(isObject(message) ? message.id : null, { error: { code: INVALID_REQUEST, message: 'Not a JSON-RPC 2.0 request' } });
    }
    if (message.id === undefined || message.id === null) return null; // a notification
    try {
      return reply(message.id, { result: await dispatch(message.method, isObject(message.params) ? message.params : {}) });
    } catch (err: unknown) {
      const known = err instanceof RpcError;
      return reply(message.id, { error: { code: known ? err.code : INTERNAL_ERROR, message: known ? err.message : 'Internal error', ...(known && err.data ? { data: err.data } : {}) } });
    }
  };
}
