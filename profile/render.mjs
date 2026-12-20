// Draws every profile card in light and dark into profile/cards/ and writes README.md.
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Card, THEMES, ramp7, rng, textWidth, wrap, r } from './lib/svg.mjs';
import { pixelWord } from './lib/pixelfont.mjs';
import { icon } from './lib/icons.mjs';
import { loadData, languageShares, streaks, compact, shortDate, fullDate, monthName } from './lib/data.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const data = await loadData(join(here, 'data', 'github.json'), config.username);
// Squares per side in the photo grid (the guide's default is 40).
const PHOTO_GRID = Math.max(16, Math.min(72, Number(config.photo?.grid) || 40));
const accent = (t) => (t.mode === 'light' ? t.sq[3] : t.sq[4]);

// ---------- Photo: 40x40 grid of shade levels ----------

async function faceLevels() {
  const { file, crop = { left: 0, top: 0, size: 1 }, mask = 'auto', bgTolerance = 22, contrast: photoContrast = 0, shading = 'linear' } = config.photo ?? {};
  const N = PHOTO_GRID;
  const empty = { light: new Array(N * N).fill(0), dark: new Array(N * N).fill(0) };
  let input;
  try {
    input = await readFile(join(here, file ?? 'avatar.jpg'));
  } catch {
    console.warn('No photo found at profile/avatar.jpg: the header will show an empty grid.');
    return empty;
  }
  const meta = await sharp(input).rotate().metadata();
  const short = Math.min(meta.width, meta.height);
  const size = Math.round(Math.min(1, crop.size) * short);
  const left = Math.max(0, Math.min(meta.width - size, Math.round(crop.left * meta.width)));
  const top = Math.max(0, Math.min(meta.height - size, Math.round(crop.top * meta.height)));
  const cropped = () => sharp(input).rotate().extract({ left, top, width: size, height: size }).toColourspace('b-w');
  // Enhanced brightness, used for the shades: local contrast and sharpening bring out eyes, brows and lips.
  const work = Math.max(N * 8, Math.min(size, 640));
  let enhanced = cropped().resize(work, work, { fit: 'fill' });
  if (photoContrast > 0) {
    enhanced = enhanced
      .clahe({ width: Math.round(work / 6), height: Math.round(work / 6), maxSlope: photoContrast })
      .sharpen({ sigma: work / 160 });
  }
  const enhancedFull = await enhanced.png().toBuffer();
  const { data: ex } = await sharp(enhancedFull).resize(N, N, { fit: 'fill', kernel: 'mitchell' }).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });

  // Which squares are background: outside an oval, or (auto) close to the photo's border colour and connected to the edge.
  const bg = new Array(N * N).fill(false);
  if (mask === 'ellipse') {
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c = (N - 1) / 2;
        const dx = (x - c) / (N * 0.39);
        const dy = (y - c) / (N * 0.51);
        bg[y * N + x] = dx * dx + dy * dy > 1;
      }
  } else {
    // Background colour: the median of the whole photo's outer border.
    const B = 200;
    const { data: whole } = await sharp(input).rotate().toColourspace('b-w').resize(B, B, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const border = [];
    for (let i = 0; i < B; i++) border.push(whole[i], whole[(B - 1) * B + i], whole[i * B], whole[i * B + B - 1]);
    border.sort((a, b) => a - b);
    const ref = border[border.length >> 1];
    // Flood fill at 4x the grid resolution, then a square is background if most of it is.
    const M = N * 4;
    const { data: hi } = await cropped().resize(M, M, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const seen = new Uint8Array(M * M);
    const queue = [];
    for (let i = 0; i < M; i++) queue.push(i, M * (M - 1) + i, i * M, i * M + M - 1);
    while (queue.length) {
      const i = queue.pop();
      if (seen[i] || Math.abs(hi[i] - ref) > bgTolerance) continue;
      seen[i] = 1;
      const x = i % M;
      if (x > 0) queue.push(i - 1);
      if (x < M - 1) queue.push(i + 1);
      if (i >= M) queue.push(i - M);
      if (i < M * (M - 1)) queue.push(i + M);
    }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let n = 0;
        for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) n += seen[(y * 4 + v) * M + x * 4 + u];
        bg[y * N + x] = n >= 8;
      }
  }

  // Shades: 'linear' keeps the photo's own light and dark; 'even' spreads the face evenly over all six shades.
  const fg = [...ex].filter((_, i) => !bg[i]).sort((a, b) => a - b);
  const cuts = [1, 2, 3, 4, 5].map((k) => fg[Math.floor((fg.length * k) / 6)] ?? 0);
  const lo = fg[Math.floor(fg.length * 0.03)] ?? 0;
  const hi = fg[Math.floor(fg.length * 0.97)] ?? 255;
  const rank = (v) =>
    shading === 'even'
      ? cuts.filter((c) => v > c).length
      : Math.round(Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo))) * 5); // 0 (darkest) .. 5 (brightest)
  const out = { light: [], dark: [] };
  for (let i = 0; i < N * N; i++) {
    if (bg[i]) {
      out.light.push(0);
      out.dark.push(0);
      continue;
    }
    const k = rank(ex[i]);
    out.light.push(6 - k); // dark features are strong on a light card
    out.dark.push(1 + k); // light features glow on a dark card
  }
  return out;
}

