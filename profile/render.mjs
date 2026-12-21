// Draws every profile card as an animated SVG (light and dark) into profile/cards/, writes README.md,
// and writes a local preview page to profile/preview/index.html.
import { readFile, writeFile, mkdir, rm, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import { layoutWord } from './lib/pixel-font.mjs';
import { getIcon } from './lib/icons.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const CARDS_DIR = join(here, 'cards');
const FULL = 1280;
const HALF = 630;
const THEMES = ['light', 'dark'];

// ---------- data ----------

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

const dataFile = join(here, 'data', 'github.json');
const real = (await exists(dataFile)) ? JSON.parse(await readFile(dataFile, 'utf8')) : null;
const data = real ?? sampleData();
const isSample = !real;

function sampleData() {
  // Clearly labelled on every card that uses it. Replaced by real numbers once fetch.mjs runs.
  const rand = rng('sample-' + config.username);
  const days = [];
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const weekday = d.getUTCDay();
    const r = rand();
    const busy = weekday > 0 && weekday < 6 ? 0.72 : 0.35;
    const count = r < busy ? Math.floor(rand() * 9) + 1 : 0;
    days.push({ date: d.toISOString().slice(0, 10), count, level: count === 0 ? 0 : Math.min(4, Math.ceil(count / 2.3)) });
  }
  // A visible streak so the card has something to light up.
  for (let i = 0; i < 23; i++) {
    const day = days[days.length - 90 + i];
    if (day.count === 0) { day.count = 2; day.level = 1; }
  }
  return {
    commits: 640, pullRequests: 85, issues: 14, stars: 27, repos: 55, followers: 14,
    languages: [
      { name: 'TypeScript', size: 38 }, { name: 'JavaScript', size: 26 }, { name: 'Python', size: 13 },
      { name: 'C#', size: 9 }, { name: 'HTML', size: 8 }, { name: 'C++', size: 6 },
    ],
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
  };
}

// ---------- helpers ----------

function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hash7 = (text) => createHash('sha1').update(text).digest('hex').slice(0, 7);
const r1 = (n) => Math.round(n * 100) / 100;
const charW = (size) => size * 0.6; // JetBrains Mono advance width

function fmt(n) {
  if (n >= 100000) return Math.round(n / 1000) + 'k';
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(n);
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function rgbToHex(rgb) {
  return '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
}
function ramp(stops, n) {
  // n colours spread evenly along the stops.
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    return mix(stops[k], stops[k + 1], t - k);
  });
}
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function wrap(text, maxChars, maxLines) {
  const words = text.split(/\s+/);
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur ? cur.length + 1 : 0) + w.length <= maxChars) lines[lines.length - 1] = cur ? cur + ' ' + w : w;
    else lines.push(w);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].slice(0, maxChars - 3).trimEnd() + '...';
    return kept;
  }
  return lines;
}

function fit(text, maxChars) {
  return text.length <= maxChars ? text : text.slice(0, maxChars - 3) + '...';
}

// ---------- fonts ----------

