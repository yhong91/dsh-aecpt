import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import {
  citationAuthors, citationLinks, formatCitation, formatCitations, citationMessage,
  sendCitation, citeFailureMessage, resolveSelectedPapers, CITE_SELECTION_MAX,
} from '../src/host/citation.js';

// The Host entry computes HOME at import; keep it inside a fictional temp dir.
const tmp = join(import.meta.dirname, '..', '.tmp');
mkdirSync(tmp, { recursive: true });
const testHome = mkdtempSync(join(tmp, 'citation-'));
const mockHome = mock.method(os, 'homedir', () => testHome);
syncBuiltinESMExports();
const { apply } = await import('../src/host/index.js');
mockHome.mock.restore();
syncBuiltinESMExports();
test.after(() => rmSync(testHome, { recursive: true, force: true }));

// ---------------------------------------------------------------- fictional data
const PAPER_A = {
  id: 11, title: 'Computational Aesthetics & Interfaces', authors: ['Hua Li', 'Fang Wang'], year: 2026,
  venue: 'Fictional Conference', doi: '10.1145/3544548.3581000', arxiv_id: '',
  url: 'https://doi.org/10.1145/3544548.3581000', tags: ['美学'], status: 'approved',
};
const PAPER_B = {
  id: 12, title: 'Interfaces that feel right', authors: ['Ada Zhang', 'Bo Chen', 'Cui Deng', 'Ding Qi', 'Eve Fang'],
  year: 2025, venue: 'arXiv', doi: '', arxiv_id: '2611.01234', url: 'https://arxiv.org/abs/2611.01234', status: 'approved',
};
const PAPER_C = {
  id: 13, title: 'A bare link paper', authors: [], year: null, venue: '', doi: '', arxiv_id: '',
  url: 'https://example.org/paper', status: 'approved',
};

// ---------------------------------------------------------------- pure formatting
test('citationAuthors shortens long lists and keeps short ones intact', () => {
  assert.equal(citationAuthors(['Hua Li', 'Fang Wang']), 'Hua Li, Fang Wang');
  assert.equal(citationAuthors(PAPER_B.authors), 'Ada Zhang, Bo Chen, Cui Deng 等');
  assert.equal(citationAuthors([]), '');
  assert.equal(citationAuthors(null), '');
  assert.equal(citationAuthors(['  ', 'Hua Li']), 'Hua Li');
});

test('citationLinks deduplicates: DOI/arXiv win over a bare url', () => {
  assert.deepEqual(citationLinks(PAPER_A), [{ label: 'DOI', text: PAPER_A.doi, url: 'https://doi.org/' + PAPER_A.doi }]);
  assert.deepEqual(citationLinks(PAPER_B), [{ label: 'arXiv', text: '2611.01234', url: 'https://arxiv.org/abs/2611.01234' }]);
  assert.deepEqual(citationLinks(PAPER_C), [{ label: '链接', text: PAPER_C.url, url: PAPER_C.url }]);
  assert.deepEqual(citationLinks({ doi: '10.1/x', arxiv_id: '2611.00001', url: 'https://example.org' }), [
    { label: 'DOI', text: '10.1/x', url: 'https://doi.org/10.1/x' },
    { label: 'arXiv', text: '2611.00001', url: 'https://arxiv.org/abs/2611.00001' },
  ]);
  assert.deepEqual(citationLinks({ url: 'ftp://example.org' }), []);
});

test('formatCitation plain and markdown carry author/year/title/venue and links', () => {
  const plain = formatCitation(PAPER_A);
  assert.match(plain, /^Hua Li, Fang Wang \(2026\)\. Computational Aesthetics & Interfaces\. Fictional Conference\./);
  assert.match(plain, /DOI: 10\.1145\/3544548\.3581000（https:\/\/doi\.org\/10\.1145\/3544548\.3581000）/);
  assert.doesNotMatch(plain, /链接:/); // url deduped behind DOI
  const md = formatCitation(PAPER_A, 'markdown');
  assert.match(md, /\*\*Computational Aesthetics & Interfaces\*\*/);
  assert.match(md, /\[DOI\]\(https:\/\/doi\.org\/10\.1145\/3544548\.3581000\)/);
  assert.match(formatCitation(PAPER_B), /Ada Zhang, Bo Chen, Cui Deng 等 \(2025\)/);
  assert.match(formatCitation(PAPER_B), /arXiv: 2611\.01234（https:\/\/arxiv\.org\/abs\/2611\.01234）/);
  // Missing fields are omitted, never invented.
  assert.equal(formatCitation(PAPER_C), 'A bare link paper. 链接: https://example.org/paper（https://example.org/paper）');
  assert.equal(formatCitation({ title: 'Only a title' }), 'Only a title.');
  assert.equal(formatCitation(null), '');
  assert.equal(formatCitation({}), '（无标题）.');
});