// ---------- Cards ----------

async function headerCard(theme, face) {
  const c = new Card({ width: 1280, height: 420, theme, period: 13 });
  const shades = ramp7(theme);
  const rand = rng(config.username + ':header');

  // Photo
  const N = PHOTO_GRID, step = 340 / N, cell = step * 0.82, px0 = 48, py0 = 40;
  let s = '';
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const lvl = face[theme.mode][y * N + x];
      s += `<rect x="${r(px0 + x * step)}" y="${r(py0 + y * step)}" width="${r(cell)}" height="${r(cell)}" rx="${r(cell * 0.22)}" fill="${shades[lvl]}"${c.anim('p', 0.1 + ((x + y) * 0.8) / N + rand() * 0.12)}/>`;
    }
  c.add(`<g>${s}</g>`);

  // Name on a contribution grid
  const word = pixelWord(config.headerName.slice(0, 8));
  const rows = 9;
  const cols = Math.max(41, word.width + 6);
  const gx = 440, gw = 800, gy = 56;
  const gstep = gw / cols;
  const gcell = gstep * 0.8;
  const ox = Math.floor((cols - word.width) / 2);
  const lit = new Set(word.cells.map(([x, y]) => `${x + ox},${y + 1}`));
  const pos = (x, y) => `x="${r(gx + x * gstep)}" y="${r(gy + y * gstep)}" width="${r(gcell)}" height="${r(gcell)}" rx="${r(gcell * 0.2)}"`;
  let base = '', noise = '', over = '', clip = '';
  const nameStart = 1.7;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const v = rand();
      const lvl = v < 0.45 ? 0 : v < 0.7 ? 1 : v < 0.85 ? 2 : v < 0.95 ? 3 : 4;
      const d = 0.1 + x * 0.018 + rand() * 0.15;
      base += `<rect ${pos(x, y)} fill="${theme.sq[0]}"${c.anim('p', d)}/>`;
      if (lit.has(`${x},${y}`)) {
        over += `<rect ${pos(x, y)} fill="${theme.sq[3]}"${c.anim('p', nameStart + (x - ox) * 0.045 + y * 0.015)}/>`;
        clip += `<rect ${pos(x, y)}/>`;
      }
      // the random contribution graph: shown while building, gone once the name is lit
      if (lvl > 0) noise += `<rect ${pos(x, y)} fill="${theme.sq[lvl]}"${c.anim('g', d)}/>`;
    }
  c.extraCss += `.g{animation-name:g;opacity:0}@keyframes g{0%{opacity:0;transform:scale(.3)}3%{opacity:1;transform:scale(1)}${r(((nameStart + 0.4) / 13) * 100)}%{opacity:1;transform:scale(1)}${r(((nameStart + 1.4) / 13) * 100)}%,100%{opacity:0;transform:scale(1)}}`;
  const sweepW = gw + 260;
  c.extraCss += `.w{animation-name:w;opacity:0}@keyframes w{0%{opacity:0;transform:translateX(0)}2%{opacity:1}20%{opacity:1;transform:translateX(${sweepW}px)}22%,100%{opacity:0;transform:translateX(${sweepW}px)}}`;
  const sweepDelay = nameStart + word.width * 0.045 + 0.4;
  c.add(`<g>${base}</g><g>${noise}</g><g>${over}</g>`);
  c.add(
    `<defs><clipPath id="nm">${clip}</clipPath><linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>` +
      `<g clip-path="url(#nm)"><rect x="${gx - 200}" y="${gy}" width="160" height="${r(rows * gstep)}" fill="url(#sw)"${c.anim('w', sweepDelay)}/></g>`,
  );

  // Role, tagline and location
  const role = config.role ?? '';
  const roleSize = Math.min(34, gw / Math.max(1, role.length * 0.6));
  const ty = gy + rows * gstep + 54;
  c.add(c.text(role, gx, ty, { size: roleSize, weight: 700, cls: 's', delay: sweepDelay }));
  let ny = ty + 40;
  if (config.tagline) {
    const tagSize = Math.min(21, gw / Math.max(1, config.tagline.length * 0.6));
    c.add(c.text(config.tagline, gx, ny, { size: tagSize, cls: 's', delay: sweepDelay + 0.15 }));
    ny += 38;
  }
  const line = [`@${config.username}`, config.location].filter(Boolean).join('  ·  ');
  c.add(c.text(line, gx, ny, { size: 19, fill: theme.sub, cls: 's', delay: sweepDelay + 0.3 }));
  return c;
}

