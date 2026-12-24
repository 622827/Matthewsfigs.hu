/* A 3D raktár kártyái: a segítő robot javaslatai (szabályok alapján, valódi adatból), a havi cél és a kis kameraképek, meg a ki-be kapcsolóik.
   A raktar3d.js hozza létre; amit az oldalból kell, azt o.svc adja: { sales(), goal(), saveGoal(v), errText(e) }. */
window.MF3DKartyak = (() => {
  // ---- egy helyen átírható: a robot neve és hogy mikortól szól ----
  const NEV = "Fügi";
  const HATAR = { feladas: 2, automata: 3, blOra: 6 };   // nap, nap, óra
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const DAY = 864e5, day = t => new Date(t).toLocaleDateString("hu-HU", { month: "short", day: "numeric", timeZone: "Europe/Budapest" });

  // --- a robot szabályai: [{ r: szabály, k: tétel | null, s: szöveg }], a legsürgősebb elöl ---
  function tips(d, now = Date.now()) {
    const out = [], n = b => b.since > 0 ? Math.floor((now - b.since) / DAY) : -1, of = (...st) => d.boxes.filter(b => st.includes(b.st)).sort((a, b) => (a.since || Infinity) - (b.since || Infinity));
    const napja = x => x < 1 ? "ma óta" : `${x} napja`;
    for (const b of of("bad")) out.push({ r: "gond", k: b.k, s: `${b.t}: ${b.why || "figyelj rá"}${b.since > 0 ? ` (${day(b.since)})` : ""}. Ezt nézd meg először.` });
    for (const b of of("wait")) if (n(b) >= HATAR.feladas) out.push({ r: "feladas", k: b.k, s: b.k[0] === "o" ? `${b.t} rendelése be van csomagolva, de még nincs feladva. A rendelés ${napja(n(b))} érkezett (${day(b.since)}).` : `${b.t} csomagja ${napja(n(b))} feladásra vár (${day(b.since)} óta).` });
    of("open").forEach((b, i) => out.push({ r: "csomagolas", k: b.k, s: `${i ? "Utána" : "Következő"} csomagolás: ${b.t}${b.since > 0 ? ` (rendelés: ${day(b.since)})` : ""}.` }));
    for (const b of of("locker")) if (n(b) >= HATAR.automata) out.push({ r: "automata", k: b.k, s: `${b.t} csomagja ${napja(n(b))} az automatában van, még nem vették át. Érdemes szólni a vevőnek.` });
    const at = d.bl && d.bl.at ? new Date(d.bl.at).getTime() : 0;
    if (d.bl && (d.bl.error || !at || now - at > HATAR.blOra * 36e5)) out.push({ r: "bricklink", k: null, s: at ? `A BrickLinket legutóbb ${day(at)} ${new Date(at).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" })}-kor sikerült ellenőrizni, ezért a rendelések elavultak lehetnek.` : "A BrickLinket még nem sikerült ellenőrizni, ezért hiányozhatnak rendelések." });
    if (!out.length) { const w = d.boxes.filter(b => b.st === "wait").length; out.push({ r: "ok", k: null, s: `Minden rendben.${w ? ` ${w} csomag vár még feladásra, egyik sem régóta.` : ""}` }); }
    return out;
  }

  // --- havi cél: csak az, amit az összesítő tud (BrickLink), és mindig odaírjuk, mikori ---
  const month = t => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Budapest" }).slice(0, 7);
  const money = (v, c) => `${(+v).toLocaleString("hu-HU", v % 1 && v < 1000 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })} ${{ EUR: "€", HUF: "Ft", USD: "$" }[c] || c}`;
  const parse = t => { const v = String(t).replace(/[\s\u00a0.](?=\d{3}(\D|$))/g, "").replace(/\s/g, "").replace(",", "."); return /^\d+(\.\d{1,2})?$/.test(v) && +v > 0 && +v <= 1e7 ? +v : null; };
  function goalState(s, goal, now = Date.now()) {   // → { cur, sum, n, at, why }: sum === null, ha nincs friss adat erre a hónapra
    const cur = (goal && goal.cur) || (s && Object.keys(s.subtotal || {}).sort((a, b) => s.subtotal[b] - s.subtotal[a])[0]) || "EUR", m = month(now);
    if (!s) return { cur, sum: null, why: "Az eladási összesítő most nem tölthető be." };
    if (!s.by_month) return { cur, sum: null, at: s.at, why: "A havi bontás a következő napi összesítéssel érkezik." };
    if (month(s.at) !== m) return { cur, sum: null, at: s.at, why: "Erre a hónapra még nem készült összesítés." };
    const e = s.by_month[m] || {}; return { cur, sum: +((e.sum || {})[cur] || 0), n: e.orders || 0, at: s.at };
  }

  const PREF = "mf.3d.kartyak";
  function create(o) {
    const phone = matchMedia("(max-width:760px)"), wide = matchMedia("(min-width:1500px) and (min-height:860px)");
    const pref = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } })();
    const on = { bot: true, cel: true, cam: !phone.matches, kpi: true, cim: true, ...pref };
    const save = (k, v) => { on[k] = pref[k] = v; try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch {} };
    const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html || ""; return e; };
    const tools = el("div", "r3__tools"), deck = el("div", "r3__deck"), cams = el("div", "r3__cams"), left = el("div", "r3__side r3__side--l"), right = el("div", "r3__side r3__side--r");
    const bot = el("section", "r3__card r3__bot"), cel = el("section", "r3__card r3__cel"); bot.setAttribute("aria-label", `${NEV}, a segítő robot`); cel.setAttribute("aria-label", "Havi cél");
    tools.setAttribute("role", "group"); tools.setAttribute("aria-label", "Mi látszódjon?");
    const T = [["kpi", "Számok"], ["cim", "Feliratok"], ["bot", NEV], ["cel", "Havi cél"], ["cam", "Kamerák"]];
    tools.innerHTML = T.map(([k, n]) => `<button type="button" role="switch" data-kap="${k}" aria-checked="${on[k]}"><i aria-hidden="true"></i>${n}</button>`).join("");
    const VIEWS = ["t:0", "d:0", "d:1", "d:2"]; cams.innerHTML = VIEWS.map(k => `<button type="button" data-sel="${k}"><canvas aria-hidden="true"></canvas><span></span></button>`).join("");
    o.stage.append(left, right); o.before.after(tools, cams, deck);
    let d = null, i = 0, list = [], key = "", first = true, sales, edit = false, msg = "", pend = null, dead = false;

    function place() {
      const f = wide.matches; o.stage.classList.toggle("r3-side", f); o.stage.classList.toggle("r3-nokpi", !on.kpi); o.tags.hidden = !on.cim;
      (f ? right : deck).append(bot); (f ? left : deck).append(cel); bot.hidden = !on.bot; cel.hidden = !on.cel; cams.hidden = !on.cam; deck.hidden = f || (!on.bot && !on.cel);
      const w = o.w(); if (w) { w.resize(); w.robot(on.bot); w.minis(on.cam ? VIEWS.map((k, j) => ({ k, cv: cams.children[j].firstChild })) : []); }
    }
    // --- robot ---
    const cur = () => list[i];
    function botDraw(fly) {
      if (!d) return; const t = cur();
      bot.innerHTML = `<header><i class="r3__face" aria-hidden="true"></i><b>${NEV}</b>${list.length > 1 ? `<small>${i + 1}/${list.length}</small>` : ""}</header><p aria-live="polite">${esc(t.s)}</p>${t.k || list.length > 1 ? `<div class="r3__acts">${t.k ? `<button type="button" data-mutasd>Mutasd</button>` : ""}${list.length > 1 ? `<button type="button" data-kov>Következő</button>` : ""}</div>` : ""}`;
      const w = o.w(); if (w && on.bot) w.robotTo(t.k, first || fly === false); if (w) first = false;
    }
    bot.addEventListener("click", e => { if (e.target.closest("[data-kov]")) { i = (i + 1) % list.length; key = cur().r + cur().k; botDraw(); bot.querySelector("[data-kov]").focus({ preventScroll: true }); } else if (e.target.closest("[data-mutasd]")) { const w = o.w(); if (w) w.robotTo(cur().k); o.select(cur().k); } });
    // --- havi cél ---
    const goal = () => { const g = o.svc.goal(); if (pend && (Date.now() - pend.t > 9e5 || JSON.stringify(g || null) === JSON.stringify(pend.v))) pend = null; return pend ? pend.v : g || null; };
    function celDraw() {
      if (dead) return; const g = goal(), s = goalState(sales === undefined ? null : sales, g), wait = sales === undefined, name = new Date().toLocaleDateString("hu-HU", { month: "long", timeZone: "Europe/Budapest" });
      const pc = g && s.sum != null ? Math.floor(s.sum / g.amount * 100) : 0, sumT = s.sum == null ? "" : `${money(s.sum, s.cur)}`;
      const typed = cel.querySelector("input");
      cel.innerHTML = `<header><b>Havi cél</b><small>${esc(name)}</small></header>`
        + (wait ? `<p>Betöltés…</p>` : s.sum == null ? `<p>${s.why}</p>${g ? `<p>Cél: <b>${money(g.amount, g.cur)}</b></p>` : ""}`
          : g ? `<p class="r3__sum"><b>${sumT}</b> / ${money(g.amount, g.cur)}</p><div class="r3__bar" role="progressbar" aria-label="A havi cél teljesülése" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, pc)}"><i style="width:${Math.min(100, pc)}%"></i></div><p>${pc >= 100 ? `Megvan a cél (${pc}%).` : `${pc}%, még ${money(Math.max(0, g.amount - s.sum), g.cur)} kell.`}</p>`
          : `<p class="r3__sum"><b>${sumT}</b> · ${s.n} rendelés</p>`)
        + (edit ? `<form class="r3__form"><label>Havi cél (${{ EUR: "euró", HUF: "forint" }[s.cur] || esc(s.cur)})<input class="field" inputmode="decimal" autocomplete="off" value="${esc(typed ? typed.value : g ? String(g.amount).replace(".", ",") : "")}"></label><div class="r3__acts"><button type="submit">Mentés</button><button type="button" data-megse>Mégse</button>${g ? `<button type="button" data-torol>Cél törlése</button>` : ""}</div></form>`
          : `<div class="r3__acts"><button type="button" data-allit>${g ? "Módosítás" : "Állíts be havi célt"}</button></div>`)
        + (msg ? `<p class="r3__msg" role="status">${esc(msg)}</p>` : "")
        + (s.at ? `<small class="r3__src">Csak a BrickLink-eladások, szállítási díj és törölt rendelések nélkül. Összesítve: ${day(s.at)} ${new Date(s.at).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" })}.</small>` : "");
    }
    async function setGoal(v) {
      msg = "Mentés…"; celDraw();
      try { await o.svc.saveGoal(v); pend = { v, t: Date.now() }; edit = false; msg = v ? "Elmentve, minden eszközödön ez lesz." : "A célt töröltük."; } catch (e) { msg = o.svc.errText(e) || "Előbb állítsd be a GitHub-kulcsot."; }
      celDraw();
    }
    cel.addEventListener("click", e => { const t = e.target;
      if (t.closest("[data-allit]")) { edit = true; msg = ""; celDraw(); cel.querySelector("input").focus({ preventScroll: true }); } else if (t.closest("[data-megse]")) { edit = false; msg = ""; celDraw(); } else if (t.closest("[data-torol]")) setGoal(null); });
    cel.addEventListener("submit", e => { e.preventDefault(); const v = parse(cel.querySelector("input").value); if (!v) { msg = "Írj be egy pozitív összeget, például 1500."; return celDraw(); } setGoal({ amount: v, cur: goalState(sales, goal()).cur }); });
    let asked = 0; const loadSales = () => { if (!on.cel || Date.now() - asked < 36e5) return; asked = Date.now(); o.svc.sales().then(s => { sales = s; }, () => { sales = null; asked = 0; }).then(celDraw); };

    tools.addEventListener("click", e => { const b = e.target.closest("[data-kap]"); if (!b) return; const k = b.dataset.kap; save(k, !on[k]); b.setAttribute("aria-checked", on[k]); place(); if (k === "bot" && on.bot) botDraw(false); if (k === "cel") { loadSales(); celDraw(); } });
    cams.addEventListener("click", e => { const b = e.target.closest("[data-sel]"); if (!b) return; e.stopPropagation(); o.select(b.dataset.sel); const r = o.stage.getBoundingClientRect(); if (r.bottom < 200 || r.top > innerHeight - 200) o.stage.scrollIntoView({ block: "nearest" }); });
    const mq = () => place(); phone.addEventListener("change", mq); wide.addEventListener("change", mq); place();
    return {
      ready() { first = true; place(); if (d) botDraw(false); },
      draw(v) {
        d = v; list = tips(d); const j = list.findIndex(t => t.r + t.k === key); i = j < 0 ? 0 : j; const top = list[0]; if (j > 0 && top.r === "gond" && cur().r !== "gond") i = 0; key = cur().r + cur().k; botDraw();
        [...cams.children].forEach((b, n) => { const t = n ? d.docks[n - 1].n : "Csomagolóasztal", c = n ? d.docks[n - 1].all : d.table.all; b.lastChild.innerHTML = `${esc(t)} <b>${+c}</b>`; b.setAttribute("aria-label", `Kamera: ${t}, ${+c} tétel`); });
        loadSales(); celDraw();
      },
      slow() { if (pref.cam === undefined && on.cam) { on.cam = false; tools.querySelector("[data-kap=cam]").setAttribute("aria-checked", false); setTimeout(place); } },
      close() { dead = true; phone.removeEventListener("change", mq); wide.removeEventListener("change", mq); [tools, deck, cams, left, right].forEach(e => e.remove()); o.stage.classList.remove("r3-side", "r3-nokpi"); },
    };
  }
  return { create, tips, goalState, parse, NEV, HATAR };
})();
