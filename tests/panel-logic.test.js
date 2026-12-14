import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  updateTarget, updateEntryState, submitConflictNotice, submitHintFor,
} from '../src/client/panel-logic.js';

const info = (target, current = '0.2.2') => ({
  updateAvailable: Boolean(target), target, current, status: 'listed', versions: [],
});
const entry = (overrides = {}) => updateEntryState({
  info: info('0.3.0'), phase: 'confirm', result: null, restartPending: null, dialogOpen: false,
  ...overrides,
});

test('update entry offers the fresh target and stays hidden when nothing is offered', () => {
  assert.deepEqual(entry(), { mode: 'button', target: '0.3.0', current: '0.2.2' });
  assert.equal(updateTarget(info('0.3.1')), '0.3.1');
  assert.equal(entry({ info: null }).mode, 'hidden');
  assert.equal(entry({ info: info(null) }).mode, 'hidden');
  assert.equal(entry({ info: { updateAvailable: true, target: '' } }).mode, 'hidden');
  assert.equal(updateTarget(null), null);
});

test('a successful applied update hides the stale button until a newer target appears', () => {
  const done = { phase: 'done', result: { to: '0.3.0', restartRequired: false } };
  // Before the re-check lands, the old target must not be offered again.
  assert.equal(entry(done).mode, 'hidden');
  // Re-check after close: nothing newer -> hidden; genuinely newer -> button.
  assert.equal(entry({ ...done, info: info(null) }).mode, 'hidden');
  assert.deepEqual(entry({ ...done, info: info('0.3.1') }), { mode: 'button', target: '0.3.1', current: '0.2.2' });
});

test('restart-required keeps an await-restart entry instead of offering another update', () => {
  const pending = { restartPending: { to: '0.3.0' }, phase: 'done', result: { to: '0.3.0', restartRequired: true } };
  assert.deepEqual(entry(pending), { mode: 'restart', to: '0.3.0' });
  // Even if the (still old) running Host keeps offering versions, no re-update.
  assert.deepEqual(entry({ ...pending, info: info('0.4.0') }), { mode: 'restart', to: '0.3.0' });
  assert.deepEqual(entry({ ...pending, dialogOpen: true }), { mode: 'restart', to: '0.3.0' });
});

test('failed retry reads the refreshed target, and the closed dialog keeps a failed status entry', () => {
  const failed = { phase: 'failed' };
  assert.equal(entry(failed).mode, 'failed');
  // The check re-ran after the failure and now offers a different version:
  // retry must use the refreshed target, never the stale one.
  const refreshed = info('0.3.1');
  assert.equal(updateTarget(refreshed), '0.3.1');
  assert.notEqual(updateTarget(refreshed), updateTarget(info('0.3.0')));
  assert.equal(entry({ ...failed, info: refreshed }).mode, 'failed');
  // Reopened dialog falls through to the entry behind it; the modal itself
  // renders the refreshed target and keeps the error readable.
  assert.equal(entry({ ...failed, info: refreshed, dialogOpen: true }).mode, 'button');
  // No target left after refresh: nothing to retry.
  assert.equal(updateTarget(info(null)), null);
});

test('background update and possible HMR reload keep clear status entries', () => {
  assert.equal(entry({ phase: 'updating' }).mode, 'updating');
  assert.equal(entry({ phase: 'reloading' }).mode, 'reloading');
  // With the dialog open the header entry stays behind the scrim.
  assert.equal(entry({ phase: 'updating', dialogOpen: true }).mode, 'button');
});

test('submit conflict notice explains both copies and only fires for the server conflict code', () => {
  const notice = submitConflictNotice({ code: 'report_submission_conflict' });
  assert.match(notice, /已显示服务器已提交版本/);
  assert.match(notice, /本机草稿仍保留/);
  assert.match(notice, /保留草稿或以已提交版本为准/);
  assert.equal(submitConflictNotice({ code: 'offline_required' }), null);
  assert.equal(submitConflictNotice({ code: 'revision_conflict' }), null);
  assert.equal(submitConflictNotice(null), null);
});

test('submit hint is tab-independent with a stable priority order', () => {
  assert.equal(submitHintFor({ changedBody: true, hasReportBody: false, offline: true }), '请先保存草稿');
  assert.equal(submitHintFor({ changedBody: false, hasReportBody: false, offline: false }), '请先提炼或编写完整周报正文');
  assert.equal(submitHintFor({ changedBody: false, hasReportBody: true, offline: true }), '提交需要在线连接');
  assert.equal(submitHintFor({ changedBody: false, hasReportBody: true, offline: false }), '');
});

test('panel wiring: hourly re-check, refresh on close, background close, phase focus, conflict refresh, hint on both tabs', () => {
  const src = readFileSync(new URL('../src/client/client.js', import.meta.url), 'utf8');
  // M1: the check is a reusable load, re-run hourly and after close/update.
  assert.match(src, /const load = useCallback\(async \(\) => \{/);
  assert.match(src, /setInterval\(load, 60 \* 60 \* 1000\)/);
  assert.match(src, /const close = useCallback\(\(\) => \{ setOpen\(false\); void load\(\); \}, \[load\]\);/);
  assert.match(src, /finally \{\s*\/\/ Re-check so closing the dialog or retrying sees the fresh state\.\s*void load\(\);/);
  // M1: retry reads the target at click time from the latest info.
  assert.match(src, /const target = updateTarget\(info\);\s*if \(!target \|\| phase === 'updating'\) return;/);
  // M1: restart-required is remembered so the entry never offers a second update.
  assert.match(src, /if \(data\?\.restartRequired\) setRestartPending\(\{ to: data\.to \|\| target \}\);/);
  // L1: updating dialog has an explicit background-continue exit.
  assert.match(src, /后台继续并关闭/);
  // L2: focus moves to the new primary action on phase change.
  assert.match(src, /actionRef\.current\?\.querySelector\('button:not\(:disabled\)'\)/);
  assert.match(src, /\}, \[phase\]\);/);
  // M2: the conflict branch returns the notice so run() refreshes the list,
  // and the guidance is shown after the refresh without touching the draft.
  assert.match(src, /const notice = submitConflictNotice\(e\);\s*if \(!notice\) throw e;/);
  assert.match(src, /async \(notice\) => \{\s*if \(notice\) setError\(notice\);\s*\}/);
  // L3: the hint is no longer gated on the report tab.
  assert.doesNotMatch(src, /submitHint && reportTab === 'report'/);
  assert.match(src, /ownDraft && !editing && submitHint\s*&& h\('p'/);
});