test('formatCitations numbers multiples and citationMessage adds an honest header', () => {
  const one = formatCitations([PAPER_A]);
  assert.equal(one, formatCitation(PAPER_A));
  assert.doesNotMatch(one, /^\[1\]/);
  const many = formatCitations([PAPER_A, PAPER_B]);
  assert.match(many, /^\[1\] Hua Li/);
  assert.match(many, /\n\n\[2\] Ada Zhang/);
  assert.equal(formatCitations([]), '');
  assert.equal(citationMessage([]), '');
  assert.match(citationMessage([PAPER_A]), /^文献引用（来自 AeCpt 公用库）：\n\nHua Li/);
  assert.match(citationMessage([PAPER_A, PAPER_B]), /^文献引用（2 篇，来自 AeCpt 公用库）：\n\n\[1\]/);
});

// ---------------------------------------------------------------- send seam (no real chat)
const fakeSessions = (conversation, { scopeThrows = false } = {}) => ({
  scope(id) {
    if (scopeThrows) throw new Error('scope boom');
    return id === 's1' ? { get: name => (name === 'conversation' ? conversation : undefined) } : undefined;
  },
});

test('sendCitation sends verbatim through scope->conversation.send and reports success', async () => {
  const sent = [];
  const sessions = fakeSessions({ send: async text => { sent.push(text); } });
  const result = await sendCitation({ sessions, sessionId: 's1', text: '引用文本' });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(sent, ['引用文本']);
});

test('sendCitation failure paths never claim a send', async () => {
  const sent = [];
  const ok = { send: async text => { sent.push(text); } };
  assert.deepEqual(await sendCitation({ sessions: fakeSessions(ok), sessionId: '', text: 'x' }), { ok: false, reason: 'no_session' });
  assert.deepEqual(await sendCitation({ sessions: fakeSessions(ok), sessionId: 's1', text: '  ' }), { ok: false, reason: 'empty' });
  assert.deepEqual(await sendCitation({ sessions: undefined, sessionId: 's1', text: 'x' }), { ok: false, reason: 'unavailable' });
  assert.deepEqual(await sendCitation({ sessions: {}, sessionId: 's1', text: 'x' }), { ok: false, reason: 'unavailable' });
  // Unknown session: scope returns undefined.
  assert.deepEqual(await sendCitation({ sessions: fakeSessions(ok), sessionId: 'other', text: 'x' }), { ok: false, reason: 'unavailable' });
  // No conversation service in scope.
  assert.deepEqual(await sendCitation({ sessions: fakeSessions(undefined), sessionId: 's1', text: 'x' }), { ok: false, reason: 'unavailable' });
  // scope itself throws.
  assert.deepEqual(await sendCitation({ sessions: fakeSessions(ok, { scopeThrows: true }), sessionId: 's1', text: 'x' }), { ok: false, reason: 'unavailable' });
  // send rejects.
  const failing = fakeSessions({ send: async () => { throw new Error('conversation.send failed: busy'); } });
  const failed = await sendCitation({ sessions: failing, sessionId: 's1', text: 'x' });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'failed');
  assert.match(failed.error, /busy/);
  assert.deepEqual(sent, []); // nothing was actually sent in any failure path
});

test('citeFailureMessage is honest for every failure and empty for success', () => {
  assert.equal(citeFailureMessage({ ok: true }), '');
  for (const reason of ['no_session', 'empty', 'unavailable', 'failed', 'unknown']) {
    const message = citeFailureMessage({ ok: false, reason, error: 'x' });
    assert.ok(message.length > 0);
    assert.doesNotMatch(message, /已引用到对话|已发送成功/);
  }
  assert.match(citeFailureMessage({ ok: false, reason: 'failed', error: 'boom' }), /boom/);
});

// ---------------------------------------------------------------- selection resolution (M1)
test('resolveSelectedPapers covers ALL selected ids in selection order, fetching only missing ones', async () => {
  const visible = [PAPER_A, PAPER_B]; // ids 11, 12
  const fetched = [];
  const fetchPaper = async id => { fetched.push(id); return { ...PAPER_C, id }; };
  // Selection order 12, 13, 11 — 13 is missing from the current search results.
  const chosen = await resolveSelectedPapers([12, 13, 11], visible, fetchPaper);
  assert.deepEqual(chosen.map(p => p.id), [12, 13, 11]);
  assert.deepEqual(fetched, [13]); // only the cross-search choice is fetched
  assert.equal(chosen[0], PAPER_B); // visible instances reused, not refetched
  assert.equal(chosen[2], PAPER_A);
});

