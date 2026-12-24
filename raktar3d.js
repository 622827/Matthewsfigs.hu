/* 3D raktár a csomagoldalhoz (three.js, saját tárhelyről: vendor/three). A raktar.js rajzolt jelenetének helyére lép; ha nem futhat, az marad.

   MFRaktar3D.create(o) → { on, draw(d), marks(sel, hits), zoom(mit), close(), stats() }
     o.stage, o.svg: a jelenet helye és a rajzolt tartalék · o.item(kulcs) → { t, l } · o.tip(elem | null) · o.select(kulcs | null) · o.redraw(): a 3D ki- vagy bekapcsolt, rajzolj újra
     on: a 3D él (vagy épp töltődik); hamis, ha nincs WebGL, elveszett, vagy túl lassú a gép
     draw({ night, docks: [{ n, ab, all, sub }], boxes: [{ k, i, st, at }] }) – i: melyik dokk, st: állapot (STATES), at: hol tart (0 a raktárban … 4 átvéve)
     marks(sel, hits): a kijelölt elem kulcsa, és keresésnél a találatok kulcsai (különben null)
     close(): kilépéskor mindent felszabadít; a következő draw() újra felépíti

   A jelenetben minden doboz valódi tétel (a polcok áruja csak díszlet), és csak akkor mozdul, ha az adat változott. Kép is csak akkor készül, ha van mit újrarajzolni.
   Hely a következő lépéseknek: ACTORS (lent) – ide kerülhet az emberke, a robot: { group, step(dt) → mozog-e még }; a kis kameraképek a shot(kamera, x, y, w, h) kiegészítéssel ugyanebből a jelenetből készülhetnek. */
