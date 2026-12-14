// Run with the target installation's Node (Electron in Node mode for Desktop).
// Only DSH registries are mounted. No profile, network listener or real data.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const manifest = require('../package.json');
const pluginDir = path.resolve(__dirname, '..');

// Synthetic versions only exercise the manifest. Runtime checks use the selected installation.
const allowed = ['0.2.2-rc.5', '0.2.3-alpha.2', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0', '0.3.1', '0.4.0-alpha.1', '0.4.0', '1.0.0'];
const rejected = ['0.2.2-rc.4'];
const slots = [
  'sidebar.panellist',
  'main',
  'plugins.row.config',
  'conversation.session.header.utilities',
  'conversation.chat.markdown.fence',
  'conversation.user.text.node',
  'sidebar.right.pane.tab',
  'sidebar.right.pane.tab.title',
];

function trash(target) {
  if (!target) return;
  if (process.platform === 'darwin') {
    const result = spawnSync('/usr/bin/trash', ['--', target], { stdio: 'ignore' });
    assert.ok(result.status === 0 || !fs.existsSync(target), `无法移入废纸篓: ${target}`);
  } else {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function targetDeclares(targetDir, needle) {
  const base = path.resolve(targetDir, '..');
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/client|ui-|web-app|sidebar|conversation/.test(entry.name)) continue;
    const src = path.join(base, entry.name, 'src');
    if (!fs.existsSync(src)) continue;
    const stack = [src];
    while (stack.length) {
      const dir = stack.pop();
      for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, file.name);
        if (file.isDirectory()) stack.push(full);
        else if (/\.(ts|tsx)$/.test(file.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (text.includes(`'${needle}'`) || text.includes(`"${needle}"`) || text.includes(needle)) return true;
        }
      }
    }
  }
  return false;
}

