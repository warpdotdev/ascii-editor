'use strict';

/* ───────────────────────── Elements ───────────────────────── */
const $ = id => document.getElementById(id);

const el = {
  drop: $('drop'), file: $('file'),
  width: $('width'), widthVal: $('widthVal'),
  contrast: $('contrast'), contrastVal: $('contrastVal'),
  bright: $('bright'), brightVal: $('brightVal'),
  invert: $('invert'), ramp: $('ramp'),
  colorMode: $('colorMode'),
  inkRow: $('inkRow'), ink: $('ink'),
  gradRow: $('gradRow'), gradA: $('gradA'), gradB: $('gradB'),
  paletteRow: $('paletteRow'), paletteSwatches: $('paletteSwatches'), addColor: $('addColor'),
  bg: $('bg'), sat: $('sat'), satVal: $('satVal'),
  addFrame: $('addFrame'), replaceFrame: $('replaceFrame'), frames: $('frames'),
  fps: $('fps'), fpsVal: $('fpsVal'), playFrames: $('playFrames'), transition: $('transition'),
  copyBtn: $('copyBtn'), txtBtn: $('txtBtn'), pngBtn: $('pngBtn'), htmlBtn: $('htmlBtn'),
  saveBtn: $('saveBtn'), gallery: $('gallery'),
  cellEditor: $('cellEditor'), selCount: $('selCount'), cellChar: $('cellChar'),
  resetChar: $('resetChar'),
  cellColorEdit: $('cellColorEdit'), resetColor: $('resetColor'), deselect: $('deselect'),
  cellGradA: $('cellGradA'), cellGradB: $('cellGradB'),
  cellGradDir: $('cellGradDir'), cellGradFill: $('cellGradFill'),
  stage: $('stage'), empty: $('emptyState'), art: $('art'),
  work: $('work'), toast: $('toast'),
};

/* ───────────────────────── State ───────────────────────── */
let sourceImg = null;            // loaded HTMLImageElement
let grid = null;                 // { cols, rows, cells:[{ch, r,g,b, lum, override?}] }
let palette = ['#ff5555', '#f1fa8c', '#50fa7b', '#8be9fd', '#bd93f9'];

// manual cell editing
let chSpans = [];                // span DOM nodes indexed by cell index
let selected = new Set();        // currently selected cell indices
let selecting = false, selStart = -1;
let editedIdx = new Set();       // cells changed by hand (char and/or color)

// saved creations
let creations = [];
let activeCreation = null;
const STORE_KEY = 'asciiStudioCreations';

// stop-motion frames
let frames = [];            // each entry is a deep copy of grid.cells
let frameSel = -1;          // currently selected frame (for Replace / editing)
let frameDirty = false;     // working grid has unsaved edits vs its source frame
let playing = false, playTimer = null, playIdx = 0, savedWorking = null;

const FONT_STACK = '"SF Mono","Menlo","Consolas","Courier New",monospace';
// monospace glyph aspect ratio (height / width) — used to keep image proportions
const CHAR_ASPECT = 1.6;

/* ───────────────────────── Image loading ───────────────────────── */
el.drop.addEventListener('click', () => el.file.click());
el.file.addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); });

['dragenter', 'dragover'].forEach(ev =>
  el.drop.addEventListener(ev, e => { e.preventDefault(); el.drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev =>
  el.drop.addEventListener(ev, e => { e.preventDefault(); el.drop.classList.remove('drag'); }));
el.drop.addEventListener('drop', e => {
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) loadFile(f);
});
// allow dropping anywhere on the stage too
['dragover', 'drop'].forEach(ev =>
  el.stage.addEventListener(ev, e => e.preventDefault()));
el.stage.addEventListener('drop', e => {
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) loadFile(f);
});

function loadFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => { sourceImg = img; convert(); };
    img.onerror = () => toast('Could not read that image');
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

