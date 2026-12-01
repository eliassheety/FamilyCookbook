// Painted dish illustrations for photo-less recipes: flat-painterly food seen from slightly above,
// enamelware plates and bowls with cobalt rims. Each dish is SVG markup for a 240×180 view box
// (the dish itself sits in the central ~170×170 so a square crop still shows all of it).
// "§" stands for a per-instance id prefix so several drawings can share one document.
import type { Dish } from '../lib/dish';

const r1 = (v: number) => Math.round(v * 10) / 10;
const a = (o: Record<string, string | number | undefined>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${typeof v === 'number' ? r1(v) : v}"`)
    .join('');
const el = (cx: number, cy: number, rx: number, ry: number, fill: string, x: Record<string, string | number> = {}) => `<ellipse${a({ cx, cy, rx, ry, fill, ...x })}/>`;
const ci = (cx: number, cy: number, r: number, fill: string, x: Record<string, string | number> = {}) => `<circle${a({ cx, cy, r, fill, ...x })}/>`;
const pa = (d: string, fill: string, x: Record<string, string | number> = {}) => `<path${a({ d, fill, ...x })}/>`;
const g = (t: string, body: string) => `<g transform="${t}">${body}</g>`;
const at = (x: number, y: number, rot = 0, s = 1) => `translate(${r1(x)} ${r1(y)})${rot ? ` rotate(${r1(rot)})` : ''}${s !== 1 ? ` scale(${s})` : ''}`;

/** Deterministic scatter (same drawing every render). */
function scatter(seed: number, n: number, cx: number, cy: number, rx: number, ry: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, () => {
    const t = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd());
    return [cx + Math.cos(t) * rx * d, cy + Math.sin(t) * ry * d, rnd()] as const;
  });
}
const dots = (seed: number, n: number, cx: number, cy: number, rx: number, ry: number, fill: string, r = 1, op = 1) =>
  `<g fill="${fill}"${op < 1 ? ` opacity="${op}"` : ''}>${scatter(seed, n, cx, cy, rx, ry)
    .map(([x, y, k]) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r * (0.6 + k * 0.7))}"/>`)
    .join('')}</g>`;

const COBALT = 'var(--art-rim, #a64e20)';
const DEEP = 'var(--art-vessel-deep, #1f422e)';
const HERB = '#3f7d4e';
const LEAF = '#5f9e4a';

/** Shared paints: s = soft shadow, p = plate well, c = golden crust, b = ceramic vessel body. */
export const DEFS =
  '<defs>' +
  '<radialGradient id="§s"><stop offset=".35" stop-color="var(--art-shadow, #1b261e)" stop-opacity=".22"/><stop offset="1" stop-color="var(--art-shadow, #1b261e)" stop-opacity="0"/></radialGradient>' +
  '<radialGradient id="§p" cx=".45" cy=".38" r=".62"><stop offset=".55" stop-color="#fcfdf9"/><stop offset="1" stop-color="var(--art-well, #e9ede2)"/></radialGradient>' +
  '<linearGradient id="§c" x1=".15" y1="0" x2=".75" y2="1"><stop offset="0" stop-color="#f8d374"/><stop offset=".5" stop-color="#e09a35"/><stop offset="1" stop-color="#a5561b"/></linearGradient>' +
  '<linearGradient id="§b" x1="0" x2="1"><stop offset="0" stop-color="var(--art-vessel-deep, #1f422e)"/><stop offset=".3" stop-color="var(--art-vessel-hi, #447a5b)"/><stop offset=".7" stop-color="var(--art-vessel, #2f5d43)"/><stop offset="1" stop-color="var(--art-vessel-deep, #1f422e)"/></linearGradient>' +
  '</defs>';

const shadow = (cx: number, cy: number, rx: number, ry: number) => el(cx, cy, rx, ry, 'url(#§s)');

/** Enamel plate, 3/4 view: shadow, cobalt underside, white top with a cobalt rim, shaded well. */
const plate = (cx: number, cy: number, rx: number, ry: number) =>
  shadow(cx + 5, cy + ry * 0.3, rx * 1.12, ry * 1.04) +
  el(cx, cy + 3.5, rx, ry, DEEP) +
  el(cx, cy, rx, ry, '#fff', { stroke: COBALT, 'stroke-width': 2.6 }) +
  el(cx, cy + 1.5, rx * 0.76, ry * 0.74, 'url(#§p)');

/** Cobalt enamel bowl, 3/4 view; returns [body, rim] so contents can go between. */
const bowl = (cx: number, cy: number, rx: number, ry: number, d: number) =>
  shadow(cx + 5, cy + d * 0.95, rx * 1.08, ry * 0.8) +
  el(cx, cy + d * 0.9, rx * 0.42, ry * 0.3, DEEP) +
  pa(`M${cx - rx} ${cy}C${cx - rx} ${cy + d * 1.3} ${cx + rx} ${cy + d * 1.3} ${cx + rx} ${cy}Z`, 'url(#§b)') +
  pa(`M${cx - rx + 7} ${cy + 8}C${cx - rx + 10} ${cy + d * 0.6} ${cx - rx * 0.55} ${cy + d * 0.85} ${cx - rx * 0.3} ${cy + d * 0.9}`, 'none', {
    stroke: '#fff',
    'stroke-opacity': 0.35,
    'stroke-width': 3.5,
    'stroke-linecap': 'round',
  }) +
  dots(cx + d, 7, cx, cy + d * 0.5, rx * 0.7, d * 0.3, '#fff', 0.9, 0.55) +
  el(cx, cy, rx, ry, '#fff', { stroke: DEEP, 'stroke-width': 2 });

const steam = (x: number, y: number, h = 1) =>
  pa(`M${x} ${y}c-6 ${-8 * h} 6 ${-13 * h} 0 ${-21 * h}s6 ${-13 * h} 0 ${-21 * h}`, 'none', {
    stroke: '#fff',
    'stroke-width': 4,
    'stroke-linecap': 'round',
    opacity: 0.85,
  });

/** Leaf pointing along +x from (x,y). */
const leaf = (x: number, y: number, l: number, w: number, rot: number, fill = LEAF, vein = true) =>
  g(at(x, y, rot), pa(`M0 0Q${l / 2} ${-w} ${l} 0Q${l / 2} ${w} 0 0Z`, fill) + (vein ? pa(`M1 0H${r1(l * 0.8)}`, 'none', { stroke: '#2c5a37', 'stroke-width': 0.7, opacity: 0.6 }) : ''));

const shine = (cx: number, cy: number, rx: number, ry: number, op = 0.7, rot = 0) => el(cx, cy, rx, ry, '#fff', { opacity: op, ...(rot ? { transform: `rotate(${rot} ${cx} ${cy})` } : {}) });

const olive = (x: number, y: number, dark: boolean, rot = 0) =>
  g(at(x, y, rot), el(0, 0, 5.6, 4.2, dark ? '#4a2440' : '#8a9a2e') + el(-1.8, -1.6, 1.8, 1, '#fff', { opacity: 0.55 }));

const tomatoSlice = (x: number, y: number, r: number) =>
  g(at(x, y), el(0, 0, r, r * 0.7, '#d9412b') + el(0, 0, r * 0.78, r * 0.53, '#ef6b4f') + el(0, 0, r * 0.25, r * 0.18, '#f9a07f') + [0, 120, 240].map((d) => el(Math.cos((d * Math.PI) / 180) * r * 0.48, Math.sin((d * Math.PI) / 180) * r * 0.33, 1.8, 1.2, '#f8d77a')).join(''));

const cucumber = (x: number, y: number, r: number) =>
  el(x, y, r, r * 0.68, '#4f8f3e') + el(x, y - 0.4, r * 0.84, r * 0.56, '#cde6a0') + dots(x * 3 + y, 5, x, y, r * 0.35, r * 0.25, '#93b860', 0.6);

const lemonWedge = (x: number, y: number, rot: number, s = 1) =>
  g(at(x, y, rot, s), pa('M-16 0A16 11 0 0 0 16 0Z', '#f4c92e') + pa('M-13 1A13 8.5 0 0 0 13 1Z', '#fbe683') + pa('M0 1V9M-8 1L-6 7M8 1L6 7', 'none', { stroke: '#fff8d0', 'stroke-width': 1.2 }));

const lemonSlice = (x: number, y: number, r: number) =>
  el(x, y, r, r * 0.72, '#f4c92e') + el(x, y, r * 0.86, r * 0.62, '#fffbe6') + el(x, y, r * 0.78, r * 0.55, '#fbe36f') +
  pa(`M${x - r * 0.78} ${y}H${x + r * 0.78}M${x} ${y - r * 0.55}V${y + r * 0.55}M${x - r * 0.55} ${y - r * 0.39}L${x + r * 0.55} ${y + r * 0.39}M${x - r * 0.55} ${y + r * 0.39}L${x + r * 0.55} ${y - r * 0.39}`, 'none', { stroke: '#fffbe6', 'stroke-width': 1 });

/** Little parsley bunch: overlapping round leaflets. */
const parsley = (x: number, y: number, s = 1) =>
  g(at(x, y, 0, s), ci(0, 0, 3.4, HERB) + ci(3.5, -1.5, 3, LEAF) + ci(1.5, 2.6, 2.8, '#4f8f3e') + ci(-3, 1.8, 2.6, LEAF) + ci(-1.5, -2.8, 2.4, '#74b35a'));

// ───────────────────────── dishes ─────────────────────────

const hummus =
  bowl(196, 50, 24, 12, 14) +
  olive(188, 49, true, 20) + olive(197, 46, false, -10) + olive(205, 50, true, 30) + olive(193, 53, false, 0) + olive(202, 54, true, -20) +
  plate(114, 104, 82, 50) +
  el(114, 105, 63, 37, '#dcbc85') +
  el(112, 101, 59, 33, '#f0dcb0') +
  el(114, 103, 36, 20, 'none', { stroke: '#d4ae74', 'stroke-width': 9 }) +
  el(114, 103, 36, 20, 'none', { stroke: '#dba91c', 'stroke-width': 4.5, 'stroke-dasharray': '50 10 34 14 40 80', opacity: 0.9 }) +
  el(114, 103, 36, 20, 'none', { stroke: '#fff3b8', 'stroke-width': 1, 'stroke-dasharray': '20 30 10 60', opacity: 0.9 }) +
  shine(96, 92, 14, 4, 0.45, -12) +
  el(114, 103, 17, 9.5, '#d9a521', { opacity: 0.9 }) +
  shine(109, 100.5, 6, 2.2, 0.8) +
  [[108, 104], [118, 105], [114, 99.5], [122, 101]].map(([x, y]) => ci(x, y, 3.8, '#e8b964', { stroke: '#b98738', 'stroke-width': 0.9 }) + ci(x - 1.2, y - 1.4, 1.2, '#fff6d8')).join('') +
  `<g>${Array.from({ length: 16 }, (_, i) => ci(114 + Math.cos(i * 0.4 - 0.6) * 48, 103 + Math.sin(i * 0.4 - 0.6) * 28, 1 + (i % 3) * 0.35, '#c4361f')).join('')}</g>` +
  dots(7, 14, 114, 103, 52, 30, '#b3301c', 0.7, 0.8) +
  leaf(84, 96, 8, 3, -30, HERB, false) + leaf(144, 113, 8, 3, 20, HERB, false) + leaf(100, 120, 7, 2.6, 10, LEAF, false) + leaf(140, 88, 7, 2.6, -50, LEAF, false) +
  // pita wedges in front
  g(at(42, 146, -8), pa('M-26 -12L22 -18L-6 22Z', '#f2d69e', { stroke: '#c98a3c', 'stroke-width': 2, 'stroke-linejoin': 'round' }) + dots(3, 6, -3, -5, 12, 8, '#c98a3c', 1.1, 0.7)) +
  g(at(30, 132, 14), pa('M-20 -10L24 -6L-2 18Z', '#efce8e', { stroke: '#b97a30', 'stroke-width': 2, 'stroke-linejoin': 'round' }));

const soup =
  bowl(118, 86, 78, 28, 56) +
  el(118, 88, 72, 24, '#c9521f') +
  el(114, 86, 60, 18, '#e0742c') +
  shine(92, 80, 18, 3.5, 0.35, -6) +
  pa('M92 88c10-9 36-10 44-2s-12 10-26 7-5-9 8-9', 'none', { stroke: '#fff8ec', 'stroke-width': 3.6, 'stroke-linecap': 'round' }) +
  [[134, 80, 3], [100, 81, 2.4], [146, 92, 2.2], [126, 95, 1.8]].map(([x, y, r]) => el(x, y, r, r * 0.7, '#f2b035') + ci(x - r * 0.3, y - r * 0.3, r * 0.3, '#fff5c8')).join('') +
  dots(11, 22, 118, 88, 62, 18, '#7a2414', 0.75, 0.85) +
  [[78, 90, 20], [150, 84, -15], [104, 96, 40]].map(([x, y, t]) => g(at(x, y, t), `<rect x="-5" y="-4" width="10" height="8" rx="2" fill="url(#§c)"/>` + `<rect x="-3.5" y="-3" width="5" height="3" rx="1" fill="#fbe4a0"/>`)).join('') +
  leaf(122, 82, 9, 3.4, -20) + leaf(126, 84, 8, 3, 40, HERB) + leaf(88, 84, 7, 2.6, 160) +
  lemonWedge(194, 148, -12) +
  steam(98, 62) + steam(119, 58, 1.15) + steam(140, 62, 0.9);

const stew =
  shadow(126, 146, 80, 13) +
  g(at(34, 152, -25), pa('M0 0Q12 -7 24 0Q12 7 0 0Z', '#6d8a3a') + pa('M1 0H21', 'none', { stroke: '#4a6326', 'stroke-width': 0.8 })) +
  dots(4, 5, 54, 158, 8, 3, '#3a2a20', 1.6) +
  pa('M50 82h-10a7 7 0 0 0 0 14h10M190 82h10a7 7 0 0 1 0 14h-10', 'none', { stroke: DEEP, 'stroke-width': 5 }) +
  pa('M54 70V124C54 150 186 150 186 124V70Z', 'url(#§b)') +
  pa('M64 84V126', 'none', { stroke: '#fff', 'stroke-opacity': 0.32, 'stroke-width': 6, 'stroke-linecap': 'round' }) +
  pa('M76 90V130', 'none', { stroke: '#fff', 'stroke-opacity': 0.15, 'stroke-width': 3, 'stroke-linecap': 'round' }) +
  dots(21, 14, 120, 112, 60, 28, '#fff', 0.9, 0.5) +
  el(120, 70, 66, 20, DEEP) +
  el(120, 71, 61, 17, '#5a1f0e') +
  el(120, 74, 58, 14.5, '#a8401f') +
  el(112, 72, 40, 8, '#c4582c') +
  [[92, 71], [128, 76], [146, 70], [104, 78]].map(([x, y]) => g(at(x, y, x / 3), `<rect x="-6" y="-4.5" width="12" height="9" rx="3" fill="#f3d58a"/><rect x="-4" y="-3.5" width="6" height="3" rx="1.5" fill="#fff1c2"/>`)).join('') +
  [[114, 70], [138, 79], [84, 77], [158, 75]].map(([x, y]) => el(x, y, 5, 3.6, '#ee8a2a') + el(x - 1, y - 0.8, 2.4, 1.5, '#f8b562')).join('') +
  [[124, 68], [100, 74], [150, 72]].map(([x, y]) => el(x, y, 5.5, 4, '#6e2a14') + el(x - 1.5, y - 1.2, 2, 1.1, '#a5533a')).join('') +
  dots(5, 12, 120, 73, 48, 10, HERB, 1.1) +
  pa('M150 74L206 22', 'none', { stroke: '#9c6532', 'stroke-width': 7, 'stroke-linecap': 'round' }) +
  pa('M150 74L206 22', 'none', { stroke: '#d29a5c', 'stroke-width': 3.5, 'stroke-linecap': 'round' }) +
  el(148, 76, 9, 4.5, '#b07440', { transform: 'rotate(-42 148 76)' }) +
  steam(96, 54) + steam(118, 50, 1.2);

const salad =
  bowl(120, 86, 80, 28, 50) +
  el(120, 88, 74, 24, '#4f8f3e') +
  // ruffled lettuce heap rising above the rim
  pa('M44 88C44 58 80 46 120 46S196 58 196 88Z', '#4f8f3e') +
  ([[52, 80, 13, '#5f9e4a'], [66, 66, 15, '#79b84f'], [86, 56, 16, '#8cc152'], [110, 50, 16, '#6fae5a'], [134, 50, 16, '#9ccf5e'], [156, 56, 15, '#79b84f'], [174, 66, 15, '#8cc152'], [188, 80, 13, '#5f9e4a'],
    [80, 76, 15, '#6fae5a'], [120, 68, 17, '#79b84f'], [160, 76, 15, '#6fae5a'], [100, 84, 14, '#8cc152'], [142, 86, 14, '#9ccf5e']] as const)
    .map(([x, y, r, f]) => ci(x, y, r, f) + pa(`M${x - r * 0.7} ${y - r * 0.2}q${r * 0.35} ${-r * 0.5} ${r * 0.7} 0t${r * 0.7} 0`, 'none', { stroke: '#c8e69a', 'stroke-width': 1.3, opacity: 0.7 })).join('') +
  shine(112, 62, 12, 3, 0.25, -60) +
  g(at(152, 86, -18), pa('M-15 0A15 11 0 0 1 15 0Z', '#d9412b') + pa('M-12 0A12 8 0 0 1 12 0Z', '#ef6b4f') + dots(2, 4, 0, -3, 6, 2, '#f8d77a', 1.1)) +
  g(at(88, 80, 15), pa('M-14 0A14 10 0 0 1 14 0Z', '#d9412b') + pa('M-11 0A11 7 0 0 1 11 0Z', '#ef6b4f') + dots(9, 4, 0, -3, 6, 2, '#f8d77a', 1.1)) +
  g(at(128, 66, -40), pa('M-12 0A12 8 0 0 1 12 0Z', '#c7361f') + pa('M-9 0A9 5.5 0 0 1 9 0Z', '#ef6b4f')) +
  cucumber(112, 80, 9.5) + cucumber(140, 76, 8.5) + cucumber(100, 96, 8) + cucumber(168, 96, 7.5) +
  el(128, 94, 7, 5, '#fff', { stroke: '#d8436a', 'stroke-width': 2 }) + el(76, 92, 6.5, 4.5, '#fff', { stroke: '#d8436a', 'stroke-width': 2 }) +
  ([[118, 72, 10], [66, 80, -20], [172, 80, 40], [140, 100, -5], [104, 62, 30]] as const).map(([x, y, t]) => g(at(x, y, t), pa('M-9 5L9 3L-1 -9Z', 'url(#§c)', { stroke: '#b56a24', 'stroke-width': 1, 'stroke-linejoin': 'round' }) + dots(x, 3, 0, 0, 4, 3, '#a5561b', 0.9))).join('') +
  dots(31, 12, 120, 84, 56, 18, '#b3123b', 1.6) +
  dots(17, 30, 120, 82, 60, 20, '#7a1f2c', 0.7, 0.85) +
  leaf(124, 78, 10, 4.5, -60, '#2f7f3c') + leaf(124, 78, 10, 4.5, -120, '#3f8a4c') + leaf(156, 70, 9, 4, 200, '#2f7f3c');

const manakish =
  shadow(126, 112, 104, 54) +
  el(120, 104, 98, 56, '#b97a40') +
  el(120, 100, 98, 56, '#d9a46a') +
  pa('M40 86q40 10 80 4t80 4M30 104q50 8 90 2t92 6M44 124q40 8 76 2t70 4', 'none', { stroke: '#c48a50', 'stroke-width': 1.2, opacity: 0.7 }) +
  shadow(118, 104, 82, 48) +
  el(114, 96, 76, 46, 'url(#§c)') +
  [[60, 80], [82, 64], [150, 62], [176, 90], [150, 128], [80, 128]].map(([x, y]) => el(x, y, 6, 3, '#fbe1a0', { opacity: 0.75 })).join('') +
  el(114, 95, 66, 38, '#6f6c2c') +
  el(110, 92, 60, 33, '#868236') +
  dots(41, 70, 114, 95, 62, 35, '#4b4a1c', 1.1) +
  dots(43, 40, 114, 95, 62, 35, '#a9a24a', 1) +
  dots(47, 26, 114, 95, 60, 33, '#f4e4b4', 0.9) +
  shine(92, 82, 26, 8, 0.2, -10) +
  // garnish: tomato, cucumber, mint, olives on the board
  tomatoSlice(186, 134, 12) + tomatoSlice(170, 146, 11) + cucumber(198, 118, 9) +
  olive(52, 142, true, 20) + olive(64, 148, false, -10) +
  leaf(150, 146, 12, 5, -10, '#4f9c5a') + leaf(150, 146, 11, 4.5, -60, '#3f8a4c');

const kaiser = (x: number, y: number, s: number) =>
  g(at(x, y, 0, s),
    shadow(3, 10, 30, 9) +
    el(0, 2, 24, 16, '#a5561b') +
    el(0, 0, 23, 15, 'url(#§c)') +
    [0, 72, 144, 216, 288].map((d) => {
      const t = (d * Math.PI) / 180;
      const ex = Math.cos(t) * 18, ey = Math.sin(t) * 11.5;
      const t2 = t + 0.9;
      return pa(`M0 0Q${r1(Math.cos(t2) * 13)} ${r1(Math.sin(t2) * 8)} ${r1(ex)} ${r1(ey)}`, 'none', { stroke: '#8a4316', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    }).join('') +
    shine(-8, -6, 6, 2.5, 0.35, -15));

const bread =
  pa('M28 66L198 46L224 148L38 170Z', '#fbf3e2') +
  pa('M34 80L202 60M46 158L220 136', 'none', { stroke: COBALT, 'stroke-width': 3 }) +
  pa('M33 86L203 66M47 152L219 130', 'none', { stroke: COBALT, 'stroke-width': 1.2 }) +
  shadow(118, 112, 80, 24) +
  g(at(116, 88, -9),
    el(0, 4, 74, 33, '#9a4f17') +
    el(0, 0, 72, 31, 'url(#§c)') +
    [-36, -6, 24].map((x) => pa(`M${x - 12} 8Q${x} -2 ${x + 14} -12Q${x + 4} 2 ${x - 12} 8Z`, '#f7d993', { stroke: '#a5561b', 'stroke-width': 1.2 })).join('') +
    shine(-30, -18, 24, 6, 0.3, -6) +
    dots(13, 18, 0, -4, 60, 24, '#fff', 0.9, 0.55)) +
  kaiser(68, 140, 1) + kaiser(160, 142, 0.95) +
  dots(29, 8, 120, 150, 60, 10, '#fff', 0.9, 0.6);

const rice =
  `<defs><pattern id="§g" width="12" height="8" patternUnits="userSpaceOnUse"><g fill="#fffaf0" stroke="#e2c98d" stroke-width=".5"><ellipse cx="3" cy="2" rx="2.6" ry="1" transform="rotate(20 3 2)"/><ellipse cx="9" cy="5.5" rx="2.6" ry="1" transform="rotate(-25 9 5.5)"/><ellipse cx="2" cy="6.5" rx="2.2" ry=".9" transform="rotate(-60 2 6.5)"/></g></pattern></defs>` +
  plate(120, 106, 86, 52) +
  el(122, 110, 66, 20, '#c9a868', { opacity: 0.5 }) +
  `<defs><radialGradient id="§r" cx=".42" cy=".3" r=".75"><stop offset=".3" stop-color="#fbefc8"/><stop offset=".8" stop-color="#f0d58e"/><stop offset="1" stop-color="#d9b56a"/></radialGradient></defs>` +
  pa('M42 110C46 84 82 62 120 62S194 84 198 110C186 128 54 128 42 110Z', 'url(#§r)') +
  pa('M42 110C46 84 82 62 120 62S194 84 198 110C186 128 54 128 42 110Z', 'url(#§g)', { opacity: 0.85 }) +
  el(104, 82, 30, 12, '#f2c14e', { opacity: 0.35 }) +
  shine(100, 74, 20, 6, 0.35, -10) +
  [[96, 78, -30], [128, 72, 20], [112, 90, 70], [146, 86, -50], [84, 94, 10], [136, 98, 35]].map(([x, y, t]) =>
    g(at(x, y, t), el(0, 0, 6, 2.2, '#f1dcb2', { stroke: '#b57a3a', 'stroke-width': 0.9 }))).join('') +
  [[106, 70], [120, 84], [150, 78], [92, 86], [130, 92], [70, 98]].map(([x, y]) => el(x, y, 2.4, 1.6, '#f6e2a8', { stroke: '#c89a52', 'stroke-width': 0.6 })).join('') +
  [[116, 76], [140, 84], [98, 96], [158, 96], [80, 86]].map(([x, y]) => el(x, y, 2.4, 1.8, '#4a1d2a')).join('') +
  dots(51, 9, 120, 88, 40, 14, '#7a3b1a', 2) +
  leaf(120, 64, 9, 3.6, -100) + leaf(120, 64, 9, 3.6, -40, HERB) + leaf(120, 64, 8, 3.2, -150, '#74b35a');

function spiral(cx: number, cy: number, turns: number, r0: number, r1x: number, sq: number, ph: number) {
  const pts: string[] = [];
  const n = turns * 18;
  for (let i = 0; i <= n; i++) {
    const t = (i / 18) * Math.PI * 2 + ph;
    const r = r0 + ((r1x - r0) * i) / n;
    pts.push(`${r1(cx + Math.cos(t) * r)} ${r1(cy + Math.sin(t) * r * sq)}`);
  }
  return 'M' + pts.join('L');
}
const pasta =
  plate(120, 106, 86, 52) +
  pa('M70 128c20 6 40 4 52-2M168 118c-6 10-20 14-34 14', 'none', { stroke: '#e6b54e', 'stroke-width': 2.2, 'stroke-linecap': 'round' }) +
  el(120, 101, 56, 34, '#d9a43e') +
  el(118, 98, 52, 30, '#efc965') +
  pa(spiral(120, 98, 3, 6, 50, 0.6, 0), 'none', { stroke: '#f9df92', 'stroke-width': 2.6 }) +
  pa(spiral(120, 99, 3, 9, 52, 0.58, 1.6), 'none', { stroke: '#c99232', 'stroke-width': 1.1 }) +
  pa(spiral(118, 97, 2, 14, 44, 0.6, 3.2), 'none', { stroke: '#fbe7a6', 'stroke-width': 1.6 }) +
  pa('M86 92C84 80 100 76 108 79C116 72 136 74 142 80C156 82 156 96 146 100C140 108 120 108 110 104C96 106 84 102 86 92Z', '#a8261a') +
  pa('M90 91C89 82 101 79 108 82C116 76 134 78 139 83C151 85 151 95 143 98C137 104 120 104 111 101C98 103 89 99 90 91Z', '#cf3a22') +
  dots(19, 14, 118, 91, 26, 9, '#7a1a10', 1.6) +
  [[108, 84], [130, 82], [120, 96], [138, 94], [102, 96]].map(([x, y]) => el(x, y, 4, 3, '#e8603f') + ci(x - 1, y - 1, 1, '#ffb79c')).join('') +
  shine(110, 80, 9, 3, 0.4, -15) +
  leaf(126, 86, 14, 6, -30, '#3f9a4a') + leaf(126, 86, 13, 5.5, -90, '#2f7f3c') + leaf(126, 86, 11, 5, 200, '#4fae58') +
  [[80, 96, 10], [158, 104, -20], [100, 114, 30], [146, 76, 0]].map(([x, y, t]) => g(at(x, y, t), pa('M-5 -2L4 -3L5 2L-3 3Z', '#fff4cf', { stroke: '#e6cf8e', 'stroke-width': 0.6 }))).join('');

function skewer(x0: number, y0: number, x1: number, y1: number, pattern: string) {
  const ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const piece = (k: string, x: number) => {
    if (k === 'm')
      return g(at(x, 0), `<rect x="-10" y="-8" width="20" height="16" rx="5" fill="#8a3b18"/><rect x="-8" y="-7" width="14" height="7" rx="3" fill="#b5592a"/>` + pa('M-6 -7L-2 7M2 -7L6 7', 'none', { stroke: '#2e1308', 'stroke-width': 1.8, opacity: 0.75 }) + shine(-3, -4.5, 3, 1.2, 0.35));
    if (k === 'r' || k === 'g')
      return g(at(x, 0), pa('M-7 -8Q0 -10 7 -8Q9 0 7 8Q0 10 -7 8Q-9 0 -7 -8Z', k === 'r' ? '#d9412b' : '#4f8f3e') + pa('M-4 -6Q0 -7 4 -6', 'none', { stroke: '#fff', 'stroke-opacity': 0.5, 'stroke-width': 1.5 }) + pa('M-5 2L5 5', 'none', { stroke: '#2e1308', 'stroke-width': 1.5, opacity: 0.5 }));
    return g(at(x, 0), el(0, 0, 6, 8.5, '#f4e6d0', { stroke: '#c9708a', 'stroke-width': 1.6 }) + el(0, 0, 3, 5, 'none', { stroke: '#e6b9c4', 'stroke-width': 1 }));
  };
  const step = (len - 40) / pattern.length;
  return g(at(x0, y0, ang),
    pa(`M0 0H${r1(len)}`, 'none', { stroke: '#8d96a8', 'stroke-width': 3 }) +
    ci(len + 5, 0, 5, 'none', { stroke: '#8d96a8', 'stroke-width': 2.5 }) +
    [...pattern].map((k, i) => piece(k, 18 + step * (i + 0.5))).join(''));
}
const skewers =
  plate(120, 106, 92, 52) +
  el(120, 104, 74, 38, '#ecc98a') +
  el(118, 101, 70, 34, '#f4dca8') +
  dots(61, 12, 118, 101, 64, 30, '#c98a3c', 1.4, 0.6) +
  skewer(44, 104, 192, 72, 'momgmrm') +
  skewer(52, 132, 200, 100, 'mrmomgm') +
  g(at(64, 76), el(0, 2, 13, 9, '#9e2a1c') + el(0, 0, 12, 8, '#d9412b') + pa('M-8 -2L6 -5M-6 3L8 0', 'none', { stroke: '#3a1208', 'stroke-width': 1.6, opacity: 0.7 })) +
  lemonWedge(176, 128, 8, 0.8) +
  parsley(148, 126, 1.1) + parsley(88, 80, 0.9) +
  [[100, 124], [118, 128]].map(([x, y]) => el(x, y, 6, 3.5, 'none', { stroke: '#c9708a', 'stroke-width': 1.6 })).join('') +
  dots(66, 10, 108, 126, 14, 4, '#8a1f2c', 0.9);

const drumstick = (x: number, y: number, rot: number) =>
  g(at(x, y, rot, 1.3),
    shadow(4, 6, 40, 16) +
    `<rect x="48" y="-3" width="20" height="6" rx="2" fill="#f4ecdc"/>` + ci(68, -3.2, 4, '#f8f1e3') + ci(68, 3.2, 4, '#efe6d2') +
    pa('M0 0C0-17 15-21 31-15C40-11 47-6 53-4L53 4C47 6 40 11 31 15C15 21 0 17 0 0Z', '#9a4f17') +
    pa('M1-1C1-16 15-19 30-14C39-10 46-6 52-3.5L52 2C46 4 39 8 30 11C15 15 1 13 1-1Z', 'url(#§c)') +
    dots(Math.round(x + y), 7, 22, 0, 16, 9, '#8a4316', 1.3, 0.7) +
    shine(18, -8, 10, 3, 0.55, -10));
const chicken =
  plate(120, 106, 86, 52) +
  [[176, 96], [186, 112], [170, 124], [154, 132]].map(([x, y]) => el(x, y, 7, 5.5, '#d8a24a') + el(x - 1.5, y - 1.5, 4, 2.5, '#f3d58a')).join('') +
  drumstick(50, 92, -6) + drumstick(56, 112, 4) + drumstick(66, 132, 12) +
  lemonWedge(176, 82, -10, 0.8) +
  [[128, 72, 10], [118, 142, -6]].map(([x, y, t]) => g(at(x, y, t), pa('M0 0H34', 'none', { stroke: '#6b5a3a', 'stroke-width': 1.2 }) + Array.from({ length: 8 }, (_, i) => pa(`M${4 + i * 4} 0l3 ${i % 2 ? -5 : 5}`, 'none', { stroke: HERB, 'stroke-width': 1.6, 'stroke-linecap': 'round' })).join(''))).join('') +
  dots(71, 12, 120, 108, 60, 30, '#5a2a10', 0.8, 0.7);

const fish =
  `<defs><linearGradient id="§f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#55708f"/><stop offset=".45" stop-color="#a9bccd"/><stop offset="1" stop-color="#eef2f5"/></linearGradient></defs>` +
  plate(120, 106, 96, 50) +
  g(at(118, 102, -10),
    pa('M52 0L80-18C75-6 75 6 80 18Z', '#6f86a0', { stroke: '#4f6a86', 'stroke-width': 1 }) +
    pa('M-10-20C0-30 20-30 30-18', '#6f86a0') +
    pa('M-64 0C-52-21-12-27 22-21C38-17 50-8 56 0C50 8 38 17 22 21C-12 27-52 21-64 0Z', 'url(#§f)') +
    el(-10, -4, 52, 13, '#d9a050', { opacity: 0.22 }) +
    pa('M-44-15C-38-6-38 6-44 15', 'none', { stroke: '#3f5670', 'stroke-width': 1.6 }) +
    ci(-52, -4, 3.6, '#fff') + ci(-52, -4, 2, '#1d2433') +
    pa('M-22-16Q-18 0-22 14M-4-18Q0 0-4 16M14-17Q18 0 14 15', 'none', { stroke: '#2e3f55', 'stroke-width': 1.5, opacity: 0.55 }) +
    shine(-14, -12, 26, 3.5, 0.45, -3) +
    lemonSlice(-13, 2, 9) + lemonSlice(6, 3, 9) +
    leaf(-24, -14, 10, 3, -50, HERB) + leaf(-4, -16, 10, 3, -60, LEAF) + leaf(16, -14, 9, 3, -40, HERB)) +
  lemonWedge(56, 128, -20, 0.85) +
  [[170, 128], [182, 120]].map(([x, y]) => ci(x, y, 6.5, '#d9412b') + ci(x - 2, y - 2, 1.8, '#ffb3a0')).join('') +
  parsley(60, 92, 1.1) + parsley(186, 92, 0.9) +
  dots(73, 12, 120, 104, 70, 24, '#c4361f', 0.8, 0.8);

/** Wavy, puffed breadcrumb outline. */
function cutlet(cx: number, cy: number, rx: number, ry: number, ph: number) {
  const n = 26;
  const p = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const k = 1 + 0.07 * Math.sin(3 * t + ph) + 0.05 * Math.sin(7 * t + 1) + (i % 2 ? 0.025 : -0.02);
    return [cx + Math.cos(t) * rx * k + Math.sin(t) * 6, cy + Math.sin(t) * ry * k];
  });
  const mid = (i: number) => p[i % n].map((v, j) => r1((v + p[(i + 1) % n][j]) / 2)).join(' ');
  return `M${mid(0)}` + p.map((_, i) => `Q${r1(p[(i + 1) % n][0])} ${r1(p[(i + 1) % n][1])} ${mid(i + 1)}`).join('') + 'Z';
}
const schnitzel =
  plate(120, 108, 86, 52) +
  // lingonberries
  el(164, 132, 13, 7, '#fff', { stroke: COBALT, 'stroke-width': 1.5 }) +
  dots(83, 14, 164, 130, 9, 4.5, '#9e1633', 2.2) + dots(84, 6, 163, 128, 8, 3, '#e0567a', 0.8) +
  // potatoes
  [[66, 132], [82, 138], [96, 136]].map(([x, y]) => el(x, y, 9, 6.5, '#e0b04e') + el(x - 1.5, y - 2, 5.5, 3, '#f6d98a') + dots(x, 3, x, y, 6, 4, HERB, 1)).join('') +
  `<defs><linearGradient id="§k" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#f9db7e"/><stop offset=".6" stop-color="#eaaf4a"/><stop offset="1" stop-color="#d08a32"/></linearGradient></defs>` +
  shadow(118, 104, 84, 34) +
  pa(cutlet(116, 98, 82, 36, 0), '#b8661f') +
  pa(cutlet(116, 95, 80, 34, 0), 'url(#§k)') +
  dots(85, 34, 112, 92, 66, 26, '#fde7a6', 3.4, 0.7) +
  dots(88, 22, 114, 96, 68, 28, '#c77a2a', 2.2, 0.45) +
  dots(86, 40, 114, 94, 72, 30, '#a5561b', 0.9, 0.7) +
  shine(84, 80, 24, 5, 0.3, -10) +
  lemonSlice(146, 84, 14) +
  parsley(126, 80, 1.3);

