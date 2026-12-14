import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { join } from 'node:path';
import test, { after, mock } from 'node:test';

const tmp = join(import.meta.dirname, '..', '.tmp');
mkdirSync(tmp, { recursive: true });
const testHome = mkdtempSync(join(tmp, 'plugin-update-'));
after(() => rmSync(testHome, { recursive: true, force: true }));
const mockHome = mock.method(os, 'homedir', () => testHome);
syncBuiltinESMExports();
const { apply } = await import('../src/host/index.js');
const { PLUGIN_NAME, PLUGIN_VERSION } = await import('../src/host/server-headers.js');
const { recommendedTarget } = await import('../src/host/plugin-update.js');
mockHome.mock.restore();
syncBuiltinESMExports();

async function listen(handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

/** Contract-faithful fake of the DSH `pluginManager` service (fictional data;
 * no registry traffic and no real installation ever happens here). */
function fakeManager({ list, listError, updateResult, updateError, onUpdate }) {
  const calls = { listVersions: [], updateBundle: [] };
  return {
    calls,
    async listVersions(name, options, signal) {
      calls.listVersions.push({ name, options, signal });
      if (listError) throw listError;
      return list;
    },
    async updateBundle(name, version, options) {
      calls.updateBundle.push({ name, version, options });
      if (onUpdate) return onUpdate(name, version);
      if (updateError) throw updateError;
      return updateResult;
    },
  };
}

const version = (v, extra = {}) => ({
  version: v, publishedAt: '2026-12-01T00:00:00Z', tags: ['latest'],
  prerelease: false, bundle: true, ...extra,
});
const listed = (versions, installed = PLUGIN_VERSION) => ({
  status: 'listed', installed, registry: 'https://registry.npmjs.org/', attempts: [], omitted: 0, versions,
});
const refused = (problem, reason = 'fictional reason') => ({ status: 'refused', problem, reason, attempts: [] });
const applied = (to, application = 'applied') => ({
  from: PLUGIN_VERSION, to, step: 'install',
  result: { changed: true, application, stage: 'install', target: `${PLUGIN_NAME}@${to}` },
});

/** Boot the Host with a given plugin manager (or none) and expose its proxy. */
async function start(t, manager) {
  let route;
  const disposers = [];
  await apply({
    credentials: {
      async readRecord() { return null; },
      async modifyRecord() {},
      async deleteRecord() {},
    },
    get: name => {
      if (name === 'webServer') return { register(r) { route = r; } };
      if (name === 'pluginManager') return manager ?? undefined;
      return undefined;
    },
    effect(fn) { disposers.push(fn()); },
    tools: { register() {} },
  }, {});
  t.after(() => { for (const dispose of disposers) dispose?.(); });
  const proxy = await listen(route.handler);
  t.after(() => proxy.close());
  const base = `http://127.0.0.1:${proxy.address().port}/aecpt-api`;
  const call = (path, { method = 'GET', body, client = true } = {}) => fetch(base + path, {
    method,
    headers: {
      ...(client ? { 'X-Aecpt-Client': '1' } : {}),
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { call };
}

test('local library status never needs an account and retries cannot target other bundles', async t => {
  const writes = [];
  const { call } = await start(t, {
    listBundles: () => [], listPlugins: () => [],
    inspect: () => ({ status: 'accepted', kind: 'registry', name: 'dsh-aecpt-library', version: '0.1.0', bundle: true }),
    installBundle(spec) { writes.push(spec); return { application: 'applied' }; },
  });
  assert.equal((await call('/library-dependency/retry', { method: 'POST', client: false })).status, 403);
  assert.deepEqual(await (await call('/library-dependency')).json(), { state: 'idle' });
  assert.deepEqual(writes, []);
  await call('/library-dependency/retry', { method: 'POST', body: { name: 'other', version: '9.9.9' } });
  assert.deepEqual(await (await call('/library-dependency')).json(), { state: 'ready', version: '0.1.0' });
  assert.deepEqual(writes, ['dsh-aecpt-library@0.1.0']);
});

test('version check offers the newest stable compatible version from the native plugin manager', async t => {
  const manager = fakeManager({ list: listed([version('0.5.0'), version('0.4.1'), version('0.4.0')]) });
  const { call } = await start(t, manager);
  const res = await call('/plugin-version');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.package, PLUGIN_NAME);
  assert.equal(data.current, PLUGIN_VERSION);
  assert.equal(data.status, 'listed');
  assert.equal(data.installed, PLUGIN_VERSION);
  assert.equal(data.updateAvailable, true);
  assert.equal(data.target, '0.5.0');
  assert.deepEqual(data.versions.map(v => v.version), ['0.5.0', '0.4.1', '0.4.0']);
  assert.equal(data.versions[0].prerelease, false);
  assert.equal(manager.calls.listVersions.length, 1);
  assert.equal(manager.calls.listVersions[0].name, PLUGIN_NAME);
  // A read-only check never installs anything.
  assert.deepEqual(manager.calls.updateBundle, []);
});

test('prerelease, deprecated, incompatible and non-bundle versions never become the update target', async t => {
  const manager = fakeManager({
    list: listed([
      version('0.6.0-beta.1', { prerelease: true }),
      version('0.5.0', { deprecated: '请使用 0.5.1' }),
      version('0.4.9', { incompatible: { name: PLUGIN_NAME, version: '0.4.9', runtimeVersion: '0.2.2-rc.5', requirements: {} } }),
      version('0.4.8', { bundle: false }),
      version('0.4.0'),
    ]),
  });
  const { call } = await start(t, manager);
  const data = await (await call('/plugin-version')).json();
  assert.equal(data.updateAvailable, true);
  assert.equal(data.target, '0.4.0');
  assert.equal(data.versions[0].prerelease, true);
  assert.equal(data.versions[1].deprecated, '请使用 0.5.1');
  assert.equal(data.versions[2].incompatible, true);

  // Prerelease-only offerings stay quiet: students are on the stable channel.
  const prereleaseOnly = fakeManager({ list: listed([version('0.6.0-beta.1', { prerelease: true })]) });
  const second = await start(t, prereleaseOnly);
  const quiet = await (await second.call('/plugin-version')).json();
  assert.equal(quiet.updateAvailable, false);
  assert.equal(quiet.target, null);
  assert.equal(recommendedTarget(listed([version('0.6.0-beta.1', { prerelease: true })])), null);
});

test('linked/path installs (refused not-updatable), network failures and older DSH stay quiet', async t => {
  const linked = fakeManager({ list: refused('not-updatable', 'path installs are not updatable') });
  const { call } = await start(t, linked);
  const data = await (await call('/plugin-version')).json();
  assert.equal(data.status, 'refused');
  assert.equal(data.problem, 'not-updatable');
  assert.equal(data.updateAvailable, false);
  assert.match(data.reason, /本地链接安装/);
  assert.match(data.reason, /[\u4e00-\u9fff]/);

  const offline = fakeManager({ list: refused('network') });
  const second = await start(t, offline);
  const network = await (await second.call('/plugin-version')).json();
  assert.equal(network.updateAvailable, false);
  assert.match(network.reason, /无法连接插件注册表/);

  // No pluginManager service at all (older DSH): supported false, no throw.
  const third = await start(t, null);
  const unavailable = await (await third.call('/plugin-version')).json();
  assert.equal(unavailable.supported, false);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.updateAvailable, false);

  // A thrown lookup also answers quietly instead of blocking the workbench.
  const broken = fakeManager({ listError: new Error('registry exploded') });
  const fourth = await start(t, broken);
  const errored = await (await fourth.call('/plugin-version')).json();
  assert.equal(errored.status, 'error');
  assert.equal(errored.updateAvailable, false);
});

test('an empty newer-version list means no reminder', async t => {
  const manager = fakeManager({ list: listed([]) });
  const { call } = await start(t, manager);
  const data = await (await call('/plugin-version')).json();
  assert.equal(data.status, 'listed');
  assert.equal(data.updateAvailable, false);
  assert.equal(data.target, null);
  assert.deepEqual(data.versions, []);
});

test('explicit update runs updateBundle once for the confirmed target and reports applied/restart outcomes', async t => {
  const manager = fakeManager({ list: listed([version('0.4.0')]), updateResult: applied('0.4.0') });
  const { call } = await start(t, manager);
  const res = await call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.from, PLUGIN_VERSION);
  assert.equal(data.to, '0.4.0');
  assert.equal(data.application, 'applied');
  assert.equal(data.restartRequired, false);
  assert.deepEqual(manager.calls.updateBundle, [{ name: PLUGIN_NAME, version: '0.4.0', options: undefined }]);

  const restart = fakeManager({ list: listed([version('0.4.0')]), updateResult: applied('0.4.0', 'restart-required') });
  const second = await start(t, restart);
  const restartData = await (await second.call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } })).json();
  assert.equal(restartData.ok, true);
  assert.equal(restartData.restartRequired, true);
});

