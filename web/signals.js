// Trend signals drawn on the chart in a TradingView "Alpha Trend"-style look.
// Built from open math only (it is NOT the paid "Alpha Trend VIP" script):
//   - Trend line: the public AlphaTrend formula (ATR band that only ratchets in the trend's
//     direction, switched by Money Flow Index >= 50). Green while rising, red while falling.
//   - ▲ / ▼ : the trend line turns up / down (it crosses its own value from 2 bars earlier).
//   - T : a swing high made while RSI was overbought (possible top).
//   - B : a swing low made while RSI was oversold (possible bottom).
//   - R : price tested a support/resistance level and was rejected
//         (yellow above the bar = rejected at resistance, teal below = bounced off support).
// Every function works on daily bars: [date, open, high, low, close, volume].

export const SIG_COLORS = {
  up: '#22c55e', down: '#f23645', top: '#ff9800', bottom: '#2f8cff', rejectHi: '#f5d742', rejectLo: '#2dd4bf',
};

function trueRange(bars) {
  return bars.map((b, i) => (i === 0 ? b[2] - b[3]
    : Math.max(b[2] - b[3], Math.abs(b[2] - bars[i - 1][4]), Math.abs(b[3] - bars[i - 1][4]))));
}

function smaArr(v, n) {
  const out = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= n) s -= v[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

// Money Flow Index: RSI that also weighs volume. Falls back to null without volume.
export function mfi(bars, n = 14) {
  const tp = bars.map((b) => (b[2] + b[3] + b[4]) / 3);
  const out = new Array(bars.length).fill(null);
  for (let i = n; i < bars.length; i++) {
    let pos = 0; let neg = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const flow = tp[j] * (bars[j][5] || 0);
      if (tp[j] > tp[j - 1]) pos += flow; else if (tp[j] < tp[j - 1]) neg += flow;
    }
    out[i] = pos + neg === 0 ? null : neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
  }
  return out;
}

// AlphaTrend line + turn signals. `rsiArr` is used when a stock has no volume data.
export function alphaTrend(bars, rsiArr, { period = 14, coeff = 1 } = {}) {
  const n = bars.length;
  const atr = smaArr(trueRange(bars), period);
  const flow = mfi(bars, period);
  const useMfi = flow.some((x) => x != null);
  const line = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (atr[i] == null) continue;
    const m = useMfi ? flow[i] : rsiArr[i];
    if (m == null) continue;
    const upT = bars[i][3] - atr[i] * coeff;
    const downT = bars[i][2] + atr[i] * coeff;
    const prev = line[i - 1] ?? (m >= 50 ? upT : downT);
    line[i] = m >= 50 ? Math.max(upT, prev) : Math.min(downT, prev);
  }
  // direction: compare with the value 2 bars back; only flag a turn when direction flips
  const dir = new Array(n).fill(0);
  const turns = [];
  let last = 0;
  for (let i = 2; i < n; i++) {
    if (line[i] == null || line[i - 2] == null) continue;
    const d = line[i] > line[i - 2] ? 1 : line[i] < line[i - 2] ? -1 : (dir[i - 1] || last);
    dir[i] = d;
    if (d !== 0 && last !== 0 && d !== last) turns.push({ i, kind: d > 0 ? 'buy' : 'sell' });
    if (d !== 0) last = d;
  }
  return { line, dir, turns };
}

// T / B / R letters. `levels` comes from supportResistance() in indicators.js.
export function letterSignals(bars, rsiArr, levels, { swing = 3 } = {}) {
  const n = bars.length;
  const out = [];
  const tr = trueRange(bars);
  const atr = smaArr(tr, 14);
  for (let i = swing; i < n - swing; i++) {
    let hi = true; let lo = true;
    for (let j = i - swing; j <= i + swing; j++) {
      if (j === i) continue;
      if (bars[j][2] >= bars[i][2]) hi = false;
      if (bars[j][3] <= bars[i][3]) lo = false;
    }
    const r = rsiArr[i];
    if (hi && r != null && r >= 65) out.push({ i, kind: 'top' });
    if (lo && r != null && r <= 35) out.push({ i, kind: 'bottom' });
  }
  // R: wick pokes through a level, but the close stays on the original side
  const lastHit = new Map();
  for (let i = 15; i < n; i++) {
    const [, o, h, l, c] = bars[i];
    const tol = (atr[i] || c * 0.02) * 0.25;
    for (const lv of levels) {
      const p = lv.price;
      const prevHit = lastHit.get(p);
      if (prevHit != null && i - prevHit < 10) continue;
      if (h >= p - tol && Math.max(o, c) < p - tol * 0.2 && h - Math.max(o, c) > tol * 1.2) {
        out.push({ i, kind: 'rejectHi', price: p }); lastHit.set(p, i);
      } else if (l <= p + tol && Math.min(o, c) > p + tol * 0.2 && Math.min(o, c) - l > tol * 1.2) {
        out.push({ i, kind: 'rejectLo', price: p }); lastHit.set(p, i);
      }
    }
  }
  return out;
}

const META = {
  buy: { shape: 'arrowUp', position: 'belowBar', color: SIG_COLORS.up, text: '' },
  sell: { shape: 'arrowDown', position: 'aboveBar', color: SIG_COLORS.down, text: '' },
  top: { shape: 'circle', position: 'aboveBar', color: SIG_COLORS.top, text: 'T', size: 0 },
  bottom: { shape: 'circle', position: 'belowBar', color: SIG_COLORS.bottom, text: 'B', size: 0 },
  rejectHi: { shape: 'circle', position: 'aboveBar', color: SIG_COLORS.rejectHi, text: 'R', size: 0 },
  rejectLo: { shape: 'circle', position: 'belowBar', color: SIG_COLORS.rejectLo, text: 'R', size: 0 },
};

export function signalMarker(sig, time) {
  const m = META[sig.kind];
  return { time, position: m.position, color: m.color, shape: m.shape, text: m.text, size: m.size ?? 2 };
}

export const SIGNAL_TEXT = {
  buy: ['▲ Trend turned up', 'The trend line flipped from falling to rising: buyers have taken control. Best when price is also above the 200 EMA.'],
  sell: ['▼ Trend turned down', 'The trend line flipped from rising to falling: sellers have taken control. A warning to tighten stops on longs.'],
  top: ['T: possible top', 'A swing high made while RSI was above 65 (overheated). Pullbacks often start near these.'],
  bottom: ['B: possible bottom', 'A swing low made while RSI was below 35 (washed out). Bounces often start near these.'],
  rejectHi: ['R: rejected at resistance', 'Price poked up into a yellow resistance line but closed back below it. Sellers defended the level.'],
  rejectLo: ['R: bounced off support', 'Price dipped into a yellow support line but closed back above it. Buyers defended the level.'],
};

export function signalLegendHtml() {
  const sw = (color, txt) => `<b style="color:${color};font-family:var(--mono)">${txt}</b>`;
  return `<div class="sig-key">
    <span>${sw(SIG_COLORS.up, '▲')}${sw(SIG_COLORS.down, '▼')} trend turns</span>
    <span>${sw(SIG_COLORS.up, '━')}${sw(SIG_COLORS.down, '━')} trend line</span>
    <span>${sw(SIG_COLORS.top, 'T')} possible top</span>
    <span>${sw(SIG_COLORS.bottom, 'B')} possible bottom</span>
    <span>${sw(SIG_COLORS.rejectHi, 'R')}${sw(SIG_COLORS.rejectLo, 'R')} level rejected</span>
  </div>`;
}
