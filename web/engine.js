/* Rota engine: turns answers into a month. No page code here, so it can be tested on its own.
   Day values: 0 = off, 1..K = shift number. A night belongs to the date it starts on. */
(function (root) {
  const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MUST = 400, TRY = 30, H = 7; // H = days carried over from the month before
  const T = t => { const a = String(t).split(':'); return +a[0] * 60 + +a[1]; };
  const dur = s => { const d = T(s.end) - T(s.start); return d <= 0 ? d + 1440 : d; };
  const hours = s => Math.round(dur(s) / 60 * 100) / 100;
  const looksNight = s => { const a = T(s.start), b = a + dur(s); return (a <= 180 && b > 180) || (a <= 1620 && b > 1620); };
  const days = ym => { const [y, m] = ym.split('-'); return new Date(+y, +m, 0).getDate(); };
  const wday = (ym, d) => { const [y, m] = ym.split('-'); return new Date(+y, +m - 1, d).getDay(); };
  const prevYm = ym => { let [y, m] = ym.split('-').map(Number); if (--m < 1) { m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
  const nm = (cfg, id) => { const i = cfg.staff.findIndex(s => s.id === id); return i < 0 ? '?' : (cfg.staff[i].name || '').trim() || 'Staff ' + (i + 1); };
  const lim = (v, m) => Math.max(-m, Math.min(m, v));
  const sname = (cfg, id) => { const i = cfg.shifts.findIndex(s => s.id === id); return i < 0 ? '?' : (cfg.shifts[i].name || '').trim() || 'Shift ' + (i + 1); };

  const roles = cfg => [...new Set(cfg.staff.map(s => (s.role || '').trim()).filter(Boolean))].sort();
  const who = (cfg, sel) => cfg.staff.map((s, i) => sel === '*' || s.id === sel || (String(sel).startsWith('r:') && (s.role || '').trim() === sel.slice(2)) ? i : -1).filter(i => i >= 0);

  // opt: {from, anchor, keep} repairs a finished month instead of starting again
  function prep(cfg, ym, months, opt = {}) {
    const D = days(ym), mo = months[ym] || {}, n = cfg.staff.length;
    const S = [null], idx = {};
    const add = (s, live) => { idx[s.id] = S.length; S.push({ id: s.id, st: T(s.start), en: T(s.start) + dur(s), h: hours(s), night: !!s.night, extra: live && !!s.extra, live }); };
    cfg.shifts.forEach(s => add(s, true));
    const K = S.length - 1;
    // the end of last month
    const pm = months[prevYm(ym)], tail = cfg.staff.map(() => new Array(H).fill(0)), carry = new Array(n).fill(0), fn = new Array(n).fill(0), fw = new Array(n).fill(0);
    const linked = !!(pm && pm.x);
    if (linked) {
      pm.cfg.shifts.forEach(s => { if (!idx[s.id]) add(s, false); });
      cfg.staff.forEach((s, i) => {
        const r = pm.x[s.id]; if (!r) return;
        for (let k = 0; k < H; k++) tail[i][k] = idx[r[r.length - H + k]] || 0;
        const ph = r.reduce((a, c) => { const q = pm.cfg.shifts.find(z => z.id === c); return a + (q ? hours(q) : 0); }, 0);
        if (pm.goal && pm.goal[s.id] != null) carry[i] = lim(ph - pm.goal[s.id], 24);
        const f = (pm.fair || {})[s.id]; if (f) { fn[i] = lim(f.n, 2); fw[i] = lim(f.w, 2); }
      });
    }
    const req = [], wd = [];
    for (let d = 0; d < D; d++) { wd.push(wday(ym, d + 1)); req.push(S.map((s, k) => k && s.live ? +((mo.days || {})[d + 1]?.[s.id] ?? (cfg.cover[s.id] || [])[wd[d]]) || 0 : 0)); }
    const runs = req.map(r => r.map(v => v > 0));
    const fix = cfg.staff.map(() => new Array(D).fill(null)), leave = cfg.staff.map(() => new Array(D).fill(false)), ask = cfg.staff.map(() => new Array(D).fill(false));
    const allow = cfg.staff.map(s => S.map((q, k) => k > 0 && q.live && (!q.night || !!s.nights)));
    const softShift = cfg.staff.map(() => ({})), softDay = cfg.staff.map(() => ({})), pairs = [];
    const at = {}; cfg.staff.forEach((s, i) => at[s.id] = i);
    const rc = cfg.staff.map(() => []), ord = {}, mates = [], need = [];
    (cfg.special || []).forEach(c => {
      const w = c.must ? MUST : TRY, k = idx[c.shift], A = who(cfg, c.a), key = 'cond:' + c.id, num = +c.n || 0;
      if (c.type === 'pair' || c.type === 'with') { const a = at[c.a], b = at[c.b]; if (a != null && b != null && a !== b) (c.type === 'pair' ? pairs : mates).push([a, b, w, key]); }
      if (c.type === 'day' && c.day !== '') A.forEach(a => { if (c.must) for (let d = 0; d < D; d++) { if (wd[d] === +c.day) fix[a][d] = 0; } else softDay[a][+c.day] = 1; });
      if (c.type === 'shift' && k) A.forEach(a => { if (c.must) allow[a][k] = false; else softShift[a][k] = 1; });
      if (c.type === 'only' && k) A.forEach(a => { for (let q = 1; q <= K; q++) if (q !== k) { if (c.must) allow[a][q] = false; else softShift[a][q] = 1; } });
      if (c.type === 'order' && k && idx[c.shift2]) ord[k + '-' + idx[c.shift2]] = [w, key];
      if (c.type === 'role' && k && c.role) need.push({ k, n: num, who: new Set(who(cfg, 'r:' + c.role)), role: c.role, w, key });
      if (['max', 'min', 'week', 'free'].includes(c.type)) A.forEach(a => rc[a].push({ type: c.type, k: k || 0, n: num, day: c.day === '' || c.day == null ? -1 : +c.day, w, key }));
    });
    cfg.staff.forEach((s, i) => {
      const lk = (mo.lock || {})[s.id] || {}, old = (mo.x || {})[s.id];
      for (const d in lk) if (old && +d < D && old[d] !== 'L') fix[i][d] = idx[old[d]] || 0;
      const fx = (mo.fix || {})[s.id] || {};
      for (const d in fx) if (+d <= D && idx[fx[d]]) { fix[i][d - 1] = idx[fx[d]]; }
      if (opt.anchor) for (let d = 0; d < Math.min(D, (opt.from || 1) - 1); d++) fix[i][d] = opt.anchor[i][H + d];
      ((mo.leave || {})[s.id] || []).forEach(d => { if (d <= D) { leave[i][d - 1] = true; fix[i][d - 1] = 0; } });
      ((mo.ask || {})[s.id] || []).forEach(d => { if (d <= D) ask[i][d - 1] = true; });
    });
    const mark = k => [0, .4, 1, 2.5][+(cfg.focus || {})[k] || 2], F = { hours: mark('hours'), breaks: mark('breaks'), fair: mark('fair'), asks: mark('asks'), block: +(cfg.focus || {}).breaks === 3 ? 4 : 0 };
    const avail = leave.map(r => r.filter(v => !v).length);
    const goal = cfg.staff.map((s, i) => Math.max(0, Math.round((+s.hours || +cfg.hours || 0) * avail[i] / D - carry[i])));
    const r = cfg.rules || {}, rule = (k, dv, dw) => { const q = r[k] || {}; return q.v == null || q.v === '' ? { v: dv, w: dw, set: false } : { v: +q.v, w: q.must ? MUST : TRY, set: true }; };
    const R = { row: rule('nightRow', 99, 0), max: rule('nightMax', 99, 0), before: rule('offBefore', 0, 0), after: rule('offAfter', 1, 8), rest: rule('rest', 8, 8), run: rule('runMax', 6, 8) };
    const load = S.map((s, k) => k ? req.reduce((a, q) => a + q[k], 0) : 0);
    const nights = S.reduce((a, s, k) => a + (s && s.night ? load[k] : 0), 0);
    const live = S.filter(s => s && s.live), avg = live.reduce((a, s) => a + s.h, 0) / (live.length || 1) || 8;
    const needH = load.reduce((a, v, k) => a + (k ? v * S[k].h : 0), 0), goalH = goal.reduce((a, b) => a + b, 0);
    // fair share of each shift, counting the extra people hours allow
    const open = S.map((s, k) => k && s.extra ? runs.filter(q => q[k]).length : 0), openN = open.reduce((a, b) => a + b, 0);
    const spare = Math.max(0, goalH - needH) / avg, est = load.map((v, k) => v + (openN ? spare * open[k] / openN : 0));
    const na = cfg.staff.reduce((a, s, i) => a + (allow[i].some((v, k) => v && S[k].night) ? avail[i] : 0), 0);
    const share = allow.map(al => { const t = al.reduce((a, v, k) => a + (v && !S[k].night ? est[k] : 0), 0) || 1; return al.map((v, k) => v && !S[k].night ? est[k] / t : 0); });
    const nshare = allow.map((al, i) => al.some((v, k) => v && S[k].night) && na ? nights * avail[i] / na : 0);
    // weekends count towards fairness once the user says which days they are
    const wkd = (cfg.weekend || []).map(Number), we = wd.map(w => wkd.includes(w)), base = nshare.slice();
    const perDay = req.map((q, d) => q.reduce((a, b) => a + b, 0) + (openN ? spare * S.reduce((a, z, k) => a + (k && z.extra && runs[d][k] ? 1 : 0), 0) / openN : 0));
    const weT = perDay.reduce((a, v, d) => a + (we[d] ? v : 0), 0), gT = goal.reduce((a, g) => a + g, 0) || 1, wbase = goal.map(g => weT * g / gT), wshare = wbase.map((v, i) => Math.max(0, v - fw[i]));
    nshare.forEach((v, i) => { if (v) nshare[i] = Math.max(0, v - fn[i]); });
    const mon = (wd[0] + 6) % 7, week = Array.from({ length: H + D }, (_, i) => Math.floor((i - H + mon + 7) / 7));
    return { rc, ord, mates, roleNeed: need, F, we, wshare, wbase, base, fn, fw, week, weeks: week[H + D - 1] + 1, w0: week[H], anchor: opt.anchor, keep: opt.keep || 0, cfg, ym, D, n, K, S, tail, linked, req, runs, wd, fix, leave, ask, allow, softShift, softDay, pairs, goal, avail, R, nights, avg, needH, goalH, share, nshare, openN, cnt: new Array(S.length).fill(0) };
  }

  // Cost of one person's month. With log, also explains every broken rule.
  function rowCost(P, s, r, log) {
    const S = P.S, R = P.R, N = H + P.D, cnt = P.cnt; cnt.fill(0);
    let c = 0, h = 0, run = 0, nr = 0, nn = 0, nd = 0, nw = 0;
    const F = P.F, wc = P.rc[s].length ? new Array(P.weeks).fill(0) : null, an = P.anchor && P.anchor[s];
    const lv = P.leave[s];
    const bad = (w, d, msg, key, x = 1) => { c += (w >= MUST ? w : w * F.asks) * x; if (log && w >= TRY) log.push({ s, d: d + 1, msg, key, must: w >= MUST }); };
    for (let i = 0; i < N; i++) {
      const v = r[i], d = i - H, p = i ? r[i - 1] : 0;
      if (an && d >= 0 && v !== an[i]) c += P.keep;
      if (!v) {
        run = 0; nr = 0;
        if (d > 0 && i < N - 1 && p && r[i + 1] && !lv[d]) c += 5 * F.breaks;
        continue;
      }
      const q = S[v], pn = p && S[p].night;
      run++; if (wc) wc[P.week[i]]++;
      if (q.night) nr++; else nr = 0;
      if (d < 0) continue;
      h += q.h; cnt[v]++; if (P.we[d]) nw++; if (!p) c += F.block;
      if (q.night) nn++; else nd++;
      if (run > R.run.v) bad(R.run.w, d, run + ' days in a row', 'runMax');
      if (p) {
        const rest = 1440 + q.st - S[p].en;
        if (rest < 0) bad(MUST, d, 'starts before the last shift ends', 'overlap');
        else if (rest < R.rest.v * 60) bad(R.rest.w, d, 'only ' + Math.round(rest / 6) / 10 + ' h rest before this shift', 'rest');
        const o = P.ord[p + '-' + v]; if (o) bad(o[0], d, sname(P.cfg, q.id) + ' the day after ' + sname(P.cfg, S[p].id), o[1]);
      }
      if (q.night) {
        if (nr > R.row.v) bad(R.row.w, d, nr + ' nights in a row', 'nightRow');
        if (!pn) for (let k = 1; k <= R.before.v && k <= i; k++) if (r[i - k]) { bad(R.before.w, d, 'not enough days off before nights', 'offBefore'); break; }
      }
      if (!(q.night && pn)) for (let k = 1; k <= R.after.v && k <= i; k++) if (r[i - k] && S[r[i - k]].night) { bad(R.after.w, d, 'not enough days off after nights', 'offAfter'); break; }
      if (i < N - 1 && !p && !r[i + 1]) c += q.night && R.row.v > 1 ? 9 : 3 * F.breaks;
      if (P.ask[s][d]) bad(45, d, 'asked for this day off', 'ask');
      if (P.softDay[s][P.wd[d]]) bad(TRY, d, 'prefers not to work this weekday');
      if (P.softShift[s][v]) bad(TRY, d, 'prefers not to work this shift');
    }
    if (nn > R.max.v) for (let k = R.max.v; k < nn; k++) bad(R.max.w, -1, nn + ' nights this month, over ' + R.max.v, 'nightMax');
    for (const q of P.rc[s]) {
      const nmK = q.k ? sname(P.cfg, S[q.k].id) + ' shifts' : 'working days';
      if (q.type === 'max' || q.type === 'min') { const v = q.k ? cnt[q.k] : nn + nd, o = q.type === 'max' ? v - q.n : q.n - v; if (o > 0) bad(q.w, -1, v + ' ' + nmK + ' this month, ' + (q.type === 'max' ? 'over' : 'under') + ' ' + q.n, q.key, o); }
      if (q.type === 'week') for (let w = P.w0; w < P.weeks; w++) if (wc[w] > q.n) bad(q.w, Math.max(0, P.week.indexOf(w) - H), wc[w] + ' days in this week', q.key, wc[w] - q.n);
      if (q.type === 'free') { let f = 0; for (let d = 0; d < P.D; d++) if (!r[H + d] && (q.day < 0 || P.wd[d] === q.day)) f++; if (f < q.n) bad(q.w, -1, 'only ' + f + ' ' + (q.day < 0 ? 'days' : LONG[q.day] + 's') + ' off', q.key, q.n - f); }
    }
    const dev = h - P.goal[s];
    c += (dev * dev / (P.avg * P.avg) * 30 + Math.abs(dev) * .8) * F.hours;
    if (P.nshare[s] || nn) c += (nn - P.nshare[s]) ** 2 * 8 * F.fair;
    if (P.wshare[s]) c += (nw - P.wshare[s]) ** 2 * 5 * F.fair;
    for (let k = 1; k <= P.K; k++) if (P.share[s][k]) c += (cnt[k] - nd * P.share[s][k]) ** 2 * 1.5 * F.fair;
    if (log) log.stat = { hours: Math.round(h * 100) / 100, nights: nn, weekend: nw, work: nn + nd, cnt: cnt.slice() };
    return c;
  }
  function dayCost(P, d, C) {
    let c = 0; const q = P.req[d];
    for (let k = 1; k <= P.K; k++) { const o = C[k] - q[k]; if (o < 0) c -= o * 600; else if (o > 0) c += P.S[k].extra ? o * o * 2.5 : o * 250; }
    return c;
  }
  const groupCost = (P, d, X, log) => {
    let c = 0; const i = H + d, add = (w, e, x = 1) => { c += w * x; if (log) log.push({ d: d + 1, must: w >= MUST, ...e }); };
    for (const [a, b, w, key] of P.pairs) if (X[a][i] && X[a][i] === X[b][i]) add(w, { s: a, key, msg: 'on the same shift as ' + nm(P.cfg, P.cfg.staff[b].id) });
    for (const [a, b, w, key] of P.mates) if (X[a][i] && X[a][i] !== X[b][i]) add(w, { s: a, key, msg: 'without ' + nm(P.cfg, P.cfg.staff[b].id) });
    for (const q of P.roleNeed) if (P.req[d][q.k]) { let n = 0; for (const s of q.who) if (X[s][i] === q.k) n++; if (n < q.n) add(q.w, { s: null, k: q.k, key: q.key, msg: sname(P.cfg, P.S[q.k].id) + ' has ' + n + ' of ' + q.n + ' ' + q.role }, q.n - n); }
    return c;
  };

  function attempt(P, ms, now) {
    const { n, D, S, K } = P, rnd = m => Math.random() * m | 0;
    const X = P.tail.map((t, s) => t.concat(P.fix[s].map((v, d) => { if (v !== null) return v; const a = P.start ? P.start[s][H + d] : P.anchor ? P.anchor[s][H + d] : 0; return a && P.allow[s][a] && P.runs[d][a] ? a : 0; })));
    const hot = P.heat || (P.anchor ? 22 : 80);
    const C = []; for (let d = 0; d < D; d++) { C.push(new Array(S.length).fill(0)); for (let s = 0; s < n; s++) C[d][X[s][H + d]]++; }
    const rc = X.map((r, s) => rowCost(P, s, r)), dc = C.map((c, d) => dayCost(P, d, c) + groupCost(P, d, X));
    let cost = rc.reduce((a, b) => a + b, 0) + dc.reduce((a, b) => a + b, 0), best = cost, bestX = X.map(r => r.slice());
    const t0 = now(); let used = 0, temp = hot, it = 0;
    const okv = (s, d, v) => P.fix[s][d] === null && (v === 0 || (P.allow[s][v] && P.runs[d][v]));
    const ch = []; // changed cells: s, d, old, new
    const step = () => {
      ch.length = 0; const m = Math.random(), s = rnd(n), d = rnd(D);
      if (m < .4) { const v = rnd(K + 1), o = X[s][H + d]; if (v === o || !okv(s, d, v)) return; ch.push([s, d, o, v]); }
      else if (m < .85 && n > 1) {
        let b = rnd(n - 1); if (b >= s) b++; const L = 1 + rnd(7);
        for (let e = d; e < D && e < d + L; e++) { const p = X[s][H + e], q = X[b][H + e]; if (p === q) continue; if (!okv(s, e, q) || !okv(b, e, p)) return; ch.push([s, e, p, q], [b, e, q, p]); }
      } else { const e = rnd(D), p = X[s][H + d], q = X[s][H + e]; if (p === q || !okv(s, d, q) || !okv(s, e, p)) return; ch.push([s, d, p, q], [s, e, q, p]); }
      if (!ch.length) return;
      for (const [a, e, o, v] of ch) { X[a][H + e] = v; C[e][o]--; C[e][v]++; }
      let nc = cost; const rs = {}, ds = {};
      for (const [a, e] of ch) { if (rs[a] === undefined) { rs[a] = rowCost(P, a, X[a]); nc += rs[a] - rc[a]; } if (ds[e] === undefined) { ds[e] = dayCost(P, e, C[e]) + groupCost(P, e, X); nc += ds[e] - dc[e]; } }
      if (nc <= cost || Math.random() < Math.exp((cost - nc) / temp)) {
        cost = nc; for (const a in rs) rc[a] = rs[a]; for (const e in ds) dc[e] = ds[e];
        if (cost < best - 1e-6) { best = cost; bestX = X.map(r => r.slice()); }
      } else for (const [a, e, o, v] of ch) { X[a][H + e] = o; C[e][v]--; C[e][o]++; }
    };
    return {
      run(slice) { const a = now(); do { temp = hot * Math.pow(.6 / hot, Math.min(1, used / ms)); for (let i = 0; i < 200; i++) step(); it += 200; } while (now() - a < slice); used += now() - a; return used / ms; },
      get out() { return { X: bestX, cost: best, it }; }
    };
  }

  async function solve(P, opt = {}) {
    const now = opt.now || (() => performance.now()), wait = () => new Promise(r => setTimeout(r, 0));
    const ms = opt.ms || Math.min(6000, 1800 + P.n * 130), max = opt.tries || 3; let win = null;
    for (let t = 0; t < max; t++) {
      const a = attempt(P, ms, now); let f = 0;
      while (f < 1) { f = a.run(30); if (opt.progress) opt.progress(Math.min(1, f), t); await wait(); }
      if (!win || a.out.cost < win.cost) win = a.out;
      if (!audit(P, win.X).list.some(v => v.must)) break;
    }
    return win;
  }

  function audit(P, X) {
    const list = [], stats = [], C = [];
    for (let s = 0; s < P.n; s++) { const l = []; rowCost(P, s, X[s], l); stats.push({ ...l.stat, goal: P.goal[s], off: P.D - l.stat.work - P.leave[s].filter(Boolean).length }); list.push(...l); }
    for (let d = 0; d < P.D; d++) {
      const c = new Array(P.S.length).fill(0); for (let s = 0; s < P.n; s++) c[X[s][H + d]]++; C.push(c);
      for (let k = 1; k <= P.K; k++) {
        const o = c[k] - P.req[d][k], w = sname(P.cfg, P.S[k].id);
        if (o < 0) list.push({ s: null, k, d: d + 1, msg: w + ' is short by ' + -o, key: 'cover', must: true });
        else if (o > 0 && !P.S[k].extra) list.push({ s: null, k, d: d + 1, msg: w + ' has ' + o + ' more than needed', key: 'extra', must: false });
      }
      groupCost(P, d, X, list);
    }
    return { list, stats, C };
  }

  // What cannot work, said before any time is spent on it.
  function check(P) {
    const out = [], g = {}, { S, D, n, R } = P, say = (stop, text) => out.push({ stop, text });
    for (let d = 0; d < D; d++) {
      const free = [...Array(n).keys()].filter(s => P.fix[s][d] !== 0), need = P.req[d].reduce((a, b) => a + b, 0);
      if (need > free.length) (g['Needs ' + need + ' people but only ' + free.length + ' can work'] ||= []).push(d + 1);
      else for (let k = 1; k <= P.K; k++) { const can = free.filter(s => P.allow[s][k]).length; if (P.req[d][k] > can) (g[sname(P.cfg, S[k].id) + ' needs ' + P.req[d][k] + ' but only ' + can + ' can do it'] ||= []).push(d + 1); }
    }
    for (const q of P.roleNeed) for (let d = 0; d < D; d++) if (P.req[d][q.k]) { const can = [...q.who].filter(s => P.fix[s][d] !== 0 && P.allow[s][q.k]).length; if (can < q.n) (g[sname(P.cfg, S[q.k].id) + ' needs ' + q.n + ' ' + q.role + ' but only ' + can + ' can do it'] ||= []).push(d + 1); }
    for (const t in g) say(true, t + (g[t].length === D ? ' every day.' : ' on day ' + g[t].join(', ') + '.'));
    if (P.nights) {
      const cap = (a, row, max) => { const gap = Math.max(R.after.set ? R.after.v : 0, R.before.v, 1), b = Math.min(row, 99); const full = Math.floor(a / (b + gap)); return Math.min(max, b >= 99 ? a : full * b + Math.min(b, a - full * (b + gap))); };
      const who = P.avail.filter((a, s) => P.allow[s].some((v, k) => v && S[k].night)), tot = (row, max) => who.reduce((a, v) => a + cap(v, row, max), 0), have = tot(R.row.v, R.max.v);
      if (who.length && have < P.nights) {
        const one = cap(D, R.row.v, R.max.v), more = Math.ceil((P.nights - have) / Math.max(1, one)); let m = R.max.v; while (m < 31 && tot(R.row.v, m) < P.nights) m++;
        const hard = (R.max.set && R.max.w >= MUST) || (R.row.set && R.row.w >= MUST);
        say(hard, 'The month has ' + P.nights + ' night shifts, but your night rules only allow ' + have + '. Add ' + more + ' more ' + (more > 1 ? 'people' : 'person') + ' for nights' + (R.max.set && tot(R.row.v, m) >= P.nights ? ', or allow ' + m + ' nights each a month.' : ', or loosen the night rules.'));
      }
    }
    const diff = Math.round((P.needH - P.goalH) / n);
    if (diff > P.avg / 2) say(false, 'Your shifts need more hours than the team has. Expect about ' + diff + ' h over the goal per person.');
    else if (-diff > P.avg / 2 && !P.openN) say(false, 'Your shifts need fewer hours than the team has. Expect about ' + -diff + ' h under the goal per person, unless a shift can take extra people.');
    return out;
  }

  const musts = l => l.list.filter(v => v.must).length, sig = v => v.s + '|' + v.d + '|' + v.msg;

  // What changes if one cell becomes v: new problems, solved problems, hours.
  function whatIf(P, X, cells, A) {
    const Y = X.map(r => r.slice()); cells.forEach(([s, d, v]) => Y[s][H + d] = v);
    const B = audit(P, Y), was = new Set(A.list.map(sig)), now = new Set(B.list.map(sig));
    const fresh = B.list.filter(v => !was.has(sig(v))), gone = A.list.filter(v => !now.has(sig(v)));
    return { Y, B, fresh, gone, must: fresh.filter(v => v.must).length, soft: fresh.filter(v => !v.must).length };
  }

  // Who can take a shift that person s can no longer do, best first.
  function cover(P, X, s, d) {
    const k = X[s][H + d], out = []; if (!k) return out;
    const Z = X.map(r => r.slice()); Z[s][H + d] = 0; const A = audit(P, Z), short = A.C[d][k] < P.req[d][k];
    for (let t = 0; t < P.n; t++) {
      if (t === s || P.leave[t][d] || !P.allow[t][k] || P.fix[t][d] === 0) continue;
      const j = X[t][H + d]; if (j === k || (j && A.C[d][j] <= P.req[d][j])) continue;
      const w = whatIf(P, Z, [[t, d, k]], A), h = w.B.stats[t].hours, over = h - P.goal[t];
      out.push({ t, k, from: j, fresh: w.fresh, must: w.must, soft: w.soft, hours: h, goal: P.goal[t], rank: w.must * 1000 + w.soft * 60 + Math.max(0, over) * 2 + Math.max(0, -over) * -1 + (j ? -4 : 0) + w.B.stats[t].nights * (P.S[k].night ? 4 : 0) });
    }
    out.sort((a, b) => a.rank - b.rank); return { short, list: out };
  }

  const diff = (P, X, Y) => { const o = []; for (let d = 0; d < P.D; d++) for (let s = 0; s < P.n; s++) if (X[s][H + d] !== Y[s][H + d]) o.push({ s, d: d + 1, a: X[s][H + d], b: Y[s][H + d] }); return o; };

  // Put a finished month right again while moving as few shifts as possible.
  async function repair(cfg, ym, months, X, from, opt = {}) {
    const P = prep(cfg, ym, months, { anchor: X, from, keep: 24 }), first = await solve(P, { tries: 2, ...opt, progress: opt.progress && (f => opt.progress(f * .5, 0)) });
    // A gentle search keeps people in place. If a must rule is still broken, search wider before giving up.
    let w = first;
    for (let k = 0; k < 4 && musts(audit(P, w.X)); k++) { P.heat = [60, 140, 90, 200][k]; const z = await solve(P, { ...opt, tries: 1, progress: opt.progress && (f => opt.progress(.5 + (k + f) / 8, 0)) }); if (z.cost < w.cost) w = z; }
    // A wide search also moves people it did not need to. Pull the answer back towards the rota people already have.
    const far = Y => diff(P, X, Y).length;
    if (w !== first) for (const k of [60, 90]) { P.keep = k; P.start = w.X; P.heat = 45; const z = await solve(P, { ...opt, tries: 1, progress: null }); if (musts(audit(P, z.X)) <= musts(audit(P, w.X)) && far(z.X) < far(w.X)) w = z; }
    // Then undo, one by one and in same-day pairs, every change that turns out not to be needed.
    let Y = w.X, A = audit(P, Y), again = true; const score = A => A.list.reduce((a, v) => a + (v.must ? 400 : 30), 0), gap = (A, s) => Math.abs(A.stats[s].hours - P.goal[s]);
    const back = cs => { const Z = Y.map(r => r.slice()); cs.forEach(c => Z[c.s][H + c.d - 1] = c.a); const B = audit(P, Z), who = [...new Set(cs.map(c => c.s))]; if (score(B) > score(A) || who.some(s => gap(B, s) > Math.max(gap(A, s), P.avg) + .01)) return false; Y = Z; A = B; return true; };
    while (again) { again = false; const ch = diff(P, X, Y).filter(c => P.fix[c.s][c.d - 1] === null); for (const c of ch) if (back([c])) { again = true; break; } if (!again) pairs: for (const c of ch) for (const e of ch) if (e.d === c.d && e.s > c.s && back([c, e])) { again = true; break pairs; } }
    return { P, X: Y, A, changes: diff(P, X, Y) };
  }

  // When the rules cannot all hold: try loosening each one and report what really works.
  const STEP = { nightRow: [1, 'nights in a row'], nightMax: [1, 'nights a month'], runMax: [1, 'working days in a row'], offBefore: [-1, 'days off before nights'], offAfter: [-1, 'days off after nights'], rest: [-1, 'hours of rest'] };
  function loosen(cfg, f) {
    const c = JSON.parse(JSON.stringify(cfg));
    for (const q of f) { if (q.rule) c.rules[q.rule].v = q.v; if (q.cond) c.special.find(z => z.id === q.cond).must = false; if (q.person) c.staff.push({ id: 'extra', name: 'New person', nights: true, hours: '' }); }
    return c;
  }
  async function advise(cfg, ym, months, opt = {}) {
    const run = async (c, ms) => { const P = prep(c, ym, months); return musts(audit(P, (await solve(P, { ms, tries: 1, now: opt.now })).X)); };
    const ms = opt.ms || 1300, base = await run(cfg, ms * 1.5), ideas = []; if (!base) return { base, list: [] };
    for (const k in STEP) { const q = (cfg.rules || {})[k]; if (!q || !q.must || q.v === '' || q.v == null) continue; for (const m of [1, 2]) { const v = +q.v + STEP[k][0] * m; if (v >= 0) ideas.push({ lv: m, fix: [{ rule: k, v }], text: 'Allow ' + v + ' ' + STEP[k][1] + ' instead of ' + q.v }); } }
    (cfg.special || []).forEach(c => { if (c.must) ideas.push({ lv: 1, fix: [{ cond: c.id }], cond: c.id, text: 'Change a condition from Must to Try to' }); });
    ideas.push({ lv: 1, fix: [{ person: 1 }], person: true, text: 'Add one more person who can work nights' });
    const out = []; let i = 0; const first = ideas.filter(q => q.lv === 1), more = ideas.filter(q => q.lv === 2);
    const go = async l => { for (const q of l) { q.left = await run(loosen(cfg, q.fix), ms); out.push(q); if (opt.progress) opt.progress(++i / ideas.length); } };
    await go(first); if (!out.some(q => !q.left && !q.person)) await go(more);
    const ok = out.filter(q => q.left < base).sort((a, b) => a.left - b.left || a.lv - b.lv);
    if (!ok.some(q => !q.left && !q.person)) { const two = ok.filter(q => !q.person && q.lv === 1).slice(0, 3); if (two.length > 1) { const q = { lv: 3, fix: two.flatMap(z => z.fix), text: two.map(z => z.text).join(', and '), cond: null }; q.left = await run(loosen(cfg, q.fix), ms * 1.3); if (q.left < (ok[0] ? ok[0].left : base)) ok.unshift(q); } }
    return { base, list: ok.slice(0, 4) };
  }

  // running fairness totals handed to the next month
  const fairness = (P, A) => { const o = {}; P.cfg.staff.forEach((s, i) => o[s.id] = { n: P.base[i] ? lim(P.fn[i] + A.stats[i].nights - P.base[i], 3) : 0, w: P.we.some(Boolean) ? lim(P.fw[i] + A.stats[i].weekend - P.wbase[i], 3) : 0 }); return o; };

  // saved form: {staffId: [shiftId | '' | 'L']}
  const pack = (P, X) => { const o = {}; P.cfg.staff.forEach((s, i) => o[s.id] = X[i].slice(H).map((v, d) => P.leave[i][d] ? 'L' : v ? P.S[v].id : '')); return o; };
  const unpack = (P, x) => P.cfg.staff.map((s, i) => P.tail[i].concat(Array.from({ length: P.D }, (_, d) => Math.max(0, P.S.findIndex(q => q && q.id === (x[s.id] || [])[d])))));
  root.Rota = { H, roles, who, whatIf, cover, diff, repair, advise, loosen, fairness, prep, solve, audit, check, pack, unpack, hours, looksNight, days, wday, prevYm, nm, sname };
})(typeof window === 'undefined' ? globalThis : window);
