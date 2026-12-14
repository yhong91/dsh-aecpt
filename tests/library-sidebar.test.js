import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  registerLibrarySidebar, LIBRARY_TAB_ID, LIBRARY_TAB_KIND, LIBRARY_TAB_TITLE,
  LibrarySidebarTitle, LibrarySidebarBody,
} from '../src/client/library-sidebar.js';

// A fake client context exercising the official two-stage registration path
// without a browser: no DOM, no real sidebar, no chat send.
function fakeCtx() {
  const registered = { types: [], bodies: [], titles: [], injects: [], injectDeps: null };
  const sub = {
    sidebarRightTabs: { register(def) { registered.types.push(def); return () => {}; } },
    slots: {
      inject(name, cb) { registered.injects.push(name); return cb(); },
      register(meta, Component) {
        if (meta.name === 'sidebar.right.pane.tab') registered.bodies.push({ meta, Component });
        else if (meta.name === 'sidebar.right.pane.tab.title') registered.titles.push({ meta, Component });
        return () => {};
      },
    },
    sessions: { scope() { return undefined; } },
    layout: { selectPanel() {} },
    effect(fn) { return fn(); },
  };
  const ctx = { ...sub, inject(deps, cb) { registered.injectDeps = deps; cb(sub); } };
  return { ctx, sub, registered };
}

test('constants name the independent library tab', () => {
  assert.equal(LIBRARY_TAB_ID, 'aecpt-library');
  assert.equal(LIBRARY_TAB_KIND, 'aecpt-library');
  assert.equal(LIBRARY_TAB_TITLE, 'AeCpt 文献库');
});

