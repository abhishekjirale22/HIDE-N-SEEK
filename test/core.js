// Checks maps (reachability, borders) and plays full bot matches. Run: npm test
const path = require('path'); for (const f of ['data', 'world', 'sim']) require(path.join(__dirname, '../public', f + '.js'));
const IW = globalThis.IW; let bad = 0; const fail = m => { bad++; console.log('  FAIL', m); };
for (const M of IW.MAPS) {
  const t0 = Date.now(), w = IW.world(M.id), nav = w.nav(); console.log(M.name, 'colliders', w.cols.length, 'walkable points', nav.N, 'locations', w.locs.length, (Date.now() - t0) + 'ms');
  const hub = nav.at(w.locs[0].x, w.locs[0].z, w.locs[0].y);
  for (const l of w.locs) { const n = nav.at(l.x, l.z, l.y); const d = n < 0 ? 99 : Math.hypot(nav.X[n] - l.x, nav.Z[n] - l.z) + Math.abs(nav.Y[n] - l.y); if (d > 2.5) fail(`${l.name}: nearest walkable point is ${d.toFixed(1)} m away`); else if (!nav.path(hub, n) || !nav.path(n, hub)) fail(`${l.name}: no way in or out`); }
  // one-way traps
  const rev = Array.from({ length: nav.N }, () => []); nav.E.forEach((e, i) => { for (let k = 0; k < e.length; k += 2) rev[e[k]].push(i); });
  const seen = new Uint8Array(nav.N), q = [hub]; seen[hub] = 1; while (q.length) for (const i of rev[q.pop()]) if (!seen[i]) { seen[i] = 1; q.push(i); }
  const trap = nav.N - seen.reduce((a, b) => a + b, 0); if (trap) { const i = seen.indexOf(0); fail(`${trap} trap points, e.g. ${nav.X[i]},${nav.Y[i].toFixed(1)},${nav.Z[i]}`); }
  let mx = 0, my = 0; for (let i = 0; i < nav.N; i++) { mx = Math.max(mx, Math.abs(nav.X[i]), Math.abs(nav.Z[i])); my = Math.max(my, nav.Y[i]); }
  // random jumping sprinters must stay inside
  const rnd = IW.rng(5); let out = 0, sunk = 0;
  for (let k = 0; k < 60; k++) { const i = rnd() * nav.N | 0, p = { x: nav.X[i], y: nav.Y[i], z: nav.Z[i], vy: 0, stam: 100 }; let dir = rnd() * 6.28; for (let t = 0; t < 1500; t++) { if (rnd() < 0.02) dir = rnd() * 6.28; p.stam = 100; IW.step(p, IW.pack(dir, 1, rnd() < 0.3, 1), w); if (Math.abs(p.x) > w.half || Math.abs(p.z) > w.half) out++; if (p.y < -0.01 || p.y > 20) sunk++; } }
  if (out || sunk) fail(`escaped ${out}, bad height ${sunk}`); console.log('  highest walkable', my.toFixed(1), 'furthest', mx, 'of', w.half);
}

// hiding places can be entered, and the finder's room is sealed until the search
for (const M of IW.MAPS) { const w = IW.world(M.id), nav = w.nav(); let no = 0; for (const h of w.hides) { const n = nav.at(h[0], h[1], h[3]); if (n < 0 || Math.hypot(nav.X[n] - h[0], nav.Z[n] - h[1]) > 1.05 || Math.abs(nav.Y[n] - h[3]) > 0.6) no++; }
  w.setGate(false); const rnd = IW.rng(3); let esc = 0, ent = 0; for (let k = 0; k < 40; k++) { const p = { x: w.jail.x, y: 0, z: w.jail.z, vy: 0, stam: 100 }; let d = 0; for (let t = 0; t < 1800; t++) { if (rnd() < 0.05) d = rnd() * 6.28; p.stam = 100; IW.step(p, IW.pack(d, 1, rnd() < 0.3, 1, rnd() < 0.2), w); } if (Math.hypot(p.x - w.jail.x, p.z - w.jail.z) > 6) esc++; const q = { x: w.jail.x, y: 0, z: w.jail.z + w.jail.s * 8, vy: 0, stam: 100 }; for (let t = 0; t < 120; t++) IW.step(q, IW.pack(Math.atan2(w.jail.x - q.x, w.jail.z - q.z), 1, t % 9 === 0, 1), w); if (Math.hypot(q.x - w.jail.x, q.z - w.jail.z) < 3.9) ent++; }
  w.setGate(true); const p = { x: w.jail.x, y: 0, z: w.jail.z, vy: 0, stam: 100 }; for (let t = 0; t < 60; t++) IW.step(p, IW.pack(w.jail.s > 0 ? 0 : Math.PI, 1, 0, 1), w); const outOk = Math.abs(p.z - w.jail.z) > 6; console.log(M.name, 'hiding places', w.hides.length, 'blocked', no, 'escaped', esc, 'entered', ent, 'opens', outOk); if (no || esc || ent || !outOk) fail('room or hiding places'); }
if (process.env.NOSE) process.env.NOSE.split(',').forEach((v, i) => IW.NOSE[i] = +v);
const N = +process.argv[2] || 3; let H = [0, 0], G = [0, 0];
for (const M of IW.MAPS) { let line = M.id; for (let g = 0; g < N * 2; g++) { const s = new IW.Sim({ mode: 'public', fast: true, wait: 0, rnd: IW.rng(g * 31 + 5) }); s.join('me', { n: 'T' }); s.ps[0].bot = true; let k = 0, moved = 0; while (s.phase !== 'results' && k++ < 12000) { if (s.phase === 'load') s.map = M.id; s.tick(); if (s.phase === 'ready') s.gm = g % 2; if (s.phase === 'hide') { const f = s.ps[s.first]; if (Math.hypot(f.x - s.w.jail.x, f.z - s.w.jail.z) > 6) moved = 1; } if (s.phase === 'play' && s.t === s.began + 1) s.hid = s.hiders().filter(p => s.w.hidden(p)).length; }
    if (s.phase !== 'results' || moved || s.ps.length !== 10) fail('match'); if (s.gm === 1 && s.hunters.length !== 1) fail('mode 2 finders'); s.ps.forEach((p, i) => { const f = s.hunters.includes(i), want = p.fr * 10 + (s.res.w === 'finders' ? (i === s.first ? 100 : f ? 40 : 0) : !f && !p.out ? 60 : 0); if (p.coins !== want) fail('coins'); }); G[s.gm]++; H[s.gm] += s.res.w === 'finders'; line += ` ${s.gm ? 'out' : 'join'}:${s.res.w === 'finders' ? 'F' + s.res.left : 'H' + s.res.free}(${s.hid})`; } console.log(line); }
console.log('finder wins: join', H[0] + '/' + G[0], 'out', H[1] + '/' + G[1]);
{ const s = new IW.Sim({ mode: 'private', code: 'ABC234', fast: true }); s.join('a', { n: 'A' }); s.msg('a', { h: { map: 'desert', go: 1 } }); if (s.phase !== 'room') fail('started alone'); s.join('b', { n: 'B' }); s.msg('a', { h: { map: 'desert', go: 1 } }); for (let i = 0; i < 300 && s.phase !== 'hide'; i++) s.tick(); if (s.phase !== 'hide' || s.ps.some(p => p.bot)) fail('private'); const r = IW.Sim.restore(s.meta(), s.snap(), 'b'); for (let i = 0; i < 1900; i++) r.tick(); if (r.phase !== 'play') fail('restore ' + r.phase); }
console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
