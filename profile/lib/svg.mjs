// Shared pieces for every card: colours, fonts, animation classes and the card frame.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);

export const THEMES = {
  light: {
    mode: 'light',
    bg: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    sub: '#7A5E5A',
    sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
  },
  dark: {
    mode: 'dark',
    bg: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    sub: '#A98F8B',
    sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
  },
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Seven shades from empty to full, interpolated through the five square colours. */
export function ramp7(theme) {
  const stops = theme.sq.map(hex);
  return Array.from({ length: 7 }, (_, i) => {
    const t = (i * (stops.length - 1)) / 6;
    const a = Math.floor(t);
    const b = Math.min(a + 1, stops.length - 1);
    const f = t - a;
    return toHex(stops[a].map((v, k) => v + (stops[b][k] - v) * f));
  });
}

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Seeded random numbers, so the cards look the same on every render. */
export function rng(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) >>> 0);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fontFiles = {
  400: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'),
  700: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'),
};
const fontCache = {};
async function fontBuffer(weight) {
  fontCache[weight] ??= await readFile(fontFiles[weight]);
  return fontCache[weight];
}

/** Advance width of JetBrains Mono is 0.6em. */
export const textWidth = (s, size) => String(s).length * size * 0.6;

/**
 * One card. Collects its SVG parts, the letters it uses (for the font subset)
 * and wraps everything in a frame with the animation styles.
 */
export class Card {
  constructor({ width, height, theme, period = 12, sample = false }) {
    Object.assign(this, { width, height, theme, period, sample });
    this.parts = [];
    this.chars = { 400: new Set(), 700: new Set() };
    this.extraCss = '';
  }

  add(s) {
    this.parts.push(s);
    return this;
  }

  /** Animation attributes: class plus a delay so the build ripples across the card. */
  anim(cls, delay) {
    const d = (delay % this.period).toFixed(2);
    return ` class="${cls}" style="animation-delay:${d}s"`;
  }

  text(str, x, y, { size = 16, weight = 400, fill = this.theme.text, anchor, cls, delay = 0, extra = '' } = {}) {
    for (const ch of String(str)) this.chars[weight].add(ch);
    const a = anchor ? ` text-anchor="${anchor}"` : '';
    const w = weight === 700 ? ' font-weight="700"' : '';
    const an = cls ? this.anim(cls, delay) : '';
    return `<text x="${r(x)}" y="${r(y)}" font-size="${size}"${w} fill="${fill}"${a}${an}${extra}>${esc(str)}</text>`;
  }

  /** Title in the top-left corner of a card. */
  title(str, sub) {
    let s = this.text(str, 40, 54, { size: 22, weight: 700 });
    if (sub) s += this.text(sub, 40 + textWidth(str, 22) + 14, 54, { size: 15, fill: this.theme.sub });
    return this.add(s);
  }

  async render() {
    const t = this.theme;
    if (this.sample) {
      const label = 'Sample data';
      const w = textWidth(label, 13) + 20;
      this.add(
        `<rect x="${r(this.width - 24 - w)}" y="30" width="${r(w)}" height="26" rx="6" fill="none" stroke="${t.border}"/>` +
          this.text(label, this.width - 24 - w / 2, 48, { size: 13, fill: t.sub, anchor: 'middle' }),
      );
    }
    const faces = [];
    for (const weight of [400, 700]) {
      const chars = [...this.chars[weight]].join('');
      if (!chars) continue;
      const sub = await subsetFont(await fontBuffer(weight), chars, { targetFormat: 'woff2' });
      faces.push(
        `@font-face{font-family:J;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`,
      );
    }
    const T = this.period;
    const css = `${faces.join('')}
text{font-family:J,ui-monospace,monospace}
.p,.f,.d,.x,.s,.l,.w,.g{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-timing-function:cubic-bezier(.2,.8,.2,1);transform-box:fill-box;transform-origin:center}
.p{animation-name:p}.f{animation-name:f}.d{animation-name:d}.x{animation-name:x}.s{animation-name:s}.l{animation-name:l}
@keyframes p{0%{opacity:0;transform:scale(.3)}4%,86%{opacity:1;transform:scale(1)}92%,100%{opacity:0;transform:scale(.3)}}
@keyframes f{0%{opacity:0}4%,86%{opacity:1}92%,100%{opacity:0}}
@keyframes d{0%{opacity:0;transform:translateY(-48px)}5%,86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
@keyframes x{0%{opacity:0;transform:scaleX(0)}5%,86%{opacity:1;transform:scaleX(1)}92%,100%{opacity:0;transform:scaleX(0)}}
@keyframes s{0%{opacity:0;transform:translateX(-18px)}5%,86%{opacity:1;transform:translateX(0)}92%,100%{opacity:0;transform:translateX(0)}}
@keyframes l{0%{stroke-dashoffset:1;opacity:1}22%,86%{stroke-dashoffset:0;opacity:1}92%,100%{stroke-dashoffset:0;opacity:0}}
.l{stroke-dasharray:1}
${this.extraCss}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}">
<style>${css}</style>
<rect x="1" y="1" width="${this.width - 2}" height="${this.height - 2}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
${this.parts.join('\n')}
</svg>
`;
  }
}

/** Round to one decimal for compact output. */
export const r = (n) => Math.round(n * 10) / 10;

export function wrap(text, maxChars, maxLines = 2) {
  const words = String(text).split(/\s+/);
  const lines = [''];
  for (const word of words) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = word;
    else if ((cur + ' ' + word).length <= maxChars) lines[lines.length - 1] = cur + ' ' + word;
    else lines.push(word);
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, maxChars - 3).replace(/\s+\S*$/, '') + '...';
  }
  return lines;
}