function aboutCard(theme) {
  const items = config.about ?? [];
  const rowH = 58, y0 = 124;
  const c = new Card({ width: 1280, height: y0 + Math.max(1, items.length) * rowH + 6, theme, period: 12 });
  c.title('About', '$ git log --graph');
  const nodeX = 62;
  const drawTime = 0.22 * c.period;
  if (items.length > 1) {
    const yA = y0 - 6, yB = y0 + (items.length - 1) * rowH - 6;
    c.add(`<path d="M${nodeX} ${yA}V${yB}" stroke="${theme.sq[2]}" stroke-width="3" fill="none" pathLength="1"${c.anim('l', 0.2)}/>`);
  }
  items.forEach((item, i) => {
    const y = y0 + i * rowH;
    const d = 0.2 + (items.length > 1 ? (i / (items.length - 1)) * drawTime * 0.8 : 0);
    const hash = createHash('sha1').update(`${item.message}\n${item.date}`).digest('hex').slice(0, 7);
    c.add(`<rect x="${nodeX - 8}" y="${y - 14}" width="16" height="16" rx="3" fill="${accent(theme)}"${c.anim('p', d)}/>`);
    let x = 96;
    let line = c.text(hash, x, y, { size: 19, fill: accent(theme) });
    x += textWidth(hash + ' ', 19);
    if (i === 0) {
      line += c.text('(HEAD -> main)', x, y, { size: 19, weight: 700, fill: accent(theme) });
      x += textWidth('(HEAD -> main) ', 19);
    }
    const date = String(item.date ?? '');
    const room = Math.floor((1240 - textWidth(date, 17) - 28 - x) / (19 * 0.6));
    const msg = item.message.length > room ? item.message.slice(0, room - 3) + '...' : item.message;
    line += c.text(msg, x, y, { size: 19 });
    line += c.text(date, 1240, y, { size: 17, fill: theme.sub, anchor: 'end' });
    c.add(`<g${c.anim('s', d + 0.1)}>${line}</g>`);
  });
  return c;
}

function stackCard(theme) {
  const tools = (config.stack ?? []).slice(0, 24);
  const perRow = 8, gap = 16, pad = 48;
  const tile = (1280 - pad * 2 - gap * (perRow - 1)) / perRow;
  const rows = Math.max(1, Math.ceil(tools.length / perRow));
  const y0 = 86;
  const c = new Card({ width: 1280, height: y0 + rows * (tile + gap) + 26, theme, period: 12 });
  c.title('Stack', `${tools.length} tools`);
  tools.forEach((name, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = pad + col * (tile + gap), y = y0 + row * (tile + gap);
    const label = name.length > 12 ? name.slice(0, 11) + '.' : name;
    const g =
      `<rect x="${r(x)}" y="${r(y)}" width="${r(tile)}" height="${r(tile)}" rx="12" fill="${theme.sq[0]}" stroke="${theme.border}"/>` +
      icon(name, r(x + tile / 2 - 24), r(y + 24), 48, accent(theme)) +
      c.text(label, x + tile / 2, y + tile - 22, { size: 16, anchor: 'middle' });
    c.add(`<g${c.anim('x', 0.2 + i * 0.12)}>${g}</g>`);
  });
  return c;
}