test('resolveSelectedPapers refuses empty and over-cap selections explicitly, never silently truncates', async () => {
  const noFetch = async () => { throw new Error('should not fetch'); };
  await assert.rejects(resolveSelectedPapers([], [], noFetch), /没有选中的论文/);
  const over = Array.from({ length: CITE_SELECTION_MAX + 1 }, (_, i) => i + 1);
  await assert.rejects(resolveSelectedPapers(over, [], noFetch), /一次最多引用 20 篇，当前已选 21 篇/);
  // Exactly the cap is allowed and fully resolved.
  const atCap = Array.from({ length: CITE_SELECTION_MAX }, (_, i) => i + 1);
  const chosen = await resolveSelectedPapers(atCap, [], async id => ({ id, title: `P${id}` }));
  assert.equal(chosen.length, CITE_SELECTION_MAX);
  assert.deepEqual(chosen.map(p => p.id), atCap);
});

test('resolveSelectedPapers propagates a failed detail fetch honestly', async () => {
  await assert.rejects(
    resolveSelectedPapers([99], [], async () => { throw new Error('没有这篇论文'); }),
    /没有这篇论文/,
  );
});

// ---------------------------------------------------------------- host cite action
test('aecpt_library cite returns citations + BibTeX as text, validates bounds and writes no file', async t => {
  const upstream = createServer((req, res) => {
    const url = new URL(req.url, 'http://upstream');
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (url.pathname === '/api/v1/library/papers/') {
      return json(200, url.searchParams.get('q') === 'nomatch' ? [] : [PAPER_A, PAPER_B, PAPER_C]);
    }
    const detail = url.pathname.match(/^\/api\/v1\/library\/papers\/(\d+)\/$/);
    if (detail) {
      const paper = [PAPER_A, PAPER_B, PAPER_C].find(p => p.id === Number(detail[1]));
      return paper ? json(200, paper) : json(404, { error: { code: 'not_found', detail: '没有这篇论文' } });
    }
    if (url.pathname === '/api/v1/library/export/') {
      const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean);
      return json(200, { count: ids.length, bibtex: ids.map(id => `@misc{paper${id},\n  title = {Paper ${id}},\n}`).join('\n') });
    }
    json(404, { error: { code: 'not_found', detail: 'missing' } });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => upstream.close());
  const binding = {
    token: 'cite-token', username: 'demo_cite', userId: 9, serverInstance: 'cite-db',
    serverUrl: `http://127.0.0.1:${upstream.address().port}`, bindingId: 'cite-binding',
  };
  const records = new Map([['dsh-aecpt/default', { kind: 'grant', payload: binding }]]);
  const tools = new Map();
  const disposers = [];
  await apply({
    credentials: { async readRecord(key) { return records.get(key); }, async deleteRecord(key) { records.delete(key); } },
    get: () => undefined,
    effect(fn) { disposers.push(fn()); },
    tools: { register(tool) { tools.set(tool.name, tool); } },
  }, {});
  t.after(() => { for (const dispose of disposers) dispose?.(); });

  const tool = tools.get('aecpt').operations.get('aecpt_library');
  assert.ok(tool.parameters.properties.action.enum.includes('cite'));
  assert.deepEqual(tool.parameters.properties.style.enum, ['plain', 'markdown']);

  // ids path: numbered citations + BibTeX, no file path returned.
  let out = await tool.execute({ action: 'cite', ids: '11,12' }, {});
  assert.match(out.text, /2 篇引用（plain）：/);
  assert.match(out.text, /\[1\] Hua Li, Fang Wang \(2026\)/);
  assert.match(out.text, /\[2\] Ada Zhang, Bo Chen, Cui Deng 等 \(2025\)/);
  assert.match(out.text, /BibTeX：\n@misc\{paper11/);
  assert.equal(out.path, undefined);

  // markdown style, single paper unnumbered.
  out = await tool.execute({ action: 'cite', ids: '11', style: 'markdown' }, {});
  assert.match(out.text, /1 篇引用（markdown）：/);
  assert.match(out.text, /\*\*Computational Aesthetics & Interfaces\*\*/);
  assert.doesNotMatch(out.text, /\[1\]/);

  // q/tag search path resolves metadata from the search list.
  out = await tool.execute({ action: 'cite', q: 'aesthetics' }, {});
  assert.match(out.text, /3 篇引用（plain）：/);
  out = await tool.execute({ action: 'cite', q: 'nomatch' }, {});
  assert.match(out.text, /没有可引用的论文/);

  // Bounds and validation: no fake ids, capped batch, known styles only.
  await assert.rejects(tool.execute({ action: 'cite', ids: 'abc' }, {}), /整数/);
  await assert.rejects(tool.execute({ action: 'cite', ids: ',' }, {}), /不能为空/);
  await assert.rejects(tool.execute({ action: 'cite', ids: Array.from({ length: 21 }, (_, i) => i + 1).join(',') }, {}), /最多 20/);
  await assert.rejects(tool.execute({ action: 'cite', ids: '11', style: 'apa' }, {}), /plain 或 markdown/);
  await assert.rejects(tool.execute({ action: 'cite', ids: '999' }, {}), /没有这篇论文/);

  // cite never writes a file: no library download dir under the fictional home.
  assert.equal(existsSync(join(testHome, '.aecpt', 'library')), false);
});