// Logos from simple-icons, with simple line icons where simple-icons has none.
import * as simpleIcons from 'simple-icons';

const norm = (s) => String(s).toLowerCase().replace(/\+/g, 'plus').replace(/\./g, 'dot').replace(/[^a-z0-9]/g, '');

const ALIASES = {
  java: 'openjdk',
  css3: 'css',
  html: 'html5',
  node: 'nodedotjs',
  nodejs: 'nodedotjs',
  email: 'gmail',
  sql: 'mysql',
};

const bySlug = new Map();
for (const icon of Object.values(simpleIcons)) {
  if (!icon || typeof icon !== 'object' || !icon.path) continue;
  bySlug.set(icon.slug, icon);
  if (!bySlug.has(norm(icon.title))) bySlug.set(norm(icon.title), icon);
}

// Line icons on a 24x24 grid, drawn with a stroke.
const LINE = {
  code: '<path d="M8 6 2 12l6 6M16 6l6 6-6 6M13.5 4l-3 16"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.5 10.5V17M7.5 7v.5M11.5 17v-6.5M11.5 13.5c0-3.5 5-3.5 5 0V17"/>',
  cloud: '<path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.5 10.2 4 4 0 0 0 7 18Z"/>',
  email: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 6.5 9 6.5 9-6.5"/>',
};
const LINE_FOR = { linkedin: 'linkedin', email: 'email', mail: 'email', aws: 'cloud', amazonwebservices: 'cloud' };

/** SVG markup for a logo of `size` px at (x, y), filled with `color`. */
export function icon(name, x, y, size, color, { line = false } = {}) {
  const key = norm(name);
  const s = size / 24;
  const lineKey = LINE_FOR[key];
  const found = !line && !lineKey && bySlug.get(ALIASES[key] ?? key);
  if (found) {
    return `<g transform="translate(${x} ${y}) scale(${s})" fill="${color}"><path d="${found.path}"/></g>`;
  }
  const body = LINE[lineKey ?? 'code'];
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${color}" stroke-width="${(1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}
