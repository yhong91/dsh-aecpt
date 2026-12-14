import React from 'react';
import { LibraryPanel } from './library-panel.js';
import { api } from './api.js';
import { LibraryIcon } from './brand.js';
import { sendCitation } from '../host/citation.js';

const h = React.createElement;
const { useCallback, useEffect, useRef, useState } = React;

/** Implementation identity in the right-sidebar tab system, and the key its
 * body and title register under (official two-stage public path). */
export const LIBRARY_TAB_ID = 'aecpt-library';
/** Page kind named by ctx.sidebarRight.openTab / the guide entry. */
export const LIBRARY_TAB_KIND = 'aecpt-library';
export const LIBRARY_TAB_TITLE = 'AeCpt 文献库';

const wrap = inner => h('div', { className: 'aecpt-wb-page' },
  h('div', { className: 'aecpt-workbench aecpt-wb' }, inner));

/**
 * Independent right-sidebar「AeCpt 文献库」tab body. Reuses the same LibraryPanel
 * and Host proxy/binding contract as the workbench's 论文库 tab — no duplicate
 * business logic. It loads its own connection status (the tab mounts independently
 * of the main panel), echoes the binding id on every call, and reloads when the
 * Host reports a binding change. When a Session is bound (session-scoped slot
 * props supply sessionId), citations can be sent into that conversation; without
 * one the panel falls back to copying. Nothing is sent automatically.
 */
export function LibrarySidebarBody(props) {
  const sessionId = props?.sessionId || '';
  const sessions = props?.sessions;
  const openWorkbench = props?.openWorkbench;
  // L2: useTabInfo is the framework-injected stable hook for this seat; call it
  // unconditionally on every render (never behind a typeof guard).
  const tabInfo = props.useTabInfo();
  const active = Boolean(tabInfo?.tab?.visible);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const bindingRef = useRef(null);
  const refreshRef = useRef(null);

  const papi = useCallback(async (path, options) => {
    try {
      return await api(path, options, bindingRef.current);
    } catch (e) {
      if (e.code === 'binding_changed') void refreshRef.current?.();
      throw e;
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const st = await api('/status');
      bindingRef.current = st.connected ? st.bindingId : null;
      setStatus(st);
      setError('');
    } catch (e) {
      setError(String(e.message || e));
    }
  }, []);
  refreshRef.current = refresh;

  useEffect(() => { refresh(); }, [refresh]);
  // L3: only the visible tab re-checks on focus; an inactive (background or
  // collapsed) body attaches no focus listener.
  useEffect(() => {
    if (!active) return undefined;
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [active, refresh]);

  const sendToConversation = useCallback(
    text => sendCitation({ sessions, sessionId, text }),
    [sessions, sessionId],
  );

  // L1: a refresh failure after the panel has loaded stays visible and retryable
  // instead of being swallowed behind the already-rendered content.
  const errorBanner = error && h('div', { className: 'aecpt-wb-stack', role: 'alert', style: { marginBottom: 12 } },
    h('p', { className: 'aecpt-wb-error' }, error),
    h('div', null, h('button', { type: 'button', className: 'aecpt-wb-btn-ghost', onClick: refresh }, '重试')));

  if (!status) {
    return wrap(error
      ? errorBanner
      : h('p', { className: 'aecpt-wb-muted', role: 'status' }, '加载中…'));
  }

  if (!status.connected) {
    return wrap(h(React.Fragment, null,
      errorBanner,
      h('div', { className: 'aecpt-wb-card aecpt-wb-stack' },
        h('p', { style: { fontWeight: 600 } }, LIBRARY_TAB_TITLE),
        h('p', { className: 'aecpt-wb-muted' }, '尚未连接工作台服务器。连接后即可检索、下载与引用课题组公用论文库。'),
        h('div', null, h('button', {
          type: 'button', className: 'aecpt-wb-btn', onClick: () => openWorkbench?.(),
        }, '打开工作台连接')))));
  }

  return wrap(h(React.Fragment, null,
    errorBanner,
    h(LibraryPanel, {
      key: status.bindingId || 'library',
      api: papi, bindingId: status.bindingId, active,
      sessionId, sendCitation: sendToConversation,
    })));
}

/** Live chip title for the tab (and a floating panel's header). */
export function LibrarySidebarTitle() {
  return h('span', null, LIBRARY_TAB_TITLE);
}

/**
 * Register the tab through the official public path only: the static type into
 * ctx.sidebarRightTabs (with a guide entry so it is independently discoverable
 * and openable), the body into the keyed `sidebar.right.pane.tab` seat, and the
 * chip title into `sidebar.right.pane.tab.title`, all under LIBRARY_TAB_ID.
 *
 * The registration is optional: it rides ctx.inject so profiles without the
 * right-sidebar tab registry (e.g. older DSH) keep the workbench panel and simply
 * skip this surface, never blocking the rest of the plugin.
 */
export function registerLibrarySidebar(ctx) {
  const register = libCtx => {
    libCtx.effect(() => libCtx.sidebarRightTabs.register({
      id: LIBRARY_TAB_ID,
      kind: LIBRARY_TAB_KIND,
      title: () => LIBRARY_TAB_TITLE,
      keepMounted: true,
      guide: [{
        id: 'aecpt-library',
        order: 47,
        title: () => LIBRARY_TAB_TITLE,
        description: () => '课题组公用论文库：检索、下载 PDF 与引用到对话',
        icon: LibraryIcon,
      }],
    }));
    libCtx.effect(() => libCtx.slots.inject('sidebar.right.pane.tab', () => libCtx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: LIBRARY_TAB_ID,
    }, props => h(LibrarySidebarBody, {
      ...props,
      sessions: libCtx.sessions,
      openWorkbench: () => libCtx.layout?.selectPanel?.('aecpt'),
    }))));
    libCtx.effect(() => libCtx.slots.inject('sidebar.right.pane.tab.title', () => libCtx.slots.register({
      name: 'sidebar.right.pane.tab.title',
      key: LIBRARY_TAB_ID,
    }, LibrarySidebarTitle)));
  };
  if (typeof ctx.inject === 'function') {
    ctx.inject(['sidebarRightTabs', 'sessions', 'layout'], register);
  } else if (ctx.sidebarRightTabs && ctx.slots) {
    register(ctx);
  }
}