function makeClientCtx(options = {}) {
  const log = { slots: [], types: [], locales: [], effects: 0 };
  const slotsService = {
    inject(name, callback) { return callback(); },
    register(meta, Component) { log.slots.push({ meta, Component }); return () => {}; },
  };
  const locale = {
    register(ns) { log.locales.push(ns); return () => {}; },
    bind() { return key => key; },
    subscribe() { return () => {}; },
    getSnapshot() { return { locale: 'zh' }; },
    getLocale() { return { locale: 'zh' }; },
  };
  const ctx = {
    slots: slotsService, locale,
    sessions: { scope() {} },
    layout: { selectPanel() {} },
    effect(fn) { log.effects++; const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
    provide(name, value) { ctx[name] = value; },
    get(name) { return ctx[name]; },
  };
  if (options.sidebar !== false) {
    ctx.sidebarRight = options.openContent === false
      ? { openTab() {}, mounted: { getSnapshot: () => ({}) } }
      : { openContent() {}, openTab() {}, mounted: { getSnapshot: () => ({}) } };
    ctx.sidebarRightTabs = { register(def) { log.types.push(def); return () => {}; } };
  }
  ctx.uiConversation = { userText: { register() { return () => {}; } } };
  ctx.inject = (deps, callback) => deps.every(dep => ctx[dep]) ? callback(ctx) : () => {};
  return { ctx, log };
}

async function loadClient() {
  const esbuild = require(path.join(pluginDir, 'node_modules/esbuild'));
  const tmpRoot = path.resolve(pluginDir, '.tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const outfile = path.join(tmpRoot, `client-student-${process.pid}.mjs`);
  await esbuild.build({
    entryPoints: [path.join(pluginDir, 'src/client/client.js')],
    outfile, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic',
    loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' },
    absWorkingDir: pluginDir, logLevel: 'silent',
  });
  try {
    return await import(pathToFileURL(outfile).href);
  } finally {
    trash(outfile);
  }
}

function fakeResponse() {
  const res = new EventEmitter();
  res.writeHead = status => { res.status = status; };
  res.end = body => { res.body = body; };
  return res;
}

async function check() {
  const dir = process.argv[2] || process.env.DSH_INSTALL_DIR;
  assert.ok(dir, '请提供目标 DSH 的 CLI 包目录或设置 DSH_INSTALL_DIR');
  const file = path.resolve(dir, 'package.json');
  if (!process.versions.electron && file.split(path.sep).includes('app.asar')) {
    assert.ok(process.env.DSH_NODE_EXECUTABLE, '桌面版请在 DSH 终端运行');
    const result = spawnSync(process.env.DSH_NODE_EXECUTABLE, [__filename, dir], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit', timeout: 30000,
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
    return;
  }
  const cli = require(file);
  assert.equal(cli.name, '@deepseek-ai/dsh');
  const fromHost = createRequire(file);
  const boot = fromHost('@deepseek-ai/dsh-app-boot');
  assert.equal(boot.getDshRuntimeVersion(), cli.version);
  assert.equal(boot.evaluatePluginCompatibility(manifest), undefined, `DSH ${cli.version} 拒绝加载`);
  for (const version of allowed) {
    assert.equal(boot.evaluatePluginCompatibility(manifest, {}, version), undefined, version);
  }
  for (const version of rejected) {
    assert.ok(boot.evaluatePluginCompatibility(manifest, {}, version), version);
  }
  for (const slot of slots) {
    assert.ok(targetDeclares(dir, slot), `DSH ${cli.version} 缺少插槽 ${slot}`);
  }
  assert.ok(targetDeclares(dir, 'sidebarRightTabs'), `DSH ${cli.version} 缺少 sidebarRightTabs`);

  const tmpRoot = path.resolve(pluginDir, '.tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const home = fs.mkdtempSync(path.join(tmpRoot, 'home-student-'));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const { Context } = fromHost('@deepseek-ai/cordis');
    const ctx = new Context();
    const mounts = [];
    async function mount(plugin, config) {
      const fiber = ctx.plugin(plugin, config);
      mounts.push(fiber);
      await fiber;
      return fiber;
    }
    const routes = [];
    const flows = [];
    const credentials = new Map();
    ctx.provide('systemPrompt', { tools: () => () => {} });
    ctx.provide('connection', { admit: () => ({ rejection: 401 }) });
    ctx.provide('webServer', {
      register(route) {
        routes.push(route);
        return () => { const index = routes.indexOf(route); if (index >= 0) routes.splice(index, 1); };
      },
    });
    ctx.provide('authorization', {
      registerFlow(flow) {
        flows.push(flow);
        return () => { const index = flows.indexOf(flow); if (index >= 0) flows.splice(index, 1); };
      },
    });
    ctx.provide('credentials', {
      async readRecord(key) { return credentials.get(key); },
      async modifyRecord(key, mutate) {
        const next = await mutate(credentials.get(key));
        if (next !== undefined) credentials.set(key, next);
        return next ?? credentials.get(key);
      },
      async deleteRecord(key) { credentials.delete(key); },
      async describeRecord(key) { return { configured: credentials.has(key), kind: credentials.get(key)?.kind, writable: true }; },
      async listRecords() { return [...credentials.keys()].map(key => ({ key, kind: credentials.get(key)?.kind })); },
    });
    ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'test', model: 'test' }) });
    await mount(fromHost('@deepseek-ai/dsh-tools').default);
    await mount(fromHost('@deepseek-ai/dsh-skill').default);
    const tools = ctx.get('tools');
    const registered = new Map();
    const register = tools.register;
    tools.register = function (tool, ...args) {
      const dispose = register.call(this, tool, ...args);
      registered.set(tool.name, tool);
      return dispose;
    };
    const hostFiber = await mount(await import(pathToFileURL(path.join(pluginDir, 'src/host/index.js')).href), {});
    assert.deepEqual([...registered.keys()], ['aecpt']);
    const tool = registered.get('aecpt');
    assert.equal(routes.length, 1);
    assert.equal(routes[0].kind, 'prefix');
    assert.equal(routes[0].path, '/aecpt-api');
    assert.equal(routes[0].auth, 'required');
    assert.equal(flows.length, 1);
    assert.equal(flows[0].key, 'dsh-aecpt/default');
    const skill = await ctx.get('skills').get('aecpt');
    assert.ok(skill?.content?.includes('aecpt'));

    const exec = { agent: { id: 'compat-session' }, signal: AbortSignal.timeout(3000) };
    const found = await tool.execute({ action: 'find' }, exec);
    assert.ok(found.operations.some(item => item.name === 'aecpt_me'));
    assert.ok(found.operations.some(item => item.name === 'aecpt_authorize'));
    await assert.rejects(tool.execute({ action: 'call', name: 'aecpt_me', arguments: {} }, exec), /尚未连接 aecpt 服务器/);

    const denied = fakeResponse();
    await routes[0].handler({ method: 'GET', url: '/aecpt-api/status', headers: {} }, denied);
    assert.equal(denied.status, 403);
    const status = fakeResponse();
    await routes[0].handler({ method: 'GET', url: '/aecpt-api/status', headers: { 'x-aecpt-client': '1' } }, status);
    assert.equal(status.status, 200);
    assert.equal(JSON.parse(status.body).connected, false);

    await hostFiber.dispose();
    mounts.pop();
    assert.equal(routes.length, 0);
    assert.equal(flows.length, 0);
    const remounted = ctx.plugin(await import(pathToFileURL(path.join(pluginDir, 'src/host/index.js')).href), {});
    await remounted;
    assert.equal(routes.length, 1);
    assert.equal(flows.length, 1);
    assert.ok(await ctx.get('skills').get('aecpt'));
    await remounted.dispose();
    assert.equal(routes.length, 0);
    assert.equal(flows.length, 0);
    for (const fiber of mounts.reverse()) await fiber.dispose();
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    trash(home);
  }

  const client = await loadClient();
  const full = makeClientCtx();
  client.apply(full.ctx);
  const slotNames = full.log.slots.map(item => item.meta.name);
  for (const slot of slots) assert.ok(slotNames.includes(slot), slot);
  assert.ok(full.log.slots.some(item => item.meta.name === 'sidebar.panellist' && item.meta.id === 'aecpt'));
  assert.ok(full.log.slots.some(item => item.meta.name === 'main' && item.meta.key === 'aecpt'));
  assert.ok(full.log.slots.some(item => item.meta.name === 'plugins.row.config' && item.meta.key === 'dsh-aecpt#dsh-aecpt'));
  assert.ok(full.log.slots.some(item => item.meta.name === 'conversation.session.header.utilities' && item.meta.id === 'aecpt-workbench'));
  assert.deepEqual(full.log.types.map(item => item.id).sort(), ['aecpt-library', 'aecpt-student-reader']);

  const bare = makeClientCtx({ sidebar: false });
  assert.doesNotThrow(() => client.apply(bare.ctx));
  assert.deepEqual(bare.log.types, []);
  for (const slot of ['sidebar.panellist', 'main', 'plugins.row.config', 'conversation.session.header.utilities', 'conversation.chat.markdown.fence', 'conversation.user.text.node']) {
    assert.ok(bare.log.slots.some(item => item.meta.name === slot), slot);
  }

  const noReader = makeClientCtx({ openContent: false });
  assert.doesNotThrow(() => client.apply(noReader.ctx));
  assert.deepEqual(noReader.log.types.map(item => item.id), ['aecpt-library']);
  assert.ok(noReader.log.slots.some(item => item.meta.name === 'sidebar.right.pane.tab' && item.meta.key === 'aecpt-library'));
  assert.ok(!noReader.log.slots.some(item => item.meta.key === 'aecpt-student-reader'));

  console.log(`DSH ${cli.version} 学生端通过版本、工具、技能、只读/拒绝、卸载、隔离存储与客户端降级检查`);
}

const timeout = setTimeout(() => { console.error('DSH 兼容性检查超时'); process.exit(1); }, 30000);
check().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(timeout));
