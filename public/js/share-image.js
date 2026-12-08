// "Share Image": draws the printed 5-generation pedigree as a picture (PNG) that can be
// sent by text or email. It is drawn straight onto a canvas with the same layout,
// sizes and colors as the printed Letter page, so it looks the same on every device.
import { store } from './store.js';
import { titleParts, SEX_LABEL, longDate, todayLong } from './format.js';
import { ancestorSlots } from './views/pedigree.js';

const GENS = 4; // generations of ancestors, like the printout ("5G" with the dog itself)
const DPI = 200; // 11 x 8.5 in at 200 dpi = 2200 x 1700 pixels
const PAGE_W = 792; // all measurements below are in points (1/72 in), as in the print styles
const PAGE_H = 612;

const C = {
  ink: '#1e2430', muted: '#697080', navy: '#1f3354', gold: '#a8873a',
  red: '#b3261e', purple: '#6b2d8f', line: '#9c8c5c', box: '#c9b98a', blank: '#e2d8bf',
};
const SANS = '"Source Sans 3", "Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif';
const TITLE_FONT = '"Times New Roman", Times, "Liberation Serif", serif';

// Per generation: font size, padding (top/bottom, left/right) and most lines shown.
const GEN_STYLE = {
  1: { size: 11, padY: 2.5, padX: 4.5, lines: 4 },
  2: { size: 10.5, padY: 2, padX: 4, lines: 4 },
  3: { size: 10, padY: 1.5, padX: 4, lines: 3 },
  4: { size: 9.3, padY: 1.5, padX: 4, lines: 3 },
};
const COLUMNS = [1.95, 1.6, 1.7, 1.8, 2.15];
const CELL_PAD = 10; // gap between a bracket line and the box
const STUB = 10.6; // line out of a box toward its own parents

const font = (weight, size, family = SANS) => `${weight} ${size}px ${family}`;

/** Make sure the program's fonts are ready before drawing (they are usually loaded already). */
async function fontsReady() {
  if (!document.fonts?.load) return;
  try {
    await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(font(w, 12, '"Source Sans 3"'), 'Ab')));
  } catch { /* fall back to system fonts */ }
}

/** Vertical position of the first baseline for a line of the given height. */
function baseline(ctx, top, lineHeight) {
  const m = ctx.measureText('Hg');
  const a = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent * 1.1;
  const d = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent * 1.3;
  return top + (lineHeight - (a + d)) / 2 + a;
}

/** Name with titles as styled words: titles bold, name semi-bold, colored for (Grand) Champions. */
function nameWords(dog) {
  const { before, after, color } = titleParts(dog, store.titles);
  const fill = color === 'purple' ? C.purple : color === 'red' ? C.red : C.ink;
  const words = [];
  const add = (text, weight) => text.split(/\s+/).filter(Boolean).forEach((w) => words.push({ text: w, weight, fill }));
  add(before.join(' '), 700);
  add(dog.registered_name, 600);
  add(after.join(' '), 700);
  return words;
}

/** Split one word that is wider than the box into pieces that fit. */
function breakWord(ctx, word, maxWidth) {
  const parts = [];
  let cur = '';
  for (const ch of word.text) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth) { parts.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((text) => ({ ...word, text }));
}

/** Wrap styled words into lines no wider than maxWidth; at most maxLines (the last one ends in "…"). */
function wrap(ctx, words, size, maxWidth, maxLines = Infinity) {
  const lines = [];
  let line = [];
  let width = 0;
  const measure = (w) => { ctx.font = font(w.weight, size); return ctx.measureText(w.text).width; };
  const spaceOf = (w) => { ctx.font = font(w.weight, size); return ctx.measureText(' ').width; };
  const queue = [];
  for (const w of words) {
    ctx.font = font(w.weight, size);
    if (ctx.measureText(w.text).width > maxWidth) queue.push(...breakWord(ctx, w, maxWidth)); else queue.push(w);
  }
  for (const w of queue) {
    const ww = measure(w);
    const gap = line.length ? spaceOf(w) : 0;
    if (line.length && width + gap + ww > maxWidth) {
      lines.push(line);
      line = [];
      width = 0;
    }
    line.push({ ...w, x: line.length ? width + spaceOf(w) : 0, width: ww });
    width = line.length > 1 ? width + spaceOf(w) + ww : ww;
  }
  if (line.length) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    const last = kept[maxLines - 1];
    // Add "…" to the last line, dropping letters until it fits.
    let tail = last[last.length - 1];
    ctx.font = font(tail.weight, size);
    let text = tail.text;
    while (text.length > 1 && tail.x + ctx.measureText(`${text}…`).width > maxWidth) text = text.slice(0, -1);
    last[last.length - 1] = { ...tail, text: `${text}…` };
    return kept;
  }
  return lines;
}

