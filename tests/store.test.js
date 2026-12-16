import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';

const tmp = join(import.meta.dirname, '..', '.tmp');
mkdirSync(tmp, { recursive: true });
const testHome = mkdtempSync(join(tmp, 'store-'));
const mockHome = mock.method(os, 'homedir', () => testHome);
syncBuiltinESMExports();
const {
  syncNow, loadStore, saveStore, createDraft, editDraft, submitReport,
  exportMarkdown, listPayloads, findReport, reportDetail, contentHash,
  saveReportSummary, addManualSummary,
} = await import('../src/host/store.js');
mockHome.mock.restore();
syncBuiltinESMExports();

let server;
let base;
let routes;
let lastSyncBody;
const binding = () => ({
  token: 'test-token', serverUrl: base, username: 'demo_student_a', userId: 9,
  serverInstance: 'fictional-db',
});

function payload(overrides = {}) {
  return {
    id: 1, author: { id: 9, username: 'demo_student_a', full_name: '李本科' },
    period: '26FA12W', entry_date: '2026-11-20', client_id: null,
    project: null, status: 'submitted', status_display: '已提交',
    revision: 2, submitted_at: '2026-11-21T00:00:00Z', created_at: '2026-11-20T00:00:00Z',
    updated_at: '2026-11-21T00:00:00Z', feedback_count: 0,
    content: 'base content', summary_records: [], feedback: [], ...overrides,
  };
}

before(async () => {
  routes = {};
  server = createServer((req, res) => {
    const key = `${req.method} ${req.url}`;
    const handler = routes[key];
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      if (!handler) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'no_route', detail: key } }));
        return;
      }
      const parsed = JSON.parse(body || '{}');
      if (req.url === '/api/v1/reports/sync/') lastSyncBody = parsed;
      const out = handler(parsed);
      if (out.destroy) { req.socket.destroy(); return; }
      res.writeHead(out.status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.body));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(testHome, { recursive: true, force: true });
});

function resetStore() {
  const store = loadStore(binding());
  store.reports = {};
  store.lastSync = null;
  store.online = false;
  store.lastError = '';
  saveStore(store);
  return store;
}

test('sync asks published_only, caches submitted copies and never touches local drafts', async () => {
  resetStore();
  const created = await createDraft(binding(), { period: '26FA13W', content: '本机草稿' });
  assert.equal(created.status, 201);
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'pull', report: payload() }] },
  });
  const store = await syncNow(binding());
  assert.equal(store.online, true);
  assert.ok(store.lastSync);
  assert.equal(lastSyncBody.mode, 'published_only');
  // The manifest carries only the submitted copy, never the local draft.
  assert.deepEqual(lastSyncBody.reports, []);
  assert.equal(store.reports['1'].payload.content, 'base content');
  assert.equal(store.reports['1'].payload.status, 'submitted');
  const draft = findReport(store, created.payload.id);
  assert.equal(draft.payload.content, '本机草稿');
  assert.equal(draft.payload.status, 'draft');
  assert.equal(reportDetail(draft).local_only, true);

  // A second sync lists the cached submitted copy with its hash and revision.
  await syncNow(binding());
  assert.deepEqual(lastSyncBody.reports, [{
    id: 1, content_hash: contentHash('base content'), revision: 2, dirty: false, base_revision: 2,
  }]);

  // noop tasks (server says the copy is current) change nothing.
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'noop', id: 1 }] },
  });
  const afterNoop = await syncNow(binding());
  assert.equal(afterNoop.reports['1'].payload.content, 'base content');
  assert.ok(findReport(afterNoop, created.payload.id));
});

