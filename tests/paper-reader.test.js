import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { visit } from 'unist-util-visit';
import { paperBlock, paperLink, parsePaper, paperTextRule, remarkPaperRefs } from '../src/host/paper-ref.js';
import { paperAccess } from '../src/client/paper-access.js';
import { reportMath } from '../src/client/report-math.js';
import { registerPaperReader } from '../src/client/paper-reader.js';

const hash = '86edbaa24831badfa0a8b04bb410141e2ee4182b6d0014493fe262a7a331c20b';
const paper = { id: 128, title: '虚构研究 [A] \n```', status: 'approved', pdf: { sha256: hash } };
const block = paperBlock(paper, 'aecpt-paper');
const ref = { id: '128', hash, title: '虚构研究 [A]' };

test('generated blocks carry the exact version and no embedded fence or private fields', () => {
  assert.equal(block, '[文献 128 · 《虚构研究 \\[A\\]》](#aecpt-paper-128@' + hash + ')');
  assert.equal(paperBlock({ ...paper, status: 'pending' }, 'aecpt-paper'), '');
  for (const input of ['0', '012', '-3', '../4', '23@x', '5/7', '2\n3', '1'.repeat(11), '4 test ```']) assert.equal(parsePaper(input), null);
  assert.equal(paperLink('https://example.org/#aecpt-paper-1'), null);
  assert.equal(paperLink('#aecpt-paper-2/../../../'), null);
});

test('user bubble rules respect offsets, role and complete fenced references', () => {
  const text = '附文献\n' + block + '\n\n' + block;
  const rule = paperTextRule('aecpt-paper');
  const first = rule.match(text, 0);
  assert.deepEqual(first.data, ref);
  assert.equal(text.slice(first.start, first.end), block);
  assert.equal(rule.match(text, first.end).end, text.length);
  assert.equal(rule.match(text, text.length), undefined);
  assert.equal(rule.match(block.slice(0, -1), 0), undefined);
  assert.deepEqual(paperTextRule('aecpt-student-paper').match(text, 0).data, ref);
  const chat = paperBlock(paper, 'aecpt-paper', 'chat');
  assert.equal(paperTextRule('aecpt-student-paper').match(chat, 0), undefined);
  assert.deepEqual(rule.match(chat, 0).data, ref);
});

test('older Markdown without AeCpt extensions displays a single readable label and no digest', () => {
  const md = unified().use(remarkParse).use(reportMath.remarkPlugins).use(remarkRehype).use(reportMath.rehypePlugins);
  const tree = md.runSync(md.parse(block), block);
  const visible = [];
  visit(tree, { type: 'text' }, node => visible.push(node.value));
  assert.equal(visible.join(''), '文献 128 · 《虚构研究 [A]》');
  for (const lang of ['aecpt-paper', 'aecpt-student-paper']) {
    const chat = paperBlock(paper, lang, 'chat');
    const tree = md.runSync(md.parse(chat), chat);
    visit(tree, { type: 'text' }, node => assert.equal(node.value.trim(), '文献 128 · 《虚构研究 [A]》'));
  }
});

test('actual Markdown and sanitization keep two roles and a legacy citation but skip code and unrelated links', () => {
  const md = unified().use(remarkParse).use(reportMath.remarkPlugins).use(remarkPaperRefs).use(remarkRehype).use(reportMath.rehypePlugins);
  const source = [block, paperBlock(paper, 'aecpt-student-paper', 'chat'), '```aecpt-paper\n128@'+hash+' 旧引用\n```', '见 [文献 42]、[1] 和 `[文献 99]`。', '[[文献 9]](https://example.org)', '```js\n[文献 10]\n```'].join('\n\n');
  const tree = md.runSync(md.parse(source), source);
  const links = [];
  visit(tree, { type: 'element', tagName: 'a' }, node => links.push(node.properties.href));
  assert.deepEqual(links, [`#aecpt-paper-128@${hash}`, `#aecpt-paper-128@${hash}`, `#aecpt-paper-128@${hash}`, '#aecpt-paper-42', 'https://example.org']);
});

test('sidebar registration provides a role-specific renderer for both chat surfaces, without network access', () => {
  const entries = [], tabs = [], rules = [];
  const ctx = { inject(names, register) { register(ctx); }, effect(fn) { fn(); },
    slots: { inject(name, fn) { fn(); }, register(def) { entries.push(def); } },
    uiConversation: { userText: { register(rule) { rules.push(rule); } } },
    sidebarRight: { openContent() { assert.fail('no automatic opening'); } }, sidebarRightTabs: { register(tab) { tabs.push(tab); } } };
  registerPaperReader(ctx);
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].keepMounted, true);
  assert.equal(entries.find(s => s.name === 'sidebar.right.pane.tab').key, tabs[0].id);
  assert.equal(entries.find(s => s.name === 'conversation.chat.markdown.fence').key, rules[0].id);
  assert.equal(entries.find(s => s.name === 'conversation.user.text.node').key, rules[0].id);
});

function fixture({ role = 'student', record = paper, status = 200, active = 'A', file = '%PDF-1.7' } = {}) {
  const paths = [];
  const access = paperAccess(role, async (url, options) => {
    paths.push(url);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/status')) return Response.json({ bindingId: active, connected: !!active });
    assert.deepEqual(options.headers, role === 'student' ? { 'X-Aecpt-Client': '1', 'X-Aecpt-Binding': 'A' }
      : { 'X-AeCpt-Supervisor': '1', 'X-AeCpt-Supervisor-Binding': 'A' });
    if (url.includes('/pdf')) return new Response(file, { headers: { 'Content-Type': 'application/pdf' } });
    return Response.json(record, { status });
  });
  return { access, paths, read: (item = ref, signal = new AbortController().signal) => access.load(item, 'A', signal, () => {}) };
}

test('click path uses only the bound role proxy for the exact approved id and rechecks after loading', async () => {
  for (const role of ['student', 'supervisor']) {
    const { paths, read } = fixture({ role });
    const prefix = role === 'student' ? '/aecpt-api' : '/aecpt-supervisor-api';
    const path = prefix + '/library/papers/128/';
    assert.equal((await read()).type, 'application/pdf');
    assert.deepEqual(paths, [path, path + (role === 'student' ? 'pdf' : 'pdf/'), prefix + '/status']);
  }
});

test('unauthorized, missing, invalid and mismatched records never request PDF bytes', async () => {
  for (const options of [{ status: 404 }, { status: 403 }, { status: 409 }, { record: { ...paper, status: 'pending' } },
    { record: { ...paper, id: 4 } }, { record: { ...paper, pdf: { sha256: 'b'.repeat(64) } } }]) {
    const { paths, read } = fixture(options);
    await assert.rejects(read());
    assert.equal(paths.length, 1);
  }
  const { paths, read } = fixture();
  await assert.rejects(read({ id: '../1' }));
  assert.equal(paths.length, 0);
});

test('stale identity, abort and non-PDF content do not reach the viewer', async () => {
  await assert.rejects(fixture({ active: 'B' }).read(), /切换/);
  await assert.rejects(fixture({ active: '' }).read(), /连接/);
  await assert.rejects(fixture({ file: '<html></html>' }).read(), /PDF/);
  const { paths, read } = fixture();
  await assert.rejects(read(ref, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(paths.length, 1);
});