/* ───────────────────────── Conversion ───────────────────────── */
function convert() {
  if (!sourceImg) return;

  const cols = +el.width.value;
  const rows = Math.max(1, Math.round(cols * (sourceImg.height / sourceImg.width) / CHAR_ASPECT));

  const c = el.work;
  c.width = cols; c.height = rows;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, cols, rows);
  ctx.drawImage(sourceImg, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;

  const ramp = el.ramp.value;
  const contrast = +el.contrast.value;
  const brightAdj = +el.bright.value;
  const invert = el.invert.checked;

  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      let r = data[i], g = data[i + 1], b = data[i + 2];
      const a = data[i + 3] / 255;
      // luminance 0..1
      let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      // contrast around mid then brightness offset
      lum = (lum - 0.5) * contrast + 0.5 + brightAdj / 255;
      lum = Math.min(1, Math.max(0, lum)) * a;   // transparent → dark
      if (invert) lum = 1 - lum;
      const idx = Math.min(ramp.length - 1, Math.max(0, Math.round(lum * (ramp.length - 1))));
      cells.push({ ch: ramp[idx], ch0: ramp[idx], r, g, b, lum });
    }
  }
  grid = { cols, rows, cells };
  // a fresh grid invalidates hand edits / selection / frames (cell layout changes)
  selected.clear();
  editedIdx.clear();
  if (playing) stopPlaying();
  frames = [];
  frameSel = -1;
  frameDirty = false;
  renderFrames();
  updateEditor();
  render();
}

/* ───────────────────────── Color resolution ───────────────────────── */
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v)))
    .toString(16).padStart(2, '0')).join('');
}
function mix(a, b, t) {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}
function dist2(a, b) {
  const dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}
function applySat(rgb, sat) {
  if (sat === 1) return rgb;
  const l = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  return {
    r: l + (rgb.r - l) * sat,
    g: l + (rgb.g - l) * sat,
    b: l + (rgb.b - l) * sat,
  };
}

// Returns the hex color for one cell given the active color mode.
function cellColor(cell) {
  const mode = el.colorMode.value;
  const sat = +el.sat.value / 100;
  let rgb;
  if (cell.override) {
    rgb = applySat(hexToRgb(cell.override), sat);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }
  if (mode === 'mono') {
    rgb = hexToRgb(el.ink.value);
  } else if (mode === 'gradient') {
    rgb = mix(hexToRgb(el.gradA.value), hexToRgb(el.gradB.value), cell.lum);
  } else if (mode === 'palette') {
    const src = { r: cell.r, g: cell.g, b: cell.b };
    let best = palette[0], bd = Infinity;
    for (const p of palette) {
      const d = dist2(src, hexToRgb(p));
      if (d < bd) { bd = d; best = p; }
    }
    rgb = hexToRgb(best);
  } else { // original
    rgb = { r: cell.r, g: cell.g, b: cell.b };
  }
  rgb = applySat(rgb, sat);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/* ───────────────────────── Render ───────────────────────── */
function render() {
  if (!grid) return;
  el.empty.classList.add('hidden');
  el.art.classList.add('show');
  el.art.style.background = el.bg.value;
  el.art.style.color = el.ink.value;

  // scale font so the whole thing fits the stage width comfortably
  const stageW = el.stage.clientWidth - 60;
  const charW = Math.max(3, Math.min(14, stageW / grid.cols));
  el.art.style.fontSize = (charW * CHAR_ASPECT) + 'px';
  el.art.style.fontFamily = FONT_STACK;

  el.art.innerHTML = gridHTML(grid.cells);
  el.art.classList.add('selectable');
  chSpans = Array.from(el.art.getElementsByClassName('ch'));
}

// Build the <span> grid HTML for a given cell array (shared by render + playback).
// `delays` (optional) bakes a unitless per-character --d var for dissolve playback.
function gridHTML(cells, delays) {
  const mono = el.colorMode.value === 'mono';
  let html = '';
  let i = 0;
  for (let y = 0; y < grid.rows; y++) {
    html += '<span class="ln">';
    for (let x = 0; x < grid.cols; x++, i++) {
      const cell = cells[i];
      const ch = escapeChar(cell.ch);
      // mono mode inherits the <pre> color, except cells with a manual override
      const colorStyle = (!mono || cell.override) ? `color:${cellColor(cell)};` : '';
      const delayStyle = delays ? `--d:${delays[i]};` : '';
      const cls = selected.has(i) ? 'ch sel' : 'ch';
      html += `<span class="${cls}" data-idx="${i}" style="${colorStyle}${delayStyle}">${ch}</span>`;
    }
    html += '</span>';
  }
  return html;
}

function escapeChar(ch) {
  if (ch === '<') return '&lt;';
  if (ch === '>') return '&gt;';
  if (ch === '&') return '&amp;';
  if (ch === ' ') return '&nbsp;';
  return ch;
}

/* ───────── Cell selection + multi-edit ───────── */
el.art.addEventListener('mousedown', e => {
  if (playing) return;   // ignore clicks during playback
  const span = e.target.closest('.ch');
  if (!span) return;
  e.preventDefault();
  selecting = true;
  selStart = +span.dataset.idx;
  setSelectionRect(selStart, selStart);
});
el.art.addEventListener('mousemove', e => {
  if (!selecting) return;
  const span = e.target.closest('.ch');
  if (!span) return;
  setSelectionRect(selStart, +span.dataset.idx);
});
document.addEventListener('mouseup', () => {
  if (selecting) { selecting = false; updateEditor(); }
});

// Rectangular marquee from cell a to cell b.
function setSelectionRect(a, b) {
  const cols = grid.cols;
  const aR = Math.floor(a / cols), aC = a % cols;
  const bR = Math.floor(b / cols), bC = b % cols;
  const r0 = Math.min(aR, bR), r1 = Math.max(aR, bR);
  const c0 = Math.min(aC, bC), c1 = Math.max(aC, bC);
  const next = new Set();
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) next.add(r * cols + c);

  for (const i of selected) if (!next.has(i)) chSpans[i] && chSpans[i].classList.remove('sel');
  for (const i of next) if (!selected.has(i)) chSpans[i] && chSpans[i].classList.add('sel');
  selected = next;
  updateEditor();
}

