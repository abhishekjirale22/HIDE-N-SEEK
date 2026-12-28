// HIDE N SEEK - the authority. One Sim is one match: it owns every position, freeze, rescue, coin and result.
// It runs on the host's device; if that device leaves, another one carries on. Clients only send intentions.
(() => {
  const IW = globalThis.IW, R = IW.RULES, T = R.TICK, sec = s => Math.round(s * T);
  const LEN = { vote: 11, load: 4, wheel: 10, ready: 3.6, hide: R.HIDE_SECONDS, play: R.MATCH_SECONDS, results: 14 };
  const int = (v, lo, hi, d = 0) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.trunc(v))) : d;

  // how often, and how roughly (metres), a noise leads a searching bot toward a hider. This sets how often finders win.
  const NOSE = IW.NOSE = [0.03, 0.95, 18]; // first mode (shared between its finders), second mode, metres

  class Sim {
    // o: mode 'public'|'private', code, onCoins(uid, amount, reason), wait (seconds to look for real players)
    constructor(o) {
      Object.assign(this, { mode: o.mode, code: o.code || '', id: o.id || o.code || 'm' + Math.random().toString(36).slice(2, 9), onCoins: o.onCoins, rnd: o.rnd || Math.random });
      this.ep = 1; this.mv = 1; this.t = 0; this.ps = []; this.owner = null; this.map = null; this.gm = 0; this.first = -1; this.opt = []; this.hunters = []; this.first = -1; this.res = null; this.ev = []; this.evN = 0; this.rd = null;
      this.round = 0; this.wait = sec(o.wait ?? 6); this.botT = 0; this.over = false; this.fast = o.fast;
      if (this.mode === 'private') this.map = IW.MAPS[0].id;
      this.phase = this.mode === 'private' ? 'room' : 'queue'; this.until = this.t + sec(60);
    }
    dirty() { this.mv++; }
    event(k, a = 0, b = 0) { this.ev.push([++this.evN, k, a, b]); if (this.ev.length > 10) this.ev.shift(); }
    enter(ph) { this.phase = ph; this.until = this.t + sec((LEN[ph] || 0) * (this.fast && ph !== 'play' && ph !== 'hide' ? 0.05 : 1)); this.dirty(); }
    humans() { return this.ps.filter(p => p.uid && !p.gone); }

    body(name, lvl, cos, uid) {
      return { uid, name, lvl, cos, bot: !uid, x: 0, y: 0, z: 0, vy: 0, yaw: 0, stam: 100, tired: false, air: false, frozen: false, held: true, shield: 0, cd: 0, q: [], ack: 0, budget: 0, act: null, coins: 0, fr: 0, at: -1, out: false, stun: 0, low: false, gone: false, vote: -1, ai: null };
    }
    makeBot() {
      const used = new Set(this.ps.map(p => p.name)); const pool = IW.BOT_NAMES.filter(n => !used.has(n)), name = pool[this.rnd() * pool.length | 0] || 'Player' + (this.rnd() * 900 | 0);
      const cos = [this.rnd() * 6 | 0]; for (const [cat] of IW.CATS) { const l = IW.ITEMS.filter(i => i && i.cat === cat), rare = cat === 'fx' ? 0.12 : cat === 'trail' ? 0.25 : cat === 'glasses' ? 0.35 : 0.65; cos.push(this.rnd() < rare ? l[this.rnd() * this.rnd() * l.length | 0].id : 0); }
      return this.body(name, 1 + (this.rnd() * this.rnd() * 14 | 0), cos, null);
    }
    // returns true when the player is in the match
    join(uid, info = {}) {
      const old = this.ps.find(p => p.uid === uid);
      if (old) { if (old.gone && !old.dropped) { old.gone = false; old.bot = false; old.ai = null; old.q = []; old.ack = 0; this.dirty(); } return !old.dropped; }
      if (this.phase !== 'queue' && this.phase !== 'room') return false;
      if (this.ps.length >= R.PLAYERS) { const b = this.ps.findIndex(p => !p.uid); if (b < 0) return false; this.ps.splice(b, 1); }
      let name = IW.cleanName(info.n) || 'Player'; if (this.ps.some(p => p.name === name)) name = [...name].slice(0, 11).join('') + ' ' + (2 + this.ps.length);
      this.ps.push(this.body(name, int(info.l, 1, 999, 1), IW.cleanCos(info.c), uid));
      if (!this.owner) this.owner = uid; this.dirty(); return true;
    }
    leave(uid) {
      const i = this.ps.findIndex(p => p.uid === uid), p = this.ps[i]; if (!p || p.gone) return;
      if (this.phase === 'queue' || this.phase === 'room') this.ps.splice(i, 1);
      else if (this.mode === 'public') { p.gone = true; p.bot = true; p.ai = null; }   // a bot takes over; the player may come back
      else { p.gone = true; }
      if (this.owner === uid) this.owner = this.humans()[0]?.uid || null;
      this.dirty();
    }
    // everything a client may say. Nothing here is trusted: it is intent, clamped and checked.
    msg(uid, m) {
      const p = this.ps.find(q => q.uid === uid); if (!p || p.gone || !m) return;
      if (Array.isArray(m.i) && m.i.length > 1 && m.i.length < 20) {
        const last = int(m.i[0], 0, 1e9), n = m.i.length - 1;
        for (let k = 0; k < n; k++) { const s = last - n + 1 + k; if (s > p.ack && (!p.q.length || s > p.q[p.q.length - 1][0])) p.q.push([s, int(m.i[k + 1], 0, 16383)]); }
        if (p.q.length > 24) p.q.splice(0, p.q.length - 24);
      }
      if (Number.isFinite(m.a)) { if (p.act === null) p.act = m.a; else if (m.a > p.act) { p.act = m.a; this.act(p); } }
      if (this.phase === 'vote' && Number.isInteger(m.v) && m.v >= 0 && m.v < 3 && m.v !== p.vote) { p.vote = m.v; this.dirty(); }
      if (this.phase === 'room' && uid === this.owner && m.h) {
        if (m.h.map !== this.map && (m.h.map === 'random' || IW.MAPS.some(q => q.id === m.h.map))) { this.map = m.h.map; this.dirty(); }
        if (m.h.go === this.round + 1 && this.ps.length >= R.MIN_PRIVATE) this.start();
      }
      if (this.phase === 'room' && m.j) { const c = IW.cleanCos(m.j.c); if (c.join() !== p.cos.join()) { p.cos = c; this.dirty(); } }
    }

    /* ----- flow ----- */
    start() { // private match: the host already chose the map
      if (this.map === 'random') this.map = IW.MAPS[this.rnd() * IW.MAPS.length | 0].id;
      this.round++; this.enter('load');
    }
    pickHunters() { // one finder, and one of the two modes, both at random
      const live = this.ps.map((p, i) => i).filter(i => !this.ps[i].gone || this.ps[i].bot); this.first = live[this.rnd() * live.length | 0]; this.hunters = [this.first]; this.gm = this.rnd() < 0.5 ? 0 : 1;
      this.enter('wheel');
    }
    spawn() {
      const w = this.w = IW.world(this.map), nav = w.nav(), J = w.jail; w.setGate(false); const near = []; for (let i = 0; i < nav.N; i++) { const d = Math.hypot(nav.X[i] - J.x, nav.Z[i] - J.z); if (d > 9 && d < 24 && nav.Y[i] < 1 && w.clear(nav.X[i], nav.Z[i], nav.Y[i], 0.7)) near.push(i); }
      const spots = []; this.ps.forEach((p, i) => { // the finder starts locked in the room, hiders outside around it
        let x = J.x, z = J.z, y = 0; if (i !== this.first) { let pick = near[0]; for (let k = 0; k < 50; k++) { const n = near[this.rnd() * near.length | 0]; if (spots.every(s => Math.hypot(nav.X[s] - nav.X[n], nav.Z[s] - nav.Z[n]) > 4 - k * 0.07)) { pick = n; break; } } spots.push(pick); x = nav.X[pick]; z = nav.Z[pick]; y = nav.Y[pick]; }
        Object.assign(p, { x, y, z, vy: 0, yaw: i === this.first ? (J.s > 0 ? 0 : Math.PI) : Math.atan2(x - J.x, z - J.z), stam: 100, tired: false, air: false, low: false, frozen: false, held: true, shield: 0, cd: 0, placed: true, coins: 0, fr: 0, at: -1, out: false, stun: 0, ai: null }); });
      this.enter('ready');
    }
    pay(p, n, why) { p.coins += n; if (p.uid && !p.gone && this.onCoins) this.onCoins(p.uid, n, why); }
    isHunter(p) { return this.hunters.includes(this.ps.indexOf(p)); }
    hiders() { return this.ps.filter((p, i) => !this.hunters.includes(i) && !p.out && !(p.gone && !p.bot)); }

    act(p) { // CATCH
      if (this.phase !== 'play' || !this.isHunter(p) || p.held || p.cd > this.t) return; let best = null, bd = R.REACH;
      for (const q of this.ps) { if (q === p || q.out || this.isHunter(q) || (q.gone && !q.bot)) continue; const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd && Math.abs(q.y - p.y) < 2 && (d < 1 || this.w.sees(p, q))) { bd = d; best = q; } }
      if (!best) return; const b = this.ps.indexOf(best); p.fr++; p.cd = this.t + sec(R.CATCH_COOLDOWN); best.at = Math.round((this.t - this.began) / T); this.pay(p, R.CATCH_COINS, 'catch'); this.event('catch', this.ps.indexOf(p), b); best.low = false;
      if (this.gm === 0) { this.hunters.push(b); best.held = true; best.stun = this.t + sec(R.JOIN_WAIT); best.ai = null; best.stam = 100; this.dirty(); } else { best.out = true; best.held = true; }
      if (!this.hiders().length) this.finish('finders');
    }
    finish(win) {
      if (this.phase !== 'play' && this.phase !== 'hide') return; const c = [];
      this.ps.forEach((p, i) => { const f = this.hunters.includes(i), bonus = win === 'finders' ? (i === this.first ? R.FINDER_WIN : f ? R.JOINED_WIN : 0) : (!f && !p.out ? R.HIDER_WIN : 0); if (bonus && !(p.gone && !p.bot)) this.pay(p, bonus, 'win'); p.held = true; c.push([p.coins, p.fr, p.at]); });
      this.res = { w: win, c, free: this.hiders().length, left: Math.max(0, Math.ceil((this.until - this.t) / T)) }; this.event('end'); this.enter('results');
    }

    tick() {
      this.t++; const P = this.phase, left = this.until - this.t;
      if (P === 'queue') {
        if (!this.humans().length) { this.over = true; return; }
        this.wait--; // look for real people first, then fill the empty places
        if (this.wait <= 0 && this.ps.length < R.PLAYERS && this.t >= this.botT) { this.ps.push(this.makeBot()); this.botT = this.t + (this.fast ? 1 : 9 + this.rnd() * 32 | 0); this.dirty(); if (this.ps.length === R.PLAYERS) this.full = this.t + sec(this.fast ? 0.1 : 1.4); }
        if (this.ps.length === R.PLAYERS && this.t > (this.full || (this.full = this.t + sec(1.4)))) {
          const pool = IW.MAPS.map(m => m.id); this.opt = []; while (this.opt.length < 3) this.opt.push(pool.splice(this.rnd() * pool.length | 0, 1)[0]);
          for (const p of this.ps) if (!p.uid) p.vt = this.t + sec(1 + this.rnd() * 7);
          this.enter('vote');
        }
        return;
      }
      if (P === 'room') { if (!this.humans().length) this.over = true; return; }
      if (P === 'vote') {
        for (const p of this.ps) if (p.vt && this.t >= p.vt) { p.vt = 0; p.vote = this.rnd() * 3 | 0; this.dirty(); }
        if (left <= 0) { const n = [0, 1, 2].map(i => this.ps.filter(p => p.vote === i).length), top = Math.max(...n), ties = [0, 1, 2].filter(i => n[i] === top); this.map = this.opt[ties[this.rnd() * ties.length | 0]]; this.enter('load'); }
        return;
      }
      if (!this.humans().length) { this.empty = (this.empty || 0) + 1; if (this.empty > sec(30)) { this.over = true; return; } } else this.empty = 0;
      if (P === 'load') { if (left === sec(LEN.load) - 2) IW.world(this.map).nav(); if (left <= 0) this.pickHunters(); return; }
      if (P === 'wheel') { if (left <= 0) this.spawn(); return; }
      if (P === 'results') { if (left <= 0) this.after(); return; }
      if (P === 'ready' && left <= 0) { this.enter('hide'); this.event('hide'); for (const p of this.ps) p.held = false; }
      if (P === 'hide' && left <= 0) { this.enter('play'); this.began = this.t; this.w.setGate(true); this.event('go'); }
      if (this.phase === 'play' || this.phase === 'hide') { for (const p of this.ps) if (p.stun && this.t >= p.stun) { p.stun = 0; p.held = false; }
        const fs = this.hunters.map(i => this.ps[i]).filter(p => !(p.gone && !p.bot));
        if (!fs.length) this.finish('hiders'); else if (!this.hiders().length) this.finish('finders'); else if (this.phase === 'play' && this.t >= this.until) this.finish('hiders');
      }
      for (const p of this.ps) {
        if (p.gone && !p.bot) continue; const h = this.isHunter(p);
        if (p.bot) { const v = !p.out && (this.phase === 'play' || (this.phase === 'hide' && !h)) ? this.think(p, h) : 0; IW.step(p, v, this.w); }
        else { // spend at most one input per tick on average, so a fast client gains nothing
          p.budget = Math.min(9, p.budget + 1); let n = 0;
          while (p.q.length && p.budget >= 1 && n < (p.q.length > 4 ? 2 : 1)) { const [s, v] = p.q.shift(); p.ack = s; p.budget--; n++; IW.step(p, v, this.w); }
        }
      }
    }
    after() {
      if (this.mode === 'public') { this.over = true; return; }
      this.ps = this.ps.filter(p => !p.gone); this.hunters = []; this.first = -1; this.res = null; for (const p of this.ps) p.held = true; this.enter('room');
    }

    /* ----- bots ----- */
    // places worth hiding in or searching: bushes, hay and wardrobes, plus corners of the map
    spots() { const w = this.w; if (w.spotList) return w.spotList; const nav = w.nav(), L = []; for (const h of w.hides) { const n = nav.at(h[0], h[1], h[3]); if (n >= 0 && Math.hypot(nav.X[n] - h[0], nav.Z[n] - h[1]) < 1.3 && Math.abs(nav.Y[n] - h[3]) < 1) L.push({ n, hide: 1 }); } const r = IW.rng(7); for (let k = 0; k < 900 && L.length < w.hides.length + 70; k++) { const n = r() * nav.N | 0; if (nav.E[n].length <= 8) L.push({ n, hide: 0 }); } return w.spotList = L; }
    think(p, finder) {
      if (p.held) return 0; const t = this.t, w = this.w, nav = w.nav(), rnd = this.rnd, S = this.spots();
      const a = p.ai || (p.ai = { path: null, k: 0, next: t + rnd() * 20, skill: rnd(), bold: rnd(), mood: '', px: p.x, pz: p.z, still: 0, target: -1, goal: -1, press: 0, wob: rnd() * 9, seen: new Map(), been: new Set(), stay: 0, look: 0 });
      const dist = q => Math.hypot(q.x - p.x, q.z - p.z) + Math.abs(q.y - p.y) * 1.5, J = w.jail;
      const spotted = (q, far) => { const d = dist(q); if (d > far) return false; const front = (q.x - p.x) * Math.sin(p.yaw) + (q.z - p.z) * Math.cos(p.yaw) > d * 0.25; if (d > 3 && !front) return false; if (w.hidden(q) && d > (q.moving ? 9 : 3.2)) return false; return w.sees(p, q); };
      if (finder) { // press CATCH with a human delay
        const near = this.ps.some(q => q !== p && !q.out && !this.isHunter(q) && !(q.gone && !q.bot) && Math.hypot(q.x - p.x, q.z - p.z) < R.REACH_SHOWN && Math.abs(q.y - p.y) < 1.8);
        if (near) { if (!a.press) a.press = t + sec(0.15 + rnd() * 0.35); else if (t >= a.press) { a.press = 0; this.act(p); } } else a.press = 0;
      }
      if (t >= a.next) {
        a.next = t + sec(0.45) + rnd() * 9; const here = nav.at(p.x, p.z, p.y); let goal = -1, cost = null;
        if (finder) {
          let best = null, bs = 1e9; this.ps.forEach((q, i) => { if (q.out || this.isHunter(q) || (q.gone && !q.bot)) return; if (spotted(q, 15 + a.skill * 8)) a.seen.set(i, t); if (t - (a.seen.get(i) ?? -999) > sec(2.4)) return; const d = dist(q) - (i === a.target ? 5 : 0); if (d < bs) { bs = d; best = q; a.tgt = i; } });
          if (best) { a.mood = 'chase'; a.target = a.tgt; goal = nav.at(best.x + Math.sin(best.yaw) * (best.moving ? 2 : 0), best.z + Math.cos(best.yaw) * (best.moving ? 2 : 0), best.y); }
          else { a.target = -1; if (a.mood !== 'search' || !a.path || a.k >= a.path.length) { // check hiding places nearby, sometimes led by a noise
              a.mood = 'search'; const H = this.hiders(), noisy = H.length && rnd() < NOSE[this.gm] / (this.gm ? 1 : this.hunters.length ** 1.3) ? H[rnd() * H.length | 0] : null, cx = noisy ? noisy.x + (rnd() - 0.5) * NOSE[2] : p.x, cz = noisy ? noisy.z + (rnd() - 0.5) * NOSE[2] : p.z; let bd = 1e9; for (let k = 0; k < 26; k++) { const i = rnd() * S.length | 0, s = S[i]; if (a.been.has(i)) continue; const d = Math.hypot(nav.X[s.n] - cx, nav.Z[s.n] - cz) * (s.hide ? 0.7 : 1) + (k === 0 ? 4 : 0); if (d < bd) { bd = d; goal = s.n; a.pick = i; } } if (a.pick >= 0) { a.been.add(a.pick); if (a.been.size > S.length * 0.6) a.been.clear(); } } else goal = a.goal; }
        } else {
          let threat = null, td = 1e9; for (const i of this.hunters) { const f = this.ps[i]; if (this.phase === 'hide' || f.held) continue; const d = dist(f); if (d < td && d < 14 && w.sees(p, f)) { td = d; threat = f; } }
          const found = threat && (td < 2.2 + a.bold * 2.5 || (td < 8 && !w.hidden(p) && (p.x - threat.x) * Math.sin(threat.yaw) + (p.z - threat.z) * Math.cos(threat.yaw) > td * 0.6));
          if (found && a.mood !== 'flee') { if (!a.saw) { a.saw = t + sec(0.25 + rnd() * 0.7); } else if (t >= a.saw) { a.mood = 'flee'; a.calm = 0; a.saw = 0; } } else if (!found) a.saw = 0;
          if (a.mood === 'flee') { // break the line of sight, then hide somewhere new
            if (!threat) { if (!a.calm) a.calm = t + sec(2.5); else if (t > a.calm) { a.mood = ''; a.path = null; } } else a.calm = 0;
            const f = threat || this.ps[this.hunters[0]]; let bs = -1e9; for (let k = 0; k < 14; k++) { const g = rnd() * 6.28, r = 10 + rnd() * 16, n = nav.at(p.x + Math.sin(g) * r, p.z + Math.cos(g) * r, p.y); if (n < 0) continue; const x = nav.X[n], z = nav.Z[n]; let s = Math.min(30, Math.hypot(x - f.x, z - f.z)) - ((x - p.x) * (f.x - p.x) + (z - p.z) * (f.z - p.z)) / (Math.hypot(x - p.x, z - p.z) * Math.hypot(f.x - p.x, f.z - p.z) + 0.01) * 9; if (!w.sees({ x, y: nav.Y[n], z }, f)) s += 7; if (n === a.goal) s += 5; if (s > bs) { bs = s; goal = n; } }
            cost = n => { const d = Math.hypot(nav.X[n] - f.x, nav.Z[n] - f.z); return d < 7 ? (7 - d) * 0.9 : 0; };
          } else if (a.mood !== 'hide' || (this.phase === 'play' && a.stay && t > a.stay && !threat)) { // choose a hiding place that nobody else took
            a.mood = 'hide'; let bs = -1e9; const left = this.phase === 'hide' ? (this.until - t) / T : 14; for (let k = 0; k < 30; k++) { const s = S[rnd() * S.length | 0], x = nav.X[s.n], z = nav.Z[s.n], d = Math.hypot(x - p.x, z - p.z), dj = Math.hypot(x - J.x, z - J.z); if (dj < 12 || d > left * 5) continue; let v = (s.hide ? 14 : 0) + Math.min(45, dj) * (0.2 + a.skill * 0.35) + rnd() * 22; for (const q of this.ps) if (q !== p && !this.isHunter(q) && Math.hypot(q.x - x, q.z - z) < 4) v -= 25; if (v > bs) { bs = v; goal = s.n; } }
            a.stay = this.phase === 'play' ? t + sec(50 + rnd() * 120) : a.bold > 0.55 ? this.until + sec(25 + rnd() * 90) : 0;
          } else goal = a.goal;
        }
        if (goal >= 0 && (goal !== a.goal || !a.path || cost)) { const path = nav.path(here, goal, cost); if (path) { a.path = path; a.k = Math.min(1, path.length - 1); a.goal = goal; } else a.goal = -1; }
      }
      let v = 0; const N = a.path; if (N) {
        while (a.k < N.length && Math.hypot(nav.X[N[a.k]] - p.x, nav.Z[N[a.k]] - p.z) < (a.k === N.length - 1 ? 0.35 : 0.55) && Math.abs(nav.Y[N[a.k]] - p.y) < 1.3) a.k++;
        if (a.k < N.length) {
          if (!p.air && (t + (a.wob * 10 | 0)) % 4 === 0) for (let j = Math.min(N.length - 1, a.k + 5); j > a.k; j--) if (nav.straight(p.x, p.z, p.y, N[j])) { a.k = j; break; }
          const n = N[a.k], dx = nav.X[n] - p.x, dz = nav.Z[n] - p.z; a.dir = Math.atan2(dx, dz) + (a.mood === 'search' ? Math.sin(t / 19 + a.wob) * 0.12 : 0); const c = a.mood === 'chase' ? this.ps[a.target] : null; if (c && Math.hypot(c.x - p.x, c.z - p.z) < 3.5 && Math.abs(c.y - p.y) < 0.6 && w.sees(p, c)) a.dir = Math.atan2(c.x - p.x, c.z - p.z);
          const run = a.mood === 'flee' ? p.stam > (1 - a.skill) * 45 : a.mood === 'chase' ? true : a.mood === 'search' ? p.stam > 55 : this.phase === 'hide' ? p.stam > 30 : false; v = IW.pack(a.dir, 1, nav.Y[n] - p.y > 0.5 && Math.hypot(dx, dz) < 1.7 && !p.air, run);
        } else if (!finder && a.mood === 'hide') v = 8192; // sit still and low
      }
      if (v & 1792 && t % 18 === 0) { if (Math.hypot(p.x - a.px, p.z - a.pz) < 0.5) { if (++a.still > 1) { a.path = null; a.goal = -1; if (a.mood === 'hide') a.mood = ''; if (a.mood === 'search') a.mood = 'lost'; a.next = t; a.still = 0; } v |= 2048; } else a.still = 0; a.px = p.x; a.pz = p.z; }
      return v;
    }

    /* ----- what everyone sees ----- */
    meta() {
      return { v: this.mv, ep: this.ep, id: this.id, mo: this.mode, cd: this.code, ph: this.phase, ow: this.owner, map: this.map, opt: this.opt, vt: this.phase === 'vote' ? this.ps.map(p => p.vote) : 0, hu: this.phase === 'queue' || this.phase === 'room' || this.phase === 'load' || this.phase === 'vote' ? [] : this.hunters, rn: this.round, gm: this.gm, f1: this.first, res: this.res, rd: this.rd,
        r: this.ps.map(p => [p.uid || 0, p.name, p.lvl, p.cos.join('.'), p.gone ? 1 : 0]) };
    }
    snap() {
      const s = { t: this.t, l: Math.max(0, this.until - this.t), w: this.phase === 'queue' ? Math.max(0, this.wait) : 0, e: this.ev, p: [], c: this.ps.map(p => p.coins), a: {} };
      if (this.phase === 'ready' || this.phase === 'hide' || this.phase === 'play' || this.phase === 'results') this.ps.forEach((p, i) => {
        const f = (p.frozen ? 1 : 0) | (p.moving && !p.frozen && !p.held ? 2 : 0) | (p.run ? 4 : 0) | (p.air ? 8 : 0) | (p.stun ? 16 : 0) | (p.gone && !p.bot ? 32 : 0) | (p.tired ? 64 : 0) | (p.held ? 128 : 0) | (p.out ? 256 : 0) | (p.low ? 512 : 0);
        s.p.push(Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100), Math.round((p.yaw % 6.2832 + 6.2832) % 6.2832 * 40), f);
        if (p.uid && !p.gone) s.a[i] = [p.ack, Math.round(p.vy * 100), Math.round(p.stam)];
      });
      return s;
    }
    // carry on a match from what the last host showed everyone (used when the host's device disappears)
    static restore(m, s, uid, o) {
      const g = new Sim({ mode: m.mo, code: m.cd, id: m.id, ...o }); Object.assign(g, { ep: m.ep + 1, mv: m.v + 1, t: s.t, until: s.t + s.l, phase: m.ph, map: m.map, opt: m.opt || [], hunters: [...(m.hu || [])], res: m.res, gm: m.gm ? 1 : 0, first: m.f1, began: s.t + s.l - sec(R.MATCH_SECONDS), round: m.rn, owner: uid, wait: s.w || 0, ev: s.e.map(e => [...e]), evN: s.e.length ? s.e[s.e.length - 1][0] : 0 });
      g.ps = m.r.map((r, i) => { const p = g.body(IW.cleanName(r[1]) || 'Player', r[2], IW.cleanCos(String(r[3]).split('.').map(Number)), r[0] || null); p.vote = m.vt ? m.vt[i] : -1; p.gone = !!r[4]; if (p.gone && m.mo === 'public') p.bot = true; p.coins = s.c[i] || 0;  const q = s.p.slice(i * 5, i * 5 + 5); if (q.length === 5) { const f = q[4]; Object.assign(p, { x: q[0] / 100, y: q[1] / 100, z: q[2] / 100, yaw: q[3] / 40, frozen: !!(f & 1), air: !!(f & 8), held: !!(f & 128), out: !!(f & 256), placed: true }); if (f & 16) p.stun = s.t + sec(1.5); } const a = s.a[i]; if (a) { p.ack = a[0]; p.stam = a[2]; } return p; });
      if (g.phase === 'wheel' && !g.hunters.length) g.phase = 'load';
      if (g.map && g.map !== 'random' && ['ready', 'hide', 'play', 'results'].includes(g.phase)) { g.w = IW.world(g.map); g.w.setGate(g.phase === 'play' || g.phase === 'results'); }
      return g;
    }
  }
  IW.Sim = Sim; IW.LEN = LEN;
})();
