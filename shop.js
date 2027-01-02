/* Matthew's Fig Supply Co. – kosár és pénztár (webshop).
   - A kosár a böngésző helyi tárhelyén van (mfs-cart); személyes adat nem kerül a repóba.
   - A rendelés a data/shop.json "endpoint" címére megy (Google Apps Script), amely
     újraárazza a tételeket, menti a rendelést a tulajdonos Google-táblázatába és
     visszaigazoló e-mailt küld az ÁSZF-fel.
   - A bolt csak akkor van nyitva, ha a shop.json szerint open: true, és a szerver is kész
     (indulási ellenőrzés). Dátumra magától nem nyit ki. Addig a kosár csak ?shop=preview
     előnézettel látszik, rendelést nem küld.
   - Hogy mi választható, és mennyibe kerül, azt a szerver dönti el; itt csak megjelenítjük. */
(() => {
  "use strict";
  const LS_CART = "mfs-cart", LS_PREVIEW = "mfs-shop-preview", LS_FORM = "mfs-checkout";
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const lang = () => { try { return localStorage.getItem("mfs-lang") || (navigator.language.startsWith("hu") ? "hu" : "en"); } catch (e) { return "hu"; } };
  const hu = () => lang() !== "en";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ft = v => new Intl.NumberFormat(hu() ? "hu-HU" : "en-GB", { style: "currency", currency: "HUF", maximumFractionDigits: 0 }).format(v || 0);
  const shortNo = i => (i.type === "SET" ? i.no.replace(/-1$/, "") : i.no);

  // preview switch: ?shop=preview turns it on for this browser, ?shop=off turns it off
  const qs = new URLSearchParams(location.search).get("shop");
  if (qs === "preview") store.set(LS_PREVIEW, 1);
  if (qs === "off") store.del(LS_PREVIEW);

  let CFG = null, LOTS = [], FX = null;   // FX: az MNB napi középárfolyama (data/arfolyam.json); ha 6 napnál régebbi, nem mutatunk eurót
  const getJ = u => fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
  const ready = Promise.all([getJ("data/shop.json"), getJ("data/arfolyam.json")])
    .then(([c, f]) => { CFG = c || {}; const age = f && Date.now() - new Date(f.date + "T12:00:00Z"); FX = f && f.eur > 200 && f.eur < 1000 && age < 6.5 * 864e5 ? f : null; return CFG; });
  const eur = v => FX && v > 0 ? "≈ " + new Intl.NumberFormat(hu() ? "hu-HU" : "en-IE", { style: "currency", currency: "EUR" }).format(v / FX.eur) : "";
  const eurNote = () => FX ? (hu() ? `Az euróár tájékoztató, a fizetés forintban történik. MNB-középárfolyam (${FX.date}): 1 € = ${String(FX.eur).replace(".", ",")} Ft.` : `The euro price is for information only; you pay in Hungarian forints. MNB mid rate (${FX.date}): €1 = HUF ${FX.eur}.`) : "";

  // próbarendelés nyitás előtt: kosar.html#proba=<kód>; a kód csak ennek a lapnak a tárhelyén marad, a szerver ellenőrzi
  const H = new URLSearchParams(location.hash.slice(1)), ses = { get(k) { try { return sessionStorage.getItem(k) || ""; } catch (e) { return ""; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  if (H.get("proba")) { ses.set("mfs-proba", H.get("proba")); history.replaceState(null, "", location.pathname + location.search); }
  const proba = () => ses.get("mfs-proba");
  const isOpen = () => !!CFG && !!CFG.endpoint && (CFG.open === true || !!proba());
  const enabled = () => isOpen() || !!store.get(LS_PREVIEW, 0);
  const preview = () => !isOpen() && !!store.get(LS_PREVIEW, 0);

  // ---------- mi választható? (a szabályok párja: apps-script/Fizetes.gs) ----------
  const KINDS = ["locker", "home", "letter", "packeta", "pickup"];
  let ST = null;   // a szerver válasza: { open, test, pays }; null: még nem tudjuk, false: nem érhető el
  const feeIn = (v, c) => { if (!v || !KINDS.includes(v.kind)) return null; const f = c === "HU" ? v.fee : v.kind === "packeta" || v.kind === "letter" && !v.tracked ? (v.countries || {})[c] : null; return Number.isInteger(f) && f >= 0 ? f : null; };
  const land = () => form.country || "HU";
  const ships = (c = land()) => Object.entries(CFG.shipping || {}).filter(([, v]) => feeIn(v, c) != null).map(([k, v]) => [k, { ...v, fee: feeIn(v, c) }]);
  const lands = () => ["HU", ...Object.keys(CFG.countries || {}).filter(c => ships(c).length)];
  const landName = c => c === "HU" ? (hu() ? "Magyarország" : "Hungary") : ((CFG.countries || {})[c] || [c, c])[hu() ? 0 : 1];
  const letterRule = () => { const L = CFG.letter || {}; return Array.isArray(L.types) && L.max_pcs > 0 ? L : null; };
  const letterOk = ls => { const L = letterRule(); return !!L && ls.length > 0 && ls.every(l => L.types.includes(l.item && l.item.type)) && ls.reduce((s, l) => s + l.qty, 0) <= L.max_pcs; };
  const kindOf = k => (CFG.shipping?.[k] || {}).kind || "";
  const payFits = (p, kind) => p === "cod" ? land() === "HU" && (kind === "locker" || kind === "home") : p === "onsite" ? kind === "pickup" : true;
  const shipFee = (k, sub) => { const f = CFG.free_shipping_from; return land() === "HU" && Number.isInteger(f) && f > 0 && sub >= f ? 0 : feeIn(CFG.shipping?.[k], land()) || 0; };
  const post = b => fetch(CFG.endpoint, { method: "POST", body: JSON.stringify(b) }).then(r => r.json());   // text/plain: nincs CORS-előkérés
  async function askShop() {
    if (!isOpen()) { ST = { open: false, pays: { card: true, transfer: true, cod: Number.isInteger(CFG.cod_fee), onsite: true } }; return; }   // előnézet
    try { const r = await post({ type: "shop", proba: proba() || undefined }); ST = r.ok ? r : false; } catch (e) { ST = false; }
  }

  // ---------- termékbiztonság (GPSR, játékbiztonsági figyelmeztetés) ----------
  const maker = () => CFG && CFG.manufacturer || { name: "LEGO A/S", address: "Aastvej 1, 7190 Billund, Dánia", address_en: "Aastvej 1, 7190 Billund, Denmark", web: "www.lego.com/service" };
  const WARN_HU = "Figyelem! 3 éven aluli gyermekeknek nem adható. Apró alkatrészeket tartalmaz – fulladásveszély.";
  const WARN_EN = "Warning! Not suitable for children under 3 years. Contains small parts – choking hazard.";
  const safetyLine = () => {
    const m = maker();
    return hu()
      ? `<span class="safety"><b>⚠ 3 éven aluliaknak nem adható</b> – apró alkatrészek. Gyártó: ${esc(m.name)}, ${esc(m.address)}</span>`
      : `<span class="safety"><b>⚠ Not for children under 3</b> – small parts. Manufacturer: ${esc(m.name)}, ${esc(m.address_en || m.address)}</span>`;
  };
  const safetyBlock = () => {
    const m = maker();
    return `<div class="safety-box"><span class="age3" aria-hidden="true">0–3</span><div>
      <b>${hu() ? WARN_HU : WARN_EN}</b><br>
      ${hu() ? "Gyártó" : "Manufacturer"}: ${esc(m.name)}, ${esc(hu() ? m.address : (m.address_en || m.address))} · ${esc(m.web)}<br>
      ${hu() ? "Azonosító: a termék neve mellett feltüntetett LEGO cikkszám. Biztonsági információk és összeszerelési útmutató a termék csomagolásán és a gyártó weboldalán." : "Identification: the LEGO item number shown with each product. Safety information and building instructions are on the packaging and on the manufacturer's website."}
    </div></div>`;
  };

  // ---------- ajánlatok e-mailben (külön, önkéntes hozzájárulás minden e-mail mezőnél) ----------
  const MKT = {
    hu: ["Elsőként szeretném tudni, ha ritka figura, új szállítmány vagy akció érkezik – küldjetek róla e-mailt.",
         "Szólhattok e-mailben a kedvezményekről és a frissen érkezett szettekről.",
         "Kérem a nálatok elsőként elérhető ajánlatokat és akciókat e-mailben.",
         "Ha jó áron jön valami, írjatok – kérem az akciós ajánlatokat e-mailben."],
    en: ["Let me know first by e-mail when rare figures, new stock or deals arrive.",
         "You may e-mail me about discounts and newly arrived sets.",
         "Send me your early offers and deals by e-mail.",
         "If something good comes in at a great price, e-mail me about it."]
  };
  const mktPick = Math.floor(Math.random() * MKT.hu.length);
  const mktText = () => (hu() ? MKT.hu : MKT.en)[mktPick] + (hu() ? " Bármikor leiratkozhatok." : " I can unsubscribe at any time.");
  const mktBox = checked => `<label class="co-check mkt" data-mkt hidden><input type="checkbox" name="mkt"${checked ? " checked" : ""}>
    <span>${esc(mktText())} <a href="adatkezeles.html#celok" target="_blank">${hu() ? "Részletek" : "Details"}</a></span></label>`;
  const validEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || "").trim());
  // appears (with a short flash) as soon as a valid e-mail is typed
  function wireMkt(scope, emailInput) {
    const box = scope.querySelector("[data-mkt]"); if (!box || !emailInput) return;
    const upd = () => {
      if (validEmail(emailInput.value)) {
        if (box.hidden) { box.hidden = false; box.classList.remove("flash"); void box.offsetWidth; box.classList.add("flash"); }
      } else box.hidden = true;
    };
    emailInput.addEventListener("input", upd); upd();
  }

  // ---------- kosár ----------
  const cart = () => store.get(LS_CART, {});
  const saveCart = c => { store.set(LS_CART, c); badge(); };
  const lotsOf = no => LOTS.filter(l => l.no === no && !l.preorder && l.qty > 0 && l.price).sort((a, b) => a.price - b.price);
  const stockOf = no => lotsOf(no).reduce((s, l) => s + l.qty, 0);
  // cheapest lots first (one item number can be listed in several lots at different prices)
  function priceOf(no, qty) {
    let left = qty, sum = 0;
    for (const l of lotsOf(no)) { const n = Math.min(left, l.qty); sum += n * l.price; left -= n; if (!left) break; }
    return left ? null : sum;
  }
  const count = () => Object.values(cart()).reduce((s, n) => s + n, 0);
  function add(no, n = 1) {
    const c = cart(), max = LOTS.length ? stockOf(no) : 99, cur = c[no] || 0;
    if (cur + n > max) { toast(t("noMore")); return false; }
    c[no] = cur + n; saveCart(c); hold({ no, was: cur }); return true;
  }

  // ---------- félretétel: 20 perc, csak a webshopban; a szerver tartja nyilván (apps-script/Fizetes.gs, kosar_) ----------
  const LS_HOLD = "mfs-hold";
  let HOLD = { sid: "", until: 0, items: {}, ...store.get(LS_HOLD, {}) }, holdT = null, holdSeq = 0;
  if (!/^[\w-]{16,64}$/.test(HOLD.sid)) HOLD.sid = window.crypto?.randomUUID ? crypto.randomUUID() : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  const keepHold = () => store.set(LS_HOLD, HOLD);
  /** chg: amit épp most változtatott { no, was }: ha annyi nincs, visszaáll az előzőre. Hálózati hibánál a kosár akkor is működik. */
  function hold(chg) { if (!isOpen()) return Promise.resolve(); clearTimeout(holdT); return new Promise(ok => { holdT = setTimeout(() => sendHold(chg).then(ok), chg ? 150 : 0); }); }
  async function sendHold(chg) {
    const my = ++holdSeq, c = cart(); let r = null;
    try { r = await post({ type: "cart", sid: HOLD.sid, items: Object.entries(c).map(([no, qty]) => ({ no, qty })) }); } catch (e) {}
    if (my !== holdSeq || !r || !r.ok) return;
    HOLD.items = r.items; HOLD.until = r.until ? Date.now() + (r.until - r.now) : 0; keepHold();   // a szerver órája számít, nem a gépé
    if (chg && r.items[chg.no] === "nincs") { const k = cart(); if (chg.was) k[chg.no] = chg.was; else delete k[chg.no]; saveCart(k); toast(t(chg.was ? "noMore" : "justSold")); if (chg.was) sendHold(); }
    onCart() && step === "cart" && !payRef() && renderCart(); tick();
  }
  const onCart = () => document.body.dataset.page === "cart";
  const holdBar = () => {
    const ids = Object.keys(cart()); if (!isOpen() || !ids.length) return "";
    if (HOLD.until > Date.now()) return `<div class="co-hold" role="timer"><span aria-hidden="true">⏳</span><p>${t("holdOn")} <b id="holdClock"></b>${ids.some(no => HOLD.items[no] === "szabad") ? `<br><small>${t("holdPart")}</small>` : ""}</p></div>`;
    return HOLD.until ? `<div class="co-hold is-over" role="status"><span aria-hidden="true">⌛</span><p>${t("holdOver")}</p><button type="button" class="btn btn--line" id="holdAgain">${t("holdAgain")}</button></div>` : "";
  };
  let live = false;
  function tick() {
    const el = document.getElementById("holdClock"), left = Math.max(0, HOLD.until - Date.now());
    if (el) el.textContent = `${Math.floor(left / 6e4)}:${String(Math.floor(left / 1e3) % 60).padStart(2, "0")}`;
    const was = live; live = left > 0;   // előbb a jel, mert a kirajzolás is meghívja ezt
    if (was && !live && onCart() && step === "cart" && !payRef()) renderCart();
  }
  setInterval(tick, 1000);
  function setQty(no, n) {
    const c = cart();
    const was = c[no] || 0; if (n > was && n > stockOf(no)) return toast(t("noMore"));
    if (n <= 0) delete c[no]; else c[no] = n;
    saveCart(c); hold(n > was ? { no, was } : null);
  }

  function badge() {
    if (!enabled()) return;
    const top = document.querySelector(".top__in");
    if (!top) return;
    let a = document.getElementById("cartBtn");
    if (!a) {
      a = document.createElement("a"); a.id = "cartBtn"; a.className = "cart-btn"; a.href = "kosar.html";
      const lb = document.getElementById("langBtn"); top.insertBefore(a, lb || null);
    }
    if (isOpen() && !document.getElementById("footAcc")) { const o = document.querySelector('.foot a[data-i18n="foot.order"]'); if (o) { const f = document.createElement("a"); f.id = "footAcc"; f.href = "fiok.html"; o.after(" · ", f); } }
    const fa = document.getElementById("footAcc"); if (fa) fa.textContent = hu() ? "Fiókom" : "My account";
    const n = count();
    a.innerHTML = `<span class="cart-btn__ic" aria-hidden="true"></span><span class="cart-btn__t">${hu() ? "Kosár" : "Cart"}</span>${n ? `<b>${n}</b>` : ""}`;
    a.setAttribute("aria-label", (hu() ? "Kosár" : "Cart") + (n ? ` (${n})` : ""));
  }

  let toastT;
  function toast(html, link) {
    let el = document.getElementById("shopToast");
    if (!el) { el = document.createElement("div"); el.id = "shopToast"; el.className = "shop-toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.innerHTML = html + (link ? ` <a href="kosar.html">${hu() ? "Kosárhoz →" : "View cart →"}</a>` : "");
    el.classList.add("is-on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("is-on"), 3200);
  }

  // "add to cart" animation: the product's picture flies up into the cart button, which then bumps
  function flyToCart(from) {
    const card = from.closest(".item, .pd-fig, .pd-setonly, .pd, .co-line, .ord-row") || document;
    let src = card.querySelector(".pd-media img, .figstand__fig, .item__img img:not(.figstand__plate), .item__img canvas, img:not(.figstand__plate)") || null;
    const box = !src && card.querySelector(".box3d[style]");   // 3D set box: its front face is a CSS background
    if (box) {
      const m = /url\(['"]?([^'")]+)/.exec(box.style.getPropertyValue("--front"));
      if (m) { src = new Image(); src.src = m[1]; src.getBoundingClientRect = () => box.getBoundingClientRect(); }
    }
    const cart = document.getElementById("cartBtn");
    if (!src || !cart || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = src.getBoundingClientRect(), c = cart.getBoundingClientRect();
    if (!r.width || !r.height) return;
    let ghost;
    if (src.tagName === "CANVAS") { ghost = document.createElement("img"); try { ghost.src = src.toDataURL(); } catch (e) { return; } }
    else { ghost = src.cloneNode(); ghost.removeAttribute("id"); ghost.removeAttribute("loading"); }
    const size = Math.min(160, Math.max(r.width, r.height));
    const x0 = r.left + r.width / 2 - size / 2, y0 = r.top + r.height / 2 - size / 2;
    Object.assign(ghost.style, { position: "fixed", left: x0 + "px", top: y0 + "px", width: size + "px", height: size + "px",
      objectFit: "contain", zIndex: 9999, pointerEvents: "none", borderRadius: "12px", margin: 0, maxWidth: "none",
      filter: "drop-shadow(0 8px 16px rgba(0,0,0,.25))", willChange: "transform, opacity" });
    document.body.appendChild(ghost);
    const dx = c.left + c.width / 2 - (x0 + size / 2), dy = c.top + c.height / 2 - (y0 + size / 2);
    const anim = ghost.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 60}px) scale(.75)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${dx}px, ${dy}px) scale(.12)`, opacity: 0.6 }
    ], { duration: 750, easing: "cubic-bezier(.45,.05,.4,1)" });
    anim.onfinish = () => {
      ghost.remove();
      cart.animate([{ transform: "scale(1)" }, { transform: "scale(1.22)" }, { transform: "scale(.94)" }, { transform: "scale(1)" }], { duration: 420, easing: "ease-out" });
    };
  }

  // card hook (app.js): in-stock cards add to the cart when the shop is on
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-add]");
    if (!a || !enabled()) return;
    e.preventDefault();
    const name = a.dataset.name || a.dataset.add;
    const qEl = a.dataset.qtyFrom && document.querySelector(a.dataset.qtyFrom);
    const n = Math.max(1, parseInt(qEl && qEl.value, 10) || 1);
    if (add(a.dataset.add, n)) flyToCart(a), toast(`<b>${n > 1 ? n + " × " : ""}${esc(name)}</b> ${hu() ? "a kosárba került." : "added to cart."}`, true);
  });

  // ---------- pénztár (kosar.html) ----------
  const T = {
    hu: {
      holdOn: "Félretettük neked a kosarad tartalmát. Hátralévő idő:", holdPart: "Van, amit nem tudtunk félretenni. Megrendelheted, de más is megveheti előtted.", holdOver: "Lejárt a 20 perc, ezért a termékek újra szabadok. A kosaradban maradtak, de más is megveheti őket.", holdAgain: "Újra félreteszem",
      noMore: "Ennyi most nincs belőle. Ha több kell, kérj előrendelést a termék oldalán.", justSold: "Ezt épp most vették meg, ezért nem került a kosárba.",
      country: "Hova szállítsuk?", point: "Packeta-átvevőpont neve és címe", pointPh: "Például: Packeta Z-BOX, város, utca", badTel: "Adj meg egy telefonszámot, országkóddal együtt.", acc: "Van már fiókod?", accIn: "Belépek, és kitöltöm", accNew: "Készíts fiókot egy lépésben", 
      empty: "A kosarad üres.", browse: "Kínálat böngészése", cart: "Kosár", qty: "Mennyiség", remove: "Törlés",
      free: "ingyenes", sub: "Részösszeg", ship: "Szállítás", cod: "Utánvét díja", total: "Fizetendő összesen", gross: "Ez a teljes ár. Az eladó alanyi adómentes, áfát nem számít fel.",
      data: "Adataid", name: "Teljes név", email: "E-mail cím", phone: "Telefonszám", shipT: "Szállítási mód", apt: "Foxpost csomagautomata",
      aptPh: "Kezdd el írni a település, utca vagy automata nevét…", bill: "Számlázási adatok", zip: "Irányítószám", city: "Település",
      addr: "Utca, házszám", company: "Cégnév (ha cégre kéred a számlát)", tax: "Adószám (cégnél)", note: "Megjegyzés (nem kötelező)",
      payH: "Fizetési mód", next: "Tovább az összesítőhöz",
      review: "Rendelés összesítése", reviewLead: "Kérjük, ellenőrizd az adatokat a megrendelés előtt. Ha valamit javítanál, lépj vissza.",
      back: "← Vissza, módosítom", items: "Termékek", deliv: "Szállítás", payT: "Fizetés", buyer: "Vevő", billT: "Számlázás",
      withdraw: "Elállási jog: fogyasztóként a termék átvételétől számított 14 napon belül indoklás nélkül elállhatsz a vásárlástól. A visszaküldés költségét te viseled. Az <a href=\"elallas.html\" target=\"_blank\">Elállás a szerződéstől</a> oldalon is megteheted. Részletek és nyilatkozatminta az ÁSZF 8. pontjában.",
      guar: "Az Ön jogszabályi szavatossági jogai",
      payInfo: { card: () => "A megrendelés után a Stripe biztonságos fizetőoldala nyílik meg. A kártyaadataid hozzánk nem jutnak el.",
        transfer: () => `A számlaszámot és a közleményt e-mailben küldjük. ${CFG.transfer_workdays || 3} munkanapod van utalni, addig félretesszük neked a termékeket. A jóváírás után adjuk fel őket.`,
        cod: k => (k === "home" ? "A Foxpost futáránál fizetsz." : "A Foxpost-automatánál bankkártyával fizetsz.") + " Törzsvásárlóknak: ha már volt nálunk kifizetett és átvett rendelésed ezzel az e-mail-címmel és telefonszámmal. Ha nem volt, a visszaigazoló e-mailben átutalást kérünk helyette.",
        onsite: () => "Személyes átvételkor készpénzzel vagy kártyával fizetsz." },
      shipInfo: { pickup: () => CFG.pickup_address ? `${CFG.pickup_address}, előre egyeztetett időpontban. Ez csak átvételi pont. A díj kezelési költség.` : "Előre egyeztetett időpontban. A pontos címet a visszaigazolásban küldjük.",
        tracked: () => "A postás a postaládádba teszi, és rögzíti a kézbesítést. Ha elvész, a Posta csak átalányt térít. A vevői jogaid velünk szemben ettől nem változnak.",
        untracked: () => "Nincs csomagszáma, ezért nem követhető, és ha elvész, a Posta nem fizet kártérítést. A vevői jogaid velünk szemben ettől nem változnak." },
      letterNo: n => `Levélben csak minifigura küldhető, legfeljebb ${n} darab.`,
      dAddr: "Szállítási cím", same: "A számlázási cím ugyanez", badZip: "Hibás irányítószám.", badPhone: "A Foxposthoz magyar mobilszám kell, például +36 20 123 4567.",
      down: "A pénztár most nem érhető el. Próbáld újra, vagy írj nekünk Messengeren.", retry: "Újra", noPay: "Ehhez most nincs elérhető fizetési mód. Válassz másik szállítást.",
      test: "Teszt mód: ez próbarendelés, valódi vásárlás nem történik.",
      pay: { wait: "Ellenőrizzük a fizetést…", waitD: "Ez néhány másodperc.", okT: "Köszönjük, megérkezett a fizetés!", okD: "A rendelésed a miénk, kezdjük összekészíteni. A részleteket e-mailben elküldtük.",
        openT: "Még nem fizettél", openD: "A termékeket félretettük neked. Eddig fizethetsz:", go: "Tovább a fizetéshez", offT: "Ez a rendelés már nem él", offD: "A fizetés nem érkezett meg időben, ezért a termékeket visszatettük a kínálatba. Ha még kéred őket, rendeld meg újra.",
        badT: "Megnézzük a fizetésedet", badD: "A fizetés körül valami nem stimmel. Már értesültünk róla, és e-mailben jelentkezünk. Ne fizess újra.", noneT: "Ezt a rendelést nem találjuk", noneD: "Nyisd meg újra a hivatkozást a visszaigazoló e-mailből.", errT: "Most nem tudjuk ellenőrizni", errD: "Nézd meg az internetkapcsolatot, és próbáld újra. Ha már fizettél, ne fizess újra.", otherT: "Megvan a rendelésed", otherD: "A fizetés részletei a visszaigazoló e-mailben vannak.", no: "Rendelésszám:", track: "Hol tart a rendelésem?" },
      acceptAszf: 'Elolvastam és elfogadom az <a href="aszf.html" target="_blank">Általános Szerződési Feltételeket</a>.',
      acceptPriv: 'Elolvastam az <a href="adatkezeles.html" target="_blank">adatkezelési tájékoztatót</a>, és tudomásul veszem, hogy a rendeléshez szükséges adataimat kezelitek.',
      order: "Megrendelés fizetési kötelezettséggel", sending: "Küldés…",
      after: "A megrendelés elküldése után e-mailben azonnal visszaigazoljuk a beérkezését, mellékelve az ÁSZF-et. A szerződés a 48 órán belül küldött elfogadó visszaigazolással jön létre.",
      okT: "Köszönjük a rendelést!", okL: "A rendelésed beérkezett. Rendelésszám:", okMail: "A visszaigazolást elküldtük a megadott e-mail címre (nézd meg a Spam mappát is).",
      previewT: "Előnézet – a webshop hamarosan indul", previewL: "Ez csak előnézet: a rendelés nem lett elküldve, adat nem került sehová.",
      notOpen: "A webshop hamarosan indul. Addig Messengeren tudsz rendelni.",
      err: "A rendelést nem sikerült elküldeni. Próbáld újra, vagy írj nekünk Messengeren.", req: "Kérjük, töltsd ki a kötelező mezőket.",
      aptReq: "Válassz Foxpost-automatát a listából.", stock: "Időközben változott a készlet, ezért a kosarat frissítettük.",
      safety: "Termékbiztonsági információ", gone: "már nem kapható", sameBill: "A számla a fenti névre szóljon"
    },
    en: {
      holdOn: "We have set these items aside for you. Time left:", holdPart: "We could not set everything aside. You can still order it, but someone else may buy it first.", holdOver: "The 20 minutes are over, so the items are free again. They are still in your cart, but someone else may buy them.", holdAgain: "Set aside again",
      noMore: "We do not have that many right now. If you need more, pre-order on the product page.", justSold: "Someone has just bought this, so it was not added.",
      country: "Where should we send it?", point: "Packeta pick-up point (name and address)", pointPh: "For example: Packeta Z-BOX, town, street", badTel: "Please enter a phone number with the country code.", acc: "Already have an account?", accIn: "Sign in and fill the form", accNew: "Create an account in one step", 
      empty: "Your cart is empty.", browse: "Browse products", cart: "Cart", qty: "Quantity", remove: "Remove",
      free: "free", sub: "Subtotal", ship: "Shipping", cod: "Cash on delivery fee", total: "Total to pay", gross: "This is the full price. The seller is VAT-exempt and charges no VAT.",
      data: "Your details", name: "Full name", email: "E-mail", phone: "Phone", shipT: "Delivery", apt: "Foxpost parcel locker",
      aptPh: "Start typing a town, street or locker name…", bill: "Billing details", zip: "Postcode", city: "Town",
      addr: "Street address", company: "Company name (for a company invoice)", tax: "Tax number (companies)", note: "Note (optional)",
      payH: "Payment", next: "Continue to summary",
      review: "Order summary", reviewLead: "Please check your details before placing the order. Go back to change anything.",
      back: "← Back to edit", items: "Items", deliv: "Delivery", payT: "Payment", buyer: "Buyer", billT: "Billing",
      withdraw: "Right of withdrawal: as a consumer you may withdraw within 14 days of receiving the goods without giving a reason. You bear the cost of returning the goods. You can do it on the <a href=\"elallas.html\" target=\"_blank\">withdrawal page</a>. Details and a model form are in section 8 of our Terms.",
      guar: "Your statutory legal guarantee rights",
      payInfo: { card: () => "After you place the order, Stripe's secure payment page opens. Your card details never reach us.",
        transfer: () => `We e-mail you our bank account and the payment reference. You have ${CFG.transfer_workdays || 3} working days to pay, and we keep the items for you until then. We ship once the payment arrives.`,
        cod: k => (k === "home" ? "You pay the Foxpost courier." : "You pay by card at the Foxpost locker.") + " For regular customers: if you already have a paid and delivered order with this e-mail address and phone number. If not, our confirmation e-mail asks for a bank transfer instead.",
        onsite: () => "Pay in cash or by card when you pick up." },
      shipInfo: { pickup: () => CFG.pickup_address ? `${CFG.pickup_address}, by appointment. This is a pick-up point only. The fee covers handling.` : "By appointment. We send the exact address in the confirmation.",
        tracked: () => "Delivered to your letterbox, and the delivery is recorded. If it is lost, Magyar Posta only pays a flat compensation. Your rights towards us as a buyer do not change.",
        untracked: () => "It has no tracking number, and Magyar Posta pays no compensation if it is lost. Your rights towards us as a buyer do not change." },
      letterNo: n => `Only minifigures can be sent as a letter, up to ${n} pieces.`,
      dAddr: "Delivery address", same: "Billing address is the same", badZip: "Invalid postcode.", badPhone: "Foxpost needs a Hungarian mobile number, e.g. +36 20 123 4567.",
      down: "The checkout is not available right now. Please try again or message us on Messenger.", retry: "Try again", noPay: "No payment method is available for this delivery right now. Please choose another one.",
      test: "Test mode: this is a trial order, nothing is really sold.",
      pay: { wait: "Checking your payment…", waitD: "This takes a few seconds.", okT: "Thank you, your payment has arrived!", okD: "We are starting to prepare your order. We've e-mailed you the details.",
        openT: "You haven't paid yet", openD: "We are keeping the items for you. You can pay until:", go: "Continue to payment", offT: "This order is no longer active", offD: "The payment did not arrive in time, so the items are back on sale. If you still want them, please order again.",
        badT: "We are checking your payment", badD: "Something does not add up with this payment. We have been notified and will e-mail you. Please do not pay again.", noneT: "We can't find this order", noneD: "Please open the link from your confirmation e-mail again.", errT: "We can't check it right now", errD: "Check your internet connection and try again. If you have already paid, do not pay again.", otherT: "We have your order", otherD: "The payment details are in the confirmation e-mail.", no: "Order number:", track: "Where is my order?" },
      acceptAszf: 'I have read and accept the <a href="aszf.html" target="_blank">Terms and Conditions</a> (in Hungarian).',
      acceptPriv: 'I have read the <a href="adatkezeles.html" target="_blank">privacy notice</a> (in Hungarian) and understand that you process my data to fulfil the order.',
      order: "Place order with obligation to pay", sending: "Sending…",
      after: "Once you place the order we immediately confirm receipt by e-mail, with our Terms attached. The contract is formed by our acceptance sent within 48 hours.",
      okT: "Thank you for your order!", okL: "Your order has been received. Order number:", okMail: "We've sent the confirmation to your e-mail (check your spam folder too).",
      previewT: "Preview – the webshop opens soon", previewL: "This is a preview only: the order was not sent and no data went anywhere.",
      notOpen: "Our webshop opens soon. Until then you can order on Messenger.",
      err: "We couldn't send your order. Please try again or message us on Messenger.", req: "Please fill in the required fields.",
      aptReq: "Please choose a Foxpost locker from the list.", stock: "Stock changed in the meantime, so we updated your cart.",
      safety: "Product safety information", gone: "no longer available", sameBill: "Invoice in the name above"
    }
  };
  const t = k => (hu() ? T.hu : T.en)[k];
  const lbl = o => o && (hu() ? o.label_hu : (o.label_en || o.label_hu));

  // Foxpost automaták (nyilvános lista)
  let APM = null;
  const nrm = x => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const apms = () => APM ||= fetch("https://cdn.foxpost.hu/foxplus.json").then(r => r.json()).then(l => l
    .filter(a => a.operator_id || a.place_id)
    .map(a => ({ id: String(a.operator_id || a.place_id), name: String(a.name || "").replace(/^FOXPOST\s*/i, ""), addr: a.address || [a.zip, a.city, a.street].filter(Boolean).join(" "),
      h: nrm([a.name, a.zip, a.city, a.street, a.address].join(" ")) }))).catch(e => { APM = null; throw e; });

  function lines() {
    const c = cart(), out = [];
    for (const [no, qty] of Object.entries(c)) {
      const any = LOTS.find(l => l.no === no);
      const stock = stockOf(no), q = Math.min(qty, stock);
      out.push({ no, qty: q, want: qty, item: any, price: q ? priceOf(no, q) : null, unit: lotsOf(no)[0]?.price, gone: !stock });
    }
    return out;
  }
  function totals(f) {
    const ls = lines().filter(l => l.qty), sub = ls.reduce((s, l) => s + l.price, 0), ship = shipFee(f.ship, sub), cod = f.pay === "cod" ? CFG.cod_fee || 0 : 0;
    return { ls, sub, ship, cod, total: sub + ship + cod };
  }

  let form = store.get(LS_FORM, { ship: "foxpost", pay: "card", sameBill: true });
  let step = "cart";
  const saveForm = () => { const { mkt, ...keep } = form; store.set(LS_FORM, keep); };

  const payOptions = () => ["card", "transfer", "cod", "onsite"].filter(p => ST && ST.pays[p] && CFG.payment?.[p] && payFits(p, kindOf(form.ship)));
  const payInfo = () => (t("payInfo")[form.pay] || (() => ""))(kindOf(form.ship));
  const shipInfo = v => { const I = t("shipInfo"); return v.kind === "pickup" ? I.pickup() : v.kind === "letter" ? (v.tracked ? I.tracked() : I.untracked()) : ""; };
  const needsAddr = () => ["home", "letter", "packeta"].includes(kindOf(form.ship));
  const mobile = v => { let d = String(v || "").replace(/[^\d+]/g, ""); if (d.startsWith("+36")) d = d.slice(1); else if (d.startsWith("06")) d = "36" + d.slice(2); return /^36(20|30|31|70|50|51)\d{7}$/.test(d); };

  function renderCart() {
    const root = document.getElementById("checkout");
    if (!root || !CFG) return;
    if (!enabled()) {
      root.innerHTML = `<div class="co-card"><p>${t("notOpen")}</p><p><a class="btn btn--gold" href="https://m.me/100091130775442" target="_blank" rel="noopener">Messenger</a> <a class="btn btn--line" href="szettek.html">${t("browse")}</a></p></div>`;
      return;
    }
    if (step === "done") return;
    if (ST === null) { root.innerHTML = `<div class="co-card co-empty"><p class="co-muted">…</p></div>`; return; }
    if (ST === false) { root.innerHTML = `<div class="co-card co-empty"><p>${t("down")}</p><p><button type="button" class="btn btn--gold" id="coRetry">${t("retry")}</button> <a class="btn btn--line" href="https://m.me/100091130775442" target="_blank" rel="noopener">Messenger</a></p></div>`;
      document.getElementById("coRetry").onclick = async () => { ST = null; renderCart(); await askShop(); renderCart(); }; return; }
    if (isOpen() && !ST.open) { root.innerHTML = `<div class="co-card co-empty"><p>${t("notOpen")}</p><a class="btn btn--gold" href="https://m.me/100091130775442" target="_blank" rel="noopener">Messenger</a></div>`; return; }
    if (!lands().includes(land())) form.country = "HU";
    const ls = lines(), okShip = k => ships().some(([x]) => x === k) && (kindOf(k) !== "letter" || letterOk(ls.filter(l => l.qty)));
    if (!okShip(form.ship)) { form.ship = (ships().find(([k]) => okShip(k)) || [""])[0]; if (step === "review") step = "cart"; }
    if (!payOptions().includes(form.pay)) { form.pay = payOptions()[0] || ""; if (step === "review") step = "cart"; }
    const banner = preview() ? `<div class="co-preview">${esc(t("previewT"))}</div>` : ST.test ? `<div class="co-preview">${esc(t("test"))}</div>` : "";
    if (!ls.length) {
      root.innerHTML = banner + `<div class="co-card co-empty"><p>${t("empty")}</p><a class="btn btn--gold" href="szettek.html">${t("browse")}</a></div>`;
      return;
    }
    const tt = totals(form);
    const itemRows = ls.map(l => {
      const i = l.item || { no: l.no, name: l.no, type: "" };
      const href = l.item ? `termek.html?no=${encodeURIComponent(i.no)}` : "";   // back to the product page
      const lk = (inner, cls) => href ? `<a class="${cls}" href="${esc(href)}">${inner}</a>` : inner;
      return `<li class="co-line${l.gone ? " is-gone" : ""}">
        ${lk(`<img src="${esc(i.img || "")}" alt="" loading="lazy">`, "co-line__img")}
        <div class="co-line__t"><span class="item__no">${esc(shortNo(i))}</span>${lk(`<b>${esc(i.name)}</b>`, "co-line__name")}
          ${l.gone ? `<span class="co-warn">${t("gone")}</span>` : `<span class="co-muted">${ft(l.unit)} / ${hu() ? "db" : "pc"}</span>`}</div>
        ${step === "cart" ? `<div class="co-qty"><button type="button" data-q="${esc(l.no)}" data-d="-1" aria-label="−">−</button><span>${l.qty}</span><button type="button" data-q="${esc(l.no)}" data-d="1" aria-label="+">+</button></div>
        <button type="button" class="co-rm" data-rm="${esc(l.no)}">${t("remove")}</button>` : `<span class="co-muted">${l.qty} ${hu() ? "db" : "pcs"}</span>`}
        <b class="co-line__p">${l.price != null ? ft(l.price) : "–"}</b></li>`;
    }).join("");
    const sum = `<dl class="co-sum">
        <dt>${t("sub")}</dt><dd>${ft(tt.sub)}</dd>
        <dt>${t("ship")} – ${esc(lbl(CFG.shipping?.[form.ship]) || "")}</dt><dd>${tt.ship ? ft(tt.ship) : t("free")}</dd>
        ${tt.cod ? `<dt>${t("cod")}</dt><dd>${ft(tt.cod)}</dd>` : ""}
        <dt class="co-total">${t("total")}</dt><dd class="co-total">${ft(tt.total)}${eur(tt.total) ? `<small class="eur">${eur(tt.total)}</small>` : ""}</dd></dl>
      <p class="co-muted co-small">${t("gross")}${eurNote() ? " " + esc(eurNote()) : ""}</p>`;

    if (step === "cart") {
      const ship = ships().map(([k, v]) => { const ok = okShip(k), fee = shipFee(k, tt.sub), info = ok ? shipInfo(v) : t("letterNo")(letterRule() ? letterRule().max_pcs : 0);
        return `<label class="co-opt${ok ? "" : " is-off"}"><input type="radio" name="ship" value="${esc(k)}"${form.ship === k ? " checked" : ""}${ok ? "" : " disabled"}> <span>${esc(lbl(v))}${info ? `<small>${esc(info)}</small>` : ""}</span> <b>${fee ? ft(fee) : t("free")}</b></label>`; }).join("");
      const pay = payOptions().map(p => `<label class="co-opt"><input type="radio" name="pay" value="${p}"${form.pay === p ? " checked" : ""}> <span>${esc(lbl(CFG.payment[p]))}</span></label>`).join("");
      const ll = lands(), landSel = ll.length > 1 ? `<label class="co-f co-wide">${t("country")}<select class="field" name="country">${ll.map(c => `<option value="${esc(c)}"${c === land() ? " selected" : ""}>${esc(landName(c))}</option>`).join("")}</select></label>` : "";
      root.innerHTML = banner + holdBar() + `
      <div class="co-grid">
        <div class="co-main">
          <section class="co-card"><h2>${t("cart")}</h2><ul class="co-lines">${itemRows}</ul></section>
          <form class="co-card co-form" id="coForm" novalidate>
            <h2>${t("data")}</h2>
            ${isOpen() ? `<p class="co-acc">${t("acc")} <a href="fiok.html?vissza=kosar">${t("accIn")}</a></p>` : ""}
            <div class="co-fields">
              <label class="co-f co-wide">${t("name")} *<input class="field" name="name" autocomplete="name" required value="${esc(form.name)}"></label>
              <label class="co-f">${t("email")} *<input class="field" name="email" type="email" autocomplete="email" required value="${esc(form.email)}"></label>
              <label class="co-f">${t("phone")} *<input class="field" name="phone" type="tel" autocomplete="tel" required value="${esc(form.phone)}" placeholder="+36 …"></label>
              <div class="co-wide">${mktBox(form.mkt)}</div>
            </div>
            <h3>${t("shipT")}</h3>${landSel}${ship}
            <div class="co-apt"${kindOf(form.ship) === "locker" ? "" : " hidden"}>
              <label class="co-f co-wide">${t("apt")} *<input class="field" id="aptIn" autocomplete="off" placeholder="${esc(t("aptPh"))}" value="${esc(form.aptName || "")}"></label>
              <ul class="co-apts" id="aptList" hidden></ul>
            </div>
            ${kindOf(form.ship) === "packeta" ? `<div class="co-apt"><label class="co-f co-wide">${t("point")} *<input class="field" name="point" required maxlength="200" placeholder="${esc(t("pointPh"))}" value="${esc(form.point)}"></label></div>` : ""}
            ${needsAddr() ? `<h3>${t("dAddr")}</h3><div class="co-fields">
              <label class="co-f">${t("zip")} *<input class="field" name="dzip" autocomplete="shipping postal-code" required maxlength="10" value="${esc(form.dzip)}"${land() === "HU" ? ` inputmode="numeric"` : ""}></label>
              <label class="co-f">${t("city")} *<input class="field" name="dcity" autocomplete="shipping address-level2" required maxlength="50" value="${esc(form.dcity)}"></label>
              <label class="co-f co-wide">${t("addr")} *<input class="field" name="daddr" autocomplete="shipping street-address" required maxlength="150" value="${esc(form.daddr)}"></label></div>` : ""}
            <h3>${t("bill")}</h3>
            ${needsAddr() ? `<label class="co-check"><input type="checkbox" name="sameBill"${form.sameBill ? " checked" : ""}> <span>${t("same")}</span></label>` : ""}
            <div class="co-fields"${needsAddr() && form.sameBill ? " hidden" : ""}>
              <label class="co-f">${t("zip")} *<input class="field" name="zip" autocomplete="postal-code" required value="${esc(form.zip)}" inputmode="numeric"></label>
              <label class="co-f">${t("city")} *<input class="field" name="city" autocomplete="address-level2" required value="${esc(form.city)}"></label>
              <label class="co-f co-wide">${t("addr")} *<input class="field" name="addr" autocomplete="street-address" required value="${esc(form.addr)}"></label>
            </div><div class="co-fields co-fields--next">
              <label class="co-f">${t("company")}<input class="field" name="company" autocomplete="organization" value="${esc(form.company)}"></label>
              <label class="co-f">${t("tax")}<input class="field" name="tax" value="${esc(form.tax)}"></label>
            </div>
            <h3>${t("payH")}</h3>${pay || `<p class="co-err">${t("noPay")}</p>`}
            <p class="co-muted co-small">${esc(payInfo())}</p>
            <label class="co-f co-wide">${t("note")}<textarea class="field" name="note" rows="2" maxlength="500">${esc(form.note)}</textarea></label>
            <input type="text" name="website" class="co-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
            <p class="co-err" id="coErr" hidden></p>
          </form>
        </div>
        <aside class="co-card co-side">${sum}<button type="button" class="btn btn--gold co-next" id="coNext"${form.pay ? "" : " disabled"}>${t("next")}</button></aside>
      </div>`;
      wireCart();
      return;
    }

    // step === "review": a jogszabály szerinti összesítő a megrendelés előtt
    const f = form, sm = CFG.shipping[f.ship], b = bill(), si = shipInfo(sm);
    const apt = sm.kind === "locker" ? `<br>${esc(f.aptName)}` : needsAddr() ? `${sm.kind === "packeta" ? "<br>" + esc(f.point) : ""}<br>${land() === "HU" ? "" : esc(landName(land())) + ", "}${esc(f.dzip)} ${esc(f.dcity)}, ${esc(f.daddr)}` : "";
    root.innerHTML = banner + `
      <div class="co-grid">
        <div class="co-main">
          <section class="co-card"><h2>${t("review")}</h2><p class="co-muted">${t("reviewLead")}</p>
            <h3>${t("items")}</h3><ul class="co-lines">${itemRows}</ul>
            <div class="co-review">
              <div><h3>${t("buyer")}</h3><p>${esc(f.name)}<br>${esc(f.email)}<br>${esc(f.phone)}</p></div>
              <div><h3>${t("deliv")}</h3><p>${esc(lbl(sm))}${apt}${si ? `<br><span class="co-muted co-small">${esc(si)}</span>` : ""}</p></div>
              <div><h3>${t("billT")}</h3><p>${f.company ? esc(f.company) + "<br>" : ""}${esc(b.zip)} ${esc(b.city)}, ${esc(b.addr)}${f.tax ? "<br>" + esc(f.tax) : ""}</p></div>
              <div><h3>${t("payT")}</h3><p>${esc(lbl(CFG.payment[f.pay]))}<br><span class="co-muted co-small">${esc(payInfo())}</span></p></div>
            </div>
            ${f.note ? `<p><b>${t("note").replace(/ \(.*\)/, "")}:</b> ${esc(f.note)}</p>` : ""}
            ${f.mkt ? `<p class="co-muted co-small">✓ ${hu() ? "Ajánlatokat is kérsz e-mailben." : "You also asked for offers by e-mail."}</p>` : ""}
            <p class="co-legal">${t("withdraw")}</p>
            <p class="co-safety">${safetyLine()}</p>
          </section>
        </div>
        <aside class="co-card co-side">${sum}
          <label class="co-check"><input type="checkbox" id="accAszf"> <span>${t("acceptAszf")}</span></label>
          <label class="co-check"><input type="checkbox" id="accPriv"> <span>${t("acceptPriv")}</span></label>
          <p class="pd-law"><a href="szavatossag.html" target="_blank">${t("guar")}</a></p>
          <button type="button" class="btn btn--gold co-order" id="coOrder" disabled>${t("order")}</button>
          <p class="co-muted co-small">${t("after")}</p>
          <p class="co-err" id="coErr" hidden></p>
          <button type="button" class="co-back" id="coBack">${t("back")}</button>
        </aside>
      </div>`;
    const acc = () => { document.getElementById("coOrder").disabled = !(document.getElementById("accAszf").checked && document.getElementById("accPriv").checked); };
    document.getElementById("accAszf").onchange = acc; document.getElementById("accPriv").onchange = acc;
    document.getElementById("coBack").onclick = () => { step = "cart"; renderCart(); scrollTo(0, 0); };
    document.getElementById("coOrder").onclick = submit;
  }

  // a számlázási cím; ha ugyanaz, mint a szállítási, akkor az
  const bill = () => needsAddr() && form.sameBill ? { zip: form.dzip, city: form.dcity, addr: form.daddr } : { zip: form.zip, city: form.city, addr: form.addr };
  function wireCart() {
    const root = document.getElementById("checkout");
    const ha = document.getElementById("holdAgain"); if (ha) ha.onclick = () => { ha.disabled = true; hold(); }; tick();
    root.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { const no = b.dataset.q; setQty(no, (cart()[no] || 0) + +b.dataset.d); renderCart(); });
    root.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { setQty(b.dataset.rm, 0); renderCart(); });
    const fm = document.getElementById("coForm");
    wireMkt(fm, fm.querySelector("[name=email]"));
    fm.addEventListener("input", e => {
      const el = e.target; if (!el.name || el.name === "website") return;
      form[el.name] = el.type === "checkbox" ? el.checked : el.value; saveForm();
    });
    fm.addEventListener("change", e => {
      const el = e.target;
      if (el.name === "sameBill" || el.name === "country") renderCart();
      if (el.name === "ship" || el.name === "pay") { form[el.name] = el.value; saveForm(); renderCart(); const r = document.querySelector(`#coForm [name="${el.name}"]:checked`); if (r) r.focus({ preventScroll: true }); }
    });
    // automata-kereső
    const inp = document.getElementById("aptIn"), list = document.getElementById("aptList");
    if (inp) {
      let tm;
      inp.addEventListener("input", () => {
        form.aptId = ""; form.aptName = inp.value; saveForm();
        clearTimeout(tm); tm = setTimeout(async () => {
          const q = nrm(inp.value); if (q.length < 2) { list.hidden = true; return; }
          try {
            const words = q.split(" "), hits = (await apms()).filter(a => words.every(w => a.h.includes(w))).slice(0, 8);
            list.innerHTML = hits.map(a => `<li><button type="button" data-apt="${esc(a.id)}" data-nm="${esc(a.name + " – " + a.addr)}"><b>${esc(a.name)}</b><span>${esc(a.addr)}</span></button></li>`).join("") || `<li class="co-muted">${hu() ? "Nincs találat" : "No match"}</li>`;
            list.hidden = false;
          } catch (e) { list.innerHTML = `<li class="co-muted">${hu() ? "Az automatalista most nem érhető el; írd be az automata nevét." : "Locker list unavailable; type the locker name."}</li>`; list.hidden = false; }
        }, 150);
      });
      list.addEventListener("click", e => {
        const b = e.target.closest("[data-apt]"); if (!b) return;
        form.aptId = b.dataset.apt; form.aptName = b.dataset.nm; inp.value = b.dataset.nm; list.hidden = true; saveForm();
      });
    }
    document.getElementById("coNext").onclick = () => {
      const err = document.getElementById("coErr");
      const bad = [...fm.querySelectorAll("[required]")].filter(el => el.closest("[hidden]") ? false : !el.value.trim() || (el.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(el.value.trim())));
      fm.querySelectorAll(".field").forEach(el => el.classList.toggle("is-bad", bad.includes(el)));
      if (bad.length) { err.textContent = t("req"); err.hidden = false; bad[0].focus(); return; }
      const say = (n, m) => { const el = fm.querySelector(`[name="${n}"]`); err.textContent = m; err.hidden = false; el.classList.add("is-bad"); el.focus(); };
      if (["locker", "home"].includes(kindOf(form.ship)) && !mobile(form.phone)) return say("phone", t("badPhone"));
      if (String(form.phone).replace(/\D/g, "").length < 8) return say("phone", t("badTel"));
      if (needsAddr() && !(land() === "HU" ? /^[1-9]\d{3}$/ : /^[A-Z0-9][A-Z0-9 -]{2,9}$/i).test(String(form.dzip).trim())) return say("dzip", t("badZip"));
      if (kindOf(form.ship) === "locker" && !form.aptId) { err.textContent = t("aptReq"); err.hidden = false; inp.focus(); inp.classList.add("is-bad"); return; }
      if (lines().some(l => l.gone || l.qty < l.want)) { fixCart(); err.textContent = t("stock"); err.hidden = false; return; }
      step = "review"; renderCart(); scrollTo(0, 0);
    };
  }
  function fixCart() { const c = cart(); for (const l of lines()) { if (!l.qty) delete c[l.no]; else c[l.no] = l.qty; } saveCart(c); renderCart(); }

  // egy megrendelés azonosítója: ha a válasz elvész és újra elküldi ugyanazt, a szerver a már felvett rendelést adja vissza
  let RID = null, RIDS = "";
  const rid = s => { if (s !== RIDS) { RIDS = s; RID = window.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } return RID; };
  async function submit() {
    const btn = document.getElementById("coOrder"), err = document.getElementById("coErr");
    const tt = totals(form);
    const payload = {
      v: 1, lang: lang(), website: document.querySelector(".co-hp")?.value || "",
      items: tt.ls.map(l => ({ no: l.no, qty: l.qty, price: l.price })),
      ship: form.ship, country: land(), sid: HOLD.sid, pay: form.pay, proba: proba() || undefined,
      delivery: needsAddr() ? { zip: form.dzip, city: form.dcity, addr: form.daddr } : null,
      apt: kindOf(form.ship) === "locker" ? { id: form.aptId, name: form.aptName } : kindOf(form.ship) === "packeta" ? { name: form.point } : null,
      customer: { name: form.name, email: form.email, phone: form.phone },
      marketing: form.mkt ? { text: mktText(), at: new Date().toISOString() } : null,
      billing: { ...bill(), company: form.company || "", tax: form.tax || "" },
      note: form.note || "", totals: { sub: tt.sub, ship: tt.ship, cod: tt.cod, total: tt.total },
      accepted: { aszf: true, privacy: true, at: new Date().toISOString() }
    };
    const { accepted, marketing, sid, ...what } = payload; payload.rid = rid(JSON.stringify(what));
    if (!CFG.endpoint || preview()) { done(null, true); return; }
    btn.disabled = true; btn.textContent = t("sending"); err.hidden = true;
    try {
      const j = await post(payload);
      if (!j.ok) {
        if (j.short) { const c = cart(); for (const [no, van] of Object.entries(j.short)) if (!van) { delete c[no]; LOTS.forEach(l => { if (l.no === no) l.qty = 0; }); } saveCart(c); }   // pontos darabszámot a szerver nem árul el
        throw Object.assign(new Error(j.error || t("err")), { told: true, stock: !!j.short });
      }
      if (form.pay === "card") {
        store.del(LS_CART); HOLD.until = 0; keepHold();
        if (/^https:\/\/checkout\.stripe\.com\//.test(j.url || "")) { location.assign(j.url); return; }
        location.hash = new URLSearchParams({ rendeles: j.orderNo, k: j.k || "" }); payPage(); return;
      }
      done(j.orderNo, false);
    } catch (e) {
      if (e.stock) { step = "cart"; renderCart(); hold(); const x = document.getElementById("coErr"); if (x) { x.textContent = e.message; x.hidden = false; x.scrollIntoView({ block: "center" }); } return; }
      err.textContent = e.told ? e.message : t("err"); err.hidden = false;
      btn.disabled = false; btn.textContent = t("order");
    }
  }
  function done(orderNo, isPreview) {
    step = "done";
    if (!isPreview) { store.del(LS_CART); HOLD.until = 0; keepHold(); badge(); }
    document.getElementById("checkout").innerHTML = `<div class="co-card co-done">
      <h2>${isPreview ? t("previewT") : t("okT")}</h2>
      <p>${isPreview ? t("previewL") : `${t("okL")} <b>${esc(orderNo)}</b>`}</p>
      ${isPreview ? "" : `<p>${t("okMail")}</p>`}
      <a class="btn btn--gold" href="${isPreview ? "szettek.html" : `rendeles.html#k=${encodeURIComponent(orderNo)}`}">${isPreview ? t("browse") : t("pay").track}</a></div>${isPreview ? "" : `<section class="co-card co-newacc" id="newAcc"></section>`}`;
    if (!isPreview) offerAccount();
    scrollTo(0, 0);
  }

  // egy lépéses regisztráció a rendelés után; a rendelés csak az e-mail-cím igazolása után látszik a fiókban (fiok.js)
  function offerAccount() {
    const el = document.getElementById("newAcc"); if (!el || !form.email) { if (el) el.remove(); return; }
    const s = document.createElement("script"); s.src = "fiok.js?v=202701020900"; s.onload = () => MFFiok.box(el, form.email); s.onerror = () => el.remove(); document.head.append(s);
  }

  // ---------- visszaérkezés a fizetésből, és a visszaigazoló levél fizetési hivatkozása ----------
  const payRef = () => { const h = new URLSearchParams(location.hash.slice(1)); return h.get("rendeles") ? { no: h.get("rendeles").slice(0, 30), k: (h.get("k") || "").slice(0, 40), back: h.get("fizetes") || "" } : null; };
  let paySeq = 0, payLast = null;
  function drawPay(s, r) {
    payLast = [s, r]; const root = document.getElementById("checkout"), P = t("pay"), ref = payRef(), test = r && r.test ? `<div class="co-preview">${esc(t("test"))}</div>` : "";
    const X = { wait: [P.wait, P.waitD], fizetve: [P.okT, P.okD], var: [P.openT, P.openD], lemondva: [P.offT, P.offD], gond: [P.badT, P.badD], mas: [P.otherT, P.otherD], none: [P.noneT, P.noneD], err: [P.errT, P.errD] }[s];
    const until = s === "var" && r.until ? new Date(r.until).toLocaleTimeString(hu() ? "hu-HU" : "en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
    root.innerHTML = test + `<div class="co-card co-done" role="status"><h2>${esc(X[0])}</h2><p>${esc(X[1])}${until ? ` <b>${esc(until)}</b>` : ""}</p>
      ${ref && s !== "none" ? `<p>${esc(P.no)} <b>${esc(ref.no)}</b>${r && r.total ? ` · ${ft(r.total)}` : ""}</p>` : ""}
      ${s === "var" && r.url ? `<a class="btn btn--gold" href="${esc(r.url)}">${esc(P.go)}</a>` : s === "err" || s === "var" ? `<button type="button" class="btn btn--gold" id="payAgain">${t("retry")}</button>` : s === "fizetve" || s === "mas" ? `<a class="btn btn--gold" href="rendeles.html#k=${encodeURIComponent(ref.no)}">${esc(P.track)}</a>` : s === "wait" ? "" : `<a class="btn btn--gold" href="szettek.html">${t("browse")}</a>`}</div>`;
    const a = document.getElementById("payAgain"); if (a) a.onclick = payPage;
  }
  async function payPage() {
    const ref = payRef(), my = ++paySeq; if (!ref) return; step = "done"; document.querySelector(".co h1").textContent = hu() ? "Fizetés" : "Payment";
    if (!CFG.endpoint) return drawPay("none"); drawPay("wait");
    let r = null;
    for (let i = 0; i < (ref.back === "kesz" ? 8 : 2); i++) {   // a fizetés után pár másodperc, mire a Stripe is késznek jelzi
      try { r = await post({ type: "payment", no: ref.no, k: ref.k }); } catch (e) { r = null; }
      if (my !== paySeq) return;
      if (r && r.ok && !(r.found && r.state === "var" && (ref.back === "kesz" || !r.url))) break;
      await new Promise(x => setTimeout(x, 3200)); if (my !== paySeq) return;
    }
    if (!r || !r.ok) return drawPay("err"); if (!r.found) return drawPay("none");
    if (r.state === "fizetve") { store.del(LS_CART); badge(); } drawPay(r.state, r);
    if (r.state === "fizetve" && ref.back === "kesz") { document.getElementById("checkout").insertAdjacentHTML("beforeend", `<section class="co-card co-newacc" id="newAcc"></section>`); offerAccount(); }
  }
  addEventListener("hashchange", () => { if (document.body.dataset.page === "cart" && payRef()) payPage(); });

  window.MFShop = {
    ready, enabled, eur, eurNote, post: b => post(b), hu, safetyLine, safetyBlock, add, badge, mktBox, mktText, wireMkt, endpoint: () => (CFG && CFG.endpoint) || "",
    setLots(items) { LOTS = items || []; badge(); if (document.body.dataset.page === "cart") renderCart(); },
    rerender() { badge(); if (document.body.dataset.page === "cart") { if (payRef() && payLast) drawPay(...payLast); else renderCart(); } }
  };
  document.addEventListener("mfs:lang", () => window.MFShop.rerender());
  ready.then(() => {
    badge();
    if (document.body.dataset.page !== "cart") return;
    const m = /^#kosar=([\w.,%-]{3,1500})$/.exec(location.hash);   // a félbehagyott fizetés leveléből: a kosár újra összerakva
    if (m) { const c = {}; decodeURIComponent(m[1]).split(",").slice(0, 60).forEach(x => { const y = /^([\w.-]{1,40})x(\d{1,3})$/.exec(x); if (y && +y[2]) c[y[1]] = +y[2]; }); if (Object.keys(c).length) saveCart(c); history.replaceState(null, "", location.pathname); }
    if (Object.keys(cart()).length && HOLD.until > Date.now() || m) hold();
    if (payRef()) payPage(); else if (enabled()) askShop().then(renderCart);
  });
})();