function statsCard(theme) {
  const c = new Card({ width: 630, height: 420, theme, period: 12, sample: data.sample });
  c.title('Stats');
  const stats = [
    ['commits', data.commits],
    ['PRs', data.pullRequests],
    ['issues', data.issues],
    ['stars', data.stars],
    ['repos', data.repos],
  ];
  const maxV = Math.max(10, ...stats.map(([, v]) => v));
  const maxBlocks = 11, bw = 64, bh = 15, bgap = 4, baseY = 352;
  const colW = (630 - 60) / stats.length;
  stats.forEach(([label, v], i) => {
    const cx = 30 + colW * i + colW / 2;
    const blocks = v > 0 ? Math.max(1, Math.round((maxBlocks * Math.log10(v + 1)) / Math.log10(maxV + 1))) : 0;
    let s = '';
    for (let b = 0; b < blocks; b++) {
      const lvl = 1 + Math.min(3, Math.floor((b / maxBlocks) * 4));
      const y = baseY - (b + 1) * (bh + bgap);
      s += `<rect x="${r(cx - bw / 2)}" y="${r(y)}" width="${bw}" height="${bh}" rx="3" fill="${theme.sq[lvl]}"${c.anim('d', 0.3 + i * 0.3 + b * 0.09)}/>`;
    }
    if (!blocks) s += `<rect x="${r(cx - bw / 2)}" y="${baseY - bh - bgap}" width="${bw}" height="${bh}" rx="3" fill="none" stroke="${theme.border}" stroke-dasharray="4 3"/>`;
    const topY = baseY - Math.max(1, blocks) * (bh + bgap) - 14;
    s += c.text(compact(v), cx, topY, { size: 22, weight: 700, anchor: 'middle', cls: 'f', delay: 0.4 + i * 0.3 + blocks * 0.09 });
    s += c.text(label, cx, baseY + 34, { size: 16, fill: theme.sub, anchor: 'middle' });
    c.add(s);
  });
  c.add(`<rect x="30" y="${baseY}" width="570" height="2" fill="${theme.border}"/>`);
  return c;
}

function languagesCard(theme) {
  const c = new Card({ width: 630, height: 420, theme, period: 12, sample: data.sample });
  c.title('Languages');
  const shares = languageShares(data.languages ?? {});
  const shades = ramp7(theme);
  const colorFor = [shades[6], shades[5], shades[4], shades[3], shades[2], theme.sub];
  const cell = 22, step = 26.5, x0 = 40, y0 = 96;
  const owner = [];
  shares.forEach((l, i) => owner.push(...new Array(l.pct).fill(i)));
  let s = '';
  for (let k = 0; k < 100; k++) {
    const x = x0 + (k % 10) * step, y = y0 + Math.floor(k / 10) * step;
    s += `<rect x="${r(x)}" y="${r(y)}" width="${cell}" height="${cell}" rx="4" fill="${theme.sq[0]}"/>`;
    if (owner[k] !== undefined) s += `<rect x="${r(x)}" y="${r(y)}" width="${cell}" height="${cell}" rx="4" fill="${colorFor[owner[k]]}"${c.anim('p', 0.3 + k * 0.028)}/>`;
  }
  c.add(s);
  if (!shares.length) c.add(c.text('No language data yet', 340, 140, { size: 16, fill: theme.sub }));
  const lx = 352;
  const ly0 = 118 + (6 - shares.length) * 18;
  shares.forEach((l, i) => {
    const y = ly0 + i * 40;
    const name = l.name.length > 13 ? l.name.slice(0, 12) + '.' : l.name;
    c.add(
      `<g${c.anim('s', 0.4 + i * 0.25)}><rect x="${lx}" y="${y - 15}" width="18" height="18" rx="4" fill="${colorFor[i]}"/>` +
        c.text(name, lx + 30, y, { size: 18 }) +
        c.text(`${l.pct}%`, 590, y, { size: 18, weight: 700, anchor: 'end' }) +
        `</g>`,
    );
  });
  return c;
}