function clearSelection() {
  for (const i of selected) chSpans[i] && chSpans[i].classList.remove('sel');
  selected.clear();
  updateEditor();
}

function updateEditor() {
  const n = selected.size;
  el.cellEditor.classList.toggle('hidden', n === 0);
  if (!n) return;
  el.selCount.textContent = n === 1 ? '1 cell' : `${n} cells`;

  // Reflect the character currently in the selected cell(s) — blank if mixed.
  let ch = null, mixed = false;
  for (const i of selected) {
    const c = grid.cells[i].ch;
    if (ch === null) ch = c;
    else if (c !== ch) { mixed = true; break; }
  }
  el.cellChar.value = mixed || ch === ' ' ? '' : ch;

  // For a single cell, also reflect its current color in the picker.
  if (n === 1) {
    const i = selected.values().next().value;
    el.cellColorEdit.value = cellColor(grid.cells[i]);
  }
}

// Set the character of every selected cell.
function setSelectedChar(ch) {
  if (!selected.size) return;
  for (const i of selected) { grid.cells[i].ch = ch; editedIdx.add(i); }
  frameDirty = true;
  render();
}
// Set / clear an explicit color on every selected cell.
function setSelectedColor(hex) {
  if (!selected.size) return;
  for (const i of selected) {
    if (hex === null) delete grid.cells[i].override;
    else { grid.cells[i].override = hex; }
    editedIdx.add(i);
  }
  frameDirty = true;
  render();
}

// Restore the auto-generated character on every selected cell.
function resetSelectedChar() {
  if (!selected.size) return;
  for (const i of selected) { grid.cells[i].ch = grid.cells[i].ch0; editedIdx.add(i); }
  frameDirty = true;
  updateEditor();   // refresh the char input to reflect the restored value
  render();
}

// Paint a linear color gradient across the selection's bounding box.
function gradientFillSelected() {
  if (!selected.size) return;
  const cols = grid.cols;
  let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
  for (const i of selected) {
    const r = Math.floor(i / cols), c = i % cols;
    if (r < minR) minR = r; if (r > maxR) maxR = r;
    if (c < minC) minC = c; if (c > maxC) maxC = c;
  }
  const spanR = Math.max(1, maxR - minR), spanC = Math.max(1, maxC - minC);
  const a = hexToRgb(el.cellGradA.value), b = hexToRgb(el.cellGradB.value);
  const dir = el.cellGradDir.value;
  for (const i of selected) {
    const r = (Math.floor(i / cols) - minR) / spanR;
    const c = (i % cols - minC) / spanC;
    let t;
    if (dir === 'h') t = c;
    else if (dir === 'v') t = r;
    else if (dir === 'd1') t = (c + r) / 2;        // ↘ top-left → bottom-right
    else t = ((1 - c) + r) / 2;                    // ↙ top-right → bottom-left
    const m = mix(a, b, Math.max(0, Math.min(1, t)));
    grid.cells[i].override = rgbToHex(m.r, m.g, m.b);
    editedIdx.add(i);
  }
  frameDirty = true;
  render();
}

