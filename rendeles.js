/* rendeles.html: csomagkövetés csomagszámmal vagy rendelési számmal, és az „Így rendelhetsz” bemutató.
   A keresett szám a böngészőben marad: ebből számoljuk ki a fájl nevét és kulcsát (PBKDF2), így a szerver csak a fájlnevet látja.
   A data/t/<azonosító>.json tartalma: állapot, státuszkódok idővel, automaták azonosítója – vásárlói adat nincs benne (scripts/packages.py). */
(() => {
  const $ = id => document.getElementById(id);
  const { RM, P, ic, n1, scene, view } = MFRaktar, { LG, LOCKER, DONE } = MFTerkep;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const MSG = '<a href="https://m.me/100091130775442" target="_blank" rel="noopener">Írj nekünk Messengeren</a>';
  const HU = {
    "rk.tap": "Koppints egy lépésre, és megmutatjuk a rajzon.", "rk.pause": "Mozgás leállítása", "rk.play": "Mozgás indítása", "rk.stock": "Raktáron: <b>{n}</b> darab, <b>{k}</b> féle",
    "trk.busy": "Keresés…", "trk.nf": "Ezt a számot nem találjuk.",
    "trk.nfD": "Nézd meg, minden karaktert jól írtál-e be. Az új rendelések a következő frissítésünk után jelennek meg itt. Így sem megy? " + MSG + ", és utánanézünk.",
    "trk.err": "Most nem sikerült a keresés. Ellenőrizd az internetkapcsolatot, és próbáld újra.", "trk.old": "A böngésződ nem tudja futtatni a keresést. Frissítsd, vagy írj nekünk Messengeren.",
    "trk.kParcel": "Csomag: {n}", "trk.kOrder": "Rendelés: {n}", "trk.tail": "a csomagszám vége: {n}", "trk.back": "Új keresés", "trk.fox": "Megnyitás a Foxpost oldalán ↗",
    "trk.upd": "Utoljára frissítve: {t}", "trk.updHint": "Ekkor változott utoljára az állapot. A Foxpostot naponta többször nézzük meg.", "trk.hist": "Eddig ez történt", "trk.tl": "Hol tart a rendelésed",
    "trk.t0": "Rendelés", "trk.t1": "Csomagolva", "trk.t2": "Feladva", "trk.t3": "Úton", "trk.t4": "Átvehető",
    "trk.order": "Megvan a rendelésed", "trk.orderD": "Készítjük elő. Amint a csomag elindul, itt látod, hol jár.",
    "trk.packed": "Becsomagoltuk a rendelésed", "trk.packedD": "Amint a csomag elindul, itt látod, hol jár.",
    "trk.label": "Összekészítettük, hamarosan feladjuk", "trk.labelD": "Amint a Foxposthoz kerül, itt látod, hol jár.",
    "trk.drop": "A feladási automatában várja a futárt", "trk.dropD": "Onnan viszi tovább a Foxpost futára.",
    "trk.todepot": "Úton a Foxpost raktárába", "trk.todepotD": "A Foxpost futára már átvette a csomagot.",
    "trk.depot": "A Foxpost raktárában van", "trk.depotD": "Innen indul tovább az automatád felé.",
    "trk.tolocker": "Úton az automatád felé", "trk.tolockerD": "Elindult a Foxpost raktárából.",
    "trk.transit": "Úton van a Foxposttal", "trk.transitD": "A csomagodat a Foxpost kezeli.",
    "trk.sent": "Feladtuk a csomagod", "trk.sentD": "Ehhez a küldeményhez itt nincs részletes követés. Ha kérdésed van, " + MSG.replace("Írj", "írj") + ".",
    "trk.locker": "Átvehető az automatában", "trk.lockerD": "A csomagod megérkezett a célautomatába.",
    "trk.done": "Átvetted a csomagot", "trk.doneD": "Köszönjük, hogy nálunk rendeltél!",
    "trk.back_": "Visszaúton van hozzánk", "trk.back_D": MSG + ", és együtt megoldjuk.",
    "trk.problem": "Gond van a kézbesítéssel", "trk.problemD": MSG + ", és utánanézünk.", "trk.over": "Lejárt az átvételi idő",
    "trk.h.label": "Elkészült a csomagcímke", "trk.h.drop": "Bekerült a feladási automatába", "trk.h.todepot": "Átvette a Foxpost futára", "trk.h.depot": "Megérkezett a Foxpost raktárába", "trk.h.tolocker": "Elindult az automata felé",
    "trk.h.transit": "A Foxpost kezeli", "trk.h.locker": "Bekerült a célautomatába", "trk.h.done": "Átvetted", "trk.h.back": "Visszaküldés alatt", "trk.h.problem": "Kézbesítési probléma",
    "ago.now": "most", "ago.m": "{n} perce", "ago.h": "{n} órája", "ago.d": "{n} napja",
    "map.home": "Összekészítettük, hamarosan feladjuk", "map.shop": "Matthew's Fig Supply Co." };
  const I = window.MFI18n || { lang: () => "hu", en: () => null };
  Object.assign(HU, { "trk.p.packed": "Összekészítettük a rendelésed", "trk.p.packedD": "Írunk, amikor átveheted. Az időpontot előre egyeztetjük.", "trk.p.order": "Megvan a rendelésed", "trk.p.orderD": "Készítjük elő. Személyesen veszed át, írunk, amikor kész.", "trk.p.locker": "Átveheted a rendelésed", "trk.p.lockerD": "Az egyeztetett időpontban várunk. Ha még nincs időpontod, válaszolj a levelünkre.",
    "trk.p.done": "Átvetted a rendelésed", "trk.s.packed": "Becsomagoltuk a rendelésed", "trk.s.packedD": "Hamarosan feladjuk.", "trk.s.order": "Megvan a rendelésed", "trk.s.orderD": "Készítjük elő, és írunk, amint feladtuk.", "trk.cancelled": "Ezt a rendelést lemondták", "trk.cancelledD": "Ha szerinted ez tévedés, " + MSG.replace("Írj", "írj") + ".", "trk.s.done": "Megérkezett a rendelésed",
    "trk.tp1": "Összekészítve", "trk.tp2": "Átvehető", "trk.tp3": "Átvéve", "trk.ts3": "Megérkezett" });
  const EN = { "trk.p.packed": "Your order is packed", "trk.p.packedD": "We write when you can collect it. We agree on a time first.", "trk.p.order": "We have your order", "trk.p.orderD": "We are preparing it. You collect it in person; we write when it is ready.", "trk.p.locker": "Your order is ready to collect", "trk.p.lockerD": "See you at the agreed time. If you have no appointment yet, reply to our e-mail.",
    "trk.p.done": "You have collected your order", "trk.s.packed": "Your order is packed", "trk.s.packedD": "We will ship it soon.", "trk.s.order": "We have your order", "trk.s.orderD": "We are preparing it and will write when it is shipped.", "trk.cancelled": "This order was cancelled", "trk.cancelledD": "If you think this is a mistake, " + MSG.replace("Írj nekünk Messengeren", "message us on Messenger") + ".", "trk.s.done": "Your order has arrived",
    "trk.tp1": "Packed", "trk.tp2": "Ready", "trk.tp3": "Collected", "trk.ts3": "Arrived", "trk.sent": "Your parcel has been sent", "trk.sentD": 'There is no detailed tracking here for this shipment. Any questions? ' + MSG.replace("Írj nekünk Messengeren", "Message us on Messenger") + "." };
  const T = (k, v = {}) => (I.en(k) || (I.lang() === "en" && EN[k]) || HU[k] || "").replace(/\{(\w)\}/g, (_, x) => v[x] ?? "");
  const loc = () => (I.lang() === "en" ? "en-GB" : "hu-HU");
  const ago = d => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); if (isNaN(m)) return "";
    return m < 2 ? T("ago.now") : m < 60 ? T("ago.m", { n: m }) : m < 1410 ? T("ago.h", { n: Math.round(m / 60) }) : T("ago.d", { n: Math.max(1, Math.round(m / 1440)) }); };
  const fmt = d => { const t = new Date(d); return isNaN(t) ? "" : t.toLocaleString(loc(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };

  // ---------- keresés ----------
  const SALT = new TextEncoder().encode("matthewsfigs.hu/track/v1"), ROUNDS = 600000;
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  // ugyanaz, mint a packages.py track_norm() függvénye: szóköz, kötőjel, # és a BL előtag nem számít
  const norm = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(?:BRICKLINK|BL)(?=\d)/, "");
  async function lookup(n) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(n), "PBKDF2", false, ["deriveBits"]);
    const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: SALT, iterations: ROUNDS, hash: "SHA-256" }, base, 384));
    const id = [...raw.slice(32)].map(b => b.toString(16).padStart(2, "0")).join("");
    const r = await fetch(`data/t/${id}.json`, { cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("http" + r.status);
    const f = await r.json(), key = await crypto.subtle.importKey("raw", raw.slice(0, 32), "AES-GCM", false, ["decrypt"]);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(f.iv) }, key, b64(f.ct))));
  }
  // ami a közzétett fájlok között nincs meg (pl. webshoprendelés), azt a rendelésfogadótól kérdezzük; az csak az állapotot adja vissza, nevet, címet, tételt nem
  let jel = "";   // a levélben lévő hivatkozás jele: ezzel a célautomata is látszik; a beírt rendelésszámmal nem
  async function ask(n) {
    if (!window.MFShop) return null;
    await MFShop.ready; const u = MFShop.endpoint(); if (!u) return null;
    const r = await (await fetch(u, { method: "POST", body: JSON.stringify({ type: "track", no: n, t: jel, lang: I.lang() }) })).json();
    if (!r.ok) throw new Error("track"); return r.found ? r.d : null;
  }
  let hit = null, note = null, seq = 0;   // hit: { n: a beírt szám, d: a fájl tartalma }
  const drawNote = () => { $("trkNote").hidden = !note; $("trkNote").innerHTML = note ? (note === "nf" ? `<b>${T("trk.nf")}</b> ${T("trk.nfD")}` : T("trk." + note)) : ""; };
  async function search(v, scroll) {
    const n = norm(v), my = ++seq;
    if (!window.crypto || !crypto.subtle) { note = "old"; return drawNote(); }
    stopAuto(); note = "busy"; drawNote(); $("trkGo").disabled = true;
    let d = null;
    try { d = n.length >= 5 && n.length <= 40 ? await lookup(n) || await ask(n) : null; note = d ? null : "nf"; }
    catch { note = "err"; }
    if (my !== seq) return;
    $("trkGo").disabled = false;
    hit = d ? { n: String(v).trim().toUpperCase().replace(/\s+/g, " "), no: n, d } : null;
    if (d) history.replaceState(null, "", "#k=" + encodeURIComponent(n) + (jel ? "&t=" + jel : ""));
    drawNote(); draw();
    if (hit && scroll) $("rkBox").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
  }
  function clear() { seq++; hit = null; note = null; $("trkNo").value = ""; history.replaceState(null, "", location.pathname + location.search); drawNote(); draw(); $("trkNo").focus(); }

  // ---------- a jelenet ----------
  const dn = MFRaktar.daynight(() => { drawNight(); drawScene(); map.theme(); });   // napnyugtától napkeltéig éjszakai nézet
  let step = -1;
  const FOX = new Set(["drop", "todepot", "depot", "tolocker", "transit", "locker", "done", "back", "problem"]);
  // hova kerül a megtalált rendelés a rajzon, és hova nézzen a kamera
  const spot = s => s === "cancelled" ? "shelf" : s === "order" ? "shelf" : s === "packed" || s === "label" ? "staged" : s === "drop" || s === "locker" || s === "done" ? "locker" : "road";
  // más szállítóval ment rendelés: csak azt tudjuk, hogy feladtuk – nincs térkép, és a (foxpostos) kamionra sem mutatunk rá
  const isSent = d => d.stage === "transit" && d.kind === "order" && !d.parcel && !(d.history || []).length;
  const VIEWS = { shelf: [[4.4, 1.6, 1.2], 2.5], staged: [[10.6, 3.4, .6], 2.6], locker: [[18.9, 14.1, 1], 2.4], road: [[21.7, 7.5, .6], 1.7] };
  const STEPV = [[[5, 1.7, 1.4], 2.2], [[10.7, 3.6, .5], 2.5], [[6.2, 5.8, .9], 3], [[16.2, 4.4, .6], 2], [[18.9, 14.1, 1], 2.4]];
  const STEPM = [[5.2, 1.4, 3.3], [10.1, 2.65, 1.1], [6.1, 5.7, 1.75], [13.05, 1.9, 3], [18.9, 14.85, 2.8]];
  // a teljes kép kerete a doboz arányához igazodik, így odarepülésnél sincs üres csík
  // (a rajz teteje y = 50, alja 655; magas dobozban – telefonon – a fölös hely felülre kerül, hogy a felirat ne takarjon)
  const frame = () => { const e = $("rkStage"), q = (e.clientHeight || 563) / (e.clientWidth || 908), h = Math.max(607, 908 * q), w = h / q; return { x: 454 - w / 2, y: 657 - h, w, h }; };
  const cam = view($("whSvg"), $("rkStage"), { box: frame, onUser: () => stopAuto() });
  if ("ResizeObserver" in window) new ResizeObserver(() => cam.refresh()).observe($("rkStage"));
  function model() {
    const dummy = (n, k) => Array.from({ length: n }, (_, i) => ({ id: k + i })), me = hit && { id: "me", me: true }, at = hit && !isSent(hit.d) && spot(hit.d.stage);
    const m = hit ? { shelf: at === "shelf" ? [me] : [], staged: at === "staged" ? [me] : [], dock: dummy(1, "d"), road: at === "road" ? [me] : [], locker: at === "locker" ? [me] : [] }
      : { shelf: dummy(6, "s"), staged: dummy(3, "r"), dock: dummy(1, "d"), road: dummy(2, "u"), locker: [] };
    m.open = m.shelf.concat(m.staged);
    return m;
  }
  function drawScene() {
    const m = model(), dk = m.dock[0], txt = {};
    for (const k of ["wait", "name", "board", "locker"]) { const v = I.en("scene." + k); if (v) txt[k] = v; }
    $("rkBox").classList.toggle("wh-n", dn.night);
    $("whSvg").innerHTML = scene(m, { night: dn.night, txt, pins: false, nums: false, busy: true, docks: [{ p: dk }, { o: {} }, {}], lifts: [{ on: true }, { on: true }],
      kind: p => (p === dk ? "create" : "transit"), mark: p => p.me, item: (_, x) => (x.me ? "me" : ""), dock: () => "", liftHit: (_, b) => `<g>${b}</g>`,
      hit: (k, b) => (k === "me" ? `<g class="wh-it is-sel" id="rkMe">${b}</g>` : `<g>${b}</g>`) });
    mark();
  }
  // sárga mutató a rajz egy pontja fölött
  function mark() {
    const old = $("rkMk"); if (old) old.remove();
    let xy = null; const me = $("rkMe");
    if (hit) { if (me && !me.querySelector("animateMotion")) try { const b = me.getBBox(); xy = [b.x + b.width / 2, b.y - 6]; } catch {} }
    else if (step >= 0) xy = P(...STEPM[step]);
    if (xy) $("whSvg").insertAdjacentHTML("beforeend", `<g id="rkMk" pointer-events="none" transform="translate(${n1(xy[0])},${n1(xy[1])})"><g class="wh-bob"><path d="M0 0l-9-11h18z" fill="#ffcd03" stroke="#12321b" stroke-width="1.6" stroke-linejoin="round"/></g></g>`);
  }

  // ---------- „Így rendelhetsz” lépések ----------
  const btns = [...$("rkSteps").querySelectorAll("button")];
  function go(i) {
    step = i;
    btns.forEach((b, k) => (k === i ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current")));
    $("rkTxt").innerHTML = i >= 0 ? btns[i].querySelector("span").innerHTML : T("rk.tap");
    mark(); if (i >= 0) cam.fly(...STEPV[i]); else cam.fly(null);
  }
  let auto = null, playing = true;
  const stopAuto = () => { clearInterval(auto); auto = null; };
  const startAuto = () => { stopAuto(); if (RM || hit) return; auto = setInterval(() => { if (cam.visible() && playing) go(step >= 4 ? -1 : step + 1); }, 6500); };
  btns.forEach((b, i) => b.addEventListener("click", () => { stopAuto(); go(i); }));
  ["pointerdown", "keydown"].forEach(e => $("rkBox").addEventListener(e, ev => { if (!ev.target.closest("#rkPlay")) stopAuto(); }));
  $("trkForm").addEventListener("focusin", stopAuto);

  // ---------- a találat ----------
  const over = h => h[0] && /^OVERTIME/.test(h[0].s);
  const hGroup = s => s === "CREATE" ? "label" : LG.origin.has(s) ? "drop" : LG.toDepo.has(s) ? "todepot" : LG.depo.has(s) ? "depot" : LG.toLock.has(s) ? "tolocker" : LOCKER.has(s) ? "locker"
    : s === "RECEIVE" || s === "HDRECEIVE" ? "done" : /RETURN|BACKTOSENDER/.test(s) ? "back" : /^(OVERTIME|HDUNDELIV|BACKLOG|EMPTYSLOT|DESTROYED)/.test(s) ? "problem" : "transit";
  const map = MFTerkep.create({ host: () => $("rkMap"), night: () => dn.night, lang: () => I.lang(), ago, shop: () => null, estimate: false,
    durations: () => ({ A: 6 * 3600e3, B: 12 * 3600e3, W: null, realA: false, realB: false }),
    tr: k => I.en("map." + k) || HU["map." + k] || null });
  function drawHit() {
    const { d, n } = hit, s = d.stage, h = d.history || [], order = d.kind === "order";
    const sent = isSent(d);
    const hd = h.some(x => /^HD/.test(x.s));   // házhozszállítás: nem automatába megy
    // személyes átvétel, postai levél, Packeta: más lépések és szövegek, mint a Foxpostnál
    const pick = d.how === "pickup", egy = pick || ["letter", "packeta"].includes(d.how), ss = pick ? "p." : "s.", own = T("trk." + ss + s) ? ss + s : "";
    const k = egy && own ? own : sent ? "sent" : s === "back" ? "back_" : s === "tolocker" && hd ? "transit" : s;
    const LAB = pick ? ["trk.t0", "trk.tp1", "trk.tp2", "trk.tp3"] : egy ? ["trk.t0", "trk.t1", "trk.t2", "trk.ts3"] : ["trk.t0", "trk.t1", "trk.t2", "trk.t3", "trk.t4"];
    const cur = egy ? { order: 0, packed: 1, label: 1, done: 4 }[s] ?? 2 : sent ? 2 : { order: 0, packed: 1, label: 1, drop: 2, todepot: 3, depot: 3, tolocker: 3, transit: 3, locker: 4, done: 5 }[s] ?? (h.some(x => LOCKER.has(x.s)) ? 4 : 3), bad = s === "back" || s === "problem" || s === "cancelled";
    // egymás utáni azonos lépésekből egy elég
    const hist = h.map(x => ({ g: hGroup(x.s), o: /^OVERTIME/.test(x.s), d: x.d })).filter((x, i, a) => !i || x.g !== a[i - 1].g);
    $("rkRes").innerHTML = `<p class="rk__no">${esc(T(order ? "trk.kOrder" : "trk.kParcel", { n }))}${order && d.parcel ? ` · ${esc(T("trk.tail", { n: d.parcel }))}` : ""}</p>`
      + `<h2>${T(s === "problem" && over(h) ? "trk.over" : "trk." + k)}</h2><p>${T(`trk.${k}D`)}</p>`
      + (h[0] ? `<p class="rk__when">${esc(fmt(h[0].d))} · ${esc(ago(h[0].d))}</p>` : "")
      + (hist.length ? `<h3>${T("trk.hist")}</h3><ol class="rk__hist">${hist.map(x => `<li><time>${esc(fmt(x.d))}</time><span>${T(x.o ? "trk.over" : "trk.h." + (x.g === "tolocker" && hd ? "transit" : x.g))}</span></li>`).join("")}</ol>` : "")
      + `<div class="rk__links">${!order ? `<a class="btn btn--line" href="https://foxpost.hu/csomagkovetes?code=${encodeURIComponent(hit.no)}" target="_blank" rel="noopener noreferrer">${T("trk.fox")}</a>` : ""}<button class="btn btn--line" type="button" id="rkBack">${T("trk.back")}</button></div>`
      + (d.updated ? `<p class="rk__small">${esc(T("trk.upd", { t: ago(d.updated) }))}.${sent ? "" : " " + T("trk.updHint")}</p>` : "");
    $("rkLine").innerHTML = `<ol class="wh__steps" style="grid-template-columns:repeat(${LAB.length},1fr)" aria-label="${esc(T("trk.tl"))}"><s style="width:${Math.min(cur, LAB.length - 1) * 100 / LAB.length}%"></s>${LAB.map((_, j) => `<li class="${j < cur ? "is-done" : j === cur ? "is-cur" + (bad ? " is-bad" : "") : ""}"${j === cur ? ` aria-current="step"` : ""}><i>${j < cur ? "✓" : bad && j === cur ? "!" : j + 1}</i>${T(LAB[j])}</li>`).join("")}</ol>`;
    $("rkBack").onclick = clear;
    // térkép csak akkor, ha a csomag tényleg a Foxposttal megy, és az útvonal értelmes
    if (s === "order" || s === "packed" || sent || bad || egy) { map.hide(); return; }
    map.show({ code: hit.no + I.lang(), status: h[0] ? h[0].s : "CREATE", history: h, aut: d.dest, drop: d.drop });
  }
  function draw() {
    const f = !!hit;
    $("rkBox").classList.toggle("is-found", f); $("rkHow").hidden = f; $("rkTxt").hidden = f; $("rkRes").hidden = !f; $("rkTrack").hidden = !f; $("rkTitle").hidden = f; $("rkSoon").hidden = f || soonOver();
    if (f) step = -1; else map.hide();
    drawScene();
    if (f) { drawHit(); cam.fly(...(isSent(hit.d) ? [null] : VIEWS[spot(hit.d.stage)])); } else go(step);
  }
  const soonOver = () => !!(window.MFShop && MFShop.enabled());   // ha már nyitva a webshop, a bejelentés eltűnik

  // ---------- kezelők ----------
  document.querySelectorAll("#rk [data-ic]").forEach(e => e.insertAdjacentHTML("afterbegin", ic(e.dataset.ic)));
  const drawPlay = () => { const b = $("rkPlay"), l = T(playing ? "rk.pause" : "rk.play"); b.hidden = RM; b.innerHTML = ic(playing ? "pause" : "play", 16); b.title = l; b.setAttribute("aria-label", l); };
  $("rkPlay").onclick = () => { playing = !playing; cam.hold(!playing); drawPlay(); if (playing) startAuto(); else stopAuto(); };
  const drawNight = () => { $("rkNight").innerHTML = ic(dn.night ? "sun" : "moon", 16); $("rkNight").setAttribute("aria-pressed", dn.night); };
  $("rkNight").onclick = () => dn.toggle();
  $("rkStage").addEventListener("click", e => { const z = e.target.closest("[data-zoom]"); if (!z) return; stopAuto(); if (z.dataset.zoom === "reset") { if (!hit) go(-1); else cam.fly(null); } else cam.zoom(z.dataset.zoom === "in" ? 1.4 : 1 / 1.4); });
  $("rkMap").addEventListener("click", e => {
    const g = e.target.closest("[data-mapgo]"); if (g) return map.focus(g.dataset.mapgo);
    const c = e.target.closest(".whmap__card"); if (c && matchMedia("(max-width:760px)").matches) { c.classList.toggle("open"); c.setAttribute("aria-expanded", c.classList.contains("open")); } });
  $("trkForm").addEventListener("submit", e => { e.preventDefault(); jel = ""; search($("trkNo").value, true); });
  const fromHash = () => { jel = (/[#&]t=([0-9a-f]{32})/.exec(location.hash) || [])[1] || ""; const m = /[#&]k=([^&]+)/.exec(location.hash); if (!m) return false; let v = m[1]; try { v = decodeURIComponent(v); } catch {} $("trkNo").value = v; search(v, false); return true; };
  addEventListener("hashchange", fromHash);
  let stock = null;
  const drawStock = () => { $("rkStock").hidden = !stock; if (stock) $("rkStock").innerHTML = T("rk.stock", { n: stock.n.toLocaleString(loc()), k: stock.k.toLocaleString(loc()) }); };
  fetch("data/inventory.json", { cache: "no-cache" }).then(r => r.json()).then(d => { const l = (d.items || []).filter(i => !i.preorder && +i.qty > 0);
    stock = l.length ? { n: l.reduce((s, i) => s + +i.qty, 0), k: new Set(l.map(i => i.type + i.no)).size } : null; drawStock(); }).catch(() => {});
  document.addEventListener("mfs:lang", () => { drawNote(); drawPlay(); drawStock(); draw(); });
  setInterval(() => { if (hit && !document.hidden) map.tick(); }, 30000);
  drawPlay(); drawNight(); draw();
  if (window.MFShop) MFShop.ready.then(() => { $("rkSoon").hidden = !!hit || soonOver(); });
  if (!fromHash()) startAuto();
})();