const fontFiles = {
  400: await readFile(join(root, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(join(root, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2')),
};

async function fontFaces(text) {
  const chars = [...new Set(text)].join('') || ' ';
  const faces = [];
  for (const weight of [400, 700]) {
    const sub = await subsetFont(fontFiles[weight], chars, { targetFormat: 'woff2' });
    faces.push(`@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`);
  }
  return faces.join('');
}

// ---------- animation ----------

/**
 * Every card loops: build, hold, clear, build again. Each element shares its card's keyframes and is
 * offset by a delay, so the build and the clear both ripple across the card. Without animation (or with
 * prefers-reduced-motion) every element shows its finished state.
 */
class Anim {
  constructor(period) {
    this.period = period;
    this.delays = new Set();
  }
  cls(name, delay) {
    const cs = Math.max(0, Math.round(delay * 100));
    this.delays.add(cs);
    return `a ${name} t${cs}`;
  }
  css(extraKeyframes = '') {
    const P = this.period;
    const delayCss = [...this.delays].sort((a, b) => a - b).map((cs) => `.t${cs}{animation-delay:${cs / 100}s}`).join('');
    return `
.a{animation-duration:${P}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.3,1)}
.pop,.flip,.drop{transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.flip{animation-name:flip}.drop{animation-name:drop}.fade{animation-name:fade}.rise{animation-name:rise}
@keyframes pop{0%{opacity:0;transform:scale(.2)}5%{opacity:1;transform:scale(1.18)}8%{transform:scale(1)}86%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.2)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}6%{opacity:1;transform:scaleX(1)}86%{opacity:1;transform:scaleX(1)}92%,100%{opacity:0;transform:scaleX(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-36px)}6%{opacity:1;transform:translateY(0)}86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
@keyframes fade{0%{opacity:0}6%{opacity:1}86%{opacity:1}92%,100%{opacity:0}}
@keyframes rise{0%{opacity:0;transform:translateY(8px)}6%{opacity:1;transform:translateY(0)}86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
${extraKeyframes}
${delayCss}
@media (prefers-reduced-motion:reduce){.a{animation:none!important}.rest-hidden{opacity:0!important}}`;
  }
}

// ---------- card shell ----------

async function cardSvg({ w, h, theme, body, anim, extraCss = '', extraKeyframes = '', title, sample }) {
  const c = config.colors[theme];
  const label = sample && isSample
    ? `<g><rect x="${w - 142}" y="22" width="118" height="26" rx="13" fill="none" stroke="${c.border}" stroke-width="1.5"/><text x="${w - 83}" y="40" text-anchor="middle" class="s" fill="${c.muted}">Sample data</text></g>`
    : '';
  const text = body.replace(/<[^>]*>/g, '') + (label ? 'Sample data' : '');
  const decoded = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const faces = await fontFaces(decoded);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-size="16" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${faces}
text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.b{font-weight:700}.s{font-size:13px}
${anim.css(extraKeyframes)}
${extraCss}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="18" fill="${c.card}" stroke="${c.border}" stroke-width="2"/>
${body}
${label}
</svg>`;
}

function titleBar(theme, x, y, title, subtitle, anim) {
  const c = config.colors[theme];
  const sq = c.squares;
  return `<g class="${anim.cls('fade', 0)}">
<rect x="${x}" y="${y - 12}" width="12" height="12" rx="3" fill="${sq[3]}"/>
<text x="${x + 22}" y="${y}" class="b" font-size="17" fill="${c.text}">${esc(title)}</text>
<text x="${x + 22 + charW(17) * title.length + 14}" y="${y}" class="s" fill="${c.muted}">${esc(subtitle)}</text>
</g>`;
}

// ---------- 1. header ----------

async function facePixels() {
  const { file, crop, background } = config.photo;
  const G = config.photo.grid ?? 40, N = G * G;
  const path = join(here, file);
  if (!(await exists(path))) return null;
  let img = sharp(path).rotate();
  if (crop) img = img.extract({ left: crop.left, top: crop.top, width: crop.size, height: crop.size });
  else img = img.resize(400, 400, { fit: 'cover', position: 'attention' });
  const { data: px } = await img.normalise().resize(G, G, { fit: 'cover', kernel: 'lanczos3' }).sharpen().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const cells = [];
  for (let i = 0; i < N; i++) {
    const [r, g, b] = [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
    cells.push({ rgb: [r, g, b], lum: (0.299 * r + 0.587 * g + 0.114 * b) / 255, bg: false });
  }
  if (background !== 'keep') {
    // Flood-fill from the edges through squares close to the background colour.
    const edge = [];
    for (let i = 0; i < G; i++) edge.push(i, N - G + i, i * G, i * G + G - 1);
    const ref = [0, 1, 2].map((k) => {
      const vals = edge.map((i) => cells[i].rgb[k]).sort((a, b) => a - b);
      return vals[Math.floor(vals.length / 2)];
    });
    const near = (i) => Math.hypot(...cells[i].rgb.map((v, k) => v - ref[k])) < 34;
    const stack = edge.filter(near);
    while (stack.length) {
      const i = stack.pop();
      if (cells[i].bg) continue;
      cells[i].bg = true;
      const x = i % G, y = Math.floor(i / G);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx > G - 1 || ny > G - 1) continue;
        const j = ny * G + nx;
        if (!cells[j].bg && near(j)) stack.push(j);
      }
    }
  }
  const lums = cells.filter((c) => !c.bg).map((c) => c.lum).sort((a, b) => a - b);
  const lo = lums[Math.floor(lums.length * 0.03)] ?? 0;
  const hi = lums[Math.floor(lums.length * 0.97)] ?? 1;
  for (const c of cells) c.n = Math.max(0, Math.min(1, (c.lum - lo) / Math.max(0.01, hi - lo)));
  cells.grid = G;
  return cells;
}

async function headerCard(theme, face) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(14);
  const W = FULL, H = 420;
  const parts = [];

  // Face: 40x40, 7 shades. Light mode: dark pixels get the strong shades. Dark mode: flipped.
  const shades = ramp([sq[1], sq[2], sq[3], sq[4]], 7);
  const G = face?.grid ?? 40, fx = 40, fy = 40, fstep = 340 / G, fsq = fstep * 0.82;
  if (face) {
    face.forEach((cell, i) => {
      const x = i % G, y = Math.floor(i / G);
      const fill = cell.bg ? sq[0] : shades[Math.round((theme === 'light' ? 1 - cell.n : cell.n) * 6)];
      parts.push(`<rect x="${r1(fx + x * fstep)}" y="${r1(fy + y * fstep)}" width="${r1(fsq)}" height="${r1(fsq)}" rx="${r1(fsq * 0.22)}" fill="${fill}" class="${anim.cls('pop', (x + y) * (0.95 / G))}"/>`);
    });
  }

  // Name: a random contribution graph whose squares then light up to spell the name.
  const cols = 45, rows = 11, step = 18, size = 14, nx = 430, ny = 44;
  const word = layoutWord(config.headerName);
  if (word.width > cols - 2) throw new Error('headerName is too long for the header. Use up to 7 letters.');
  const c0 = Math.floor((cols - word.width) / 2), r0 = 2;
  const lit = new Set(word.cells.map((p) => `${p.col + c0},${p.row + r0}`));
  const rand = rng('header-' + config.headerName);
  const clip = [];
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      const r = rand();
      const level = r < 0.56 ? 0 : r < 0.88 ? 1 : 2;
      const px = nx + x * step, py = ny + y * step;
      parts.push(`<rect x="${px}" y="${py}" width="${size}" height="${size}" rx="3" fill="${sq[level]}" class="${anim.cls('pop', x * 0.018 + y * 0.01)}"/>`);
      if (lit.has(`${x},${y}`)) {
        parts.push(`<rect x="${px}" y="${py}" width="${size}" height="${size}" rx="3" fill="${theme === 'light' ? sq[3] : sq[4]}" class="${anim.cls('pop', 1.6 + (x - c0) * 0.06 + y * 0.012)}"/>`);
        clip.push(`<rect x="${px}" y="${py}" width="${size}" height="${size}" rx="3"/>`);
      }
    }
  }
  // Soft light sweeping across the name. Hidden at rest.
  parts.push(`<defs><clipPath id="nameclip">${clip.join('')}</clipPath>
<linearGradient id="sheen" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<g clip-path="url(#nameclip)"><rect x="${nx - 200}" y="${ny}" width="170" height="${rows * step}" fill="url(#sheen)" class="a sweep rest-hidden" style="opacity:0"/></g>`);

  // Role and name/location underneath.
  const textX = nx;
  const roleSize = Math.min(28, Math.floor((cols * step - 6) / charW(1) / config.role.length));
  parts.push(`<text x="${textX}" y="${ny + rows * step + 52}" class="b ${anim.cls('rise', 2.4)}" font-size="${roleSize}" fill="${c.text}">${esc(config.role)}</text>`);
  parts.push(`<g class="${anim.cls('rise', 2.6)}"><rect x="${textX}" y="${ny + rows * step + 77}" width="10" height="10" rx="2.5" fill="${sq[3]}"/>
<text x="${textX + 20}" y="${ny + rows * step + 87}" font-size="17" fill="${c.muted}">${esc(config.fullName)} · ${esc(config.location)}</text></g>`);

  const sweepKf = `@keyframes sweepmove{0%,22%{opacity:0;transform:translateX(0)}25%{opacity:1}42%{opacity:1;transform:translateX(${cols * step + 260}px)}44%,100%{opacity:0;transform:translateX(${cols * step + 260}px)}}
.sweep{animation-name:sweepmove;animation-timing-function:ease-in-out}`;
  return cardSvg({ w: W, h: H, theme, anim, body: parts.join('\n'), extraKeyframes: sweepKf, title: `${config.fullName}, ${config.role}` });
}

// ---------- 2. about (git log) ----------

async function aboutCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(12);
  const items = config.about;
  const top = 92, gap = 40;
  const H = top + (items.length - 1) * gap + 50;
  const parts = [titleBar(theme, 40, 46, 'about', 'git log --graph', anim)];
  const gx = 58;
  const lineLen = (items.length - 1) * gap;
  parts.push(`<line x1="${gx}" y1="${top}" x2="${gx}" y2="${top + lineLen}" stroke="${sq[3]}" stroke-width="2.5" stroke-linecap="round" class="a branch" style="stroke-dasharray:${lineLen};animation-delay:.3s"/>`);
  items.forEach((item, i) => {
    const y = top + i * gap;
    const head = i === 0;
    const hash = hash7(item.message);
    const decoration = head ? '(HEAD -> main) ' : '';
    const msgX = 96 + charW(16) * 8;
    const maxChars = Math.floor((FULL - 60 - msgX - charW(14) * 10) / charW(16)) - decoration.length;
    parts.push(`<g class="${anim.cls('rise', 0.3 + i * 0.22)}">
<circle cx="${gx}" cy="${y}" r="7" fill="${head ? sq[3] : c.card}" stroke="${sq[3]}" stroke-width="2.5"/>
<text x="96" y="${y + 5}" fill="${c.muted}">${hash}</text>
${head ? `<text x="${msgX}" y="${y + 5}" class="b" fill="${sq[3]}">${esc(decoration.trim())}</text>` : ''}
<text x="${r1(msgX + charW(16) * decoration.length)}" y="${y + 5}" fill="${c.text}">${esc(fit(item.message, maxChars))}</text>
<text x="${FULL - 40}" y="${y + 5}" text-anchor="end" class="s" fill="${c.muted}">${esc(item.date)}</text>
</g>`);
  });
  const kf = `@keyframes branchdraw{0%{stroke-dashoffset:${lineLen}}${r1(((items.length - 1) * 0.22 / 12) * 100 + 3)}%{stroke-dashoffset:0}86%{stroke-dashoffset:0}92%,100%{stroke-dashoffset:${lineLen}}}
.branch{animation-name:branchdraw;animation-timing-function:linear}`;
  return cardSvg({ w: FULL, h: H, theme, anim, body: parts.join('\n'), extraKeyframes: kf, title: 'About me, as a git log: ' + items.map((i) => i.message).join('; ') });
}

// ---------- 3. stack ----------

async function stackCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(12);
  const perRow = 8, gap = 16, pad = 40;
  const tw = (FULL - pad * 2 - gap * (perRow - 1)) / perRow, th = 120;
  const rows = Math.ceil(config.stack.length / perRow);
  const top = 72;
  const H = top + rows * (th + gap) - gap + 36;
  const parts = [titleBar(theme, 40, 46, 'stack', 'ls ~/tools', anim)];
  config.stack.forEach((tool, i) => {
    const x = pad + (i % perRow) * (tw + gap);
    const y = top + Math.floor(i / perRow) * (th + gap);
    const icon = getIcon(tool.icon);
    const isz = 40, ix = x + tw / 2 - isz / 2, iy = y + 22;
    let logo;
    if (icon.kind === 'fill') {
      const fill = contrast(icon.hex, sq[0]) < 2.2 ? c.text : icon.hex;
      logo = `<path transform="translate(${r1(ix)} ${iy}) scale(${isz / 24})" d="${icon.path}" fill="${fill}"/>`;
    } else {
      logo = `<path transform="translate(${r1(ix)} ${iy}) scale(${isz / 24})" d="${icon.path}" fill="none" stroke="${sq[3]}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    parts.push(`<g class="${anim.cls('flip', 0.25 + i * 0.11)}">
<rect x="${r1(x)}" y="${y}" width="${r1(tw)}" height="${th}" rx="12" fill="${sq[0]}" stroke="${c.border}" stroke-width="1.5"/>
${logo}
<text x="${r1(x + tw / 2)}" y="${y + 96}" text-anchor="middle" font-size="14" fill="${c.text}">${esc(fit(tool.name, 13))}</text>
</g>`);
  });
  return cardSvg({ w: FULL, h: H, theme, anim, body: parts.join('\n'), title: 'Tech stack: ' + config.stack.map((t) => t.name).join(', ') });
}

// ---------- 4. stats ----------

async function statsCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(12);
  const H = 360;
  const stats = [
    { label: 'commits', value: data.commits },
    { label: 'PRs', value: data.pullRequests },
    { label: 'issues', value: data.issues },
    { label: 'stars', value: data.stars },
    { label: 'repos', value: data.repos },
  ];
  const max = Math.max(...stats.map((s) => s.value), 1);
  const parts = [titleBar(theme, 30, 46, 'stats', 'commits are the last 12 months', anim)];
  const colW = (HALF - 60) / stats.length;
  const base = 300, bw = 48, bh = 14, bgap = 4, maxBlocks = 10;
  stats.forEach((s, i) => {
    const blocks = Math.max(1, Math.round((maxBlocks * Math.log10(s.value + 1)) / Math.log10(max + 1)));
    const cx = 30 + colW * i + colW / 2;
    for (let b = 0; b < blocks; b++) {
      const y = base - (b + 1) * (bh + bgap) + bgap;
      const level = Math.min(4, 1 + Math.floor((b / Math.max(1, blocks - 1)) * 3.2));
      parts.push(`<rect x="${r1(cx - bw / 2)}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="${sq[level]}" class="${anim.cls('drop', 0.3 + i * 0.16 + b * 0.07)}"/>`);
    }
    const topY = base - blocks * (bh + bgap) - 10;
    parts.push(`<text x="${r1(cx)}" y="${topY}" text-anchor="middle" class="b ${anim.cls('rise', 0.4 + i * 0.16 + blocks * 0.07)}" font-size="22" fill="${c.text}">${fmt(s.value)}</text>`);
    parts.push(`<text x="${r1(cx)}" y="${base + 30}" text-anchor="middle" font-size="14" fill="${c.muted}" class="${anim.cls('fade', 0.2)}">${s.label}</text>`);
  });
  parts.push(`<line x1="30" y1="${base + 6}" x2="${HALF - 30}" y2="${base + 6}" stroke="${c.border}" stroke-width="2"/>`);
  return cardSvg({ w: HALF, h: H, theme, anim, sample: true, body: parts.join('\n'), title: 'GitHub stats: ' + stats.map((s) => `${s.value} ${s.label}`).join(', ') + (isSample ? ' (sample data)' : '') });
}

// ---------- 5. languages ----------

function languageShares() {
  const langs = data.languages.filter((l) => l.size > 0);
  const total = langs.reduce((s, l) => s + l.size, 0) || 1;
  const top = langs.slice(0, 5);
  const rest = langs.slice(5).reduce((s, l) => s + l.size, 0);
  const list = top.map((l) => ({ name: l.name, raw: (l.size / total) * 100 }));
  if (rest > 0) list.push({ name: 'Other', raw: (rest / total) * 100 });
  // Largest remainder, so the squares add up to exactly 100.
  list.forEach((l) => { l.pct = Math.floor(l.raw); });
  let left = 100 - list.reduce((s, l) => s + l.pct, 0);
  [...list].sort((a, b) => (b.raw - b.pct) - (a.raw - a.pct)).forEach((l) => { if (left > 0) { l.pct++; left--; } });
  return list.filter((l) => l.pct > 0);
}

async function languagesCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(12);
  const H = 360;
  const shares = languageShares();
  const colors = theme === 'light' ? ramp([sq[4], sq[3], sq[2], sq[1]], shares.length) : ramp([sq[4], sq[3], sq[2], sq[1]], shares.length);
  const parts = [titleBar(theme, 30, 46, 'languages', '1 square = 1% of code', anim)];
  const gx = 30, gy = 76, step = 24, size = 20;
  const owner = [];
  shares.forEach((s, i) => { for (let k = 0; k < s.pct; k++) owner.push(i); });
  for (let k = 0; k < 100; k++) {
    const x = k % 10, y = Math.floor(k / 10);
    parts.push(`<rect x="${gx + x * step}" y="${gy + y * step}" width="${size}" height="${size}" rx="4" fill="${sq[0]}"/>`);
    parts.push(`<rect x="${gx + x * step}" y="${gy + y * step}" width="${size}" height="${size}" rx="4" fill="${colors[owner[k]]}" class="${anim.cls('pop', 0.3 + k * 0.025)}"/>`);
  }
  const lx = 312;
  shares.forEach((s, i) => {
    const y = 96 + i * 36;
    parts.push(`<g class="${anim.cls('rise', 0.4 + i * 0.12)}"><rect x="${lx}" y="${y - 12}" width="14" height="14" rx="3" fill="${colors[i]}"/>
<text x="${lx + 26}" y="${y}" fill="${c.text}">${esc(fit(s.name, 14))}</text>
<text x="${HALF - 30}" y="${y}" text-anchor="end" class="b" fill="${c.text}">${s.pct}%</text></g>`);
  });
  return cardSvg({ w: HALF, h: H, theme, anim, sample: true, body: parts.join('\n'), title: 'Languages: ' + shares.map((s) => `${s.name} ${s.pct}%`).join(', ') + (isSample ? ' (sample data)' : '') });
}