const flute = (k: number) =>
  pa(`M${120 + k * 9.5} 76Q${120 + k * 12.5} 102 ${120 + k * 13.6} 130`, 'none', { stroke: '#8a4316', 'stroke-width': 1.3, opacity: 0.55 }) +
  pa(`M${123 + k * 9.5} 77Q${123 + k * 12.5} 103 ${124 + k * 13.6} 131`, 'none', { stroke: '#fbd98a', 'stroke-width': 3, opacity: 0.45 });
const cake =
  plate(120, 132, 86, 28) +
  pa('M56 128C55 102 64 82 70 72L170 72C176 82 185 102 184 128C182 146 58 146 56 128Z', 'url(#§c)') +
  [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(flute).join('') +
  pa('M56 128C60 146 180 146 184 128', 'none', { stroke: '#8a4316', 'stroke-width': 2, opacity: 0.5 }) +
  el(120, 72, 50, 16, '#efd7ac') +
  el(120, 71, 48, 14.5, '#fdf7ec') +
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => {
    const t = (i / 12) * Math.PI * 2;
    return pa(`M${r1(120 + Math.cos(t) * 13)} ${r1(71 + Math.sin(t) * 4.5)}L${r1(120 + Math.cos(t) * 46)} ${r1(71 + Math.sin(t) * 13.5)}`, 'none', { stroke: '#e6d2b2', 'stroke-width': 1.2 });
  }).join('') +
  el(120, 70, 12, 4, '#6b3410') + el(120, 71.5, 10, 2.6, '#3d1d08') +
  pa('M72 74q4 10 2 18M92 82q3 8 1 14M146 82q3 8 1 15M166 76q3 9 1 17M110 84q2 6 0 10', 'none', { stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round', opacity: 0.85 }) +
  dots(91, 26, 120, 110, 54, 22, '#fff', 0.9, 0.55) +
  dots(93, 10, 120, 146, 70, 10, '#fff', 1, 0.8) +
  [[60, 150, 30], [176, 152, -20]].map(([x, y, t]) => g(at(x, y, t), el(0, 0, 6, 3.2, '#f4e3c3', { stroke: '#a8723a', 'stroke-width': 1 }))).join('');

const crescent = (x: number, y: number, rot: number, s = 1) =>
  g(at(x, y, rot, s),
    pa('M-26 6C-26-20 26-20 26 6C27 10 21 11 19 7C14 1 8-1 0-1C-8-1-14 1-19 7C-21 11-27 10-26 6Z', '#c98a3c') +
    pa('M-24 4C-23-17 23-17 24 4C18-2 9-4 0-4C-9-4-18-2-24 4Z', '#efc27a') +
    pa('M-17-8C-9-14 9-14 17-8', 'none', { stroke: '#fff', 'stroke-width': 6, 'stroke-linecap': 'round', opacity: 0.8 }) +
    dots(Math.round(x * y), 14, 0, -8, 19, 5, '#fff', 0.9, 0.9));
const kipferl =
  plate(120, 106, 86, 52) +
  [[170, 92], [80, 124]].map(([x, y]) => g(at(x, y), el(0, 2, 15, 10, '#7a3b16') + el(0, 0, 14, 9, '#a5582a') + el(-3, -2, 7, 3, '#c47a44', { opacity: 0.7 }) + el(0, 0, 4.5, 2.6, '#f4e3c3', { stroke: '#b5884f', 'stroke-width': 0.8 }))).join('') +
  crescent(98, 84, -12) + crescent(146, 82, 14) + crescent(74, 106, 8, 0.95) + crescent(122, 104, -4) + crescent(164, 114, -16, 0.95) + crescent(114, 128, 6) +
  dots(97, 24, 120, 106, 70, 32, '#fff', 1.1, 0.75);

const diamond = (x: number, y: number, k: number) =>
  g(at(x, y, 0, 1.3),
    pa('M-17 0L0 10L17 0L17 6L0 16L-17 6Z', '#a8601e') +
    pa('M-17 2.5L0 12.5L17 2.5M-17 4.5L0 14.5L17 4.5', 'none', { stroke: '#efb85a', 'stroke-width': 0.8 }) +
    pa('M-17 0L0-10L17 0L0 10Z', '#e29a32') +
    pa('M-12 0L0-7L12 0L0 7Z', '#f2bb55') +
    dots(k, 9, 0, 0, 5, 3, '#6f9e2e', 1.6) + dots(k + 5, 6, 0, 0, 5, 3, '#a9cc5a', 1.1) +
    shine(-6, -3, 4, 1.3, 0.6, -30));
const baklava =
  plate(120, 108, 90, 50) +
  [[0, -2], [-1, -1], [1, -1], [-2, 0], [0, 0], [2, 0], [-1, 1], [1, 1], [0, 2]]
    .map(([i, j], n) => diamond(120 + i * 24, 98 + j * 14.5, 101 + n * 7)).join('') +
  dots(99, 10, 120, 132, 50, 6, '#79a83a', 1.2);

const tea =
  plate(112, 140, 58, 20) +
  shadow(118, 138, 30, 8) +
  pa('M84 54L90 134C92 140 132 140 134 134L140 54Z', '#fff', { opacity: 0.35 }) +
  `<defs><linearGradient id="§t" x1="0" x2="1"><stop offset="0" stop-color="#8f430f"/><stop offset=".35" stop-color="#d7882c"/><stop offset=".7" stop-color="#c06a1c"/><stop offset="1" stop-color="#7a370c"/></linearGradient></defs>` +
  pa('M86 70L91 133C93 138 131 138 133 133L138 70Z', 'url(#§t)') +
  el(112, 70, 26, 6.5, '#e7a84e') +
  el(108, 69, 12, 2.4, '#f6d28e', { opacity: 0.8 }) +
  pa('M90 86L134 86M91 116L133 116', 'none', { stroke: '#e0b84a', 'stroke-width': 2.4, 'stroke-dasharray': '3 3' }) +
  pa('M94 62L98 128', 'none', { stroke: '#fff', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.55 }) +
  pa('M84 54L90 134C92 140 132 140 134 134L140 54', 'none', { stroke: '#fff', 'stroke-width': 1.6, opacity: 0.9 }) +
  el(112, 54, 28, 7, 'none', { stroke: '#fff', 'stroke-width': 1.8, opacity: 0.95 }) +
  pa('M118 74L124 30', 'none', { stroke: '#3a6b30', 'stroke-width': 1.6 }) +
  leaf(122, 44, 15, 6, -150, '#4f9c5a') + leaf(123, 40, 14, 5.5, -30, '#5fae5a') + leaf(124, 32, 12, 5, -100, '#3f8a4c') + leaf(121, 54, 13, 5, -170, '#5fae5a') +
  steam(102, 44, 0.7) +
  // dates and sugar cubes on the side
  [[176, 132, -20], [188, 142, 10]].map(([x, y, t]) => g(at(x, y, t), el(0, 0, 11, 5.5, '#5a2410') + el(-2, -2, 6, 1.6, '#9a4a2a', { opacity: 0.8 }))).join('') +
  [[50, 134], [62, 140]].map(([x, y]) => pa(`M${x - 6} ${y - 3}L${x} ${y - 6}L${x + 6} ${y - 3}L${x + 6} ${y + 4}L${x} ${y + 7}L${x - 6} ${y + 4}Z`, '#fffdf7', { stroke: '#e3dccb', 'stroke-width': 0.8 }) + pa(`M${x - 6} ${y - 3}L${x} ${y}L${x + 6} ${y - 3}M${x} ${y}V${y + 7}`, 'none', { stroke: '#e3dccb', 'stroke-width': 0.8 })).join('');

const egg = (x: number, y: number, rot: number) =>
  g(at(x, y, rot),
    pa('M-20-4C-20-16 -4-18 6-15C18-12 24-4 21 6C18 15 4 17-6 15C-16 13-20 6-20-4Z', '#ece3d2') +
    pa('M-19-5C-19-15-4-16 6-13C16-10 22-3 19 5C16 13 4 14-6 13C-15 11-19 5-19-5Z', '#fffdf8') +
    ci(1, -1, 9, '#e8890f') + ci(0.5, -2, 8.3, '#f7b021') + el(-2.5, -5, 3.2, 2, '#fff3c4', { opacity: 0.9 }));
const breakfast =
  bowl(186, 58, 24, 12, 16) +
  el(186, 59, 20, 9, '#fbf6ec') + el(186, 58, 9, 4, '#d9a521', { opacity: 0.9 }) + dots(55, 10, 186, 58, 16, 7, HERB, 0.9) +
  plate(116, 108, 86, 52) +
  // toast
  g(at(70, 100, -14), pa('M-22 22V-6C-26-20-10-26 0-20C10-26 26-20 22-6V22Z', '#b8722c') + pa('M-18 19V-5C-21-16-8-20 0-15C8-20 21-16 18-5V19Z', '#f1d39a') + dots(5, 10, 0, 2, 13, 12, '#d9a860', 1, 0.8)) +
  egg(118, 100, 8) + egg(152, 114, -14) +
  olive(92, 136, true, 10) + olive(103, 140, false, -20) + olive(80, 132, true, 40) +
  cucumber(166, 86, 8) + tomatoSlice(146, 82, 9.5) +
  leaf(128, 132, 11, 4.5, -10, '#4f9c5a') + leaf(128, 132, 10, 4, -60, '#3f8a4c') +
  dots(57, 6, 120, 100, 30, 10, '#2a2a2a', 0.6, 0.6);

export const DISH_ART: Record<Dish, string> = {
  hummus, soup, stew, salad, manakish, bread, rice, pasta, skewers, chicken, fish, schnitzel, cake, kipferl, baklava, tea, breakfast,
};
