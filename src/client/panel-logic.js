/**
 * Pure workbench panel logic shared by the UI and unit tests (no DOM/React).
 * Keeping the update-entry state machine and the submit-conflict guidance
 * here makes the review regressions testable without a browser.
 */

/** The version an explicit update may install right now, or null. Always read
 * from the latest check so a retry never reuses a stale target. */
export function updateTarget(info) {
  return info?.updateAvailable && typeof info.target === 'string' && info.target ? info.target : null;
}

/**
 * View state for the header update entry.
 * - `phase` is the dialog lifecycle: confirm | updating | done | failed | reloading.
 * - `restartPending` ({ to }) is set once an update answered restart-required;
 *   it wins over any offered version so the panel never offers a second update
 *   while the installed one waits for a DSH restart.
 * - A successful `applied` update hides the stale button until a re-check
 *   offers a genuinely newer target.
 */
export function updateEntryState({ info, phase, result, restartPending, dialogOpen }) {
  if (restartPending?.to) return { mode: 'restart', to: restartPending.to };
  if (!dialogOpen) {
    if (phase === 'updating') return { mode: 'updating' };
    if (phase === 'reloading') return { mode: 'reloading' };
    if (phase === 'failed') return { mode: 'failed' };
  }
  const target = updateTarget(info);
  if (!target) return { mode: 'hidden' };
  if (phase === 'done' && result && !result.restartRequired && result.to === target) {
    return { mode: 'hidden' };
  }
  return { mode: 'button', target, current: info.current || '' };
}

/** Guidance shown when the server already holds a different submitted report
 * for the week. The Host caches that submitted copy and keeps the local draft;
 * the panel refreshes the list so the student can compare both. */
export function submitConflictNotice(error) {
  if (error?.code !== 'report_submission_conflict') return null;
  return '提交冲突：该进展记录已有不同提交。已显示服务器已提交版本；本机草稿仍保留，请核对后决定保留草稿或以已提交版本为准。';
}

/** Fold the navigation by teaching week, then by dated record. Never use the
 * period as a unique key or collapse several entries into one row. */
export function reportNavigationGroups(reports = []) {
  const groups = new Map();
  for (const report of reports) {
    const period = String(report.period || '');
    if (!groups.has(period)) groups.set(period, {
      period, label: report.period_label || period, entries: [],
    });
    groups.get(period).entries.push(report);
  }
  return [...groups.values()]
    .map(group => ({
      ...group,
      entries: group.entries.sort((a, b) =>
        String(b.entry_date || '').localeCompare(String(a.entry_date || ''))
        || String(b.submitted_at || b.updated_at || b.created_at || '').localeCompare(String(a.submitted_at || a.updated_at || a.created_at || ''))
        || String(b.id).localeCompare(String(a.id), undefined, { numeric: true })),
    }))
    .sort((a, b) => {
      const latest = group => group.entries[0];
      return String(latest(b)?.entry_date || latest(b)?.submitted_at || latest(b)?.updated_at || latest(b)?.created_at || '')
        .localeCompare(String(latest(a)?.entry_date || latest(a)?.submitted_at || latest(a)?.updated_at || latest(a)?.created_at || ''))
        || b.period.localeCompare(a.period);
    });
}

export function entryDateLabel(report) {
  return report?.entry_date ? report.entry_date.slice(5) : '日期未记录';
}

/** Submit button hint. Independent of the active report tab: it shows on both
 * 进展正文 and 过程汇总 so the student always knows why submit is disabled. */
export function submitHintFor({ changedBody, hasReportBody, offline }) {
  if (changedBody) return '请先保存草稿';
  if (!hasReportBody) return '请先提炼或编写进展正文';
  if (offline) return '提交需要在线连接';
  return '';
}
