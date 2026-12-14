/**
 * Pure citation formatting and the scope-addressed conversation send seam.
 *
 * No DOM, no React, no Node builtins: the Host imports it for the `aecpt_library`
 * `cite` action and the browser bundle imports it for the panel's「引用到对话」/
 *「复制引用」buttons, so both share one formatter and one set of failure rules.
 * `sendCitation` takes the sessions service as an argument (never a global) so
 * unit tests exercise every failure path with a fake and no real chat send.
 */

import { paperBlock } from './paper-ref.js';

/** Author list convention shared with the library panels: >4 names shorten to
 * the first three plus「等」. */
export function citationAuthors(authors) {
  const list = Array.isArray(authors) ? authors.map(a => String(a ?? '').trim()).filter(Boolean) : [];
  if (!list.length) return '';
  return list.length > 4 ? `${list.slice(0, 3).join(', ')} 等` : list.join(', ');
}

/** Available identifier links, deduplicated: DOI and arXiv each get a canonical
 * URL; a bare url is used only when neither identifier is present. */
export function citationLinks(paper) {
  const out = [];
  const doi = String(paper?.doi ?? '').trim();
  const arxiv = String(paper?.arxiv_id ?? '').trim();
  const url = String(paper?.url ?? '').trim();
  if (doi) out.push({ label: 'DOI', text: doi, url: `https://doi.org/${doi}` });
  if (arxiv) out.push({ label: 'arXiv', text: arxiv, url: `https://arxiv.org/abs/${arxiv}` });
  if (!doi && !arxiv && /^https?:\/\//i.test(url)) out.push({ label: '链接', text: url, url });
  return out;
}

/** One concise citation: authors (year). title. venue. identifier links.
 * `style` is 'plain' (default) or 'markdown'. Missing fields are omitted, never
 * invented. */
export function formatCitation(paper, style = 'plain') {
  if (!paper || typeof paper !== 'object') return '';
  const markdown = style === 'markdown';
  const authors = citationAuthors(paper.authors);
  const year = paper.year ? `(${paper.year})` : '';
  const title = String(paper.title ?? '').trim() || '（无标题）';
  const venue = String(paper.venue ?? '').trim();
  const links = citationLinks(paper);
  const by = [authors, year].filter(Boolean).join(' ');
  const parts = [];
  if (by) parts.push(`${by}.`);
  parts.push(markdown ? `**${title}**.` : `${title}.`);
  if (venue) parts.push(`${venue}.`);
  if (links.length) {
    parts.push(markdown
      ? links.map(l => `[${l.label}](${l.url})`).join(' · ')
      : links.map(l => `${l.label}: ${l.text}（${l.url}）`).join(' · '));
  }
  return parts.join(' ');
}

/** Several citations: a single paper is unnumbered; multiple are numbered
 * [1]…[n] in the given order, separated by blank lines. */
export function formatCitations(papers, style = 'plain') {
  const list = Array.isArray(papers) ? papers.filter(p => p && typeof p === 'object') : [];
  if (!list.length) return '';
  if (list.length === 1) return formatCitation(list[0], style);
  return list.map((p, i) => `[${i + 1}] ${formatCitation(p, style)}`).join('\n\n');
}

/** The message body sent into a conversation: a short honest header naming the
 * shared library, then the formatted citation(s). */
export function citationMessage(papers, style = 'plain') {
  const list = Array.isArray(papers) ? papers.filter(p => p && typeof p === 'object') : [];
  if (!list.length) return '';
  const head = list.length > 1
    ? `文献引用（${list.length} 篇，来自 AeCpt 公用库）：`
    : '文献引用（来自 AeCpt 公用库）：';
  const blocks = list.map(p => paperBlock(p, 'aecpt-student-paper')).filter(Boolean);
  return [head, formatCitations(list, style), ...blocks].join('\n\n');
}

/**
 * Send one citation text into a Session's conversation through the verified
 * public seam: ctx.sessions.scope(sessionId) -> actx.get('conversation') ->
 * conversation.send(text). Returns a result object instead of throwing so the
 * UI can fall back to copying without ever claiming a send that did not happen.
 * `sessions` is injected (the real service or a test fake); nothing is sent
 * automatically — the caller only invokes this from an explicit button.
 */
export async function sendCitation({ sessions, sessionId, text }) {
  if (!sessionId) return { ok: false, reason: 'no_session' };
  if (!text || !String(text).trim()) return { ok: false, reason: 'empty' };
  if (!sessions || typeof sessions.scope !== 'function') return { ok: false, reason: 'unavailable' };
  let actx;
  try {
    actx = sessions.scope(sessionId);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  const conversation = actx && typeof actx.get === 'function' ? actx.get('conversation') : undefined;
  if (!conversation || typeof conversation.send !== 'function') return { ok: false, reason: 'unavailable' };
  try {
    await conversation.send(String(text));
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: 'failed', error: String(error?.message || error) };
  }
}

/** Honest user-facing explanation for a failed send (never claims success). */
export function citeFailureMessage(result) {
  if (result?.ok) return '';
  switch (result?.reason) {
    case 'no_session': return '当前面板没有关联的对话 Session，无法引用到对话。';
    case 'empty': return '没有可引用的内容。';
    case 'unavailable': return '当前环境不支持发送到对话（会话服务不可用）。';
    case 'failed': return `发送到对话失败：${result.error || '未知错误'}`;
    default: return '发送到对话失败。';
  }
}

/** One citation action covers at most this many selected papers. */
export const CITE_SELECTION_MAX = 20;

/**
 * Resolve every selected id into a paper, in the user's selection order, so a
 * citation covers cross-search choices exactly like the BibTeX export does.
 * Papers already in the visible list are reused; any missing id is fetched
 * through `fetchPaper(id)` (the allowlisted GET /library/papers/<id>/ route).
 * An empty selection or one over `max` is refused with an explicit message —
 * never silently truncated or dropped. `fetchPaper` is injected for testing.
 */
export async function resolveSelectedPapers(ids, visiblePapers, fetchPaper, max = CITE_SELECTION_MAX) {
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) throw new Error('没有选中的论文');
  if (list.length > max) {
    throw new Error(`一次最多引用 ${max} 篇，当前已选 ${list.length} 篇，请减少选择后再引用`);
  }
  const byId = new Map((Array.isArray(visiblePapers) ? visiblePapers : []).map(p => [p.id, p]));
  const chosen = [];
  for (const id of list) {
    const paper = byId.get(id);
    chosen.push(paper || await fetchPaper(id));
  }
  return chosen;
}