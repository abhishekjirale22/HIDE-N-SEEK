// HIDE N SEEK - map layouts, collision, movement and navigation. Shared by browser and server.
(() => {
  const IW = globalThis.IW, R = IW.RULES;
  const RAD = 0.4, TALL = 1.7, STEP = 0.46, CELL = 4, GRAV = 21, JUMP = 7.5, DT = 1 / R.TICK;
  IW.BODY = { RAD, TALL, STEP };

  /* ---------- map builder: every call records something to draw and/or something solid ---------- */
  class Builder {
    constructor(half, seed, cap) { this.cap = cap; this.hides = []; this.half = half; this.cols = []; this.vis = []; this.locs = []; this.rnd = IW.rng(seed); this.keep = []; }
    solid(x, z, w, d, y0, y1, extra) { this.cols.push({ x, z, hx: w / 2, hz: d / 2, y0, y1, ...extra }); return this; }
    // o: y, snow, ghost (no collision), hide (no drawing), mat: solid|lit|ice
    box(x, z, w, d, h, color, o = {}) {
      const y = o.y || 0;
      if (!o.ghost) this.solid(x, z, w, d, y, y + h);
      if (!o.hide) {
        this.vis.push({ t: 'box', x, y: y + h / 2, z, w, h, d, c: color, mat: o.mat, ry: o.ry, rx: o.rx, rz: o.rz });
        
      }
      return this;
    }
    cyl(x, z, r, h, color, o = {}) {
      const y = o.y || 0;
      if (!o.ghost) this.cols.push({ x, z, hx: r, hz: r, y0: y, y1: y + h, r });
      this.vis.push({ t: 'cyl', x, y: y + h / 2, z, r, r2: o.r2 ?? r, h, c: color, n: o.n || 14, mat: o.mat, rx: o.rx, rz: o.rz });
      return this;
    }
    ball(x, y, z, r, color, o = {}) { this.vis.push({ t: 'ball', x, y, z, r, c: color, sx: o.sx, sy: o.sy, sz: o.sz, mat: o.mat, n: o.n }); return this; }
    cone(x, y, z, r, h, color, o = {}) { this.vis.push({ t: 'cyl', x, y: y + h / 2, z, r, r2: 0.02, h, c: color, n: o.n || 8, mat: o.mat, rx: o.rx, rz: o.rz }); return this; }
    // ramp rises from y0 to y1 toward dir ('n' = -z, 's' = +z, 'e' = +x, 'w' = -x)
    ramp(x, z, w, d, y0, y1, dir, color) {
      this.cols.push({ x, z, hx: w / 2, hz: d / 2, y0: 0, y1, ramp: dir, r0: y0, r1: y1 });
      this.vis.push({ t: 'ramp', x, z, w, d, y0, y1, dir, c: color });
      return this;
    }
    // straight wall along an axis with door gaps; doors are offsets from the wall's middle
    wall(x1, z1, x2, z2, h, color, o = {}) {
      const alongX = Math.abs(x2 - x1) > Math.abs(z2 - z1), th = o.th || 0.34, y = o.y || 0, gap = o.gap || 2.6, dh = o.dh || 2.8;
      const a = alongX ? Math.min(x1, x2) : Math.min(z1, z2), b = alongX ? Math.max(x1, x2) : Math.max(z1, z2), mid = (a + b) / 2;
      const doors = (o.doors || []).map(q => mid + q).sort((p, q) => p - q);
      const put = (s, e, yy, hh, win) => {
        if (e - s < 0.02) return;
        const c = (s + e) / 2, len = e - s, px = alongX ? c : x1, pz = alongX ? z1 : c;
        this.box(px, pz, alongX ? len : th, alongX ? th : len, hh, color, { y: yy });
        if (win && o.win && len > 2.4) {
          const n = Math.max(1, Math.floor(len / 3.4));
          for (let i = 0; i < n; i++) {
            const q = s + len * (i + 0.5) / n, lit = this.rnd() < (o.lit ?? 0.55);
            for (let fy = y + 1.35; fy + 1.2 < y + h; fy += 3.6) {
              this.box(alongX ? q : px, alongX ? pz : q, alongX ? 1.5 : th + 0.16, alongX ? th + 0.16 : 1.5, 1.35, '#f4f8fb', { y: fy - 0.08, ghost: 1 });
              this.box(alongX ? q : px, alongX ? pz : q, alongX ? 1.22 : th + 0.22, alongX ? th + 0.22 : 1.22, 1.1, lit ? '#ffd98a' : '#7fb4d4', { y: fy + 0.04, ghost: 1, mat: lit ? 'lit' : 0 });
            }
          }
        }
      };
      let s = a;
      for (const q of doors) { put(s, q - gap / 2, y, h, 1); if (h > dh) put(q - gap / 2, q + gap / 2, y + dh, h - dh); s = q + gap / 2; }
      put(s, b, y, h, 1);
      return this;
    }
    // doors: {n:[offsets], s:[], e:[], w:[]}
    house(x, z, w, d, h, color, o = {}) {
      const D = o.doors || {}, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, k = { win: o.win ?? 1, lit: o.lit, y: o.y };
      this.wall(x0, z0, x1, z0, h, color, { ...k, doors: D.n }).wall(x0, z1, x1, z1, h, color, { ...k, doors: D.s });
      this.wall(x0, z0, x0, z1, h, color, { ...k, doors: D.w }).wall(x1, z0, x1, z1, h, color, { ...k, doors: D.e });
      if (!o.y) this.vis.push({ t: 'box', x, y: 0.03, z, w: w - 0.3, h: 0.05, d: d - 0.3, c: o.floor || '#c79a6b' });
      const top = (o.y || 0) + h;
      this.box(x, z, w + 0.7, d + 0.7, 0.3, o.roofColor || this.cap || '#d9b27c', { y: top });
      if (o.gable) {
        this.vis.push({ t: 'gable', x, y: top + 0.36, z, w: w + 1, d: d + 1, h: o.gable, c: this.cap || '#c98a4a' });
        this.solid(x, z, w * 0.5, d * 0.9, top, top + o.gable * 0.8);
      }
      this.keep.push([x, z, w / 2 + 1.6, d / 2 + 1.6]);
      return this;
    }
    // covered passage, axis 'x' or 'z'
    tunnel(x, z, len, w, axis, color, o = {}) {
      const h = o.h || 2.9, X = axis === 'x', t = 0.5;
      const A = X ? [x - len / 2, z - w / 2 - t / 2, x + len / 2, z - w / 2 - t / 2] : [x - w / 2 - t / 2, z - len / 2, x - w / 2 - t / 2, z + len / 2];
      const B = X ? [x - len / 2, z + w / 2 + t / 2, x + len / 2, z + w / 2 + t / 2] : [x + w / 2 + t / 2, z - len / 2, x + w / 2 + t / 2, z + len / 2];
      this.wall(...A, h, color, { doors: o.a, th: t, dh: 2.6 }).wall(...B, h, color, { doors: o.b, th: t, dh: 2.6 });
      this.box(x, z, X ? len : w + 2 * t, X ? w + 2 * t : len, 0.45, color, { y: h });
      const n = Math.floor(len / 6);
      for (let i = 0; i < n; i++) { const q = (i + 0.5) / n * len - len / 2; this.box(X ? x + q : x, X ? z : z + q, 0.5, 0.5, 0.12, o.lamp || '#ffe2a0', { y: h - 0.12, ghost: 1, mat: 'lit' }); }
      this.keep.push([x, z, (X ? len : w) / 2 + 2.5, (X ? w : len) / 2 + 2.5]);
      return this;
    }
    // the closed room where the finder counts; dir is the side of its gate
    jail(x, z, dir, color, roof) {
      const w = 9, d = 9, h = 3.5, D = { [dir]: [0] }; this.house(x, z, w, d, h, color, { doors: D, win: 0, floor: '#8a6a4a', roofColor: roof }); const s = dir === 's' ? 1 : -1, gz = z + s * d / 2;
      this.gate = { x, z: gz, w: 2.7, d: 0.5, h: 2.9 }; this.cols.push({ x, z: gz, hx: 1.45, hz: 0.28, y0: 0, y1: 2.95, gate: 1 }); this.box(x, z, 1.6, 1.6, 0.12, '#ffe2a0', { y: h - 0.14, ghost: 1, mat: 'lit' }); this.jailAt = { x, z, s }; this.keep.push([x, gz + s * 3, 3, 3]); return this.loc('Finder room', x, z, 0, 4.6);
    }
    tree(x, z, s = 1, c) { this.cyl(x, z, 0.38 * s, 2.6 * s, '#8d5c36', { n: 8, mat: 'leaf' }); const g = c || ['#5aa845', '#6db54c', '#4c9a44'][this.rnd() * 3 | 0]; for (const [a, y, b, r] of [[0, 3.5, 0, 1.7], [1, 3, 0.4, 1.15], [-0.9, 3.1, -0.5, 1.2], [0.1, 4.5, -0.2, 1.15]]) this.ball(x + a * s, y * s, z + b * s, r * s, g, { n: 1, mat: 'leaf' }); return this; }
    jungleTree(x, z, s = 1) { this.cyl(x, z, 0.6 * s, 6 * s, '#7a5a36', { n: 8, r2: 0.42 * s, mat: 'leaf' }); const g = ['#3f8f45', '#4fa04a', '#35803f'][this.rnd() * 3 | 0]; for (const [a, y, b, r] of [[0, 6.6, 0, 2.6], [1.7, 5.8, 0.6, 1.7], [-1.5, 6, -0.9, 1.8], [0.2, 5.7, 1.7, 1.6]]) this.ball(x + a * s, y * s, z + b * s, r * s, g, { n: 1, sy: 0.7, mat: 'leaf' }); return this; }
    palm(x, z) { this.cyl(x, z, 0.3, 5, '#a8743f', { n: 7, r2: 0.2, mat: 'leaf' }); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; this.vis.push({ t: 'ball', x: x + Math.cos(a) * 1.3, y: 5, z: z + Math.sin(a) * 1.3, r: 1.4, c: i % 2 ? '#4f9e46' : '#66b04c', n: 1, sx: 0.35 + Math.abs(Math.cos(a)) * 0.65, sy: 0.22, sz: 0.35 + Math.abs(Math.sin(a)) * 0.65, mat: 'leaf' }); } return this; }
    // hiding places you walk into: bushes, hay and wardrobes
    bush(x, z, s = 1, c) { const g = c || ['#4f9e46', '#5fae4a', '#458f45'][this.rnd() * 3 | 0]; for (const [a, y, b, r] of [[0, 0.8, 0, 1.15], [0.8, 0.6, 0.3, 0.85], [-0.8, 0.6, -0.2, 0.9], [0.1, 0.6, -0.8, 0.85], [-0.1, 0.55, 0.8, 0.8]]) this.ball(x + a * s, y * s, z + b * s, r * s, g, { n: 1, mat: 'leaf' }); this.hides.push([x, z, 1.1 * s, 0]); this.keep.push([x, z, 1.2, 1.2]); return this; }
    hay(x, z, y = 0, A = '#e0b84a', B = '#d1a63c', C = '#eac85e') { this.ball(x, y + 0.7, z, 1.5, A, { n: 1, sy: 0.95, mat: 'leaf' }).ball(x + 0.7, y + 0.5, z + 0.5, 1, B, { n: 1, mat: 'leaf' }).ball(x - 0.6, y + 0.5, z + 0.6, 1, C, { n: 1, mat: 'leaf' }); this.hides.push([x, z, 1.1, y]); this.keep.push([x, z, 1.4, 1.4]); return this; }
    closet(x, z, dir, y = 0) { x = Math.round(x); z = Math.round(z); const c = '#9a6338', t = 0.14, q = 0.82, h = 2.3; const side = (k, a, b, w, d) => { if (k !== dir) this.box(x + a, z + b, w, d, h, c, { y }); }; side('n', 0, -q, q * 2, t); side('s', 0, q, q * 2, t); side('w', -q, 0, t, q * 2); side('e', q, 0, t, q * 2); this.box(x, z, q * 2 + 0.2, q * 2 + 0.2, 0.14, '#7a4d2e', { y: y + h }); this.hides.push([x, z, 0.6, y]); this.keep.push([x, z, 1.4, 1.4]); return this; }
    hedge(x, z, w, d) { this.box(x, z, w, d, 1.7, '#4f8f3f'); this.box(x, z, w + 0.12, d + 0.12, 0.25, '#67a94c', { y: 1.5, ghost: 1 }); return this; }
    well(x, z) { this.cyl(x, z, 1.2, 1, '#a9a08c', { n: 14 }).cyl(x, z, 1, 0.06, '#3f86a8', { y: 0.98, ghost: 1 }); this.box(x - 1.1, z, 0.2, 0.2, 2.6, '#8d5c36', { ghost: 1 }).box(x + 1.1, z, 0.2, 0.2, 2.6, '#8d5c36', { ghost: 1 }); this.vis.push({ t: 'gable', x, y: 2.5, z, w: 3, d: 2.4, h: 1, c: '#c9603f' }); return this; }
    pot(x, z) { this.cols.push({ x, z, hx: 0.5, hz: 0.5, y0: 0, y1: 1.1, r: 0.5 }); this.ball(x, 0.55, z, 0.6, '#c46a3c', { n: 3 }).cyl(x, z, 0.3, 0.3, '#a8542c', { y: 0.95, ghost: 1 }); return this; }
    pile(x, z) { this.box(x, z, 2.4, 1.3, 1.1, '#c58a4d').box(x + 0.3, z, 1.2, 1.2, 1.1, '#d9a05c', { y: 1.1 }); return this; }
    path(x, z, w, d) { this.vis.push({ t: 'box', x, y: 0.015, z, w, h: 0.03, d, c: '#d8c08c' }); return this; }
    furnish(x, z, w, d, i) { const a = i % 2 ? 1 : -1; this.closet(x + a * (w / 2 - 1.5), z - d / 2 + 1.5, 's').closet(x - a * (w / 2 - 1.5), z + d / 2 - 1.5, 'n'); this.box(x - a * (w / 2 - 1.6), z - d / 2 + 2, 2, 2.6, 0.75, ['#5d86c4', '#d8443d', '#7fae9a', '#e7a5b8'][i % 4]).box(x + a * (w / 2 - 1.9), z + d / 2 - 1.4, 2.4, 1.3, 0.95, '#8d5c36'); return this; }
    rock(x, z, s = 1, c = '#8296ab') { this.cols.push({ x, z, hx: s * 0.9, hz: s * 0.9, y0: 0, y1: s * 1.15, r: s * 0.9 }); this.ball(x, s * 0.35, z, s, c, { n: 1, sy: 0.85 }); return this; }
    crate(x, z, s = 1.1, y = 0) { this.box(x, z, s, s, s, '#c58a4d', { y }); this.box(x, z, s + 0.06, s + 0.06, 0.14, '#8d5c2c', { y: y + s * 0.42, ghost: 1 }); return this; }
    barrel(x, z, c = '#e0603d') { this.cyl(x, z, 0.5, 1.15, c, { n: 12, snow: 1 }); this.cyl(x, z, 0.53, 0.1, '#ffffff', { y: 0.5, ghost: 1, n: 12 }); return this; }
    lamp(x, z) { this.cyl(x, z, 0.12, 3.8, '#33475c', { n: 7 }); this.ball(x, 4, z, 0.34, '#ffe6a3', { mat: 'lit' }); this; return this; }
    bench(x, z, alongZ) { this.box(x, z, alongZ ? 0.6 : 2, alongZ ? 2 : 0.6, 0.5, '#a9693f', { snow: 1 }); return this; }
    car(x, z, c, alongZ) {
      const w = alongZ ? 1.9 : 4, d = alongZ ? 4 : 1.9;
      this.box(x, z, w, d, 0.75, c, { y: 0.32, hide: 0 }); this.solid(x, z, w, d, 0, 1.05);
      this.box(x, z, alongZ ? 1.6 : 2.1, alongZ ? 2.1 : 1.6, 0.62, '#bfe2f5', { y: 1.07, snow: 1 });
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.vis.push({ t: 'cyl', x: x + a * w * (alongZ ? 0.46 : 0.3), y: 0.36, z: z + b * d * (alongZ ? 0.3 : 0.46), r: 0.36, r2: 0.36, h: 0.3, c: '#26303c', n: 10, [alongZ ? 'rz' : 'rx']: Math.PI / 2 });
      return this;
    }
    tent(x, z, c) { this.vis.push({ t: 'gable', x, y: 0.02, z, w: 3.4, d: 4, h: 2.6, c }); this.solid(x, z, 2, 3.8, 0, 1.9); this.keep.push([x, z, 2.6, 3]); return this; }
    loc(name, x, z, y = 0, r = 9) { this.locs.push({ name, x, z, y, r }); return this; }
    free(x, z, r) {
      if (Math.abs(x) > this.half - 2.5 || Math.abs(z) > this.half - 2.5) return false;
      for (const k of this.keep) if (Math.abs(x - k[0]) < k[2] + r && Math.abs(z - k[1]) < k[3] + r) return false;
      for (const c of this.cols) if (Math.abs(x - c.x) < c.hx + r + 1.1 && Math.abs(z - c.z) < c.hz + r + 1.1) return false;
      return true;
    }
    scatter(n, r, fn) { for (let i = 0, k = 0; i < n * 14 && k < n; i++) { const x = (this.rnd() * 2 - 1) * this.half, z = (this.rnd() * 2 - 1) * this.half; if (this.free(x, z, r)) { fn(x, z, k++); } } return this; }
    // solid border: drawn as cliffs, with an invisible wall 60 m high in front of them
    edge(rock, tip) {
      const H = this.half;
      for (const [x, z, w, d] of [[0, -H - 1, H * 2 + 6, 2], [0, H + 1, H * 2 + 6, 2], [-H - 1, 0, 2, H * 2 + 6], [H + 1, 0, 2, H * 2 + 6]]) this.solid(x, z, w, d, -5, 60, { edge: 1 });
      for (let s = 0; s < 4; s++) for (let q = -H - 3; q <= H + 3; q += 4.4) {
        const o = H + 2.9 + this.rnd() * 1.3, r = 3 + this.rnd() * 1.1, h = 5 + this.rnd() * 5.5, x = s < 2 ? q : s === 2 ? -o : o, z = s < 2 ? (s ? o : -o) : q;
        this.vis.push({ t: 'cyl', x, y: h / 2 - 0.2, z, r, r2: r * 0.55, h, c: rock, n: 6 });
        this.vis.push({ t: 'cyl', x, y: h + 0.35, z, r: r * 0.68, r2: r * 0.2, h: 1.2, c: tip, n: 6 });
      }
      return this;
    }
  }

  /* ---------- the five maps. Each is about 116 m across and has one closed room where the finder waits ---------- */
  const PAL = {
    village: { sky: ['#3f9be0', '#e2f3d8'], fog: '#cfe8d6', sun: '#fff0c4', amb: '#b7dcf5', ground: '#8fcb62', dir: [0.5, 0.8, 0.4], air: '#fff7c9' },
    jungle: { sky: ['#2b8f8a', '#d8efb0'], fog: '#a9cfa0', sun: '#fff3b8', amb: '#9fd6b8', ground: '#5fa04a', dir: [0.35, 0.85, 0.4], air: '#e9ffb0' },
    mansion: { sky: ['#e07a5f', '#ffe0a6'], fog: '#f0c9a4', sun: '#ffd29a', amb: '#d9b9d6', ground: '#86b259', dir: [-0.55, 0.6, 0.45], air: '#ffe9bd' },
    harbour: { sky: ['#2f86c9', '#cfeaf6'], fog: '#bcdcea', sun: '#fff6de', amb: '#a9d1ea', ground: '#b9b7ad', dir: [0.55, 0.75, 0.35], air: '#ffffff' },
    desert: { sky: ['#3fa3d8', '#ffe3a8'], fog: '#f3d9a4', sun: '#fff0c0', amb: '#f2d7b0', ground: '#edcb86', dir: [0.45, 0.8, -0.4], air: '#fff0c8' }
  };

  const LAYOUT = {
    village() {
      const m = new Builder(58, 11, '#c9603f'); m.jail(0, 0, 's', '#e9d9b8', '#7a4d2e'); m.cyl(0, 0, 0.9, 3.2, '#f3e6c8', { y: 3.9, n: 12 }).cone(0, 7.1, 0, 1.5, 2, '#c9603f', { n: 12 }); m.loc('Village square', 0, 9);
      m.path(0, 9, 100, 5).path(0, 0, 5, 100).path(-34, 0, 4, 90).path(34, 0, 4, 90);
      const C = [[-20, -14, 13, 11, '#f2c98e', 's', 'e'], [-20, 21, 13, 11, '#f0a98c', 'n', 'e'], [20, -14, 13, 11, '#a9cfe0', 's', 'w'], [20, 21, 13, 11, '#f5dd9a', 'n', 'w'], [-46, -12, 12, 12, '#c7dba0', 'e', 's'], [-46, 14, 12, 12, '#e7b5c4', 'e', 'n'], [47, -4, 12, 12, '#f2c98e', 'w', 's'], [-46, 40, 13, 11, '#a9cfe0', 'e', 'n'], [-14, 44, 14, 11, '#f0a98c', 'n', 'w']];
      C.forEach(([x, z, w, d, c, a, b], i) => { const h = i % 3 === 2 ? 3.4 : 3.6; m.house(x, z, w, d, h, c, { doors: { [a]: [0], [b]: [i % 2 ? 2 : -2] }, gable: 3, lit: 0.4 }); m.furnish(x, z, w, d, i); m.loc(['Baker cottage', 'Rose cottage', 'Blue cottage', 'Lemon cottage', 'Potter cottage', 'Pink cottage', 'Miller cottage', 'Lake cottage', 'Tailor cottage'][i], x, z + 1, 0, 6); });
      // church with a side chapel and bell tower room
      m.house(4, -44, 26, 14, 6, '#efe6d2', { doors: { s: [-6, 7], w: [0], n: [4] }, gable: 4.5, floor: '#b98d6a' }); m.wall(10, -51, 10, -37, 6, '#fbf5e6', { doors: [3] }); for (let i = 0; i < 4; i++) for (const z of [-47, -41]) m.box(-6 + i * 3.4, z, 1, 3.4, 0.95, '#8d5c36'); m.closet(15, -49, 's').box(13.4, -40, 3, 1.2, 1.1, '#8d5c36').loc('Church', 0, -44, 0, 9).loc('Bell room', 13, -45, 0, 5);
      // barn with hay loft
      m.house(40, -40, 22, 18, 6.4, '#b8483a', { doors: { s: [-5, 5], w: [0], n: [-6] }, gable: 4, floor: '#c9a45c', lit: 0.2 }); m.box(45.5, -40, 10, 17, 0.25, '#8d5c36', { y: 3.1 }).ramp(36.6, -46.4, 8, 3, 0, 3.35, 'e', '#a8743f').hay(33, -36).hay(36, -40).hay(48, -45, 3.35).hay(48, -36, 3.35).hay(48, -36).hay(44, -46).box(44, -38, 2, 2, 1, '#d9a83d').box(43, -36, 2, 2, 1, '#d9a83d', { y: 3.35 }).loc('Hay barn', 38, -39, 0, 9).loc('Hay loft', 45, -40, 3.35, 6);
      // windmill, pond, orchard, graveyard hedge
      m.house(46, 22, 9, 9, 7, '#f7efdc', { doors: { w: [0], n: [0] }, gable: 3, lit: 0.4 }); m.closet(49, 25, 'n').box(43.4, 25, 1.4, 2, 1, '#8d5c36'); for (const r of [0.4, 1.97]) m.vis.push({ t: 'box', x: 41, y: 8.2, z: 22, w: 0.2, h: 10, d: 1.1, c: '#ffffff', rx: r }); m.loc('Windmill', 45.5, 21.5, 0, 6);
      m.vis.push({ t: 'cyl', x: 32, y: 0.04, z: 43, r: 9, r2: 9, h: 0.06, c: '#e6d6a0', n: 26 }, { t: 'cyl', x: 32, y: 0.07, z: 43, r: 8.2, r2: 8.2, h: 0.06, c: '#5fb9e6', n: 26, mat: 'ice' }); m.keep.push([32, 43, 8, 8]); m.rock(31, 42, 1.3).rock(35, 46, 0.9).loc('Duck pond', 32, 47, 0, 9);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) m.tree(-50 + i * 6.4, -48 + j * 6.4, 1, i + j & 1 ? '#5aa845' : '#77b94a'); m.keep.push([-40, -42, 12, 9]); m.bush(-46, -45).bush(-40, -38).bush(-34, -45).loc('Orchard', -40, -42, 0, 11);
      m.tunnel(4, 31, 24, 3.4, 'x', '#a9a08c', { a: [0], b: [-5] }).crate(-3, 30, 1).loc('Stone passage', 4, 31, 0, 8);
      for (const [x, z, w, d] of [[-30, 33, 9, 1.3], [-30, -28, 1.3, 9], [28, 5, 9, 1.3], [12, -26, 9, 1.3], [-10, -28, 9, 1.3], [38, 10, 1.3, 9]]) m.hedge(x, z, w, d);
      m.well(10, 12).lamp(6, 7).lamp(-6, 7).lamp(-31, 9).lamp(31, 6).bench(-9, 12).bench(9, -8).car(30, -24, '#4aa3d8', 1).car(-28, 0, '#f0b63a', 1);
      return m.scatter(26, 1, (x, z) => m.tree(x, z, 0.9 + m.rnd() * 0.4)).scatter(38, 1, (x, z) => m.bush(x, z)).scatter(16, 0.7, (x, z, k) => k % 3 ? m.crate(x, z) : m.barrel(x, z)).scatter(8, 1, (x, z) => m.hay(x, z)).edge('#6f9a5c', '#8fc46c');
    },

    jungle() {
      const m = new Builder(58, 29, '#7f9a62'), S = '#a7a27f', S2 = '#bdb58c', T = '#8fae62'; m.jail(0, 30, 's', '#a58f63', '#5c4a2a');
      const slab = (x0, x1, z0, z1, y0, y1, c) => { m.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y1 - y0, c, { y: y0 }); m.vis.push({ t: 'box', x: (x0 + x1) / 2, y: y1 - 0.1, z: (z0 + z1) / 2, w: x1 - x0 + 0.25, h: 0.22, d: z1 - z0 + 0.25, c: T }); };
      // temple: hollow base with crossing halls, two more steps above
      slab(-18, -3, -30, -15, 0, 3.4, S); slab(3, 18, -30, -15, 0, 3.4, S); slab(-18, -3, -11, 4, 0, 3.4, S); slab(3, 18, -11, 4, 0, 3.4, S); slab(-18, 18, -15, -11, 2.9, 3.4, S); slab(-3, 3, -30, -15, 2.9, 3.4, S); slab(-3, 3, -11, 4, 2.9, 3.4, S);
      slab(-11, 11, -23, -3, 3.4, 6.6, S2); slab(-5, 5, -17, -9, 6.6, 9.6, S);
      m.ramp(-12, 8.4, 4, 8.8, 0, 3.4, 'n', S2).ramp(12, 8.4, 4, 8.8, 0, 3.4, 'n', S2).ramp(-22.4, -22, 8.8, 4, 0, 3.4, 'e', S2).ramp(-14.2, -13, 6.4, 3.4, 3.4, 6.6, 'e', S).ramp(0, 0, 3.4, 6, 3.4, 6.6, 'n', S).ramp(7.8, -13, 5.6, 3, 6.6, 9.6, 'w', S2); m.keep.push([0, -12, 20, 20], [-22, -22, 6, 4]);
      for (const [x, z] of [[-1.6, -13], [1.6, -5], [-10, -13], [10, -13], [0, -22]]) m.box(x, z, 0.4, 0.4, 0.14, '#ffd98a', { y: 2.76, ghost: 1, mat: 'lit' });
      m.box(-15, 1, 2, 2, 1.8, S2, { y: 3.4 }).box(15, -27, 2, 2, 1.8, S2, { y: 3.4 }).box(15, 0, 2, 5, 1.6, S2, { y: 3.4 }).box(-14, -27, 5, 1.4, 1.7, S2, { y: 3.4 }).box(-8, -20, 2, 2, 1.7, S, { y: 6.6 }).box(8, -5, 2, 2, 1.7, S, { y: 6.6 }).box(-3.4, -15, 1, 1, 2.2, S2, { y: 9.6 }).box(3.4, -15, 1, 1, 2.2, S2, { y: 9.6 });
      m.loc('Temple halls', 0, -13, 0, 9).loc('Temple steps', -14, -6, 3.4, 8).loc('Upper temple', -8, -10, 6.6, 7).loc('Sun altar', 0, -12, 9.6, 6);
      // river with stepping stones, treehouse, caves
      m.vis.push({ t: 'box', x: 30, y: 0.04, z: 0, w: 7, h: 0.06, d: 116, c: '#4fb0c9', mat: 'ice' }); for (let i = -5; i <= 5; i++) m.box(30 + (i % 2) * 1.2, i * 10.5, 2.2, 2.2, 0.35, S); m.keep.push([30, 0, 3, 58]); m.loc('River', 30, 16, 0, 7).loc('Lower river', 30, -34, 0, 7);
      m.box(44, -36, 11, 11, 0.35, '#8d5c36', { y: 3.6 }); for (const [a, b] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) m.box(44 + a, -36 + b, 0.6, 0.6, 6.4, '#6b4426'); m.box(44, -36, 12, 12, 0.3, '#7aa04a', { y: 6.5 }).box(44, -41.2, 10, 0.25, 1, '#6b4426', { y: 3.95 }).box(49.2, -36, 0.25, 10, 1, '#6b4426', { y: 3.95 }).ramp(44, -26, 3, 9, 0, 3.95, 'n', '#a8743f').closet(48, -39, 'w', 3.95).crate(41, -39, 1.1, 3.95).keep.push([44, -33, 7, 13]); m.loc('Treehouse', 44, -36, 3.95, 6).loc('Under the treehouse', 44, -36, 0, 6);
      m.tunnel(-44, -20, 40, 4, 'z', '#7d8468', { a: [], b: [-10, 9] }).tunnel(-35, 2.4, 14, 4, 'x', '#7d8468', { a: [2], b: [] }).crate(-45, -30, 1).loc('Long cave', -44, -20, 0, 12).loc('Cave mouth', -35, 2.4, 0, 6);
      // ruins, camp, bamboo
      for (const [x, z] of [[-34, 30], [-22, 44], [18, 44], [46, 34]]) { m.wall(x - 6, z - 5, x + 6, z - 5, 2.6, S, { doors: [2], dh: 9 }).wall(x - 6, z + 5, x + 6, z + 5, 2.6, S, { doors: [-2], dh: 9 }).wall(x - 6, z - 5, x - 6, z + 5, 2.6, S, { doors: [0], dh: 9 }).wall(x + 1, z - 5, x + 1, z + 1.5, 2.6, S2); m.box(x + 4, z + 2.6, 1.6, 1.6, 1.5, S2).bush(x - 3, z + 2).keep.push([x, z, 7, 6]); }
      m.loc('West ruins', -36, 30, 0, 7).loc('South ruins', -24, 43, 0, 7).loc('East ruins', 16, 43, 0, 7).loc('River ruins', 44, 33, 0, 7);
      m.tent(44, 8, '#e0903d').tent(50, 14, '#c9b26a').cyl(44, 15, 1, 0.35, '#6d6a5a', { n: 9 }).cone(44, 0.3, 15, 0.5, 1.3, '#ffb03d', { mat: 'lit' }).crate(48, 6, 1.1).loc('Explorer camp', 46.6, 11, 0, 7);
      for (let i = 0; i < 34; i++) { const x = -52 + m.rnd() * 14, z = 40 + m.rnd() * 14; m.cyl(x, z, 0.2, 5 + m.rnd() * 2, '#a9c95a', { n: 6 }); } m.keep.push([-45, 47, 7, 7]); m.bush(-46, 46).bush(-42, 50).loc('Bamboo grove', -45, 48, 0, 8);
      for (const [x, z] of [[-26, 12], [24, 24]]) { m.box(x, z, 2.6, 2.6, 1, S).box(x, z, 2, 2, 2.4, S2, { y: 1 }).box(x, z + 1, 1, 0.5, 0.3, S, { y: 1.9, ghost: 1 }); }
      return m.scatter(46, 1.2, (x, z) => m.jungleTree(x, z, 0.9 + m.rnd() * 0.6)).scatter(80, 1, (x, z) => m.bush(x, z, 0.9 + m.rnd() * 0.4)).scatter(18, 1, (x, z) => m.rock(x, z, 0.8 + m.rnd() * 0.8, '#8c9276')).edge('#5d7f52', '#7fae5a');
    },

    mansion() {
      const m = new Builder(58, 43, '#8a4a3c'), A = '#ead9b5', B = '#f6ecd2', X = [-36, -22, -8, 8, 22, 36], N0 = -52, N1 = -38, C1 = -33, S1 = -18;
      m.vis.push({ t: 'box', x: 0, y: 0.03, z: -35, w: 72, h: 0.05, d: 34, c: '#b07b4f' }, { t: 'box', x: 0, y: 0.06, z: -35.5, w: 71, h: 0.05, d: 3, c: '#b23a3a' });
      // ground floor: two rows of rooms along a red-carpet corridor
      m.wall(-36, N0, 36, N0, 3.6, A, { win: 1, doors: [-29, 0, 29] }).wall(-36, S1, 36, S1, 3.6, A, { win: 1, doors: [-15, 0, 15, 29] }).wall(-36, N0, -36, S1, 3.6, A, { win: 1, doors: [-0.5, 10] }).wall(36, N0, 36, S1, 3.6, A, { win: 1, doors: [-0.5, -10] });
      m.wall(-36, N1, 36, N1, 3.6, B, { doors: [-29, -15, 0, 15, 29] }).wall(-36, C1, 36, C1, 3.6, B, { doors: [-29, -15, 0, 15, 29] });
      for (const x of X.slice(1, 5)) { m.wall(x, N0, x, N1, 3.6, B, { doors: [x < 0 ? 3 : -3] }); m.wall(x, C1, x, S1, 3.6, B, { doors: [Math.abs(x) > 10 ? 3.4 : -3.4] }); }
      m.box(0, -25.4, 72.6, 15.4, 0.3, '#8a5a44', { y: 3.6 }).box(0, -35.4, 72.6, 5.4, 0.3, '#8a5a44', { y: 3.6 }).box(0, -45.2, 72.6, 14.8, 0.3, '#8a5a44', { y: 3.6 });
      const names = [['Kitchen', 'Dining room', 'Trophy hall', 'Music room', 'Laundry'], ['Library', 'Study', 'Entrance hall', 'Games room', 'Art gallery']]; for (let i = 0; i < 5; i++) { const cx = (X[i] + X[i + 1]) / 2; for (const [k, z, d] of [[0, -45, 14], [1, -25.5, 15]]) { m.loc(names[k][i], cx, z + 1, 0, 7); if (k === 1 && i === 2) continue; m.closet(Math.round(X[i] + 2), Math.round(z - d / 2 + 2), 's').box(cx + 2, z, 3, 1.8, 0.95, ['#8d5c36', '#5d86a4', '#a8743f', '#7a4d2e'][(i + k) % 4]); m.box(X[i + 1] - 1.2, z + 2.6, 1, 4, 2.1, '#7a4d2e'); } }
      for (const x of [-4.8, 4.8]) m.cyl(x, -22, 0.6, 3.6, '#ffffff');
      // upper floor over the north rooms and corridor, reached by two outside stairs and a hall stair
      const Y = 3.9; m.wall(-36, N0, 36, N0, 3.3, A, { y: Y, win: 1 }).wall(-36, C1, 36, C1, 3.3, A, { y: Y, win: 1, doors: [-24, 0, 24] }).wall(-36, N0, -36, C1, 3.3, A, { y: Y, doors: [6] }).wall(36, N0, 36, C1, 3.3, A, { y: Y, doors: [6] }); m.wall(-36, N1, 36, N1, 3.3, B, { y: Y, doors: [-29, -15, 0, 15, 29] }); for (const x of X.slice(1, 5)) m.wall(x, N0, x, N1, 3.3, B, { y: Y, doors: [x % 16 ? 3 : -3] }); m.box(0, -42.5, 73, 20, 0.35, '#8a4a3c', { y: Y + 3.3 });
      ['Blue bedroom', 'Nursery', 'Master bedroom', 'Guest room', 'Attic study'].forEach((n, i) => { const cx = (X[i] + X[i + 1]) / 2; m.loc(n, cx, -44, Y, 7).closet(Math.round(X[i] + 2), -50, 's', Y).box(cx + 2.4, -47.6, 3, 4, 0.8, ['#5d86c4', '#e7a5b8', '#b23a3a', '#7fae9a', '#c79a6b'][i], { y: Y }); }); m.loc('Upper corridor', 0, -35.5, Y, 6).loc('Roof terrace', 0, -25, Y, 9); m.box(-20, -26, 3, 1.4, 1.2, '#c9603f', { y: Y }).box(20, -24, 1.4, 5, 1.2, '#c9603f', { y: Y }).box(30, -28, 2.4, 2.4, 2, '#8a5a44', { y: Y }).box(-31, -24, 2.4, 2.4, 2, '#8a5a44', { y: Y });
      m.box(-38.2, -36.5, 4, 3.4, 0.35, '#d9c6a0', { y: 3.55 }).ramp(-38.2, -29.8, 2.8, 10, 0, Y, 'n', '#d9c6a0').box(38.2, -36.5, 4, 3.4, 0.35, '#d9c6a0', { y: 3.55 }).ramp(38.2, -29.8, 2.8, 10, 0, Y, 'n', '#d9c6a0'); m.keep.push([0, -35, 42, 20]);
      m.jail(0, 2, 's', '#d9c6a0', '#8a4a3c'); m.path(0, -9, 5, 16).path(0, 9, 90, 4).loc('Front lawn', 0, 10, 0, 8);
      // hedge maze
      const hx = -34, hz = 32, W = (a, b, e, f, doors = []) => m.wall(hx + a, hz + b, hx + e, hz + f, 2.6, '#4f8f3f', { doors, th: 0.9, dh: 9, gap: 2.9, mat: 1 }); W(-17, -16, 17, -16, [2]); W(-17, 16, 17, 16, [-9]); W(-17, -16, -17, 16, [6]); W(17, -16, 17, 16, [-7]); W(-11.5, -16, -11.5, 9); W(-6, -10, -6, 16, [5]); W(-0.5, -16, -0.5, 10, [-5]); W(5.5, -10, 5.5, 16, [4]); W(11.5, -16, 11.5, 9, [2]); W(-6, -4, -0.5, -4); W(5.5, 3, 11.5, 3); m.keep.push([hx, hz, 19, 18]); m.loc('Hedge maze', hx + 2.6, hz, 0, 13).loc('Maze corner', hx - 14, hz + 12, 0, 6);
      // greenhouse, pool house, stables, garden
      m.house(28, 26, 20, 12, 3.6, '#bfe3d6', { doors: { w: [0], n: [5], s: [-5] }, floor: '#a8926a' }); for (let i = 0; i < 4; i++) { m.box(21.5 + i * 4.4, 23, 2.6, 1.4, 0.8, '#8d5c36').bush(21.5 + i * 4.4, 29, 0.8); } m.loc('Greenhouse', 28, 26, 0, 8);
      m.house(46, 6, 14, 12, 3.6, '#c98a5a', { doors: { w: [0], s: [3] }, gable: 3 }); m.wall(46, 0, 46, 8, 2.2, '#8d5c36', { doors: [2] }).hay(50, 3).hay(42, 3).closet(51, 10, 'w').loc('Stables', 46.5, 9.8, 0, 7);
      m.vis.push({ t: 'box', x: 28, y: 0.05, z: 46, w: 18, h: 0.08, d: 10, c: '#5fc0e6', mat: 'ice' }); for (const [x, z, w, d] of [[28, 40.6, 19.6, 0.8], [28, 51.4, 19.6, 0.8]]) m.box(x, z, w, d, 0.35, '#ffffff'); m.keep.push([28, 46, 10, 6]); m.house(49, 46, 9, 10, 3.4, '#f0d9a6', { doors: { w: [0] } }).closet(52, 43, 's').box(51, 49, 2.4, 1.4, 1, '#5d86a4').loc('Swimming pool', 28, 46, 0, 9).loc('Pool house', 48, 46, 0, 5);
      m.cyl(12, 10, 2.6, 0.7, '#cfc4ac', { n: 18 }).cyl(12, 10, 0.4, 2, '#cfc4ac').cyl(12, 10, 2.3, 0.08, '#6cc6ec', { y: 0.66, ghost: 1, mat: 'ice', n: 18 }); for (const [x, z, w, d] of [[-14, -2, 9, 1.3], [14, -4, 9, 1.3], [-46, 4, 1.3, 12], [10, 26, 1.3, 14], [4, 44, 12, 1.3]]) m.hedge(x, z, w, d); m.loc('Rose garden', 6, 34, 0, 9);
      m.lamp(-5, 9).lamp(5, 9).lamp(-14, 9).lamp(30, 9).bench(8, 14).bench(-10, 14);
      return m.scatter(20, 1.2, (x, z) => m.tree(x, z, 1 + m.rnd() * 0.4, '#5e9c46')).scatter(46, 1, (x, z) => m.bush(x, z)).scatter(8, 0.7, (x, z, k) => k % 2 ? m.crate(x, z) : m.barrel(x, z, '#8d5c36')).edge('#7a8f52', '#9dbb63');
    },

    harbour() {
      const m = new Builder(58, 61, '#59616e'), K = ['#d9573b', '#2f86c0', '#efb23a', '#3f9f78', '#8d5fb0', '#e8e2d2']; m.jail(-2, 6, 's', '#cfd4d8', '#c0392b'); m.vis.push({ t: 'box', x: 0, y: 0.05, z: -47, w: 118, h: 0.08, d: 24, c: '#3f9ccc', mat: 'ice' });
      const box = (x, z, r, c, up) => { const w = r ? 2.6 : 7, d = r ? 7 : 2.6; m.box(x, z, w, d, 2.7, K[c % 6], { y: up || 0 }); for (let k = -2; k <= 2; k++) m.box(x + (r ? 0 : k * 1.5), z + (r ? k * 1.5 : 0), r ? w + 0.1 : 0.3, r ? 0.3 : d + 0.1, 2.5, K[c % 6], { y: (up || 0) + 0.08, ghost: 1 }); };
      // an open container you can walk into
      const open = (x, z, c) => { m.wall(x - 3.5, z - 1.5, x + 3.5, z - 1.5, 2.7, K[c % 6], { th: 0.16 }).wall(x - 3.5, z + 1.5, x + 3.5, z + 1.5, 2.7, K[c % 6], { th: 0.16 }).wall(x + 3.5, z - 1.5, x + 3.5, z + 1.5, 2.7, K[c % 6], { th: 0.16 }).box(x, z, 7.1, 3.2, 0.14, K[c % 6], { y: 2.7 }); m.keep.push([x, z, 4.5, 2.2]); };
      // stacks
      const G = [[14, 18, 0], [24, 18, 0], [34, 18, 1], [42, 18, 0], [52, 19, 1], [14, 25, 1], [21, 25.4, 0], [30, 26, 1], [38, 25, 0], [47, 26, 0], [17, 33, 0], [26, 34, 1], [33, 33, 0], [42, 34, 1], [50, 34, 0], [14, 41, 1], [21, 42, 0], [30, 41, 0], [38, 42, 1], [46, 41, 0], [17, 50, 0], [27, 50, 0], [36, 51, 0], [52, 49, 1]]; G.forEach(([x, z, r], i) => { box(x, z, r, i); if (i % 4 === 1) box(x, z, r, i + 2, 2.7); }); m.keep.push([33, 34, 23, 20]); m.loc('Container yard', 26, 29.6, 0, 9).loc('North stacks', 38, 21.4, 0, 8).loc('South stacks', 32, 46, 0, 9);
      open(-30, 8, 0); open(-30, 13, 2); open(-19, 10.5, 3); m.loc('Open containers', -25, 6, 0, 8);
      // warehouses
      m.house(-38, 36, 32, 26, 7, '#b9684a', { doors: { n: [-9, 8], e: [-7, 6], s: [3], w: [0] }, floor: '#a9a59a', lit: 0.6 }); for (const [x, z] of [[-48, 28], [-48, 33], [-48, 38], [-48, 43], [-38, 30], [-38, 35], [-38, 42], [-29, 30], [-29, 37], [-29, 44]]) { m.box(x, z, 5.4, 1.3, 2.8, '#c58a4d'); m.box(x, z, 5.5, 1.35, 0.16, '#59616e', { y: 1.4, ghost: 1 }); } m.box(-51.6, 36, 3.6, 25, 0.25, '#d9a83d', { y: 3.5 }).ramp(-45.6, 47.2, 8, 2.8, 0, 3.75, 'w', '#d9a83d').crate(-52, 28, 1.1, 3.75).crate(-51.4, 42, 1.1, 3.75).loc('Big warehouse', -34, 33, 0, 11).loc('Warehouse walkway', -51.6, 36, 3.75, 8);
      m.house(-40, -14, 24, 18, 5, '#5c93a8', { doors: { e: [0], s: [-6, 6], n: [4] }, gable: 3, floor: '#a9a59a' }); m.wall(-40, -23, -40, -5, 5, '#8fb7c4', { doors: [4] }).closet(-50, -21, 's').closet(-30, -21, 's').box(-46, -12, 6, 1.5, 1, '#e8e2d2').box(-46, -16, 6, 1.5, 1, '#e8e2d2').box(-33, -10, 3, 3, 1.4, '#c58a4d').box(-33, -17, 1.4, 5, 2.2, '#c58a4d').loc('Fish market', -44, -9, 0, 7).loc('Net store', -35.5, -14, 0, 6);
      // the ship: a wide deck with cabins, and a hold below
      const D = 3.6; m.wall(2, -52, 46, -52, D, '#b23a32').wall(2, -36, 46, -36, D, '#b23a32', { doors: [-14, 14] }).wall(2, -52, 2, -36, D, '#b23a32', { doors: [0] }).wall(46, -52, 46, -36, D, '#b23a32', { doors: [0] }).box(24, -44, 45, 17, 0.35, '#c79a6b', { y: D }); for (const x of [13, 24, 35]) m.wall(x, -52, x, -36, D, '#8a8f98', { doors: [x === 24 ? 3 : -3] });
      m.box(24, -52.3, 45, 0.3, 1, '#ffffff', { y: D + 0.35 }).box(24, -35.7, 45, 0.3, 1, '#ffffff', { y: D + 0.35 }).ramp(-2.2, -47.4, 8, 3, 0, D + 0.35, 'e', '#8d5c36').ramp(50.2, -40.6, 8, 3, 0, D + 0.35, 'w', '#8d5c36'); m.house(34, -44, 14, 10, 3.2, '#f4f1e6', { y: D + 0.35, doors: { w: [0], e: [2], s: [-3] } }); m.closet(38, -47, 's', D + 0.35).box(33, -45, 1.4, 3, 1, '#8d5c36', { y: D + 0.35 }).cyl(31, -44, 1.3, 4, '#d9573b', { y: D + 3.9, n: 14 }); m.crate(10, -48, 1.2, D + 0.35).crate(12, -40, 1.2, D + 0.35).crate(18, -49, 1.2, D + 0.35).box(18, -42, 4, 2, 1.3, '#2f86c0', { y: D + 0.35 }); m.crate(7, -49, 1.2).crate(18, -49, 1.2).crate(19.4, -49, 1.2).barrel(29, -38.4).crate(41, -49, 1.2).box(8, -40, 3, 2, 1.4, '#c58a4d').keep.push([24, -44, 26, 10]); m.loc('Ship deck', 14, -44, D + 0.35, 9).loc('Captain cabin', 35, -42, D + 0.35, 5).loc('Ship hold', 18, -44, 0, 6).loc('Engine room', 40, -44, 0, 6);
      // offices, pipe tunnel, crane, boats
      m.house(24, -14, 26, 14, 3.6, '#efe2c0', { doors: { s: [-8, 6], w: [0], n: [9] } }); m.wall(16, -21, 16, -7, 3.6, '#fbf5e6', { doors: [2] }).wall(28, -21, 28, -7, 3.6, '#fbf5e6', { doors: [-2] }); for (const x of [13, 22, 32]) m.box(x + 1, -16.6, 3, 1.4, 0.95, '#8d5c36').closet(x + (x === 32 ? 3 : -1), x === 13 ? -9 : -19, x === 13 ? 'n' : 's'); m.loc('Harbour office', 22, -12, 0, 6).loc('Map room', 32, -12, 0, 5).loc('Radio room', 13, -13.6, 0, 5);
      m.tunnel(-2, 53, 26, 3.4, 'x', '#6f7884', { a: [0], b: [] }).crate(4, 54, 1).loc('Pipe tunnel', -2, 53, 0, 8).tunnel(53, -10, 34, 3.4, 'z', '#6f7884', { b: [], a: [-6, 8] }).barrel(54.4, -2).loc('Dock tunnel', 53, -10, 0, 9);
      for (const [x, z] of [[-14, -26], [-6, -26], [-14, -18], [-6, -18]]) m.box(x, z, 0.9, 0.9, 9, '#efb23a'); m.box(-10, -22, 9.5, 9.5, 0.8, '#efb23a', { y: 9 }).box(-10, -30, 1.4, 24, 1.2, '#efb23a', { y: 9.8 }).keep.push([-10, -22, 6, 6]); m.loc('Crane', -10, -22, 0, 6);
      for (const [x, z, c] of [[-46, -42, '#ffffff'], [-34, -48, '#efb23a'], [-20, -42, '#2f86c0']]) { m.wall(x - 2, z - 4, x - 2, z + 4, 1.1, c, { th: 0.3 }).wall(x + 2, z - 4, x + 2, z + 4, 1.1, c, { th: 0.3, doors: [1], dh: 9 }).wall(x - 2, z - 4, x + 2, z - 4, 1.1, c, { th: 0.3 }).wall(x - 2, z + 4, x + 2, z + 4, 1.1, c, { th: 0.3 }); m.box(x, z - 2.4, 2.4, 1.4, 1.9, '#8d5c36').keep.push([x, z, 3, 5]); } m.loc('Fishing boats', -34, -41, 0, 9);
      m.car(8, -2, '#d9573b').car(38, 2, '#ffffff').car(-14, 24, '#2f86c0', 1).lamp(10, 6).lamp(-14, -6).lamp(24, 4).lamp(-16, 44).lamp(6, 30);
      return m.scatter(26, 0.7, (x, z, k) => k % 2 ? m.crate(x, z) : m.barrel(x, z, K[k % 6])).scatter(20, 1, (x, z) => m.pile(x, z)).scatter(26, 1.2, (x, z, k) => k % 2 ? m.hay(x, z, 0, '#3f9f8f', '#358a7c', '#56b3a3') : m.hay(x, z, 0, '#5b86b8', '#4c74a3', '#749cc9')).scatter(8, 1, (x, z) => m.palm(x, z)).edge('#8b98a1', '#b5bfc4');
    },

    desert() {
      const m = new Builder(58, 83, null), A = '#e3b878', B = '#d39a5c', L = '#f4dcae'; m.jail(0, 34, 'n', B, '#8d5c36');
      // fort with corner towers, wall walk and inner court
      m.wall(-24, -36, 24, -36, 5, A, { th: 1.2, doors: [0, 14], dh: 3 }).wall(-24, 8, 24, 8, 5, A, { th: 1.2, doors: [-12, 0], dh: 3 }).wall(-24, -36, -24, 8, 5, A, { th: 1.2, doors: [4], dh: 3 }).wall(24, -36, 24, 8, 5, A, { th: 1.2, doors: [-6], dh: 3 });
      for (const [x, z] of [[-24, -36], [24, -36], [-24, 8], [24, 8]]) { m.cyl(x, z, 3.4, 7, B, { n: 14 }); m.cyl(x, z, 3.7, 0.7, L, { y: 7, n: 14, ghost: 1 }); }
      for (let x = -19; x <= 19; x += 3.8) for (const z of [-36, 8]) m.box(x, z, 1.4, 1.3, 0.8, L, { y: 5, ghost: 1 });
      m.house(-13, -26, 18, 14, 3.6, L, { doors: { s: [-4, 5], e: [0] }, floor: '#c99a5c' }); m.wall(-13, -33, -13, -19, 3.6, A, { doors: [-3] }).closet(-20, -31, 's').closet(-6, -31, 's').box(-18, -23, 3, 1.4, 1, '#8d5c36').box(-9, -22, 1.4, 3, 1, '#b23a3a').loc('Barracks', -17, -25.4, 0, 6).loc('Armoury', -9, -26, 0, 5);
      m.house(13, -26, 16, 14, 3.6, L, { doors: { s: [0], w: [2], e: [-3] }, floor: '#b23a3a' }); m.box(13, -31, 3, 1.6, 1.8, '#d9a83d').closet(7, -31, 's').closet(19, -21, 'n').cyl(9, -24, 0.5, 3.6, '#ffffff').cyl(17, -28, 0.5, 3.6, '#ffffff').loc('Throne room', 13, -25, 0, 7);
      m.box(0, 4.2, 34, 6, 0.3, B, { y: 3.4 }).ramp(-19.4, -3.4, 3.2, 9.4, 0, 3.7, 's', A).ramp(19.4, -3.4, 3.2, 9.4, 0, 3.7, 's', A).box(-19.4, 4.2, 4.8, 6, 0.3, B, { y: 3.4 }).box(19.4, 4.2, 4.8, 6, 0.3, B, { y: 3.4 }); for (const x of [-15, -8, 8, 15]) m.box(x, 1.6, 0.8, 0.8, 3.4, A); m.crate(-8, 5, 1.2, 3.7).crate(10, 5, 1.2, 3.7).box(0, 5.6, 5, 1, 1.6, '#8d5c36', { y: 3.7 }).loc('Wall walk', 0, 3.6, 3.7, 9).loc('Gate arches', 4, 4, 0, 7);
      m.well(0, -9).loc('Fort court', 0, -12, 0, 8); m.box(-10, -10, 3, 3, 1.4, '#c58a4d').box(9, -8, 3, 2, 1.4, '#c58a4d').hay(-17, -12).hay(12, -14); m.keep.push([0, -14, 27, 25]);
      // bazaar
      const K = ['#d9573b', '#2f9e8f', '#efb23a', '#8d5fb0', '#2f86c0']; for (let i = 0; i < 10; i++) { const x = 34 + (i % 2) * 11, z = -44 + (i >> 1) * 9.4; m.box(x, z, 4.6, 1.5, 1.05, '#a8743f').box(x, z, 5.4, 4, 0.16, K[i % 5], { y: 2.7, ghost: 1 }).box(x, z - 1.9, 5.2, 0.12, 2.7, K[i % 5]); m.box(x - 2.4, z + 1.8, 0.14, 0.14, 2.7, '#8d5c36', { ghost: 1 }).box(x + 2.4, z + 1.8, 0.14, 0.14, 2.7, '#8d5c36', { ghost: 1 }); m.barrel(x + 3.6, z, K[(i + 1) % 5]); } m.keep.push([40, -26, 11, 22]); m.loc('Bazaar north', 39.5, -40, 0, 9).loc('Bazaar', 39.5, -22, 0, 9).loc('Bazaar south', 39.5, -8, 0, 7);
      // domed houses
      [[40, 16, L], [40, 34, A], [-42, 40, L], [-20, 44, A], [20, 46, L]].forEach(([x, z, c], i) => { m.house(x, z, 14, 12, 3.6, c, { doors: { [i < 2 ? 'w' : 'n']: [0], [i < 2 ? 's' : 'e']: [-2] }, floor: '#c99a5c', lit: 0.4 }); m.ball(x, 3.8, z, 4.2, B, { sy: 0.75, n: 3 }); m.furnish(x, z, 14, 12, i); m.loc(['Weaver house', 'Potter house', 'Spice house', 'Lamp house', 'Trader house'][i], x, z + 1, 0, 6); });
      // canyon with caves
      m.box(-49, -44, 14, 22, 6, '#c9824c').box(-49, -8, 14, 26, 6, '#c9824c').box(-49, -27, 14, 12, 0.6, '#c9824c', { y: 5.4 }).tunnel(-36, -27, 12, 4, 'x', '#c9824c', { a: [0], b: [] }).box(-53, -30, 2, 2, 1.8, B).box(-47, -23.4, 3, 1.6, 1.6, B).keep.push([-49, -26, 9, 32]); m.loc('Canyon cave', -48, -27, 0, 8).loc('Canyon passage', -36, -27, 0, 6); m.tunnel(-38, 12, 22, 3.6, 'x', '#c9824c', { a: [-4], b: [5] }).loc('Old mine', -38, 12, 0, 8);
      // oasis and tents
      m.vis.push({ t: 'cyl', x: 0, y: 0.05, z: -47, r: 8, r2: 8, h: 0.07, c: '#4fb6d6', n: 26, mat: 'ice' }); m.keep.push([0, -47, 7, 7]); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; m.palm(Math.cos(a) * 9.4, -47 + Math.sin(a) * 7.6); } m.bush(-6, -46).bush(6, -48).loc('Oasis', 0, -45, 0, 10);
      m.tent(-24, 24, '#d9573b').tent(-16, 30, '#efb23a').tent(-28, 32, '#2f9e8f').cyl(-22, 29.4, 1, 0.35, '#8c8069', { n: 9 }).cone(-22, 0.3, 29.4, 0.5, 1.3, '#ffb03d', { mat: 'lit' }).loc('Nomad camp', -20, 25.6, 0, 8).wall(24, 24, 24, 30, 2.2, A).wall(24, 30, 30, 30, 2.2, A, { doors: [0], dh: 9 }).loc('Broken wall', 27, 26, 0, 6);
      return m.scatter(20, 1.1, (x, z) => m.palm(x, z)).scatter(26, 1, (x, z) => m.rock(x, z, 0.9 + m.rnd() * 0.9, '#c9925a')).scatter(26, 1, (x, z) => m.bush(x, z, 0.85, '#a9a24e')).scatter(18, 0.7, (x, z, k) => k % 2 ? m.crate(x, z) : m.pot(x, z)).edge('#c48a54', '#e2b074');
    }
  };

  /* ---------- collision world ---------- */
  class World {
    constructor(b, id) {
      this.id = id; this.hides = b.hides; this.jail = b.jailAt; this.gate = b.gate; this.half = b.half; this.cols = b.cols; this.vis = b.vis; this.locs = b.locs; this.pal = PAL[id];
      this.n = Math.ceil((b.half * 2 + 8) / CELL); this.off = b.half + 4; this.cells = Array.from({ length: this.n * this.n }, () => []);
      for (const c of this.cols) {
        const lo = v => Math.max(0, Math.floor((v + this.off) / CELL)), hi = v => Math.min(this.n - 1, Math.floor((v + this.off) / CELL));
        for (let i = lo(c.x - c.hx - 1); i <= hi(c.x + c.hx + 1); i++) for (let j = lo(c.z - c.hz - 1); j <= hi(c.z + c.hz + 1); j++) this.cells[i * this.n + j].push(c);
      }
    }
    // the finder's gate: solid while hiders hide, gone when the search starts
    setGate(open) { for (const c of this.cols) if (c.gate) { c.y0 = open ? -99 : 0; c.y1 = open ? -98 : 2.95; } }
    hidden(p) { for (const h of this.hides) if (Math.abs(h[3] - p.y) < 1 && (h[0] - p.x) ** 2 + (h[1] - p.z) ** 2 < h[2] * h[2]) return true; return false; }
    near(x, z) { const i = Math.floor((x + this.off) / CELL), j = Math.floor((z + this.off) / CELL); return i < 0 || j < 0 || i >= this.n || j >= this.n ? [] : this.cells[i * this.n + j]; }
    top(c, x, z) {
      if (!c.ramp) return c.y1;
      let t = c.ramp === 'n' ? (c.z + c.hz - z) / (2 * c.hz) : c.ramp === 's' ? (z - c.z + c.hz) / (2 * c.hz) : c.ramp === 'e' ? (x - c.x + c.hx) / (2 * c.hx) : (c.x + c.hx - x) / (2 * c.hx);
      return c.r0 + (c.r1 - c.r0) * (t < 0 ? 0 : t > 1 ? 1 : t);
    }
    // highest standable surface not above maxY
    ground(x, z, maxY, r = 0.22) {
      let g = 0;
      for (const c of this.near(x, z)) {
        if (c.r ? (x - c.x) ** 2 + (z - c.z) ** 2 > (c.r + r) ** 2 : Math.abs(x - c.x) > c.hx + r || Math.abs(z - c.z) > c.hz + r) continue;
        const t = this.top(c, x, z); if (t <= maxY && t > g) g = t;
      }
      return g;
    }
    // is a body standing at y free of walls?
    clear(x, z, y, r = 0.36) {
      if (Math.abs(x) > this.half - r || Math.abs(z) > this.half - r) return false;
      for (const c of this.near(x, z)) {
        if (c.y0 >= y + TALL) continue;
        const px = Math.max(c.x - c.hx, Math.min(c.x + c.hx, x)), pz = Math.max(c.z - c.hz, Math.min(c.z + c.hz, z));
        if (this.top(c, px, pz) <= y + STEP) continue;
        if (c.r ? (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + r) ** 2 : (x - px) ** 2 + (z - pz) ** 2 < r * r) return false;
      }
      return true;
    }
    push(p) {
      for (let k = 0; k < 3; k++) {
        let hit = false;
        for (const c of this.near(p.x, p.z)) {
          if (c.y0 >= p.y + TALL) continue;
          const px = Math.max(c.x - c.hx, Math.min(c.x + c.hx, p.x)), pz = Math.max(c.z - c.hz, Math.min(c.z + c.hz, p.z));
          if (this.top(c, px, pz) <= p.y + STEP) continue;
          let dx, dz, need;
          if (c.r) { dx = p.x - c.x; dz = p.z - c.z; need = c.r + RAD; } else { dx = p.x - px; dz = p.z - pz; need = RAD; }
          let d2 = dx * dx + dz * dz; if (d2 >= need * need) continue;
          if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x += dx / d * (need - d); p.z += dz / d * (need - d); }
          else { // centre is inside: leave by the nearest face
            const a = [c.x + c.hx - p.x, p.x - c.x + c.hx, c.z + c.hz - p.z, p.z - c.z + c.hz], i = a.indexOf(Math.min(...a));
            if (i === 0) p.x += a[0] + RAD; else if (i === 1) p.x -= a[1] + RAD; else if (i === 2) p.z += a[2] + RAD; else p.z -= a[3] + RAD;
          }
          hit = true;
        }
        if (!hit) break;
      }
      const m = this.half - RAD; p.x = Math.max(-m, Math.min(m, p.x)); p.z = Math.max(-m, Math.min(m, p.z));
    }
    // distance to the first solid thing along a ray, or max
    ray(ox, oy, oz, dx, dy, dz, max) {
      let best = max; const seen = new Set();
      for (let t = 0; t <= max + 1; t += 1.8) {
        if (t > best + 2) break;
        const q = Math.min(t, max);
        for (const c of this.near(ox + dx * q, oz + dz * q)) {
          if (seen.has(c)) continue; seen.add(c);
          const top = c.ramp ? (c.r0 + c.r1) / 2 : c.y1; let a = 0, b = best;
          for (const [o, d, lo, hi] of [[ox, dx, c.x - c.hx, c.x + c.hx], [oy, dy, c.y0, top], [oz, dz, c.z - c.hz, c.z + c.hz]]) {
            if (Math.abs(d) < 1e-7) { if (o < lo || o > hi) { a = 1; b = 0; break; } continue; }
            let t0 = (lo - o) / d, t1 = (hi - o) / d; if (t0 > t1) [t0, t1] = [t1, t0]; if (t0 > a) a = t0; if (t1 < b) b = t1; if (a > b) break;
          }
          if (a <= b && a < best && a > 0) best = a;
        }
      }
      return best;
    }
    sees(a, b) { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6; return this.ray(a.x, a.y + 1.4, a.z, dx / d, dy / d, dz / d, d) >= d - 0.3; }
    place(p) { let best = null, bd = 1e9; for (const l of this.locs) { const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < l.r && Math.abs(l.y - p.y) < 2.2 && d / l.r < bd) { bd = d / l.r; best = l; } } return best ? best.name : ''; }

    /* walkable graph: flood from every open cell reachable from the first location, including hops onto low objects */
    nav() {
      if (this._nav) return this._nav; const shut = this.cols.find(c => c.gate).y0 === 0; this.setGate(true);
      const H = Math.floor(this.half) - 1, W = 2 * H + 1, X = [], Y = [], Z = [], E = [], ids = new Map(), q = [];
      const key = (i, j, y) => (i * W + j) * 64 + Math.round(y * 3);
      const node = (i, j, y) => { const k = key(i, j, y); let id = ids.get(k); if (id === undefined) { id = X.length; ids.set(k, id); X.push(i - H); Y.push(y); Z.push(j - H); q.push([i, j, y, id]); } return id; };
      const s = this.locs[0]; outer: for (let r = 0; r < 6; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const x = Math.round(s.x) + a, z = Math.round(s.z) + b, y = this.ground(x, z, s.y + 0.3); if (this.clear(x, z, y)) { node(x + H, z + H, y); break outer; } }
      while (q.length) {
        const [i, j, y, id] = q.pop(), out = [];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          if (!a && !b) continue; const ni = i + a, nj = j + b; if (ni < 0 || nj < 0 || ni >= W || nj >= W) continue;
          const x0 = i - H, z0 = j - H, x = ni - H, z = nj - H; let cur = y, hop = 0, ok = true;
          for (const f of [0.34, 0.67, 1]) {
            const px = x0 + a * f, pz = z0 + b * f; let g = this.ground(px, pz, cur + STEP);
            if (f < 1 && cur - g > STEP && !this.clear(px, pz, g) && this.clear(px, pz, cur)) continue; // still falling past the ledge
            if (!this.clear(px, pz, g)) { if (hop || a && b) { ok = false; break; } g = this.ground(px, pz, y + 1.12); if (g < y + STEP || !this.clear(px, pz, g) || !this.clear(x0, z0, g)) { ok = false; break; } hop = 1; }
            cur = g;
          }
          if (!ok) continue; if (y - cur > 1.2) hop = 2;
          out.push(node(ni, nj, cur), hop);
        }
        E[id] = out;
      }
      this.setGate(!shut); return this._nav = new Nav(this, X, Y, Z, E);
    }
  }

  class Nav {
    constructor(w, X, Y, Z, E) {
      this.w = w; this.X = X; this.Y = Y; this.Z = Z; this.E = E; this.N = X.length;
      this.g = new Float32Array(this.N); this.from = new Int32Array(this.N); this.mark = new Int32Array(this.N); this.done = new Int32Array(this.N); this.run = 0;
      this.by = new Map(); for (let i = 0; i < this.N; i++) { const k = X[i] * 1000 + Z[i]; (this.by.get(k) || this.by.set(k, []).get(k)).push(i); }
    }
    at(x, z, y) {
      let best = -1, bd = 1e9; const cx = Math.round(x), cz = Math.round(z);
      for (let r = 0; r < 5 && best < 0; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const l = this.by.get((cx + a) * 1000 + cz + b); if (!l) continue;
        for (const i of l) { const d = (this.X[i] - x) ** 2 + (this.Z[i] - z) ** 2 + (this.Y[i] - y) ** 2 * 4; if (d < bd) { bd = d; best = i; } }
      }
      return best;
    }
    // A*; cost(node) adds danger near hunters
    path(a, b, cost) {
      if (a < 0 || b < 0) return null; if (a === b) return [b];
      const { X, Y, Z, E, g, from, mark, done } = this, run = ++this.run, hk = [], hv = [], tx = X[b], tz = Z[b], ty = Y[b];
      const h = i => Math.hypot(X[i] - tx, Z[i] - tz) + Math.abs(Y[i] - ty) * 0.5;
      const put = (k, v) => { let i = hk.length; hk.push(k); hv.push(v); while (i) { const p = i - 1 >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
      const get = () => { const v = hv[0], k = hk.pop(), w = hv.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = k; hv[i] = w; } return v; };
      g[a] = 0; mark[a] = run; from[a] = -1; put(h(a), a);
      while (hk.length) {
        const c = get(); if (done[c] === run) continue; done[c] = run;
        if (c === b) { const p = []; for (let i = b; i >= 0; i = from[i]) p.push(i); return p.reverse(); }
        const e = E[c];
        for (let k = 0; k < e.length; k += 2) {
          const n = e[k]; if (done[n] === run) continue;
          const v = g[c] + Math.hypot(X[n] - X[c], Z[n] - Z[c]) + (e[k + 1] ? 1.4 : 0) + (cost ? cost(n) : 0);
          if (mark[n] !== run || v < g[n]) { mark[n] = run; g[n] = v; from[n] = c; put(v + h(n), n); }
        }
      }
      return null;
    }
    // can a body walk the straight line between two nodes?
    straight(x, z, y, n) {
      const dx = this.X[n] - x, dz = this.Z[n] - z, d = Math.hypot(dx, dz), k = Math.ceil(d / 0.4); let cur = y;
      for (let i = 1; i <= k; i++) { const px = x + dx * i / k, pz = z + dz * i / k, g = this.w.ground(px, pz, cur + STEP); if (cur - g > 0.7 || !this.w.clear(px, pz, g, 0.42)) return false; cur = g; }
      return true;
    }
  }

  const cache = {};
  IW.world = id => cache[id] || (cache[id] = new World(LAYOUT[id](), id));
  IW.Builder = Builder;

  /* ---------- one movement step. The same code predicts on the client and decides on the authority ---------- */
  // input v: bits 0-7 direction, 8-10 strength, 11 jump, 12 sprint, 13 crouch
  IW.pack = (dir, mag, jump, sprint, low) => (Math.round(dir / (Math.PI * 2) * 256) & 255) | Math.round(Math.max(0, Math.min(1, mag)) * 7) << 8 | (jump ? 2048 : 0) | (sprint ? 4096 : 0) | (low ? 8192 : 0);
  IW.step = (p, v, w) => {
    const held = p.frozen || p.held, mag = held ? 0 : (v >> 8 & 7) / 7, dir = (v & 255) / 256 * Math.PI * 2;
    p.low = !!(v & 8192) && !p.air; const run = mag > 0.3 && !p.low && (v & 4096) && p.stam > 0 && !p.tired;
    if (run) { p.stam -= R.STAMINA_DRAIN * DT; if (p.stam <= 0) { p.stam = 0; p.tired = true; } } else { p.stam = Math.min(100, p.stam + R.STAMINA_REGEN * DT); if (p.stam >= R.STAMINA_READY) p.tired = false; }
    p.run = !!run; p.moving = mag > 0.05;
    const sp = mag * (run ? R.SPRINT : R.WALK) * (p.low ? R.CROUCH : 1) * DT;
    if (mag > 0.05) p.yaw = dir;
    const was = p.air ? null : p.y;
    if (sp) { p.x += Math.sin(dir) * sp; p.z += Math.cos(dir) * sp; }
    w.push(p);
    let g = w.ground(p.x, p.z, p.y + STEP);
    if (!p.air) {
      if (!held && (v & 2048)) { p.vy = JUMP; p.air = true; }
      else if (g >= was - STEP) { p.y = g; p.vy = 0; }
      else { p.air = true; p.vy = 0; }
    }
    if (p.air) {
      p.vy = Math.max(-22, p.vy - GRAV * DT); let ny = p.y + p.vy * DT;
      if (p.vy > 0) for (const c of w.near(p.x, p.z)) if (c.y0 >= p.y + TALL - 0.05 && c.y0 < ny + TALL && Math.abs(p.x - c.x) < c.hx + 0.2 && Math.abs(p.z - c.z) < c.hz + 0.2) { ny = Math.max(p.y, c.y0 - TALL); p.vy = 0; }
      g = w.ground(p.x, p.z, p.y + 0.05);
      if (p.vy <= 0 && ny <= g) { ny = g; p.vy = 0; p.air = false; }
      p.y = ny;
    }
  };
})();
