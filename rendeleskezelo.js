/* Rendeléskezelő az Admin oldalon (befektetoknek.html). Csak belépés után töltődik be; adat csak a Google Apps Scriptből jön
   (apps-script/Rendeleskezelo.gs), a böngészőben semmi nem marad meg belőle.
   MFRendelesek.mount(elem, { endpoint, token | idToken, session }) – a token a jelszóból számolt kulcs; Google-belépésnél az idToken()
   ad friss igazolást, amelyet a szerver a Google-lel ellenőriztet. Mindkettő csak a memóriában él. */
(() => {
  const HU = ["Új", "Fizetésre vár", "Fizetve", "Csomagolva", "Feladva", "Úton", "Átvehető", "Átvéve", "Lemondva"];
  const SRC = ["Facebook", "Személyes", "Vinted", "Egyéb"], ALLSRC = ["BrickLink", "Webshop", ...SRC];
  const PAY = ["Átutalás", "Készpénz", "Kártya", "Utánvét"], CAR = { foxpost: "Foxpost", packeta: "Packeta", posta: "Magyar Posta", egyeb: "Egyéb futár" };
  const DROP = { id: "1568263", name: "Z-BOX Bp. 11. ker. Karinthy Parkoló" };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nrm = x => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  const money = (v, c) => v == null || v === "" ? "–" : new Intl.NumberFormat("hu-HU", { style: "currency", currency: /^[A-Z]{3}$/.test(c || "") ? c : "HUF", maximumFractionDigits: c && c !== "HUF" ? 2 : 0, minimumFractionDigits: 0, useGrouping: "always" }).format(v);
  const day = d => d ? new Date(d).toLocaleDateString("hu-HU", { year: "numeric", month: "short", day: "numeric" }) : "";
  const dt = d => d ? new Date(d).toLocaleString("hu-HU", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  const short = no => String(no || "").replace(/-1$/, "");
  const num = v => { const s = String(v ?? "").replace(/[\s\u00a0]/g, "").replace(",", "."); return s === "" || isNaN(s) ? null : Number(s); };
  const personal = o => /személyes|pickup|local pick/i.test(o.ship || "");
  const local = d => { const t = new Date(d); return new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const link = u => /^https:\/\//.test(u || "") ? esc(u) : "";
  const PILL = { "Új": "new", "Fizetésre vár": "wait", "Fizetve": "paid", "Csomagolva": "pack", "Feladva": "road", "Úton": "road", "Átvehető": "lock", "Átvéve": "done", "Lemondva": "off" };
  const pill = s => `<span class="om-pill om-pill--${PILL[s] || "new"}">${esc(s)}</span>`;

  let R = null, C = null;   // a gyökérelem és a kapcsolat
  let Q = {}, LIST = null, META = null, WARN = null, seq = 0, wAll = false;
  const $ = s => R.querySelector(s);

  // ---------- kapcsolat ----------
  const send = async b => { const r = await fetch(C.endpoint, { method: "POST", body: JSON.stringify({ type: "admin", ...b }) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };   // text/plain: nincs CORS-előkérés
  let logging = null;
  const login = () => logging ||= (async () => C.idToken ? { idToken: await C.idToken() } : { token: C.token })().then(k => send({ action: "login", ...k })).then(r => { if (r.ok) C.session = r.session; return r; }).finally(() => logging = null);
  async function api(action, data = {}) {
    let r;
    try {
      if (!C.session) { const l = await login(); if (!l.ok) throw Object.assign(new Error(l.error), { code: l.code }); }
      r = await send({ action, session: C.session, ...data });
      if (r.code === "auth") { C.session = null; const l = await login(); if (!l.ok) throw Object.assign(new Error(l.error), { code: l.code }); r = await send({ action, session: C.session, ...data }); }
    } catch (e) { if (e.code) throw e; throw new Error("Nem értem el a rendeléskezelőt. Nézd meg az internetet, és próbáld újra."); }
    if (!r.ok) throw Object.assign(new Error(r.error || "Nem sikerült."), { code: r.code });
    return r;
  }
  // az üzenet mindig a legfelső nyitott ablakban van, különben az ablak eltakarná
  let tT; const TOAST = Object.assign(document.createElement("div"), { className: "om-toast", hidden: true }); TOAST.setAttribute("role", "status");
  const place = () => { const o = [...R.querySelectorAll("dialog[open]")]; (R.querySelector("#omAsk[open]") || R.querySelector("#omForm[open]") || o[0] || R).append(TOAST); };
  const toast = (m, bad) => { const t = TOAST; place(); t.textContent = m; t.classList.toggle("is-bad", !!bad); t.hidden = false; clearTimeout(tT); tT = setTimeout(() => t.hidden = true, bad ? 8000 : 4500); };
  /** Gomb foglalt állapotban, amíg a kérés tart; a hiba a képernyő alján jelenik meg. */
  async function busy(b, text, fn) {
    if (b.disabled) return; const old = b.innerHTML; b.disabled = true; b.setAttribute("aria-busy", "true"); if (text) b.textContent = text;
    try { return await fn(); } catch (e) { toast(e.message, 1); return null; } finally { b.disabled = false; b.removeAttribute("aria-busy"); if (b.isConnected && text) b.innerHTML = old; }
  }

  // ---------- segédadatok: a bolt készlete és a Foxpost-automaták ----------
  let INV = null, APM = null;
  const inv = () => INV ||= fetch("data/inventory.json", { cache: "no-cache" }).then(r => r.json()).then(d => d.items.map(i => ({ ...i, h: nrm([i.no, i.name].join(" ")) }))).catch(e => { INV = null; throw e; });
  const apms = () => APM ||= fetch("https://cdn.foxpost.hu/foxplus.json").then(r => r.json()).then(l => l.filter(a => a.operator_id || a.place_id).map(a => { const name = String(a.name || "").replace(/^FOXPOST\s*/i, ""); return { id: String(a.operator_id || a.place_id), name, addr: a.address || "", h: nrm([name, a.zip, a.city, a.street, a.address, a.operator_id].join(" ")) }; })).catch(e => { APM = null; throw e; });
  const IMG = {}; const pic = x => IMG[x.type + x.item] || (x.item && { SET: 1, MINIFIG: 1, GEAR: 1, BOOK: 1 }[x.type] ? `https://img.bricklink.com/ItemImage/${x.type[0]}N/0/${encodeURIComponent(x.item)}.png` : "");
  const img = x => { const u = pic(x); return u ? `<img src="${esc(u)}" alt="" loading="lazy" width="52" height="52">` : `<i class="om-noimg" aria-hidden="true"></i>`; };

  // ---------- váz ----------
  function shell() {
    R.className = "om"; R.innerHTML = `
      <div id="omBan"></div>
      <form class="om-quick" id="omQuick"><label for="omQ">Rendelés- vagy csomagszám</label>
        <div><input id="omQ" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search" placeholder="pl. 32838354"><button class="btn btn--gold" type="submit">Hol tart?</button></div></form>
      <div id="omQres" aria-live="polite"></div>
      <section class="om-warn" id="omWarn" hidden aria-labelledby="omWarnH"></section>
      <div class="om-bar"><h2>Rendelések</h2><button class="btn btn--gold om-add" type="button" data-new>+ Új rendelés</button></div>
      <div class="om-find"><input id="omS" type="search" placeholder="Keresés: név, telefon, e-mail, termék…" aria-label="Keresés a rendelések között" autocomplete="off">
        <select id="omSrc" aria-label="Forrás"><option value="">Minden forrás</option></select></div>
      <div class="om-chips" id="omChips" role="group" aria-label="Szűrés állapot szerint"></div>
      <div id="omList" aria-live="polite" aria-busy="true"></div>
      <div class="om-tools"><button type="button" data-sync>Frissítés most</button><button type="button" data-wants>Előrendelések</button><button type="button" data-ell>Elállások</button><button type="button" data-csv>Táblázat letöltése</button><button type="button" data-set>Beállítások</button><span id="omAt"></span></div>
      <dialog class="om-dlg om-dlg--big" id="omOrder" aria-labelledby="omOrderH"></dialog>
      <dialog class="om-dlg om-dlg--big" id="omForm" aria-labelledby="omFormH"></dialog>
      <dialog class="om-dlg" id="omAsk" aria-labelledby="omAskH"></dialog>`; TOAST.hidden = true; R.append(TOAST);
    $("#omQuick").onsubmit = quick;
    let t; $("#omS").oninput = e => { clearTimeout(t); t = setTimeout(() => { Q.q = e.target.value; Q.page = 0; load(); }, 350); };
    $("#omSrc").onchange = e => { Q.src = e.target.value; Q.page = 0; load(); };
    R.onclick = click;
    R.onsubmit = e => { if (e.target.id !== "omInv") return; e.preventDefault(); run(e.target.querySelector("button"), "invoice", { invoice: e.target.elements.invoice.value.trim() }, "Elmentve."); };
    // első hibánál az anim.js még megpróbál másik képet; addig a törött kép rejtve van
    R.addEventListener("error", e => { const i = e.target; if (i.tagName !== "IMG") return; if (i.dataset.om) return i.replaceWith(Object.assign(document.createElement("i"), { className: "om-noimg" })); i.dataset.om = 1; i.classList.add("is-err"); }, true);
    R.addEventListener("load", e => { if (e.target.tagName === "IMG") e.target.classList.remove("is-err"); }, true);
    R.querySelectorAll("dialog").forEach(d => d.addEventListener("close", place));
    R.querySelectorAll("dialog").forEach(d => d.addEventListener("cancel", e => { if (d.id === "omForm" && DIRTY && !confirm("Elveted, amit beírtál?")) e.preventDefault(); }));
    inv().then(l => l.forEach(i => IMG[i.type + i.no] = i.img)).catch(() => {});
  }

  // ---------- lista ----------
  async function load(meta) {
    const my = ++seq, box = $("#omList"); box.setAttribute("aria-busy", "true"); if (!LIST) box.innerHTML = `<div class="om-skel"></div>`.repeat(5);
    try {
      const r = await api("list", { ...Q, size: 50, meta: !!meta || !META });
      if (my !== seq) return; LIST = r; if (r.meta) { META = r.meta; WARN = r.warnings; banner(); warn(); } draw();
    } catch (e) {
      if (my !== seq) return; if (e.code === "setup" || e.code === "bad") return setup(e); if (e.code === "google") { R.innerHTML = `<div class="om-empty"><p>${esc(e.message)}</p></div>`; return; }
      box.innerHTML = `<div class="om-empty"><p>${esc(e.message)}</p><button class="btn btn--line" type="button" data-reload>Újra</button></div>`;
    } finally { if (my === seq) box.setAttribute("aria-busy", "false"); }
  }
  const reload = () => load(true);
  function draw() {
    const L = LIST, c = L.counts, open = HU.slice(0, 7).reduce((s, k) => s + (c[k] || 0), 0);
    const chip = (v, t, n) => `<button type="button" data-st="${esc(v)}" aria-pressed="${(Q.status || "") === v}">${esc(t)} <b>${n}</b></button>`;
    const box = $("#omChips"), left = box.scrollLeft;
    box.innerHTML = chip("", "Mind", L.all) + chip("nyitott", "Folyamatban", open) + HU.filter(s => c[s] || Q.status === s).map(s => chip(s, s, c[s] || 0)).join(""); box.scrollLeft = left;
    $("#omSrc").innerHTML = `<option value="">Minden forrás</option>` + ALLSRC.filter(s => L.srcs[s] || Q.src === s).map(s => `<option value="${s}"${Q.src === s ? " selected" : ""}>${s} (${L.srcs[s] || 0})</option>`).join("");
    $("#omList").innerHTML = L.rows.length ? `<ul class="om-list">${L.rows.map(row).join("")}</ul>` + (L.pages > 1 ? `<nav class="om-pager" aria-label="Lapozás"><button type="button" data-page="${L.page - 1}"${L.page ? "" : " disabled"}>← Újabbak</button><span>${L.page + 1}. oldal a ${L.pages}-ból · ${L.total} rendelés</span><button type="button" data-page="${L.page + 1}"${L.page + 1 < L.pages ? "" : " disabled"}>Régebbiek →</button></nav>` : "")
      : `<div class="om-empty"><p>${Q.q || Q.src || Q.status ? "Nincs találat ezekkel a szűrőkkel." : "Még nincs rendelés. A BrickLink- és a webshoprendelések maguktól jönnek, a többit az Új rendelés gombbal veheted fel."}</p>${Q.q || Q.src || Q.status ? `<button class="btn btn--line" type="button" data-clear>Szűrők törlése</button>` : ""}</div>`;
    $("#omAt").textContent = META && META.at ? "BrickLink és Foxpost: " + dt(META.at) : "";
  }
  const row = o => `<li><button class="om-row" type="button" data-open="${esc(o.no)}">
      <span class="om-row__st">${pill(o.status)}</span>
      <span class="om-row__who"><b>${esc(o.name || "Név nélkül")}</b><small>${o.test ? "PRÓBA · " : ""}${esc(o.src)} · ${esc(o.src === "BrickLink" ? o.ext : o.no)}</small></span>
      <span class="om-row__it">${esc(o.items || "Nincs tétel")}${o.more ? ` <em>+${o.more}</em>` : ""}</span>
      <span class="om-row__d">${esc(day(o.date))}</span>
      <span class="om-row__p"><b>${esc(money(o.total, o.cur))}</b>${o.paid || o.status === "Lemondva" ? "" : `<small>nincs kifizetve</small>`}${o.inv ? `<small>számla kell</small>` : ""}</span></button></li>`;
  function banner() {
    const m = META, b = [];
    if (m.dry) b.push(`<b>Próbaüzem.</b> A készletlevonás és a vevőnek menő feladási levél csak naplózódik. A csomagcímke éles. <button type="button" data-set>Beállítások</button>`);
    if (m.seller.length) b.push(`<b>Hiányoznak az eladó vagy a lebonyolító adatai</b>, ezért a vevőnek nem megy levél. <button type="button" data-set>Megnézem</button>`);
    if (m.bl.error) b.push(`<b>BrickLink:</b> ${esc(m.bl.error)}. A következő frissítés újra megpróbálja.`);
    else if (m.bl.left) b.push(`<b>BrickLink:</b> ${m.bl.left} rendelés részletei még töltődnek. Magától folytatja.`);
    if (m.expired) b.push(`<b>${m.expired} rendelésnél</b> lejárt az adatmegőrzési idő. <button type="button" data-ret>Megnézem</button>`);
    $("#omBan").innerHTML = b.map(x => `<p class="om-ban">${x}</p>`).join("");
  }
  const ACT = { paid: "Fizetve", label: "Címke készítése", drop: "Beraktam", handed: "Átadtam", call: "Megnyitás", follow: "Átveszem", accept: "Elfogadom", open: "Megnyitás", ell: "Megnézem" };
  function warn() {
    const el = $("#omWarn"), l = WARN.list; el.hidden = !l.length; if (!l.length) return;
    el.innerHTML = `<h2 id="omWarnH">Teendők <b>${WARN.n}</b></h2><ul>${l.slice(0, wAll ? 100 : 4).map(w => `<li${w.act === "ell" ? ` class="is-red"` : ""}><button type="button" class="om-warn__t" ${w.act === "ell" ? "data-ell" : `data-open="${esc(w.no)}"`}><b>${esc(w.text)}</b><small>${esc([w.name, w.src === "BrickLink" ? "BrickLink " + w.no.slice(3) : w.no, w.total ? money(w.total, w.cur) : ""].filter(Boolean).join(" · "))}</small></button>
      <button type="button" class="om-b${w.act === "open" || w.act === "call" ? "" : " om-b--g"}" data-wact="${esc(w.act)}" data-no="${esc(w.no)}">${ACT[w.act]}</button></li>`).join("")}</ul>` + (l.length > 4 ? `<button type="button" class="om-more" data-wall>${wAll ? "Kevesebb" : `Mind a ${WARN.n} teendő`}</button>` : "");
  }

  // ---------- gyorskereső ----------
  async function quick(e) {
    e.preventDefault(); const v = $("#omQ").value.trim(), out = $("#omQres"); if (!v) return $("#omQ").focus();
    await busy(e.target.querySelector("button"), "Keresem…", async () => {
      const r = await api("quick", { q: v });
      if (r.found === "order") { const o = r.order; out.innerHTML = `<div class="om-card om-qr"><div>${pill(o.status)}<h3>${esc(o.name)}</h3><p>${esc(o.no)} · ${esc(o.src)}${o.track ? ` · ${esc(CAR[o.carrier] || "")} ${esc(o.track)}` : ""}</p>${o.history[0] ? `<p><b>${esc(o.history[0].t)}</b> · ${esc(dt(o.history[0].d))}</p>` : ""}</div><button class="btn btn--line" type="button" data-open="${esc(o.no)}">Rendelés megnyitása</button></div>`; }
      else if (r.found === "parcel") out.innerHTML = `<div class="om-card"><h3>${esc(r.text)}</h3><p>Foxpost-csomag: ${esc(r.code)}. Még nincs rendeléshez kapcsolva.</p>${r.history.length ? `<ol class="om-tl">${r.history.slice(0, 4).map(h => `<li><time>${esc(dt(h.d))}</time><span>${esc(h.t)}</span></li>`).join("")}</ol>` : ""}
        ${r.suggest.length ? `<h4>Melyik rendelésé?</h4><ul class="om-sug">${r.suggest.map(s => `<li><button type="button" data-attach="${esc(r.code)}" data-no="${esc(s.no)}"><span><b>${esc(s.name)}</b><small>${esc(s.items || s.no)}</small></span><em>Ide kapcsolom</em></button></li>`).join("")}</ul>` : `<p>Nincs olyan nyitott rendelés, amelyikhez kapcsolható.</p>`}</div>`;
      else out.innerHTML = `<div class="om-card"><h3>Ezt a számot nem ismerem</h3><p>${esc(r.error || "Sem a rendeléseid között, sem a Foxpostnál nincs ilyen. Nézd meg, jól írtad-e be.")}</p></div>`;
    });
  }

  // ---------- egy rendelés ----------
  let O = null;
  const dlg = (id, html) => { const d = $(id); d.innerHTML = html; if (!d.open) d.showModal(); d.scrollTop = 0; if (!TOAST.hidden) place(); return d; };
  const head = (id, t, sub = "") => `<header class="om-dh"><div><h2 id="${id}">${t}</h2>${sub}</div><button type="button" class="om-x" data-close aria-label="Bezárás">×</button></header>`;
  async function open(no) {
    const d = dlg("#omOrder", head("omOrderH", esc(no)) + `<div class="om-body"><div class="om-skel"></div><div class="om-skel"></div><div class="om-skel"></div></div>`);
    try { show((await api("order", { no })).order); } catch (e) { d.close(); toast(e.message, 1); }
  }
  function nextStep(o) {
    if (o.status === "Lemondva" || o.status === "Átvéve") return null;
    if (HU.indexOf(o.status) >= 4) return o.carrier === "foxpost" && o.track ? null : ["handed", "Átvette"];   // a Foxpost-csomag magától lép
    if (o.payKind === "card" && !o.paidAt) return null;   // a Stripe jelzi, nem kézzel
    if (!o.paidAt && !/utánvét|átvételkor/i.test(o.pay)) return ["paid", "Fizetve"];
    if (personal(o)) return HU.indexOf(o.status) < 3 ? ["ready", "Összekészítve, jöhet érte"] : ["handed", "Átadtam"];
    if (o.kind === "letter") return ["drop", "Feladtam"];
    if (o.track) return ["drop", o.carrier === "foxpost" ? "Beraktam az automatába" : "Feladtam"];
    return !o.carrier || o.carrier === "foxpost" ? ["label", "Címke készítése"] : ["drop", "Feladtam"];
  }
  const STEPS = ["Rendelés", "Csomagolva", "Feladva", "Úton", "Átvehető"];
  function show(o) {
    O = o; const n = nextStep(o), st = { "Csomagolva": 1, "Feladva": 2, "Úton": 3, "Átvehető": 4, "Átvéve": 5 }[o.status] || 0, off = o.status === "Lemondva", b = (a, t, c = "") => `<button type="button" class="om-b ${c}" data-act="${a}">${t}</button>`, hand = k => o.hand.includes(k) ? `<button type="button" class="om-hand" data-follow="${k}" title="Kézzel átírtad, ezért a BrickLink nem frissíti. Koppints rá, ha mégis kövesse.">kézi ✕</button>` : "";
    const f = (l, v, k) => v ? `<div><dt>${l}${k ? hand(k) : ""}</dt><dd>${v}</dd></div>` : "", mv = o.moves.filter(m => m.state !== "törölve");
    const acts = [], letter = o.kind === "letter", unpaid = o.src === "Webshop" && !o.paidAt && ["card", "transfer"].includes(o.payKind);   // kifizetetlen webshoprendelést nem adunk fel
    if (o.acceptNeed) acts.push(b("accept", "Elfogadom (levél a vevőnek)", "om-b--g"));
    if (!off && o.status !== "Átvéve") { if (!o.paidAt && o.payKind !== "card" && (!n || n[0] !== "paid")) acts.push(b("paid", "Fizetve")); if (HU.indexOf(o.status) >= 4 && !n) acts.push(b("handed", "Átvette")); if (HU.indexOf(o.status) < 3) acts.push(b("packed", "Csomagolva")); if (HU.indexOf(o.status) < 4 && !personal(o) && !unpaid && !letter && !o.track && (!n || n[0] !== "label")) acts.push(b("label", "Címke készítése")); if (HU.indexOf(o.status) < 4 && !unpaid && !personal(o) && (!n || n[0] !== "drop")) acts.push(b("drop", o.carrier && o.carrier !== "foxpost" ? "Feladtam" : "Beraktam az automatába")); }
    const where = !letter && o.kind !== "home" ? "" : [o.name, o.dstreet || o.addr, o.dstreet ? `${o.dzip} ${o.dcity}` : ""].filter(Boolean).join("\n");
    if (o.carrier === "foxpost" && o.track && HU.indexOf(o.status) < 4) acts.push(b("pdf", "Címke letöltése"), b("labeldel", "Csomag törlése"));
    if (o.src === "BrickLink") acts.push(`<a class="om-b" href="https://www.bricklink.com/orderDetail.asp?ID=${encodeURIComponent(o.ext)}" target="_blank" rel="noopener">BrickLink ↗</a>`);
    if (o.warranty) acts.push(b("warr", "Jótállási jegy"));
    if (!off) acts.push(b("cancel", "Lemondva", "om-b--r"));
    dlg("#omOrder", head("omOrderH", esc(o.name || "Név nélkül"), `<p>${pill(o.status)} <span>${esc(o.no)}</span> <span>${esc(o.src)} · ${esc(day(o.date))}</span></p>`) + `<div class="om-body">
      ${o.blNow ? `<p class="om-ban">A BrickLinken közben: <b>${esc(o.blNow)}</b>. Itt kézzel állítottad be az állapotot. <button type="button" data-follow="status">Átveszem</button></p>` : ""}
      ${o.anon ? `<p class="om-ban">Ennek a rendelésnek a személyes adatait töröltük (${esc(day(o.anon))}).</p>` : ""}
      ${o.test ? `<p class="om-ban"><b>Próbarendelés.</b> Nem valódi vásárlás, ne add fel.</p>` : ""}
      ${o.withdrawals.filter(w => w.state === "nyitott").map(w => `<div class="om-ban om-ban--bad"><b>A vevő elállt (${esc(dt(w.at))})</b><p>${HU.indexOf(o.status) < 4 ? "Még ne add fel. " : ""}Visszatérítés eddig: ${esc(day(w.refundBy))}</p><button type="button" data-ell>Megnézem</button></div>`).join("")}
      ${o.warranty === "jegy" ? `<p class="om-ban"><b>Jótállási jegy kell</b> (100 000 Ft feletti új szett). A feladásról és az átvételről szóló levélhez magától csatoljuk.</p>` : ""}
      ${o.payIssue ? `<div class="om-ban om-ban--bad"><b>Fizetési gond</b>${o.payIssue.split("\n").map(x => `<p>${esc(x)}</p>`).join("")}<button type="button" data-act="issue">Elintéztem</button></div>` : ""}
      ${off || personal(o) ? "" : `<ol class="om-steps">${(letter ? STEPS.slice(0, 3) : STEPS).map((s, i) => `<li class="${i < st ? "is-done" : i === st ? "is-cur" : ""}"${i === st ? ` aria-current="step"` : ""}><i>${i < st ? "✓" : i + 1}</i>${s}</li>`).join("")}</ol>`}
      ${n ? `<button type="button" class="btn btn--gold om-next" data-act="${n[0]}">${n[1]}</button>` : ""}
      <div class="om-acts">${b("edit", "Szerkesztés")}${acts.join("")}</div>
      <div class="om-cols"><section class="om-card"><h3>Vevő</h3><dl>${f("Telefon", o.phone && `<a href="tel:${esc(o.phone.replace(/[^\d+]/g, ""))}">${esc(o.phone)}</a>`, "phone")}${f("E-mail", o.email && `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>`, "email")}${f("Cím", esc(o.addr), "addr")}${f("Ország", esc(o.country && o.country !== "HU" ? o.country : ""), "country")}${f("Számlázás", esc([o.company, o.billing, o.tax].filter(Boolean).join(", ")))}</dl>${o.phone || o.email || o.addr || o.billing ? "" : `<p class="om-mut">Nincs megadva elérhetőség.</p>`}${o.email && !o.anon ? `<div class="om-acts">${b("reg", o.regular || o.regularManual === "igen" ? "★ Törzsvásárló" : "Törzsvásárló?")}</div>` : ""}</section>
      <section class="om-card"><h3>Szállítás</h3><dl>${f("Mód", esc(o.ship), "ship")}${f("Átvétel helye", esc(o.pickup))}${f("Csomagszám", o.track && `${link(o.trackUrl) ? `<a href="${link(o.trackUrl)}" target="_blank" rel="noopener">${esc(o.track)} ↗</a>` : esc(o.track)} <small>${esc(CAR[o.carrier] || "")}</small>`, "track")}${f("Célautomata", esc(o.aptName || o.apt))}${f("Feladva", esc(dt(o.shippedAt)))}${f("Levél a vevőnek", o.mailState === "elküldve" ? "Elküldve: " + esc(dt(o.mailAt)) : o.mailState === "próba" ? "Próbaüzem, nem ment ki" : o.mailState ? "Nem biztos, hogy elment" : !o.email ? "Nincs e-mail-cím" : o.mailOn ? "Feladáskor megy" : "Kikapcsolva")}</dl>
        ${where ? `<address class="om-adr om-pre">${esc(where)}</address><button type="button" class="om-b" data-copy="${esc(where)}">Cím másolása</button>` : ""}
        <div class="om-acts">${o.track && !letter ? b("refresh", "Állapot frissítése") : ""}${b("mail", o.mailState && o.mailState !== "próba" ? "Levél újraküldése" : "Levél előnézete")}${b("copy", "Követőlink másolása")}</div></section></div>
      ${o.history.length ? `<section class="om-card"><h3>Csomag útja</h3><ol class="om-tl">${o.history.map(h => `<li><time>${esc(dt(h.d))}</time><span>${esc(h.t)}</span></li>`).join("")}</ol></section>` : ""}
      <section class="om-card"><h3>Tételek <small>${o.pcs || 0} db</small>${hand("items")}</h3>${o.items.length ? `<ul class="om-items">${o.items.map(x => `<li>${img(x)}<span><b>${esc(x.name)}</b><small>${esc([short(x.item), x.cond === "U" ? "használt" : x.cond === "N" ? "új" : ""].filter(Boolean).join(" · "))}</small></span><span class="om-q">${x.qty} ×</span><span class="om-pr">${esc(money(x.price, o.cur))}</span></li>`).join("")}</ul>` : `<p class="om-mut">${o.src === "BrickLink" && !o.blDetail ? "A tételek még töltődnek a BrickLinkről." : "Nincs tétel."}</p>`}
        <dl class="om-sum">${f("Szállítás", o.shipFee ? esc(money(o.shipFee, o.cur)) : "")}${f("Egyéb díj", o.codFee ? esc(money(o.codFee, o.cur)) : "")}${f("Összesen", `<b>${esc(money(o.total, o.cur))}</b>`, "total")}${f("Fizetés", esc([o.pay, o.paidAt ? "kifizetve: " + day(o.paidAt) : "nincs kifizetve"].filter(Boolean).join(", ")), "paidAt")}${f("Határidő", !o.paidAt && o.payBy && !off ? esc(dt(o.payBy)) : "")}${f("Visszatérítve", o.refund ? esc(money(o.refund, o.cur)) : "")}</dl>
        ${o.payKind === "card" ? `<div class="om-acts">${b("stripe", "Fizetés ellenőrzése a Stripe-ban")}</div><p class="om-mut" id="omPay"></p>` : ""}</section>
      ${o.invNeed || o.invoice ? `<form class="om-card om-inv" id="omInv"><h3>${o.invoice ? "Számla kiállítva" : "Számla kiállítandó"}</h3><div class="om-2"><label class="om-f">Számlaszám<input name="invoice" value="${esc(o.invoice)}" maxlength="40" autocomplete="off"${o.invoice ? "" : " required"}></label><button type="submit" class="om-b ${o.invoice ? "" : "om-b--g"}">${o.invoice ? "Javítás" : "Kiállítottam"}</button></div>${o.invAt ? `<p class="om-mut">${esc(day(o.invAt))}</p>` : ""}</form>` : ""}
      ${mv.length ? `<section class="om-card"><h3>BrickLink-készlet</h3><ul class="om-mv">${mv.map(m => `<li class="${m.state === "ellenőrizni" || m.state === "hiány" ? "is-bad" : ""}"><span><b>${esc(short(m.item))}</b> ${m.delta < 0 ? "−" : "+"}${Math.abs(m.delta)} db ${m.lot ? `<small>tétel: ${esc(m.lot)}${m.after != null ? `, maradt ${m.after}` : ""}</small>` : ""}</span><em>${esc({ terv: "sorban áll", folyamatban: "folyamatban", "kész": m.delta < 0 ? "levonva" : "visszaadva", "próba": "próbaüzem", "hiány": "nem volt elég", "ellenőrizni": "nézd meg" }[m.state] || m.state)}</em>${m.err ? `<p>${esc(m.err)}</p>` : ""}${m.state === "ellenőrizni" || m.state === "hiány" && !m.err ? `<div class="om-acts"><button type="button" class="om-b" data-fix="retry" data-id="${esc(m.id)}">Próbálja újra</button><button type="button" class="om-b" data-fix="done" data-id="${esc(m.id)}">Kézzel rendeztem</button></div>` : ""}</li>`).join("")}</ul></section>` : ""}
      ${o.note ? `<section class="om-card"><h3>Megjegyzés${hand("note")}</h3><p class="om-pre">${esc(o.note)}</p></section>` : ""}
      ${o.src === "BrickLink" ? `<section class="om-card" id="omMsgs"><h3>A vevő üzenetei</h3><button type="button" class="om-b" data-act="msgs">Betöltés a BrickLinkről</button></section>` : ""}
      <details class="om-card"><summary>Napló</summary>${o.log.length ? `<ol class="om-tl">${o.log.map(l => `<li><time>${esc(dt(l.at))}</time><span>${esc(l.what)}${l.info ? ` <small>${esc(l.info)}</small>` : ""} <small>${esc(l.who)}</small></span></li>`).join("")}</ol>` : `<p class="om-mut">Még nincs bejegyzés.</p>`}</details>
      ${o.anon ? "" : `<details class="om-card"><summary>Adatkezelés</summary><p class="om-mut">Ha a vevő kéri az adatait vagy a törlésüket. Ugyanennek a vevőnek az összes rendelésére vonatkozik.</p><div class="om-acts">${b("gdprout", "Vevő adatainak kiadása")}${b("gdprdel", "Vevő adatainak törlése", "om-b--r")}</div></details>`}</div>`);
  }
  const act = {
    ready: b => run(b, "status", { to: "Átvehető" }, "Szóltunk a vevőnek, hogy átveheti."),
    reg: () => ask("Törzsvásárló", `<p>Törzsvásárló az, akinek már volt kifizetett és átvett rendelése. Ezt itt kézzel felülírhatod. Csak ő kérhet utánvétet.</p>${seg("reg", [["auto", "Automatikus"], ["igen", "Törzsvásárló"], ["nem", "Nem az"]], O.regularManual || "auto", "Ez a vevő")}`, "Mentés", (b, f) => run(b, "regular", { on: { auto: null, igen: true, nem: false }[f.reg.value] }, "Elmentve.")),
    accept: b => run(b, "accept", {}, "Elfogadva, a levél elment."),
    issue: () => ask("Elintézted?", `<p>A figyelmeztetés eltűnik a rendelésről. A naplóban megmarad, hogy mi volt.</p>`, "Elintéztem", b => run(b, "issueDone")),
    stripe: b => busy(b, "Megnézem…", async () => { const r = await api("payment", { no: O.no }), p = r.payment; show(r.order); $("#omPay").innerHTML = p ? `Befizetve: ${esc(money(p.paid, "HUF"))}. ${p.refunded ? `Visszatérítve: ${esc(money(p.refunded, "HUF"))}. ` : ""}${p.disputed ? "<b>A vevő vitatja a fizetést.</b> " : ""}<a href="${link(p.url)}" target="_blank" rel="noopener">Megnyitás a Stripe-ban ↗</a> Visszatéríteni csak ott lehet.` : "Még nem érkezett bankkártyás fizetés."; reload(); }),
    edit: () => form(O), copy: () => navigator.clipboard.writeText(O.link).then(() => toast("A követőlink a vágólapon van."), () => toast(O.link)),
    paid: b => run(b, "paid"), packed: b => run(b, "status", { to: "Csomagolva" }), handed: b => run(b, "status", { to: "Átvéve" }), refresh: b => run(b, "refresh", {}, "Állapot frissítve."),
    cancel: () => ask("Lemondod ezt a rendelést?", `<p>${O.moves.some(m => m.state === "kész" && m.delta < 0) ? "A levont darabok visszakerülnek a BrickLink-készletbe." : "Később bármikor visszaállíthatod."}${O.carrier === "foxpost" && O.track && HU.indexOf(O.status) < 4 ? " A Foxpost-csomagot külön kell törölni." : ""}</p>`, "Lemondva", async b => run(b, "status", { to: "Lemondva" }), "r"),
    label: () => label(O), drop: () => drop(O), mail: () => mail(O),
    pdf: b => busy(b, "Letöltöm…", async () => save64((await api("labelPdf", { no: O.no })).pdf, O.track)),
    labeldel: () => ask("Törlöd a csomagot a Foxpostnál?", `<p>A ${esc(O.track)} csomag és a címkéje érvénytelen lesz. A rendelés megmarad.</p>`, "Csomag törlése", b => run(b, "labelCancel", {}, "A csomag törölve."), "r"),
    warr: b => busy(b, "Készül…", async () => save64((await api("warranty", { no: O.no })).pdf, O.no, "jotallasi-jegy")),
    msgs: b => busy(b, "Betöltés…", async () => { const m = (await api("messages", { no: O.no })).messages; $("#omMsgs").innerHTML = `<h3>A vevő üzenetei</h3>` + (m.length ? m.map(x => `<div class="om-msg"><small>${esc(x.from)} · ${esc(dt(x.at))}</small><b>${esc(x.subject)}</b><p class="om-pre">${esc(x.body)}</p></div>`).join("") : `<p class="om-mut">Nincs üzenet.</p>`); }),
    gdprout: b => busy(b, "Összegyűjtöm…", async () => { const r = await api("subjectExport", { no: O.no }); saveFile(new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }), `vevo-adatai-${O.no}.json`); toast(`${r.count} rendelés adatai letöltve.`); }),
    gdprdel: b => busy(b, "Megnézem…", async () => { const r = await api("subjectErase", { no: O.no }); ask("Törlöd a vevő adatait?", `<p>${r.count} rendelésből tűnik el a név, az elérhetőség, a cím, a megjegyzés és a csomagkövetés. Ezt nem lehet visszavonni.</p><p>Az összegek és a tételek megmaradnak. A számlát, a leveleket, a BrickLinket és a Foxpostot ez nem érinti.</p>`, "Végleges törlés", x => run(x, "subjectErase", { confirm: true }, "A vevő adatai törölve."), "r"); })
  };
  async function run(b, action, data = {}, msg = "") { return busy(b, "Mentés…", async () => { const r = await api(action, { no: O.no, ...data }); show(r.order); if (msg) toast(msg); reload(); return r; }); }
  function ask(t, html, ok, fn, kind) {
    const d = dlg("#omAsk", head("omAskH", t) + `<form class="om-body">${html}<p class="om-err" role="alert" hidden></p><div class="om-foot"><button type="button" class="btn btn--line" data-close>Mégse</button><button type="submit" class="btn ${kind === "r" ? "om-btn--r" : "btn--gold"}">${ok}</button></div></form>`), f = d.querySelector("form");
    f.onsubmit = async e => { e.preventDefault(); const r = await fn(f.querySelector("[type=submit]"), f); if (r) d.close(); }; return f;
  }
  const saveFile = (blob, name) => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); };
  const save64 = (b, code, pre = "foxpost") => saveFile(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: "application/pdf" }), `${pre}-${code}.pdf`);

  // ---------- csomagautomata-választó ----------
  const picker = (id, name, lbl = "Csomagautomata", x = "") => `<div class="om-pick" data-pick><label class="om-f">${lbl}<input type="text" name="aptQ" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" placeholder="Név, város vagy cím" value="${esc(name)}"${x}></label><input type="hidden" name="apt" value="${esc(id)}"><ul role="listbox" hidden></ul></div>`;
  function wirePick(root) {
    root.querySelectorAll("[data-pick]").forEach(p => {
      const q = p.querySelector("[name=aptQ]"), h = p.querySelector("[name=apt]"), ul = p.querySelector("ul"); let t;
      const hide = () => { ul.hidden = true; q.setAttribute("aria-expanded", "false"); };
      q.addEventListener("focus", () => apms().catch(() => {}));
      q.addEventListener("input", () => { h.value = ""; clearTimeout(t); t = setTimeout(async () => {
        const w = nrm(q.value).split(" ").filter(Boolean); if (nrm(q.value).length < 2) return hide();
        try { const hits = (await apms()).filter(a => w.every(x => a.h.includes(x))).slice(0, 30); ul.innerHTML = hits.map(a => `<li><button type="button" role="option" data-id="${esc(a.id)}" data-nm="${esc(a.name)}"><b>${esc(a.name)}</b><small>${esc(a.addr)}</small></button></li>`).join("") || `<li class="om-mut">Nincs ilyen automata.</li>`; }
        catch { ul.innerHTML = `<li class="om-mut">Az automatalista most nem tölthető be.</li>`; }
        ul.hidden = false; q.setAttribute("aria-expanded", "true"); }, 150); });
      q.addEventListener("keydown", e => { if (e.key === "Escape" && !ul.hidden) { e.preventDefault(); e.stopPropagation(); hide(); } if (e.key === "ArrowDown" && !ul.hidden) { e.preventDefault(); ul.querySelector("button")?.focus(); } });
      ul.addEventListener("keydown", e => { const l = [...ul.querySelectorAll("button")], i = l.indexOf(document.activeElement); if (e.key === "ArrowDown") { e.preventDefault(); l[i + 1]?.focus(); } if (e.key === "ArrowUp") { e.preventDefault(); (l[i - 1] || q).focus(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); q.focus(); } });
      ul.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; h.value = b.dataset.id; q.value = b.dataset.nm; hide(); q.dispatchEvent(new Event("change", { bubbles: true })); q.focus(); });
    });
  }

  // ---------- címke, feladás, levél ----------
  const F = (l, n, v, a = "") => `<label class="om-f">${l}<input name="${n}" value="${esc(v)}" ${a}></label>`;
  const addrF = o => `${F("Utca, házszám", "dstreet", o.dstreet, `required maxlength="150" autocomplete="off"`)}<div class="om-2">${F("Irányítószám", "dzip", o.dzip, `required maxlength="4" inputmode="numeric" autocomplete="off"`)}${F("Település", "dcity", o.dcity, `required maxlength="50" autocomplete="off"`)}</div>`;
  function label(o, force) {
    const home = o.kind === "home";
    const cod = /utánvét/i.test(o.pay) && !o.paidAt && (o.cur || "HUF") === "HUF" ? Math.round(o.total || 0) : "";
    const f = ask(home ? "Foxpost-címke, házhozszállítás" : "Foxpost-címke", `${force ? `<p class="om-ban">Az előző kérésre nem jött válasz. Előbb nézd meg a Foxpost oldalán, hogy létrejött-e a csomag. Ha igen, a csomagszámot a Szerkesztésnél írd be.</p>` : ""}${F("Címzett neve", "name", o.name, "required autocomplete=off")}${F("Mobilszám", "phone", o.phone, `type="tel" required placeholder="+36 20 123 4567" autocomplete="off"`)}${F("E-mail", "email", o.email, `type="email" required autocomplete="off"`)}${home ? addrF(o) + F("Üzenet a futárnak (nem kötelező)", "deliveryNote", "", `maxlength="50" autocomplete="off"`) : picker(o.apt, o.aptName || o.apt)}
      <div class="om-2"><label class="om-f">Méret<select name="size">${[["xs", "XS"], ["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]].map(([v, t]) => `<option value="${v}"${v === "s" ? " selected" : ""}>${t}</option>`).join("")}</select></label>${F("Utánvét (Ft)", "cod", cod, `inputmode="numeric" placeholder="nincs"`)}</div><p class="om-mut">Ez valódi csomagot hoz létre a Foxpostnál.</p>`, force ? "Nem jött létre, készítsd el" : "Címke készítése", (b, f) => busy(b, "Készül…", async () => {
        const v = Object.fromEntries(new FormData(f)), ch = {};
        if (!home && !v.apt) { f.aptQ.focus(); throw new Error("Válassz automatát a listából."); }
        for (const k of home ? ["name", "phone", "email", "dzip", "dcity", "dstreet"] : ["name", "phone", "email"]) if (v[k].trim() !== o[k]) ch[k] = v[k].trim(); if (!home && v.apt !== o.apt) { ch.apt = v.apt; ch.aptName = v.aptQ; } if (o.carrier !== "foxpost") ch.carrier = "foxpost";
        if (ch.dzip || ch.dcity || ch.dstreet) for (const k of ["dzip", "dcity", "dstreet"]) ch[k] = v[k].trim();
        if (Object.keys(ch).length) o = O = (await api("save", { no: o.no, order: ch })).order;
        try { const r = await api("label", { no: o.no, size: v.size, deliveryNote: v.deliveryNote || "", cod: num(v.cod) || 0, force: !!force }); show(r.order); if (r.pdf) save64(r.pdf, r.code); toast(r.pdf ? "Kész, a címke letöltődött." : "A csomag létrejött, de a címkét külön kell letölteni."); reload(); return r; }
        catch (e) { if (e.code === "stuck") { setTimeout(() => label(O, true), 0); } throw e; }
      }));
    wirePick(f);
  }
  function drop(o) {
    let d = DROP; try { d = JSON.parse(localStorage.getItem("mf.om.drop")) || DROP; } catch {}
    const fx = !o.carrier || o.carrier === "foxpost", can = !!o.email && !o.mailState;
    const f = ask(fx ? "Beraktam az automatába" : "Feladtam", `${fx ? picker(d.id, d.name, "Melyik automatába?") : o.kind === "letter" && !o.track ? F(o.tracked ? "Ajánlott levél száma (a feladóvevényen)" : "Küldemény száma (sima levélnél nincs)", "track", "", `autocapitalize="characters" autocomplete="off"${o.tracked ? " required" : ""}`) : ""}<label class="om-f">Mikor?<input type="datetime-local" name="at" value="${local(Date.now())}" max="${local(Date.now() + 3e5)}"></label>
      <label class="om-chk"><input type="checkbox" name="mail"${can && o.mailOn ? " checked" : ""}${can ? "" : " disabled"}><span>Levél a vevőnek a követőlinkkel<small>${!o.email ? "Nincs e-mail-cím megadva." : o.mailState ? "Ez a levél már sorra került. Újraküldeni a rendelésnél lehet." : esc(o.email)}</small></span></label>
      ${can ? `<details class="om-prev"><summary>Levél előnézete</summary><div>Betöltés…</div></details>` : ""}`, fx ? "Beraktam" : "Feladtam", (b, f) => busy(b, "Mentés…", async () => {
        const at = new Date(f.at.value), now = Math.abs(at - Date.now()) < 9e4;
        if (fx && !f.apt.value) { f.aptQ.focus(); throw new Error("Válassz automatát a listából."); }
        const r = await api("drop", { no: o.no, apt: fx ? f.apt.value : "", track: f.track ? f.track.value.trim() : "", at: now ? new Date().toISOString() : at.toISOString(), mail: f.mail.checked });
        if (fx) try { localStorage.setItem("mf.om.drop", JSON.stringify({ id: f.apt.value, name: f.aptQ.value })); } catch {}
        show(r.order); toast(r.mail ? r.mail.sent ? "Feladva, a levél elment." : "Feladva. " + r.mail.skip : "Feladva."); reload(); return r;
      }));
    wirePick(f);
    const p = f.querySelector(".om-prev"); if (p) p.addEventListener("toggle", async () => { if (!p.open || p.dataset.ok) return; p.dataset.ok = 1; try { const m = (await api("mailPreview", { no: o.no })).mail; p.lastElementChild.innerHTML = `<b>${esc(m.subject)}</b><p class="om-pre">${esc(m.text)}</p>`; } catch (e) { p.lastElementChild.textContent = e.message; } });
  }
  const mail = o => busy(R.querySelector("[data-act=mail]"), "Betöltés…", async () => {
    const r = await api("mailPreview", { no: o.no }), m = r.mail;
    ask(o.mailState && o.mailState !== "próba" ? "Levél újraküldése" : "Levél a vevőnek", `<p class="om-mut">Címzett: ${esc(m.to || "nincs e-mail-cím")}</p><div class="om-prev"><b>${esc(m.subject)}</b><p class="om-pre">${esc(m.text)}</p></div>${r.dry ? `<p class="om-ban">Próbaüzem: a levél most nem megy ki.</p>` : ""}`, "Küldés", b => busy(b, "Küldöm…", async () => { const x = await api("mailSend", { no: o.no, again: true }); show(x.order); toast(x.mail.sent ? "A levél elment." : x.mail.skip, !x.mail.sent && !x.mail.dry); return x; }));
  });

  // ---------- új rendelés és szerkesztés ----------
  let DIRTY = false;
  const seg = (n, list, v, l) => `<fieldset class="om-seg"><legend>${l}</legend><div>${list.map(x => { const [k, t] = Array.isArray(x) ? x : [x, x]; return `<label><input type="radio" name="${n}" value="${esc(k)}"${k === v ? " checked" : ""}><span>${esc(t)}</span></label>`; }).join("")}</div></fieldset>`;
  function form(o) {
    const neu = !o, bl = o && o.src === "BrickLink", items = o ? o.items.map(x => ({ ...x })) : [], was = JSON.stringify(items), rid = crypto.randomUUID(); o = o || { src: "Facebook", pay: "Átutalás", ship: "Foxpost csomagautomata", carrier: "foxpost", cur: "HUF", mailOn: true, stock: "igen", status: "" };
    const mode = personal(o) ? "sz" : o.kind === "home" ? "hd" : !o.carrier || o.carrier === "foxpost" ? "fx" : "m", pays = PAY.includes(o.pay) || !o.pay ? PAY : [...PAY, [o.pay, o.pay]], auto = neu || Math.abs((o.total || 0) - ((o.sub || 0) + (o.shipFee || 0) + (o.codFee || 0))) < 0.01; DIRTY = false;
    const dg = dlg("#omForm", head("omFormH", neu ? "Új rendelés" : "Szerkesztés", neu ? "" : `<p>${esc(o.no)}</p>`) + `<form class="om-body om-form" novalidate autocomplete="off">
      ${neu ? seg("src", SRC, o.src, "Honnan jött?") : ""}
      <section><h3>Mit vett?</h3><div class="om-pick"><input type="search" id="omIt" placeholder="Keresés a készletben: név vagy cikkszám" aria-label="Termék keresése a készletben" autocomplete="off"><ul id="omItL" hidden></ul></div><ul class="om-items om-items--ed" id="omIts"></ul><button type="button" class="om-more" id="omFree">Más tétel hozzáadása kézzel</button></section>
      <section><h3>Vevő</h3>${F("Név", "name", o.name, `required autocapitalize="words"`)}<div class="om-2">${F("Telefon", "phone", o.phone, `type="tel"`)}${F("E-mail", "email", o.email, `type="email" autocapitalize="none"`)}</div>${F("Cím", "addr", o.addr)}</section>
      ${seg("mode", [["fx", "Foxpost automata"], ["hd", "Foxpost házhoz"], ["sz", "Személyes"], ["m", "Más futár"]], mode, "Hogyan kapja meg?")}
      <div data-on="fx">${picker(o.apt, o.aptName || o.apt)}</div>
      <div data-on="hd">${addrF(o).replace(/ required/g, "")}</div>
      <div data-on="m" class="om-2"><label class="om-f">Futár<select name="carrier">${["packeta", "posta", "egyeb"].map(k => `<option value="${k}"${o.carrier === k ? " selected" : ""}>${CAR[k]}</option>`).join("")}</select></label></div>
      ${seg("pay", pays, o.pay, "Fizetés")}<label class="om-chk"><input type="checkbox" name="paid"${o.paidAt ? " checked" : ""}><span>Már kifizette</span></label>${neu ? `<label class="om-chk" data-on="sz"><input type="checkbox" name="done"><span>Már át is adtam<small>A rendelés rögtön lezárul.</small></span></label>` : ""}
      ${bl ? "" : `<div class="om-stock" id="omStock"><label class="om-chk"><input type="checkbox" name="stock"${o.stock !== "nem" ? " checked" : ""}><span>Levonás a BrickLink-készletből</span></label><div id="omPlan" aria-live="polite"></div></div>`}
      <details class="om-det"${neu ? "" : " open"}><summary>További adatok</summary>
        <div class="om-2">${F("Csomagszám", "track", o.track, `autocapitalize="characters"`)}${F("Szállítási díj", "shipFee", o.shipFee ?? "", `inputmode="decimal"`)}</div>
        <div class="om-2">${bl ? "" : F("Külső rendelésszám", "ext", o.ext, `placeholder="pl. Vinted-azonosító"`)}${F("Dátum", "date", local(o.date || Date.now()), `type="datetime-local"`)}</div>
        ${neu ? "" : `<div class="om-2"><label class="om-f">Állapot<select name="status">${HU.map(s => `<option${s === o.status ? " selected" : ""}>${s}</option>`).join("")}</select></label>${F("Pénznem", "cur", o.cur, `maxlength="3"`)}</div><div class="om-2">${F("Ország", "country", o.country)}${F("Szállítási mód", "ship", o.ship)}</div><div class="om-2">${F("Számlázási cím", "billing", o.billing)}${F("Cégnév", "company", o.company)}</div><div class="om-2">${F("Adószám", "tax", o.tax)}${F("Egyéb díj", "codFee", o.codFee ?? "", `inputmode="decimal"`)}</div>`}
        <label class="om-f">Megjegyzés<textarea name="note" rows="3">${esc(o.note)}</textarea></label>
        <div class="om-2"><label class="om-f">A levél nyelve<select name="lang"><option value="hu">Magyar</option><option value="en"${o.lang === "en" || !o.lang && o.country && o.country !== "HU" ? " selected" : ""}>Angol</option></select></label></div>
        <label class="om-chk"><input type="checkbox" name="mailOn"${o.mailOn ? " checked" : ""}><span>Levél a vevőnek feladáskor</span></label></details>
      <div class="om-foot om-foot--f"><label class="om-f om-tot">Összesen (${esc(o.cur || "HUF")})<input name="total" inputmode="decimal" value="${esc(o.total ?? "")}"></label><button type="submit" class="btn btn--gold">Mentés</button></div></form>`);
    const f = dg.querySelector("form"), E = f.elements, its = f.querySelector("#omIts"); let manual = !auto, plan = null, planS = "", planT;
    const sub = () => items.reduce((s, x) => s + x.qty * (x.price || 0), 0), extra = () => (num(E.shipFee?.value) || 0) + (num(E.codFee?.value) || 0);
    const tot = () => { if (!manual) E.total.value = Math.round((sub() + extra()) * 100) / 100 || (items.length ? 0 : ""); };
    const drawI = () => { its.innerHTML = items.map((x, i) => `<li>${img(x)}<span><b>${esc(x.name)}</b><small>${esc(short(x.item))}</small></span><button type="button" class="om-rm" data-rm="${i}" aria-label="Törlés: ${esc(x.name)}">×</button><span class="om-st"><button type="button" data-q="${i}" data-d="-1" aria-label="Kevesebb">−</button><b>${x.qty}</b><button type="button" data-q="${i}" data-d="1" aria-label="Több">+</button></span><label class="om-ip"><input inputmode="decimal" data-pr="${i}" value="${esc(x.price ?? "")}" aria-label="Egységár: ${esc(x.name)}"><i>${esc(o.cur === "HUF" || !o.cur ? "Ft/db" : o.cur + "/db")}</i></label></li>`).join(""); tot(); planning(); };
    // a készletterv csak a növekményre: ami már le van vonva, az nem vonódik le újra
    const need = () => { const old = {}; if (!neu) (JSON.parse(was)).forEach(x => old[x.line] = x.qty); return items.map(x => ({ x, qty: x.item && x.type ? x.qty - (x.line && o.stock !== "nem" ? old[x.line] || 0 : 0) : 0 })); };
    function planning() {
      if (bl) return; const box = f.querySelector("#omPlan"), n = need().filter(y => y.qty > 0), key = JSON.stringify(n.map(y => [y.x.item, y.qty])); f.querySelector("#omStock").hidden = !items.some(x => x.item && x.type) && neu;
      if (!E.stock.checked) { box.innerHTML = `<p class="om-mut">A BrickLinken nem változik semmi.</p>`; planS = ""; plan = null; return; }
      if (key === planS) return; planS = key; plan = null; clearTimeout(planT);
      if (!n.length) { box.innerHTML = neu ? "" : `<p class="om-mut">Ha a darabszám csökken, a különbség visszakerül a BrickLinkre.</p>`; return; }
      box.innerHTML = `<p class="om-mut">Megnézem a BrickLinken…</p>`;
      planT = setTimeout(async () => {
        try { const r = await api("stockPlan", { items: n.map(y => ({ type: y.x.type, item: y.x.item, cond: y.x.cond, qty: y.qty })) }); if (key !== planS) return; plan = r.plan;
          box.innerHTML = `<ul>${r.plan.map((p, i) => `<li><b>${esc(short(p.item))}</b> ${p.lots.map(l => `${l.have} → <b>${l.after}</b> db <small>tétel: ${esc(l.lot)}</small>`).join(", ")}${p.error ? ` <span class="om-bad">${esc(p.error)}</span>` : p.short ? ` <span class="om-bad">${p.lots.length ? `csak ${p.qty - p.short} db van, ennyit vonunk le` : "nincs belőle a BrickLinken, nem vonunk le semmit"}</span>` : ""}</li>`).join("")}</ul>${r.dry ? `<p class="om-mut">Próbaüzem: a BrickLinken most nem változik semmi.</p>` : ""}`;
        } catch (e) { if (key === planS) box.innerHTML = `<p class="om-bad">${esc(e.message)}</p>`; }
      }, 500);
    }
    const vis = () => { const m = f.querySelector("[name=mode]:checked").value; f.querySelectorAll("[data-on]").forEach(x => x.hidden = x.dataset.on !== m); };
    f.addEventListener("input", e => { DIRTY = true; const t = e.target; if (t.dataset.pr) { items[t.dataset.pr].price = num(t.value); tot(); } if (t.name === "total") manual = t.value !== ""; if (t.name === "shipFee" || t.name === "codFee") tot(); if (t.name === "stock") planning(); if (t.name === "done" && t.checked) E.paid.checked = true; if (t.name === "mode") { vis(); if (neu && t.value === "sz" && E.pay.value === "Átutalás") E.pay.value = "Készpénz"; } });
    its.onclick = e => { const b = e.target.closest("button"); if (!b) return; DIRTY = true; if (b.dataset.rm) items.splice(b.dataset.rm, 1); else { const x = items[b.dataset.q]; x.qty = Math.max(1, x.qty + +b.dataset.d); } drawI(); };
    f.querySelector("#omFree").onclick = () => { const n = prompt("Mi a tétel neve?"); if (n && n.trim()) { DIRTY = true; items.push({ type: "", item: "", name: n.trim(), cond: "", qty: 1, price: null }); drawI(); its.querySelector("li:last-child [data-pr]").focus(); } };
    const s = f.querySelector("#omIt"), sl = f.querySelector("#omItL"); let st;
    s.onfocus = () => inv().catch(() => {});
    s.oninput = e => { e.stopPropagation(); clearTimeout(st); st = setTimeout(async () => {
      const w = nrm(s.value).split(" ").filter(Boolean); if (nrm(s.value).length < 2) { sl.hidden = true; return; }
      try { const l = await inv(), hits = l.filter(i => w.every(x => i.h.includes(x))).sort((a, b) => (b.qty > 0) - (a.qty > 0) || a.no.length - b.no.length).slice(0, 25); sl.innerHTML = hits.map(i => `<li><button type="button" data-inv="${l.indexOf(i)}"${i.preorder ? " class=is-out" : ""}>${img({ type: i.type, item: i.no })}<span><b>${esc(i.name)}</b><small>${esc(short(i.no))} · ${i.cond === "U" ? "használt" : "új"} · ${i.preorder || !i.qty ? "elfogyott" : i.qty + " db"}</small></span><em>${esc(money(i.price))}</em></button></li>`).join("") || `<li class="om-mut">Nincs ilyen a készletben. Kézzel hozzáadhatod.</li>`; }
      catch { sl.innerHTML = `<li class="om-mut">A készlet most nem tölthető be.</li>`; } sl.hidden = false; }, 120); };
    s.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); sl.querySelector("button")?.click(); } if (e.key === "Escape" && !sl.hidden) { e.preventDefault(); e.stopPropagation(); sl.hidden = true; } if (e.key === "ArrowDown") { e.preventDefault(); sl.querySelector("button")?.focus(); } };
    sl.onkeydown = e => { const l = [...sl.querySelectorAll("button")], i = l.indexOf(document.activeElement); if (e.key === "ArrowDown") { e.preventDefault(); l[i + 1]?.focus(); } if (e.key === "ArrowUp") { e.preventDefault(); (l[i - 1] || s).focus(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); sl.hidden = true; s.focus(); } };
    sl.onclick = async e => { const b = e.target.closest("[data-inv]"); if (!b) return; const i = (await inv())[b.dataset.inv], have = items.find(x => x.item === i.no && x.type === i.type && x.cond === i.cond); if (have) have.qty++; else items.push({ type: i.type, item: i.no, name: i.name, cond: i.cond, qty: 1, price: o.cur && o.cur !== "HUF" ? i.eur : i.price }); DIRTY = true; s.value = ""; sl.hidden = true; drawI(); if (matchMedia("(pointer:fine)").matches) s.focus(); };
    f.onsubmit = async e => {
      e.preventDefault(); const v = Object.fromEntries(new FormData(f)), fail = (n, m) => { toast(m, 1); const el = E[n]; const d = el.closest("details"); if (d) d.open = true; el.focus(); el.setAttribute("aria-invalid", "true"); };
      f.querySelectorAll("[aria-invalid]").forEach(x => x.removeAttribute("aria-invalid"));
      if (!v.name.trim()) return fail("name", "Add meg a nevet."); if (v.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) return fail("email", "Az e-mail-cím hibás.");
      if (v.mode === "fx" && v.aptQ.trim() && !v.apt) return fail("aptQ", "Válaszd ki az automatát a listából.");
      const p = { name: v.name.trim(), phone: v.phone.trim(), email: v.email.trim(), addr: v.addr.trim(), pay: v.pay || "", track: v.track.trim(), shipFee: num(v.shipFee), note: v.note, lang: v.lang, mailOn: E.mailOn.checked, total: num(v.total), date: v.date ? new Date(v.date).toISOString() : undefined };
      if (!bl) { p.ext = v.ext.trim(); p.stock = E.stock.checked; } for (const k of ["cur", "country", "billing", "company", "tax"]) if (k in v) p[k] = v[k].trim(); if ("codFee" in v) p.codFee = num(v.codFee);
      if (v.mode !== mode || neu) p.ship = { fx: "Foxpost csomagautomata", hd: "Foxpost házhozszállítás", sz: "Személyes átvétel", m: CAR[v.carrier] }[v.mode]; else if ("ship" in v) p.ship = v.ship.trim();
      if (v.mode === "hd") { for (const k of ["dzip", "dcity", "dstreet"]) p[k] = v[k].trim(); if (p.dzip && p.dcity && p.dstreet) delete p.addr; }
      if (v.mode !== mode || neu) p.kind = { fx: "locker", hd: "home", sz: "pickup", m: "" }[v.mode];
      p.carrier = v.mode === "fx" || v.mode === "hd" ? "foxpost" : v.mode === "m" ? v.carrier : ""; p.apt = v.mode === "fx" ? v.apt : ""; p.aptName = v.mode === "fx" ? v.aptQ.trim() : "";
      if (E.paid.checked !== !!o.paidAt) p.paidAt = E.paid.checked ? new Date().toISOString() : null; if (neu) { p.src = v.src; p.done = v.mode === "sz" && E.done.checked; }
      if (p.date && !neu && local(o.date) === v.date) delete p.date;
      if (!neu) for (const k of Object.keys(p)) { const a = p[k] ?? "", b = (k === "stock" ? o.stock !== "nem" : k === "lang" ? o.lang || (E.lang.value === "en" ? "en" : "hu") : o[k]) ?? ""; if (a === b) delete p[k]; }   // csak a valódi változás megy el, különben minden mező „kézi” lenne
      let pi = 0; const pl = need().map(y => y.qty > 0 && plan ? (plan[pi++] || {}).lots : null), body = items.map((x, i) => ({ line: x.line, type: x.type, item: x.item, name: x.name, cond: x.cond, qty: x.qty, price: x.price, plan: pl[i] || undefined }));
      const done = await busy(f.querySelector("[type=submit]"), "Mentés…", async () => {
        if (!bl && E.stock.checked && planS && planS !== "[]" && !plan && !f.querySelector("#omPlan .om-bad")) await new Promise(r => setTimeout(r, 2500));   // a készletterv előbb jelenjen meg
        let r; if (neu) r = await api("create", { rid, order: p, items: body });
        else { const itCh = JSON.stringify(items) !== was; r = Object.keys(p).length || itCh ? await api("save", { no: o.no, order: p, items: itCh ? body : undefined }) : { order: O }; if (v.status !== o.status) r = await api("status", { no: o.no, to: v.status, hand: true }); }
        return r; });
      if (!done) return; DIRTY = false; dg.close(); show(done.order); toast(neu ? "Rögzítve: " + done.order.no : "Elmentve."); reload();
    };
    wirePick(f); vis(); drawI(); if (matchMedia("(pointer:fine)").matches) s.focus(); else f.parentElement.querySelector(".om-x").focus();
  }

  // ---------- beállítások, megőrzés, táblázat ----------
  async function hash(name, role, pw) { const t = await derive(pw), h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))); return `${name.replace(/;/g, " ").trim()}; ${role}; ${[...h].map(b => b.toString(16).padStart(2, "0")).join("")}`; }
  const roleSel = `<label class="om-f">Kihez tartozik?<select name="role"><option value="elado">Eladó</option><option value="lebonyolito">Lebonyolító</option></select></label>`;
  const codeBox = (k, v) => `<p class="om-mut">Ezt vedd fel az Apps Scriptben: Projektbeállítások → Szkripttulajdonságok.</p><dl class="om-code"><div><dt>Tulajdonság</dt><dd><code>${esc(k)}</code></dd></div><div><dt>Érték</dt><dd><code>${esc(v)}</code></dd></div></dl><button type="button" class="om-b" data-copy="${esc(v)}">Érték másolása</button>`;
  function settings() {
    const m = META || { missing: [], dry: true, bl: {} };
    const d = dlg("#omAsk", head("omAskH", "Beállítások", m.user ? `<p>Belépve: ${esc(m.user)} (${esc(m.role)})</p>` : "") + `<div class="om-body">
      <section class="om-card"><h3>${m.dry ? "Próbaüzem" : "Éles mód"}</h3><p>${m.dry ? "A BrickLink-készlet nem változik, és a vevőnek nem megy feladási levél. Minden csak a naplóba kerül. A csomagcímke és a webshop visszaigazolása most is éles." : "A máshol eladott darabok lemennek a BrickLinkről, és a vevő feladáskor levelet kap."}</p><button type="button" class="om-b ${m.dry ? "om-b--g" : ""}" data-dry="${m.dry ? 0 : 1}">${m.dry ? "Éles mód bekapcsolása" : "Vissza próbaüzembe"}</button></section>
      <section class="om-card"><h3>Indulási ellenőrzés</h3><p class="om-mut">Megnézi, mi hiányzik még a webshop nyitásához.</p><button type="button" class="om-b" data-check>Ellenőrzés</button><div id="omChk" aria-live="polite"></div></section>
      <section class="om-card"><h3>BrickLink</h3><p>${m.bl.from ? `A ${esc(day(m.bl.from))} óta leadott rendelések jönnek be magától.${m.bl.past ? "" : " A korábbiak nem."}` : "Még nem jönnek be a rendelések: hiányzik a kulcs vagy az induló nap (GO_LIVE)."}</p></section>
      ${m.missing.length ? `<section class="om-card"><h3>Hiányzó beállítások</h3><p class="om-mut">Az Apps Script szkripttulajdonságai között:</p><ul class="om-miss">${m.missing.map(x => `<li><code>${esc(x)}</code></li>`).join("")}</ul></section>` : ""}
      <form class="om-card" id="omNewU"><h3>Új hozzáférés</h3><p class="om-mut">Írja be ő a saját jelszavát. A jelszó nem hagyja el ezt az oldalt, csak egy ellenőrző kód készül belőle.</p>${F("Név", "name", "", "required")}${roleSel}${F("Jelszó (legalább 12 karakter)", "pw", "", `type="password" required minlength="12" autocomplete="new-password"`)}<button type="submit" class="om-b">Kód készítése</button><div id="omCode"></div></form></div>`);
    d.querySelector("#omNewU").onsubmit = e => { e.preventDefault(); const f = e.target; busy(f.querySelector("[type=submit]"), "Számolom…", async () => { const v = await hash(f.elements.name.value, f.role.value, f.pw.value); f.pw.value = ""; f.querySelector("#omCode").innerHTML = codeBox("ADMIN_USER_2 (vagy a következő szabad szám)", v); }); };
  }
  /** Első belépés: a szerver még nem ismeri ezt a jelszót. A kód a böngészőben készül, a jelszó sehova nem kerül. */
  function setup(e) {
    R.innerHTML = `<div class="om-card om-setup"><h2>${e.code === "setup" ? "Már csak egy lépés" : "Ez a jelszó még nincs felvéve"}</h2><p>${e.code === "setup" ? "A rendeléskezelő működik, de még senki nem léphet be." : "A rendeléskezelő fut, de ezt a jelszót nem ismeri."}</p><form>${F("A neved", "name", "", "required")}${roleSel}<button class="btn btn--gold" type="submit">Kód készítése</button></form><div id="omCode"></div><button type="button" class="om-more" data-remount>Kész, belépek</button></div>`;
    R.onclick = click; R.querySelector("form").onsubmit = async ev => { ev.preventDefault(); const f = ev.target, h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(C.token))); $("#omCode").innerHTML = codeBox("ADMIN_USER_1", `${f.elements.name.value.replace(/;/g, " ").trim()}; ${f.role.value}; ${[...h].map(b => b.toString(16).padStart(2, "0")).join("")}`); };
  }
  function noEndpoint() { R.className = "om"; R.innerHTML = `<div class="om-card om-setup"><h2>A rendeléskezelő még nincs bekötve</h2><p>Előbb a Google-táblázatot és a hozzá tartozó programot kell beállítani. A lépések a <code>docs/webshop-beallitas.md</code> leírásban vannak.</p></div>`; }
  async function wants() {
    const l = (await api("wants")).wants, by = {}; l.forEach(x => { const k = x.kind === "figuralista" ? "" : x.no; if (k) by[k] = (by[k] || 0) + x.qty; }); const K = { "előrendelés": "Előrendelés", "értesítés": "Szólj, ha megérkezik", figuralista: "Figuralista" };
    dlg("#omAsk", head("omAskH", "Amit a vevők kérnek") + `<div class="om-body">${l.length ? `<p class="om-mut">Ha a termék újra készleten van, a rendszer magától ír nekik egyszer.</p>${l.map(x => `<section class="om-card"><h3>${esc(K[x.kind] || x.kind)}${x.qty > 1 ? ` · ${x.qty} db` : ""}</h3><p class="om-pre"><b>${esc((x.no ? short(x.no) + " " : "") + x.item)}</b>${x.no && by[x.no] > x.qty ? ` <small>(összesen ${by[x.no]} db kell)</small>` : ""}</p><p>${esc(x.name)} · <a href="mailto:${esc(x.email)}">${esc(x.email)}</a>${x.phone ? ` · ${esc(x.phone)}` : ""}</p>${x.note ? `<p class="om-pre">${esc(x.note)}</p>` : ""}<p class="om-mut">${esc(dt(x.at))}</p></section>`).join("")}` : `<p>Most nincs várakozó kérés.</p>`}</div>`);
  }
  /** Elállások: a program csak nyilvántart, a pénzt te küldöd vissza. */
  function ellDraw(l) {
    const d = dlg("#omAsk", head("omAskH", "Elállások") + `<div class="om-body">${l.length ? l.map(x => { const o = x.state === "nyitott", late = new Date(x.refundBy) < Date.now(), s = (k, t, c = "") => `<button type="button" class="om-b ${c}" data-ellset="${k}" data-id="${esc(x.id)}">${t}</button>`; return `<section class="om-card"><h3>${esc(x.name)} <small>${esc(x.id)}</small></h3>
      ${o ? `<p class="om-ban om-ban--bad"><b>Visszatérítés eddig: ${esc(day(x.refundBy))}${late ? " (lejárt)" : ""}</b><br>${x.goodsAt ? `Az áru visszaért: ${esc(day(x.goodsAt))}.` : "Addig visszatarthatod, amíg az áru vissza nem ér, vagy a vevő nem igazolja, hogy feladta."}</p>` : `<p><b>${esc(x.closed)}</b>${x.refundAt ? ` · ${esc(day(x.refundAt))}` : ""}</p>`}
      <dl><div><dt>Beérkezett</dt><dd>${esc(dt(x.at))}</dd></div><div><dt>Rendelés</dt><dd>${esc(x.contract)}${x.no ? ` <button type="button" class="om-more" data-open="${esc(x.no)}">Megnyitás</button>` : ""}</dd></div><div><dt>Termékek</dt><dd class="om-pre">${esc(x.items || "a teljes rendelés")}</dd></div><div><dt>E-mail</dt><dd><a href="mailto:${esc(x.email)}">${esc(x.email)}</a></dd></div>${x.note ? `<div><dt>Megjegyzés</dt><dd class="om-pre">${esc(x.note)}</dd></div>` : ""}<div><dt>Igazolás</dt><dd>${x.sentAt ? "Elküldve: " + esc(dt(x.sentAt)) : "<b>Még nem ment el</b>"}</dd></div></dl>
      <p class="${x.bad ? "om-ban" : "om-mut"}">${esc(x.match)}</p>
      <div class="om-acts">${o ? (x.goodsAt ? "" : s("goods", "Az áru visszaért")) + s("refund", "Visszatérítettem", "om-b--g") + (x.sentAt ? "" : s("mail", "Igazolás küldése")) + s("close", "Lezárás visszatérítés nélkül", "om-b--r") : s("reopen", "Újranyitás")}</div></section>`; }).join("") : `<p>Még nem érkezett elállás.</p>`}<p class="om-mut">A pénzt a Stripe oldalán vagy utalással küldd vissza. Itt csak bejelölöd. Visszatérítés nélkül csak akkor zárd le, ha az elállás jogilag nem érvényes, és ezt megírtad a vevőnek.</p></div>`); return d;
  }
  async function ell() { ellDraw((await api("withdrawals")).list); }
  function ellSet(b, id, to) {
    if (to === "close" && !confirm("Biztosan lezárod visszatérítés nélkül?") || to === "refund" && !confirm("Tényleg visszaküldted már a pénzt?")) return;
    return busy(b, "Mentés…", async () => { ellDraw((await api("withdrawalSet", { id, to })).list); toast(to === "mail" ? "Az igazolás elment." : "Elmentve."); reload(); });
  }
  async function retention() {
    const r = (await api("retention")).retention;
    ask("Lejárt adatmegőrzési idő", r.waiting ? `<p>${r.waiting} rendelésnél járt le a megőrzési idő. A törlés végleges, az összegek és a tételek megmaradnak.</p><ul class="om-miss">${r.list.map(x => `<li>${esc(x.no)}: ${esc(x.what)} <small>(${esc(day(x.due))})</small></li>`).join("")}</ul>` : `<p>Nincs törölni való.</p>`, r.waiting ? "Végleges törlés" : "Rendben", b => r.waiting ? busy(b, "Törlöm…", async () => { const x = (await api("retentionRun")).retention; toast(x.done + " rendelés rendezve."); reload(); return x; }) : true, r.waiting ? "r" : "");
  }
  // a táblázatkezelő a =, +, -, @ kezdetű cellát képletként futtatná: ezek elé aposztróf kerül
  const cell = v => { let s = typeof v === "number" ? String(v).replace(".", ",") : String(v ?? ""); if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = b => busy(b, "Készítem…", async () => { const r = await api("exportRows", { q: Q.q, src: Q.src, status: Q.status }); saveFile(new Blob(["\ufeff" + [r.head, ...r.rows].map(x => x.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }), `rendelesek-${new Date().toISOString().slice(0, 10)}.csv`); toast(r.rows.length + " rendelés letöltve."); });

  // ---------- kattintások ----------
  async function click(e) {
    const t = e.target, b = t.closest("button,a"); if (t.tagName === "DIALOG") { if (t.id === "omForm" && DIRTY && !confirm("Elveted, amit beírtál?")) return; return t.close(); } if (!b || b.disabled) return; const d = b.dataset;
    if ("close" in d) { const g = b.closest("dialog"); if (g.id === "omForm" && DIRTY && !confirm("Elveted, amit beírtál?")) return; DIRTY = false; return g.close(); }
    if ("ell" in d || d.wact === "ell") return busy(b, "", ell); if (d.ellset) return ellSet(b, d.id, d.ellset);
    if (d.wact) { const no = d.no; if (d.wact === "open" || d.wact === "call") return open(no);
      return busy(b, "…", async () => { if (d.wact === "paid" || d.wact === "handed") { await api(d.wact === "paid" ? "paid" : "status", { no, to: "Átvéve" }); toast(d.wact === "paid" ? "Kifizetve." : "Átadva."); return reload(); } if (d.wact === "accept") { await api("accept", { no }); toast("Elfogadva, a levél elment."); return reload(); } if (d.wact === "follow") { await api("follow", { no, field: "status" }); return reload(); } show((await api("order", { no })).order); d.wact === "label" ? label(O) : drop(O); }); }
    if (d.open) return open(d.open); if ("new" in d) return form(); if (d.act) return act[d.act](b);
    if ("st" in d) { Q.status = d.st; Q.page = 0; return load(); } if (d.page) { Q.page = +d.page; await load(); return $(".om-find").scrollIntoView({ block: "start" }); }
    if ("wall" in d) { wAll = !wAll; return warn(); } if ("reload" in d) return reload(); if ("clear" in d) { Q = {}; $("#omS").value = ""; return load(); }
    if (d.attach) return busy(b, "", async () => { const r = await api("attach", { no: d.no, code: d.attach }); $("#omQres").innerHTML = ""; show(r.order); toast("Hozzákapcsolva."); reload(); });
    if (d.follow) return busy(b, "", async () => { const r = await api("follow", { no: O.no, field: d.follow }); show(r.order); toast("Mostantól a BrickLink frissíti."); reload(); });
    if (d.fix) return busy(b, "…", async () => { const r = await api("stockFix", { id: d.id, how: d.fix }); show(r.order); reload(); });
    if ("sync" in d) return busy(b, "Frissítem…", async () => { const r = (await api("sync")).sync; toast({ hiba: r.error, fut: "Már fut egy frissítés, pár perc múlva nézd meg.", "nincs kulcs": "A BrickLink-kulcsok még hiányoznak.", "nincs induló nap": "Az induló nap (GO_LIVE) még hiányzik." }[r.state] || "Friss minden.", r.state === "hiba"); return reload(); });
    if ("wants" in d) return busy(b, "Betöltés…", wants); if ("csv" in d) return csv(b); if ("set" in d) return settings(); if ("ret" in d) return busy(b, "…", retention);
    if ("check" in d) return busy(b, "Ellenőrzöm…", async () => { const c = (await api("selfcheck")).check, li = l => `<ul class="om-miss">${l.map(x => `<li>${esc(x.text)}</li>`).join("")}</ul>`, x = c.list.filter(i => i.block), y = c.list.filter(i => !i.block);
      $("#omChk").innerHTML = `<p><b>${c.open ? "A webshop nyitva van." : c.ready ? "Minden készen áll. A nyitáshoz a shop.json fájlban „open”: true kell." : "A webshop még nem nyitható ki."}</b>${c.stripe === "test" ? " A bankkártyás fizetés teszt módban van." : ""}</p>${x.length ? `<h4>Emiatt marad zárva</h4>${li(x)}` : ""}${y.length ? `<h4>Ezekről tudj</h4>${li(y)}` : ""}`; });
    if (d.dry) return busy(b, "Mentés…", async () => { if (d.dry === "0" && !confirm("Éles mód: mostantól az új eladások valóban lemennek a BrickLink-készletből, és a vevők levelet kapnak. Bekapcsolod?")) return; META.dry = (await api("dry", { on: d.dry === "1" })).dry; banner(); settings(); });
    if ("copy" in d && d.copy) return navigator.clipboard.writeText(d.copy).then(() => toast("Kimásolva."), () => toast("Jelöld ki, és másold ki kézzel.", 1));
    if ("remount" in d) { C.session = null; shell(); LIST = META = null; load(true); }
  }

  /** A jelszóból számolt kulcs: ez megy a szerverre, a jelszó soha. */
  async function derive(pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw.trim()), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode("matthewsfigs.hu/admin-orders/v1"), iterations: 600000, hash: "SHA-256" }, base, 256));
    return [...bits].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  window.MFRendelesek = {
    mount(el, c) { R = el; C = c; Q = {}; LIST = META = WARN = null; wAll = false; if (!c.endpoint) return noEndpoint(); shell(); load(true); },
    unmount() { if (C && C.session) send({ action: "logout", session: C.session }).catch(() => {}); if (R) R.innerHTML = ""; C = O = LIST = META = WARN = null; seq++; }
  };
})();
