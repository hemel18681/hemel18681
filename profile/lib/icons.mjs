import * as simpleIcons from 'simple-icons';

// Simple line icons (24x24, stroke only) for tools that simple-icons doesn't carry.
const LINE_ICONS = {
  aws: 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.1 4.5 4.5 0 0 0 7 18Z M8 21.5c2.6 1.2 5.4 1.2 8 0 M15.5 20.2l.9 1.3-1.5.4',
  ecs: 'M4 7l4-2 4 2v5l-4 2-4-2Z M12 7l4-2 4 2v5l-4 2-4-2Z M8 14l4-2 4 2v5l-4 2-4-2Z',
  apigateway: 'M3 5v14 M21 5v14 M7 9h10 M14 6l3 3-3 3 M17 15H7 M10 12l-3 3 3 3',
  sqs: 'M3 8h18v8H3Z M8 8v8 M13 8v8 M18 8v8 M1 12h1 M22 12h1',
  sns: 'M12 13a1.5 1.5 0 1 0 0-.01 M8.5 16.5a5 5 0 0 1 0-7 M15.5 9.5a5 5 0 0 1 0 7 M5.6 19.4a9 9 0 0 1 0-12.8 M18.4 6.6a9 9 0 0 1 0 12.8',
  lambda: 'M6 4h4l8 16 M11.5 10.5L6 20',
  s3: 'M4 6c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3Z M4 6l1.8 13c.3 1.4 3 2 6.2 2s5.9-.6 6.2-2L20 6',
  linkedin: 'M4 4h16v16H4Z M8 10v6 M8 7.2v.1 M12 16v-6 M12 12.5c0-1.5 1-2.5 2.2-2.5s1.8.9 1.8 2.4V16',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M3 12h18 M12 3c2.5 2.6 3.6 5.6 3.6 9s-1.1 6.4-3.6 9c-2.5-2.6-3.6-5.6-3.6-9S9.5 5.6 12 3Z',
  mail: 'M3 6h18v12H3Z M3 7l9 6 9-6',
  code: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M13.5 5l-3 14',
};

/**
 * Looks up a logo. `id` is a simple-icons slug ("nodedotjs") or "line:<name>".
 * Returns { kind: 'fill' | 'line', path, hex }.
 */
export function getIcon(id) {
  if (id.startsWith('line:')) {
    const name = id.slice(5);
    const path = LINE_ICONS[name];
    if (!path) throw new Error(`No line icon called "${name}".`);
    return { kind: 'line', path, hex: null };
  }
  const key = 'si' + id.charAt(0).toUpperCase() + id.slice(1);
  const icon = simpleIcons[key];
  if (!icon) return { kind: 'line', path: LINE_ICONS.code, hex: null };
  return { kind: 'fill', path: icon.path, hex: '#' + icon.hex };
}
