// mcp-main.js (the local API as an MCP server, POST /mcp): both eras of clients, the tools, and the
// same door as the API. The player is a stand-in; the server is a real one on this computer.
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

const { createApi } = require('../api-main.js');
const { setup } = require('../mcp-main.js');

const TOKEN = 'a'.repeat(64);
const NOW = '2026-07-28';
const META = 'io.modelcontextprotocol/';

function post(srv, msg, { headers = {}, token = TOKEN, method = 'POST', raw } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: srv.address().port, method, path: '/mcp',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    }, res => {
      let s = ''; res.on('data', d => (s += d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: s ? JSON.parse(s) : undefined }));
    });
    req.on('error', reject); req.end(raw ?? (msg === undefined ? undefined : JSON.stringify(msg)));
  });
}
// a request the 2026-07-28 way: its version in the headers and in _meta
function modern(srv, id, method, params = {}, headers = {}) {
  return post(srv, { jsonrpc: '2.0', id, method, params: { ...params, _meta: { [META + 'protocolVersion']: NOW, [META + 'clientCapabilities']: {}, [META + 'clientInfo']: { name: 'test', version: '1' } } } }, {
    headers: { 'MCP-Protocol-Version': NOW, 'Mcp-Method': method, ...(method === 'tools/call' ? { 'Mcp-Name': params.name } : {}), ...headers },
  });
}
const legacy = (srv, id, method, params, version = '2025-11-25') => post(srv, { jsonrpc: '2.0', id, method, params }, { headers: version ? { 'MCP-Protocol-Version': version } : {} });

async function server(t, answer = () => ({})) {
  const asked = [];
  const srv = await createApi({ port: 0, version: '1.2.3', token: () => TOKEN, ask: async (...a) => { asked.push(a); return answer(...a); } });
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  return { srv, asked };
}

test('the same door as the API: the token, no web pages, POST only', async t => {
  const { srv, asked } = await server(t);
  assert.equal((await modern(srv, 1, 'server/discover', {}, { Authorization: '' })).status, 401);
  assert.equal((await post(srv, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: '' })).status, 401);
  assert.equal((await modern(srv, 1, 'server/discover', {}, { Origin: 'https://evil.test' })).status, 403);
  assert.equal((await post(srv, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { headers: { Host: 'evil.test:' + srv.address().port } })).status, 403);
  for (const method of ['GET', 'DELETE']) {
    const r = await post(srv, undefined, { method });
    assert.equal(r.status, 405); assert.equal(r.headers.allow, 'POST');
  }
  assert.deepEqual(asked, []);
});

test('2026-07-28: server/discover says who we are, with no handshake', async t => {
  const { srv } = await server(t);
  const r = await modern(srv, 'd1', 'server/discover');
  assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(r.body.id, 'd1');
  const res = r.body.result;
  assert.equal(res.resultType, 'complete');
  assert.ok(res.supportedVersions.includes(NOW) && res.supportedVersions.includes('2025-11-25'));
  assert.deepEqual(res.capabilities, { tools: {} });
  assert.deepEqual(res._meta[META + 'serverInfo'], { name: 'soranix', title: 'Soranix', version: '1.2.3' });
  assert.equal(typeof res.ttlMs, 'number'); assert.equal(res.cacheScope, 'private');
});

test('2026-07-28: headers that don\'t match the request are refused, and the player isn\'t asked', async t => {
  const { srv, asked } = await server(t);
  const status = { name: 'get_status', arguments: {} };
  for (const [why, r] of [
    ['Mcp-Method missing', await modern(srv, 1, 'tools/list', {}, { 'Mcp-Method': '' })],
    ['Mcp-Method differs', await modern(srv, 1, 'tools/list', {}, { 'Mcp-Method': 'tools/call' })],
    ['Mcp-Name differs', await modern(srv, 1, 'tools/call', status, { 'Mcp-Name': 'control' })],
    ['Mcp-Name missing', await modern(srv, 1, 'tools/call', status, { 'Mcp-Name': '' })],
    ['_meta says another version', await post(srv, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { [META + 'protocolVersion']: '2025-11-25' } } }, { headers: { 'MCP-Protocol-Version': NOW, 'Mcp-Method': 'tools/list' } })],
  ]) {
    assert.equal(r.status, 400, why); assert.equal(r.body.error.code, -32020, why);
  }
  assert.deepEqual(asked, []);
  // (a name that isn't plain ASCII comes in base64)
  const r = await modern(srv, 2, 'tools/call', status, { 'Mcp-Name': '=?base64?' + Buffer.from('get_status').toString('base64') + '?=' });
  assert.equal(r.status, 200); assert.equal(r.body.result.isError, undefined);
});