window.MFRaktar3D = (() => {
  const SRC = new URL("vendor/three/three-0.180.0.min.js", document.currentScript.src).href;
  const OPT = Object.assign({ slowMs: 95, caveat: true }, window.MFR3_OPT);   // csak a próbákhoz: a szoftveres megjelenítőt is elfogadja
  const RMQ = matchMedia("(prefers-reduced-motion: reduce)"), NARROW = matchMedia("(max-width:760px)");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rnd = a => { const v = Math.sin(a * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), D2R = Math.PI / 180;
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

  // --- állapotok: szín + jel (24×24-es rajz) + név; a hely (a sor) is elárulja, hol tart a csomag ---
  const STATES = [
    { k: "open", n: "Csomagolásra vár", c: "#e8cf9c", i: "#6b4f22", d: "M4 5h16v3H4zM4 10.5h16v3H4zM4 16h10v3H4z" },
    { k: "wait", n: "Feladásra vár", c: "#cfa465", i: "#3a2a10", d: "M7 4h4v16H7zM13 4h4v16h-4z" },
    { k: "sent", n: "Feladva", c: "#ffcd03", i: "#12321b", d: "M12 3l8 9h-5v9H9v-9H4z" },
    { k: "road", n: "Úton", c: "#3a78b5", i: "#ffffff", d: "M1 6h13v9.5H1zM15 9h4.2L23 12.6v2.9h-8zM5.5 14.6a2.7 2.7 0 1 0 .01 0zM18 14.6a2.7 2.7 0 1 0 .01 0z" },
    { k: "locker", n: "Automatában", c: "#2f7d4a", i: "#ffffff", d: "M4 3h7.2v5.2H4zM12.8 3H20v5.2h-7.2zM4 9.8h7.2V15H4zM12.8 9.8H20V15h-7.2zM4 16.6h7.2V21H4zM12.8 16.6H20V21h-7.2z" },
    { k: "done", n: "Átvéve", c: "#f6f1de", i: "#1d6b35", d: "M9.4 19.6 2.6 12.8l2.9-2.9 3.9 3.9L18.5 4.7l2.9 2.9z" },
    { k: "bad", n: "Figyelj rá", c: "#c4473a", i: "#ffffff", d: "M10 3h4l-.6 11h-2.8zM10 16.6h4V21h-4z" }];
  const SI = Object.fromEntries(STATES.map((s, i) => [s.k, i]));

  // --- méretek (1 egység ≈ 1 m): x jobbra, y fel, z a néző felé ---
  const W = 18, D = 9, H = 1, WH = 5.4;                      // csarnok: szélesség, mélység, a padló magassága, falmagasság
  const BX = [3.2, 9, 14.8], CW = .98, COLS = 5;             // a három dokk közepe, oszlopok
  const ROWS = [[7.75, 5.95], [11.35], [13.25], [15.15], [17.05]];   // a sorok helye z-ben: raktárban, feladva, úton, automatában, átvéve
  const PAL = .16, BW = .9, BH = .76, BD = .82, YARD = 18.35;
  const GX0 = -4.5, GX1 = 24.2, GZ0 = -1.4, GZ1 = 19.1;
  const CAP = at => ROWS[at].length * COLS * 2;
  const slot = (i, at, n) => {   // az n-edik doboz helye: előbb egymás mellé, aztán egymásra
    const per = ROWS[at].length * COLS, a = n % per, lay = Math.floor(n / per);
    return [BX[i] + (a % COLS - 2) * CW, (at ? 0 : H + PAL) + lay * (BH + .01), ROWS[at][Math.floor(a / COLS)]]; };
  const LIFTS = { "fl:1": [15.6, 2.55], "fl:2": [1.55, 4.15] };

  let T = null, LOAD = null;
  const load = () => LOAD ||= import(SRC).then(m => T = m, e => { LOAD = null; throw e; });
  const hasGL = () => { try { const g = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: OPT.caveat }); if (!g) return false; const x = g.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); return true; } catch { return false; } };

  // ---------- egyszerű testekből egyetlen háló: egy szín csúcsonként, alul kicsit sötétebb (mintha árnyék gyűlne a tövében) ----------
  function builder() {
    const P = [], N = [], C = [], c0 = new T.Color();
    const tri = (a, b, c, n, ca, cb, cc) => { P.push(...a, ...b, ...c); N.push(...n, ...n, ...n); C.push(...ca, ...cb, ...cc); };
    const rgb = c => { c0.set(c); return [c0.r, c0.g, c0.b]; }, mul = (c, k) => c.map(v => v * k);
    const nrm = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map(x => x / l); };
    const quad = (a, b, c, d, col, lo = 1) => { const k = rgb(col), m = mul(k, lo), n = nrm(a, b, c); tri(a, b, c, n, m, m, k); tri(a, c, d, n, m, k, k); };   // a–b az alsó él
    const B = {
      quad,
      box(x, y, z, w, h, d, c, ao = .86) { const X = x + w, Y = y + h, Z = z + d;
        quad([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z], c, ao); quad([X, y, Z], [X, y, z], [X, Y, z], [X, Y, Z], c, ao);
        quad([X, y, z], [x, y, z], [x, Y, z], [X, Y, z], c, ao); quad([x, y, z], [x, y, Z], [x, Y, Z], [x, Y, z], c, ao); quad([x, Y, Z], [X, Y, Z], [X, Y, z], [x, Y, z], c); return B; },
      flat(x, z, w, d, y, c) { quad([x, y, z + d], [x + w, y, z + d], [x + w, y, z], [x, y, z], c); return B; },
      // henger / kúp; axis: "y" álló, "x" kerék
      cyl(x, y, z, r, h, c, seg = 10, axis = "y", r2 = r) { const f = (a, t, q) => { const u = Math.cos(a) * q, v = Math.sin(a) * q; return axis === "y" ? [x + u, y + t, z - v] : axis === "x" ? [x + t, y + u, z + v] : [x + u, y + v, z + t]; };
        for (let i = 0; i < seg; i++) { const a = i / seg * 2 * Math.PI, b = (i + 1) / seg * 2 * Math.PI; quad(f(a, 0, r), f(b, 0, r), f(b, h, r2), f(a, h, r2), c, .88);
          const k = rgb(c); for (const [t, q, s] of [[h, r2, 1], [0, r, -1]]) if (q > .01) { const p = [f(0, t, 0), f(a, t, q), f(b, t, q)], n = nrm(...p); (n[axis === "y" ? 1 : axis === "x" ? 0 : 2] * s > 0) ? tri(...p, n, k, k, k) : tri(p[0], p[2], p[1], n.map(v => -v), k, k, k); } } return B; },
      get n() { return P.length / 9; },
      geo() { const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute("normal", new T.BufferAttribute(new Float32Array(N), 3)); g.setAttribute("color", new T.BufferAttribute(new Float32Array(C), 3)); return g; } };
    return B;
  }

  // ---------- a díszlet: telek, csarnok, polcok, csomagolóasztal, dokkok, udvar ----------
  const K = { grass: "#c9d59b", grass2: "#b7c787", soil: "#b9a878", pave: "#e9e0c2", asph: "#7d8587", asph2: "#737b7e", line: "#fbf6e4", floor: "#f4ecd2", floor2: "#ebe1c0", green: "#1f4a2d", green2: "#2b5c3c", deep: "#12321b",
    gold: "#ffcd03", gold2: "#e0a800", steel: "#4d5f52", steel2: "#33423a", wood: "#c39a5f", wood2: "#a57f49", kraft: ["#d9bd86", "#cfae74", "#e2cb9a", "#c6a367"], white: "#efeadb", dark: "#23261f", tire: "#22241e", glass: "#2c4a3a", conc: "#d8cfae" };
  function tree(b, x, z, s, k) { const g = ["#3f7a4a", "#356b42", "#4a8752"][k % 3];
    b.cyl(x, 0, z, .13 * s, .7 * s, "#7d5f38", 6); b.cyl(x, .55 * s, z, 1 * s, 1.3 * s, g, 8, "y", .42 * s); b.cyl(x, 1.45 * s, z, .78 * s, 1.15 * s, g, 8, "y", .28 * s); b.cyl(x, 2.25 * s, z, .52 * s, 1.1 * s, g, 8, "y", 0); }
  function vehicle(b, x, z, big) {   // hátuljával a csarnok felé áll, az eleje a néző felé néz
    const w = big ? 2 : 1.75, L = big ? 4.1 : 2.9, h = big ? 2.35 : 1.75, y = .42, cab = big ? 1.45 : 1.25;
    for (const zz of [z + .75, z + L + cab * .45]) for (const xx of [x - .04, x + w - .24]) { b.cyl(xx, .4, zz, .4, .28, K.tire, 12, "x"); b.cyl(xx - .015, .4, zz, .2, .31, "#a9ada0", 8, "x"); }
    b.box(x + .1, y - .12, z + .1, w - .2, .2, L + cab - .2, K.steel2);
    b.box(x, y, z, w, h, L, K.white, .93); b.box(x - .01, y + .32, z - .01, w + .02, .2, L + .02, K.gold, 1);
    const cz = z + L + (big ? .08 : 0), ch = big ? 1.75 : 1.15;
    b.box(x + .04, y, cz, w - .08, big ? .85 : .75, cab, big ? K.green2 : K.white, .92);
    const y1 = y + (big ? .85 : .75), y2 = y + ch, f = cz + cab, sl = big ? .22 : .55;   // döntött szélvédő
    const x0 = x + .04, x1 = x + w - .04, c = big ? K.green2 : K.white;
    b.quad([x0, y1, f], [x1, y1, f], [x1, y2, f - sl], [x0, y2, f - sl], K.glass); b.quad([x0, y2, f - sl], [x1, y2, f - sl], [x1, y2, cz], [x0, y2, cz], c);
    b.quad([x1, y1, f], [x1, y1, cz], [x1, y2, cz], [x1, y2, f - sl], c); b.quad([x0, y1, cz], [x0, y1, f], [x0, y2, f - sl], [x0, y2, cz], c);
    b.quad([x1 + .01, y1 + .06, f - .12 - sl * .1], [x1 + .01, y1 + .06, cz + .3], [x1 + .01, y2 - .12, cz + .3], [x1 + .01, y2 - .12, f - sl - .08], K.glass);
    b.box(x + .02, y - .1, f - .02, w - .04, .24, .12, K.steel2); for (const xx of [x + .16, x + w - .5]) b.box(xx, y + .26, f, .34, .18, .03, "#fff3c4", 1);
  }
  function forklift(b, x, z) {   // villája +x felé
    const y = H; for (const [a, c] of [[.35, 0], [1.3, 0], [.35, .84], [1.3, .84]]) b.cyl(x + a, y + .24, z + c, .24, .18, K.tire, 10, "z");
    b.box(x, y + .18, z + .06, .5, .78, .9, K.deep); b.box(x + .5, y + .18, z + .06, 1.15, .42, .9, K.gold); b.box(x + .5, y + .6, z + .16, .5, .2, .7, K.steel2); b.box(x + .42, y + .72, z + .2, .12, .5, .62, K.steel2);
    for (const [a, c] of [[.12, .12], [1.42, .12], [.12, .84], [1.42, .84]]) b.box(x + a, y + .6, z + c, .07, 1.3, .07, K.steel2); b.box(x + .08, y + 1.88, z + .06, 1.46, .07, .9, K.steel2);
    b.box(x + 1.68, y + .06, z + .2, .1, 2.1, .1, K.steel); b.box(x + 1.68, y + .06, z + .74, .1, 2.1, .1, K.steel); b.box(x + 1.68, y + 1.3, z + .2, .1, .1, .64, K.steel); for (const c of [.22, .7]) b.box(x + 1.76, y + .07, z + c, 1, .06, .14, K.steel2);
  }
  function rack(b, x, z, n, lev, seed, along = "x") {   // n rekesz, 1,6 széles; along: melyik tengely mentén áll
    const w = 1.6, d = 1.05, B1 = (a, y, q, la, h, lq, c, ao) => along === "x" ? b.box(x + a, y, z + q, la, h, lq, c, ao) : b.box(x + q, y, z + a, lq, h, la, c, ao);
    const top = H + .15 + lev.length * 1.02; for (let i = 0; i <= n; i++) for (const q of [0, d - .1]) B1(i * w - .05, H, q, .1, top - H, .1, K.green2);
    lev.forEach((_, l) => { const y = H + .16 + l * 1.02; B1(-.05, y - .1, 0, n * w + .1, .1, .07, K.gold2); B1(-.05, y - .1, d - .07, n * w + .1, .1, .07, K.gold2); B1(0, y - .06, .05, n * w, .05, d - .1, "#d9cda6");
      for (let i = 0; i < n; i++) { const s = seed + l * 31 + i * 7; if (rnd(s) < .1) continue; let c = i * w + .1; const e = (i + 1) * w - .1;
        for (let k = 0; k < 4; k++) { const bw = .34 + rnd(s + k * 3) * .4, bh = .3 + rnd(s + k * 5) * .42, bd = .55 + rnd(s + k * 9) * .28; if (c + bw > e) break;
          B1(c, y, (d - bd) / 2, bw, bh, bd, K.kraft[Math.floor(rnd(s + k * 11) * 4)], .8); if (rnd(s + k * 13) > .55) B1(c + bw * .4, y + .005, (d - bd) / 2 - .004, bw * .18, bh, bd + .008, "#b98f4e", .85); c += bw + .05 + rnd(s + k) * .08; } } });
  }
  function scenery() {
    const b = builder();
    b.box(GX0, -.9, GZ0, GX1 - GX0, .86, GZ1 - GZ0, K.soil, .7); b.box(GX0, -.06, GZ0, GX1 - GX0, .06, GZ1 - GZ0, K.grass, 1);
    for (let i = 0; i < 46; i++) { const x = GX0 + .2 + rnd(i * 5 + 1) * (GX1 - GX0 - .7), z = GZ0 + .2 + rnd(i * 5 + 2) * (GZ1 - GZ0 - .6); if (x > -4.2 && x < 23.6 && z > -.3 && z < YARD) continue; b.flat(x, z, .3, .3, .012, K.grass2); }
    b.flat(-4.2, D - .2, 27.8, YARD - D + .55, .01, K.pave); b.flat(-4, D, 27.4, YARD - D + .15, .02, K.asph);
    for (const x of BX) b.flat(x - 2.72, D + .1, 5.44, YARD - D - .1, .026, K.asph2);
    // parkoló a csarnok mellett
    b.flat(19.1, 1.2, 4.3, D - 1, .02, K.asph); for (const x of [19.2, 21.25, 23.3]) b.flat(x - .04, 1.6, .08, 7.6, .03, K.line); b.flat(19.2, 1.6, 4.1, .08, .03, K.line);
    // lábazat és padló: a rámpa magasságában
    b.box(-.3, 0, -.3, W + .6, H, D + .3, K.conc, .8); b.flat(0, 0, W, D, H + .004, K.floor);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) b.flat(i * 2, j * 2.25, 2, 2.25, H + .008, K.floor2);
    for (const z of [2.55, 5.05]) b.flat(.4, z, W - .8, .07, H + .014, K.gold);
    // rámpa eleje: sötétzöld sáv a feliratoknak, arany él, gumiütközők
    b.box(-.3, .02, D - .02, W + .6, H - .1, .1, K.green, .85); b.box(-.32, H - .1, D - .02, W + .64, .11, .14, K.gold, 1);
    for (const x of BX) for (const s of [-2.55, 2.31]) b.box(x + s, .18, D + .08, .24, .6, .2, K.tire);
    // hátsó és bal fal (a többi oldal nyitott, hogy belássunk)
    b.box(-.3, H, -.3, W + .3, WH, .3, K.green, .82); b.box(-.3, H, 0, .3, WH, D - .7, K.green, .82);
    for (let x = .5; x < W; x += .75) b.box(x, H, 0, .05, WH - 1.45, .03, "#1a4027"); for (let z = .5; z < D - 1; z += .75) b.box(0, H, z, .03, WH - 1.45, .05, "#1a4027");
    b.box(-.36, H + WH, -.36, W + .42, .16, .42, K.gold, 1); b.box(-.36, H + WH, 0, .42, .16, D - .64, K.gold, 1);
    b.box(W - .12, H, -.3, .16, 1, 6.2, K.green, .85); b.box(W - .14, H + 1, -.3, .2, .08, 6.2, K.gold, 1);   // jobb oldalon csak mellvéd
    // polcok
    rack(b, 1.7, .25, 10, [0, 1, 2], 100); rack(b, .22, 1.75, 3, [0, 1], 400, "z");
    // csomagolóasztal: lap, fiók, mérleg, ragasztószalag, lámpa, hajtogatott kartonok
    const tx = 6.6, tz = 3.15; for (const [a, c] of [[.05, .05], [3.45, .05], [.05, 1.05], [3.45, 1.05]]) b.box(tx + a, H, tz + c, .12, .88, .12, K.steel2);
    b.box(tx, H + .88, tz, 3.62, .12, 1.22, K.wood); b.box(tx + .1, H + .3, tz + .1, 3.4, .06, 1, K.wood2);
    for (let i = 0; i < 6; i++) b.box(tx + .3 + i * .02, H + .37 + i * .05, tz + .2, 1.2, .04, .8, K.kraft[i % 4]); b.box(tx + 1.9, H + .37, tz + .2, .7, .4, .7, K.kraft[2]); b.box(tx + 2.7, H + .37, tz + .25, .6, .34, .6, K.kraft[1]);
    b.box(tx + .25, H + 1, tz + .2, .7, .06, .6, K.steel); b.box(tx + .27, H + 1.06, tz + .22, .66, .03, .56, "#d5dbd0"); b.box(tx + .5, H + 1.06, tz + .06, .3, .26, .06, K.dark);
    b.cyl(tx + 1.35, H + 1, tz + .85, .16, .12, K.gold2, 12); b.cyl(tx + 1.35, H + 1.121, tz + .85, .08, .004, K.wood2, 10); b.cyl(tx + 1.72, H + 1, tz + .8, .13, .1, "#e8dfc4", 12);
    b.box(tx + 2.2, H + 1, tz + .3, .8, .02, .62, K.white, 1); b.box(tx + 3.42, H + 1, tz + .1, .07, 1.3, .07, K.steel2); b.box(tx + 2.5, H + 2.26, tz + .1, .99, .07, .07, K.steel2); b.box(tx + 2.45, H + 2.12, tz + .06, .5, .14, .24, K.deep);
    b.box(tx + 3.85, H, tz + .3, .7, .75, .6, K.steel); for (let i = 0; i < 4; i++) b.cyl(tx + 4 + (i % 2) * .34, H + .3, tz + .45 + (i >> 1) * .26, .07, 1.1 + rnd(i) * .4, ["#e2cb9a", "#fbf8ee", "#d9bd86", "#e2cb9a"][i], 7);
    forklift(b, ...LIFTS["fl:1"]); forklift(b, ...LIFTS["fl:2"]);
    // raklapok a dokkok előtt, ezeken várnak a dobozok
    for (const x of BX) for (const z of ROWS[0]) for (const s of [-2.45, .03]) { for (let k = 0; k < 4; k++) b.box(x + s, H + .1, z - .5 + k * .27, 2.42, .055, .2, K.wood, 1); for (let k = 0; k < 3; k++) b.box(x + s + k * 1.14, H + .01, z - .48, .14, .1, .96, K.wood2); }
    // dokk-kapuk: két oszlop, gerenda, feltekert redőny
    for (const x of BX) { for (const s of [-2.62, 2.44]) { b.box(x + s, H, D - .42, .18, 3.5, .3, K.green2); b.box(x + s - .02, H, D - .1, .22, .9, .05, K.gold, 1); } b.box(x - 2.62, H + 3.4, D - .5, 5.24, .5, .42, K.green2); b.cyl(x - 2.42, H + 3.32, D - .3, .17, 4.84, "#cfc8ac", 10, "x"); b.box(x - 2.64, H + 3.88, D - .52, 5.28, .08, .46, K.gold, 1); }
    // udvar: sávelválasztók, lámpák, fák, sövény, a két parkoló autó
    for (const x of [BX[0] - 2.9, 6.1, 11.9, BX[2] + 2.9]) for (let z = D + .55; z < YARD - .5; z += 1.15) b.flat(x - .045, z, .09, .68, .032, K.line);
    vehicle(b, 19.3, 1.75, true); vehicle(b, 21.55, 3.2, false);
    for (const [x, z, s] of LAMPS) { b.box(x - .14, 0, z - .14, .28, .22, .28, K.steel2); b.box(x - .05, .2, z - .05, .1, 3.7, .1, K.steel2); b.box(s > 0 ? x : x - .9, 3.85, z - .05, .9, .08, .1, K.steel2); b.box(x + s * .85 - .2, 3.78, z - .16, .4, .1, .32, K.steel2); }
    for (let x = 18.9; x < 23.4; x += .92) b.box(x, 0, .25, .84, .62 + rnd(x) * .12, .6, "#46804c", .75); for (let z = 1; z < 8; z += .92) b.box(23.62, 0, z, .42, .6 + rnd(z) * .12, .84, "#46804c", .75);
    [[-2.3, 1.1, 1.15], [-3.4, 4.2, .95], [-2, 6.4, .8], [20.4, -.75, .8], [22.9, -.7, .95], [-3.9, -.7, .8]].forEach(([x, z, s], i) => tree(b, x, z, s, i));
    return b.geo();
  }
  const LAMPS = [[-3.85, 9.75, 1], [18.75, 10.6, 1], [18.75, 16.6, 1]];   // x, z, merre hajlik

  // világító felületek: ablakok, lámpák – nappal halvány üveg, éjjel meleg fény
  function lights() { const b = builder(), w = "#ffffff";
    for (const z of [2.2, 4.4, 6.6]) { b.quad([.02, H + 3.1, z + .7], [.02, H + 3.1, z - .7], [.02, H + 4.3, z - .7], [.02, H + 4.3, z + .7], w); }
    for (const x of [4.5, 13.5]) b.box(x - 1.3, H + 4.95, 3.9, 2.6, .07, .16, w, 1);
    for (const [x, z, s] of LAMPS) b.box(x + s * .85 - .16, 3.74, z - .12, .32, .05, .24, w, 1); b.box(6.6 + 2.5, H + 2.1, 3.23, .4, .03, .16, w, 1);
    return b.geo(); }

  // ---------- rajzolt minták: feliratok, sorok festése, dobozoldalak ----------
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const sign = (g, st, x, y, s, a = 1) => { g.save(); g.globalAlpha = a; g.translate(x, y); g.scale(s / 24, s / 24); g.fill(new Path2D(st.d)); g.restore(); };
  const tex = c => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const DISP = "Fraunces, Georgia, serif", BODY = "\"Bricolage Grotesque\", system-ui, sans-serif";
  function text(g, t, x, y, w, size, font, al = "center") { let s = size; do g.font = `800 ${s}px ${font}`; while (g.measureText(t).width > w && (s -= 2) > 8); g.textAlign = al; g.textBaseline = "middle"; g.fillText(t, x, y); }
  const ZONES = ["sent", "road", "locker", "done"];
  const DOCKN = ["Facebook Marketplace", "BrickLink", "matthewsfigs.hu"];
  function paintSigns(c) {   // 2048 × 1024: cégnév, három dokkfelirat, négy sorfelirat, négy sorfestés
    const g = c.getContext("2d"); g.clearRect(0, 0, 2048, 1024);
    g.fillStyle = K.gold; text(g, "Matthew’s Fig Supply Co.", 1024, 100, 2000, 150, DISP);
    DOCKN.forEach((n, i) => { g.fillStyle = "#fdf8e6"; text(g, n, 340 + i * 684, 262, 640, 84, BODY); });
    ZONES.forEach((k, i) => { const s = STATES[SI[k]], y = 340 + i * 166;
      g.fillStyle = "#fbf6e4"; text(g, s.n.toLocaleUpperCase("hu-HU"), 676, y + 80, 640, 92, BODY, "right");
      g.globalAlpha = .3; g.fillStyle = s.c; rr(g, 716, y + 6, 580, 148, 20); g.fill(); g.globalAlpha = .75; g.strokeStyle = "#fbf6e4"; g.lineWidth = 5; g.setLineDash([22, 14]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; g.fillStyle = "#fbf6e4"; sign(g, s, 956, y + 30, 100, .7); });
  }
  function signGeo() {
    const P = [], U = [], N = [], q = (a, b, c, d, n, [x, y, w, h]) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); const u0 = x / 2048, u1 = (x + w) / 2048, v0 = 1 - (y + h) / 1024, v1 = 1 - y / 1024; U.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); for (let i = 0; i < 6; i++) N.push(...n); };
    const up = (x, y, z, w, h, r) => q([x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], [0, 0, 1], r), fl = (x, z, w, d, y, r) => q([x, y, z + d], [x + w, y, z + d], [x + w, y, z], [x, y, z], [0, 1, 0], r);
    up(4, H + 4.1, .04, 12.2, 1.19, [0, 0, 2048, 200]);
    BX.forEach((x, i) => up(x - 2.28, .16, D + .09, 4.56, .72, [684 * i, 210, 680, 107]));
    ZONES.forEach((_, i) => { const z = ROWS[i + 1][0], y = 340 + i * 166; fl(-3.95, z - .42, 3.7, .84, .036, [0, y, 700, 159]); BX.forEach(x => fl(x - 2.62, z - .67, 5.24, 1.34, .034, [710, y, 592, 160])); });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute("normal", new T.BufferAttribute(new Float32Array(N), 3)); g.setAttribute("uv", new T.BufferAttribute(new Float32Array(U), 2)); return g;
  }
  // dobozok: 4 × 4 csempe, állapotonként egy jeles és egy sima oldal
  const TILE = 256;
  function paintBoxes() {
    const c = canvas(1024, 1024), g = c.getContext("2d");
    STATES.forEach((s, i) => [0, 1].forEach(plain => { const n = i * 2 + plain, x = n % 4 * TILE, y = Math.floor(n / 4) * TILE;
      g.save(); g.beginPath(); g.rect(x, y, TILE, TILE); g.clip(); g.fillStyle = s.c; g.fillRect(x, y, TILE, TILE);
      if (s.k === "wait" || s.k === "open") { g.fillStyle = s.k === "wait" ? "#f3e3b8" : "rgba(120,86,36,.16)"; g.fillRect(x + 106, y, 44, TILE); }   // ragasztószalag, illetve a nyitott doboz varrata
      g.strokeStyle = "rgba(20,24,12,.34)"; g.lineWidth = 12; g.strokeRect(x, y, TILE, TILE);
      if (!plain) { const q = 156, o = (TILE - q) / 2; g.fillStyle = s.k === "wait" || s.k === "open" ? "#fbf6e6" : "rgba(255,255,255,.001)"; if (s.k === "wait" || s.k === "open") { rr(g, x + o - 14, y + o - 14, q + 28, q + 28, 18); g.fill(); } g.fillStyle = s.i; sign(g, s, x + o, y + o, q); }
      g.restore(); }));
    return c;
  }
  function boxGeo(si) {
    const P = [], N = [], U = [], open = STATES[si].k === "open", w = BW / 2, d = BD / 2, h = BH;
    const q = (a, b, c, e, n, plain) => { P.push(...a, ...b, ...c, ...a, ...c, ...e); for (let i = 0; i < 6; i++) N.push(...n); const t = si * 2 + plain, m = .004, u0 = t % 4 / 4 + m, u1 = u0 + .25 - 2 * m, v1 = 1 - Math.floor(t / 4) / 4 - m, v0 = v1 - .25 + 2 * m; U.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); };
    const H1 = open ? h - .1 : h;
    q([-w, 0, d], [w, 0, d], [w, H1, d], [-w, H1, d], [0, 0, 1], 0); q([w, 0, d], [w, 0, -d], [w, H1, -d], [w, H1, d], [1, 0, 0], 1); q([w, 0, -d], [-w, 0, -d], [-w, H1, -d], [w, H1, -d], [0, 0, -1], 1); q([-w, 0, -d], [-w, 0, d], [-w, H1, d], [-w, H1, -d], [-1, 0, 0], 1);
    if (!open) q([-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d], [0, 1, 0], 0);
    else {   // nyitott doboz: süllyesztett alj a jellel, négy kihajtott fül
      const y = H1 - .16, o = .2, up = .15, two = (a, b, c, e, n) => { q(a, b, c, e, n, 1); q(b, a, e, c, n.map(v => -v), 1); };
      q([-w, y, d], [w, y, d], [w, y, -d], [-w, y, -d], [0, 1, 0], 0);
      two([-w, H1, d], [w, H1, d], [w * .94, H1 + up, d + o], [-w * .94, H1 + up, d + o], [0, .8, -.6]); two([w, H1, -d], [-w, H1, -d], [-w * .94, H1 + up, -d - o * .3], [w * .94, H1 + up, -d - o * .3], [0, .4, .9]);
      two([w, H1, d], [w, H1, -d], [w + .07, H1 + up, -d], [w + .07, H1 + up, d], [-.9, .4, 0]); two([-w, H1, -d], [-w, H1, d], [-w - .07, H1 + up, d], [-w - .07, H1 + up, -d], [.9, .4, 0]);
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute("normal", new T.BufferAttribute(new Float32Array(N), 3)); g.setAttribute("uv", new T.BufferAttribute(new Float32Array(U), 2)); return g;
  }
  function frameGeo(min, max, t, arrow) {   // kijelölés: aranykeret és fölötte lefelé mutató nyíl
    const b = builder(), [x, y, z] = min, [X, Y, Z] = max, c = K.gold, L = [X - x, Y - y, Z - z];
    for (const yy of [y, Y]) for (const zz of [z, Z]) b.box(x - t / 2, yy - t / 2, zz - t / 2, L[0] + t, t, t, c, 1);
    for (const yy of [y, Y]) for (const xx of [x, X]) b.box(xx - t / 2, yy - t / 2, z, t, t, L[2], c, 1);
    for (const xx of [x, X]) for (const zz of [z, Z]) b.box(xx - t / 2, y, zz - t / 2, t, L[1], t, c, 1);
    if (arrow) { const mx = (x + X) / 2, mz = (z + Z) / 2; b.cyl(mx, arrow + .3, mz, .001, .8, K.gold, 4, "y", .46); }
    return b.geo();
  }
  function glowGeo() { const P = [], U = [], f = (x, z, r, y) => { P.push(x - r, y, z + r, x + r, y, z + r, x + r, y, z - r, x - r, y, z + r, x + r, y, z - r, x - r, y, z - r); U.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); };
    LAMPS.forEach(([x, z, s], i) => f(x + s * 1.5, z, i ? 3.3 : 2.1, .045 + i * .002)); f(4.5, 4.3, 4, H + .03); f(13.5, 4.3, 4, H + .032);
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute("uv", new T.BufferAttribute(new Float32Array(U), 2)); return g; }
  function paintGlow() { const c = canvas(128, 128), g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 2, 64, 64, 63); r.addColorStop(0, "rgba(255,214,120,.42)"); r.addColorStop(.5, "rgba(255,205,100,.14)"); r.addColorStop(1, "rgba(255,200,90,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return c; }

  // ---------- az élő jelenet ----------
  function world(o, host, fail) {
    const S = { night: false, boxes: [], docks: [], sel: null, hits: null };
    const cv = document.createElement("canvas"); cv.setAttribute("role", "img");
    host.wrap.prepend(cv);
    const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: "default", failIfMajorPerformanceCaveat: OPT.caveat });
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, 1, 200), trash = [];
    const keep = x => { trash.push(x); return x; };
    const lam = p => keep(new T.MeshLambertMaterial(p)), mesh = (g, m, cast, recv) => { const x = new T.Mesh(keep(g), m); x.castShadow = cast; x.receiveShadow = recv; x.matrixAutoUpdate = false; scene.add(x); return x; };
    mesh(scenery(), lam({ vertexColors: true }), true, true);
    const glass = keep(new T.MeshBasicMaterial({ vertexColors: true })); mesh(lights(), glass, false, false);
    const sc = canvas(2048, 1024), st = keep(tex(sc)); paintSigns(sc); const signM = lam({ map: st, emissiveMap: st, emissive: "#000000", transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }); mesh(signGeo(), signM, false, true);
    const glow = mesh(glowGeo(), keep(new T.MeshBasicMaterial({ map: keep(tex(paintGlow())), transparent: true, depthWrite: false, blending: T.AdditiveBlending })), false, false);
    const boxT = keep(tex(paintBoxes())), boxM = lam({ map: boxT, emissiveMap: boxT, emissive: "#000000" }), MAX = 3 * 2 * COLS * 6;
    const inst = STATES.map((_, i) => { const m = new T.InstancedMesh(keep(boxGeo(i)), boxM, MAX); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; m.setColorAt(0, new T.Color(1, 1, 1)); scene.add(m); trash.push(m); return m; });
    const markM = keep(new T.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true })), hovM = keep(new T.MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: .65 }));
    const hemi = new T.HemisphereLight(), sun = new T.DirectionalLight(); scene.add(hemi, sun, sun.target);
    sun.position.set(-6 + 9, 24, 19); sun.target.position.set(9.5, 0, 8.5); sun.castShadow = true; sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
    const sh = sun.shadow.camera; sh.left = -17; sh.right = 17; sh.top = 15; sh.bottom = -15; sh.near = 2; sh.far = 52;
    const bulbs = BX.map(x => { const l = new T.PointLight("#ffd9a0", 17, 14, 1.6); l.position.set(x, H + 4.4, 5.6); l.visible = false; scene.add(l); return l; });
    // Hely a következő lépéseknek: { group, step(dt ms) → igaz, amíg mozog }. Csak valódi eseményre induljon el.
    const ACTORS = [];

    if (document.fonts && document.fonts.load) Promise.all([document.fonts.load(`800 90px Fraunces`, "Matthew’s"), document.fonts.load(`700 90px "Bricolage Grotesque"`, "Úton")]).then(() => { if (!dead) { paintSigns(sc); st.needsUpdate = true; tagEls.forEach(e => e.r3w = e.r3s = 0); need(); } }).catch(() => {});

    // --- dobozok helye: dokkonként és soronként; ami nem fér ki, „+n”, de a kijelölt mindig látszik ---
    let L = new Map(), extra = [], anims = [], first = true, dead = false;
    function layout() {
      const m = new Map(); extra = [];
      BX.forEach((_, i) => ROWS.forEach((_, at) => { const l = S.boxes.filter(b => b.i === i && b.at === at), cap = CAP(at), hot = b => b.k === S.sel || (S.hits && S.hits.has(b.k));
        if (l.length > cap) { const show = l.slice(0, cap), rest = l.slice(cap).filter(hot); let p = cap - 1; for (const b of rest) { while (p >= 0 && hot(show[p])) p--; if (p < 0) break; show[p--] = b; } extra.push({ i, at, n: l.length - cap }); show.forEach((b, n) => m.set(b.k, { ...b, p: slot(i, at, n) })); }
        else l.forEach((b, n) => m.set(b.k, { ...b, p: slot(i, at, n) })); }));
      return m;
    }
    const RM = () => RMQ.matches, mat = new T.Matrix4(), col = new T.Color();
    function place(move) {
      const old = L; L = layout(); const now = performance.now(), go = move && !first && !RM() && seen && !document.hidden;
      const cur = k => { const a = anims.find(x => x.k === k); return a ? a.now : (old.get(k) || {}).p; }, next = [];
      if (go) {
        for (const [k, b] of L) { const f = cur(k); if (!f) next.push({ k, a: [b.p[0], b.p[1] + 3, b.p[2]], b: b.p, t0: now, ms: 750, drop: 1 }); else if (Math.hypot(f[0] - b.p[0], f[1] - b.p[1], f[2] - b.p[2]) > .02) next.push({ k, a: f, b: b.p, t0: now, ms: 1300 }); }
        for (const [k, b] of old) if (!L.has(k) && !S.boxes.some(x => x.k === k)) next.push({ k, a: b.p, b: b.p, t0: now, ms: 500, out: b });
      }
      next.forEach(a => a.now = a.a); anims = next; first = false; write(); tags(); need(true);
    }
    function write() {   // példányok mátrixa és színe
      const n = STATES.map(() => 0), put = (si, k, p, s = 1) => { const m = inst[si], i = n[si]++; if (i >= MAX) return; mat.makeScale(s, s, s).setPosition(p[0], p[1], p[2]); m.setMatrixAt(i, mat); col.setScalar(S.hits && !S.hits.has(k) && k !== S.sel ? .36 : 1); m.setColorAt(i, col); };
      for (const [k, b] of L) { const a = anims.find(x => x.k === k); put(SI[b.st], k, a ? a.now : b.p); }
      anims.forEach(a => a.out && put(SI[a.out.st], a.k, a.b, a.s ?? 1));
      inst.forEach((m, i) => { m.count = Math.min(n[i], MAX); m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
    }
    function stepBoxes(t) {
      if (!anims.length) return false;
      anims = anims.filter(a => { const k = clamp((t - a.t0) / a.ms, 0, 1), e = a.drop ? 1 - Math.pow(1 - k, 3) : ease(k); a.s = 1 - k; a.now = a.a.map((v, i) => v + (a.b[i] - v) * e); if (!a.drop && !a.out) a.now[1] += Math.sin(Math.PI * k) * 1.6; return k < 1; });
      write(); shadow = true; return true;
    }

    // --- kijelölés kerete ---
    const boundsOf = k => { const b = L.get(k); if (b) return [[b.p[0] - BW / 2 - .05, b.p[1] - .02, b.p[2] - BD / 2 - .05], [b.p[0] + BW / 2 + .05, b.p[1] + BH + .05, b.p[2] + BD / 2 + .05]];
      if (/^d:\d$/.test(k || "")) { const x = BX[+k[2]]; return [[x - 2.7, .05, D + .2], [x + 2.7, .06, YARD - .3]]; } const f = LIFTS[k]; return f ? [[f[0] - .1, H + .02, f[1] - .15], [f[0] + 2.85, H + 2.1, f[1] + 1.15]] : null; };
    const columnTop = k => { const b = L.get(k), box = boundsOf(k); let y = box[1][1]; if (b) for (const x of L.values()) if (x.p[0] === b.p[0] && x.p[2] === b.p[2]) y = Math.max(y, x.p[1] + BH); return y; };
    let selF = null, hovF = null, hov = null;
    const drop = f => { if (f) { scene.remove(f); f.geometry.dispose(); } return null; };
    function frame(k, m, arrow) { const b = k && boundsOf(k); if (!b) return null; const x = new T.Mesh(frameGeo(b[0], b[1], /^d/.test(k) ? .11 : .075, arrow && !/^d/.test(k) ? columnTop(k) : 0), m); x.renderOrder = 9; scene.add(x); return x; }
    const reframe = () => { selF = drop(selF); hovF = drop(hovF); selF = frame(S.sel, markM, true); if (hov && hov !== S.sel) hovF = frame(hov, hovM); };
    function hover(k, tip) { if (hov !== k) { hov = k; reframe(); need(); } cv.classList.toggle("is-hot", !!k); if (tip) { const r = k && rect(k); o.tip(r ? { dataset: { wk: k }, getBoundingClientRect: () => r } : null); } }

    let tagEls = [], keyEls = [];
    // --- kamera: irány (az, pol), nagyítás és nézett pont; alaphelyzetben az egész telep pont kifér ---
    const HOME = () => NARROW.matches ? { az: 20, pol: 47 } : { az: 27, pol: 49 };
    const V = { ...HOME(), z: 1, f: 0, t: [9, 1, 9], top: false }; let fly = null, vw = 1, vh = 1, seen = true;
    const FIT = [[-.3, H + WH + .1, -.3], [W, H + WH + .1, -.3], [-.3, H + WH + .1, D - .7], [GX0, 0, GZ0], [GX1, 0, GZ0], [GX0, 0, GZ1], [GX1, -.8, GZ1], [GX0, -.8, GZ1], [GX1, -.8, GZ0], [23, 2.6, -.6]];
    const basis = v => { const a = v.az * D2R, p = v.pol * D2R, sa = Math.sin(a), ca = Math.cos(a), sp = Math.sin(p), cp = Math.cos(p); return { d: [sp * sa, cp, sp * ca], r: [ca, 0, -sa], u: [-cp * sa, sp, -cp * ca] }; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    function fit(v) {   // a legkisebb távolság és középpont, amelynél minden FIT-pont a szabad területre esik
      const { d, r, u } = basis(v), ty = Math.tan(cam.fov * D2R / 2), tx = ty * vw / vh, { narrow, side, kh } = pad;
      const px = narrow ? { t: 54, b: 50, l: 6, r: 6 } : { t: side ? 26 : kh + 28, b: v.top || v.pol < 25 ? 58 : 14, l: 14, r: 14 };
      if (side) { const k = clamp((49 - v.pol) / 30, 0, 1); px.l += 218 * k; px.r += 218 * k; }
      const lim = [-1 + 2 * px.l / vw, 1 - 2 * px.r / vw, -1 + 2 * px.b / vh, 1 - 2 * px.t / vh]; let A = -1e9, B = 1e9, C = -1e9, E = 1e9;
      for (const q of FIT) { const X = dot(q, r), Y = dot(q, u), Z = dot(q, d); A = Math.max(A, X + lim[1] * tx * Z); B = Math.min(B, X + lim[0] * tx * Z); C = Math.max(C, Y + lim[3] * ty * Z); E = Math.min(E, Y + lim[2] * ty * Z); }
      const l = Math.max((A - B) / ((lim[1] - lim[0]) * tx), (C - E) / ((lim[3] - lim[2]) * ty)), ox = (A - lim[1] * tx * l + B - lim[0] * tx * l) / 2, oy = (C - lim[3] * ty * l + E - lim[2] * ty * l) / 2;
      return { l, c: [0, 1, 2].map(i => r[i] * ox + u[i] * oy), up: (px.t - px.b) / 2, k: 2 * ty / vh };
    }
    function aim() {
      const h = fit(V), { d, u } = basis(V), t = h.c.map((x, i) => x + (V.t[i] - x) * V.f), l = h.l / V.z, o1 = h.up * h.k * l * V.f; t.forEach((_, i) => t[i] += u[i] * o1);   // a kártyák alatti szabad rész közepére
      cam.aspect = vw / vh; cam.near = Math.max(.5, l - 45); cam.far = l + 60; cam.position.set(...t.map((x, i) => x + d[i] * l)); cam.up.set(...u); cam.lookAt(...t); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      cv.classList.toggle("is-flat", V.top); cv.classList.toggle("is-near", V.z > 1.01);
    }
    function flyTo(to, ms = 1100) {
      if (V.f < .01 && to.t) V.t = to.t.slice();
      const a = { ...V, t: V.t.slice() }, g = goal(); to = { az: g.az, pol: g.pol, t: a.t, ...to };
      if (RM() || !seen || document.hidden || !ms) { Object.assign(V, to); fly = null; return need(); }
      fly = { a, b: { ...a, ...to }, t0: performance.now(), ms }; need();
    }
    function stepFly(t) { if (!fly) return false; const k = clamp((t - fly.t0) / fly.ms, 0, 1), e = ease(k), { a, b } = fly; for (const q of ["az", "pol", "z", "f"]) V[q] = a[q] + (b[q] - a[q]) * e; V.t = a.t.map((x, i) => x + (b.t[i] - x) * e); if (k >= 1) fly = null; return !!fly; }
    const goal = () => fly ? fly.b : V;
    const home = (ms, keepDir) => flyTo({ ...(V.top ? { az: 0, pol: .01 } : keepDir ? {} : HOME()), z: 1, f: 0 }, ms);
    const own = () => { fly = null; };
    function setTop(on) { if (V.top === on) return; V.top = on; host.sw.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", (b.dataset.view === "top") === on)); flyTo(on ? { az: 0, pol: .01 } : HOME(), 900); }
    function focusOn(keys) {
      const bs = keys.map(boundsOf).filter(Boolean); if (!bs.length) return;
      const lo = [0, 1, 2].map(i => Math.min(...bs.map(b => b[0][i]))), hi = [0, 1, 2].map(i => Math.max(...bs.map(b => b[1][i]))), span = Math.max(hi[0] - lo[0], (hi[2] - lo[2]) * 1.2, 1), t = lo.map((v, i) => (v + hi[i]) / 2);
      const full = NARROW.matches ? 20 : 26; flyTo({ t, f: 1, z: clamp(full / (span + (NARROW.matches ? 4.2 : 8)), 1, NARROW.matches ? 4 : 2.7) });
    }
    function zoomBy(f) { const g = goal(), z = clamp(g.z * f, 1, 6); fly = null; const c = V.f < .01 ? fit(V).c : null; if (c) { V.t = c; } flyTo({ z, f: z <= 1.01 ? 0 : 1, t: V.t.slice() }, 260); }
    function pan(dx, dy) { if (V.z <= 1.01) return; const h = fit(V), { r, u } = basis(V), k = 2 * Math.tan(cam.fov * D2R / 2) * h.l / V.z / vh, c = h.c.map((x, i) => x + (V.t[i] - x) * V.f);
      const n = c.map((x, i) => x - r[i] * dx * k + u[i] * dy * k); V.t = [clamp(n[0], GX0, GX1), clamp(n[1], -6, 9), clamp(n[2], GZ0, GZ1)]; V.f = 1; }

    // --- rajzolás: csak ha kell; ha a lap rejtve van vagy kigörgettük, áll ---
    let pad = { narrow: false, side: false, kh: 0 }, raf = 0, shadow = true, dirty = false, last = 0, slow = [], strikes = 0, warm = 0, count = 0;
    function need(s) { if (s) shadow = true; dirty = true; if (!raf && !dead && seen && !document.hidden) raf = requestAnimationFrame(tick); }
    function tick(t) {
      raf = 0; if (dead) return; dirty = false; t = performance.now();
      // lassú gép: először kisebb felbontás, ha az sem elég, a rajzolt jelenet jön vissza
      const mv = [stepFly(t), stepBoxes(t), ...ACTORS.map(a => a.step(last ? t - last : 16))].some(Boolean);
      if (stepBoxesEnd !== !!anims.length) { stepBoxesEnd = !!anims.length; if (!anims.length) { reframe(); shadow = true; } }
      if (mv && last) { const dt = t - last; if (++warm > 2 && dt < 3000) { slow.push(dt); if (slow.length >= 6) { const m = slow.sort((a, b) => a - b)[2]; slow = []; if (m > OPT.slowMs) { if (!strikes++ && m < OPT.slowMs * 2.6) { R.setPixelRatio(1); size(); } else return fail("slow"); } } } }
      last = mv ? t : 0; paint(); if (mv) need();
    }
    let stepBoxesEnd = false;
    function paint() { if (vw < 2 || vh < 2) return; if (shadow) { R.shadowMap.needsUpdate = true; shadow = false; } aim(); R.render(scene, cam); count++; tags(true); }
    function size() { const w = host.wrap.clientWidth, h = host.wrap.clientHeight; if (!w || !h) return; vw = w; vh = h; const nw = NARROW.matches; pad = { narrow: nw, side: !nw && getComputedStyle(host.kpis).gridTemplateColumns.split(" ").length === 2, kh: host.kpis.offsetHeight }; tagEls.forEach(e => e.r3w = e.r3s = 0); const pr = strikes ? 1 : Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (w * h))); R.setPixelRatio(pr); R.setSize(w, h, false); need(); }
    function mood() {
      const n = S.night; hemi.color.set(n ? "#8fb4c9" : "#fffaf0"); hemi.groundColor.set(n ? "#1c3b2a" : "#cbbf93"); hemi.intensity = n ? .95 : 1.7; sun.color.set(n ? "#a9c6e6" : "#fff1d2"); sun.intensity = n ? .7 : 1.95;
      glass.color.set(n ? "#ffdf8c" : "#d5e6da"); glow.visible = n; bulbs.forEach(b => b.visible = n); boxM.emissive.set(n ? "#6a6a6a" : "#000000"); signM.emissive.set(n ? "#8a8a8a" : "#000000"); need(true);
    }

    // --- feliratok és billentyűzet: valódi gombok a kép fölött, a jelenethez igazítva ---
    const v3 = new T.Vector3(), proj = p => { v3.set(...p).project(cam); return [(v3.x + 1) / 2 * vw, (1 - v3.y) / 2 * vh]; };
    function rect(k) { const b = boundsOf(k); if (!b) return null; const c = cv.getBoundingClientRect(); let a = [1e9, 1e9, -1e9, -1e9]; for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) { const q = proj([b[x][0], b[y][1], b[z][2]]); a = [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[0]), Math.max(a[3], q[1])]; }
      return { left: c.left + a[0], top: c.top + a[1], width: a[2] - a[0], height: a[3] - a[1] }; }
        function tags(only) {
      if (!only) {
        const act = document.activeElement, foc = act && host.keys.contains(act) ? act.dataset.sel : null;
        host.tags.innerHTML = S.docks.map((d, i) => `<button type="button" class="r3__dock" data-sel="d:${i}" tabindex="-1" aria-pressed="${S.sel === "d:" + i}" title="${esc(d.n)}: ${esc(d.sub)}"><span>${esc(d.n)}</span><span>${esc(d.ab)}</span><b>${+d.all}</b></button>`).join("")
          + extra.map(e => `<button type="button" class="r3__more" data-sel="d:${e.i}" tabindex="-1" title="Még ${e.n} tétel – ${esc(DOCKN[e.i])}">+${e.n}</button>`).join("");
        const ks = [...S.docks.map((_, i) => "d:" + i), ...L.keys(), ...Object.keys(LIFTS)];
        host.keys.innerHTML = ks.map(k => { const it = o.item(k) || { t: k, l: [] }; return `<button type="button" data-sel="${esc(k)}" tabindex="-1">${esc([it.t, ...(it.l || [])].filter(Boolean).join(", "))}</button>`; }).join("");
        tagEls = [...host.tags.children]; keyEls = [...host.keys.children];
        const f = keyEls.find(b => b.dataset.sel === (foc || S.sel)) || keyEls[0]; if (f) { f.tabIndex = 0; if (foc) f.focus({ preventScroll: true }); }
        return;
      }
      const pos = tagEls.map((el, j) => { if (j < S.docks.length) { const [x, y] = proj(V.top ? [BX[j], H, D + .25] : [BX[j], H + (NARROW.matches ? 5.4 : 4.35), D - .3]); return { el, x, y, j }; } const e = extra[j - S.docks.length]; const [x, y] = proj(e.at ? [BX[e.i] + 2.5, 1.6, ROWS[e.at][0]] : [BX[e.i] + 2.05, H, D + .1]); return { el, x, y, j }; });
      // ha a teljes nevek egymásba érnének, a rövidítés (FB, BL, MF) marad, és a két szélső félrehúzódik
      const dk = pos.slice(0, S.docks.length), hit = (a, b) => Math.abs(a.y - b.y) < 26 ? (a.w + b.w) / 2 + 3 - Math.abs(a.x - b.x) : 0, wide = s => { host.tags.classList.toggle("is-short", s); dk.forEach(p => { const k = s ? "r3s" : "r3w"; p.w = p.el[k] ||= p.el.offsetWidth; }); };
      let sh = NARROW.matches; wide(sh); if (!sh && dk.some((p, i) => i && hit(dk[i - 1], p) > 0)) wide(true);
      if (dk.length === 3) { const a = hit(dk[0], dk[1]), b = hit(dk[2], dk[1]); if (a > 0) dk[0].x -= a; if (b > 0) dk[2].x += b; }
      for (const p of pos) { const w = p.w || p.el.offsetWidth, h = p.el.r3h = p.el.r3h || p.el.offsetHeight, x = p.x - w / 2, y = p.y - h / 2; p.el.style.visibility = V.z > 1.01 && (x < 0 || x + w > vw || (!pad.side && !pad.narrow && y < pad.kh + 18)) ? "hidden" : ""; p.el.style.transform = `translate(${Math.round(p.j < S.docks.length && V.z <= 1.01 ? clamp(x, 4, vw - w - 4) : x)}px,${Math.round(y)}px)`; }
      if (host.keys.contains(document.activeElement)) { const k = document.activeElement.dataset.sel; if (k !== S.sel && k === hov) hover(k, true); }
    }
    const inKeys = e => e.target.closest && e.target.closest(".r3__keys button");
    host.keys.addEventListener("focusin", e => { const b = inKeys(e); if (!b) return; keyEls.forEach(x => x.tabIndex = x === b ? 0 : -1); if (b.matches(":focus-visible")) hover(b.dataset.sel, true); });
    host.keys.addEventListener("focusout", () => hover(null, true));
    host.keys.addEventListener("keydown", e => { const i = keyEls.indexOf(e.target), n = keyEls.length, j = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key]; if (j == null || i < 0) return; e.preventDefault(); keyEls[(j + n) % n].focus({ preventScroll: true }); });

    // --- egér, ujj: húzás forgat (felülnézetben tol), csippentés nagyít; függőleges húzás telefonon az oldalt görgeti ---
    const ray = new T.Ray(), bb = new T.Box3(), hitP = new T.Vector3();
    function pick(cx, cy, loose) {
      const c = cv.getBoundingClientRect(), x = cx - c.left, y = cy - c.top; ray.origin.setFromMatrixPosition(cam.matrixWorld); ray.direction.set(x / vw * 2 - 1, 1 - y / vh * 2, .5).unproject(cam).sub(ray.origin).normalize();
      let best = null, bd = 1e9; for (const k of [...L.keys(), ...Object.keys(LIFTS)]) { const b = boundsOf(k); bb.min.set(...b[0]); bb.max.set(...b[1]); if (ray.intersectBox(bb, hitP)) { const d = hitP.distanceTo(ray.origin); if (d < bd) { bd = d; best = k; } } }
      if (!best && loose) { let m = 20; for (const [k, b] of L) { const q = proj([b.p[0], b.p[1] + BH / 2, b.p[2]]), d = Math.hypot(q[0] - x, q[1] - y); if (d < m) { m = d; best = k; } } }
      if (best) return best;
      for (const [yy, z0, z1] of [[H, 5.2, D], [0, D, YARD]]) { const t = (yy - ray.origin.y) / ray.direction.y; if (t <= 0) continue; const px = ray.origin.x + ray.direction.x * t, pz = ray.origin.z + ray.direction.z * t; if (pz >= z0 && pz <= z1) { const i = BX.findIndex(b => Math.abs(px - b) < 2.75); if (i >= 0) return "d:" + i; } }
      return null;
    }
    const pts = new Map(); let moved = false, drag = null, pinch = null;
    const mid = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
    cv.addEventListener("pointerdown", e => { if (pts.size === 0) moved = false; pts.set(e.pointerId, [e.clientX, e.clientY]); drag = [e.clientX, e.clientY]; if (pts.size === 2) pinch = mid(); });
    cv.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) { if (e.pointerType === "mouse") { const k = pick(e.clientX, e.clientY); if (k !== hov) hover(k, true); } return; }
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch) { const m = mid(); own(); moved = true; if (V.f < .01) V.t = fit(V).c; V.z = clamp(V.z * m.d / pinch.d, 1, 6); V.f = V.z > 1.01 ? 1 : 0; pan(m.x - pinch.x, m.y - pinch.y); pinch = m; return need(); }
      if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) { moved = true; own(); hover(null, true); try { cv.setPointerCapture(e.pointerId); } catch {} cv.classList.add("is-drag"); }
      drag = [e.clientX, e.clientY];
      if (V.top || e.shiftKey || e.buttons === 2) pan(dx, dy); else { V.az = clamp(V.az - dx * .28, -8, 74); V.pol = clamp(V.pol - dy * .2, 24, 68); } need();
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (pts.size) drag = [...pts.values()][0].slice(); else { drag = null; cv.classList.remove("is-drag"); } };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", e => { if (e.pointerType === "mouse" && !pts.size) hover(null, true); });
    cv.addEventListener("click", e => { if (moved) { moved = false; return; } const k = pick(e.clientX, e.clientY, true); hover(null, true); o.select(k); });
    cv.addEventListener("contextmenu", e => { if (moved) e.preventDefault(); });
    cv.addEventListener("wheel", e => { if (!e.ctrlKey) return; e.preventDefault(); own(); if (V.f < .01) V.t = fit(V).c; V.z = clamp(V.z * Math.exp(-e.deltaY * .01), 1, 6); V.f = V.z > 1.01 ? 1 : 0; need(); }, { passive: false });   // a sima görgetés az oldalé
    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); if (!dead) fail("lost"); });

    const vis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0; } else if (dirty || fly || anims.length) need(); };
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver(es => { const n = es[es.length - 1].isIntersecting; if (n === seen) return; seen = n; if (!n) { cancelAnimationFrame(raf); raf = 0; last = 0; } else need(); }); io.observe(host.wrap);
    const ro = new ResizeObserver(() => { size(); }); ro.observe(host.wrap); ro.observe(host.kpis);
    const nar = () => { if (!V.top && V.f < .01) Object.assign(V, HOME()); tags(); need(); }; NARROW.addEventListener("change", nar);

    sun.shadow.mapSize.set(NARROW.matches ? 1024 : 2048, NARROW.matches ? 1024 : 2048); size(); let intro = true;
    return {
      draw(d) {
        const night = S.night; S.night = d.night; S.docks = d.docks; if (first || night !== d.night) mood();
        const sig = JSON.stringify([d.boxes, d.docks]); if (sig !== S.sig) { S.sig = sig; S.boxes = d.boxes; place(true); reframe(); }
        cv.setAttribute("aria-label", `Élő 3D raktár: ${d.boxes.length} tétel a három dokknál`);
        if (intro) { intro = false; if (!RM() && !fly) { Object.assign(V, { az: HOME().az + 16, pol: 40, z: 1.22 }); home(1500); } }
      },
      marks(sel, hits) {
        const hs = hits ? hits.join("|") : null, sNew = sel !== S.sel, hNew = hs !== S.hs; if (!sNew && !hNew) return;
        const was = S.sel; S.sel = sel; S.hs = hs; S.hits = hits ? new Set(hits) : null; place(false); reframe();
        if (sNew && sel) focusOn([sel]); else if (hNew && hits && hits.length) focusOn(hits.filter(k => L.has(k))); else if ((sNew && was && !hits && !NARROW.matches) || (hNew && !hits && !sel)) home(900, true);   // telefonon a részletek lapja takar, ezért bezárás után a doboznál maradunk
      },
      zoom(w) { w === "reset" ? home(700) : zoomBy(w === "in" ? 1.4 : 1 / 1.4); }, setTop,
      stats: () => ({ calls: R.info.render.calls, tris: R.info.render.triangles, geos: R.info.memory.geometries, tex: R.info.memory.textures, frames: count, busy: !!(raf || fly || anims.length), pr: R.getPixelRatio(), view: { ...V }, shown: L.size, extra: extra.slice(), at: k => { const b = L.get(k); return b && proj([b.p[0], b.p[1] + BH / 2, b.p[2] + BD / 2]); } }),
      lose: () => R.forceContextLoss(),
      dispose() { dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener("visibilitychange", vis); NARROW.removeEventListener("change", nar); drop(selF); drop(hovF); trash.forEach(x => x.dispose()); sun.shadow.dispose(); R.dispose(); R.forceContextLoss(); cv.remove(); },
    };
  }

  // ---------- keret: betöltés kijelöléssel, tartalék, felszabadítás ----------
  function create(o) {
    let on = null, W3 = null, host = null, seq = 0, data = null, mk = null;
    const WHY = { nogl: "Ezen a gépen a böngésző nem tud 3D-t rajzolni, ezért a rajzolt raktárat látod.", load: "A 3D raktár most nem töltődött be, ezért a rajzolt raktárat látod.", lost: "A 3D kép megszakadt, ezért a rajzolt raktárat látod.", slow: "A 3D raktár itt akadozna, ezért a rajzoltat látod." };
    const main = o.stage.parentNode; let note = null;
    const say = why => { if (note) note.remove(); note = null; if (!why) return; note = document.createElement("p"); note.className = "r3__note"; note.setAttribute("role", "status"); note.innerHTML = `${WHY[why]} <button class="linkbtn" type="button">3D újra</button>`; o.stage.after(note);
      note.querySelector("button").addEventListener("click", () => { say(null); on = why === "nogl" ? hasGL() : true; if (!on) return say("nogl"); o.redraw(); }); };
    function drop() { seq++; if (W3) W3.dispose(); W3 = null; if (host) { host.wrap.remove(); host.lg.remove(); } host = null; o.stage.classList.remove("r3-on"); o.svg.toggleAttribute("hidden", false); o.tip(null); }
    function fail(why) { if (on === false) return; on = false; drop(); setTimeout(() => { say(why); o.redraw(); }); }
    function build() {
      const wrap = document.createElement("div"); wrap.className = "r3";
      wrap.innerHTML = `<p class="r3__wait">A 3D raktár töltődik…</p><div class="r3__tags"></div><div class="r3__keys" role="group" aria-label="A raktár dobozai és dokkjai – a nyilakkal lépkedhetsz, Enterrel megnyitod a részleteket"></div>
        <div class="r3__sw" role="group" aria-label="Nézet"><button type="button" data-view="3d" aria-pressed="true">3D</button><button type="button" data-view="top" aria-pressed="false">Felülnézet</button></div>`;
      const lg = document.createElement("ul"); lg.className = "r3__lg"; lg.setAttribute("aria-label", "Jelmagyarázat");
      const q = s => wrap.querySelector(s); host = { wrap, lg, tags: q(".r3__tags"), keys: q(".r3__keys"), sw: q(".r3__sw"), kpis: o.stage.querySelector(".whd__kpis") };
      host.sw.addEventListener("click", e => { const b = e.target.closest("[data-view]"); if (b && W3) W3.setTop(b.dataset.view === "top"); });
      o.svg.toggleAttribute("hidden", true); o.svg.after(wrap); o.stage.after(lg); o.stage.classList.add("r3-on"); wrap.r3 = () => W3;   // a próbák ezen át látják
      const my = seq; load().then(() => { if (my !== seq) return; q(".r3__wait").remove(); try { W3 = world(o, host, fail); W3.draw(data); if (mk) W3.marks(...mk); } catch (e) { console.warn("3D raktár:", e && e.message); fail("nogl"); } }, () => { if (my === seq) fail("load"); });
    }
    function legend() { const n = {}; data.boxes.forEach(b => n[b.st] = (n[b.st] || 0) + 1);
      host.lg.innerHTML = STATES.map(s => `<li class="${n[s.k] ? "" : "is-0"}"><i style="background:${s.c}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="${s.i}" d="${s.d}"/></svg></i><span>${s.n}${s.k === "done" ? " (7 nap)" : ""}</span><b>${n[s.k] || 0}</b></li>`).join(""); }
    return {
      get on() { if (on == null) { on = hasGL(); if (!on) setTimeout(() => say("nogl")); } return on; },
      draw(d) { data = d; if (!host) build(); legend(); if (W3) W3.draw(d); },
      marks(sel, hits) { mk = [sel, hits]; if (W3) W3.marks(sel, hits); },
      zoom(w) { if (W3) W3.zoom(w); },
      stats: () => W3 && W3.stats(),
      close() { drop(); data = mk = null; on = null; say(null); },
    };
  }
  return { create };
})();
