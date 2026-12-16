/**
 * Per-account report store. Drafts have local IDs and stay on this device
 * until submission. The sync manifest contains only cached submitted reports.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { bearerHeaders } from './server-headers.js';
import { entryDateOrDefault, isEntryDate, localDateKey } from './report-entry.js';

const DATA_ROOT = join(homedir(), '.aecpt');
const LEGACY_DATA_ROOT = join(homedir(), '.aecompute');
if (!existsSync(DATA_ROOT) && existsSync(LEGACY_DATA_ROOT)) {
  renameSync(LEGACY_DATA_ROOT, DATA_ROOT);
}
export const DATA_DIR = join(DATA_ROOT, 'dsh');
/** Shared-library PDFs downloaded by the agent tool, one folder per account. */
export const LIBRARY_DIR = join(DATA_ROOT, 'library');
const EXPORT_DIR = join(DATA_ROOT, 'exports');
const ACCOUNTS_PATH = join(DATA_DIR, 'accounts.json');

// A draft, its summary history and the checkpoint share one atomic store write.
// Serialize mutations so background sync cannot replace a newer local snapshot.
const storeWrites = new Map();
function withStoreLock(operation) {
  return async (binding, ...args) => {
    const key = storePath(binding);
    const previous = storeWrites.get(key);
    const current = (previous ?? Promise.resolve()).catch(() => {}).then(() => operation(binding, ...args));
    storeWrites.set(key, current);
    try {
      return await current;
    } finally {
      if (storeWrites.get(key) === current) storeWrites.delete(key);
    }
  };
}

export class NetworkError extends Error {
  constructor(cause) {
    super(String(cause?.message || cause));
    this.name = 'NetworkError';
  }
}

export function contentHash(text) {
  return createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function hashKey(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function legacyStoreKey(identity) {
  return hashKey(`${identity.serverUrl}#${identity.username}`);
}

/** One cache per account: the server's database identity (falling back to
 * its address) plus the server user id, which survives renames. Older
 * bindings without a user id keep the address + username key. */
export function storeKey(identity) {
  if (identity.userId === undefined || identity.userId === null || identity.userId === '') {
    return legacyStoreKey(identity);
  }
  return hashKey(`${identity.serverInstance || identity.serverUrl}#u${identity.userId}`);
}

function storePath(identity) {
  return join(DATA_DIR, `${storeKey(identity)}.json`);
}

function emptyStore() {
  return {
    lastSync: null,
    online: false,
    lastError: '',
    authExpired: false,
    reports: {},
    reportStoreVersion: 3,
  };
}

export function loadStore(binding) {
  const path = storePath(binding);
  if (!existsSync(path) && storeKey(binding) !== legacyStoreKey(binding)) {
    // First load after the account gained a user id: adopt the old cache.
    const legacy = join(DATA_DIR, `${legacyStoreKey(binding)}.json`);
    if (existsSync(legacy)) renameSync(legacy, path);
  }
  let store = null;
  if (existsSync(path)) {
    try {
      store = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      // Corrupt store: start fresh rather than block the panel.
    }
  }
  store ??= emptyStore();
  // Identity fields follow the current binding (a moved server keeps its cache).
  store.serverUrl = binding.serverUrl;
  store.username = binding.username;
  store.userId = binding.userId ?? store.userId ?? null;
  store.serverInstance = binding.serverInstance ?? store.serverInstance ?? '';
  if (store.reportStoreVersion !== 3) {
    if (store.reportStoreVersion === 2) {
      // v2 already has local ids and aliases; only add the dated identity.
      migrateEntryIdentities(store);
      store.reportStoreVersion = 3;
    } else {
      migrateReports(store);
      migrateEntryIdentities(store);
    }
    saveStore(store);
  }
  return store;
}

function readAccounts() {
  if (!existsSync(ACCOUNTS_PATH)) return { last: null, accounts: {} };
  try {
    const value = JSON.parse(readFileSync(ACCOUNTS_PATH, 'utf8'));
    return { last: value.last ?? null, accounts: value.accounts ?? {} };
  } catch {
    return { last: null, accounts: {} };
  }
}

function writeAccounts(value) {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${ACCOUNTS_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 1), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, ACCOUNTS_PATH);
}

/** Record the account this device is bound to; it stays the reference for
 * reconnect checks after a disconnect. */
export function rememberAccount(identity) {
  const accounts = readAccounts();
  const key = storeKey(identity);
  accounts.accounts[key] = {
    serverUrl: identity.serverUrl,
    serverInstance: identity.serverInstance || '',
    userId: identity.userId ?? null,
    username: identity.username || '',
    fullName: identity.fullName || '',
    studentNumber: identity.studentNumber || '',
    updatedAt: new Date().toISOString(),
  };
  accounts.last = key;
  writeAccounts(accounts);
}

export function lastAccount() {
  const accounts = readAccounts();
  return accounts.last ? accounts.accounts[accounts.last] ?? null : null;
}

/** Local work that exists only on this device for an account. */
export function localWorkSummary(identity, store = loadStore(identity)) {
  const drafts = Object.values(store.reports).filter(entry => entry.payload.status === 'draft');
  return {
    cached: existsSync(storePath(identity)),
    draftCount: drafts.length,
    unsubmittedSummaries: drafts.reduce((count, entry) => count + (entry.payload.summary_records?.length || 0), 0),
    lastSync: store.lastSync,
  };
}

/** Delete one account's local cache, personal feed store and downloaded
 * library PDFs (shared-device cleanup). */
export function forgetAccountCache(identity) {
  const key = storeKey(identity);
  rmSync(storePath(identity), { force: true });
  rmSync(join(DATA_DIR, `feeds-${key}.json`), { force: true });
  rmSync(join(LIBRARY_DIR, key), { recursive: true, force: true });
  const accounts = readAccounts();
  delete accounts.accounts[key];
  if (accounts.last === key) accounts.last = null;
  writeAccounts(accounts);
}

const SUMMARY_MODEL_PATH = join(DATA_DIR, 'summary-model.json');

export function loadSummaryModelSetting() {
  if (!existsSync(SUMMARY_MODEL_PATH)) return { mode: 'session' };
  try {
    const value = JSON.parse(readFileSync(SUMMARY_MODEL_PATH, 'utf8'));
    if (value?.mode === 'fixed' && value.provider && value.model) return value;
  } catch {
    // Fall through to the safe default.
  }
  return { mode: 'session' };
}

export function saveSummaryModelSetting(value) {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${SUMMARY_MODEL_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 1), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, SUMMARY_MODEL_PATH);
}