test('a version we don\'t speak: refused, with the ones we do', async t => {
  const { srv } = await server(t);
  const r = await post(srv, { jsonrpc: '2.0', id: 7, method: 'tools/list' }, { headers: { 'MCP-Protocol-Version': '2030-01-01', 'Mcp-Method': 'tools/list' } });
  assert.equal(r.status, 400); assert.equal(r.body.id, 7);
  assert.equal(r.body.error.code, -32022);
  assert.equal(r.body.error.data.requested, '2030-01-01');
  assert.ok(r.body.error.data.supported.includes(NOW));
});

test('older clients: initialize, then the same tools without a session', async t => {
  const { srv, asked } = await server(t, () => ({ status: { state: 'paused' } }));
  const init = await legacy(srv, 0, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } }, null);
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, '2025-06-18', 'its own version, when we speak it');
  assert.deepEqual(init.body.result.serverInfo, { name: 'soranix', title: 'Soranix', version: '1.2.3' });
  assert.deepEqual(init.body.result.capabilities, { tools: {} });
  assert.equal(init.headers['mcp-session-id'], undefined);
  const older = await legacy(srv, 0, 'initialize', { protocolVersion: '2024-11-05' }, null);
  assert.equal(older.body.result.protocolVersion, '2025-11-25', 'else our latest of that era');

  const note = await post(srv, { jsonrpc: '2.0', method: 'notifications/initialized' }, { headers: { 'MCP-Protocol-Version': '2025-06-18' } });
  assert.equal(note.status, 202); assert.equal(note.body, undefined);

  const list = await legacy(srv, 1, 'tools/list', {}, '2025-06-18');
  assert.deepEqual(list.body.result.tools.map(x => x.name), ['get_status', 'control', 'set_volume']);
  assert.equal(list.body.result.resultType, undefined, '(a 2026 field)');
  const call = await legacy(srv, 2, 'tools/call', { name: 'get_status', arguments: {} }, null);
  assert.deepEqual(call.body.result.structuredContent, { state: 'paused' });
  assert.deepEqual(asked, [['status', undefined]]);
  assert.equal((await legacy(srv, 3, 'ping', {})).body.result !== undefined, true);
});

test('the tools: each well described, with a schema an agent can follow', async t => {
  const { srv } = await server(t);
  const { tools } = (await modern(srv, 1, 'tools/list')).body.result;
  for (const x of tools) {
    assert.ok(x.description.length > 20, x.name);
    assert.equal(x.inputSchema.type, 'object'); assert.equal(x.inputSchema.additionalProperties, false);
    assert.equal(x.annotations.openWorldHint, false);
  }
  const [status, control, volume] = tools;
  assert.equal(status.annotations.readOnlyHint, true);
  assert.deepEqual(control.inputSchema.properties.button.enum, ['play', 'pause', 'toggle', 'stop', 'next', 'prev']);
  assert.equal(control.annotations.destructiveHint, false);
  assert.deepEqual(volume.inputSchema.properties.volume, { type: 'integer', minimum: 0, maximum: 100 });
  assert.equal(volume.annotations.idempotentHint, true);
});

test('get_status: the player\'s answer, as structured content and as text', async t => {
  const status = { state: 'playing', service: 'ytm', track: { title: 'Señorita', artists: ['A'] }, volume: 70 };
  const { srv } = await server(t, () => ({ status }));
  const r = (await modern(srv, 1, 'tools/call', { name: 'get_status', arguments: {} })).body.result;
  assert.equal(r.resultType, 'complete');
  assert.deepEqual(r.structuredContent, status);
  assert.deepEqual(JSON.parse(r.content[0].text), status);
});