function streakCard(theme) {
  const days = data.calendar?.days ?? [];
  const c = new Card({ width: 1280, height: 330, theme, period: 14, sample: data.sample });
  c.title('Contributions', 'past year');
  const { longest, current } = streaks(days);
  const nonzero = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const q = (p) => nonzero[Math.floor((nonzero.length - 1) * p)] ?? 1;
  const cuts = [q(0.25), q(0.5), q(0.75)];
  const level = (n) => (n === 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);

  const x0 = 48, y0 = 112, step = 16.4, cell = 13;
  const firstDow = days.length ? new Date(days[0].date + 'T00:00:00Z').getUTCDay() : 0;
  let s = '', hot = '', months = '';
  let lastMonth = '';
  days.forEach((d, i) => {
    const k = i + firstDow;
    const wk = Math.floor(k / 7), dow = k % 7;
    const x = x0 + wk * step, y = y0 + dow * step;
    if (dow === 0 || i === 0) {
      const m = monthName(d.date);
      if (m !== lastMonth && Number(d.date.slice(8, 10)) <= 7) {
        if (wk < 52) months += c.text(m, x, y0 - 12, { size: 13, fill: theme.sub });
        lastMonth = m;
      }
    }
    s += `<rect x="${r(x)}" y="${r(y)}" width="${cell}" height="${cell}" rx="2.5" fill="${theme.sq[level(d.count)]}"${c.anim('p', 0.1 + wk * 0.028 + dow * 0.01)}/>`;
  });
  const hotStart = 2.0;
  const per = longest.len ? Math.min(0.12, 3.2 / longest.len) : 0;
  for (let j = 0; j < longest.len; j++) {
    const k = longest.from + j + firstDow;
    const x = x0 + Math.floor(k / 7) * step, y = y0 + (k % 7) * step;
    hot += `<rect x="${r(x - 1)}" y="${r(y - 1)}" width="${cell + 2}" height="${cell + 2}" rx="3" fill="${theme.sq[4]}" stroke="${theme.text}" stroke-width="1.2"${c.anim('p', hotStart + j * per)}/>`;
  }
  c.add(months + `<g>${s}</g><g>${hot}</g>`);

  // Numbers beside the graph
  const sx = 960;
  c.add(`<rect x="${sx - 26}" y="84" width="2" height="214" fill="${theme.border}"/>`);
  const blocks = [
    [compact(data.calendar?.total ?? 0), 'total contributions', days.length ? `${fullDate(days[0].date)} - now` : ''],
    [`${current.len} day${current.len === 1 ? '' : 's'}`, 'current streak', current.len ? `${shortDate(current.start)} - ${shortDate(current.end)}` : 'start one today'],
    [`${longest.len} day${longest.len === 1 ? '' : 's'}`, 'longest streak', longest.len ? `${shortDate(longest.start)} - ${shortDate(longest.end)}` : ''],
  ];
  blocks.forEach(([big, label, sub], i) => {
    const y = 116 + i * 72;
    const hl = i === 2 ? accent(theme) : theme.text;
    c.add(
      `<g${c.anim('s', 0.6 + i * 0.3)}>` +
        c.text(big, sx, y, { size: 30, weight: 700, fill: hl }) +
        c.text(label, sx + textWidth(big, 30) + 14, y, { size: 15, fill: theme.sub }) +
        c.text(sub, sx, y + 26, { size: 14, fill: theme.sub }) +
        `</g>`,
    );
  });
  return c;
}

function projectsHeadingCard(theme) {
  const c = new Card({ width: 1280, height: 96, theme, period: 12 });
  c.add(c.text('Projects', 40, 60, { size: 26, weight: 700 }));
  c.add(c.text('things I have built', 40 + textWidth('Projects', 26) + 16, 60, { size: 16, fill: theme.sub }));
  let s = '';
  for (let i = 0; i < 20; i++) {
    const lvl = [1, 2, 3, 4, 3, 2][i % 6];
    s += `<rect x="${r(1240 - 20 * 22 + i * 22)}" y="38" width="16" height="16" rx="3" fill="${theme.sq[lvl]}"${c.anim('p', 0.2 + i * 0.06)}/>`;
  }
  return c.add(s);
}