// ---------- 6. streak ----------

function streaks(days) {
  let longest = { len: 0, start: null, end: null, from: -1 };
  let run = 0, runStart = 0;
  days.forEach((d, i) => {
    if (d.count > 0) {
      if (run === 0) runStart = i;
      run++;
      if (run > longest.len) longest = { len: run, start: days[runStart].date, end: d.date, from: runStart };
    } else run = 0;
  });
  // Current streak: counts back from today, or from yesterday if today has nothing yet.
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let cur = 0;
  const curEnd = i >= 0 ? days[i].date : null;
  while (i >= 0 && days[i].count > 0) { cur++; i--; }
  const curStart = cur ? days[i + 1].date : null;
  return { longest, current: { len: cur, start: curStart, end: curEnd } };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

async function streakCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(14);
  const H = 290;
  const days = data.calendar.days;
  const { longest, current } = streaks(days);
  const parts = [titleBar(theme, 40, 46, 'streak', 'the last 12 months, one square a day', anim)];
  const gx = 40, gy = 96, step = 15, size = 12;
  const firstDow = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = days.map((d, i) => {
    const k = i + firstDow;
    return { x: gx + Math.floor(k / 7) * step, y: gy + (k % 7) * step, week: Math.floor(k / 7) };
  });
  // Month labels.
  let lastMonth = -1;
  days.forEach((d, i) => {
    const m = new Date(d.date + 'T00:00:00Z').getUTCMonth();
    if (m !== lastMonth && pos[i].y === gy && i > 0) {
      parts.push(`<text x="${pos[i].x}" y="${gy - 10}" class="s ${anim.cls('fade', 0.2)}" fill="${c.muted}">${MONTHS[m]}</text>`);
    }
    if (pos[i].y === gy) lastMonth = m;
  });
  days.forEach((d, i) => {
    parts.push(`<rect x="${pos[i].x}" y="${pos[i].y}" width="${size}" height="${size}" rx="2.5" fill="${sq[Math.min(4, d.level)]}" class="${anim.cls('pop', 0.2 + pos[i].week * 0.022)}"/>`);
  });
  // Longest streak lights up one day at a time.
  if (longest.len > 0) {
    const stepT = Math.min(0.08, 3.2 / longest.len);
    for (let k = 0; k < longest.len; k++) {
      const p = pos[longest.from + k];
      parts.push(`<rect x="${p.x - 1}" y="${p.y - 1}" width="${size + 2}" height="${size + 2}" rx="3" fill="${theme === 'light' ? sq[3] : sq[4]}" stroke="${c.text}" stroke-opacity=".35" class="${anim.cls('pop', 1.7 + k * stepT)}"/>`);
    }
  }
  const sx = 900;
  const lines = [
    { big: fmt(data.calendar.total), label: 'contributions this year', sub: '' },
    { big: `${current.len} ${current.len === 1 ? 'day' : 'days'}`, label: 'current streak', sub: current.len ? `${shortDate(current.start)} - ${shortDate(current.end)}` : 'start one today' },
    { big: `${longest.len} ${longest.len === 1 ? 'day' : 'days'}`, label: 'longest streak', sub: longest.len ? `${shortDate(longest.start)} - ${shortDate(longest.end)}` : '' },
  ];
  lines.forEach((l, i) => {
    const y = 104 + i * 62;
    parts.push(`<g class="${anim.cls('rise', 0.5 + i * 0.2)}"><text x="${sx}" y="${y}" class="b" font-size="24" fill="${i === 2 ? sq[3] : c.text}">${esc(l.big)}</text>
<text x="${sx}" y="${y + 22}" class="s" fill="${c.muted}">${esc(l.label)}${l.sub ? ' · ' + esc(l.sub) : ''}</text></g>`);
  });
  return cardSvg({ w: FULL, h: H, theme, anim, sample: true, body: parts.join('\n'), title: `Contributions: ${data.calendar.total} this year, current streak ${current.len} days, longest streak ${longest.len} days` + (isSample ? ' (sample data)' : '') });
}