test('drafts are created and edited fully offline; no server call is made', async () => {
  resetStore();
  const dead = { ...binding(), serverUrl: 'http://127.0.0.1:1' };
  const created = await createDraft(dead, { period: '26FA15W', content: 'offline draft' });
  assert.equal(created.status, 201);
  assert.ok(created.payload.local_only);
  assert.match(String(created.payload.id), /^local-/);
  let store = loadStore(dead);
  assert.equal(store.online, false);
  assert.equal(store.pending, undefined);

  const markdown = '## 本周进展\n\n- [x] 核对实验结果\n';
  const edited = await editDraft(dead, created.payload.id, markdown);
  assert.equal(edited.status, 200);
  assert.equal(edited.payload.id, created.payload.id);
  assert.equal(edited.payload.content, markdown);
  assert.equal(edited.payload.revision, 1);

  // Optional revision guard: a stale expectation answers 409 with the snapshot.
  const stale = await editDraft(dead, created.payload.id, '冲突写入', { expectedRevision: 0 });
  assert.equal(stale.status, 409);
  assert.equal(stale.payload.error.code, 'revision_conflict');
  assert.equal(stale.payload.error.snapshot.content, markdown);
  assert.equal(loadStore(dead).reports[created.payload.id].payload.content, markdown);

  // Offline sync keeps the draft and reports offline without throwing.
  store = await syncNow(dead);
  assert.equal(store.online, false);
  assert.ok(findReport(store, created.payload.id));
});

test('create allows multiple dated drafts in one teaching week and edit still refuses submitted reports', async () => {
  resetStore();
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'pull', report: payload({ period: '26FA12W' }) }] },
  });
  await syncNow(binding());
  const second = await createDraft(binding(), {
    period: '26FA12W', content: 'x', entry_date: '2026-11-21', client_id: 'retry-second',
  });
  assert.equal(second.status, 201);
  assert.equal(second.payload.entry_date, '2026-11-21');
  assert.equal(second.payload.client_id, 'retry-second');
  const sameDay = await createDraft(binding(), {
    period: '26FA12W', content: 'same day second record', entry_date: '2026-11-21',
  });
  assert.equal(sameDay.status, 201);
  assert.notEqual(sameDay.payload.id, second.payload.id);
  assert.notEqual(sameDay.payload.client_id, second.payload.client_id);
  assert.equal(listPayloads(loadStore(binding())).filter(item => item.period === '26FA12W').length, 3);
  const locked = await editDraft(binding(), 1, '改已提交的周报');
  assert.equal(locked.status, 400);
  assert.equal(locked.payload.error.code, 'not_draft');
});

test('submit posts one atomic snapshot, confirms the full detail and remaps the local id', async () => {
  resetStore();
  const created = await createDraft(binding(), {
    period: '26FA16W', content: '## 终稿\n- 完成实验', project: 7,
    entry_date: '2026-11-24', client_id: 'submit-retry-1',
  });
  const localId = created.payload.id;
  const record = {
    id: 'rec-1', session_id: 'manual', from_seq: 0, to_seq: 0,
    created_at: '2026-11-28T00:00:00Z', provider: 'manual', model: 'manual', summary: '### 片段',
  };
  let store = loadStore(binding());
  store.reports[localId].payload.summary_records = [record];
  saveStore(store);

  let submitBody;
  routes['POST /api/v1/reports/submit/'] = body => {
    submitBody = body;
    return {
      status: 201,
      body: payload({
        id: 77, period: '26FA16W', entry_date: body.entry_date, client_id: body.client_id,
        project: { id: 7, name: '美学评分' },
        content: body.content, summary_records: body.summary_records, revision: 1,
      }),
    };
  };
  const submitted = await submitReport(binding(), localId);
  assert.equal(submitted.status, 201);
  assert.deepEqual(submitBody, {
    period: '26FA16W', entry_date: '2026-11-24', client_id: 'submit-retry-1',
    project: 7, content: '## 终稿\n- 完成实验', summary_records: [record],
  });
  assert.equal(submitted.payload.id, 77);
  assert.equal(submitted.payload.status, 'submitted');
  assert.equal(submitted.payload.local_only, false);
  store = loadStore(binding());
  assert.equal(store.reports[localId], undefined);
  assert.ok(store.reports['77']);
  // The old local id keeps resolving to the submitted copy.
  assert.equal(findReport(store, localId).payload.id, 77);
  assert.deepEqual(findReport(store, localId).previousIds, [localId]);

  // Repeat submit is safe: the cached submitted copy answers 200 without a call.
  let calls = 0;
  routes['POST /api/v1/reports/submit/'] = () => { calls += 1; return { body: {} }; };
  const again = await submitReport(binding(), localId);
  assert.equal(again.status, 200);
  assert.equal(again.payload.id, 77);
  assert.equal(calls, 0);
});