test('failed or thrown updates answer 502 with Chinese detail, diagnostics and restore state', async t => {
  const manager = fakeManager({
    list: listed([version('0.4.0')]),
    updateResult: {
      from: PLUGIN_VERSION, to: '0.4.0', step: 'install',
      result: { changed: false, application: 'failed', stage: 'install', target: `${PLUGIN_NAME}@0.4.0`, error: { code: 'operation-error', diagnostic: 'pnpm exit 1' } },
      restore: { changed: true, application: 'applied', stage: 'install', target: `${PLUGIN_NAME}@${PLUGIN_VERSION}` },
    },
  });
  const { call } = await start(t, manager);
  const res = await call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  assert.equal(res.status, 502);
  const data = await res.json();
  assert.equal(data.error.code, 'plugin_update_failed');
  assert.match(data.error.detail, /[\u4e00-\u9fff]/);
  assert.equal(data.error.application, 'failed');
  assert.equal(data.error.diagnostic, 'pnpm exit 1');
  assert.equal(data.error.restored, 'applied');

  const thrown = fakeManager({ list: listed([version('0.4.0')]), updateError: new Error('disk full') });
  const second = await start(t, thrown);
  const thrownRes = await second.call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  assert.equal(thrownRes.status, 502);
  assert.match((await thrownRes.json()).error.detail, /disk full/);
});