// ---------- 7. projects ----------

async function projectsHeadingCard(theme) {
  const anim = new Anim(12);
  const c = config.colors[theme];
  const sq = c.squares;
  const parts = [titleBar(theme, 40, 52, 'projects', `${config.projects.length} public repos worth a look`, anim)];
  for (let k = 0; k < 24; k++) {
    parts.push(`<rect x="${FULL - 40 - 24 * 14 + k * 14}" y="36" width="10" height="10" rx="2" fill="${sq[1 + (k % 4)]}" class="${anim.cls('pop', 0.2 + k * 0.04)}"/>`);
    parts.push(`<rect x="${FULL - 40 - 24 * 14 + k * 14}" y="50" width="10" height="10" rx="2" fill="${sq[1 + ((k + 2) % 4)]}" class="${anim.cls('pop', 0.3 + k * 0.04)}"/>`);
  }
  return cardSvg({ w: FULL, h: 90, theme, anim, body: parts.join('\n'), title: 'Projects' });
}

const LANG_COLORS = { TypeScript: '#3178C6', JavaScript: '#F1E05A', Python: '#3572A5', 'C#': '#178600', HTML: '#E34C26', CSS: '#663399', Kotlin: '#A97BFF', Swift: '#F05138', Java: '#B07219', 'C++': '#F34B7D', Go: '#00ADD8' };

