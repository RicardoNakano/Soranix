/* Soranix: the local API as an MCP server (POST /mcp), so AI agents (Claude Code and others) can
   see what plays and press the player's buttons:

     claude mcp add --transport http soranix http://127.0.0.1:8889/mcp --header "Authorization: Bearer <token>"

   Same door as the rest of the API: api-main.js lets a request in here only from this computer,
   with the token and without an Origin. Tools only, nothing kept between requests, no dependency.
   It speaks both eras of MCP:
   - 2026-07-28: every request says its version (MCP-Protocol-Version, Mcp-Method, Mcp-Name and
     params._meta), and server/discover says who we are;
   - 2025-11-25 and before: initialize first, then the same tools. */

const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const META = 'io.modelcontextprotocol/';
const INSTRUCTIONS = 'Soranix is the music player on this computer (Spotify, YouTube Music, local files, radio and more). '
  + 'get_status says what plays; control presses its buttons; set_volume sets its volume.';

// why the player said no, for the agent (api.js's refusals)
const REASONS = {
  player_not_ready: 'The player is not ready: a service has to be open and signed in, in Soranix.',
  nothing_to_play: 'Nothing to play: start a song in Soranix first.',
  page_not_ready: 'Soranix did not answer (it may be switching services). Try again in a few seconds.',
  timeout: 'Soranix did not answer (it may be switching services). Try again in a few seconds.',
  player_error: 'The player could not do it.',
};

const tools = buttons => [
  {
    name: 'get_status', title: 'What plays',
    description: 'What Soranix plays now: state (playing, paused or stopped), service, track (title, artists, album, cover URL), '
      + 'position_ms and duration_ms (0 for a live station), volume (0-100), shuffle and repeat. '
      + 'After a stop, track is still the last song: go by state.',
    inputSchema: { type: 'object', additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'control', title: 'Press a button',
    description: 'Press one of the player\'s buttons. toggle is play/pause. As on the player, prev goes back to the start '
      + 'of the song once it has played 3 seconds, and next after a stop plays again.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['button'],
      properties: { button: { type: 'string', enum: buttons } },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'set_volume', title: 'Set the volume',
    description: 'Set the player\'s volume, from 0 (silent) to 100.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['volume'],
      properties: { volume: { type: 'integer', minimum: 0, maximum: 100 } },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const said = text => ({ content: [{ type: 'text', text }] });
const failed = text => ({ ...said(text), isError: true });

// a tool, put to the player. A refusal is the tool's answer (isError), not a protocol error.
async function callTool(name, args, ask, buttons) {
  args = args && typeof args === 'object' ? args : {};
  let command, value;
  if (name === 'get_status') command = 'status';
  else if (name === 'control') {
    if (!buttons.includes(args.button)) return failed(`button must be one of: ${buttons.join(', ')}.`);
    command = args.button;
  } else if (name === 'set_volume') {
    if (!Number.isInteger(args.volume) || args.volume < 0 || args.volume > 100) return failed('volume must be a whole number from 0 to 100.');
    command = 'volume'; value = args.volume;
  } else return null;
  const answer = await ask(command, value);
  if (answer?.error) return failed(REASONS[answer.error] || REASONS.player_error);
  if (command === 'status') return { ...said(JSON.stringify(answer.status)), structuredContent: answer.status };
  return said(command === 'volume' ? `Volume set to ${value}.` : `Pressed ${command}.`);
}

// Mcp-Name: as it is, or =?base64?...?= when it isn't plain ASCII
const headerValue = v => {
  const b64 = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v || '')?.[1];
  return b64 !== undefined ? Buffer.from(b64, 'base64').toString('utf8') : v;
};

/* One JSON-RPC message, already read. Answers { status, body }; no body: 202, nothing to say.
   ask(command, value) puts it to the player; buttons: the commands it takes; version: Soranix's. */
async function answer(msg, headers, { ask, buttons, version }) {
  const reply = (status, id, result) => ({ status, body: { jsonrpc: '2.0', id, result } });
  const error = (status, id, code, message, data) => ({ status, body: { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } } });
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(400, null, -32600, 'Invalid request');
  const { id, method } = msg;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  if (id === undefined) return { status: 202 };   // a notification (initialized, cancelled): nothing to answer
  const info = { name: 'soranix', title: 'Soranix', version: version || '' };

  // the old way in: initialize, once (nothing to remember: every request after it is answered alone)
  if (method === 'initialize') {
    const v = LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0];
    return reply(200, id, { protocolVersion: v, capabilities: { tools: {} }, serverInfo: info, instructions: INSTRUCTIONS });
  }
  const asked = headers['mcp-protocol-version'];
  // (no version at all: an old client, which the spec says to take as 2025-03-26)
  if (asked && !MODERN.includes(asked) && !LEGACY.includes(asked)) {
    return error(400, id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: asked });
  }
  const modern = MODERN.includes(asked);
  if (modern) {
    const meta = params._meta && typeof params._meta === 'object' ? params._meta : {};
    const nameNeeded = method === 'tools/call';
    if (headers['mcp-method'] !== method || meta[META + 'protocolVersion'] !== asked
      || (nameNeeded && headerValue(headers['mcp-name']) !== params.name)) {
      return error(400, id, -32020, 'Header mismatch');
    }
  }
  const done = result => reply(200, id, modern ? { resultType: 'complete', ...result } : result);

  if (method === 'ping') return done({});
  if (method === 'server/discover') {
    return done({
      supportedVersions: [...MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: INSTRUCTIONS,
      ttlMs: 3600000, cacheScope: 'private', _meta: { [META + 'serverInfo']: info },
    });
  }
  if (method === 'tools/list') return done({ tools: tools(buttons), ...(modern ? { ttlMs: 3600000, cacheScope: 'private' } : {}) });
  if (method === 'tools/call') {
    const result = await callTool(params.name, params.arguments, ask, buttons);
    return result ? done(result) : error(200, id, -32602, `Unknown tool: ${params.name}`);
  }
  // (an old client takes a 404 as "your session is gone" and starts again: 200 for it)
  return error(modern ? 404 : 200, id, -32601, `Method not found: ${method}`);
}

/* Settings > Local API > MCP: what to paste, for the agents most people use. Each one holds the
   token. (One line where the agent takes the header on its command line; else its config.) */
const SETUPS = {
  claude: (url, auth) => `claude mcp add --transport http soranix ${url} --header "Authorization: ${auth}"`,
  copilot: (url, auth) => `copilot mcp add --transport http --header "Authorization: ${auth}" soranix ${url}`,
  gemini: (url, auth) => `gemini mcp add --scope user --transport http --header "Authorization: ${auth}" soranix ${url}`,
  // ~/.codex/config.toml
  codex: (url, auth) => `[mcp_servers.soranix]\nurl = "${url}"\nhttp_headers = { "Authorization" = "${auth}" }\n`,
  // one entry, for "servers" (VS Code) or "mcpServers" (Cursor and most others)
  json: (url, auth) => `"soranix": {\n  "type": "http",\n  "url": "${url}",\n  "headers": { "Authorization": "${auth}" }\n}`,
};
const setup = (client, url, token) => (Object.hasOwn(SETUPS, client) && token ? SETUPS[client](url, `Bearer ${token}`) : '');

module.exports = { answer, setup, SETUPS, MODERN, LEGACY };