test('registerLibrarySidebar uses the official type + keyed body + keyed title path', () => {
  const { ctx, registered } = fakeCtx();
  registerLibrarySidebar(ctx);
  assert.deepEqual(registered.injectDeps, ['sidebarRightTabs', 'sessions', 'layout']);
  assert.equal(registered.types.length, 1);
  const def = registered.types[0];
  assert.equal(def.id, LIBRARY_TAB_ID);
  assert.equal(def.kind, LIBRARY_TAB_KIND);
  assert.equal(def.title(), LIBRARY_TAB_TITLE);
  assert.equal(def.keepMounted, true);
  assert.equal(def.guide.length, 1);
  assert.equal(def.guide[0].title(), LIBRARY_TAB_TITLE);
  assert.equal(typeof def.guide[0].icon, 'function');
  assert.deepEqual(registered.injects, ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']);
  assert.equal(registered.bodies.length, 1);
  assert.equal(registered.bodies[0].meta.key, LIBRARY_TAB_ID);
  assert.equal(registered.titles.length, 1);
  assert.equal(registered.titles[0].meta.key, LIBRARY_TAB_ID);
});

test('registration degrades gracefully without ctx.inject or without the tab registry', () => {
  // Services present directly (no inject seam): still registers.
  const direct = fakeCtx();
  delete direct.ctx.inject;
  registerLibrarySidebar(direct.ctx);
  assert.equal(direct.registered.types.length, 1);
  // Older DSH without the right-sidebar registry: nothing registered, no throw.
  const bare = { effect(fn) { return fn(); } };
  assert.doesNotThrow(() => registerLibrarySidebar(bare));
});

test('the body factory forwards session props and the title chip renders the library name', () => {
  const { ctx, sub, registered } = fakeCtx();
  registerLibrarySidebar(ctx);
  const Body = registered.bodies[0].Component;
  const el = Body({ sessionId: 's1' });
  assert.equal(el.type, LibrarySidebarBody);
  assert.equal(el.props.sessionId, 's1');
  assert.equal(el.props.sessions, sub.sessions);
  assert.equal(typeof el.props.openWorkbench, 'function');
  const title = LibrarySidebarTitle();
  assert.equal(title.props.children, LIBRARY_TAB_TITLE);
});

test('source wiring: shared panel reuse, explicit citation buttons, distinct BibTeX, no Agentero source', () => {
  const read = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8');
  const clientSrc = read('client.js');
  assert.match(clientSrc, /import \{ registerLibrarySidebar \} from '\.\/library-sidebar\.js';/);
  assert.match(clientSrc, /registerLibrarySidebar\(ctx\);/);
  // The sidebar reuses LibraryPanel rather than duplicating library business logic.
  const sidebarSrc = read('library-sidebar.js');
  assert.match(sidebarSrc, /import \{ LibraryPanel \} from '\.\/library-panel\.js';/);
  assert.match(sidebarSrc, /h\(LibraryPanel,/);
  assert.match(sidebarSrc, /sidebarRightTabs\.register/);
  assert.match(sidebarSrc, /'sidebar\.right\.pane\.tab'/);
  assert.match(sidebarSrc, /'sidebar\.right\.pane\.tab\.title'/);
  // Citation buttons are explicit click handlers; send vs copy is decided by session presence.
  const panelSrc = read('library-panel.js');
  assert.match(panelSrc, /const canSend = Boolean\(sessionId && sendCitation\);/);
  assert.match(panelSrc, /const citeLabel = canSend \? '引用到对话' : '复制引用';/);
  assert.match(panelSrc, /onClick: \(\) => onCite\(paper\)/);
  assert.match(panelSrc, /onClick: citeSelected/);
  assert.match(panelSrc, /const result = await sendCitation\(text\);/);
  // BibTeX copy stays a separate action.
  assert.match(panelSrc, /'复制 BibTeX'/);
  assert.match(panelSrc, /onClick: exportSelected/);
  // No Agentero source or import was copied into this plugin.
  for (const name of ['client.js', 'library-panel.js', 'library-sidebar.js', 'brand.js', 'api.js']) {
    assert.doesNotMatch(read(name), /agentero/i, name);
  }
});

test('review fixes M1/M2/L1-L5 are wired in the panel, sidebar and main workbench', () => {
  const read = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8');
  const panelSrc = read('library-panel.js');
  const sidebarSrc = read('library-sidebar.js');
  const clientSrc = read('client.js');

  // M1: citeSelected resolves ALL selected ids (order + missing fetch + explicit cap)
  // through the shared pure helper, instead of filtering only the current papers.
  assert.match(panelSrc, /import \{ citationMessage, citeFailureMessage, resolveSelectedPapers, CITE_SELECTION_MAX \} from '\.\.\/host\/citation\.js';/);
  assert.match(panelSrc, /resolveSelectedPapers\(\[\.\.\.selected\], papers, id => api\(`\/library\/papers\/\$\{id\}\/`\)\)/);
  assert.doesNotMatch(panelSrc, /\(papers \|\| \[\]\)\.filter\(paper => selected\.has\(paper\.id\)\)/);
  // Toolbar count and the cite button agree on covering the whole selection.
  assert.match(panelSrc, /覆盖全部已选 \$\{selected\.size\} 篇/);

  // L5: one citation text for send, send-failure copy and no-session copy.
  assert.match(panelSrc, /const text = citationMessage\(\[paper\]\);/);
  assert.doesNotMatch(panelSrc, /canSend \? citationMessage/);
  assert.doesNotMatch(panelSrc, /formatCitation/);

  // L4: the manual-copy box is an alert and focuses/selects its textarea.
  assert.match(panelSrc, /function TextFallback\(\{ text, onClose \}\) \{[\s\S]*?ref\.current\.focus\(\); ref\.current\.select\(\);/);
  assert.match(panelSrc, /className: 'aecpt-wb-card aecpt-wb-stack', role: 'alert' \}/);

  // M2: the main workbench panel forwards sessionId + sendCitation (same seam),
  // and the slot entries forward ctx.sessions so a bound Session can send.
  assert.match(clientSrc, /import \{ sendCitation \} from '\.\.\/host\/citation\.js';/);
  assert.match(clientSrc, /const sendLibraryCitation = useCallback\(\s*text => sendCitation\(\{ sessions, sessionId, text \}\),/);
  assert.match(clientSrc, /sessionId, sendCitation: sendLibraryCitation,/);
  assert.match(clientSrc, /sessions: ctx\.sessions/);
  // The main panel must declare the service it reads; otherwise DSH throws
  // "cannot get property sessions without inject" and the whole slot crashes.
  assert.match(clientSrc, /export const inject = \['slots', 'sessions'\]/);

  // L1: a refresh failure after load stays visible and retryable.
  assert.match(sidebarSrc, /const errorBanner = error && h\('div', \{ className: 'aecpt-wb-stack', role: 'alert'/);
  assert.match(sidebarSrc, /onClick: refresh \}, '重试'\)/);
  // L2: useTabInfo is called unconditionally as a stable hook.
  assert.match(sidebarSrc, /const tabInfo = props\.useTabInfo\(\);/);
  assert.doesNotMatch(sidebarSrc, /typeof props\?\.useTabInfo === 'function'/);
  // L3: an inactive body attaches no focus listener.
  assert.match(sidebarSrc, /if \(!active\) return undefined;\s*refresh\(\);\s*window\.addEventListener\('focus', refresh\);/);
});