el.cellChar.addEventListener('input', () => {
  const v = [...el.cellChar.value];
  setSelectedChar(v.length ? v[0] : ' ');
});
el.resetChar.addEventListener('click', resetSelectedChar);
el.cellColorEdit.addEventListener('input', () => setSelectedColor(el.cellColorEdit.value));
el.resetColor.addEventListener('click', () => setSelectedColor(null));
el.cellGradFill.addEventListener('click', gradientFillSelected);
el.deselect.addEventListener('click', clearSelection);

// Type directly onto the canvas when cells are selected.
document.addEventListener('keydown', e => {
  if (!selected.size) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'Escape') { clearSelection(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); setSelectedChar(' '); return; }
  if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setSelectedChar(e.key); }
});

/* ───────────────────────── Palette UI ───────────────────────── */
function renderPalette() {
  el.paletteSwatches.innerHTML = '';
  palette.forEach((color, idx) => {
    const chip = document.createElement('button');
    chip.className = 'pchip';
    chip.style.background = color;
    chip.title = color;
    chip.addEventListener('click', () => editChip(idx, chip));
    if (palette.length > 1) {
      const x = document.createElement('span');
      x.className = 'x'; x.textContent = '×';
      x.addEventListener('click', e => {
        e.stopPropagation();
        palette.splice(idx, 1);
        renderPalette(); render();
      });
      chip.appendChild(x);
    }
    el.paletteSwatches.appendChild(chip);
  });
}
function editChip(idx, chip) {
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = palette[idx];
  picker.style.position = 'absolute';
  picker.style.opacity = '0';
  chip.appendChild(picker);
  picker.addEventListener('input', () => { palette[idx] = picker.value; renderPalette(); render(); });
  picker.addEventListener('change', () => picker.remove());
  picker.click();
}
el.addColor.addEventListener('click', () => {
  palette.push('#ffffff');
  renderPalette(); render();
});

/* ───────────────────────── Control wiring ───────────────────────── */
// sliders/options that require a full re-convert (touch the pixel sampling)
[el.width, el.contrast, el.bright, el.invert, el.ramp].forEach(c =>
  c.addEventListener('input', () => { syncLabels(); convert(); }));

// controls that only restyle the existing grid
[el.colorMode, el.ink, el.gradA, el.gradB, el.bg, el.sat].forEach(c =>
  c.addEventListener('input', () => { syncLabels(); syncColorUI(); render(); }));

function syncLabels() {
  el.widthVal.textContent = el.width.value;
  el.contrastVal.textContent = (+el.contrast.value).toFixed(1);
  el.brightVal.textContent = el.bright.value;
  el.satVal.textContent = el.sat.value + '%';
}

function syncColorUI() {
  const mode = el.colorMode.value;
  el.inkRow.classList.toggle('hidden', mode !== 'mono');
  el.gradRow.classList.toggle('hidden', mode !== 'gradient');
  el.paletteRow.classList.toggle('hidden', mode !== 'palette');
}

window.addEventListener('resize', () => { if (grid) render(); });

/* ───────────────────────── Export ───────────────────────── */
function plainText() {
  let out = '';
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) out += grid.cells[y * grid.cols + x].ch;
    out += '\n';
  }
  return out;
}

