/* Foxpost-csomagok állapota és a taxi-stílusú térkép (MapLibre GL + OpenFreeMap, kulcs nélkül, lustán betöltve).
   Közös a csomagoldalon (csomagok.html) és a nyilvános rendelésoldalon (rendeles.html). Vásárlói adatot nem tartalmaz és nem tölt be.

   MFTerkep.create(o) → { show(p), tick(), place(), theme(), focus(mit), intro(), hide(), code, shown }
     p: { code, status, history: [{ s, d, st?, n? }], aut?, drop? } – a legfrissebb állapot elöl
     o.host() → ide kerül a térkép · o.night() · o.ago(d) · o.durations() → { A, W, B, realA, realB }
     o.shop() → { addr, lat, lng } | null – a saját raktár csak belépés után ismert; nélküle az útvonal a feladási automatánál kezdődik
     o.lang() · o.tr(kulcs) → fordítás vagy null · o.lines(p) → plusz sorok a kártyára (HTML) · o.homeHint() → HTML a „címke kész” kártyára
     o.estimate === false: nem írunk ki becsült százalékot és érkezést */
window.MFTerkep = (() => {
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const strip = s => String(s ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

  // ---------- status categories ----------
  const DONE = new Set(["RECEIVE", "HDRECEIVE", "RETURNDELIVERED"]);
  const LOCKER = new Set(["OPERIN", "EXTOPERIN", "PREPAREDFORPD"]);
  const PROBLEM = new Set(["OVERTIMEOUT", "OVERTIMED", "BACKTOSENDER", "HDRETURN", "HDUNDELIVERABLE", "BACKLOGINFULL",
    "BACKLOGINFAIL", "MISSORT", "EMPTYSLOT", "DESTROYED", "RETURN", "RETURNED", "C2BIN", "RETURNCOURIER",
    "INWAREHOUSE", "COLLECTSENT", "EXTRETURN"]);
  function cat(p) {
    if (p.error && !p.status) return "problem";
    const s = p.status;
    if (!s || s === "CREATE") return "create";
    if (DONE.has(s)) return "done";
    if (LOCKER.has(s)) return "locker";
    if (PROBLEM.has(s)) return "problem";
    return "transit";
  }
  // csomagállapotok szakaszokra bontva (Foxpost státuszkódok). DROPPED a miénk: a feladó jelezte, hogy az automatába tette
  const LG = { origin: new Set(["DROPPED", "C2CIN", "MPSIN", "C2BIN", "WBXIN"]), toDepo: new Set(["OPEROUT", "COLLECTED", "COLLECTSENT", "WBXOUT"]),
    depo: new Set(["SORTIN", "INWAREHOUSE", "HDDEPO", "MISSORT"]), toLock: new Set(["SORTOUT", "HDSENT", "HDINTRANSIT", "HDCOURIER", "RESENT", "REDIRECT", "PREREDIRECT"]) };
  const tOf = h => { const t = new Date(h.d).getTime(); return isNaN(t) ? null : t; };

  // ---------- Foxpost automaták (nyilvános lista) ----------
  const nrmT = x => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  let APM_P = null;
  function apmList() {
    return APM_P ||= fetch("https://cdn.foxpost.hu/foxplus.json").then(r => r.json()).then(l =>
      l.filter(a => a.operator_id || a.place_id).map(a => {
        const id = String(a.operator_id || a.place_id), nm = String(a.name || "").replace(/^FOXPOST\s*/i, "");
        return { id, name: nm, addr: a.address || "", city: nrmT(a.city), zip: String(a.zip || ""),
                 lat: +a.geolat || 0, lng: +a.geolng || 0, depot: String(a.depot || ""), pid: String(a.place_id || "").toLowerCase(), oid: String(a.operator_id || ""), open: a.open || null, findme: String(a.findme || ""),
                 words: nrmT(`${nm} ${a.street || ""}`).split(" ").filter(w => w.length >= 4 && !STOP.has(w)),
                 h: nrmT([nm, a.city, a.zip, a.street, a.address, id].join(" ")) };
      }).sort((x, y) => x.addr < y.addr ? -1 : 1)).catch(e => { APM_P = null; throw e; });
  }
  const STOP = new Set(["foxpost", "box", "abox", "zbox", "budapest", "utca", "ut", "korut", "parkolo", "bejarat", "szint", "elott", "mellett", "uzlet", "hazban", "bevasarlokozpont", "kerulet"]);

  // alapértelmezett feladási automata, ha az előzmények nem neveznek meg másikat
  const DROP_ID = "1568263";
  const DROP_FALLBACK = { lat: 47.47634, lng: 19.05172, name: "Z-BOX Bp. 11. ker. Karinthy Parkoló", addr: "1113 Budapest, Karinthy Frigyes út 17/A", depot: "Fót Depo", open: null, findme: "" };
  // Foxpost depók (a foxplus.json „depot” mezője). lvl: site = forrás szerinti telephely/logisztikai park, area = ipari zóna vagy utca, town = csak a város ismert → hozzávetőleges hely
  const FOX_DEPOTS = {
    "Fót Depo": { lat: 47.58922, lng: 19.15062, addr: "East Gate Business Park, 2151 Fót – a Foxpost és a Packeta közös elosztóbázisa (Kopp Ferenc u. 4/B)", lvl: "site", hub: true, en: "East Gate Business Park, 2151 Fót – shared by Foxpost and Packeta" },
    "Maglód Depo": { lat: 47.42288, lng: 19.3432, addr: "HelloParks Maglód logisztikai park", en: "HelloParks Maglód logistics park", lvl: "site" },
    "Székesfehérvár Depo": { lat: 47.18731, lng: 18.47286, addr: "m59 ipari park, Alba Ipari Zóna, Székesfehérvár", en: "m59 industrial park, Székesfehérvár", lvl: "area" },
    "Debrecen Depo": { lat: 47.50467, lng: 21.65679, addr: "Trans-Sped logisztikai park (Vámraktár u.), Debrecen", en: "Trans-Sped logistics park, Debrecen", lvl: "area" },
    "Miskolc Depo": { lat: 48.10306, lng: 20.79004, addr: "Miskolc", lvl: "town" },
    "Szeged Depo": { lat: 46.25463, lng: 20.1486, addr: "Szeged", lvl: "town" },
    "Győr Depo": { lat: 47.6835, lng: 17.63428, addr: "Győr", lvl: "town" },
    "Pécs Depo": { lat: 46.07651, lng: 18.22803, addr: "Pécs", lvl: "town" },
    "Zalaegerszeg Depo": { lat: 46.84158, lng: 16.84563, addr: "Zalaegerszeg", lvl: "town" } };
  let ML = null;
  function loadML() {
    return ML ||= new Promise((ok, no) => {
      const c = document.createElement("link"); c.rel = "stylesheet"; c.href = "https://cdn.jsdelivr.net/npm/maplibre-gl@4/dist/maplibre-gl.css"; document.head.appendChild(c);
      const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/maplibre-gl@4/dist/maplibre-gl.js";
      s.onload = () => window.maplibregl ? ok(window.maplibregl) : no(new Error("maplibre")); s.onerror = () => { ML = null; no(new Error("maplibre")); }; document.head.appendChild(s);
    });
  }
  // színek a webhely palettájából (nappal / éjjel)
  const MTH = {
    day: { bg: "#f4eedb", land: "#efe7cc", park: "#dfe6bf", wood: "#d3ddb0", water: "#8fb89f", road: "#fffdf4", casing: "#dcd2ae", minor: "#fbf6e6", rail: "#cfc5a2", label: "#12321b", halo: "#fffdf4", bld: "#e6dcbc", bld3: "#e2d6b0", bound: "#8c8060", mway: "#e8cf7a", mcase: "#cdb468" },
    night: { bg: "#0b2214", land: "#0d2617", park: "#12321b", wood: "#143a22", water: "#05130b", road: "#2b5c3c", casing: "#173d24", minor: "#1d4a2c", rail: "#2b5c3c", label: "#cfe3d2", halo: "#0b2214", bld: "#163a24", bld3: "#1d4a2c", bound: "#6f9c80", mway: "#7a6a2a", mcase: "#3f5a2c" } };
  const curveLL = (a, b, bend = .12, n = 32) => {
    const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * bend, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * bend, out = [];
    for (let i = 0; i <= n; i++) { const t = i / n; out.push([(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mx + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * my + t * t * b[1]]); }
    return out;
  };
  const alongLL = (pts, f) => { const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const tt = f * L[L.length - 1]; let i = 1; while (i < L.length - 1 && L[i] < tt) i++; const q = (tt - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
    return { pt: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * q, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * q], i }; };
  const ML_HU = { "CooperativeGesturesHandler.WindowsHelpText": "A nagyításhoz tartsd nyomva a Ctrl billentyűt görgetés közben", "CooperativeGesturesHandler.MacHelpText": "A nagyításhoz tartsd nyomva a ⌘ billentyűt görgetés közben",
    "CooperativeGesturesHandler.MobileHelpText": "Két ujjal mozgathatod a térképet", "Map.Title": "Térkép", "NavigationControl.ZoomIn": "Nagyítás", "NavigationControl.ZoomOut": "Kicsinyítés",
    "NavigationControl.ResetBearing": "Vissza északi tájolásra", "AttributionControl.ToggleAttribution": "Források megjelenítése" };
  const TXT = {
    note: "Azt, hogy a csomag melyik ponton van, a Foxpost státusza alapján mutatjuk. A depók helyét nyilvános forrásokból vettük, ezért eltérhet a pontostól. A pontok közötti helyzet az eltelt időből becsült, nem élő GPS.",
    noMap: "A térkép most nem tölthető be.", noTiles: "A térkép csempéi most nem tölthetők be.", noDest: "A célautomata nem derül ki az adatokból – az útvonal a depónál véget ér.",
    shop: "Matthew's Fig Supply Co. raktár", depot: "Foxpost {n} depó", approx: "hozzávetőleges hely", points: "{n} pont", letters: "MFRA",
    open247: "Éjjel-nappal nyitva", open: "Nyitva:", closed: "zárva", days: "H,K,Sze,Cs,P,Szo,V",
    bNow: "Hol van most?", bDest: "Célautomata", bRoute: "Teljes útvonal", kShop: "Saját raktár", kDrop: "Feladási automata", kDepot: "Foxpost depó",
    home: "Címke kész, még nálad van", atDrop: "A feladási automatában: {n}", atDepot: "Itt van most: {n}", atDest: "Megérkezett a csomagpontba", done: "Átvéve",
    toDepot: "Úton: {n} felé", toDest: "Úton a csomagpont felé", pct: "kb. {n}%-nál", upd: "Utoljára frissítve", eta: "Becsült érkezés: {t} körül (becsült)", today: "ma", tomorrow: "holnap" };

  function create(o) {
    const T = (k, v = {}) => ((o.tr && o.tr(k)) || TXT[k]).replace(/\{(\w)\}/g, (_, x) => v[x] ?? "");
    const $c = q => MAP.wrap && MAP.wrap.querySelector(q);
    const MAP = { map: null, wrap: null, code: null, shown: false, d: null, mk: [], clus: [], van: null, vanPos: null, cur: null, ready: null, theme: null };
    function mapBox() {
      if (!MAP.wrap) {
        MAP.wrap = document.createElement("div");
        MAP.wrap.innerHTML = `<div class="whmap__box"><div class="whmap__map"></div><div class="whmap__card" id="whMapCard"></div><p class="whmap__msg" id="whMapMsg" hidden></p></div>`
          + `<p class="whmap__note">${T("note")}</p>`;
      }
      return MAP.wrap;
    }
    function place() {
      const host = o.host(); if (!host) return;
      if (!MAP.shown) { host.innerHTML = ""; return; }
      if (MAP.wrap.parentNode !== host) { host.appendChild(MAP.wrap); if (MAP.map) setTimeout(() => MAP.map.resize(), 60); }
    }
    function hide() { MAP.shown = false; MAP.code = null; if (MAP.wrap) MAP.wrap.remove(); }
    function mapTheme() {
      const m = MAP.map; if (!m || !m.getStyle() || !m.getLayer("wh-route-done")) return;
      const k = o.night() ? "night" : "day", tk = k + o.lang(); if (MAP.theme === tk) return; MAP.theme = tk;
      const c = MTH[k], set = (id, p, v) => { try { m.setPaintProperty(id, p, v); } catch {} };
      for (const l of m.getStyle().layers) {
        const id = l.id;
        if (l.type === "background") set(id, "background-color", c.bg);
        else if (l.type === "raster") set(id, "raster-opacity", o.night() ? .15 : .35);
        else if (l.type === "fill") set(id, "fill-color", /water/.test(id) ? c.water : /park/.test(id) ? c.park : /wood|grass|landcover/.test(id) ? c.wood : /building/.test(id) ? c.bld : /aeroway|pier/.test(id) ? c.minor : c.land);
        else if (l.type === "line") {
          set(id, "line-color", /water/.test(id) ? c.water : /boundary/.test(id) ? c.bound : /rail/.test(id) ? c.rail : /motorway.*casing/.test(id) ? c.mcase : /motorway/.test(id) ? c.mway : /casing/.test(id) ? c.casing : /minor|path|subtle|pier|aeroway/.test(id) ? c.minor : c.road);
          if (/^boundary_2$/.test(id)) set(id, "line-width", ["interpolate", ["linear"], ["zoom"], 3, 1.2, 8, 2.2, 12, 3]);
          if (/motorway_subtle|major_subtle/.test(id)) set(id, "line-color", c.mway);
        }
        else if (l.type === "symbol") { set(id, "text-color", /water/.test(id) ? (o.night() ? "#6f9c80" : "#2b5c3c") : c.label); set(id, "text-halo-color", c.halo);
          if (/^label_|water_name|waterway_line_label|airport/.test(id))   // a feliratok az oldal nyelvén, ha van olyan nevük
            try { m.setLayoutProperty(id, "text-field", ["coalesce", ["get", "name:" + o.lang()], ["get", "name:latin"], ["get", "name"]]); } catch {} }
        else if (l.type === "fill-extrusion") set(id, "fill-extrusion-color", c.bld3);
      }
      set("wh-route-done", "line-color", "#e0a800"); set("wh-route-rest", "line-color", o.night() ? "#ffcd03" : "#c99a00");
    }
    async function mapPoints(p) {
      const list = await apmList().catch(() => []);
      const byId = id => { id = String(id || "").toLowerCase(); return id ? list.find(a => a.pid === id || a.id.toLowerCase() === id || a.oid.toLowerCase() === id) : null; };
      const bySt = id => /^\d{1,3}$/.test(String(id || "")) ? null : byId(id);   // az 1–3 jegyű érték nem biztosan automata-azonosító, abból nem találgatunk
      const byTxt = t => { const w = " " + nrmT(t) + " "; if (w.trim().length < 6) return null; let best = null, bs = 0;
        for (const a of list) { let sc = 0; for (const x of a.words) if (w.includes(" " + x + " ")) sc += x.length >= 6 ? 2 : 1; if (sc > bs) { bs = sc; best = a; } } return bs >= 4 ? best : null; };
      const h = p.history || [], dE = h.find(x => LOCKER.has(x.s) || DONE.has(x.s)), oE = h.slice().reverse().find(x => LG.origin.has(x.s)),
        uE = h.slice().reverse().find(x => LG.toDepo.has(x.s));   // itt vette fel a futár – külön „feladva” esemény nem mindig van
      const pk = a => a && a.lat ? { lat: a.lat, lng: a.lng, name: a.name, addr: a.addr, depot: a.depot, open: a.open, findme: a.findme } : null;
      const dest = pk(byId(p.aut) || (dE && (bySt(dE.st) || byTxt(dE.n))));
      const drop = pk(byId(p.drop || (p.dropped && p.dropped.apm)) || (oE && (bySt(oE.st) || byTxt(oE.n))) || (uE && bySt(uE.st)) || byId(DROP_ID)) || DROP_FALLBACK;
      // útvonal: (raktárunk, ha ismert) → feladási automata → annak depója → (Fót központ) → célautomata depója → célautomata
      const shop = o.shop(), pts = [{ ...drop, k: "drop" }], deps = [];
      if (shop) pts.unshift({ lat: shop.lat, lng: shop.lng, addr: shop.addr, name: T("shop"), k: "shop" });
      const iDrop = shop ? 1 : 0;
      const addDep = n => { if (n && FOX_DEPOTS[n] && deps[deps.length - 1] !== n) deps.push(n); };
      addDep(drop.depot);
      const viaFot = h.some(x => /f[oó]t/i.test(`${x.n} ${x.sn}`));
      if ((dest && dest.depot && dest.depot !== drop.depot) || viaFot) addDep("Fót Depo");
      if (dest) addDep(dest.depot);
      deps.forEach(n => pts.push({ ...FOX_DEPOTS[n], ...(o.lang() === "en" && FOX_DEPOTS[n].en ? { addr: FOX_DEPOTS[n].en } : {}), name: T("depot", { n: n.replace(/\s*Depo$/i, "") }), k: "depot", dn: n }));
      if (dest) pts.push({ ...dest, k: "dest" });
      return { pts, dest, drop, deps, iDrop };
    }
    // hol tart a csomag az útvonalon? {at: pontindex}, {from, to, frac} vagy {home: true} – a címke kész, de még nem adtuk fel
    function mapState(p, P, du) {
      const h = p.history || [], s = h[0] && h[0].s, t = h[0] ? tOf(h[0]) : null, now = Date.now();
      const iDrop = P.iDrop, iDep0 = iDrop + 1, nDep = P.deps.length, iDest = P.dest ? P.pts.length - 1 : -1;
      const nIn = h.filter(x => LG.depo.has(x.s)).length, k = Math.max(0, Math.min(nDep - 1, nIn - 1));
      const mv = (from, to, ms) => ({ from, to, frac: Math.min(.95, Math.max(.05, t ? (now - t) / ms : .5)) });
      if (!s || s === "CREATE") return { home: true };   // címke van, de nincs se bejelölt feladás, se Foxpost-esemény: nincs térképes hely
      if (LG.origin.has(s)) return { at: iDrop };
      if (LOCKER.has(s) || DONE.has(s) || (cat(p) === "problem" && h.some(x => LOCKER.has(x.s)))) return iDest >= 0 ? { at: iDest } : { at: iDep0 + nDep - 1 };
      if (LG.toDepo.has(s) || (!LG.depo.has(s) && !LG.toLock.has(s) && !h.some(x => LG.depo.has(x.s)))) return nDep ? mv(iDrop, iDep0, du.A) : { at: iDrop };
      if (LG.depo.has(s)) return { at: iDep0 + k };
      const next = iDep0 + k + 1;   // depóból indult: a következő depó vagy a célautomata
      return next < iDep0 + nDep ? mv(iDep0 + k, next, du.A) : iDest >= 0 ? mv(iDep0 + k, iDest, du.B) : { at: iDep0 + k };
    }
    const openTxt = h => {
      if (typeof h === "string") { try { h = JSON.parse(h.replace(/'/g, '"')); } catch { return ""; } }
      if (!h || typeof h !== "object") return "";
      const v = Object.values(h).map(x => String(x).trim());
      if (v.length && v.every(x => /^00:00-(23:59|24:00)$/.test(x))) return T("open247");
      const dn = T("days").split(","), D = Object.fromEntries(["hetfo", "kedd", "szerda", "csutortok", "pentek", "szombat", "vasarnap"].map((d, i) => [d, dn[i]])), g = [];
      Object.entries(h).forEach(([d, x]) => { const v = String(x).trim() || T("closed"), l = g[g.length - 1]; if (l && l.v === v) l.b = D[d] || d; else g.push({ a: D[d] || d, b: null, v }); });
      return T("open") + " " + g.map(x => `${x.a}${x.b ? "–" + x.b : ""} ${x.v}`).join(" · ");
    };
    // csomagváltás: teljes útvonal, majd ráközelít a csomagra. Így akkor is látszik a váltás, ha két csomag ugyanott jár
    function intro() {
      if (!MAP.map || !MAP.d) return;
      if (mapPos().st.home) return focus("now");
      focus("route"); if (RM) return;
      const id = MAP.fly, m = MAP.map;
      setTimeout(() => { if (MAP.fly === id && MAP.shown && !m.isMoving()) focus("now"); }, 4200);
    }
    async function show(p) {
      MAP.code = p.code; MAP.shown = true;
      const w = mapBox(); place();
      const msg = $c(".whmap__msg");
      let ml;
      try { ml = await loadML(); } catch { msg.hidden = false; msg.textContent = T("noMap"); return; }
      if (MAP.code !== p.code) return;
      if (!MAP.map) {
        MAP.map = new ml.Map({ container: w.querySelector(".whmap__map"), style: "https://tiles.openfreemap.org/styles/positron", center: [19.05, 47.48], zoom: 9,
          cooperativeGestures: true, ...(o.lang() === "en" ? {} : { locale: ML_HU }), attributionControl: { compact: true }, maxPitch: 70 });
        MAP.map.addControl(new ml.NavigationControl({ visualizePitch: true }), "bottom-right");
        if (/[?&]debug\b/.test(location.search)) { const c = w.querySelector(".whmap__map"); c.whMap = MAP.map; c.whPts = () => MAP.d ? MAP.d.P.pts.map(x => [x.name, [x.lng, x.lat]]) : []; }   // csak ?debug esetén (tesztekhez)
        const far = () => w.querySelector(".whmap__map").classList.toggle("far", MAP.map.getZoom() < 9);   // távolról csak az aktuális pont címkéje látszik
        MAP.map.on("zoom", far);
        const mine = () => { MAP.fly = (MAP.fly || 0) + 1; };   // ha közben te mozgatod a térképet, nem viszi el alólad (a sima oldalgörgetés nem számít annak)
        MAP.map.on("mousedown", mine); MAP.map.on("wheel", e => (e.originalEvent.ctrlKey || e.originalEvent.metaKey) && mine()); MAP.map.on("touchstart", e => e.originalEvent.touches.length > 1 && mine());
        MAP.ready = new Promise(ok => MAP.map.on("load", () => {
          const m = MAP.map;
          try { m.addLayer({ id: "wh-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14.5,
            paint: { "fill-extrusion-color": "#e2d6b0", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": .85 } }); } catch {}
          m.addSource("wh-route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addLayer({ id: "wh-route-rest", type: "line", source: "wh-route", filter: ["==", ["get", "k"], "rest"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#c99a00", "line-width": 3.5, "line-dasharray": [1.5, 2] } });
          m.addLayer({ id: "wh-route-done", type: "line", source: "wh-route", filter: ["==", ["get", "k"], "done"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#e0a800", "line-width": 5 } });
          MAP.theme = null; mapTheme(); ok(m);
          const at = m.getContainer().querySelector(".maplibregl-ctrl-attrib"); if (at) at.classList.remove("maplibregl-compact-show");   // összecsukva, az (i) gombbal nyílik
          let cq = 0; m.on("move", () => { if (!cq) cq = requestAnimationFrame(() => { cq = 0; mapCluster(); }); });
        }));
        MAP.map.on("error", e => { if (/style|Failed to fetch/i.test(String(e && e.error && e.error.message))) { msg.hidden = false; msg.textContent = T("noTiles"); } });
      }
      const [P] = await Promise.all([mapPoints(p), MAP.ready]); if (MAP.code !== p.code) return;
      MAP.d = { p, P, du: o.durations() };
      msg.hidden = !!P.dest; if (!P.dest) msg.textContent = T("noDest");
      // a pontok jelölői
      MAP.mk.forEach(m => m.remove()); MAP.mk = [];
      const L = P.pts.map(x => [x.lng, x.lat]);
      MAP.legs = L.slice(1).map((b, i) => curveLL(L[i], b, (i + 1 - P.iDrop) % 2 ? -.1 : .1));
      P.pts.forEach((x, i) => {
        const el = document.createElement("button"); el.type = "button";
        el.className = `whpt k-${x.k}${x.lvl === "town" ? " approx" : ""}`; el.dataset.mi = i;
        el.innerHTML = `<span>${T("letters")["shop drop depot dest".split(" ").indexOf(x.k)]}</span><em>${esc(x.k === "depot" && x.lvl === "town" ? x.name + ` (${T("approx")})` : x.name)}</em>`;
        el.title = x.name; el.setAttribute("aria-label", x.name);
        el.addEventListener("click", ev => { ev.stopPropagation(); focus(i); });
        MAP.mk.push(new ml.Marker({ element: el }).setLngLat([x.lng, x.lat]).addTo(MAP.map));
      });
      if (!MAP.van) {
        const v = document.createElement("div"); v.className = "whvan";
        v.innerHTML = `<svg viewBox="0 0 40 28" width="40" height="28" aria-hidden="true"><rect x="1" y="4" width="24" height="17" rx="3" fill="#fffdf4" stroke="#12321b" stroke-width="2"/><path d="M25 9h7l6 6v6H25z" fill="#12321b"/><path d="M28 11h3.5l3.5 4h-7z" fill="#bfe3cc"/><rect x="3" y="15" width="20" height="3" fill="#ffcd03"/><circle cx="9" cy="23" r="3.4" fill="#1d1f18"/><circle cx="31" cy="23" r="3.4" fill="#1d1f18"/></svg>`;
        MAP.van = new ml.Marker({ element: v, offset: [0, -30] }).setLngLat(L[0]).addTo(MAP.map);
      }
      MAP.vanPos = null; MAP.clus && MAP.clus.forEach(c => c.remove()); MAP.clus = [];
      tick();
      if (MAP.seen && MAP.seen !== p.code) intro(); else focus("now");   // első megnyitáskor a csomag helyére repül; másik csomagra váltva előbb a teljes útvonal látszik
      MAP.seen = p.code;
    }
    // a túl közeli (28 px-nél közelebbi) pontok egy közös jelölőbe olvadnak; rákattintva szétnyílnak
    const town = x => { const t = String(x.addr || "").match(/\d{4}\s+([A-ZÁÉÍÓÖŐÚÜŰ][^\s,]+)/); return t ? t[1] : x.k === "depot" ? String(x.dn || "").replace(/\s*Depo$/i, "") : x.name; };
    function mapCluster() {
      const m = MAP.map, D = MAP.d; if (!m || !D || !MAP.mk.length) return;
      const P = D.P, xy = P.pts.map(x => m.project([x.lng, x.lat])), used = new Set(), groups = [];
      P.pts.forEach((x, i) => { if (used.has(i)) return; const g = [i]; used.add(i);
        P.pts.forEach((y, j) => { if (!used.has(j) && g.some(k => Math.hypot(xy[k].x - xy[j].x, xy[k].y - xy[j].y) < 28)) { g.push(j); used.add(j); } }); groups.push(g); });
      MAP.clus.forEach(c => c.remove()); MAP.clus = [];
      const here = MAP.mk.findIndex(mk => mk.getElement().classList.contains("here"));
      groups.forEach(g => {
        g.forEach(i => MAP.mk[i].getElement().style.visibility = g.length > 1 ? "hidden" : "");
        if (g.length < 2) return;
        const lng = g.reduce((a, i) => a + P.pts[i].lng, 0) / g.length, lat = g.reduce((a, i) => a + P.pts[i].lat, 0) / g.length;
        const el = document.createElement("button"); el.type = "button"; el.className = "whpt whpt--c" + (g.includes(here) ? " here" : "");
        const nm = [...new Set(g.map(i => town(P.pts[i])))].join(" / ");
        el.innerHTML = `<span>${g.length}</span><em>${esc(nm)} · ${T("points", { n: g.length })}</em>`; el.title = g.map(i => P.pts[i].name).join(", ");
        el.addEventListener("click", ev => { ev.stopPropagation(); const b = new maplibregl.LngLatBounds(); g.forEach(i => b.extend([P.pts[i].lng, P.pts[i].lat]));
          m.stop(); m.setPadding({ top: 0, right: 0, bottom: 0, left: 0 }); m.fitBounds(b, { padding: mapPad(), maxZoom: 15, pitch: 40, ...(RM ? { animate: false } : { duration: 1800 }) }); });
        MAP.clus.push(new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(m));
      });
    }
    function mapPos() {   // a furgon becsült helye + kirajzolandó megtett/hátralévő szakasz
      const { p, P, du } = MAP.d, st = mapState(p, P, du), L = MAP.legs, pts = P.pts.map(x => [x.lng, x.lat]);
      if (st.home) return { st, pos: null, done: [], rest: L.flat() };
      if (st.at != null) return { st, pos: pts[st.at], done: L.slice(0, st.at).flat(), rest: L.slice(st.at).flat() };
      const leg = L[st.from], a = alongLL(leg, st.frac);
      return { st, pos: a.pt, done: L.slice(0, st.from).flat().concat(leg.slice(0, a.i), [a.pt]), rest: [a.pt].concat(leg.slice(a.i), L.slice(st.to).flat()) };
    }
    function vanTo(pos) {   // finom csúszás az új becsült pontra
      const from = MAP.vanPos || pos; MAP.vanPos = pos;
      if (RM || !from || (from[0] === pos[0] && from[1] === pos[1])) { MAP.van.setLngLat(pos); return; }
      const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 1200), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        MAP.van.setLngLat([from[0] + (pos[0] - from[0]) * e, from[1] + (pos[1] - from[1]) * e]); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    function tick() {
      const D = MAP.d; if (!D || !MAP.map || D.p.code !== MAP.code) return;
      const r = mapPos(), line = c => ({ type: "Feature", properties: { k: c }, geometry: { type: "LineString", coordinates: r[c].length > 1 ? r[c] : [] } });
      const src = MAP.map.getSource("wh-route"); if (src) src.setData({ type: "FeatureCollection", features: [line("done"), line("rest")] });
      if (r.pos) vanTo(r.pos);
      MAP.mk.forEach((m, i) => m.getElement().classList.toggle("here", r.st.at === i)); mapCluster();
      MAP.van.getElement().classList.toggle("at", r.st.at != null);
      MAP.van.getElement().style.display = r.st.home || r.st.at != null ? "none" : "";   // pihenő ponton a pulzáló jelölő mutatja (a raktárnál a furgon a pont fölött áll)
      if (!MAP.cur || MAP.cur === "now") mapCard("now");
    }
    function mapCard(view, i) {
      const D = MAP.d; if (!D) return;
      const { p, P, du } = D, r = mapPos(), h = p.history && p.history[0], since = h && h.d ? o.ago(h.d) : "", now = Date.now();
      const on = view === "pt" ? (P.dest && i === P.pts.length - 1 ? "dest" : "") : MAP.cur === "route" ? "route" : "now", pr = k => `data-mapgo="${k}" aria-pressed="${k === on}"`;
      const pt = i != null ? P.pts[i] : null, btns = `<div class="whmap__btns"><button type="button" ${pr("now")}>${T("bNow")}</button>${P.dest ? `<button type="button" ${pr("dest")}>${T("bDest")}</button>` : ""}<button type="button" ${pr("route")}>${T("bRoute")}</button></div>`;
      let html;
      if (view === "pt" && pt) {
        const kind = { shop: T("kShop"), drop: T("kDrop"), depot: T("kDepot") + (pt.lvl === "town" ? ` – ${T("approx")}` : ""), dest: T("bDest") }[pt.k];
        html = `<small>${kind}</small><b>${esc(pt.name)}</b>${pt.addr ? `<span>${esc(pt.addr)}</span>` : ""}${pt.open ? `<span>${esc(openTxt(pt.open))}</span>` : ""}${pt.findme && o.lang() === "hu" ? `<span class="whmap__x">${esc(strip(String(pt.findme).split(/<br/i)[0]).slice(0, 110))}</span>` : ""}`;
      } else {
        const st = r.st, cur = st.at != null ? P.pts[st.at] : null, nxt = st.to != null ? P.pts[st.to] : null, pc = st.frac != null ? Math.round(st.frac * 100) : 0;
        const pct = o.estimate === false ? "" : ` · ${T("pct", { n: pc })}`;
        const head = st.home ? T("home") : cur && cur.k === "drop" ? T("atDrop", { n: cur.name.replace(/^[AZ]-BOX\s+(?:Bp\.\s*\d+\.\s*ker\.\s*)?/, "") }) : cur && cur.k === "depot" ? T("atDepot", { n: cur.name }) : cur && cur.k === "dest" ? T(cat(p) === "done" ? "done" : "atDest") : nxt && nxt.k === "depot" ? T("toDepot", { n: nxt.name }) + pct : T("toDest") + pct;
        let eta = null; const t = h ? tOf(h) : null;
        if (t && st.to != null && nxt && nxt.k === "dest" && du.realB && o.estimate !== false) eta = t + du.B;
        const day = ts => { const d = new Date(ts), dd = Math.round((new Date(d.toDateString()) - new Date(new Date().toDateString())) / 864e5); return (dd === 0 ? T("today") : dd === 1 ? T("tomorrow") : d.toLocaleDateString("hu-HU", { month: "short", day: "numeric" })) + " " + d.toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" }); };
        html = `<b><i></i>${esc(head)}${since && st.at != null ? ` · ${esc(since)}` : ""}</b>${st.home && o.homeHint ? o.homeHint() : ""}${o.lines ? o.lines(p) : ""}${P.dest ? `<span>${T("bDest")}: ${esc(P.dest.name)}</span>` : ""}${since ? `<span>${T("upd")}: ${esc(since)}</span>` : ""}${eta && eta > now ? `<span>${T("eta", { t: esc(day(eta)) })}</span>` : ""}`;
      }
      $c(".whmap__card").innerHTML = html + btns;
    }
    // a kártya és a vezérlők ne takarják a célpontot: minden kameramozgás ennyi szabad helyet hagy
    function mapPad(route) {
      const card = $c(".whmap__card"), narrow = matchMedia("(max-width:760px)").matches;
      return narrow ? { top: (card ? card.offsetHeight : 40) + 24, left: 36, right: 64, bottom: 40 }
                    : route ? { top: 44, left: (card ? card.offsetWidth : 280) + 90, right: 70, bottom: 48 }   // teljes útvonalnál nagyobb legyen a kép
                    : { top: 40, left: (card ? card.offsetWidth : 280) + 100, right: 150, bottom: 48 };   // a címkék fél szélessége is beleférjen
    }
    // a kamera: „hol van most?”, célautomata, egy pont, teljes útvonal – animált repüléssel (csökkentett mozgásnál ugrással)
    function focus(what) {
      const m = MAP.map, D = MAP.d; if (!m || !D) return;
      const r = mapPos(), P = D.P, go = (center, zoom, pitch, bearing = 0, spin) => {
        if (RM) return m.jumpTo({ center, zoom, pitch, bearing, padding: mapPad() });
        // kitávolít, átrepül, ráközelít. Az idő a távolsággal nő; maxDuration nem lehet, mert hosszabb útnál a MapLibre animáció helyett ugrana
        const km = m.getCenter().distanceTo(maplibregl.LngLat.convert(center)) / 1000;
        const duration = Math.min(5600, 1500 + 520 * Math.log2(1 + km / 2) + 90 * Math.abs(m.getZoom() - zoom));
        const id = MAP.fly = (MAP.fly || 0) + 1; m.stop();
        m.flyTo({ center, zoom, pitch, bearing, padding: mapPad(), curve: 1.5, duration, essential: true });
        if (spin) m.once("moveend", () => { if (MAP.fly === id && !m.isMoving() && m.getCenter().distanceTo(maplibregl.LngLat.convert(center)) < 2000) m.easeTo({ bearing: bearing + 24, duration: 2400, easing: t => t * (2 - t), essential: true }); });
      };
      MAP.cur = typeof what === "number" ? "pt" : what;
      if (what === "route" || (what === "now" && r.st.home)) {   // még nem adtuk fel: nem jelölünk ki pontot
        const near = what === "now" && P.iDrop, b = new maplibregl.LngLatBounds();   // near: a raktár és a feladási automata környéke
        (near ? P.pts.slice(0, 2) : P.pts).forEach(c => b.extend([c.lng, c.lat])); if (!near) MAP.legs.flat().forEach(c => b.extend(c));
        mapCard("now"); MAP.fly = (MAP.fly || 0) + 1;
        m.stop(); m.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });   // a flyTo paddingja megmarad – itt nullázzuk, különben összeadódna
        m.fitBounds(b, { padding: mapPad(!near), maxZoom: 15, pitch: 0, bearing: 0, ...(RM ? { animate: false } : { duration: 2800, curve: 1.5, essential: true }) });
        return;
      }
      if (what === "dest" && P.dest) return focus(P.pts.length - 1);
      if (typeof what === "number") {
        mapCard("pt", what); const x = P.pts[what]; go([x.lng, x.lat], x.k === "depot" ? (x.lvl === "town" ? 11.5 : 15.2) : 17, x.lvl === "town" ? 30 : 55, -15, true);
        mapCard("pt", what); return;
      }
      // „hol van most?”
      mapCard("now");
      if (r.st.at != null) { const x = P.pts[r.st.at]; go(r.pos, x.k === "depot" ? (x.lvl === "town" ? 11.5 : 15.5) : 16.5, x.lvl === "town" ? 30 : 50, -12, true); }
      else go(r.pos, 11, 35, 0, false);
      mapCard("now");
    }

    return { show, tick, place, hide, focus, intro, theme: mapTheme, get code() { return MAP.code; }, get shown() { return MAP.shown; }, get ready() { return !!MAP.map; } };
  }

  return { DONE, LOCKER, PROBLEM, LG, cat, tOf, nrmT, apmList, create };
})();
