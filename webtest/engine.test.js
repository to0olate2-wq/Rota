// node webtest/engine.test.js  - rosters are judged here by separate code, not by the engine's own audit
const path = require('path'); require(path.join(__dirname, '..', 'web', 'engine.js'));
const R = globalThis.Rota, assert = require('assert'), FAST = { ms: +process.env.MS || 900, tries: 3 };
const all = n => Array(7).fill(n), on = (a, d, f) => { const r = all(a); [].concat(d).forEach(q => r[q] = f); return r; }, must = v => ({ v, must: true });
const team = (n, f) => Array.from({ length: n }, (_, i) => ({ id: 's' + i, name: '', role: '', nights: true, hours: '', ...(f ? f(i) : {}) }));
const D = { id: 'd', name: 'Day', start: '08:00', end: '20:00', extra: true }, M = { id: 'm', name: 'Morning', start: '07:00', end: '16:00' }, E = { id: 'e', name: 'Evening', start: '14:00', end: '23:00' }, N = { id: 'n', name: 'Night', start: '22:00', end: '07:00', night: true };
const pharm = () => ({ staff: team(9, i => ({ nights: i > 1, role: i < 4 ? 'Senior' : '' })), shifts: [D, M, E, N], cover: { d: on(3, 5, 0), m: on(0, 5, 1), e: on(0, 5, 2), n: all(1) }, hours: 195, weekend: [5], special: [], focus: {},
  rules: { nightRow: must(5), nightMax: must(5), offBefore: must(1), offAfter: must(2), rest: must(11), runMax: must(5) } });
const mins = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };

function judge(cfg, ym, months) { // returns broken must rules, worked out from scratch
  const m = months[ym], days = R.days(ym), bad = [], sh = id => cfg.shifts.find(s => s.id === id), wd = d => R.wday(ym, d + 1), r = cfg.rules, pv = months[R.prevYm(ym)];
  const len = s => { const l = mins(s.end) - mins(s.start); return l <= 0 ? l + 1440 : l; }, is = k => r[k] && r[k].must && r[k].v !== '';
  const full = {}; cfg.staff.forEach(s => full[s.id] = [...(pv ? pv.x[s.id] : []), ...m.x[s.id]].map(v => v === 'L' ? '' : v)); const off = pv ? R.days(R.prevYm(ym)) : 0;
  for (let d = 0; d < days; d++) for (const s of cfg.shifts) { const n = cfg.staff.filter(p => m.x[p.id][d] === s.id).length, q = m.days?.[d + 1]?.[s.id] ?? cfg.cover[s.id][wd(d)]; if (n < q) bad.push('short ' + s.id + (d + 1)); if (q == 0 && n) bad.push('closed ' + s.id + (d + 1)); }
  for (const p of cfg.staff) {
    const x = full[p.id]; let run = 0, nr = 0, nn = 0;
    for (let i = 0; i < x.length; i++) {
      const v = sh(x[i]), inM = i >= off; run = v ? run + 1 : 0; nr = v && v.night ? nr + 1 : 0; if (!v || !inM) continue; const d = i - off, say = t => bad.push(p.id + ' ' + t + ' ' + (d + 1));
      if (v.night) { nn++; if (!p.nights) say('not a night person'); }
      if ((m.leave?.[p.id] || []).includes(d + 1)) say('on leave');
      const pr = i && sh(x[i - 1]); if (pr) { const rest = 1440 + mins(v.start) - mins(pr.start) - len(pr); if (rest < 0 || (is('rest') && rest < r.rest.v * 60)) say('rest'); }
      if (is('runMax') && run > r.runMax.v) say('run'); if (is('nightRow') && nr > r.nightRow.v) say('row');
      if (v.night && nr === 1 && is('offBefore')) for (let k = 1; k <= r.offBefore.v; k++) if (sh(x[i - k])) say('before');
      if (is('offAfter')) for (let k = 1; k <= r.offAfter.v; k++) { const q = sh(x[i - k]); if (q && q.night && !(v.night && nr > k)) say('after'); }
      for (const c of cfg.special) { if (!c.must) continue; const me = c.a === '*' || c.a === p.id || c.a === 'r:' + p.role; 
        if (me && c.type === 'day' && wd(d) === +c.day) say('weekday'); if (me && c.type === 'shift' && v.id === c.shift) say('shift'); if (me && c.type === 'only' && v.id !== c.shift) say('only');
        if (c.type === 'order' && pr && pr.id === c.shift && v.id === c.shift2) say('order');
        if (c.type === 'pair' && c.a === p.id && m.x[c.b][d] === v.id) say('pair'); if (c.type === 'with' && c.a === p.id && m.x[c.b][d] !== v.id) say('with'); }
    }
    if (is('nightMax') && nn > r.nightMax.v) bad.push(p.id + ' nightMax');
    for (const c of cfg.special) { if (!c.must || !(c.a === '*' || c.a === p.id || c.a === 'r:' + p.role)) continue; const w = m.x[p.id].filter(v => sh(v) && (!c.shift || v === c.shift)).length;
      if (c.type === 'max' && w > c.n) bad.push(p.id + ' max'); if (c.type === 'min' && w < c.n) bad.push(p.id + ' min');
      if (c.type === 'free' && m.x[p.id].filter((v, d) => !sh(v) && (c.day === '' || wd(d) === +c.day)).length < c.n) bad.push(p.id + ' free');
      if (c.type === 'week') { let k = {}; x: for (let i = Math.max(0, off - 7); i < x.length; i++) if (sh(x[i])) { const [y, mm] = ym.split('-').map(Number), q = Math.floor((Date.UTC(y, mm - 1, i - off + 1) / 864e5 + 3) / 7); k[q] = (k[q] || 0) + 1; } const first = Math.floor((Date.UTC(...ym.split('-').map((v, i) => +v - i), 1) / 864e5 + 3) / 7); for (const q in k) if (+q >= first && k[q] > c.n) bad.push(p.id + ' week'); } }
  }
  for (const c of cfg.special) if (c.must && c.type === 'role') for (let d = 0; d < days; d++) if ((m.days?.[d + 1]?.[c.shift] ?? cfg.cover[c.shift][wd(d)]) > 0 && cfg.staff.filter(p => p.role === c.role && m.x[p.id][d] === c.shift).length < c.n) bad.push('role ' + (d + 1));
  return bad;
}
async function month(cfg, ym, months, opt = FAST) { const m = months[ym] ||= {}, P = R.prep(cfg, ym, months), w = await R.solve(P, opt), A = R.audit(P, w.X); m.x = R.pack(P, w.X); m.cfg = cfg; m.goal = {}; cfg.staff.forEach((s, i) => m.goal[s.id] = P.goal[i]); m.fair = R.fairness(P, A); return { P, X: w.X, A }; }
const same = (name, cfg, ym, months, A) => { const j = judge(cfg, ym, months), a = A.list.filter(v => v.must); assert.equal(j.length > 0, a.length > 0, name + ': judge ' + j.slice(0, 5) + ' / audit ' + JSON.stringify(a.slice(0, 3))); return j; };
const tests = [];
const t = (n, f) => tests.push([n, f]);

