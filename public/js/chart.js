// Verlaufskurve als SVG: Score (oder ein Kriterium) über die Checkpoints.
import { s } from './ui.js';

/**
 * points: [{ y, label }] in zeitlicher Reihenfolge; opts: { min, max, step, fmt, onPick(i) }
 * Gibt ein <svg> zurück. Antippen/Hovern wählt den nächsten Punkt.
 */
export function lineChart(points, { min, max, fmt = String, onPick, width = 640, height = 220 } = {}) {
  const pad = { l: 34, r: 14, t: 16, b: 28 };
  const ys = points.map((p) => p.y).filter((v) => typeof v === 'number');
  let lo = Math.min(...ys), hi = Math.max(...ys);
  // Etwas Luft und sinnvolle Grenzen
  const span = Math.max(hi - lo, (max - min) * 0.2);
  lo = Math.max(min, Math.floor(lo - span * 0.35));
  hi = Math.min(max, Math.ceil(hi + span * 0.35));
  if (hi === lo) { hi = Math.min(max, hi + 1); lo = Math.max(min, lo - 1); }
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  const x = (i) => pad.l + (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * H;

  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Verlauf' });
  // Gitter: 4 Linien
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    svg.append(s('line', { class: 'grid', x1: pad.l, x2: width - pad.r, y1: y(v), y2: y(v) }));
    svg.append(s('text', { class: 'axis', x: pad.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, fmt(Math.round(v * 10) / 10)));
  }
  // X-Beschriftung: erster, letzter und dazwischen ein paar
  const every = Math.max(1, Math.ceil(points.length / 5));
  points.forEach((p, i) => {
    if (i % every && i !== points.length - 1) return;
    svg.append(s('text', { class: 'axis', x: x(i), y: height - 8, 'text-anchor': i === 0 && points.length > 1 ? 'start' : i === points.length - 1 && points.length > 1 ? 'end' : 'middle' }, p.label));
  });
  const valid = points.map((p, i) => ({ ...p, i })).filter((p) => typeof p.y === 'number');
  if (valid.length > 1) {
    const d = valid.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
    svg.append(s('path', { class: 'area', d: `${d}L${x(valid.at(-1).i).toFixed(1)},${pad.t + H}L${x(valid[0].i).toFixed(1)},${pad.t + H}Z` }));
    svg.append(s('path', { class: 'line', d }));
  }
  const cursor = s('line', { class: 'cursor', x1: 0, x2: 0, y1: pad.t, y2: pad.t + H, visibility: 'hidden' });
  svg.append(cursor);
  const dots = valid.map((p) => {
    const c = s('circle', { class: 'dot', cx: x(p.i), cy: y(p.y), r: 4.5 });
    svg.append(c);
    return { c, i: p.i };
  });
  const pick = (i) => {
    cursor.setAttribute('x1', x(i));
    cursor.setAttribute('x2', x(i));
    cursor.setAttribute('visibility', 'visible');
    for (const d of dots) d.c.setAttribute('r', d.i === i ? 7 : 4.5);
    onPick?.(i);
  };
  const hit = s('rect', { class: 'hit', x: pad.l - 10, y: 0, width: W + 20, height });
  const fromEvent = (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * width;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    pick(best);
  };
  hit.addEventListener('pointermove', fromEvent);
  hit.addEventListener('pointerdown', fromEvent);
  svg.append(hit);
  svg.pick = pick;
  return svg;
}