test('control and set_volume press the player\'s buttons', async t => {
  const { srv, asked } = await server(t);
  for (const button of ['play', 'pause', 'toggle', 'stop', 'next', 'prev']) {
    const r = (await modern(srv, button, 'tools/call', { name: 'control', arguments: { button } })).body.result;
    assert.equal(r.isError, undefined); assert.match(r.content[0].text, new RegExp(button));
  }
  const v = (await modern(srv, 'v', 'tools/call', { name: 'set_volume', arguments: { volume: 40 } })).body.result;
  assert.equal(v.content[0].text, 'Volume set to 40.');
  assert.deepEqual(asked, [['play', undefined], ['pause', undefined], ['toggle', undefined], ['stop', undefined], ['next', undefined], ['prev', undefined], ['volume', 40]]);
});

test('wrong arguments: the tool says so, and the player isn\'t asked', async t => {
  const { srv, asked } = await server(t);
  for (const [name, args] of [['control', { button: 'eject' }], ['control', {}], ['control', undefined], ['set_volume', { volume: 101 }], ['set_volume', { volume: 4.5 }], ['set_volume', { volume: '40' }]]) {
    const r = (await modern(srv, 1, 'tools/call', { name, arguments: args })).body.result;
    assert.equal(r.isError, true, JSON.stringify([name, args]));
  }
  assert.deepEqual(asked, []);
  const unknown = await modern(srv, 2, 'tools/call', { name: 'eject', arguments: {} });
  assert.equal(unknown.body.error.code, -32602);
});

test('the player can\'t: the reason, for the agent to tell', async t => {
  for (const [error, words] of [['player_not_ready', /not ready/], ['nothing_to_play', /start a song/], ['timeout', /try again/i], ['page_not_ready', /try again/i], ['weird', /could not/]]) {
    const { srv } = await server(t, () => ({ error }));
    const r = (await modern(srv, 1, 'tools/call', { name: 'control', arguments: { button: 'next' } })).body.result;
    assert.equal(r.isError, true); assert.match(r.content[0].text, words, error);
  }
});

test('not JSON-RPC, or a method we don\'t have', async t => {
  const { srv } = await server(t);
  const bad = await post(srv, undefined, { raw: '{"jsonrpc":' });
  assert.equal(bad.status, 400); assert.equal(bad.body.error.code, -32700);
  for (const msg of [[{ jsonrpc: '2.0', id: 1, method: 'ping' }], { id: 1, method: 'ping' }, {}]) {
    const r = await post(srv, msg);
    assert.equal(r.status, 400, JSON.stringify(msg)); assert.equal(r.body.error.code, -32600);
  }
  assert.equal((await post(srv, undefined, { raw: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'x', params: { pad: 'x'.repeat(70000) } }) })).status, 413);
  const modernMissing = await modern(srv, 1, 'resources/list');
  assert.equal(modernMissing.status, 404); assert.equal(modernMissing.body.error.code, -32601);
  // (an older client takes a 404 for a lost session: it gets a 200 with the error)
  const legacyMissing = await legacy(srv, 1, 'resources/list', {});
  assert.equal(legacyMissing.status, 200); assert.equal(legacyMissing.body.error.code, -32601);
});

test('the setups: valid JSON and TOML, the address and the token where each agent reads them', () => {
  const url = 'http://127.0.0.1:8889/mcp';
  const json = JSON.parse('{' + setup('json', url, TOKEN) + '}').soranix;
  assert.deepEqual(json, { type: 'http', url, headers: { Authorization: 'Bearer ' + TOKEN } });
  assert.equal(setup('codex', url, TOKEN), `[mcp_servers.soranix]\nurl = "${url}"\nhttp_headers = { "Authorization" = "Bearer ${TOKEN}" }\n`);
  assert.match(setup('copilot', url, TOKEN), /^copilot mcp add --transport http --header "Authorization: Bearer a{64}" soranix http:\/\/127\.0\.0\.1:8889\/mcp$/);
  assert.match(setup('gemini', url, TOKEN), /^gemini mcp add --scope user --transport http --header "Authorization: Bearer a{64}" soranix http/);
  assert.equal(setup('claude', url, ''), '', 'no token: nothing');
});
