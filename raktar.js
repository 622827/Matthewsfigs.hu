/* Izometrikus raktár-jelenet (SVG + SMIL/CSS animáció) és a hozzá tartozó kamera.
   Közös a csomagoldalon (csomagok.html) és a nyilvános rendelésoldalon (rendeles.html); adatot nem tölt be és nem ismer.

   MFRaktar.scene(m, o) → az <svg> tartalma szövegként
     m: { open, staged, shelf, dock, road, locker } – tömbök; az elemeket a jelenet nem értelmezi, csak továbbadja
     o.night, o.docks (3 hely: {p}|{o}|{}), o.lifts ([{on}, {on}])
     o.item(fajta, elem, hely) → kulcs · o.hit(kulcs, svg) → svg · o.dock(i, d) → kulcs · o.liftHit(kulcs, svg) → svg · o.kind(p) → "create" | "transit" | "problem" | …
     o.busy: a raktár dolgozik (alapból: ha van nyitott rendelés) · o.pins / o.nums === false: nincsenek gombostűk / dokkszámok; o.nums lehet 3 rövid felirat is · o.mark(p): ezt a kamiont jelöljük · o.txt: feliratok más nyelven
   MFRaktar.view(svg, stage, o) → nagyítás, húzás, odarepülés, és szünet, ha nem látszik (o.box: a teljes kép kerete, o.onHover, o.onTap, o.onUser)
   MFRaktar.daynight(onChange) → { night, toggle() }: napnyugtától napkeltéig éjszaka (Budapest); a kézi váltás a következő napkeltéig / napnyugtáig él */