test('submit keeps the draft on a lost response, caches a 409 snapshot and rejects unconfirmed replies', async () => {
  resetStore();
  const created = await createDraft(binding(), { period: '26FA17W', content: '待提交正文' });
  const localId = created.payload.id;

  // Lost response -> 503, draft preserved.
  routes['POST /api/v1/reports/submit/'] = () => ({ destroy: true });
  const lost = await submitReport(binding(), localId);
  assert.equal(lost.status, 503);
  assert.equal(lost.payload.error.code, 'offline_required');
  assert.ok(findReport(loadStore(binding()), localId));

  // 409 with the submitted snapshot -> the server copy is cached locally.
  routes['POST /api/v1/reports/submit/'] = () => ({
    status: 409,
    body: { error: { code: 'report_submission_conflict', detail: '该教学周已有提交，提交内容与已保存的进展不一致', snapshot: payload({ id: 88, period: '26FA17W', content: '待提交正文' }) } },
  });
  const conflict = await submitReport(binding(), localId);
  assert.equal(conflict.status, 409);
  const store = loadStore(binding());
  assert.ok(store.reports['88']);
  assert.equal(store.reports['88'].payload.status, 'submitted');
  // Panel-refresh regression: the server copy AND the preserved draft both
  // list, so the student can compare them; the draft is never overwritten.
  assert.equal(findReport(store, localId).payload.content, '待提交正文');
  assert.equal(listPayloads(store).length, 2);

  // A reply that does not echo the submitted body is not trusted.
  const other = await createDraft(binding(), { period: '26FA18W', content: '另一周正文' });
  routes['POST /api/v1/reports/submit/'] = () => ({
    status: 201, body: payload({
      id: 99, period: '26FA18W', entry_date: other.payload.entry_date,
      client_id: other.payload.client_id, content: '被篡改的正文',
    }),
  });
  const unconfirmed = await submitReport(binding(), other.payload.id);
  assert.equal(unconfirmed.status, 502);
  assert.equal(unconfirmed.payload.error.code, 'submission_unconfirmed');
  assert.ok(findReport(loadStore(binding()), other.payload.id));
});

test('delete task purges a submitted copy but never a local draft', async () => {
  resetStore();
  const created = await createDraft(binding(), { period: '26FA19W', content: '草稿' });
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'pull', report: payload() }] },
  });
  await syncNow(binding());
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'delete', id: 1 }] },
  });
  const store = await syncNow(binding());
  assert.equal(store.reports['1'], undefined);
  assert.ok(findReport(store, created.payload.id));
});

test('legacy store migrates: localContent and fragments survive, old ids keep resolving', async () => {
  const identity = binding();
  const legacyRecord = {
    id: 'rec-legacy', session_id: 'manual', from_seq: 0, to_seq: 0,
    created_at: '2026-11-20T00:00:00Z', provider: 'manual', model: 'manual', summary: '旧片段',
  };
  const oldStore = {
    serverUrl: identity.serverUrl, username: identity.username, userId: identity.userId,
    serverInstance: identity.serverInstance,
    lastSync: null, online: false, lastError: '', authExpired: false,
    pending: [{ op: 'create', key: '1', project: 7 }],
    reports: {
      1: {
        localId: 'local-old-1', dirty: true, recordsDirty: true,
        localContent: 'LOCAL EDIT', localSummaryRecords: [legacyRecord],
        payload: payload({ id: 1, status: 'draft', status_display: '草稿', content: 'SERVER STALE', revision: 1, submitted_at: null }),
      },
      2: { payload: payload({ id: 2, period: '26FA11W', entry_date: null, client_id: null }) },
    },
  };
  saveStore(oldStore);
  const store = loadStore(identity);
  assert.equal(store.reportStoreVersion, 3);
  assert.equal(store.pending, undefined);
  const draft = store.reports['local-legacy-1'];
  assert.ok(draft, 'dirty draft migrated under a local id');
  assert.equal(draft.payload.content, 'LOCAL EDIT');
  assert.equal(draft.payload.entry_date, '2026-11-20');
  assert.match(draft.payload.client_id, /^local-legacy-/);
  assert.equal(draft.payload.status, 'draft');
  assert.deepEqual(draft.payload.summary_records, [legacyRecord]);
  assert.deepEqual(draft.payload.project, { id: 7 });
  assert.deepEqual(draft.previousIds, ['1', 'local-old-1']);
  assert.equal(findReport(store, '1').payload.content, 'LOCAL EDIT');
  assert.equal(store.reports['2'].payload.status, 'submitted');
  assert.equal(store.reports['2'].payload.entry_date, null);
  assert.equal(store.reports['2'].payload.client_id, null);
});

