/* A 3D raktár szereplői: a raktárosok és a repülő segítő robot (raktar3d.js hívja, adatot nem ismer, magától semmit nem indít el).

   MFSzereplok.crew(c) → { add(munka), step(dt) → mozog-e, at(k), finish(k?), busy, ... }
     munka: { k, from: hely, to: hely, a: [x,y,z] honnan, b: [x,y,z] hova, st: a vitt doboz alakja, wait: ennyi ms múlva } – csak valódi változásra kap munkát, különben nyugodtan áll
     hely: { t: "rack" | "table" | "wait" | "yard", x, z, i }
   MFSzereplok.robot(c) → { goto(p, azonnal), step(dt), show(on) }
   Az idő lépésekben jön (dt), ezért ha a kép nem látszik, a munka megáll és onnan folytatódik. */
window.MFSzereplok = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, soft = k => k * k * (3 - 2 * k);
  // --- útvonalak: polcok előtti folyosó, asztal előtti folyosó, a kapuk közti két átjáró rámpával, és az udvar sorközei ---
  const AISLE = 5, BACK = 1.95, FRONT = 10.42, PASS = [6.1, 11.9], ENDS = [4.95, 14.15], GAP = .92;
  const near = (a, x) => a.reduce((m, v) => Math.abs(v - x) < Math.abs(m - x) ? v : m);
  const pass = n => n.i === 0 ? PASS[0] : n.i === 2 ? PASS[1] : near(PASS, n.x);
  function reach(n) {   // → [álláspont, …, a közös „gerinc” egy pontja]; face: merre néz, amikor nyúl
    if (n.t === "home") return { pts: n.pts, face: n.face };
    if (n.t === "rack") { const e = near(ENDS, n.x); return { pts: [[n.x, BACK], [e, BACK], [e, AISLE]], face: Math.PI }; }
    if (n.t === "table") return { pts: [[n.x, AISLE]], face: Math.PI };
    if (n.t === "wait") return n.z < 6.8 ? { pts: [[n.x, AISLE]], face: 0 } : { pts: [[n.x, n.z - GAP], [pass(n), n.z - GAP]], face: 0 };
    return { pts: [[n.x, n.z - GAP], [pass(n), n.z - GAP]], face: 0 };   // udvar
  }
  const out = p => p[1] > 9;
  function route(A, B) {
    const a = reach(A).pts, b = reach(B).pts, p = a.slice(), s = a[a.length - 1], e = b[b.length - 1];
    if (A !== B) {
      if (out(s) !== out(e)) { const x = near(PASS, out(s) ? s[0] : e[0]), lvl = q => out(q) ? (Math.abs(q[0] - x) < .1 ? q[1] : FRONT) : (Math.abs(q[0] - x) < .1 ? q[1] : AISLE); p.push([s[0], lvl(s)], [x, lvl(s)], [x, lvl(e)], [e[0], lvl(e)]); }
      else if (Math.abs(s[0] - e[0]) > .1) { const z = out(s) ? FRONT : AISLE; p.push([s[0], z], [e[0], z]); }
      p.push(...b.slice().reverse());
    }
    return p.filter((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > .01);
  }

  function crew(c) {
    const { T, scene, builder, K, lam, keep, H, boxGeo, boxM, blob } = c, N = 3, SPEED = 4.3;
    const ground = z => z <= 9 ? H : z < 10.38 ? H * (1 - (z - 9) / 1.38) : 0;
    // három kitalált raktáros a bolt színeiben: kerek fej, bő kabát vagy mellény, kötény
    const LOOK = [{ skin: "#e8b48c", hair: "#5a3b22", top: K.green2, apron: K.gold, hat: "beanie", arm: K.green2, leg: "#4b4437", home: [4.45, 2.75], face: 1.9 },
      { skin: "#c98d62", hair: "#2a1d14", top: "#efe6c8", apron: K.green, hat: "bun", arm: "#efe6c8", leg: "#3a4a55", home: [14.55, 4.1], face: -1.7 },
      { skin: "#f0c6a2", hair: "#a8642c", top: K.gold2, apron: K.deep, hat: "cap", arm: K.gold2, leg: "#3d3a30", home: [-1.5, 10.15], face: .5 }];
    function body(l) {
      const b = builder();
      b.cyl(0, .56, 0, .27, .34, l.top, 10, "y", .25); b.cyl(0, .9, 0, .25, .3, l.top, 10, "y", .15); b.cyl(0, .52, 0, .285, .07, l.apron, 10);
      b.box(-.17, .5, .2, .34, .5, .075, l.apron, .95); b.box(-.1, .62, .27, .2, .13, .02, l.top, 1);   // kötény zsebbel
      b.cyl(0, 1.16, 0, .08, .1, l.skin, 8); b.ball(0, 1.42, 0, .235, l.skin, 1.05); for (const s of [-1, 1]) b.box(s * .085 - .018, 1.41, .212, .036, .05, .025, "#2b2118", 1); b.ball(0, 1.375, .235, .03, l.skin, 1, 5);
      if (l.hat === "beanie") { b.ball(0, 1.5, -.02, .25, K.gold, .85); b.cyl(0, 1.44, -.01, .262, .1, K.gold2, 12); b.ball(0, 1.74, -.02, .06, K.white, 1, 6); }
      if (l.hat === "bun") { b.ball(0, 1.5, -.055, .245, l.hair, .92); b.ball(0, 1.7, -.17, .11, l.hair, 1, 7); }
      if (l.hat === "cap") { b.ball(0, 1.45, -.07, .235, l.hair, .95); b.ball(0, 1.52, -.01, .243, K.green, .8); b.box(-.15, 1.51, .17, .3, .035, .22, K.green, 1); }
      return b.geo();
    }
    const limbA = builder(); limbA.cyl(0, -.46, 0, .068, .5, "#ffffff", 7, "y", .09); limbA.ball(0, -.5, 0, .085, "#8c8c8c", 1, 7);
    const limbL = builder(); limbL.cyl(0, -.5, 0, .095, .54, "#ffffff", 7, "y", .12); limbL.box(-.095, -.6, -.1, .19, .13, .3, "#6d6d6d", 1);
    const skin = lam({ vertexColors: true }), inst = (g, n) => { const m = new T.InstancedMesh(keep(g), skin, n); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; scene.add(m); keep(m); return m; };
    const arms = inst(limbA.geo(), N * 2), legs = inst(limbL.geo(), N * 2), col = new T.Color();
    const W = LOOK.map((l, i) => { const m = new T.Mesh(keep(body(l)), skin); m.matrixAutoUpdate = false; m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
      const box = new T.Mesh(boxGeo("wait"), boxM); box.matrixAutoUpdate = false; box.visible = false; box.frustumCulled = false; box.receiveShadow = true; scene.add(box);
      for (const s of [0, 1]) { arms.setColorAt(i * 2 + s, col.set(l.arm)); legs.setColorAt(i * 2 + s, col.set(l.leg)); }
      const home = { t: "home", pts: i === 2 ? [l.home, [PASS[0], l.home[1]]] : [l.home, [ENDS[i], i ? AISLE + .12 : AISLE]], face: l.face };
      return { i, m, box, home, at: home, x: l.home[0], z: l.home[1], yaw: l.face, dist: 0, amp: 0, hold: 0, job: null, path: null, ph: "home" }; });
    const queue = []; let listen = {};

    // --- egy ember feladata: odamegy → felveszi → átviszi → leteszi → (ha nincs több) hazamegy ---
    const total = p => p.reduce((s, q, i) => i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0);
    function go(w, to, ph) { const path = w.at === to ? [[w.x, w.z]] : route(w.at, to); path[0] = [w.x, w.z]; w.path = path; w.len = total(path); w.s = 0; w.to = to; w.ph = ph; }
    function along(w) { let d = w.s; for (let i = 1; i < w.path.length; i++) { const a = w.path[i - 1], b = w.path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d <= l || i === w.path.length - 1) { const k = l ? clamp(d / l, 0, 1) : 1; return [mix(a[0], b[0], k), mix(a[1], b[1], k), l ? Math.atan2(b[0] - a[0], b[1] - a[1]) : w.yaw]; } d -= l; } return [w.path[0][0], w.path[0][1], w.yaw]; }
    const turn = (w, to, k) => { const d = Math.atan2(Math.sin(to - w.yaw), Math.cos(to - w.yaw)); w.yaw += d * Math.min(1, k); };
    // az udvaros a kinti munkát viszi, a két benti a többit; ha csak egyféle van, mindenki segít
    const outside = j => j.to.t === "yard";
    function take(w) { const fit = queue.findIndex(j => j.wait <= 0 && outside(j) === (w.i === 2)), i = fit >= 0 ? fit : queue.length > 1 || W.every(x => !x.job) ? queue.findIndex(j => j.wait <= 0) : -1; return i < 0 ? null : queue.splice(i, 1)[0]; }
    const near2 = w => queue.length && w.ph !== "home";
    function stepW(w, dt) {
      if (!w.job && queue.length) { const j = take(w); if (j) { w.job = j; go(w, j.from, "come"); } }
      if (!w.job && w.ph === "home" && !w.path) { if (w.amp > .01) { w.amp = 0; return true; } return false; }
      const fast = queue.length > 2 ? 1.35 : 1, spd = SPEED * fast * (w.i === 1 ? 1.06 : 1);
      if (w.path) {
        const ds = Math.min(spd * dt / 1000, w.len - w.s); w.s += ds; w.dist += ds; w.amp = mix(w.amp, 1, Math.min(1, dt / 120));
        const [x, z, yaw] = along(w); w.x = x; w.z = z; turn(w, yaw, dt / 90);
        if (w.s >= w.len - 1e-4) { w.path = null; w.at = w.to; w.t = 0; if (w.ph === "come") w.ph = "lift"; else if (w.ph === "bring") w.ph = "put"; else { w.ph = "home"; w.settle = 260; } }
        return true;
      }
      w.amp = Math.max(0, w.amp - dt / 160);
      if (w.ph === "home") { w.settle -= dt; turn(w, w.home.face, dt / 80); if (w.settle <= 0) { w.yaw = w.home.face; w.amp = 0; w.settle = 0; w.path = null; return near2(w); } return true; }
      const j = w.job; if (!j) { go(w, w.home, "home"); w.ph = "back"; return true; }
      w.t += dt; turn(w, reach(w.ph === "lift" ? j.from : j.to).face, dt / 70); const k = clamp(w.t / 380, 0, 1);
      if (w.ph === "lift") { if (!j.up) { j.up = true; w.box.geometry = boxGeo(j.st); w.box.visible = true; listen.pick(j.k); } w.hold = k; if (k >= 1) go(w, j.to, "bring"); }
      else { w.hold = 1 - k; if (k >= 1) { w.box.visible = false; w.job = null; w.hold = 0; listen.put(j.k); if (!queue.length) { go(w, w.home, "home"); w.ph = "back"; } } }
      return true;
    }
    // --- testtartás: láb- és karlendítés a megtett útból, dobozzal a kezek elöl ---
    const M = new T.Matrix4(), M2 = new T.Matrix4(), R = new T.Matrix4(), v = new T.Vector3();
    function pose() {
      W.forEach(w => {
        const sw = Math.sin(w.dist * 3.3) * .62 * w.amp, y = ground(w.z) + Math.abs(Math.cos(w.dist * 3.3)) * .05 * w.amp, carry = w.job && w.job.up ? w.hold : 0;
        M.makeRotationY(w.yaw).setPosition(w.x, y, w.z); w.m.matrix.copy(M);
        [-1, 1].forEach((s, i) => {
          M2.copy(M).multiply(R.makeRotationX(s * sw).setPosition(s * .125, .6, 0)); legs.setMatrixAt(w.i * 2 + i, M2);
          const a = mix(-s * sw * .9, -1.25, carry); M2.copy(M).multiply(R.makeRotationX(a).setPosition(s * .285, 1.1, .02)); arms.setMatrixAt(w.i * 2 + i, M2);
        });
        blob(w.i, w.x, ground(w.z) + .035, w.z, .42);
        if (w.box.visible) {   // felvételkor a helyéről a kézbe, letételkor a kézből a helyére csúszik
          const j = w.job, e = w.ph === "lift" || w.ph === "put" ? soft(w.hold) : 1, home = w.ph === "lift" ? j.a : j.b, s = mix(1, .8, e); v.set(0, .72, .66).applyMatrix4(M);
          const p = [mix(home[0], v.x, e), mix(home[1], v.y, e) + Math.sin(Math.PI * (e % 1)) * .18, mix(home[2], v.z, e)]; j.now = p;
          w.box.matrix.makeRotationY(w.yaw * (w.ph === "bring" ? 1 : e)).scale(v.set(s, s, s)).setPosition(...p);
        }
      });
      arms.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = true;
    }
    pose();
    const all = () => [...queue, ...W.map(w => w.job).filter(Boolean)];
    return {
      on(l) { listen = l; },
      add(j) { queue.push({ wait: 0, ...j }); },
      step(dt) { queue.forEach(j => j.wait -= dt); const m = W.map(w => stepW(w, dt)).some(Boolean) || queue.length > 0; if (m) pose(); return m; },
      job: k => all().find(j => j.k === k), at(k) { const j = all().find(x => x.k === k); return !j ? null : j.up ? { up: true, p: j.now || j.a } : { up: false, p: j.a }; },
      drop(k) {   // k (vagy minden) munka azonnal kész; az emberek hazakerülnek, ha nincs több
        for (let i = queue.length - 1; i >= 0; i--) if (!k || queue[i].k === k) queue.splice(i, 1);
        W.forEach(w => { if (!k && (w.job || w.path)) Object.assign(w, { x: w.home.pts[0][0], z: w.home.pts[0][1], at: w.home, yaw: w.home.face, path: null, ph: "home", amp: 0, settle: 0 }); if (w.job && (!k || w.job.k === k)) { w.job = null; w.hold = 0; w.box.visible = false; if (k) { w.at = w.path ? { t: "home", pts: [[w.x, w.z], w.path[Math.max(1, w.path.length - 1)] || [w.x, w.z]], face: w.yaw } : w.at; w.path = null; back(w); } } });
        pose(); },
      get busy() { return queue.length > 0 || W.some(w => w.job || w.path); }, get jobs() { return all().length; },
      where: () => W.map(w => [w.x, ground(w.z), w.z, w.ph]),
    };
    // félbehagyott munka: a legközelebbi járható ponton át haza
    function back(w) { const o = w.z > 9, x = near(PASS, w.x); w.path = [[w.x, w.z], ...(o ? [[x, Math.max(w.z, FRONT)]] : w.z > AISLE + .2 ? [[x, w.z]] : [])]; const s = w.path[w.path.length - 1]; const h = w.home.pts, e = h[h.length - 1];
      if ((s[1] > 9) !== (e[1] > 9)) { const q = near(PASS, s[0]); w.path.push([q, s[1]], [q, e[1] > 9 ? FRONT : AISLE]); } else if (!o) w.path.push([s[0], AISLE]); w.path.push(...h.slice().reverse()); w.len = total(w.path); w.s = 0; w.to = w.home; w.ph = "back"; }
  }

  // ---------- segítő robot: tojás alakú test, széles szemellenző, két kis szárny, arany antenna ----------
  function robot(c) {
    const { T, scene, builder, K, lam, keep, blob } = c, b = builder();
    b.ball(0, 0, 0, .42, "#f4eeda", 1.12, 14); b.ball(0, .07, .1, .36, K.deep, .62, 12); b.cyl(0, -.2, 0, .425, .07, K.gold, 14);
    for (const s of [-1, 1]) { b.box(s * .15 - .045, .05, .43, .09, .13, .035, "#ffe680", 1); b.quad([s * .4, -.02, .1], [s * .4, -.02, -.12], [s * .74, .2, -.2], [s * .74, .2, -.02], K.green2); b.quad([s * .4, -.02, -.12], [s * .4, -.02, .1], [s * .74, .2, -.02], [s * .74, .2, -.2], K.green2); }
    b.cyl(0, .44, 0, .025, .22, K.steel2, 6); b.ball(0, .72, 0, .085, K.gold, 1, 7); b.cyl(0, -.56, 0, .1, .14, K.gold2, 8, "y", .2);
    const m = new T.Mesh(keep(b.geo()), lam({ vertexColors: true, emissive: "#1a1a14" })); m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m);
    let p = [13.4, 4.4, 3.4], fl = null, on = true, yaw = .45;
    const put = () => { m.matrix.makeRotationY(yaw).setPosition(...p); blob(3, p[0], c.floor(p), p[2], on ? .38 : 0); };
    put();
    return {
      goto(to, now) { if (Math.hypot(...to.map((v, i) => v - (fl ? fl.b : p)[i])) < .02) return; if (now || !on) { p = to.slice(); fl = null; put(); return; } const d = Math.hypot(...to.map((v, i) => v - p[i])); fl = { a: p.slice(), b: to.slice(), t: 0, ms: clamp(500 + d * 75, 700, 1700) }; },
      step(dt) { if (!fl) return false; fl.t += dt; const k = clamp(fl.t / fl.ms, 0, 1), e = soft(k); p = fl.a.map((v, i) => mix(v, fl.b[i], e)); p[1] += Math.sin(Math.PI * e) * 1.3; const q = Math.atan2(fl.b[0] - fl.a[0], fl.b[2] - fl.a[2]); yaw = .45 + Math.sin(Math.PI * k) * clamp(Math.atan2(Math.sin(q - .45), Math.cos(q - .45)), -1.2, 1.2); if (k >= 1) { fl = null; yaw = .45; } put(); return !!fl; },
      show(v) { on = v; m.visible = v; if (!v && fl) { p = fl.b; fl = null; } put(); }, get busy() { return !!fl; }, get p() { return p.slice(); },
    };
  }
  return { crew, robot, route, reach };
})();