const SUMMARY_STATE_PATH = join(DATA_DIR, 'summary-checkpoints.json');

// Checkpoints live inside the per-account store, so the session id alone is
// unique there and survives a server address change.
function summaryKey(sessionId) {
  return `session:${sessionId}`;
}

function legacySummaryKey(binding, sessionId) {
  return createHash('sha256')
    .update(`${binding.serverUrl}#${binding.username}#${sessionId}`)
    .digest('hex')
    .slice(0, 24);
}

function readSummaryState() {
  if (!existsSync(SUMMARY_STATE_PATH)) return {};
  try {
    return JSON.parse(readFileSync(SUMMARY_STATE_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function summaryCheckpoint(store, binding, sessionId) {
  const legacy = legacySummaryKey(binding, sessionId);
  const key = summaryKey(sessionId);
  if (store.summaryCheckpoints && Object.hasOwn(store.summaryCheckpoints, key)) {
    return store.summaryCheckpoints[key];
  }
  return store.summaryCheckpoints?.[legacy]
    ?? readSummaryState()[legacy]
    ?? null;
}

export function loadSummaryCheckpoint(binding, sessionId) {
  return summaryCheckpoint(loadStore(binding), binding, sessionId);
}

/** Collect every summary fragment for this account, ordered by relevance to
 * `sessionId` and `cwd`: current session first, same-workspace sessions next,
 * then other recent fragments. */
export function listAccountSummaryFragments(binding, sessionId, { cwd = '', workspaceLimit = 30 } = {}) {
  const store = loadStore(binding);
  const cwds = store.sessionWorkspaces || {};
  const normCwd = String(cwd || '').trim();
  const all = [];
  const seen = new Set();
  for (const entry of Object.values(store.reports)) {
    if (!isOwnReport(entry.payload, binding)) continue;
    const reportId = String(entry.payload.id);
    const period = entry.payload.period || '';
    const periodLabel = entry.payload.period_label || period;
    const status = entry.payload.status || 'draft';
    for (const record of summaryRecords(entry)) {
      if (!record?.id || seen.has(record.id)) continue;
      seen.add(record.id);
      const recCwd = record.session_id ? (cwds[record.session_id] || '') : '';
      const relation = sessionId && record.session_id === sessionId
        ? 'session'
        : (normCwd && recCwd && recCwd === normCwd ? 'workspace' : 'other');
      all.push({
        ...record,
        reportId,
        period,
        periodLabel,
        reportStatus: status,
        relation,
      });
    }
  }
  const byNewest = (a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
    || Number(b.to_seq || 0) - Number(a.to_seq || 0);
  const sessionFragments = all.filter(item => item.relation === 'session').sort(byNewest);
  const sameWorkspace = all.filter(item => item.relation === 'workspace').sort(byNewest);
  const otherFragments = all.filter(item => item.relation === 'other').sort(byNewest);
  const workspaceFragments = [...sameWorkspace, ...otherFragments].slice(0, workspaceLimit);
  const fragments = [...sessionFragments, ...workspaceFragments];
  return { fragments, sessionFragments, workspaceFragments };
}

export const rememberCurrentPeriod = withStoreLock(function rememberCurrentPeriod(binding, info) {
  if (!info?.period) return;
  const store = loadStore(binding);
  store.currentPeriod = { period: info.period, label: info.label || info.period };
  saveStore(store);
});

export function fallbackCurrentPeriod(binding) {
  const store = loadStore(binding);
  if (store.currentPeriod?.period) return store.currentPeriod;
  const latest = listPayloads(store).find(r => isOwnReport(r, binding) && r.period);
  if (latest) return { period: latest.period, label: latest.period_label || latest.period };
  return null;
}

/** Look up selected fragment ids in this account's store, sorted chronologically
 * so the LLM reads prior progress and open issues in real time order. */
export function findSummaryRecordsByIds(binding, ids, { max = 10 } = {}) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const wanted = new Set(ids.map(id => String(id || '').trim()).filter(Boolean).slice(0, max));
  if (!wanted.size) return [];
  const store = loadStore(binding);
  const found = [];
  const seen = new Set();
  for (const entry of Object.values(store.reports)) {
    if (!isOwnReport(entry.payload, binding)) continue;
    const period = entry.payload.period || '';
    for (const record of summaryRecords(entry)) {
      if (!record?.id || !wanted.has(record.id) || seen.has(record.id)) continue;
      seen.add(record.id);
      found.push({ period, record });
    }
  }
  return found.sort((a, b) =>
    String(a.record.created_at || '').localeCompare(String(b.record.created_at || ''))
    || Number(a.record.to_seq || 0) - Number(b.record.to_seq || 0));
}

/** Return up to `limit` most recent summary records for `sessionId` across all
 * weeks of this account, sorted chronologically. */
export function sessionSummaries(binding, sessionId, limit = 5) {
  if (!sessionId || sessionId === 'manual') return [];
  const { sessionFragments } = listAccountSummaryFragments(binding, sessionId);
  return sessionFragments
    .slice(0, limit)
    .reverse()
    .map(item => ({
      period: item.period,
      record: {
        id: item.id,
        session_id: item.session_id,
        from_seq: item.from_seq,
        to_seq: item.to_seq,
        created_at: item.created_at,
        provider: item.provider,
        model: item.model,
        summary: item.summary,
      },
    }));
}

/** Find the most recent summary record already captured for `sessionId`. */
export function latestSessionSummary(binding, sessionId) {
  const list = sessionSummaries(binding, sessionId, 1);
  return list.length ? list[list.length - 1] : null;
}

export function saveStore(store) {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const path = storePath(store);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 1), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, path);
}

/** Token-authenticated server call; a lost response is also a network error. */
export async function serverFetch(binding, path, { method = 'GET', body, signal } = {}) {
  let res, text;
  try {
    res = await fetch(`${binding.serverUrl}/api/v1${path}`, {
      method,
      headers: {
        ...bearerHeaders(binding.token),
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
      redirect: 'error',
      signal,
    });
    text = await res.text();
  } catch (error) {
    throw new NetworkError(error);
  }
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-JSON */ }
  return { ok: res.ok, status: res.status, data, text };
}

const isSubmitted = payload => ['submitted', 'reviewed'].includes(payload?.status);
const summaryRecords = entry => Array.isArray(entry?.payload?.summary_records) ? entry.payload.summary_records : [];
const projectId = project => project?.id ?? project ?? null;

export function isOwnReport(payload, binding) {
  const author = payload?.author;
  if (!author) return false;
  if (binding.userId && author.id > 0) return String(author.id) === String(binding.userId);
  return author.username === binding.username;
}

/** Match the pre-migration display precedence, including an explicit empty
 * list left by deleting the last local fragment. */
function legacySummaryRecords(entry) {
  if (entry.recordsDirty) return entry.localSummaryRecords ?? [];
  if (entry.serverAcceptedRecords === false && entry.localSummaryRecords?.length) {
    return entry.localSummaryRecords;
  }
  return entry.payload.summary_records ?? entry.localSummaryRecords ?? [];
}

function migrateReports(store) {
  // The old create queue held the project ID for reports with project: null.
  const pendingProjects = new Map((store.pending ?? [])
    .filter(op => op.op === 'create').map(op => [op.key, op.project]));
  const migrated = {};
  for (const [key, entry] of Object.entries(store.reports ?? {})) {
    const { payload } = entry;
    if (!payload) continue;
    const localId = key.startsWith('local-') ? key : `local-legacy-${key}`;
    const previousIds = [...new Set([key, entry.localId].filter(id => id && id !== localId))];
    const hasDraft = payload.status === 'draft' || entry.dirty || entry.recordsDirty || entry.conflict;
    // Old sync sometimes replaced a dirty draft's payload with the submitted
    // snapshot. Read it again through sync to get the authoritative copy.
    if (!hasDraft && isSubmitted(payload)) {
      migrated[key] = submittedEntry(payload, entry.localId ? [entry.localId] : []);
    } else if (hasDraft && isOwnReport(payload, store)) {
      const records = legacySummaryRecords(entry);
      const pendingProject = pendingProjects.get(key);
      const { syncError, ...draft } = payload;
      migrated[localId] = {
        payload: {
          ...draft,
          id: localId,
          status: 'draft',
          status_display: '本地草稿',
          project: payload.project ?? (pendingProject ? { id: pendingProject } : null),
          content: entry.localContent ?? payload.content ?? '',
          submitted_at: null,
          summary_records: records,
          summary_count: records.length,
          feedback: [],
          feedback_count: 0,
        },
        previousIds,
        lastCompiledBackup: entry.lastCompiledBackup,
        lastCompiledRecordIds: entry.lastCompiledRecordIds,
        lastCompiledAt: entry.lastCompiledAt,
        lastCompiledModel: entry.lastCompiledModel,
      };
    }
  }
  store.reports = migrated;
  delete store.pending;
  store.reportStoreVersion = 3;
}

/** Preserve every v2 record while adding the stable identity needed by the
 * dated multi-entry submit contract. Old published rows intentionally keep a
 * null entry_date/client_id; only local drafts gain a stable retry key. */
function migrateEntryIdentities(store) {
  for (const entry of Object.values(store.reports ?? {})) {
    const payload = entry?.payload;
    if (!payload) continue;
    const existingDate = payload.entry_date;
    const existingClient = reportClientId(payload.client_id);
    if (payload.status === 'draft') {
      payload.entry_date = entryDateOrDefault(existingDate, payload.created_at || payload.updated_at || localDateKey());
      payload.client_id = existingClient || `local-legacy-${randomUUID()}`;
    } else {
      payload.entry_date = isEntryDate(existingDate) ? existingDate : null;
      payload.client_id = existingClient;
    }
  }
}

export function findReport(store, id) {
  const key = String(id);
  return Object.hasOwn(store.reports, key) ? store.reports[key]
    : Object.values(store.reports).find(entry => entry.previousIds?.includes(key));
}

function submittedEntry(payload, previousIds = []) {
  return { payload, previousIds };
}

function cacheSubmitted(store, payload) {
  if (!isSubmitted(payload) || !Number.isSafeInteger(payload.id) || payload.id <= 0) return;
  const entry = store.reports[String(payload.id)];
  if (entry?.payload.revision > payload.revision) return;
  store.reports[String(payload.id)] = submittedEntry(payload, entry?.previousIds);
}

/** Pull submitted copies and remove copies that have lost visibility. */
export const syncNow = withStoreLock(async function syncNow(binding, { signal } = {}) {
  const store = loadStore(binding);
  const reports = Object.values(store.reports)
    .filter(entry => isSubmitted(entry.payload))
    .map(({ payload }) => ({
      id: payload.id,
      content_hash: contentHash(payload.content),
      revision: payload.revision,
      dirty: false,
      base_revision: payload.revision,
    }));
  try {
    const res = await serverFetch(binding, '/reports/sync/', {
      method: 'POST', body: JSON.stringify({ mode: 'published_only', reports }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    });
    store.online = true;
    store.authExpired = res.data?.error?.code === 'authentication_failed' || res.status === 401;
    if (res.ok && Array.isArray(res.data?.tasks)) {
      store.lastError = '';
      for (const task of res.data.tasks) {
        if (task.action === 'pull') cacheSubmitted(store, task.report);
        if (task.action === 'delete' && isSubmitted(store.reports[String(task.id)]?.payload)) {
          delete store.reports[String(task.id)];
        }
      }
      store.lastSync = new Date().toISOString();
    } else {
      store.lastError = res.data?.error?.detail || `HTTP ${res.status}`;
    }
  } catch (error) {
    if (!(error instanceof NetworkError)) throw error;
    store.online = false;
  }
  saveStore(store);
  return store;
});

export function reportDetail(entry) {
  const records = summaryRecords(entry);
  const { payload } = entry;
  const isDraft = payload.status === 'draft';
  const compiledIds = Array.isArray(entry.lastCompiledRecordIds) ? entry.lastCompiledRecordIds : [];
  const compiledSet = new Set(compiledIds);
  const uncompiledCount = isDraft && payload.content.trim()
    ? records.filter(record => !compiledSet.has(record.id)).length
    : 0;
  return {
    ...payload,
    local_only: isDraft,
    summary_records: records,
    summary_count: records.length,
    can_undo_compile: Boolean(isDraft && entry.lastCompiledBackup),
    last_compiled_at: entry.lastCompiledAt || null,
    last_compiled_model: entry.lastCompiledModel || '',
    compiled_record_ids: compiledIds,
    uncompiled_count: uncompiledCount,
  };
}

export function listPayloads(store) {
  return Object.values(store.reports)
    .map(entry => {
      const { summary_records, ...payload } = entry.payload;
      return {
        ...payload,
        previous_ids: entry.previousIds ?? [],
        local_only: payload.status === 'draft',
        summary_count: summary_records?.length ?? payload.summary_count ?? 0,
        has_content: Boolean((payload.content || '').trim()),
      };
    })
    .sort((a, b) =>
      String(b.period || '').localeCompare(String(a.period || ''))
      || String(b.entry_date || '').localeCompare(String(a.entry_date || ''))
      || String(b.submitted_at || b.updated_at || b.created_at || '').localeCompare(String(a.submitted_at || a.updated_at || a.created_at || ''))
      || String(b.id).localeCompare(String(a.id), undefined, { numeric: true }));
}

function addDraft(store, binding, { period, content, project, entryDate = localDateKey(), clientId }) {
  const id = `local-${randomUUID()}`;
  const now = new Date().toISOString();
  const draft = {
    payload: {
      id,
      author: { id: binding.userId ?? 0, username: binding.username, full_name: binding.fullName ?? '' },
      period,
      entry_date: entryDate,
      client_id: reportClientId(clientId) || id,
      project: project == null ? null : { id: project },
      status: 'draft',
      status_display: '本地草稿',
      revision: 0,
      submitted_at: null,
      created_at: now,
      updated_at: now,
      feedback_count: 0,
      content,
      summary_records: [],
      feedback: [],
    },
  };
  store.reports[id] = draft;
  return draft;
}

function updateDraft(entry, fields) {
  Object.assign(entry.payload, fields, {
    revision: entry.payload.revision + 1,
    updated_at: new Date().toISOString(),
  });
}

function reportError(status, code, detail) {
  return { status, payload: { error: { code, detail } } };
}

function revisionError(entry, expectedRevision) {
  if (expectedRevision === undefined || expectedRevision === entry.payload.revision) return null;
  return {
    status: 409,
    payload: { error: {
      code: 'revision_conflict', detail: '草稿已有更新，请刷新后重试', snapshot: reportDetail(entry),
    } },
  };
}

function invalidContent(content) {
  if (typeof content !== 'string' || content.includes('\0') || !content.isWellFormed()) {
    return reportError(400, 'invalid_content', '进展正文应为有效文本');
  }
}

function invalidClientId(clientId) {
  return typeof clientId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(clientId);
}

function reportClientId(clientId) {
  return typeof clientId === 'string' && !invalidClientId(clientId) ? clientId : null;
}

export const createDraft = withStoreLock(function createDraft(binding, {
  period, content = '', project = null, entry_date = localDateKey(), client_id,
}) {
  if (typeof period !== 'string' || !period.trim() || period.trim().length > 20) {
    return reportError(400, 'invalid_period', '请选择教学周');
  }
  if (!isEntryDate(entry_date)) {
    return reportError(400, 'invalid_entry_date', '进展日期应为有效的 YYYY-MM-DD');
  }
  if (client_id !== undefined && client_id !== null
      && (typeof client_id !== 'string' || invalidClientId(client_id))) {
    return reportError(400, 'invalid_client_id', 'client_id 应为 1–64 个 ASCII 字母、数字或 . _ : -，且首字符为字母或数字');
  }
  if (project !== null && (!Number.isSafeInteger(project) || project <= 0)) {
    return reportError(400, 'invalid_project', '项目编号应为正整数或空值');
  }
  const error = invalidContent(content);
  if (error) return error;
  period = period.trim();
  const store = loadStore(binding);
  const draft = addDraft(store, binding, {
    period, content, project, entryDate: entry_date, clientId: client_id,
  });
  saveStore(store);
  return { status: 201, payload: reportDetail(draft) };
});

export const editDraft = withStoreLock(function editDraft(binding, id, content, { expectedRevision } = {}) {
  const store = loadStore(binding);
  const entry = findReport(store, id);
  if (!isOwnReport(entry?.payload, binding)) return reportError(404, 'report_not_found', '本地无此进展');
  if (entry.payload.status !== 'draft') return reportError(400, 'not_draft', '仅草稿可编辑');
  const error = revisionError(entry, expectedRevision) || invalidContent(content);
  if (error) return error;
  entry.lastCompiledBackup = null;
  updateDraft(entry, { content });
  saveStore(store);
  return { status: 200, payload: reportDetail(entry) };
});

function ownEntries(store, binding) {
  return Object.values(store.reports).filter(entry => isOwnReport(entry.payload, binding));
}

function newestDraft(entries) {
  // Object.values preserves insertion order. Reverse before the stable sort so
  // records created within the same millisecond still prefer the newest one.
  return entries.filter(entry => entry.payload.status === 'draft').reverse().sort((a, b) =>
    String(b.payload.updated_at || b.payload.created_at || '').localeCompare(String(a.payload.updated_at || a.payload.created_at || '')))[0] || null;
}

/** Prefer an explicitly selected draft. Otherwise use today's latest draft in
 * the requested week, creating a dated draft when none exists. Never fall back
 * to an arbitrary older record from the same teaching week. */
function appendSummary(store, binding, { period, record, entryDate = localDateKey(), reportId }) {
  let draft;
  if (reportId !== undefined && reportId !== null && reportId !== '') {
    draft = findReport(store, reportId);
    if (!isOwnReport(draft?.payload, binding)) {
      return { error: reportError(404, 'report_not_found', '本地无此进展') };
    }
    if (draft.payload.status !== 'draft') {
      return { error: reportError(409, 'report_submitted', '该进展记录已提交，无法补记片段') };
    }
  } else {
    if (!isEntryDate(entryDate)) {
      return { error: reportError(400, 'invalid_entry_date', '进展日期应为有效的 YYYY-MM-DD') };
    }
    const candidates = ownEntries(store, binding).filter(entry =>
      entry.payload.status === 'draft' && entry.payload.period === period
      && entry.payload.entry_date === entryDate);
    draft = newestDraft(candidates);
  }
  if (!draft) {
    draft = addDraft(store, binding, { period, entryDate, content: '' });
  }
  const records = summaryRecords(draft);
  if (records.length >= 100) {
    return { error: reportError(400, 'too_many_summary_records', '单份进展记录的过程片段已达上限（100 条），请先清理旧片段') };
  }
  updateDraft(draft, { summary_records: [...records, record] });
  return { draft, entryDate: draft.payload.entry_date };
}

/** Save a conversation progress fragment into the selected or same-day record
 * without cluttering its report body (`content`). */
export const saveReportSummary = withStoreLock(async function saveReportSummary(binding, {
  period, record, checkpoint, toTurn, cwd = '', entryDate = localDateKey(), reportId,
}) {
  const store = loadStore(binding);
  const sessionId = record.session_id;
  if (summaryCheckpoint(store, binding, sessionId)?.seq !== checkpoint?.seq) {
    return reportError(409, 'summary_checkpoint_changed', '已有另一条总结写入草稿，请重新总结最新对话');
  }
  const { draft, entryDate: savedDate, error } = appendSummary(store, binding, { period, record, entryDate, reportId });
  if (error) return error;
  const saved = { seq: record.to_seq, turn: toTurn, period: draft.payload.period, entryDate: savedDate, reportId: String(draft.payload.id), updatedAt: record.created_at };
  (store.summaryCheckpoints ??= {})[summaryKey(sessionId)] = saved;
  if (cwd && sessionId && sessionId !== 'manual') {
    (store.sessionWorkspaces ??= {})[sessionId] = String(cwd).trim();
  }
  saveStore(store);
  const report = reportDetail(draft);
  return { status: 200, payload: { report, checkpoint: { ...saved, reportId: String(report.id) } } };
});

/** Add a manual progress snippet to the selected or same-day record. */
export const addManualSummary = withStoreLock(async function addManualSummary(binding, {
  period, summary, entryDate = localDateKey(), reportId,
}) {
  const text = String(summary ?? '').replaceAll('\0', '').toWellFormed().trim();
  if (!text) return reportError(400, 'empty_summary', '请输入要记录的进展内容');
  if (text.length > 12000) return reportError(400, 'invalid_summary', '单条记录不能超过 12000 字');
  const store = loadStore(binding);
  const record = {
    id: randomUUID(),
    session_id: 'manual',
    from_seq: 0,
    to_seq: 0,
    created_at: new Date().toISOString(),
    provider: 'manual',
    model: 'manual',
    summary: text,
  };
  const { draft, error } = appendSummary(store, binding, { period, record, entryDate, reportId });
  if (error) return error;
  saveStore(store);
  const report = reportDetail(draft);
  return { status: 200, payload: { report, record } };
});

/** Remove one unwanted progress fragment from a dated draft. */
export const removeReportSummary = withStoreLock(async function removeReportSummary(binding, id, recordId) {
  const store = loadStore(binding);
  const entry = findReport(store, id);
  if (!isOwnReport(entry?.payload, binding)) {
    return reportError(404, 'report_not_found', '本地无此进展');
  }
  if (entry.payload.status !== 'draft') {
    return reportError(409, 'report_submitted', '已提交的进展不能删除过程记录');
  }
  const current = summaryRecords(entry);
  const removed = current.find(record => record.id === recordId);
  if (!removed) {
    return reportError(404, 'summary_not_found', '未找到对应的过程片段');
  }
  updateDraft(entry, { summary_records: current.filter(record => record.id !== recordId) });
  // If the deleted fragment was the latest checkpoint for its DSH session,
  // roll back the checkpoint so the user can re-summarize those turns cleanly.
  if (removed.session_id && removed.session_id !== 'manual') {
    const ckKey = summaryKey(removed.session_id);
    const ck = summaryCheckpoint(store, binding, removed.session_id);
    if (ck && Number(ck.seq) === Number(removed.to_seq)) {
      let prev = null;
      store.summaryCheckpoints ??= {};
      for (const other of Object.values(store.reports)) {
        if (!isOwnReport(other.payload, binding)) continue;
        for (const rec of summaryRecords(other)) {
          if (rec?.session_id !== removed.session_id) continue;
          if (!prev || Number(rec.to_seq || 0) > Number(prev.rec.to_seq || 0)) {
            prev = { rec, period: other.payload?.period || '' };
          }
        }
      }
      if (prev) {
        store.summaryCheckpoints[ckKey] = {
          seq: prev.rec.to_seq,
          turn: 0,
          period: prev.period,
          updatedAt: prev.rec.created_at,
        };
      } else {
        // A null value prevents a deleted legacy checkpoint from resurfacing.
        store.summaryCheckpoints[ckKey] = null;
      }
    }
  }
  saveStore(store);
  return { status: 200, payload: reportDetail(entry) };
});

/** Save a synthesized report body while keeping a 1-step local undo backup. */
export const saveCompiledReport = withStoreLock(async function saveCompiledReport(binding, id, {
  content, recordIds, provider, model, expectedRevision,
}) {
  const store = loadStore(binding);
  const entry = findReport(store, id);
  if (!isOwnReport(entry?.payload, binding)) {
    return reportError(404, 'report_not_found', '本地无此进展');
  }
  if (entry.payload.status !== 'draft') {
    return reportError(409, 'report_submitted', '该进展记录已提交，不能覆盖进展正文');
  }
  const error = revisionError(entry, expectedRevision);
  if (error) return error;
  entry.lastCompiledBackup = {
    content: entry.payload.content,
    previousRecordIds: Array.isArray(entry.lastCompiledRecordIds) ? [...entry.lastCompiledRecordIds] : [],
    previousCompiledAt: entry.lastCompiledAt || null,
    previousCompiledModel: entry.lastCompiledModel || '',
  };
  entry.lastCompiledRecordIds = [...recordIds];
  entry.lastCompiledAt = new Date().toISOString();
  entry.lastCompiledModel = `${provider}/${model}`;
  updateDraft(entry, { content });
  saveStore(store);
  return { status: 200, payload: reportDetail(entry) };
});

/** Revert the draft body to the exact text saved right before the last AI compile. */
export const undoCompiledReport = withStoreLock(async function undoCompiledReport(binding, id) {
  const store = loadStore(binding);
  const entry = findReport(store, id);
  if (!isOwnReport(entry?.payload, binding)) {
    return reportError(404, 'report_not_found', '本地无此进展');
  }
  if (entry.payload.status !== 'draft') {
    return reportError(409, 'report_submitted', '已提交的进展无法撤销提炼');
  }
  const backup = entry.lastCompiledBackup;
  if (!backup) {
    return reportError(404, 'no_compile_backup', '没有可撤销的提炼记录');
  }
  entry.lastCompiledRecordIds = backup.previousRecordIds ?? [];
  entry.lastCompiledAt = backup.previousCompiledAt ?? null;
  entry.lastCompiledModel = backup.previousCompiledModel ?? '';
  entry.lastCompiledBackup = null;
  updateDraft(entry, { content: backup.content ?? '' });
  saveStore(store);
  return { status: 200, payload: reportDetail(entry) };
});

/** Submit exactly one local snapshot via the atomic server endpoint. */
export const submitReport = withStoreLock(async function submitReport(binding, id, { signal } = {}) {
  const store = loadStore(binding);
  const entry = findReport(store, id);
  if (!isOwnReport(entry?.payload, binding)) return reportError(404, 'report_not_found', '本地无此进展');
  if (isSubmitted(entry.payload)) return { status: 200, payload: reportDetail(entry) };
  const entryDate = entryDateOrDefault(entry.payload.entry_date, entry.payload.created_at || entry.payload.updated_at);
  const clientId = typeof entry.payload.client_id === 'string' && entry.payload.client_id.trim()
    && !invalidClientId(entry.payload.client_id.trim())
    ? entry.payload.client_id.trim() : `local-legacy-${randomUUID()}`;
  if (entry.payload.entry_date !== entryDate || entry.payload.client_id !== clientId) {
    entry.payload.entry_date = entryDate;
    entry.payload.client_id = clientId;
    // Persist the retry identity before the network call, including lost replies.
    saveStore(store);
  }
  const body = {
    period: entry.payload.period,
    entry_date: entryDate,
    client_id: clientId,
    project: projectId(entry.payload.project),
    content: entry.payload.content,
    summary_records: summaryRecords(entry),
  };
  let submitted;
  try {
    submitted = await serverFetch(binding, '/reports/submit/', {
      method: 'POST', body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    });
  } catch (error) {
    if (!(error instanceof NetworkError)) throw error;
    return reportError(503, 'offline_required', '未收到提交结果。本机草稿已保留，可以重试');
  }
  if (!submitted.ok) {
    const snapshot = submitted.data?.error?.snapshot;
    if (submitted.status === 409 && isOwnReport(snapshot, binding) && isSubmitted(snapshot)) {
      cacheSubmitted(store, snapshot);
      saveStore(store);
    }
    return { status: submitted.status, payload: submitted.data, text: submitted.text };
  }
  const payload = submitted.data;
  if (![200, 201].includes(submitted.status) || !isOwnReport(payload, binding) || !isSubmitted(payload)
      || !Number.isSafeInteger(payload.id) || payload.id <= 0 || !payload.period
      || payload.entry_date !== body.entry_date || payload.client_id !== body.client_id
      || payload.content !== body.content || projectId(payload.project) !== body.project
      || !isDeepStrictEqual(payload.summary_records, body.summary_records)) {
    return reportError(502, 'submission_unconfirmed', '服务器未确认完整进展记录。本机草稿已保留，可以重试');
  }
  const localId = entry.payload.id;
  const cached = store.reports[String(payload.id)];
  const previousIds = [...new Set([localId, ...(entry.previousIds ?? []), ...(cached?.previousIds ?? [])])];
  delete store.reports[localId];
  store.reports[String(payload.id)] = submittedEntry(payload, previousIds);
  store.online = true;
  store.authExpired = false;
  saveStore(store);
  return { status: submitted.status, payload: reportDetail(store.reports[String(payload.id)]) };
});

/** Write the Markdown export under ~/.aecpt/exports; return its path. */
export function exportToFile(store) {
  mkdirSync(EXPORT_DIR, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().slice(0, 10);
  const account = String(store.username || 'account').replace(/[^A-Za-z0-9_.-]/g, '_');
  const path = join(EXPORT_DIR, `aecpt-reports-${account}-${stamp}.md`);
  writeFileSync(path, exportMarkdown(store), { encoding: 'utf8', mode: 0o600 });
  return path;
}

/** Markdown export of the locally visible reports. */
export function exportMarkdown(store) {
  const lines = [
    '# AeCpt 学习/研究进展导出',
    '',
    `导出时间：${new Date().toLocaleString('zh-CN')} · 账号：${store.username} · 最后同步：${store.lastSync ? new Date(store.lastSync).toLocaleString('zh-CN') : '从未'}`,
    '',
  ];
  for (const item of listPayloads(store)) {
    lines.push(`## ${item.period_label || item.period}${item.entry_date ? ` · ${item.entry_date}` : ''} · ${item.author?.full_name || item.author?.username || ''}（#${item.id}）`);
    lines.push('');
    lines.push(`状态：${item.status_display}`);
    if (item.project) lines.push(`项目：${item.project.name || `#${item.project.id}`}`);
    lines.push('');
    lines.push(item.content || '（正文为空）');
    lines.push('');
    for (const f of item.feedback || []) {
      lines.push(`> 反馈 · ${f.author?.full_name || f.author?.username || ''}：${f.content}`);
      lines.push('');
    }
    lines.push('---', '');
  }
  return lines.join('\n');
}