const LANG_SHADE = {};
function projectCard(theme, p, idx) {
  const c = new Card({ width: 630, height: 210, theme, period: 12 + (idx % 2) });
  const shades = ramp7(theme);
  LANG_SHADE[p.language] ??= Object.keys(LANG_SHADE).length;
  const langColor = [shades[6], shades[4], shades[5], shades[3]][LANG_SHADE[p.language] % 4];
  const name = p.name.length > 34 ? p.name.slice(0, 33) + '.' : p.name;
  c.add(icon('repo', 40, 33, 22, theme.sub, { line: true }));
  c.add(c.text(name, 74, 52, { size: 22, weight: 700, fill: accent(theme), cls: 's', delay: 0.2 }));
  wrap(p.description ?? '', 52, 2).forEach((line, i) =>
    c.add(c.text(line, 40, 96 + i * 28, { size: 18, cls: 'f', delay: 0.5 + i * 0.15 })),
  );
  let x = 40;
  const y = 172;
  let foot = `<rect x="${x}" y="${y - 14}" width="16" height="16" rx="4" fill="${langColor}"/>`;
  foot += c.text(p.language ?? '', x + 26, y, { size: 16, fill: theme.sub });
  x += 26 + textWidth(p.language ?? '', 16) + 24;
  for (const tag of (p.tags ?? []).slice(0, 3)) {
    const w = textWidth(tag, 14) + 22;
    if (x + w > 600) break;
    foot += `<rect x="${r(x)}" y="${y - 20}" width="${r(w)}" height="28" rx="14" fill="${theme.sq[0]}" stroke="${theme.border}"/>`;
    foot += c.text(tag, x + w / 2, y - 1, { size: 14, anchor: 'middle', fill: theme.sub });
    x += w + 10;
  }
  c.add(`<g${c.anim('s', 0.8)}>${foot}</g>`);
  // a tiny contribution blip in the corner
  const rand = rng(p.name);
  let blip = '';
  for (let k = 0; k < 15; k++) {
    const bx = 530 + (k % 5) * 14, by = 30 + Math.floor(k / 5) * 14;
    blip += `<rect x="${bx}" y="${by}" width="11" height="11" rx="2" fill="${theme.sq[Math.floor(rand() * 5)]}"${c.anim('p', 0.2 + k * 0.05)}/>`;
  }
  return c.add(blip);
}

const LINK_LABEL = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
function linkCard(theme, key, i) {
  const c = new Card({ width: 300, height: 84, theme, period: 12 });
  const label = LINK_LABEL[key] ?? key;
  c.add(`<g${c.anim('p', 0.2 + i * 0.2)}>${icon(key, 30, 26, 32, accent(theme))}</g>`);
  c.add(c.text(label, 80, 50, { size: 21, weight: 700, cls: 's', delay: 0.35 + i * 0.2 }));
  return c;
}

function footerCard(theme) {
  const c = new Card({ width: 1280, height: 220, theme, period: 12 });
  const cmd = '$ git push origin main';
  const size = 21, cw = size * 0.6;
  [...cmd].forEach((ch, i) => {
    if (ch !== ' ') c.add(c.text(ch, 48 + i * cw, 72, { size, weight: i < 1 ? 700 : 400, fill: i < 1 ? accent(theme) : theme.text, cls: 'f', delay: 0.2 + i * 0.06 }));
  });
  const label = 'Writing objects:';
  const t1 = 0.2 + cmd.length * 0.06 + 0.3;
  c.add(c.text(label, 48, 122, { size: 19, fill: theme.sub, cls: 'f', delay: t1 }));
  const bx = 48 + textWidth(label + ' ', 19), n = 36, bs = 20;
  let bar = '';
  for (let i = 0; i < n; i++) {
    const lvl = 1 + Math.min(3, Math.floor((i / n) * 4));
    bar += `<rect x="${r(bx + i * bs)}" y="106" width="${bs - 4}" height="${bs - 4}" rx="3" fill="${theme.sq[0]}"/>`;
    bar += `<rect x="${r(bx + i * bs)}" y="106" width="${bs - 4}" height="${bs - 4}" rx="3" fill="${theme.sq[lvl]}"${c.anim('p', t1 + 0.2 + i * 0.06)}/>`;
  }
  c.add(bar);
  const t2 = t1 + 0.2 + n * 0.06;
  c.add(c.text('100%', bx + n * bs + 10, 122, { size: 19, weight: 700, cls: 'f', delay: t2 }));
  c.add(c.text('Everything up-to-date', 48, 172, { size: 21, weight: 700, fill: accent(theme), cls: 's', delay: t2 + 0.4 }));
  return c;
}

// ---------- Write files ----------