async function projectCard(theme, p, index) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(12);
  const H = 210;
  const parts = [];
  const maxName = Math.floor((HALF - 64 - 30) / charW(19));
  parts.push(`<g class="${anim.cls('rise', 0.2)}"><path transform="translate(30 26) scale(1)" d="M5 3h11a2 2 0 0 1 2 2v14H7a2 2 0 0 0-2 2V3Z M5 19a2 2 0 0 1 2-2h11" fill="none" stroke="${sq[3]}" stroke-width="1.8" stroke-linejoin="round"/>
<text x="64" y="45" class="b" font-size="19" fill="${c.text}">${esc(fit(p.name, maxName))}</text></g>`);
  const desc = wrap(p.description, Math.floor((HALF - 60) / charW(15)), 2);
  desc.forEach((line, i) => {
    parts.push(`<text x="30" y="${88 + i * 24}" font-size="15" fill="${c.muted}" class="${anim.cls('rise', 0.35 + i * 0.1)}">${esc(line)}</text>`);
  });
  const ly = 172;
  const langColor = LANG_COLORS[p.language] ?? sq[3];
  parts.push(`<g class="${anim.cls('rise', 0.6)}"><circle cx="37" cy="${ly - 5}" r="7" fill="${langColor}"/><text x="52" y="${ly}" font-size="14" fill="${c.text}">${esc(p.language)}</text></g>`);
  let tx = 52 + charW(14) * p.language.length + 24;
  p.tags.slice(0, 3).forEach((tag, i) => {
    const w = charW(13) * tag.length + 20;
    if (tx + w > HALF - 30 - 140) return;
    parts.push(`<g class="${anim.cls('pop', 0.7 + i * 0.1)}"><rect x="${r1(tx)}" y="${ly - 19}" width="${r1(w)}" height="26" rx="13" fill="${sq[0]}" stroke="${c.border}" stroke-width="1.2"/><text x="${r1(tx + w / 2)}" y="${ly - 1}" text-anchor="middle" class="s" fill="${c.text}">${esc(tag)}</text></g>`);
    tx += w + 8;
  });
  // A small square motif in the corner that ripples in.
  const rand = rng('proj-' + p.name);
  for (let k = 0; k < 10; k++) {
    for (let r = 0; r < 2; r++) {
      const lvl = Math.floor(rand() * 4) + (index % 2 === 0 ? 0 : 1);
      parts.push(`<rect x="${HALF - 30 - (10 - k) * 13 + 3}" y="${ly - 22 + r * 13}" width="10" height="10" rx="2" fill="${sq[Math.min(4, lvl)]}" class="${anim.cls('pop', 0.15 + k * 0.05 + r * 0.03)}"/>`);
    }
  }
  return cardSvg({ w: HALF, h: H, theme, anim, body: parts.join('\n'), title: `${p.name}: ${p.description}` });
}