function download(name, content, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

el.copyBtn.addEventListener('click', () => {
  if (!grid) return toast('Nothing to copy yet');
  navigator.clipboard.writeText(plainText())
    .then(() => toast('ASCII copied to clipboard'))
    .catch(() => toast('Copy failed'));
});

el.txtBtn.addEventListener('click', () => {
  if (!grid) return toast('Upload an image first');
  download('ascii-art.txt', plainText(), 'text/plain');
  toast('Downloaded ascii-art.txt');
});

el.pngBtn.addEventListener('click', exportPNG);
el.htmlBtn.addEventListener('click', exportHTML);

// Paint the current grid onto a fresh canvas at the given font size.
function renderToCanvas(fs) {
  const cw = fs / CHAR_ASPECT;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(grid.cols * cw));
  c.height = Math.max(1, Math.ceil(grid.rows * fs));
  const ctx = c.getContext('2d');
  ctx.fillStyle = el.bg.value;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = `${fs}px ${FONT_STACK}`;
  ctx.textBaseline = 'top';
  let i = 0;
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++, i++) {
      const cell = grid.cells[i];
      if (cell.ch === ' ') continue;
      ctx.fillStyle = cellColor(cell);   // honors mode + per-cell override
      ctx.fillText(cell.ch, x * cw, y * fs);
    }
  }
  return c;
}

function exportPNG() {
  if (!grid) return toast('Upload an image first');
  renderToCanvas(16).toBlob(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ascii-art.png';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Downloaded ascii-art.png');
  });
}