const face = await faceLevels();
const cardsDir = join(here, 'cards');
await mkdir(cardsDir, { recursive: true });
for (const f of await readdir(cardsDir)) if (f.endsWith('.svg')) await rm(join(cardsDir, f));

const links = Object.entries(config.links ?? {}).filter(([, v]) => v);
const projects = (config.projects ?? []).slice(0, 4);

const jobs = [
  ['header', (t) => headerCard(t, face)],
  ['about', aboutCard],
  ['stack', stackCard],
  ['stats', statsCard],
  ['languages', languagesCard],
  ['streak', streakCard],
  ['projects', projectsHeadingCard],
  ...projects.map((p, i) => [`project-${i + 1}`, (t) => projectCard(t, p, i)]),
  ...links.map(([k], i) => [`link-${k}`, (t) => linkCard(t, k, i)]),
  ['footer', footerCard],
];

for (const [name, make] of jobs) {
  for (const theme of Object.values(THEMES)) {
    const card = await make(theme);
    await writeFile(join(cardsDir, `${name}-${theme.mode}.svg`), await card.render());
  }
}

// README
const pic = (name, alt, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="./profile/cards/${name}-light.svg"><img src="./profile/cards/${name}-dark.svg" alt="${alt.replace(/"/g, '&quot;')}" width="${width}"></picture>`;
const linkHref = (k, v) => (k === 'email' && !v.startsWith('mailto:') ? `mailto:${v}` : v);
const s = data.sample ? ' (sample data)' : '';
const { longest } = streaks(data.calendar?.days ?? []);
const langs = languageShares(data.languages ?? {}).map((l) => `${l.name} ${l.pct}%`).join(', ');

const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->
<div align="center">

${pic('header', `${config.headerName}: ${[config.role, config.tagline, config.location].filter(Boolean).join('. ')}`, '100%')}

${pic('about', `About ${config.headerName}: ${(config.about ?? []).map((a) => a.message).join('; ')}`, '100%')}

${pic('stack', `Stack: ${(config.stack ?? []).join(', ')}`, '100%')}

${pic('stats', `GitHub stats${s}: ${data.commits} commits, ${data.pullRequests} pull requests, ${data.issues} issues, ${data.stars} stars, ${data.repos} repos`, '49%')} ${pic('languages', `Languages${s}: ${langs}`, '49%')}

${pic('streak', `Contributions in the past year${s}: ${data.calendar?.total ?? 0}, longest streak ${longest.len} days`, '100%')}

${pic('projects', 'Projects', '100%')}

${projects.map((p, i) => `<a href="${p.link}">${pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%')}</a>`).join(' ')}

${links.map(([k, v]) => `<a href="${linkHref(k, v)}">${pic(`link-${k}`, LINK_LABEL[k] ?? k, '23%')}</a>`).join(' ')}

${pic('footer', 'git push origin main: Everything up-to-date', '100%')}

</div>
`;
await writeFile(join(root, 'README.md'), readme);

// Local preview at GitHub's README width, light and dark side by side.
const previewCol = (mode, bg) =>
  `<section style="background:${bg}"><h2 style="color:${mode === 'dark' ? '#e6edf3' : '#1f2328'}">${mode}</h2><div class="readme">${readme
    .replace(/<picture>.*?<\/picture>/g, (m) => {
      const name = m.match(/cards\/([\w-]+)-dark\.svg/)[1];
      const width = m.match(/width="([^"]+)"/)[1];
      const alt = m.match(/alt="([^"]*)"/)[1];
      return `<img src="cards/${name}-${mode}.svg" alt="${alt}" width="${width}">`;
    })
    .replace(/<!--.*?-->/, '')}</div></section>`;
await writeFile(
  join(here, 'preview.html'),
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Profile preview</title><style>
body{margin:0;display:flex;flex-wrap:wrap;font-family:system-ui,sans-serif}
section{flex:1 1 900px;padding:24px 0 48px;display:flex;flex-direction:column;align-items:center}
h2{font-weight:500;font-size:14px;text-transform:uppercase;letter-spacing:.1em;margin:0 0 16px}
.readme{width:830px;text-align:center}.readme img{vertical-align:top;margin-bottom:8px}
</style></head><body>${previewCol('light', '#ffffff')}${previewCol('dark', '#0d1117')}</body></html>
`,
);

console.log(`Rendered ${jobs.length * 2} cards${data.sample ? ' with sample data' : ''} and wrote README.md.`);
