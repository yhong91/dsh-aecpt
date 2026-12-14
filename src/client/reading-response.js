import React from 'react';
import { recommendedPapers, responseBlock, responseIn, readingStatus } from '../host/reading.js';
import { ReportMarkdown } from './report-markdown.js';

const { createElement: h, useState } = React;
function Answer({ item, source, reports, username, busy, onAppend, draftsByPaper, draftKey }) {
  const [draft, setDraft] = useState(() => draftsByPaper.get(draftKey) || { text: '', target: '' });
  const { text, target } = draft;
  function update(patch) {
    const next = { ...draft, ...patch };
    if (next.text || next.target) draftsByPaper.set(draftKey, next);
    else draftsByPaper.delete(draftKey);
    setDraft(next);
  }
  function discard() {
    if (draftsByPaper.get(draftKey) === draft) draftsByPaper.delete(draftKey);
  }
  const drafts = reports.filter(row => row.status === 'draft' && row.author?.username === username);
  const published = readingStatus(source, item, reports);
  const existing = drafts.filter(row => responseIn(item, row.content));
  const preview = responseBlock(item, text);
  const selected = drafts.find(row => row.id === target);
  const description = item.ref.title || `文献 ${item.ref.id}`;
  if (published.length || existing.length) {
    return h('p', { className: 'aecpt-wb-muted' }, description, ' · ', [
      ...published.map(match => `${match.period} 已提交阅读小结`),
      ...existing.map(row => `${row.period_label || row.period} 已有本地小结，可在草稿中编辑或删除`),
    ].join(' · '));
  }
  return h('details', { className: 'aecpt-wb-stack' },
    h('summary', { style: { cursor: 'pointer', color: 'var(--dsw-alias-link)' } }, '写阅读小结 · ' + description),
    h('strong', null, item.question),
    h('p', { className: 'aecpt-wb-muted' }, '只填写愿意分享的内容。个人笔记和批注不会自动加入。切换周报时暂存输入，关闭工作台、刷新页面或换账号会清除未加入草稿的文字。'),
    h('textarea', { className: 'aecpt-wb-input', rows: 4, value: text, maxLength: 4000, disabled: busy,
      'aria-label': '阅读小结 · ' + description, placeholder: '论文的证据如何回应导师的问题？下一步准备怎样验证？',
      onChange: event => update({ text: event.target.value }) }),
    preview && h('div', null, h('strong', null, '将加入周报的内容'), h(ReportMarkdown, { value: preview })),
    h('label', null, '目标草稿', h('select', { className: 'aecpt-wb-input', value: target, disabled: busy,
      onChange: e => update({ target: e.target.value }) },
      h('option', { value: '' }, '新建草稿并选择教学周'),
      drafts.map(row => h('option', { key: row.id, value: row.id }, row.period_label || row.period)))),
    h('button', { type: 'button', className: 'aecpt-wb-btn-ghost', disabled: busy || !preview || (!!target && !selected),
      onClick: () => onAppend(item, text, selected, discard) }, selected ? '追加并保存到本地草稿' : '带入新建草稿'),
    h('p', { className: 'aecpt-wb-muted' }, '可在正文中修改或删除，提交整份周报后导师才能看到。'));
}
export function ReadingResponse({ feedback, source, ...props }) {
  if (!props.username || source.author?.username !== props.username || !['submitted', 'reviewed'].includes(source.status)) return null;
  return recommendedPapers(feedback).map(item => {
    const draftKey = JSON.stringify([props.bindingId, source.id, item.feedbackId, item.ref.id, item.ref.hash]);
    return h(Answer, { key: draftKey, draftKey, item, source, ...props });
  });
}
