import React from 'react';

const h = React.createElement;

/** Pure geometric AeCpt student mark (Aesthetic ∩ Computing dual-ring + spark).
 * Shared by the workbench header, the plugin-bar icon and the library tab. */
export function AeCptIcon({ size = 18 } = {}) {
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: '1.6',
    strokeLinecap: 'round', strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'block' },
  },
    h('circle', { cx: '9.2', cy: '12', r: '5.6' }),
    h('circle', { cx: '14.8', cy: '12', r: '5.6' }),
    h('path', {
      d: 'M12 9.8l.5 1.7 1.7.5-1.7.5-.5 1.7-.5-1.7-1.7-.5 1.7-.5.5-1.7Z',
      fill: 'currentColor', stroke: 'none',
    }),
  );
}

/** Open-book glyph for the「AeCpt 文献库」right-sidebar tab and its guide entry.
 * Inherits the host theme through currentColor; no hardcoded colours. */
export function LibraryIcon({ size = 18 } = {}) {
  return h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: '1.6',
    strokeLinecap: 'round', strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'block' },
  },
    h('path', { d: 'M12 6.5C10.6 5.4 8.7 4.8 6.5 4.8c-1.2 0-2.3.2-3.3.5v12.4c1-.3 2.1-.5 3.3-.5 2.2 0 4.1.6 5.5 1.7' }),
    h('path', { d: 'M12 6.5c1.4-1.1 3.3-1.7 5.5-1.7 1.2 0 2.3.2 3.3.5v12.4c-1-.3-2.1-.5-3.3-.5-2.2 0-4.1.6-5.5 1.7' }),
    h('path', { d: 'M12 6.5v12.4' }),
  );
}