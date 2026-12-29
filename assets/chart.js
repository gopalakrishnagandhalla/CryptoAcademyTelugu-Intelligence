/* Crypto Academy Telugu · structure chart shared by the Market and Coin pages (browser only: window.CATChart)
   an: output of CATAnalysis.analyze. o: {W, H, fp, esc, label, res, sup}
   W, H: size of the box in pixels, so text keeps its shape on a phone · res, sup: extra level prices to draw */
window.CATChart = (() => {
'use strict';
function structure(an, o) {
  const {fp, esc} = o, W = Math.max(300, Math.round(o.W || 1000)), H = Math.round(o.H || 360), padR = 70;
  const d = an.d, N = Math.min(120, Math.max(50, Math.floor((W - padR) / 5)), d.n), i0 = d.n - N;
  let lo = Infinity, hi = -Infinity; for (let i = i0; i < d.n; i++) { lo = Math.min(lo, d.l[i]); hi = Math.max(hi, d.h[i]); }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const y = v => ((hi - v) / (hi - lo) * H).toFixed(1), cw = (W - padR) / N, x = i => ((i - i0) * cw + cw / 2).toFixed(1), inView = v => v >= lo && v <= hi;
  let g = '';
  for (const z of an.fvgs) if (z.i >= i0) g += `<rect x="${x(z.i)}" y="${y(z.top)}" width="${(W - padR - x(z.i)).toFixed(1)}" height="${Math.max(1, y(z.bottom) - y(z.top)).toFixed(1)}" fill="${z.dir > 0 ? 'var(--long)' : 'var(--short)'}" opacity=".12"/>`;
  for (const z of an.orderBlocks) if (z.i >= i0) g += `<rect x="${x(z.i)}" y="${y(z.top)}" width="${(W - padR - x(z.i)).toFixed(1)}" height="${Math.max(1, y(z.bottom) - y(z.top)).toFixed(1)}" fill="none" stroke="${z.dir > 0 ? 'var(--long)' : 'var(--short)'}" stroke-dasharray="3 3" opacity=".7"/>`;
  for (const l of an.liquidity) if (inView(l.price)) g += `<line x1="0" x2="${W - padR}" y1="${y(l.price)}" y2="${y(l.price)}" stroke="var(--warn)" stroke-dasharray="6 5" opacity=".55"/><text x="${W - padR + 4}" y="${+y(l.price) + 4}" class="lbl">${esc(l.kind.replace('Previous ', 'P').replace(' high', 'H').replace(' low', 'L').replace('Equal highs', 'EQH').replace('Equal lows', 'EQL').replace('day', 'D').replace('week', 'W'))}</text>`;
  for (const [list, col, tag] of [[o.res, 'var(--short)', 'R'], [o.sup, 'var(--long)', 'S']]) (list || []).forEach((v, k) => { if (inView(v)) g += `<line x1="0" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-dasharray="2 4" opacity=".8"/><text x="${W - padR + 4}" y="${+y(v) + 4}" class="lbl">${tag}${k + 1}</text>`; });
  for (let i = i0; i < d.n; i++) { const up = d.c[i] >= d.o[i], c = up ? 'var(--long)' : 'var(--short)'; g += `<line x1="${x(i)}" x2="${x(i)}" y1="${y(d.h[i])}" y2="${y(d.l[i])}" stroke="${c}"/><rect x="${(+x(i) - cw * 0.32).toFixed(1)}" y="${y(Math.max(d.o[i], d.c[i]))}" width="${(cw * 0.64).toFixed(1)}" height="${Math.max(1, y(Math.min(d.o[i], d.c[i])) - y(Math.max(d.o[i], d.c[i]))).toFixed(1)}" fill="${c}"/>`; }
  for (const e of an.structure.events) if (e.i >= i0) { const xs = Math.max(i0, e.swingIndex); g += `<line x1="${x(xs)}" x2="${x(e.i)}" y1="${y(e.level)}" y2="${y(e.level)}" stroke="var(--acc)"/><text x="${((+x(xs) + +x(e.i)) / 2).toFixed(1)}" y="${+y(e.level) + (e.dir > 0 ? -5 : 13)}" class="lbl acc" text-anchor="middle">${e.type}</text>`; }
  if (W >= 600) for (const s of an.structure.swings) if (s.i >= i0 && s.label.length === 2) g += `<text x="${x(s.i)}" y="${s.type === 'H' ? +y(s.price) - 6 : +y(s.price) + 14}" class="lbl" text-anchor="middle">${s.label}</text>`;
  g += `<line x1="0" x2="${W - padR}" y1="${y(an.price)}" y2="${y(an.price)}" stroke="var(--ink2)" stroke-width=".6"/><text x="${W - padR + 4}" y="${+y(an.price) + 4}" class="lbl ink">${fp(an.price)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(o.label || '')}">${g}</svg>`;
}
/* estimated liquidation levels (CATScan.liqMap rows [price, side, strength 0-100]) as bars at their price.
   side 1: longs, below the price · side -1: shorts, above it */
function liqBars(rows, price, o) {
  const {fp, esc} = o, W = Math.max(280, Math.round(o.W || 1000)), H = Math.round(o.H || 360), padR = 70;
  const live = rows.filter(r => (r[0] - price) * r[1] < 0), ps = live.map(r => r[0]).concat(price); let lo = Math.min(...ps), hi = Math.max(...ps);
  const pad = (hi - lo || price * 0.01) * 0.05; lo -= pad; hi += pad;
  const y = v => (hi - v) / (hi - lo) * H, step = price * window.CATScan.LIQ.bucketPct / 100, bh = Math.max(1.5, step / (hi - lo) * H - 1);
  let g = live.map(([p, side, q]) => `<rect x="0" y="${(y(p) - bh / 2).toFixed(1)}" width="${(q / 100 * (W - padR - 10)).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${side > 0 ? 'var(--long)' : 'var(--short)'}" opacity="${(0.3 + q / 100 * 0.6).toFixed(2)}"><title>${fp(p)} · ${q}</title></rect>`).join('');
  for (let k = 0; k <= 6; k++) { const v = lo + (hi - lo) * (k + 0.5) / 7; if (Math.abs(y(v) - y(price)) > 14) g += `<text x="${W - padR + 4}" y="${(y(v) + 4).toFixed(1)}" class="lbl">${fp(v)}</text>`; }
  g += `<line x1="0" x2="${W - padR}" y1="${y(price).toFixed(1)}" y2="${y(price).toFixed(1)}" stroke="var(--ink)" stroke-dasharray="5 4"/><text x="${W - padR + 4}" y="${(y(price) + 4).toFixed(1)}" class="lbl acc">${fp(price)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(o.label || '')}">${g}</svg>`;
}
/* draw into a .chartbox element at its real size (the height comes from the stylesheet) */
const size = el => ({W: el.clientWidth, H: window.innerWidth <= 700 ? 260 : 360});
const draw = (el, an, o) => { el.innerHTML = structure(an, Object.assign(size(el), o)); };
const drawLiq = (el, rows, price, o) => { el.innerHTML = liqBars(rows, price, Object.assign(size(el), o)); };
return {structure, liqBars, draw, drawLiq};
})();