// ---------- 8. links ----------

async function linkCard(theme, link, index) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(10);
  const W = 300, H = 84;
  const icon = getIcon(link.icon);
  const isz = 28;
  const logo = icon.kind === 'fill'
    ? `<path transform="translate(28 ${H / 2 - isz / 2}) scale(${isz / 24})" d="${icon.path}" fill="${contrast(icon.hex, c.card) < 2.2 ? c.text : icon.hex}"/>`
    : `<path transform="translate(28 ${H / 2 - isz / 2}) scale(${isz / 24})" d="${icon.path}" fill="none" stroke="${sq[3]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const parts = [`<g class="${anim.cls('pop', 0.2 + index * 0.15)}">${logo}</g>`,
    `<text x="72" y="${H / 2 + 7}" class="b ${anim.cls('rise', 0.35 + index * 0.15)}" font-size="20" fill="${c.text}">${esc(link.label)}</text>`];
  for (let k = 0; k < 3; k++) {
    parts.push(`<rect x="${W - 64 + k * 12}" y="${H / 2 - 5}" width="9" height="9" rx="2" fill="${sq[2 + k]}" class="${anim.cls('pop', 0.5 + index * 0.15 + k * 0.08)}"/>`);
  }
  return cardSvg({ w: W, h: H, theme, anim, body: parts.join('\n'), title: link.label });
}

// ---------- 9. footer ----------

async function footerCard(theme) {
  const c = config.colors[theme];
  const sq = c.squares;
  const anim = new Anim(10);
  const H = 160;
  const parts = [];
  parts.push(`<text x="40" y="52" fill="${c.text}" class="${anim.cls('fade', 0.2)}"><tspan fill="${sq[3]}" class="b">$</tspan> git push origin main</text>`);
  parts.push(`<text x="40" y="88" class="s ${anim.cls('fade', 0.6)}" fill="${c.muted}">Writing objects:</text>`);
  const bx = 40 + charW(13) * 17 + 12, n = 40;
  for (let k = 0; k < n; k++) {
    parts.push(`<rect x="${bx + k * 15}" y="77" width="12" height="12" rx="2.5" fill="${sq[0]}"/>`);
    parts.push(`<rect x="${bx + k * 15}" y="77" width="12" height="12" rx="2.5" fill="${sq[k < n - 8 ? 3 : 4]}" class="${anim.cls('pop', 0.8 + k * 0.045)}"/>`);
  }
  parts.push(`<text x="${bx + n * 15 + 10}" y="88" class="s b ${anim.cls('fade', 0.8 + n * 0.045)}" fill="${c.text}">100%</text>`);
  parts.push(`<text x="40" y="126" class="b ${anim.cls('rise', 1.2 + n * 0.045)}" fill="${c.text}">Everything up-to-date</text>`);
  parts.push(`<text x="${FULL - 40}" y="126" text-anchor="end" class="s ${anim.cls('fade', 1.4 + n * 0.045)}" fill="${c.muted}">${isSample ? 'cards drawn with sample data' : 'cards updated ' + shortDate(data.fetchedAt.slice(0, 10))}</text>`);
  return cardSvg({ w: FULL, h: H, theme, anim, body: parts.join('\n'), title: 'git push origin main: Everything up-to-date' });
}

// ---------- write everything ----------

await rm(CARDS_DIR, { recursive: true, force: true });
await mkdir(CARDS_DIR, { recursive: true });
const face = await facePixels();
const written = [];
async function save(name, makeCard) {
  for (const theme of THEMES) {
    const svg = await makeCard(theme);
    await writeFile(join(CARDS_DIR, `${name}-${theme}.svg`), svg);
    written.push(`${name}-${theme}.svg`);
  }
}

await save('header', (t) => headerCard(t, face));
await save('about', aboutCard);
await save('stack', stackCard);
await save('stats', statsCard);
await save('languages', languagesCard);
await save('streak', streakCard);
await save('projects', projectsHeadingCard);
for (const [i, p] of config.projects.entries()) await save(`project-${i + 1}`, (t) => projectCard(t, p, i));
for (const [i, l] of config.links.entries()) await save(`link-${i + 1}`, (t) => linkCard(t, l, i));
await save('footer', footerCard);

// README
function pic(name, alt, width, href) {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
}
const readme = [
  `<!-- Generated by profile/render.mjs. Edit profile/config.json, not this file. -->`,
  `<div align="center">`,
  '',
  pic('header', `${config.fullName}: ${config.role}`, '100%'),
  pic('about', 'About me as a git log', '100%'),
  pic('stack', 'My tech stack: ' + config.stack.map((t) => t.name).join(', '), '100%'),
  pic('stats', 'GitHub stats', '49%') + pic('languages', 'Languages I write', '49%'),
  pic('streak', 'Contribution streak', '100%'),
  pic('projects', 'Projects', '100%'),
  config.projects.map((p, i) => pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%', p.url)).join(''),
  config.links.map((l, i) => pic(`link-${i + 1}`, l.label, '23%', l.url)).join(''),
  pic('footer', 'git push origin main: Everything up-to-date', '100%'),
  '',
  `</div>`,
  '',
].join('\n');
await writeFile(join(root, 'README.md'), readme);

// Local preview at GitHub's README width, light and dark side by side.
const previewDir = join(here, 'preview');
await mkdir(previewDir, { recursive: true });
function previewColumn(theme) {
  const src = (n) => `../cards/${n}-${theme}.svg`;
  const img = (n, w) => `<img src="${src(n)}" style="width:${w}">`;
  return [
    img('header', '100%'), img('about', '100%'), img('stack', '100%'),
    `<div class="row">${img('stats', '49%')}${img('languages', '49%')}</div>`,
    img('streak', '100%'), img('projects', '100%'),
    `<div class="row wrap">${config.projects.map((_, i) => img(`project-${i + 1}`, '49%')).join('')}</div>`,
    `<div class="row">${config.links.map((_, i) => img(`link-${i + 1}`, '23%')).join('')}</div>`,
    img('footer', '100%'),
  ].join('\n');
}
await writeFile(join(previewDir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Profile preview</title>
<style>body{margin:0;display:flex;gap:24px;padding:24px;background:#888;font-family:system-ui}
.col{width:838px;padding:24px;border-radius:12px;display:flex;flex-direction:column;gap:6px}
.light{background:#fff}.dark{background:#0d1117}.row{display:flex;justify-content:center;gap:2%}.wrap{flex-wrap:wrap;row-gap:6px}
img{display:block;margin:0 auto}h2{margin:0 0 8px;font-size:14px}.light h2{color:#1f2328}.dark h2{color:#e6edf3}</style>
<div class="col light"><h2>Light</h2>${previewColumn('light')}</div>
<div class="col dark"><h2>Dark</h2>${previewColumn('dark')}</div>`);

console.log(`Rendered ${written.length} cards${isSample ? ' with sample data' : ''}, README.md and profile/preview/index.html.`);
