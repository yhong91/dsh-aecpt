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
  return '提交冲突：该教学周已有服务器提交。已显示服务器已提交版本；本机草稿仍保留，请核对后决定保留草稿或以已提交版本为准。';
}

/** Submit button hint. Independent of the active report tab: it shows on both
 * 完整周报 and 本周汇总 so the student always knows why submit is disabled. */
export function submitHintFor({ changedBody, hasReportBody, offline }) {
  if (changedBody) return '请先保存草稿';
  if (!hasReportBody) return '请先提炼或编写完整周报正文';
  if (offline) return '提交需要在线连接';
  return '';
}