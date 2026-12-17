import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { apply } from '../src/host/index.js';
import {
  bearerHeaders, currentDshVersion, detectDshVersion, setHostVersionSource,
  PLUGIN_VERSION, validSemver,
} from '../src/host/server-headers.js';

async function listen(handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('detectDshVersion reads the Host web boot release identity', () => {
  const ctx = { get: name => name === 'clientModules' ? { graph: () => ({ release: { version: '0.3.0-rc.3' } }) } : undefined };
  assert.equal(detectDshVersion(ctx, { DSH_CLIENT_VERSION: '0.2.3-alpha.2' }), '0.3.0-rc.3');
});

test('detectDshVersion falls back to the Desktop build environment', () => {
  assert.equal(detectDshVersion({ get: () => undefined }, { DSH_CLIENT_VERSION: '0.3.0-rc.3' }), '0.3.0-rc.3');
  assert.equal(detectDshVersion({ get: () => ({ graph: () => ({ release: { version: 'latest' } }) }) }, { DSH_CLIENT_VERSION: '0.3.0-rc.3' }), '0.3.0-rc.3');
  assert.equal(detectDshVersion({ get: () => undefined }, { DSH_CLIENT_VERSION: 'not-a-version' }), null);
});

test('validSemver matches the server version contract', () => {
  for (const version of ['0.3.0', '0.3.0-rc.3', '1.0.0-beta.1', '1.0.0+build.5']) {
    assert.equal(validSemver(version), true, version);
  }
  for (const version of ['', 'v0.3.0', '0.3', '01.2.3', '0.3.0 ', '0.3.0\n', 'latest', null, 3]) {
    assert.equal(validSemver(version), false, String(version));
  }
});

test('bearerHeaders omits the DSH header when the host version is unknown', () => {
  setHostVersionSource(() => null);
  assert.equal(currentDshVersion(), null);
  assert.deepEqual(bearerHeaders('tok'), {
    Authorization: 'Bearer tok',
    'X-Aecpt-Student-Plugin-Version': PLUGIN_VERSION,
  });
  setHostVersionSource(() => '0.3.0-rc.3');
  assert.deepEqual(bearerHeaders('tok'), {
    Authorization: 'Bearer tok',
    'X-Aecpt-Student-Plugin-Version': PLUGIN_VERSION,
    'X-Aecpt-Student-DSH-Version': '0.3.0-rc.3',
  });
  setHostVersionSource(null);
});

test('authenticated Host calls report both the plugin and DSH versions', async t => {
  let upstreamHeaders;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.url === '/api/v1/me/') upstreamHeaders = req.headers;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ username: 'demo_student_host_version', is_student: true }));
  });
  t.after(() => upstream.close());
  const records = new Map([
    ['dsh-aecpt/default', { payload: { token: '{{SECRET_version_token}}', username: 'demo_student_host_version', serverUrl: `http://127.0.0.1:${upstream.address().port}` } }],
  ]);
  let route;
  const disposers = [];
  await apply({
    get(name) {
      if (name === 'webServer') return { register(r) { route = r; } };
      if (name === 'clientModules') return { graph: () => ({ release: { version: '0.3.0-rc.3' } }) };
      return undefined;
    },
    credentials: {
      async readRecord(key) { return records.get(key); },
      async deleteRecord(key) { records.delete(key); },
    },
    effect(fn) { disposers.push(fn()); },
    tools: { register() {} },
  }, {});
  t.after(() => { for (const dispose of disposers) dispose?.(); });
  const host = await listen(route.handler);
  t.after(() => host.close());
  const base = `http://127.0.0.1:${host.address().port}/aecpt-api`;

  const { bindingId } = await (await fetch(base + '/status', { headers: { 'X-Aecpt-Client': '1' } })).json();
  const headers = { 'X-Aecpt-Client': '1', 'X-Aecpt-Binding': bindingId };
  const connection = await fetch(base + '/connection/', { headers });
  assert.equal(connection.status, 200);
  assert.equal(upstreamHeaders['x-aecpt-student-plugin-version'], PLUGIN_VERSION);
  assert.equal(upstreamHeaders['x-aecpt-student-dsh-version'], '0.3.0-rc.3');
});