window.MFRaktar = (() => {
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let NIGHT = false;
  const TXT = { wait: "VÁR", name: "RAKTÁR", board: "LEGO® figurák és szettek", locker: "Automata" };
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const VW = 908, VH = 655, U = 20, IC = U * .866, IS = U * .5, OX = 428, OY = 215, DOCK_Y = [1.9, 4.2, 6.5];
  const P = (x, y, z = 0) => [OX + (x - y) * IC, OY + (x + y) * IS - z * U];
  const rnd = a => { const v = Math.sin(a * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const hx = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const NT = hx("#06170d"), CC = {};
  const col = c => c[0] === "!" ? c.slice(1) : !NIGHT || c[0] !== "#" ? c
    : CC[c] ||= "#" + hx(c).map((v, i) => Math.round(v * .38 + NT[i] * .62).toString(16).padStart(2, "0")).join("");
  const lit = (day, night) => NIGHT ? "!" + night : day;
  const n1 = v => v.toFixed(1);
  const pt = a => a.map(p => n1(p[0]) + "," + n1(p[1])).join(" ");
  const poly = (a, f, x = "") => `<polygon points="${pt(a)}" fill="${col(f)}"${x}/>`;
  const line = (a, c, w = 1, x = "") => `<polyline points="${pt(a)}" fill="none" stroke="${col(c)}" stroke-width="${w}"${x}/>`;
  const flat = (x, y, w, d, z = 0) => [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)];
  const faceY = (x, y, w, z, h) => [P(x, y, z), P(x + w, y, z), P(x + w, y, z + h), P(x, y, z + h)];   // y = állandó sík
  const faceX = (x, y, d, z, h) => [P(x, y, z), P(x, y + d, z), P(x, y + d, z + h), P(x, y, z + h)];   // x = állandó sík
  const cube = (x, y, z, w, d, h, c) => poly(faceY(x, y + d, w, z, h), c[1]) + poly(faceX(x + w, y, d, z, h), c[2]) + poly(flat(x, y, w, d, z + h), c[0]);
  const onY = (x, y, z) => `matrix(.866,.5,0,1,${P(x, y, z).map(n1)})`;
  const onX = (x, y, z) => `matrix(.866,-.5,0,1,${P(x, y, z).map(n1)})`;
  const onG = (x, y) => `matrix(.866,.5,-.866,.5,${P(x, y, .02).map(n1)})`;   // a talajra festve
  // Feliratok: a hosszuk az oldal betűtípusaival mért természetes szélesség (em), a felület hasznos szélességére (w, egység × 20) korlátozva –
  // így akkor sem lógnak ki, ha más, szélesebb betűtípus töltődik be
  const NAME = "Matthew's Fig Supply Co.", EM = { [NAME]: 12.61, "Foxpost": 3.93, "RAKTÁR": 4.7, "WAREHOUSE": 7.13, "LEGO® figurák és szettek": 12.2, "LEGO® minifigures & sets": 12.33, "Automata": 4.81, "Locker": 3.3, "VÁR": 1.97, "WAIT": 2.5, "P": .66 };
  const txt = (tf, t, sz, c, w = 0, x = "") => { const e = (EM[t] || 0) * sz, l = w ? Math.min(e || w, w) : e;
    return `<text transform="${tf}" font-size="${sz}" font-weight="800" fill="${col(c)}"${l ? ` textLength="${n1(l)}" lengthAdjust="spacingAndGlyphs"` : ""}${x}>${t}</text>`; };
  const dot = (x, y, z, r, c, x2 = "") => { const [a, b] = P(x, y, z); return `<circle cx="${n1(a)}" cy="${n1(b)}" r="${r}" fill="${col(c)}"${x2}/>`; };
  const shadow = (x, y, w, d, h) => poly(flat(x + .05, y + .05, w + h * .5, d + h * .18, .006), "rgba(10,33,17,.10)");
  const FONT = ` font-family="Fraunces,Georgia,serif"`, MID = ` text-anchor="middle"`;
  const KC = { green: ["#2b5c3c", "#12321b", "#0a2111"], gold: ["#ffdc55", "#f7c600", "#d9a300"], kraft: ["#ecdaae", "#d6bd84", "#bea165"],
    kraft2: ["#f4e8c8", "#e1cc9b", "#c9b07c"], kraft3: ["#e0c287", "#c6a562", "#ab8b4c"], crate: ["#3f7a4f", "#2b5c3c", "#1f4a2b"],
    white: ["#ffffff", "#f1ecd8", "#dbd2b1"], wood: ["#d8b57c", "#b38b52", "#94713f"], steel: ["#5f6f60", "#3b4a3e", "#2a362d"],
    conc: ["#efe8cf", "#dcd2b0", "#c9bd95"], beam: ["#e9d6a4", "#f2c200", "#c99a00"], hedge: ["#3f7a4f", "#2b5c3c", "#1f4a2b"],
    roof: ["#2f6342", "#1d4a2c", "#143a22"], wall: ["#f5eed8", "#e8dfc0", "#d5c9a2"], glass: ["#cfe6d6", "#a9cdb6", "#8fb89d"],
    wrap: ["#fbf8ee", "#ebe5d0", "#d8d0b4"], fig: ["#a873c9", "#8a4fb0", "#6f3c91"], cream: ["#fffdf4", "#efe8cf", "#ddd3b2"] };
  const ICO = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', home: '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-8h10v8M7 17h10"/>',
    orders: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM8 11h8M8 15h5"/>', box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
    stock: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    gear: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    truck: '<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', pin: '<path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    lift: '<path d="M3 18V9h6l3 5v4"/><path d="M15 4v14h6"/><circle cx="5.5" cy="18.5" r="1.8"/><circle cx="11" cy="18.5" r="1.8"/>',
    dock: '<path d="M3 21V8l9-4 9 4v13"/><path d="M7 21v-9h10v9M7 15h10M7 18h10"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
    reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 1.6-7.4L4 10"/>' };
  const ic = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]}</svg>`;

  // --- SMIL segédek: a dokumentum idővonala folyamatos, így újrarajzoláskor sem ugrálnak a mozgások ---
  const anim = (attr, vals, kt, dur, beg, x = "") => RM ? "" : `<animate attributeName="${attr}" values="${vals}" keyTimes="${kt}" dur="${dur}s" begin="${n1(beg)}s" repeatCount="indefinite"${x}/>`;
  const kts = (ts, dur) => ts.map(t => (t / dur).toFixed(4)).join(";");
  function route(bx, by, nodes, dur, beg) {
    const b = P(bx, by), q = nodes.map(n => { const p = P(n.x, n.y, n.z || 0); return [p[0] - b[0], p[1] - b[1]]; });
    const len = [0]; for (let i = 1; i < q.length; i++) len.push(len[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
    const L = len[len.length - 1] || 1, kt = kts(nodes.map(n => n.t), dur);
    return {
      motion: RM ? "" : `<animateMotion dur="${dur}s" begin="${n1(beg)}s" repeatCount="indefinite" calcMode="linear" path="M${q.map(p => n1(p[0]) + "," + n1(p[1])).join(" L")}" keyPoints="${len.map(l => (l / L).toFixed(4)).join(";")}" keyTimes="${kt}"/>`,
      vis: s => RM ? "" : `<animate attributeName="visibility" dur="${dur}s" begin="${n1(beg)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="${kt}" values="${nodes.map((n, i) => ((nodes[i + 1] || n).s === s ? "visible" : "hidden")).join(";")}"/>`,
    };
  }
  const ring = (x, y, r) => { const [a, b] = P(x, y, .03), e = `cx="${n1(a)}" cy="${n1(b)}" rx="${n1(r * IC * 1.5)}" ry="${n1(r * IS * 1.5)}"`; return `<ellipse class="wh-rip" ${e}/><ellipse class="wh-ring" ${e}/>`; };
  const pin0 = (x, y, z, c = "#ffcd03", t = "") => { const [a, b] = P(x, y, z);
    return `<g transform="translate(${n1(a)},${n1(b)})"><g class="wh-bob" style="animation-delay:-${n1(rnd(x + y) * 2.4)}s"><ellipse cy="2" rx="5" ry="2" fill="rgba(10,33,17,.18)"/><path d="M0 0C-5-6-9-10-9-15a9 9 0 1 1 18 0c0 5-4 9-9 15z" fill="${c}" stroke="#12321b" stroke-width="1.5"/>${t !== "" ? `<text y="-11.4" text-anchor="middle" font-size="10" font-weight="800" fill="#12321b">${t}</text>` : `<circle cy="-15" r="3.2" fill="#12321b"/>`}</g></g>`; };
  const badge = (x, y, z, n) => { const [a, b] = P(x, y, z);
    return `<g transform="translate(${n1(a)},${n1(b)})"><rect x="-17" y="-11" width="34" height="22" rx="11" fill="#12321b" stroke="#ffcd03" stroke-width="1.5"/><text y="4.5" text-anchor="middle" font-size="12" font-weight="800" fill="#ffcd03">+${n}</text></g>`; };
  const tree = (x, y, r = 1) => { const [a, b] = P(x, y), k = rnd(x * 3 + y);
    return `<ellipse cx="${n1(a + 6 * r)}" cy="${n1(b + 2)}" rx="${n1(15 * r)}" ry="${n1(6 * r)}" fill="rgba(10,33,17,.13)"/><rect x="${n1(a - 2)}" y="${n1(b - 15 * r)}" width="4" height="${n1(15 * r)}" fill="${col("#8e6c3f")}"/>`
      + `<circle cx="${n1(a)}" cy="${n1(b - 24 * r)}" r="${n1(12.5 * r)}" fill="${col(k > .5 ? "#1f4a2b" : "#24573a")}"/><circle cx="${n1(a + 5 * r)}" cy="${n1(b - 21 * r)}" r="${n1(8 * r)}" fill="${col("#173d24")}"/><circle cx="${n1(a - 4 * r)}" cy="${n1(b - 28 * r)}" r="${n1(6.5 * r)}" fill="${col("#3a7a4e")}"/>`; };
  const lamp = (x, y) => { const [a, b] = P(x, y, 2.55);
    return cube(x, y, 0, .09, .09, 2.5, KC.steel) + `<path d="M${n1(a)} ${n1(b)}q7 -4 12 1" fill="none" stroke="${col("#3b4a3e")}" stroke-width="2"/><circle cx="${n1(a + 12)}" cy="${n1(b + 2)}" r="3.4" fill="${col(lit("#c9c2a4", "#ffe27a"))}"/>`; };
  const person = (x, y, z, c) => { const [a, b] = P(x, y, z);
    return `<ellipse cx="${n1(a)}" cy="${n1(b)}" rx="4.5" ry="2" fill="rgba(10,33,17,.22)"/><rect x="${n1(a - 2.4)}" y="${n1(b - 6)}" width="1.9" height="6" rx=".8" fill="${col("#2a2c24")}"/><rect x="${n1(a + .5)}" y="${n1(b - 6)}" width="1.9" height="6" rx=".8" fill="${col("#2a2c24")}"/>`
      + `<rect x="${n1(a - 3.3)}" y="${n1(b - 13.6)}" width="6.6" height="8.6" rx="2.6" fill="${col(c)}"/><circle cx="${n1(a)}" cy="${n1(b - 16.4)}" r="2.9" fill="${col("#e9c39b")}"/><path d="M${n1(a - 3.1)} ${n1(b - 16.9)}a3.1 3.1 0 0 1 6.2 0z" fill="${col("#ffcd03")}"/>`; };
  const obox = (x, y, z, w, d, h) => cube(x, y, z, w, d, h, KC.gold) + poly(flat(x + w / 2 - .06, y, .12, d, z + h), "#fff3b8") + poly(faceY(x + .1, y + d, .3, z + .12, .2), "#fffdf4");
  function stock(x, y, z, d, seed, room = 1.1) {
    if (rnd(seed) < .12) return "";
    let s = "", cx = x + .06;
    const n = 1 + Math.floor(rnd(seed + 1) * 3);
    for (let k = 0; k < n; k++) {
      const w = .26 + rnd(seed + k * 3) * .3, h = .22 + rnd(seed + k * 5) * .36, dd = Math.min(d - .1, .42 + rnd(seed + k * 9) * .25);
      if (cx + w > x + room) break;
      const c = rnd(seed + k * 7) < .14 ? KC.crate : [KC.kraft, KC.kraft2, KC.kraft3][Math.floor(rnd(seed + k * 11) * 3)];
      s += cube(cx, y + (d - dd) / 2, z, w, dd, h, c);
      if (h < .34 && rnd(seed + k * 13) > .5) s += cube(cx + .03, y + (d - dd) / 2 + .03, z + h, w - .06, dd - .06, .18, KC.kraft2);
      cx += w + .04;
    }
    return s;
  }
  // targonca két nézetben (x: hossza az x tengely mentén, y: az y mentén); a villa és a rakomány külön animálható
  function forklift(bx, by, dir, part) {
    const C = (a, b, z, la, lb, h, c) => dir === "x" ? cube(bx + a, by + b, z, la, lb, h, c) : cube(bx + b, by + a, z, lb, la, h, c);
    const D = (a, b, z, r, c, x) => dir === "x" ? dot(bx + a, by + b, z, r, c, x) : dot(bx + b, by + a, z, r, c, x);
    if (part === "forks") return C(1.15, .14, .12, .6, .08, .04, KC.steel) + C(1.15, .48, .12, .6, .08, .04, KC.steel);
    if (part === "cargo") return C(1.18, .1, .17, .56, .52, .45, KC.kraft);
    let s = (dir === "x" ? shadow(bx - .05, by, 1.8, .72, .6) : shadow(by * 0 + bx, by - .05, .72, 1.8, .6));
    s += D(.25, .72, .14, 4, "#1d1f18") + D(.9, .72, .14, 4, "#1d1f18");
    s += C(-.05, .05, .1, .3, .6, .62, KC.green) + C(.25, 0, .1, .8, .7, .42, KC.gold);
    for (const [a, b] of [[.3, .05], [.85, .05], [.3, .6], [.85, .6]]) s += C(a, b, .52, .06, .06, .85, KC.steel);
    s += C(.27, 0, 1.37, .68, .72, .06, KC.steel) + C(1.06, .1, .1, .09, .5, 1.5, KC.steel);
    if (NIGHT) s += dir === "x" ? poly(flat(bx + 1.75, by + .05, 1.2, .6, .02), "!rgba(255,230,140,.22)") : poly(flat(bx + .05, by + 1.75, .6, 1.2, .02), "!rgba(255,230,140,.22)");
    return s;
  }
  function truckX(x, y) {   // fülke +x felé
    let s = shadow(x, y, 3.1, 1, 1.2) + cube(x, y, .3, 2.3, 1, 1.25, KC.white) + poly(faceY(x, y + 1, 2.3, .3, .13), "#ffcd03");
    s += cube(x + 2.3, y + .07, .3, .78, .86, .92, KC.green) + poly(faceX(x + 3.08, y + .17, .66, .78, .3), lit("#bfe3cc", "#2a4a36"));
    s += txt(onY(x + 1.15, y + 1, .84), "Foxpost", 9, "#12321b", 37, MID);
    for (const w of [.45, 1.85, 2.72]) s += dot(x + w, y + 1, .22, 5, "#1d1f18") + dot(x + w, y + 1, .22, 2, "#8a8d80");
    if (NIGHT) s += poly(flat(x + 3.08, y + .1, 1.3, .8, .02), "!rgba(255,230,140,.26)") + dot(x + 3.08, y + .25, .5, 2.2, "!#fff3b0") + dot(x + 3.08, y + .78, .5, 2.2, "!#fff3b0");
    return s;
  }
  function truckY(x, y, big) {   // fülke +y felé
    const L = big ? 2.3 : 2.1, w = big ? 1 : .95;
    let s = shadow(x, y, w, L + .7, 1.2) + cube(x, y, .3, w, L, big ? 1.25 : 1.1, KC.white) + poly(faceX(x + w, y, L, .3, .12), "#ffcd03");
    s += cube(x + .06, y + L, .3, w - .12, .7, .86, KC.green) + poly(faceY(x + .15, y + L + .7, w - .3, .74, .28), lit("#bfe3cc", "#2a4a36"));
    s += txt(onX(x + w, y + L / 2, big ? .84 : .78), "Foxpost", big ? 9 : 8.2, "#12321b", big ? 37 : 33, MID);
    for (const t of [.35, L - .35, L + .38]) s += dot(x + w, y + t, .2, 4.4, "#1d1f18") + dot(x + w, y + t, .2, 1.8, "#8a8d80");
    if (NIGHT) s += poly(flat(x + .05, y + L + .7, w - .1, 1.3, .02), "!rgba(255,230,140,.26)") + dot(x + .2, y + L + .7, .5, 2, "!#fff3b0") + dot(x + w - .2, y + L + .7, .5, 2, "!#fff3b0");
    return s;
  }
  const car = (x, y, c) => shadow(x, y, .75, 1.45, .6) + cube(x, y, .15, .75, 1.45, .38, c) + cube(x + .06, y + .38, .53, .63, .68, .3, NIGHT ? KC.steel : KC.glass)
    + dot(x + .75, y + .3, .14, 3, "#1d1f18") + dot(x + .75, y + 1.15, .14, 3, "#1d1f18");

  // --- a jelenet ---
  // m: { open, staged, shelf, dock, road, locker } – o: az adatfüggő részek (l. a fájl elején)
  function scene(m, o) {
    NIGHT = !!o.night;
    const { item, hit, kind } = o, L10 = { ...TXT, ...(o.txt || {}) }, pin = o.pins === false ? () => "" : pin0;
    const N = NIGHT, busy = o.busy ?? m.open.length > 0, calm = !busy && !m.road.length && !m.dock.length;
    const sv = m.staged.slice(0, 9), hv = m.shelf.slice(0, Math.max(0, 12 - sv.length)), more = m.open.length - sv.length - hv.length;
    const docks = o.docks, fls = o.lifts;
    let s = `<defs><radialGradient id="whGlow"><stop offset="0" stop-color="#ffe07a" stop-opacity=".55"/><stop offset="1" stop-color="#ffe07a" stop-opacity="0"/></radialGradient></defs><g class="wh-world">`;
    if (N) for (let i = 0; i < 46; i++) s += `<circle cx="${n1(rnd(i + 1) * VW)}" cy="${n1(rnd(i + 91) * 190)}" r="${n1(.5 + rnd(i + 7) * .9)}" fill="#f7f3e3" opacity="${n1(.25 + rnd(i + 3) * .55)}">${i % 4 ? "" : anim("opacity", ".2;.9;.2", "0;.5;1", 3 + rnd(i) * 4, -rnd(i + 5) * 5)}</circle>`;
    // talaj, burkolatok
    const X0 = -7.5, X1 = 26.2, Y0 = -1.5, Y1 = 16.5;
    s += poly([P(X0, Y1), P(X1, Y1), P(X1, Y1, -.55), P(X0, Y1, -.55)], "#cfc39a") + poly([P(X1, Y0), P(X1, Y1), P(X1, Y1, -.55), P(X1, Y0, -.55)], "#bcae82") + poly(flat(X0, Y0, X1 - X0, Y1 - Y0), "#dfe4bd");
    for (let i = 0; i < 40; i++) { const x = X0 + rnd(i * 5 + 1) * 33, y = Y0 + rnd(i * 5 + 2) * 18; if ((x < 14 && y < 10.2 && x > -7) || (x > 13.5 && x < 25.1) || (x > .8 && x < 9.6 && y > 10.8 && y < 13.6)) continue; s += poly(flat(x, y, .25, .25, .005), "#cfd8a8"); }
    s += poly(flat(-7.1, -.5, 20.4, 9.3, .004), "#ebe3c6") + poly(flat(-7.1, 8.8, 20.9, 1.1, .006), "#ebe3c6") + poly(flat(.8, 10.8, 8.8, 2.8, .007), "#d6ccaa") + poly(flat(13.8, -1, 7.25, 14.5, .008), "#d6ccaa");
    s += poly(flat(21.35, Y0, 3.5, Y1 - Y0, .012), "#bdb392") + poly(flat(21.05, 4.5, .35, 1.9, .012), "#bdb392");
    s += line([P(21.4, Y0 + .1, .02), P(21.4, Y1 - .1, .02)], "#e7dfc2", 1.2) + line([P(24.8, Y0 + .1, .02), P(24.8, Y1 - .1, .02)], "#e7dfc2", 1.2) + line([P(23.1, Y0 + .3, .02), P(23.1, Y1 - .3, .02)], "#ffcd03", 1.6, ` stroke-dasharray="7 7"`);
    DOCK_Y.forEach(y => { s += line([P(13.9, y - .68, .02), P(17.7, y - .68, .02)], "#fffdf4", 1.5) + line([P(13.9, y + .68, .02), P(17.7, y + .68, .02)], "#fffdf4", 1.5); });
    for (let i = 0; i <= 7; i++) s += line([P(1.1 + i * 1.1, 11.0, .02), P(1.1 + i * 1.1, 13.0, .02)], "#fffdf4", 1.4);
    s += line([P(1.0, 13.0, .02), P(8.9, 13.0, .02)], "#fffdf4", 1.4) + txt(onG(8.25, 12.35), "P", 20, "#fffdf4", 14, MID);   // az utolsó, üres parkolóhelyen
    for (let i = 0; i < 4; i++) s += line([P(14.2 + i * 2, 9.9, .02), P(14.2 + i * 2, 11.6, .02)], "#fffdf4", 1.4) + (i < 3 ? txt(onG(15.2 + i * 2, 10.95), L10.wait, 10, "#fffdf4", 32, MID) : "");
    const LAMPS = [[13.95, -.85], [20.75, 1.2], [20.75, 10.2], [13.5, 10.3], [5.2, 9.75], [-.7, 9.75], [-4.5, 9.75], [9.95, 10.4]];
    if (N) LAMPS.forEach(([x, y]) => { const [a, b] = P(x + .4, y + .1); s += `<ellipse cx="${n1(a)}" cy="${n1(b)}" rx="${n1(3 * IC)}" ry="${n1(3 * IS)}" fill="url(#whGlow)"/>`; });
    // felhőárnyékok nappal
    if (!N && !RM) s += `<clipPath id="whLand">${poly(flat(X0, Y0, X1 - X0, Y1 - Y0), "#000")}</clipPath><g clip-path="url(#whLand)">`;
    if (!N && !RM) for (const [k, d0, dur] of [[0, -20, 70], [1, -55, 95]]) s += `<ellipse cx="${100 + k * 150}" cy="${150 + k * 120}" rx="${120 - k * 30}" ry="${46 - k * 10}" fill="rgba(10,33,17,.055)"><animateTransform attributeName="transform" type="translate" values="-260 -150;900 520" dur="${dur}s" begin="${d0}s" repeatCount="indefinite"/></ellipse>`;
    if (!N && !RM) s += "</g>";
    // háttér: lámpa, kinti raklapok, sövény (fa csak füvön áll, és nem takar épületet, feliratot, utat – l. a végén)
    s += lamp(...LAMPS[0]);
    for (const [x, y, n] of [[18.65, -.85, 3], [19.75, -.85, 2], [19.75, .25, 4]]) {
      s += shadow(x, y, .9, .9, n * .2);
      for (let k = 0; k < n; k++) s += cube(x, y, k * .16, .9, .9, .14, KC.wood);
      if (n < 3) s += cube(x + .05, y + .05, n * .16, .8, .8, .62, KC.wrap) + line([P(x + .05, y + .85, n * .16 + .31), P(x + .85, y + .85, n * .16 + .31)], "#d8d0b4", 1);
    }
    // melléképület a csarnok bal oldalán (zárt, hullámlemez tetővel)
    const AX = -6.6, AY = .7, AW = 5.4, AD = 7.1, AH = 3.1;
    s += shadow(AX, AY, AW, AD, AH) + cube(AX, AY, 0, AW, AD, AH, KC.wall);
    for (let i = 1; i < 22; i++) s += line([P(AX + i * .25, AY + AD, .05), P(AX + i * .25, AY + AD, AH - .05)], "#ded3b0", .6);
    [AX + .5, AX + 2.3].forEach(x => { s += poly(faceY(x, AY + AD, 1.5, 0, 2.1), "#2b5c3c"); for (let z = .3; z < 2.1; z += .3) s += line([P(x, AY + AD, z), P(x + 1.5, AY + AD, z)], "#1d4a2c", .8); });
    s += poly(faceY(AX + 4.1, AY + AD, .8, 0, 1.5), "#2b5c3c") + poly(faceY(AX + 4.15, AY + AD, .7, 1.75, .55), lit("#a9cdb6", "#ffd95a"));
    s += poly(faceY(AX + .05, AY + AD, 5.3, 2.28, .64), "#12321b") + txt(onY(AX + 2.7, AY + AD, 2.5), NAME, 7.8, "!#ffcd03", 99, FONT + MID);
    s += cube(AX + .55, AY + AD + .1, 0, .9, .9, .14, KC.wood) + cube(AX + .6, AY + AD + .15, .14, .8, .8, .5, KC.kraft) + cube(AX + 2.45, AY + AD + .15, 0, .9, .9, .14, KC.wood);
    s += cube(AX - .15, AY - .15, AH, AW + .3, AD + .3, .16, KC.roof);
    for (let i = 0; i < 17; i++) s += line([P(AX - .15 + i * .345, AY - .15, AH + .16), P(AX - .15 + i * .345, AY + AD + .15, AH + .16)], "#143a22", .7);
    for (let i = 0; i < 3; i++) s += poly(flat(AX + 1 + i * 1.5, AY + 1.2, .9, 1.8, AH + .17), lit("#cfe3d2", "#ffe27a"), ` opacity=".8"`);
    s += cube(AX + 1, AY + 5.4, AH + .16, .8, .8, .35, KC.steel);
    // csarnok: padló, falak, ablakok, felirat
    const HW = 13, HD = 8.5, HH = 4;
    s += poly(flat(0, 0, HW, HD, .03), "#f8f2dd") + (N ? poly(flat(0, 0, HW, HD, .031), "!rgba(255,214,90,.09)") : "");
    for (let i = 1; i < 13; i++) s += line([P(i, 0, .032), P(i, HD, .032)], "#f0e8cc", .6);
    for (const y of [1.6, 3.1, 5.1, 6.55]) s += line([P(1.2, y, .035), P(12.8, y, .035)], "#ffcd03", 1.2);
    s += line([P(9.4, 1.6, .035), P(9.4, 7.8, .035)], "#ffcd03", 1.2) + line([P(12.9, 1.6, .035), P(12.9, 7.8, .035)], "#ffcd03", 1.2, ` stroke-dasharray="4 4"`);
    s += cube(-.35, -.35, 0, HW + .35, .35, HH, KC.green) + cube(-.35, 0, 0, .35, HD, HH, KC.green);
    for (let i = 0; i < 26; i++) s += line([P(.25 + i * .5, 0, .05), P(.25 + i * .5, 0, 3.25)], "#0e2a16", .5);
    for (let i = 0; i < 17; i++) s += line([P(0, .25 + i * .5, .05), P(0, .25 + i * .5, 3.25)], "#081d0f", .5);
    s += poly(faceY(0, 0, HW, 3.3, .1), "#ffcd03") + poly(faceX(0, 0, HD, 3.3, .1), "#e0a800");
    for (let i = 0; i < 4; i++) s += poly(faceX(0, 1.1 + i * 1.9, 1.2, 1.9, .75), lit("#24573a", "#ffd95a")) + line([P(0, 1.7 + i * 1.9, 1.9), P(0, 1.7 + i * 1.9, 2.65)], "#12321b", 1.2);
    s += txt(onX(0, 7.95, 3.47), L10.name, 9, "!#ffcd03", 110, FONT);
    // A polcsor (hátul, 4 szint), L polc (bal fal mellett), B polcsor (középen, dupla)
    const SL = [], at = {};
    for (let i = 0; i < 8; i++) SL.push("A0" + i); for (let i = 0; i < 5; i++) SL.push("B0" + i); for (let i = 0; i < 8; i++) SL.push("A1" + i); for (let i = 0; i < 5; i++) SL.push("B1" + i);
    hv.forEach((o, n) => at[SL[n]] = o);
    const shelfBox = (key, x, y, z, loc) => { const o = at[key]; return o ? hit(item("o", o, loc), ring(x + .4, y + .3, .55) + `<g class="wh-o" data-k="o:${esc(o.id)}">${obox(x, y, z, .8, .62, .56)}</g>`) : null; };
    let ax = 1.0;
    for (let i = 0; i <= 8; i++) s += cube(ax + i * 1.2 - .04, .4, 0, .07, .07, 3.5, KC.steel);
    [.1, .95, 1.8, 2.65].forEach((z, l) => {
      s += cube(ax - .04, .4, z - .07, 8 * 1.2 + .08, 1, .07, KC.beam);
      for (let i = 0; i < 8; i++) s += shelfBox(`A${l}${i}`, ax + i * 1.2 + .2, .58, z, `A polcsor, ${i + 1}. rekesz, ${l + 1}. szint`) || stock(ax + i * 1.2, .4, z, 1, 100 + l * 10 + i);
    });
    for (let i = 0; i <= 8; i++) s += cube(ax + i * 1.2 - .04, 1.33, 0, .07, .07, 3.5, KC.steel);
    // a tető a hátsó polcok fölé nyúlik, ezért utánuk jön
    s += cube(-.55, -.55, HH, HW + .75, 1.9, .14, KC.roof);
    for (let i = 0; i < 40; i++) s += line([P(-.45 + i * .34, -.55, HH + .14), P(-.45 + i * .34, 1.35, HH + .14)], "#143a22", .7);
    for (let i = 0; i < 4; i++) s += poly(flat(1.2 + i * 3, -.25, 1.1, 1.2, HH + .15), lit("#cfe3d2", "#ffe27a"), ` opacity=".85"`);
    s += line([P(-.55, 1.35, HH + .07), P(HW + .2, 1.35, HH + .07)], "#ffcd03", 1.2);
    if (more > 0) s += badge(9.6, .9, 4.1, more);
    for (let j = 0; j <= 4; j++) s += cube(.15, 2.2 + j * 1.2 - .04, 0, .07, .07, 2.65, KC.steel);
    [.1, .95, 1.8].forEach((z, l) => {
      s += cube(.15, 2.16, z - .07, .72, 4.88, .07, KC.beam);
      for (let j = 0; j < 4; j++) { const y = 2.2 + j * 1.2; if (rnd(300 + j + l * 7) > .2) s += cube(.22, y + .1, z, .55, .45, .3 + rnd(j + l) * .3, KC.kraft2) + (rnd(320 + j + l) > .4 ? cube(.24, y + .62, z, .5, .42, .28, KC.kraft) : ""); }
    });
    for (let j = 0; j <= 4; j++) s += cube(.8, 2.2 + j * 1.2 - .04, 0, .07, .07, 2.65, KC.steel);
    // FL-01: A polc → függőleges folyosó → rakodótér, és vissza
    const f1 = fls[0], f2 = fls[1];
    s += whLift(o, "fl:1", 2.2, 1.95, f1.on, [
      { x: 2.2, y: 1.95, t: 0, s: "x" }, { x: 2.2, y: 1.95, t: 2.2, s: "x" }, { x: 7.85, y: 1.95, t: 6.4, s: "x" }, { x: 8.25, y: 1.95, t: 6.45, s: "y" }, { x: 8.25, y: 2.4, t: 7.9, s: "y" }, { x: 7.85, y: 3, t: 7.95, s: "x" },
      { x: 7.85, y: 3, t: 10.6, s: "x" }, { x: 8.25, y: 2.4, t: 10.65, s: "y" }, { x: 8.25, y: 1.95, t: 12.1, s: "y" }, { x: 7.85, y: 1.95, t: 12.15, s: "x" }, { x: 2.2, y: 1.95, t: 16.8, s: "x" }, { x: 2.2, y: 1.95, t: 18, s: "x" }], 18,
      { v: "0 0;0 -9;0 -9;0 0;0 0;0 -4;0 -4;0 0;0 0", k: [0, .7, 1.5, 2.1, 8.2, 8.7, 9.9, 10.5, 18] }, { v: "0;1;0;0", k: [0, 1.3, 9.8, 18] });
    // B polcsor (dupla mélység): hátsó fele készlet, elülső fele rendelések
    const bx = 1.4;
    for (let i = 0; i <= 5; i++) s += cube(bx + i * 1.2 - .04, 3.3, 0, .07, .07, 2.65, KC.steel);
    [.1, .95, 1.8].forEach((z, l) => {
      s += cube(bx - .04, 3.3, z - .07, 6 + .08, 1.6, .07, KC.beam);
      for (let i = 0; i < 5; i++) {
        s += stock(bx + i * 1.2, 3.35, z, .7, 500 + l * 10 + i);
        s += shelfBox(`B${l}${i}`, bx + i * 1.2 + .2, 4.18, z, `B polcsor, ${i + 1}. rekesz, ${l + 1}. szint`) || stock(bx + i * 1.2, 4.12, z, .72, 700 + l * 10 + i);
      }
    });
    for (let i = 0; i <= 5; i++) s += cube(bx + i * 1.2 - .04, 4.83, 0, .07, .07, 2.65, KC.steel);
    // FL-02: B polc → csomagolóasztal, és vissza
    s += whLift(o, "fl:2", 1.6, 5.35, f2.on, [
      { x: 1.6, y: 5.35, t: 0, s: "x" }, { x: 1.6, y: 5.35, t: 2, s: "x" }, { x: 3.6, y: 5.35, t: 5, s: "x" }, { x: 3.6, y: 5.35, t: 7.4, s: "x" },
      { x: 1.6, y: 5.35, t: 10.6, s: "x" }, { x: 1.6, y: 5.35, t: 14, s: "x" }], 14,
      { v: "0 0;0 -7;0 -7;0 0;0 0;0 -3;0 0;0 0", k: [0, .6, 1.4, 1.9, 5.2, 5.8, 7, 14] }, { v: "0;1;0;0", k: [0, 1.2, 6.4, 14] });
    // csomagolóállomás: doboz, amelynek fedele záródik, csomagoló ember, futószalag a rakodótérig
    for (const [a, b] of [[5.5, 5.3], [6.85, 5.3], [5.5, 6.15], [6.85, 6.15]]) s += cube(a, b, 0, .08, .08, .78, KC.steel);
    s += shadow(5.45, 5.25, 1.5, 1, .8) + cube(5.45, 5.25, .78, 1.5, 1, .08, KC.wood) + dot(6.65, 5.45, .88, 4.5, "#a37800") + dot(6.65, 5.45, .88, 2, "#fffdf4");
    const BX = 5.75, BY = 5.45, BZ = .86, BW2 = .6, BD = .5, BH = .38, TZ = BZ + BH;
    const backO = pt(faceY(BX, BY, BW2, TZ, .3)), backC = pt(flat(BX, BY, BW2, .25, TZ)), frO = pt(faceY(BX, BY + BD, BW2, TZ, .3)), frC = pt([P(BX, BY + BD, TZ), P(BX + BW2, BY + BD, TZ), P(BX + BW2, BY + .25, TZ), P(BX, BY + .25, TZ)]);
    const pk = [0, 2, 3, 5.2, 5.6, 6.4, 7];
    s += `<g>${busy ? anim("opacity", "1;1;1;1;0;0;1", kts(pk, 7), 7, 0) : ""}${cube(BX, BY, BZ, BW2, BD, BH, KC.kraft)}`
      + `<polygon points="${busy ? backO : backC}" fill="${col("#c8ad73")}">${busy ? anim("points", [backO, backO, backC, backC, backC, backO, backO].join(";"), kts(pk, 7), 7, 0) : ""}</polygon>`
      + `<polygon points="${busy ? frO : frC}" fill="${col("#e2cb96")}">${busy ? anim("points", [frO, frO, frC, frC, frC, frO, frO].join(";"), kts(pk, 7), 7, 0) : ""}</polygon>`
      + `<g opacity="${busy && !RM ? 0 : 1}">${busy ? anim("opacity", "0;0;1;1;0;0", kts([0, 3.1, 3.4, 5.2, 5.6, 7], 7), 7, 0, ' calcMode="discrete"') : ""}${poly(flat(BX + BW2 / 2 - .07, BY, .14, BD, TZ + .005), "#a37800")}</g></g>`;
    s += person(6.2, 6.55, 0, "#ffcd03");
    s += cube(7.05, 5.5, 0, .08, .08, .55, KC.steel) + cube(9.3, 5.5, 0, .08, .08, .55, KC.steel) + cube(7.05, 5.55, .55, 2.45, .45, .08, KC.steel) + poly(flat(7.05, 5.58, 2.45, .39, .635), "#2a2c24");
    for (let i = 0; i < 9; i++) s += line([P(7.15 + i * .27, 5.58, .64), P(7.15 + i * .27, 5.97, .64)], "#4a4c42", .8);
    if (busy) for (let k = 0; k < 3; k++) {
      const r = route(7.1, 5.6, [{ x: 7.1, y: 5.6, t: 0 }, { x: 9.3, y: 5.6, t: 6 }], 6, -k * 2);
      s += `<g opacity="${RM ? 1 : 0}" transform="${RM ? `translate(${n1(k * .7 * IC)},${n1(k * .7 * IS)})` : ""}">${r.motion}${anim("opacity", "0;1;1;0", "0;.1;.88;1", 6, -k * 2)}${cube(7.1, 5.6, .64, .32, .32, .26, KC.kraft)}</g>`;
    }
    // 2. csomagolóasztal + sétáló dolgozó a polcok és az asztal között
    s += walker(1.3, 6.75, [{ x: 1.3, y: 6.75, t: 0 }, { x: 1.3, y: 6.75, t: 2 }, { x: 4.9, y: 6.75, t: 8 }, { x: 4.9, y: 6.75, t: 10 }, { x: 1.3, y: 6.75, t: 16 }], 16, -3, "#8a4fb0", .03);
    for (const [a, b] of [[1.45, 7.05], [3.1, 7.05], [1.45, 7.7], [3.1, 7.7]]) s += cube(a, b, 0, .08, .08, .78, KC.steel);
    s += cube(1.4, 7, .78, 1.85, .82, .08, KC.wood) + cube(1.6, 7.1, .86, .5, .45, .32, KC.kraft2) + cube(2.3, 7.15, .86, .42, .4, .22, KC.kraft) + dot(2.95, 7.3, .9, 4, "#a37800");
    // rakodótér (becsomagolt / kész rendelések raklapon) + fóliázott készletraklapok
    const SX = [9.65, 10.75, 11.85], SY = [2.2, 3.6, 5.0], pins = [];
    SY.forEach((y, r) => SX.forEach((x, c) => {
      const i = r * 3 + c, o = sv[i];
      s += shadow(x, y, .9, .9, .2) + cube(x, y, 0, .9, .9, .14, KC.wood);
      if (o) { s += hit(item("o", o, `Rakodótér, ${i + 1}. raklap`), ring(x + .45, y + .45, .6) + `<g class="wh-o" data-k="o:${esc(o.id)}">${obox(x + .1, y + .1, .14, .7, .7, .62)}</g>`); pins.push(pin(x + .45, y + .45, 1.05)); }
    }));
    SX.forEach((x, c) => { s += cube(x, 6.6, 0, .9, .9, .14, KC.wood) + (c === 1 ? "" : cube(x + .05, 6.65, .14, .8, .8, .55 + c * .1, KC.wrap) + line([P(x + .05, 7.45, .45), P(x + .85, 7.45, .45)], "#d8d0b4", 1)); });
    s += cube(0, HD, 0, HW, .2, .45, KC.green) + line([P(0, HD + .2, .45), P(HW, HD + .2, .45)], "#2b5c3c", 1.4);
    // dokkok: rámpa, felcsévélhető kapuk (nyitás/zárás a kamion érkezéséhez igazítva), jelzőfény, rakodás
    // egyszerre csak egy kamion mozog az udvaron: 18 mp-enként jön a következő, és addigra az előző kiért az útra
    const trucks = [];
    docks.forEach((d, i) => { if (d.p && kind(d.p) === "create") trucks.push(i); });
    const solo = trucks.length < 2, TD = solo ? 34 : 54, OUT = solo ? 22 : 29.8, toff = i => trucks.indexOf(i) * 18;   // OUT: ekkor indul el a dokktól
    let gates = "", front = "";
    DOCK_Y.forEach((yc, i) => {
      const d = docks[i], has = trucks.includes(i), open = !calm && (d.o || has);
      const k = o.dock(i, d);
      gates += cube(12.95, yc - .85, 0, .12, .12, 2.75, KC.green) + cube(12.95, yc + .73, 0, .12, .12, 2.75, KC.green) + cube(12.9, yc - .85, 2.5, .3, 1.7, .34, KC.roof);
      const cl = pt(faceX(13.03, yc - .73, 1.46, .5, 2.0)), op = pt(faceX(13.03, yc - .73, 1.46, 2.35, .15));
      const beg = has ? -toff(i) : 0, dt = [0, 11.6, 12.6, OUT - 1.1, OUT - .1, TD];
      gates += `<polygon points="${has && !RM ? cl : open ? op : cl}" fill="${col("#24563a")}" stroke="${col("#12321b")}" stroke-width=".8">${has ? anim("points", [cl, cl, op, op, cl, cl].join(";"), kts(dt, TD), TD, beg) : ""}</polygon>`;
      const dc = d.p && kind(d.p) === "create" ? "#2f9a57" : d.o ? "#ffcd03" : d.p ? "#8fb89d" : "#8a8d80";
      gates += dot(13.0, yc, 3.0, 3, lit(dc, dc), d.o && !RM ? ` class="wh-pulse"` : "");
      front += hit(k, ring(13.5, yc, .7) + poly(flat(13.15, yc - .62, .7, 1.24, .505), open ? "#ffcd03" : "#d3c9a6") + (open ? [0, 1, 2, 3].map(j => poly(flat(13.15, yc - .62 + j * .32, .7, .14, .51), "#12321b")).join("") : ""));
      front += cube(13.85, yc - .8, .1, .12, .16, .3, KC.steel) + cube(13.85, yc + .64, .1, .12, .16, .3, KC.steel) + (o.nums === false ? "" : txt(onX(13.87, yc + .12, .1), String((o.nums || [])[i] ?? i + 1), 8.5, "#12321b"));
      if (d.o || has) front += pin(13.5, yc, 1.25, has ? "#ffcd03" : "#fffdf4");
      if (has && !RM) for (let j = 0; j < 3; j++) {   // dobozok a kamionba
        const t0 = 13 + j * 2.4, r = route(13.12, yc - .3, [{ x: 13.12, y: yc - .3, t: 0 }, { x: 13.12, y: yc - .3, t: t0 }, { x: 14.7, y: yc - .3, t: t0 + 1.7 }, { x: 14.7, y: yc - .3, t: TD }], TD, beg);
        front += `<g opacity="0">${r.motion}${anim("opacity", "0;0;1;1;0;0", kts([0, t0 - .25, t0, t0 + 1.7, t0 + 1.71, TD], TD), TD, beg)}${cube(13.12, yc - .3, .5, .38, .38, .3, KC.kraft)}</g>`;
      }
    });
    s += gates;
    s += cube(13.12, .55, 0, .75, 7.55, .5, KC.conc) + line([P(13.87, .55, .5), P(13.87, 8.1, .5)], "#ffcd03", 1.6);
    s += front + pins.join("");
    // rakparti dolgozó: rakodáskor a dokkok között áll
    s += walker(13.5, 3.05, (solo ? [[3.05, 0], [1, 4], [3.05, 8], [3.05, 21], [5.35, 25], [5.35, 28], [3.05, 32], [3.05, TD]] : [[3.05, 0], [3.05, 3], [1, 7], [3.05, 11], [3.05, 21], [5.35, 25], [5.35, 39], [3.05, 43], [3.05, TD]]).map(([y, t]) => ({ x: 13.5, y, t })), TD, 0, "#2b5c3c", .5);
    // dokkoló kamionok: érkezés az úton → tolatás a kapun és a dokkig → rakodás → indulás
    let yard = "";
    trucks.forEach(i => {
      const yc = DOCK_Y[i], ty = yc - .52, p = docks[i].p, beg = -toff(i), k = item("p", p, `Dokk ${i + 1}`);
      if (RM) { s += hit(k, ring(15.5, yc, 1.4) + truckX(14.0, ty) + pin(15.6, yc, 1.9)); return; }
      const r = route(14.0, ty, [
        // forduláskor a két nézet közepe egybeesik, így a kamion végig az aszfalton és a kapu nyílásában marad
        { x: 21.45, y: -1.4, t: 0, s: "y" }, { x: 21.45, y: 4, t: 3.7, s: "y" }, { x: 20.5, y: 5, t: 3.71, s: "x" }, { x: 20.5, y: 5, t: 4.1, s: "x" }, { x: 17.1, y: 5, t: 6.7, s: "x" },
        { x: 17.85, y: 4, t: 6.71, s: "y" }, { x: 17.85, y: ty - 1, t: 8.4, s: "y" }, { x: 16.81, y: ty, t: 8.41, s: "d" }, { x: 14, y: ty, t: 11.5, s: "d" },
        ...[[14, ty, 0, "d"], [16.81, ty, 2.5, "d"], [17.85, ty - 1, 2.51, "y"], [17.85, 4, 4.2, "y"], [17.1, 5, 4.21, "x"], [20.5, 5, 7, "x"], [21.45, 4, 7.01, "y"], [21.45, 13.4, 11.6, "y"], [21.45, 13.4, TD - OUT, "y"]].map(([x, y, t, s]) => ({ x, y, t: OUT + t, s }))], TD, beg);
      // két rétegben: a dokknál álló kamionok dokkonként egymás előtt, az udvaron mozgó mindig előttük
      const g = b => hit(k, `<g opacity="0">${r.motion}${anim("opacity", "0;1;1;0;0", kts([0, 1.2, OUT + 10.4, OUT + 11.6, TD], TD), TD, beg)}${b}</g>`), v = (n, b) => `<g visibility="hidden">${r.vis(n)}${b}</g>`, rg = ring(15.5, ty + .52, 1.4);
      s += g(v("d", rg + truckX(14, ty)));
      yard += g(v("x", rg + truckX(14, ty)) + v("y", ring(14.5, ty + 1.5, 1.4) + truckY(14, ty, 1))).replace(' tabindex="0" role="button"', ' aria-hidden="true"');
    });
    // sétány-járókelő, lámpák, parkoló, automata, sorompó, sövény
    s += walker(-5.6, 9.4, [{ x: -5.6, y: 9.4, t: 0 }, { x: 12.6, y: 9.4, t: 20 }, { x: 12.6, y: 9.4, t: 22 }, { x: -5.6, y: 9.4, t: 42 }, { x: -5.6, y: 9.4, t: 44 }], 44, -11, "#e0a800", 0);
    s += LAMPS.slice(1).map(l => lamp(...l)).join("");
    [[0, KC.fig], [2, KC.cream], [3, KC.green], [5, KC.gold]].forEach(([b, c]) => s += car(1.27 + b * 1.1, 11.3, c));
    s += tree(-6.9, 11.2, .9) + tree(12.4, 11.6, .9);
    s += cube(-6.4, 13.6, 0, .1, .1, 1.1, KC.steel) + cube(-1.0, 13.6, 0, .1, .1, 1.1, KC.steel) + cube(-7, 13.62, 1.0, 6.6, .1, 1.1, KC.green) + poly(faceY(-7, 13.72, 6.6, 1.0, .07), "#ffcd03")
      + txt(onY(-3.7, 13.72, 1.62), NAME, 9.4, "!#ffcd03", 122, FONT + MID) + txt(onY(-3.7, 13.72, 1.24), L10.board, 7, "!#f7f3e3", 122, MID);
    s += cube(20.1, 3.2, 0, .7, .9, 1.15, KC.wall) + cube(20.05, 3.15, 1.15, .8, 1, .1, KC.green) + poly(faceX(20.8, 3.35, .5, .55, .4), lit("#cfe6d6", "#ffd95a"));
    s += cube(20.95, -.95, 0, .14, 5.25, .45, KC.hedge) + cube(20.95, 6.5, 0, .14, 7.4, .45, KC.hedge);
    s += cube(20.9, 4.3, 0, .2, .2, 1.05, KC.steel) + whGate(trucks, toff, TD, OUT);
    s += yard;
    if (m.dock.length > trucks.length) s += badge(17.2, 8.1, .6, m.dock.length - trucks.length);
    const lk = m.locker[0];
    const lockerBody = shadow(18.4, 13.65, .95, 2.4, 1.9) + cube(18.4, 13.65, 0, .95, 2.4, 1.9, KC.white) + cube(18.35, 13.6, 1.9, 1.05, 2.5, .46, KC.green)
      + [.35, .7, 1.05, 1.4, 1.75].map(z => line([P(19.35, 13.7, z), P(19.35, 16, z)], "#cfc5a2", 1)).join("") + [14.25, 14.85, 15.45].map(y => line([P(19.35, y, .1), P(19.35, y, 1.85)], "#cfc5a2", 1)).join("")
      + poly(faceX(19.35, 14.55, .45, 1.0, .4), lit("#2a2c24", "#ffe27a")) + txt(onX(19.4, 14.85, 2.0), L10.locker, 7.8, "!#ffcd03", 42, MID);
    s += lk ? hit(item("p", lk, "Automatában"), ring(18.9, 14.85, 1.1) + lockerBody) : lockerBody;
    if (m.locker.length) s += pin(18.88, 14.85, 2.7, "#ffcd03", m.locker.length > 9 ? "9+" : String(m.locker.length));
    // úton lévő csomagok: az úton haladó kamionok
    const rv = m.road.slice(0, 3), per = 18;
    rv.forEach((p, i) => {
      const bad = kind(p) === "problem", k = item("p", p, bad ? "Úton – figyelj rá" : "Úton"), beg = -i * per / rv.length;
      const body = ring(24.17, 2.3, 1) + truckY(23.7, .9) + (bad ? pin(24.17, 1.95, 1.6, "#c4473a", "!") : o.mark && o.mark(p) ? pin0(24.17, 1.95, 1.6) : "");
      if (RM) { s += hit(k, `<g transform="translate(${n1(-(i * 4.4) * IC)},${n1((i * 4.4) * IS)})">${body}</g>`); return; }
      const r = route(23.7, .9, [{ x: 23.7, y: -1.4, t: 0 }, { x: 23.7, y: 13.6, t: per }], per, beg);
      s += hit(k, `<g opacity="0">${r.motion}${anim("opacity", "0;1;1;0", "0;.08;.9;1", per, beg)}${body}</g>`);
    });
    if (m.road.length > 3) s += badge(25.2, -.9, .5, m.road.length - 3);
    // előtér: fák a füvön; az út menti fák alacsonyak, hogy ne takarják a kamionokat
    for (const [x, y, r] of [[-6.6, 15.8, .8], [-2.8, 16, .8], [.3, 15.4, .8], [3.4, 15.7, .8], [6.5, 15.5, .8], [10.4, 15.9, .9], [12.6, 15.6, .8], [15.9, 16, .8], [25.75, .8, .48], [25.75, 4.4, .5], [25.75, 8.2, .47], [25.75, 11.9, .5], [25.75, 15.5, .48]]) s += tree(x, y, r);
    s += "</g>";
    return s;
  }
  function whLift(o, key, bx, by, on, nodes, dur, fk, cg) {
    const body = d => forklift(bx, by, d);
    if (!on || RM) return hit0(key, ring(bx + .8, by + .35, .9) + body("x") + forklift(bx, by, "x", "forks") + (on ? forklift(bx, by, "x", "cargo") : "") + dot(bx + .6, by + .36, 1.5, 2.8, on ? "!#ffcd03" : "#8a8d80"));
    const r = route(bx, by, nodes, dur, 0), fa = `<animateTransform attributeName="transform" type="translate" values="${fk.v}" keyTimes="${kts(fk.k, dur)}" dur="${dur}s" repeatCount="indefinite"/>`;
    const ca = anim("opacity", cg.v, kts(cg.k, dur), dur, 0, ' calcMode="discrete"');
    const sprite = d => `<g${d === "y" ? ' visibility="hidden"' : ""}>${r.vis(d)}${body(d)}<g>${fa}${forklift(bx, by, d, "forks")}<g>${ca}${forklift(bx, by, d, "cargo")}</g></g>${(d === "x" ? dot(bx + .6, by + .36, 1.5, 2.8, "!#ffcd03") : dot(bx + .36, by + .6, 1.5, 2.8, "!#ffcd03")).replace("/>", `>${anim("opacity", "1;.15;1", "0;.5;1", 1.1, 0)}</circle>`)}</g>`;
    const ys = nodes.some(n => n.s === "y");
    return hit0(key, `<g>${r.motion}${ring(bx + .8, by + .35, .9)}${sprite("x")}${ys ? sprite("y") : ""}</g>`);
    function hit0(k, b) { return o.liftHit(k, b); }
  }
  function walker(bx, by, nodes, dur, beg, c, z) {
    if (RM) return person(bx, by, z, c);
    const r = route(bx, by, nodes, dur, beg);
    return `<g>${r.motion}${person(bx, by, z, c)}</g>`;
  }
  function whGate(trucks, toff, TD, OUT) {   // nyitva, amíg a kamion bármely része a kapuban van
    const a = P(21.0, 4.4, .85), cl = P(21.0, 6.4, .85), op = P(21.0, 4.5, 2.75);
    let xs = [], ys = [];
    if (trucks.length && !RM) {
      let iv = [];
      trucks.forEach(i => { const o = toff(i); for (const [s0, e0] of [[3.3, 6.2], [OUT + 4.7, OUT + 7.6]]) { let s = (s0 - o + TD * 2) % TD, e = s + (e0 - s0); if (e > TD) { iv.push([s, TD]); iv.push([0, e - TD]); } else iv.push([s, e]); } });
      iv.sort((p, q) => p[0] - q[0]);
      const mg = []; iv.forEach(v => { const l = mg[mg.length - 1]; if (l && v[0] <= l[1] + .6) l[1] = Math.max(l[1], v[1]); else mg.push(v.slice()); });
      const pts = [[0, mg.length && mg[0][0] <= 0 ? 1 : 0]];
      mg.forEach(([s, e]) => { if (s > .4) pts.push([s - .4, 0]); pts.push([Math.max(s, 0), 1], [Math.min(e, TD), 1]); if (e + .4 < TD) pts.push([e + .4, 0]); });
      if (pts[pts.length - 1][0] < TD) pts.push([TD, pts[pts.length - 1][1]]);
      const clean = pts.filter((p, i) => !i || p[0] >= pts[i - 1][0]);
      const kt = kts(clean.map(p => p[0]), TD);
      xs = anim("x2", clean.map(p => n1(p[1] ? op[0] : cl[0])).join(";"), kt, TD, 0); ys = anim("y2", clean.map(p => n1(p[1] ? op[1] : cl[1])).join(";"), kt, TD, 0);
    }
    const e = cl;
    const ln = (st, w, x) => `<line x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(e[0])}" y2="${n1(e[1])}" stroke="${st}" stroke-width="${w}" stroke-linecap="round"${x}>${xs}${ys}</line>`;
    return ln("#ffcd03", 4, "") + ln("#12321b", 4, ` stroke-dasharray="5 7"`);
  }

  // --- kamera: nagyítás (gomb, csippentés), húzás, animált odarepülés; a háttérben / a képernyőn kívül megáll ---
  function view(svg, stage, o = {}) {
    const mq = matchMedia("(max-width:760px)"), v = { z: 1, cx: VW / 2, cy: VH / 2 };
    const box = () => o.box ? o.box() : mq.matches ? { x: 0, y: 82, w: VW, h: VH - 82 } : { x: 0, y: 0, w: VW, h: VH };
    let raf = 0, soft = false;
    const cam = () => {
      const B = box(), w = B.w / v.z, h = B.h / v.z;
      v.cx = Math.min(Math.max(v.cx, B.x + w / 2), B.x + B.w - w / 2); v.cy = Math.min(Math.max(v.cy, B.y + h / 2), B.y + B.h - h / 2);
      svg.setAttribute("viewBox", `${n1(v.cx - w / 2)} ${n1(v.cy - h / 2)} ${n1(w)} ${n1(h)}`);
      svg.classList.toggle("is-zoomed", v.z > 1.01 && !soft);   // odarepülés után az ujjal görgetés az oldalé marad
    };
    const own = () => { cancelAnimationFrame(raf); raf = 0; soft = false; if (o.onUser) o.onUser(); };
    v.zoom = f => { own(); v.z = Math.min(4, Math.max(1, v.z * f)); cam(); };
    v.reset = () => { cancelAnimationFrame(raf); raf = 0; soft = false; const B = box(); v.z = 1; v.cx = B.x + B.w / 2; v.cy = B.y + B.h / 2; cam(); };
    // odarepülés a jelenet (x, y, z) pontjához; to === null: teljes kép
    v.fly = (to, z = 1, ms = 1500) => {
      cancelAnimationFrame(raf); soft = true;
      const B = box(), t = to ? P(...to) : [B.x + B.w / 2, B.y + B.h / 2], a = { z: v.z, cx: v.cx, cy: v.cy };
      const w = B.w / z, h = B.h / z, b = { z, cx: Math.min(Math.max(t[0], B.x + w / 2), B.x + B.w - w / 2), cy: Math.min(Math.max(t[1], B.y + h / 2), B.y + B.h - h / 2) };
      if (RM || !ms) { Object.assign(v, b); cam(); return; }
      const t0 = performance.now(), step = now => {
        const k = Math.min(1, (now - t0) / ms), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        for (const q of ["z", "cx", "cy"]) v[q] = a[q] + (b[q] - a[q]) * e;
        cam(); if (k < 1) raf = requestAnimationFrame(step); else raf = 0;
      };
      raf = requestAnimationFrame(step);
    };
    const ptrs = new Map(); let drag = null, moved = false, pinch = null;
    const hover = g => { if (o.onHover) o.onHover(g); };
    svg.addEventListener("pointerdown", e => {
      ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = false;
      drag = { x: e.clientX, y: e.clientY, cx: v.cx, cy: v.cy };
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: v.z }; }
    });
    svg.addEventListener("pointermove", e => {
      if (!ptrs.has(e.pointerId)) { if (e.pointerType === "mouse") hover(e.target.closest(".wh-it")); return; }
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; if (!moved) own(); v.z = Math.min(4, Math.max(1, pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)); moved = true; cam(); return; }
      if (!drag || v.z <= 1.01) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; own(); drag.cx = v.cx; drag.cy = v.cy; try { svg.setPointerCapture(e.pointerId); } catch {} hover(null); svg.classList.add("is-drag"); }
      const k = box().w / v.z / svg.getBoundingClientRect().width;
      v.cx = drag.cx - dx * k; v.cy = drag.cy - dy * k; cam();
    });
    const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (!ptrs.size) { drag = null; svg.classList.remove("is-drag"); } };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") hover(null); });
    svg.addEventListener("click", e => { if (moved) { moved = false; return; } if (o.onTap) o.onTap(e.target.closest(".wh-it")); });
    let inView = true, held = false;
    const pause = () => { const off = held || document.hidden || !inView; stage.classList.toggle("is-paused", off); try { off ? svg.pauseAnimations() : svg.unpauseAnimations(); } catch {} };
    v.hold = on => { held = on; pause(); };
    v.visible = () => inView && !document.hidden;
    document.addEventListener("visibilitychange", pause);
    if ("IntersectionObserver" in window) new IntersectionObserver(es => { inView = es[0].isIntersecting; pause(); }).observe(stage);
    v.refresh = cam;   // a keret mérete változott, a nézett pont marad
    if (!o.box) mq.addEventListener?.("change", v.reset);
    v.reset();
    return v;
  }

  // ---------- napszak: napnyugtakor bekapcsol az éjszakai nézet, napkeltekor ki ----------
  // Mindig a budapesti nap számít (ott a raktár), bárhonnan is nézik az oldalt. Napkelte-egyenlet, kb. ±2 perc pontosság.
  const LAT = 47.4979, LNG = 19.0402, DAY = 864e5, RAD = Math.PI / 180;
  function suntimes(t) {   // a t időponthoz legközelebbi budapesti dél napkeltéje és napnyugtája
    const n = Math.round((t / DAY + 2440587.5) - 2451545 - .0008 + LNG / 360), J = n + .0008 - LNG / 360;
    const M = (357.5291 + .98560028 * J) % 360, C = 1.9148 * Math.sin(M * RAD) + .02 * Math.sin(2 * M * RAD) + .0003 * Math.sin(3 * M * RAD);
    const L = (M + C + 180 + 102.9372) % 360, sd = Math.sin(L * RAD) * Math.sin(23.4397 * RAD), cd = Math.cos(Math.asin(sd));
    const noon = 2451545 + J + .0053 * Math.sin(M * RAD) - .0069 * Math.sin(2 * L * RAD);
    const w = Math.acos((Math.sin(-.833 * RAD) - Math.sin(LAT * RAD) * sd) / (Math.cos(LAT * RAD) * cd)) / RAD / 360;
    const ms = j => (j - 2440587.5) * DAY;
    return { rise: ms(noon - w), set: ms(noon + w) };
  }
  function sun(t = Date.now()) {   // { night, next }: most éjszaka van-e, és mikor vált legközelebb
    const all = [-1, 0, 1, 2].flatMap(d => { const s = suntimes(t + d * DAY); return [[s.rise, false], [s.set, true]]; }).sort((a, b) => a[0] - b[0]);
    const i = all.findIndex(e => e[0] > t);
    return { night: all[i - 1][1], next: all[i][0] };
  }
  /* A kézi gomb a következő váltásig él, utána újra a nap dönt. onChange(night) csak tényleges változáskor fut. */
  function daynight(onChange, key = "mf.night") {
    const get = () => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
    const put = v => { try { v ? localStorage.setItem(key, JSON.stringify(v)) : localStorage.removeItem(key); } catch {} };
    let man = get(), cur;
    const now = () => { const s = sun(); if (man && !(man.until > Date.now() && man.until <= s.next + 6e4)) { man = null; put(null); } return man ? !!man.night : s.night; };
    const tick = () => { const n = now(); if (n !== cur) { cur = n; onChange(n); } };
    cur = now();
    setInterval(tick, 30000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
    return { get night() { return cur; }, toggle() { const s = sun(), n = !cur; man = n === s.night ? null : { night: n, until: s.next }; put(man); tick(); } };
  }

  return { RM, VW, VH, P, ic, n1, scene, view, sun, daynight };
})();