function exportHTML() {
  if (!grid) return toast('Upload an image first');
  const inner = gridHTML(grid.cells);
  const doc = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>ASCII Art</title>
<style>
  html,body{margin:0;height:100%;background:${el.bg.value};
    display:flex;align-items:center;justify-content:center;}
  pre{font-family:${FONT_STACK};font-size:10px;line-height:1;white-space:pre;
    margin:0;color:${el.ink.value};}
  pre .ch{display:inline-block;}
  pre .ln{display:block;}
</style></head>
<body><pre class="art">${inner}</pre></body></html>`;
  download('ascii-art.html', doc, 'text/html');
  toast('Downloaded ascii-art.html');
}

/* ───────────────────────── Save & compare ───────────────────────── */
function gatherSettings() {
  return {
    width: el.width.value, contrast: el.contrast.value, bright: el.bright.value,
    invert: el.invert.checked, ramp: el.ramp.value, colorMode: el.colorMode.value,
    ink: el.ink.value, gradA: el.gradA.value, gradB: el.gradB.value,
    palette: palette.slice(), bg: el.bg.value, sat: el.sat.value,
  };
}

function applySettings(s) {
  el.width.value = s.width; el.contrast.value = s.contrast; el.bright.value = s.bright;
  el.invert.checked = s.invert; el.ramp.value = s.ramp; el.colorMode.value = s.colorMode;
  el.ink.value = s.ink; el.gradA.value = s.gradA; el.gradB.value = s.gradB;
  palette = (s.palette || []).slice();
  el.bg.value = s.bg; el.sat.value = s.sat;
  syncLabels(); syncColorUI(); renderPalette();
}

function serializeEdits() {
  const out = [];
  for (const i of editedIdx) {
    const cell = grid.cells[i];
    out.push({ idx: i, ch: cell.ch, override: cell.override || null });
  }
  return out;
}

function applyEdits(list) {
  if (!list) return;
  for (const e of list) {
    if (e.idx >= grid.cells.length) continue;
    grid.cells[e.idx].ch = e.ch;
    if (e.override) grid.cells[e.idx].override = e.override;
    editedIdx.add(e.idx);
  }
}

// Small PNG data URL of the current art for the gallery tile.
function makeThumb() {
  const fs = Math.min(10, Math.max(2, 140 * CHAR_ASPECT / grid.cols));
  return renderToCanvas(fs).toDataURL('image/png');
}

// Re-encode the source image small enough to persist in localStorage.
function compactSource() {
  const max = 900;
  const scale = Math.min(1, max / Math.max(sourceImg.width, sourceImg.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sourceImg.width * scale));
  c.height = Math.max(1, Math.round(sourceImg.height * scale));
  c.getContext('2d').drawImage(sourceImg, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function saveCreation() {
  if (!grid || !sourceImg) return toast('Upload an image first');
  creations.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: 'Version ' + (creations.length + 1),
    thumb: makeThumb(),
    imgSrc: compactSource(),
    settings: gatherSettings(),
    edits: serializeEdits(),
  });
  persist();
  renderGallery();
  toast('Saved');
}

function renderGallery() {
  el.gallery.classList.toggle('hidden', creations.length === 0);
  el.gallery.innerHTML = '';
  creations.forEach(cr => {
    const item = document.createElement('div');
    item.className = 'gitem' + (cr.id === activeCreation ? ' active' : '');

    const img = document.createElement('img');
    img.src = cr.thumb; img.alt = cr.name;
    item.appendChild(img);

    const name = document.createElement('input');
    name.className = 'gname'; name.value = cr.name;
    name.addEventListener('click', e => e.stopPropagation());
    name.addEventListener('change', () => { cr.name = name.value; persist(); });
    item.appendChild(name);

    const del = document.createElement('button');
    del.className = 'gdel'; del.textContent = '×'; del.title = 'Delete';
    del.addEventListener('click', e => {
      e.stopPropagation();
      creations = creations.filter(c => c.id !== cr.id);
      if (activeCreation === cr.id) activeCreation = null;
      persist(); renderGallery();
    });
    item.appendChild(del);

    item.addEventListener('click', () => loadCreation(cr.id));
    el.gallery.appendChild(item);
  });
}

function loadCreation(id) {
  const cr = creations.find(c => c.id === id);
  if (!cr) return;
  activeCreation = id;
  applySettings(cr.settings);
  const img = new Image();
  img.onload = () => {
    sourceImg = img;
    convert();              // clears edits/selection, rebuilds grid
    applyEdits(cr.edits);   // re-apply this version's hand edits
    render();
    renderGallery();        // refresh active highlight
  };
  img.src = cr.imgSrc;
}

function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(creations));
  } catch (err) {
    toast('Saved this session only (storage full)');
  }
}

function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) creations = JSON.parse(raw);
  } catch (err) { creations = []; }
  renderGallery();
}

el.saveBtn.addEventListener('click', saveCreation);

/* ───────────────────────── Stop-motion frames ───────────────────────── */
function snapshotCells() {
  return grid.cells.map(c => ({ ...c }));
}

// Render an arbitrary cell array to a small PNG data URL for the frame strip.
function thumbForCells(cells) {
  const fs = Math.min(10, Math.max(2, 120 * CHAR_ASPECT / grid.cols));
  const saved = grid.cells;
  grid.cells = cells;
  const url = renderToCanvas(fs).toDataURL('image/png');
  grid.cells = saved;
  return url;
}

// Save the working grid back into the frame it was loaded from, if it was edited.
function commitFrame() {
  if (frameDirty && frameSel >= 0 && frameSel < frames.length) {
    frames[frameSel] = snapshotCells();
    frameDirty = false;
    renderFrames();
  }
}

function addFrameNow() {
  if (!grid) return toast('Upload an image first');
  if (playing) return;
  frames.push(snapshotCells());      // capture current canvas as a new frame
  frameSel = frames.length - 1;
  frameDirty = false;                // the canvas now matches this new frame
  renderFrames();
  toast('Frame ' + frames.length + ' captured');
}

function replaceFrameNow() {
  if (playing) return;
  if (frameSel < 0) return toast('Click a frame to select it first');
  frames[frameSel] = snapshotCells();
  frameDirty = false;
  renderFrames();
  toast('Frame ' + (frameSel + 1) + ' updated');
}

// Load a frame back into the working grid so you can keep editing it.
function loadFrame(i) {
  if (playing || !grid || i < 0 || i >= frames.length) return;
  commitFrame();                     // save edits to the frame we're leaving
  grid.cells = frames[i].map(c => ({ ...c }));
  frameSel = i;
  frameDirty = false;
  selected.clear();
  updateEditor();
  render();
  renderFrames();
}

function deleteFrame(i) {
  frames.splice(i, 1);
  if (frameSel === i) { frameSel = -1; frameDirty = false; }
  else if (frameSel > i) frameSel--;
  renderFrames();
}

function renderFrames() {
  el.frames.innerHTML = '';
  frames.forEach((cells, i) => {
    const item = document.createElement('button');
    item.className = 'frame' + (i === frameSel ? ' active' : '');
    item.title = 'Frame ' + (i + 1);

    const img = document.createElement('img');
    img.src = thumbForCells(cells);
    item.appendChild(img);

    const num = document.createElement('span');
    num.className = 'fnum'; num.textContent = i + 1;
    item.appendChild(num);

    const del = document.createElement('span');
    del.className = 'fdel'; del.textContent = '×'; del.title = 'Delete frame';
    del.addEventListener('click', e => { e.stopPropagation(); if (!playing) deleteFrame(i); });
    item.appendChild(del);

    item.addEventListener('click', () => loadFrame(i));
    el.frames.appendChild(item);
  });
}

let playHTML = [];          // pre-rendered HTML per frame (plain), built at play start
let playHTMLfx = [];        // dissolve variant (per-char delay vars), when needed
let playMode = 'none';      // active transition for this playback session

// Transition timings scale with FPS so a transition never outlasts its frame.
function setTransitionTiming() {
  const interval = 1000 / (+el.fps.value);
  el.art.style.setProperty('--tfade', (interval * 0.7 / 1000).toFixed(3) + 's');
  el.art.style.setProperty('--tspread', (interval * 0.6 / 1000).toFixed(3) + 's');
}

function frameTick() {
  if (playMode === 'dissolve') {
    el.art.classList.remove('tr-fade');
    el.art.innerHTML = playHTMLfx[playIdx];       // new children → per-char fade restarts
    el.art.classList.add('tr-dissolve');
  } else if (playMode === 'fade') {
    el.art.classList.remove('tr-dissolve', 'tr-fade');
    void el.art.offsetWidth;                       // reflow so the fade re-triggers
    el.art.innerHTML = playHTML[playIdx];
    el.art.classList.add('tr-fade');
  } else {
    el.art.classList.remove('tr-fade', 'tr-dissolve');
    el.art.innerHTML = playHTML[playIdx];
  }
  playIdx = (playIdx + 1) % playHTML.length;
}

// (Re)build the pre-rendered frame HTML for the current transition mode.
function buildPlayback() {
  playMode = el.transition.value;
  const saved = grid.cells;
  playHTML = frames.map(cells => { grid.cells = cells; return gridHTML(cells); });
  if (playMode === 'dissolve') {
    // one random delay per cell, shared across frames so the pattern is stable
    const delays = saved.map(() => Math.random().toFixed(3));
    playHTMLfx = frames.map(cells => { grid.cells = cells; return gridHTML(cells, delays); });
  } else {
    playHTMLfx = [];
  }
  grid.cells = saved;
}

function playFramesNow() {
  if (frames.length < 2) return toast('Capture at least 2 frames first');
  commitFrame();                     // fold in-progress edits into their frame first
  playing = true;
  savedWorking = snapshotCells();
  selected.clear();
  updateEditor();
  buildPlayback();
  setTransitionTiming();
  playIdx = 0;
  el.playFrames.textContent = '⏹ Stop';
  frameTick();
  playTimer = setInterval(frameTick, 1000 / (+el.fps.value));
}

function stopPlaying() {
  if (!playing) return;
  clearInterval(playTimer); playTimer = null;
  playing = false;
  el.art.classList.remove('tr-fade', 'tr-dissolve');
  if (savedWorking) grid.cells = savedWorking;
  savedWorking = null;
  el.playFrames.textContent = '▶ Play';
  render();
}

function togglePlay() { playing ? stopPlaying() : playFramesNow(); }

el.addFrame.addEventListener('click', addFrameNow);
el.replaceFrame.addEventListener('click', replaceFrameNow);
el.playFrames.addEventListener('click', togglePlay);
el.fps.addEventListener('input', () => {
  el.fpsVal.textContent = el.fps.value;
  if (playing) {                                 // restart timer + retime transitions
    clearInterval(playTimer);
    setTransitionTiming();
    playTimer = setInterval(frameTick, 1000 / (+el.fps.value));
  }
});
el.transition.addEventListener('change', () => {
  if (playing) buildPlayback();                  // rebuild for the new mode mid-play
});

/* ───────────────────────── Toast ───────────────────────── */
let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1800);
}

/* ───────────────────────── Init ───────────────────────── */
syncLabels();
syncColorUI();
renderPalette();
loadStore();