test('a v2 dated draft keeps its id and client_id during migration', async () => {
  const identity = binding();
  const store = loadStore(identity);
  store.reportStoreVersion = 2;
  store.reports = {
    'local-v2': {
      payload: payload({
        id: 'local-v2', status: 'draft', submitted_at: null,
        entry_date: '2026-11-25', client_id: 'existing-client-id', content: 'v2 draft',
      }),
      previousIds: ['old-numeric-alias'],
    },
  };
  saveStore(store);
  const migrated = loadStore(identity);
  assert.equal(migrated.reportStoreVersion, 3);
  assert.equal(migrated.reports['local-v2'].payload.id, 'local-v2');
  assert.equal(migrated.reports['local-v2'].payload.entry_date, '2026-11-25');
  assert.equal(migrated.reports['local-v2'].payload.client_id, 'existing-client-id');
  assert.equal(migrated.reports['local-v2'].payload.content, 'v2 draft');
  assert.equal(findReport(migrated, 'old-numeric-alias').payload.id, 'local-v2');
});

test('summaries prefer the selected draft, otherwise only the latest same-day draft', async () => {
  resetStore();
  const selected = (await createDraft(binding(), {
    period: '26FA13W', content: 'selected', entry_date: '2026-12-15',
  })).payload;
  const olderSameDay = (await createDraft(binding(), {
    period: '26FA13W', content: 'same day older', entry_date: '2026-12-16',
  })).payload;
  const latestSameDay = (await createDraft(binding(), {
    period: '26FA13W', content: 'same day latest', entry_date: '2026-12-16',
  })).payload;
  const yesterday = (await createDraft(binding(), {
    period: '26FA13W', content: 'other day', entry_date: '2026-12-17',
  })).payload;
  const record = (id, summary) => ({
    id, session_id: 'manual', from_seq: 0, to_seq: 0,
    created_at: '2026-12-16T02:00:00Z', provider: 'manual', model: 'manual', summary,
  });
  const explicit = await saveReportSummary(binding(), {
    period: '26FA13W', entryDate: '2026-12-16', reportId: selected.id,
    record: record('r-selected', 'selected only'), checkpoint: null, toTurn: 0,
  });
  assert.equal(explicit.status, 200);
  assert.equal(explicit.payload.report.id, selected.id);
  let store = loadStore(binding());
  assert.deepEqual(store.reports[selected.id].payload.summary_records.map(r => r.id), ['r-selected']);
  assert.deepEqual(store.reports[latestSameDay.id].payload.summary_records, []);

  const automatic = await addManualSummary(binding(), {
    period: '26FA13W', entryDate: '2026-12-16', summary: 'today latest only',
  });
  assert.equal(automatic.status, 200);
  assert.equal(automatic.payload.report.id, latestSameDay.id);
  store = loadStore(binding());
  assert.deepEqual(store.reports[selected.id].payload.summary_records.map(r => r.id), ['r-selected']);
  assert.deepEqual(store.reports[olderSameDay.id].payload.summary_records, []);
  assert.deepEqual(store.reports[yesterday.id].payload.summary_records, []);
  assert.deepEqual(store.reports[latestSameDay.id].payload.summary_records.map(r => r.id), [automatic.payload.record.id]);

  const created = await addManualSummary(binding(), {
    period: '26FA13W', entryDate: '2026-12-18', summary: 'new same-day record',
  });
  assert.equal(created.status, 200);
  assert.notEqual(created.payload.report.id, latestSameDay.id);
  assert.equal(created.payload.report.entry_date, '2026-12-18');
  const selectedAgain = await addManualSummary(binding(), {
    period: '26FA13W', entryDate: '2026-12-15', reportId: selected.id, summary: 'another',
  });
  assert.equal(selectedAgain.status, 200);
  assert.equal(selectedAgain.payload.report.id, selected.id);
});