t('three linked months, all rules', async () => { const c = pharm(), ms = { '2027-02': { leave: { s3: [8, 9, 10, 11, 12] }, ask: { s2: [20, 21] } } }; for (const y of ['2027-01', '2027-02', '2027-03']) { const q = await month(c, y, ms); assert.deepEqual(same(y, c, y, ms, q.A), []); } });
const sp = { pair: { a: 's0', b: 's1' }, day: { a: 's2', day: '1' }, shift: { a: 's3', shift: 'e' }, only: { a: 's0', shift: 'd' }, order: { shift: 'e', shift2: 'd' }, max: { a: 'r:Senior', shift: 'd', n: 13 }, min: { a: 's5', shift: 'n', n: 5 }, week: { a: 's4', n: 4 }, free: { a: '*', day: '5', n: 2 }, role: { shift: 'd', role: 'Senior', n: 1 } };
for (const k in sp) t('condition ' + k, async () => { const c = pharm(), ms = {}; c.special = [{ id: 'c1', type: k, must: true, ...sp[k] }]; if (k === 'pair') c.special.push({ id: 'c2', type: 'day', a: 's1', day: '5', must: false }); const q = await month(c, '2027-01', ms); assert.deepEqual(same(k, c, '2027-01', ms, q.A), []); });
t('trainee follows mentor', async () => { const c = pharm(), ms = {}; c.staff.push({ id: 's9', name: 'Trainee', role: 'Trainee', nights: false, hours: 96 }); c.special = [{ id: 'c', type: 'with', a: 's9', b: 's0', must: true }]; const q = await month(c, '2027-01', ms); assert.deepEqual(same('with', c, '2027-01', ms, q.A), []); assert(q.A.stats[9].hours > 70, 'trainee works'); });
t('holiday cover, fixed shifts and leave', async () => { const c = pharm(), ms = { '2027-01': { days: { 20: { d: 1, n: 2 } }, fix: { s4: { 12: 'n' }, s0: { 3: 'd' } }, leave: { s5: [1, 2, 3] } } }; const q = await month(c, '2027-01', ms); assert.deepEqual(same('holiday', c, '2027-01', ms, q.A), []); assert.equal(ms['2027-01'].x.s4[11], 'n'); assert.equal(ms['2027-01'].x.s0[2], 'd'); });
t('sick for three days: small repair, past untouched', async () => { for (let run = 0; run < 6; run++) { const c = pharm(), ms = {}, y = '2027-01'; const q = await month(c, y, ms); const s = q.X.findIndex(r => q.P.S[r[R.H + 14]]?.night), id = c.staff[s].id, old = JSON.parse(JSON.stringify(ms[y].x)); ms[y].leave = { [id]: [15, 16, 17] };
  const f = await R.repair(c, y, ms, q.X, 15, FAST); ms[y].x = R.pack(f.P, f.X); const broken = same('sick', c, y, ms, f.A); if (broken.length) { const P = R.prep(c, y, ms, { anchor: q.X, from: 15 }); P.anchor = null; for (let k = 0; k < 4; k++) { const z = R.audit(P, (await R.solve(P, { ms: 3000, tries: 1 })).X).list.filter(v => v.must).length; assert(z >= f.A.list.filter(v => v.must).length, 'a better repair existed: ' + broken); } console.log('      no full answer exists for this one'); } for (const k in old) for (let d = 0; d < 14; d++) assert.equal(old[k][d], ms[y].x[k][d]); assert(f.changes.length <= 30, 'moved ' + f.changes.length); console.log('     moved', f.changes.length, 'cells'); } });