function drawLines(ctx, lines, size, left, top, lineHeight) {
  lines.forEach((line, i) => {
    for (const w of line) {
      ctx.font = font(w.weight, size);
      ctx.fillStyle = w.fill;
      ctx.fillText(w.text, left + w.x, baseline(ctx, top + i * lineHeight, lineHeight));
    }
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hLine(ctx, x1, x2, y) {
  ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
}
function vLine(ctx, x, y1, y2) {
  ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke();
}

/** "5G PEDIGREE", widely letter-spaced and centered, with a short gold rule beneath. */
function drawTitle(ctx, centerX, top) {
  const size = 25;
  ctx.font = font(700, size, TITLE_FONT);
  ctx.fillStyle = C.navy;
  const wide = 0.32 * size;
  const glyphs = [
    ...[...`${GENS + 1}`].map((ch) => ({ ch, after: 0.03 * size })),
    { ch: 'G', after: 0.03 * size + 0.02 * size },
    { ch: ' ', after: wide },
    ...[...'PEDIGREE'].map((ch) => ({ ch, after: wide })),
  ];
  glyphs[glyphs.length - 1].after = 0;
  const total = glyphs.reduce((s, g) => s + ctx.measureText(g.ch).width + g.after, 0);
  let x = centerX - total / 2;
  const y = baseline(ctx, top, size);
  for (const g of glyphs) {
    ctx.fillText(g.ch, x, y);
    x += ctx.measureText(g.ch).width + g.after;
  }
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 0.75;
  const ruleY = top + size + 4 + 0.375;
  hLine(ctx, centerX - 86.4, centerX + 86.4, ruleY);
  return size + 4 + 0.75;
}

/** The dog's own box: name, then a two-column list of facts. Returns nothing; draws centered at cy. */
function drawSubject(ctx, dog, x, cy, width) {
  const pad = { t: 8, r: 8, b: 7, l: 8 };
  const inner = width - pad.l - pad.r;
  const nameSize = 12.5;
  const nameLH = nameSize * 1.25;
  const nameLines = wrap(ctx, nameWords(dog), nameSize, inner);
  const factSize = 8.6;
  const factLH = factSize * 1.45;
  const facts = [
    ['Sex', SEX_LABEL[dog.sex]],
    ['Born', longDate(dog.date_of_birth)],
    ['Reg. No.', dog.registration_no],
    ['Color', dog.color],
    ['Breeder', dog.breeder],
    ['Owner', dog.owner],
  ].filter(([, v]) => v);
  if (dog.call_name) facts.unshift(['Call name', dog.call_name]);
  ctx.font = font(400, factSize);
  const labelW = Math.max(0, ...facts.map(([k]) => ctx.measureText(k).width));
  const valueW = inner - labelW - 6;
  const factRows = facts.map(([k, v]) => ({
    k,
    lines: wrap(ctx, String(v).split(/\s+/).filter(Boolean).map((t) => ({ text: t, weight: 600, fill: C.ink })), factSize, valueW),
  }));
  const factsH = factRows.reduce((s, r) => s + r.lines.length * factLH, 0) + Math.max(0, factRows.length - 1) * 1.5;
  const height = pad.t + nameLines.length * nameLH + (facts.length ? 6 + factsH : 0) + pad.b + 2;
  const y = cy - height / 2;

  roundRect(ctx, x + 0.5, y + 0.5, width - 1, height - 1, 4);
  ctx.fillStyle = '#fffdf7';
  ctx.fill();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 1;
  ctx.stroke();

  let ty = y + 1 + pad.t;
  drawLines(ctx, nameLines, nameSize, x + 1 + pad.l, ty, nameLH);
  ty += nameLines.length * nameLH + 6;
  for (const row of factRows) {
    ctx.font = font(400, factSize);
    ctx.fillStyle = C.muted;
    ctx.fillText(row.k, x + 1 + pad.l, baseline(ctx, ty, factLH));
    drawLines(ctx, row.lines, factSize, x + 1 + pad.l + labelW + 6, ty, factLH);
    ty += row.lines.length * factLH + 1.5;
  }
}

/** An ancestor's box (or a dashed empty box), centered on cy. Returns its right edge. */
function drawAncestor(ctx, d, g, x, cy, width, maxHeight) {
  const st = GEN_STYLE[g];
  if (!d) {
    const h = 12;
    roundRect(ctx, x + 0.3, cy - h / 2 + 0.3, width - 0.6, h - 0.6, 2.5);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.setLineDash([2, 1.5]);
    ctx.strokeStyle = C.blank;
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  const lh = st.size * 1.13;
  const inner = width - 1.2 - 2 * st.padX;
  const room = Math.max(1, Math.floor((maxHeight - 1.2 - 2 * st.padY) / lh));
  const lines = wrap(ctx, nameWords(d), st.size, inner, Math.min(st.lines, room));
  const h = lines.length * lh + 2 * st.padY + 1.2;
  const y = cy - h / 2;
  roundRect(ctx, x + 0.3, y + 0.3, width - 0.6, h - 0.6, 2.5);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.strokeStyle = C.box;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  drawLines(ctx, lines, st.size, x + 0.6 + st.padX, y + 0.6 + st.padY, lh);
}

/** Draw the whole page for one dog. Returns a canvas of 2200 x 1700 pixels. */
export async function drawPedigreeImage(dog) {
  await fontsReady();
  const scale = DPI / 72;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_W * scale);
  canvas.height = Math.round(PAGE_H * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Frame: navy double border with a thin gold line just inside it.
  const fw = 10.38 * 72;
  const fh = 7.86 * 72;
  const fx = (PAGE_W - fw) / 2;
  const fy = (PAGE_H - fh) / 2;
  ctx.strokeStyle = C.navy;
  ctx.lineWidth = 0.75;
  ctx.strokeRect(fx + 0.375, fy + 0.375, fw - 0.75, fh - 0.75);
  ctx.strokeRect(fx + 1.875, fy + 1.875, fw - 3.75, fh - 3.75);
  ctx.strokeStyle = C.gold;
  ctx.strokeRect(fx + 4.875, fy + 4.875, fw - 9.75, fh - 9.75);

  // Content area inside the border and padding.
  const bx = fx + 2.25;
  const by = fy + 2.25;
  const cx = bx + 11.52;
  const cw = fw - 4.5 - 2 * 11.52;
  let cy = by + 7.2 + 1.44;
  cy += drawTitle(ctx, cx + cw / 2, cy) + 4.32;
  const treeTop = cy;
  const treeBottom = fy + fh - 2.25 - 8.64;
  const treeH = treeBottom - treeTop;

  // Columns and rows, as in the printed grid.
  const totalFr = COLUMNS.reduce((a, b) => a + b, 0);
  const colX = [];
  let acc = cx;
  for (const fr of COLUMNS) { colX.push(acc); acc += (fr / totalFr) * cw; }
  colX.push(cx + cw);
  const rows = 2 ** GENS;
  const rowH = treeH / rows;

  const slots = ancestorSlots(dog, GENS);
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = C.line;

  // The dog itself.
  const subjRight = colX[1] - CELL_PAD;
  drawSubject(ctx, dog, colX[0], treeTop + treeH / 2, subjRight - colX[0]);
  if (slots[2] || slots[3]) {
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 0.75;
    hLine(ctx, subjRight, subjRight + STUB, treeTop + treeH / 2);
  }

  for (let g = 1; g <= GENS; g++) {
    const span = rows / 2 ** g;
    for (let i = 2 ** g; i < 2 ** (g + 1); i++) {
      const child = slots[i >> 1];
      const d = slots[i];
      if (!child || (!d && !slots[i ^ 1])) continue; // nothing drawn here
      const pos = i - 2 ** g;
      const top = treeTop + pos * span * rowH;
      const h = span * rowH;
      const mid = top + h / 2;
      const left = colX[g];
      const right = g === GENS ? colX[g + 1] - 1 : colX[g + 1] - CELL_PAD;
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 0.75;
      hLine(ctx, left, left + CELL_PAD, mid); // from the bracket into the box
      if (i % 2 === 0) vLine(ctx, left, mid, top + h); // sire: bracket runs down to the dam
      else vLine(ctx, left, top, mid); // dam: bracket runs up to the sire
      if (d && g < GENS && (slots[2 * i] || slots[2 * i + 1])) hLine(ctx, right, right + STUB, mid);
      drawAncestor(ctx, d, g, left + CELL_PAD, mid, right - left - CELL_PAD, h);
    }
  }

  // "Printed <date>" in the bottom-left corner.
  ctx.font = font(400, 6.5);
  ctx.fillStyle = C.muted;
  const lh = 6.5 * 1.45;
  ctx.fillText(`Printed ${todayLong()}`, bx + 0.22 * 72, baseline(ctx, fy + fh - 2.25 - 0.12 * 72 - lh, lh));
  return canvas;
}

function toBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
}

export function imageFileName(dog) {
  const safe = dog.registered_name.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim() || 'Dog';
  return `${safe} pedigree.png`;
}

/** Build the picture for a dog. Returns { file, url } (url is for previews and downloads). */
export async function makePedigreeImage(dog) {
  const blob = await toBlob(await drawPedigreeImage(dog));
  const file = new File([blob], imageFileName(dog), { type: 'image/png' });
  return { file, url: URL.createObjectURL(blob) };
}

/** Can this device hand a picture to its share menu (Messages, Mail, ...)? */
export function canShareFile(file) {
  try {
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

/** Open the share menu. Resolves 'shared', 'cancelled' or 'blocked' (needs another tap). */
export async function shareFile(file, title) {
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled';
    return 'blocked';
  }
}

export function downloadUrl(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