test('invalid, stale, prerelease or unlisted versions never reach updateBundle', async t => {
  const manager = fakeManager({
    list: listed([version('0.5.0-beta.1', { prerelease: true }), version('0.4.0')]),
    updateResult: applied('0.4.0'),
  });
  const { call } = await start(t, manager);
  for (const body of [{}, { version: '' }, { version: 300 }, { version: '9.9.9' }, { version: PLUGIN_VERSION }, { version: '0.5.0-beta.1' }]) {
    const res = await call('/plugin-update', { method: 'POST', body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error.code, 'invalid_plugin_version');
  }
  assert.deepEqual(manager.calls.updateBundle, []);

  // A refused lookup blocks the update with 409 instead of installing blind.
  const linked = fakeManager({ list: refused('not-updatable') });
  const second = await start(t, linked);
  const refusedRes = await second.call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  assert.equal(refusedRes.status, 409);
  assert.equal((await refusedRes.json()).error.code, 'plugin_not_updatable');
  assert.deepEqual(linked.calls.updateBundle, []);
});

test('update routes need the panel marker, work without a server connection, and refuse concurrent updates', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const manager = fakeManager({
    list: listed([version('0.4.0')]),
    onUpdate: async () => { await gate; return applied('0.4.0'); },
  });
  const { call } = await start(t, manager);
  // No credential record exists in this Host: the routes still answer.
  assert.equal((await call('/plugin-version')).status, 200);
  assert.equal((await call('/plugin-version', { client: false })).status, 403);
  assert.equal((await call('/plugin-update', { method: 'POST', body: { version: '0.4.0' }, client: false })).status, 403);

  const first = call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  // Let the first update enter updateBundle before the second one arrives.
  await new Promise(resolve => setTimeout(resolve, 30));
  const second = await call('/plugin-update', { method: 'POST', body: { version: '0.4.0' } });
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error.code, 'update_in_flight');
  release();
  const firstRes = await first;
  assert.equal(firstRes.status, 200);
  assert.equal(manager.calls.updateBundle.length, 1);
});