t('cover finder is right about each offer', async () => { const c = pharm(), ms = {}, y = '2027-01', q = await month(c, y, ms); const s = q.X.findIndex(r => q.P.S[r[R.H + 11]]?.id === 'd'), o = R.cover(q.P, q.X, s, 11); assert(o.list.length); for (const z of o.list) { const Y = q.X.map(r => r.slice()); Y[s][R.H + 11] = 0; Y[z.t][R.H + 11] = z.k; const m2 = { [y]: { ...ms[y], x: R.pack(q.P, Y) } }, j = judge(c, y, m2).filter(v => v.startsWith('s' + z.t + ' ')); assert.equal(j.length > 0, z.must > 0, JSON.stringify([z, j])); } });
t('impossible nights: warned first, then a fix that works', async () => { const c = pharm(); c.rules.nightMax.v = 4; const P = R.prep(c, '2027-01', {}); assert(R.check(P).some(w => w.stop)); const a = await R.advise(c, '2027-01', {}, { ms: 700 }); const best = a.list.find(q => !q.left && !q.person); assert(best, JSON.stringify(a)); const ms = {}, c2 = R.loosen(c, best.fix), q = await month(c2, '2027-01', ms); assert.deepEqual(same('advise', c2, '2027-01', ms, q.A), []); console.log('     ', a.list.map(q => q.text + ' -> ' + q.left).join(' | ')); });
t('extra nights last month mean fewer next month', async () => { const c = pharm(), ms = {}; await month(c, '2027-01', ms); ms['2027-01'].fair.s2.n = 2; ms['2027-01'].fair.s3.n = -2; const P = R.prep(c, '2027-02', ms); assert(P.nshare[2] < P.nshare[3] - 3); });
t('old saved data still opens', async () => { const c = pharm(); delete c.weekend; delete c.focus; c.staff.forEach(s => delete s.role); c.special = [{ id: 'a', type: 'pair', a: 's0', b: 's1', day: '', shift: '', must: true }]; const ms = {}, q = await month(c, '2027-01', ms); delete ms['2027-01'].fair; assert.deepEqual(same('old', c, '2027-01', ms, q.A), []); R.prep(c, '2027-02', ms); });
t('random teams: audit and judge always agree', async () => { const rnd = n => Math.random() * n | 0; let clean = 0; for (let i = 0; i < 14; i++) { const n = 5 + rnd(14), c = pharm(), ms = {}; c.staff = team(n, k => ({ nights: k > n * .2, role: k % 3 ? '' : 'Senior', hours: rnd(5) ? '' : 90 })); c.hours = 150 + rnd(50); c.cover.d = on(Math.max(1, n / 3 | 0), 5, 0); c.special = Object.keys(sp).filter(() => !rnd(3)).map((k, j) => ({ id: 'c' + j, type: k, must: !!rnd(3), ...sp[k] })); for (const k in c.rules) c.rules[k].must = !!rnd(4); for (const y of ['2027-04', '2027-05']) { ms[y] = { leave: { s1: [2, 3], s3: [30] } }; const q = await month(c, y, ms, { ms: 250, tries: 1 }); if (!same('random ' + JSON.stringify(c.special), c, y, ms, q.A).length) clean++; } } console.log('      fully clean:', clean, 'of 28'); });
(async () => { let bad = 0; for (const [n, f] of tests) { const a = Date.now(); try { await f(); console.log('ok  ', n, Date.now() - a + 'ms'); } catch (e) { bad++; console.log('FAIL', n, '\n     ', e.message.slice(0, 700)); } } console.log(tests.length - bad + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0); })();