test('submit retries use the persisted client_id and never treat the week as unique', async () => {
  resetStore();
  const first = (await createDraft(binding(), {
    period: '26FA13W', content: 'first', entry_date: '2026-12-15',
  })).payload;
  const second = (await createDraft(binding(), {
    period: '26FA13W', content: 'second', entry_date: '2026-12-16', client_id: 'second-client',
  })).payload;
  const seen = new Map();
  routes['POST /api/v1/reports/submit/'] = body => {
    const previous = seen.get(body.client_id);
    if (previous) {
      if (JSON.stringify(previous) !== JSON.stringify(body)) {
        return { status: 409, body: { error: { code: 'report_submission_conflict', detail: '该进展记录已有不同提交' } } };
      }
      return { body: { ...previous, id: previous.id + 1, revision: 2 } };
    }
    seen.set(body.client_id, body);
    return { status: 201, body: payload({ ...body, id: 300 + seen.size }) };
  };
  const firstResult = await submitReport(binding(), first.id);
  const secondResult = await submitReport(binding(), second.id);
  assert.equal(firstResult.status, 201);
  assert.equal(secondResult.status, 201);
  assert.notEqual(firstResult.payload.id, secondResult.payload.id);
  assert.equal(seen.has(first.client_id), true);
  assert.equal(seen.has('second-client'), true);
  assert.equal(listPayloads(loadStore(binding())).filter(item => item.period === '26FA13W').length, 2);

  const retryDraft = (await createDraft(binding(), {
    period: '26FA13W', content: 'retry', entry_date: '2026-12-17', client_id: 'lost-retry-client',
  })).payload;
  routes['POST /api/v1/reports/submit/'] = body => {
    seen.set(body.client_id, body);
    return { status: 201, body: payload({ ...body, id: 399 }) };
  };
  const retry = await submitReport(binding(), retryDraft.id);
  assert.equal(retry.status, 201);
  assert.equal(retry.payload.client_id, 'lost-retry-client');
});

test('reading response stays in the local body until submit, with revision protection and no extra records', async () => {
  const { recommendation, recommendedPapers, appendReading, readingStatus } = await import('../src/host/reading.js');
  resetStore();
  const paper = { id: 23, title: '虚构论文', status: 'approved', pdf: { sha256: 'f'.repeat(64) } };
  const mentor = { id: 2 };
  const feedback = { id: 71, author: mentor, created_at: '2026-11-22T01:00Z', content: recommendation(paper, '哪个对照最有用？') };
  const source = payload({ feedback: [feedback], status: 'reviewed' });
  routes['POST /api/v1/reports/sync/'] = () => ({ body: { tasks: [{ action: 'pull', report: source }] } });
  const [item] = recommendedPapers(listPayloads(await syncNow(binding()))[0].feedback[0]);
  const draft = (await createDraft(binding(), { period: '26FA13W', content: '原稿' })).payload;
  const body = appendReading(draft.content, item, '只分享对照结果。');
  const first = await editDraft(binding(), draft.id, body, { expectedRevision: draft.revision });
  assert.equal(first.status, 200);
  assert.equal((await editDraft(binding(), draft.id, '旧稿', { expectedRevision: draft.revision })).status, 409);
  assert.deepEqual(readingStatus(source, item, listPayloads(loadStore(binding()))), []);
  let submitted;
  routes['POST /api/v1/reports/submit/'] = data => {
    submitted = data;
    return { status: 201, body: payload({ ...data, id: 2, submitted_at: '2026-11-28T00:00Z' }) };
  };
  const result = await submitReport(binding(), draft.id);
  assert.equal(result.status, 201);
  assert.deepEqual(submitted, {
    period: '26FA13W', entry_date: draft.entry_date, client_id: draft.client_id,
    project: null, content: body, summary_records: [],
  });
  assert.match(body, /^原稿\n\n### 阅读小结/);
  assert.equal(readingStatus(source, item, listPayloads(loadStore(binding())))[0].summary, '只分享对照结果。');
});

test('export markdown contains content and feedback', async () => {
  resetStore();
  routes['POST /api/v1/reports/sync/'] = () => ({
    body: { tasks: [{ action: 'pull', report: payload({ feedback: [{ id: 1, author: { full_name: '王导师' }, content: '很好', created_at: '2026-11-21T00:00:00Z' }] }) }] },
  });
  const store = await syncNow(binding());
  const md = exportMarkdown(store);
  assert.ok(md.includes('base content'));
  assert.ok(md.includes('王导师'));
  assert.ok(md.includes('26FA12W'));
  assert.equal(listPayloads(store).length, 1);
});
