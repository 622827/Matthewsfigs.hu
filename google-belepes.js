/* Google-belépés a Befektetőknek (befektetoknek.html) és a Csomagok (csomagok.html) oldalhoz.
 *
 * A titkosított oldalak kulcsa eddig csak a jelszóból jött létre. Google-belépésnél ugyanez a kulcs
 * a Firestore „belepok” gyűjteményéből érkezik, ahol mindenki csak a saját bejegyzését olvashatja
 * (szabályok és leírás: firebase/). Akinek nincs hozzáférése, kérhet: ez a „kerelmek” gyűjteménybe kerül, és a
 * tulajdonos a kezelőfelületen dönt róla. Kulcs, jelszó és befektetői e-mail-cím ebbe a nyilvános fájlba soha nem kerülhet.
 *
 * A Google-tól csak akkor töltődik be bármi, amikor valaki a Google-gombhoz nyúl; a jelszavas belépés nem érinti.
 */
window.MFGoogle = (() => {
  "use strict";

  // ╔══════════════════════════════════════════════════════════════════════════════════════════╗
  // ║  FIREBASE-BEÁLLÍTÁS: a Firebase-projekt adatai (ezek nyilvánosak, nem titkok).           ║
  // ║  Ha bármelyik üres, a Google-gomb nem látszik, és az oldal csak jelszóval működik.       ║
  // ╚══════════════════════════════════════════════════════════════════════════════════════════╝
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyCd-AJnVCw2vX-EQwgF3nRPzbTq8kr902U",
    authDomain: "matthewsfigs.firebaseapp.com",
    projectId: "matthewsfigs",
    appId: "1:101568318616:web:78c8bd5559d995a2f454ed"
  };

  // A levélküldő (backend/levelkuldo) webalkalmazás-címe: https://script.google.com/macros/s/…/exec
  // Amíg üres, nem megy e-mail, és az oldal nem is ígér ilyet.
  const MAIL_URL = "https://script.google.com/macros/s/AKfycbwZ87ijtz-B2D6W0D3vmzABiT5tFNu7Tp8muLerCWIptd3PnM-nVFFE-Hw9dDG9n_6eDQ/exec";

  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/firebase-";   // rögzített verzió
  const enabled = Object.values(FIREBASE_CONFIG).every(Boolean);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const to64 = u => btoa(String.fromCharCode(...u));
  const from64 = s => { try { const u = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return u.length === 48 ? u : null; } catch { return null; } };
  const oops = code => Object.assign(new Error(code), { code });

  // ---------- betöltés ----------
  let fb = null, loading = null;
  const load = () => loading ||= (async () => {
    const [A, U, F] = await Promise.all(["app", "auth", "firestore-lite"].map(m => import(`${SDK}${m}.js`)));
    const app = A.initializeApp(FIREBASE_CONFIG);
    // csak a memóriában él, mint a jelszavas belépés: frissítés vagy bezárás után újra be kell lépni
    const auth = U.initializeAuth(app, { persistence: U.inMemoryPersistence, popupRedirectResolver: U.browserPopupRedirectResolver });
    auth.languageCode = "hu";
    await auth.authStateReady();
    return fb = { auth, U, F, db: F.getFirestore(app) };
  })().catch(e => { loading = null; throw Object.assign(e, { code: e.code || "sdk" }); });

  const slow = (p, ms = 15000) => { let t; return Promise.race([p, new Promise((_, no) => t = setTimeout(() => no(oops("timeout")), ms))]).finally(() => clearTimeout(t)); };

  // A Messenger, a Facebook és az Instagram beépített böngészőjében a Google letiltja a belépést.
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger/i.test(navigator.userAgent);

  const TXT = {
    offline: "Nincs internetkapcsolat. Ha újra van net, próbáld meg még egyszer.",
    inapp: "Itt, a Messenger vagy a Facebook ablakában nem megy a Google-belépés. Nyisd meg az oldalt a böngésződben (Safari vagy Chrome), vagy lépj be jelszóval.",
    again: "Már csak egy lépés: nyomd meg még egyszer a Google-gombot.",
    "auth/popup-blocked": "A böngésződ nem engedte megnyitni a Google ablakát. Nyomd meg még egyszer a gombot. Ha így sem nyílik meg, engedélyezd a felugró ablakokat ezen az oldalon, vagy lépj be jelszóval.",
    "auth/popup-closed-by-user": "Bezártad a Google ablakát, ezért nem történt belépés.",
    "auth/user-disabled": "Ez a Google-fiók itt le van tiltva. Írj Máténak.",
    unverified: "A Google szerint ez az e-mail-cím még nincs megerősítve. Erősítsd meg a Google-fiókodban, vagy lépj be jelszóval.",
    net: "Most nem érjük el a Google-t. Nézd meg, van-e interneted, frissítsd az oldalt, vagy lépj be jelszóval.",
    other: "Nem sikerült a Google-belépés. Próbáld újra, vagy lépj be jelszóval."
  };
  const NET = ["sdk", "timeout", "unavailable", "unknown" /* a Firestore így jelzi, ha nem ért el semmit */, "deadline-exceeded", "auth/network-request-failed", "auth/timeout"];
  const text = e => !navigator.onLine ? TXT.offline : NET.includes(e.code) ? TXT.net : TXT[e.code] || TXT.other;

  // ---------- belépés ----------
  // Az ablakot közvetlenül az érintésre kell megnyitni, különben a böngésző (főleg iPhone-on) letiltja. Ezért a
  // program már a gomb megérintésekor töltődik; ha még nincs kész, és közben lejárt az engedély, egy második érintést kérünk.
  function wire(btn, { say, busy = () => {}, start = () => {}, done }) {
    if (inApp) { btn.addEventListener("click", () => { start(); say(TXT.inapp); }); return; }
    const pre = () => { if (navigator.onLine) load().catch(() => {}); };
    let hover;
    btn.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") hover = setTimeout(pre, 120); });
    btn.addEventListener("pointerleave", () => clearTimeout(hover));
    btn.addEventListener("pointerdown", pre);
    btn.addEventListener("focus", () => { if (btn.matches(":focus-visible")) pre(); });
    btn.addEventListener("click", async () => {
      const live = start() || (() => true);      // hamis, ha közben másik belépés indult
      let user;
      try {
        if (!navigator.onLine) throw oops("offline");
        if (!fb) {
          say("Egy pillanat…", 1); busy(true);
          await slow(load()).finally(() => live() && busy(false));
          if (!live()) return;
          if (navigator.userActivation && !navigator.userActivation.isActive) throw oops("again");
        }
        const provider = new fb.U.GoogleAuthProvider(); provider.setCustomParameters({ prompt: "select_account" });
        const popup = fb.U.signInWithPopup(fb.auth, provider);
        say("Válaszd ki a fiókodat a Google ablakában.", 1);
        const res = await popup; user = res.user;
        given = ((fb.U.getAdditionalUserInfo(res) || {}).profile || {}).given_name || "";
        if (guest && guest.uid !== user.uid) erase(guest.token);
        guest = null;
        if (!live()) { signOut(); return; }        // közben jelszóval belépett vagy kilépett
        if (!user.email || !user.emailVerified) throw oops("unverified");
      } catch (e) {
        if (e.code === "unverified") await forget();
        if (live() && e.code !== "auth/cancelled-popup-request") say(text(e), e.code === "again");
        return;
      }
      say("", 1); busy(true);
      try { await done(user.email); }
      catch (e) { signOut(); if (live()) say(text(e)); }
      finally { if (live()) busy(false); }
    });
  }

  let given = "";         // a Google-profil keresztneve, ha a fióknak nincs teljes neve
  // a belépett ember neve kiíráshoz (a fiók tulajdonosa bármit beírhat, ezért megtisztítva; a kiíró helyen még escape-elni kell)
  const name = () => fb && fb.auth.currentUser ? cut(tidy(fb.auth.currentUser.displayName) || tidy(given) || mail().split("@")[0], 80) : "";
  const mail = () => fb && fb.auth.currentUser && fb.auth.currentUser.email || "";
  const signOut = () => fb ? fb.U.signOut(fb.auth).catch(() => {}) : Promise.resolve();
  // akinek nincs hozzáférése, annak a fiókadatát sem tartjuk meg a Firebase-ben
  // (ha nem sikerül, mert például 5 percnél régebben lépett be, a Firebase Console-ban törölhető)
  // (jelszavas vásárlói fiókot nem törlünk: az a webshopé, csak kiléptetjük)
  const bolti = () => !!(fb && fb.auth.currentUser && (fb.auth.currentUser.providerData || []).some(p => p.providerId === "password"));
  const forget = () => { guest = null; if (bolti()) return signOut(); return fb && fb.auth.currentUser ? slow(fb.U.deleteUser(fb.auth.currentUser), 6000).catch(() => {}).then(signOut) : Promise.resolve(); };
  // Akinek nincs hozzáférése, belépve marad, amíg elküldi a kérését. Ha helyette elmegy vagy mással lép be, a fiókadatát
  // a tokenjével töröljük: ez az oldal bezárásakor is elindul, és nem lépteti ki az időközben belépett másik fiókot.
  let guest = null;       // { uid, token }
  const erase = token => fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${FIREBASE_CONFIG.apiKey}`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token }) }).catch(() => {});
  function leave() {
    if (!guest) return;
    erase(guest.token); if (fb.auth.currentUser && fb.auth.currentUser.uid === guest.uid) signOut();
    guest = null;
  }
  // Levél kérése; a levélküldő a tokenből tudja, ki kéri, és a Firestore-ban nézi meg, hogy jogos-e. Hibát soha nem dob.
  const post = (kind, token, more, ms) => slow(fetch(MAIL_URL, { method: "POST", keepalive: true, credentials: "omit", body: JSON.stringify({ kind, token, ...more }) }).then(r => r.json()), ms).then(r => r.ok === true).catch(() => false);
  // Elküldött kérés után: értesítjük a tulajdonost, és csak utána töröljük a fiókadatot (a levélküldő még ellenőrzi).
  // A háttérben fut, a kérő nem vár rá, és egy közben belépett másik fiókot nem érint.
  async function wrapUp(u) {
    if (!MAIL_URL) return forget();
    const token = await u.getIdToken(), marad = bolti(); guest = null;
    post("request", token, {}, 12000).then(() => marad ? null : erase(token)).then(() => { if (fb.auth.currentUser && fb.auth.currentUser.uid === u.uid) signOut(); });
  }
  addEventListener("pagehide", () => { if (guest) erase(guest.token); });

  const ref = (id, col = "belepok") => fb.F.doc(fb.db, col, id);
  const denied = e => { if (e.code === "permission-denied") return null; throw e; };
  // a saját bejegyzés, vagy null, ha ennek a címnek nincs hozzáférése
  async function myKeys() {
    const d = await slow(fb.F.getDoc(ref(mail().toLowerCase()))).catch(denied);
    return d && d.exists() ? { k: from64(d.data().k), kp: from64(d.data().kp) } : null;
  }

  // ---------- hozzáférés kérése ----------
  // Idegenek írják: a vezérlő, láthatatlan és írásirányt fordító jeleket, meg a halmozott ékezeteket kivesszük.
  const tidy = t => String(t ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, "").replace(/(\p{M}{2})\p{M}+/gu, "$1").trim();
  const cut = (t, n) => t.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
  const asked = () => slow(fb.F.getDoc(ref(mail().toLowerCase(), "kerelmek"))).catch(denied).then(d => !!d && d.exists());

  // Belépett, de nincs bejegyzése: "ask" kérhet hozzáférést | "pending" már kért | "owner" a tulajdonos, még beállítás nélkül | "bad"
  async function status() {
    const u = fb.auth.currentUser;
    // hogy ki a tulajdonos, azt a szabályok tudják: csak ő listázhat
    const own = slow(fb.F.getDocs(fb.F.query(fb.F.collection(fb.db, "belepok"), fb.F.limit(1)))).then(() => true).catch(denied);
    const [isOwner, pending, token] = await Promise.all([own, asked(), u.getIdToken()]);
    if (isOwner) { await signOut(); return "owner"; }
    if (pending) { await forget(); return "pending"; }
    if (!MAIL.test(mail().toLowerCase())) { await forget(); return "bad"; }
    guest = bolti() ? null : { uid: u.uid, token };
    return "ask";
  }
  // "sent" | "pending" már volt kérése | "open" közben megkapta a hozzáférést; hibánál a message kiírható
  async function ask(message) {
    const u = fb.auth.currentUser, id = mail().toLowerCase(), F = fb.F;
    try {
      if (!navigator.onLine) throw oops("offline");
      await slow(F.setDoc(ref(id, "kerelmek"), { nev: cut(tidy(u.displayName), 80) || cut(id.split("@")[0], 80), uzenet: cut(tidy(message), 300), at: F.serverTimestamp() }));
      await wrapUp(u).catch(() => {}); return "sent";
    } catch (e) {
      try {
        if (e.code === "permission-denied") {
          if (await myKeys()) { guest = null; await signOut(); return "open"; }
          if (await asked()) { await wrapUp(u); return "pending"; }      // az előző próbálkozás mégis célba ért
        }
      } catch (e2) { e = e2; }
      throw new Error(!navigator.onLine ? TXT.offline : NET.includes(e.code) ? "Nem sikerült elküldeni, mert most nem érjük el a Google-t. Próbáld újra." : "Nem sikerült elküldeni a kérésedet. Próbáld újra egy kicsit később.");
    }
  }

  // ---------- kezelőfelület a tulajdonosnak ----------
  const MAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
  const G = `<svg viewBox="10 10 20 20" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M29.6 20.2273C29.6 19.5182 29.5364 18.8364 29.4182 18.1818H20V22.05H25.3818C25.15 23.3 24.4455 24.3591 23.3864 25.0682V27.5773H26.6182C28.5091 25.8364 29.6 23.2727 29.6 20.2273Z"/><path fill="#34A853" d="M20 30C22.7 30 24.9636 29.1045 26.6181 27.5773L23.3863 25.0682C22.4909 25.6682 21.3454 26.0227 20 26.0227C17.3954 26.0227 15.1909 24.2636 14.4045 21.9H11.0636V24.4909C12.7091 27.7591 16.0909 30 20 30Z"/><path fill="#FBBC04" d="M14.4045 21.9C14.2045 21.3 14.0909 20.6591 14.0909 20C14.0909 19.3409 14.2045 18.7 14.4045 18.1V15.5091H11.0636C10.3864 16.8591 10 18.3864 10 20C10 21.6136 10.3864 23.1409 11.0636 24.4909L14.4045 21.9Z"/><path fill="#E94235" d="M20 13.9773C21.4681 13.9773 22.7863 14.4818 23.8227 15.4727L26.6909 12.6045C24.9591 10.9909 22.6954 10 20 10C16.0909 10 12.7091 12.2409 11.0636 15.5091L14.4045 18.1C15.1909 15.7364 17.3954 13.9773 20 13.9773Z"/></svg>`;
  const button = label => `<button type="button" class="gbtn">${G}<span>${esc(label)}</span></button>`;

  /* el: üres doboz; me: { k, kp } a tulajdonos kulcsai; people: [{ name, k }] a befektetők (k nélkül: nem nyitható oldal);
     onAsks(n): ennyi hozzáférési kérés vár */
  const MAX = 200, FEW = 5;                // legfeljebb ennyi kérést kérünk le, és ennyi látszik elsőre
  function mountAdmin(el, { me, people, toast, onAsks = () => {} }) {
    const mine = { k: to64(me.k), kp: me.kp ? to64(me.kp) : "" }, folk = people.map(p => ({ name: p.name, k: p.k && to64(p.k) }));
    let docs = [], asks = [], pick = {}, all = false, note = "", busy = false, last = 0;
    const here = () => el.isConnected;
    const who = d => folk.findIndex(p => p.k === d.k);
    const stale = d => who(d) < 0 ? folk.findIndex(p => p.k && p.name.slice(0, 80) === d.nev) : -1;   // azóta új jelszót kapott
    const head = `<h2>Google-belépés</h2>`;

    function gate(msg = "") {
      el.innerHTML = `${head}<div class="ga"><p>Itt adhatod meg, ki melyik Google-fiókkal léphet be, és itt látod a hozzáférési kéréseket. Előbb lépj be a saját Google-fiókoddal, hogy biztosan te állítsd be.</p>
        ${button("Belépés Google-fiókkal")}<p class="ga__msg" role="alert"></p></div>`;
      const m = el.querySelector(".ga__msg"), b = el.querySelector(".gbtn"); m.textContent = msg;
      wire(b, { start: () => here, say: (t, info) => { m.textContent = t; m.classList.toggle("is-info", !!info); }, busy: on => b.disabled = on, done: refresh });
    }
    async function list() {
      const F = fb.F;
      const [s, a] = await Promise.all([slow(F.getDocs(F.collection(fb.db, "belepok"))),
        slow(F.getDocs(F.query(F.collection(fb.db, "kerelmek"), F.orderBy("at", "desc"), F.limit(MAX)))).catch(denied)]);
      asks = a ? a.docs.map(d => ({ id: d.id, nev: tidy(d.data().nev), uzenet: tidy(d.data().uzenet), at: d.data().at.toDate() })) : [];
      last = Date.now(); if (here()) onAsks(asks.length);
      docs = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.id < b.id ? -1 : 1);
    }
    async function refresh() {
      try { await list(); }
      catch (e) {
        if (e.code !== "permission-denied") throw e;
        const m = mail(); await forget();
        if (here()) gate(`Ezzel a fiókkal (${m}) nem állíthatod be a belépéseket. Válaszd a saját, tulajdonosi Google-fiókodat.`);
        return;
      }
      if (here()) draw();
    }
    // egy művelet: hibánál érthető üzenet, a végén mindig a valódi állapot látszik
    async function run(job) {
      if (busy) return; busy = true; note = "";
      el.querySelectorAll("button, input, select").forEach(b => b.disabled = true);
      try { const msg = await job(); await list(); if (msg && here()) toast(msg); }
      catch (e) { note = e.code === "permission-denied" ? "A Google nem engedte a mentést. Lépj ki, majd lépj be újra a saját Google-fiókoddal." : NET.includes(e.code) || !navigator.onLine ? "Nem sikerült: most nem érjük el a Google-t. Próbáld újra." : "Nem sikerült a mentés. Próbáld újra."; }
      busy = false; if (here()) { draw(); if (note) toast(note); }
    }
    // a hozzáférés és a hozzá tartozó kérés törlése egyszerre történik meg, vagy egyik sem
    const save = (id, data) => {
      const b = fb.F.writeBatch(fb.db); b.set(ref(id), { ...data, at: fb.F.serverTimestamp() });
      if (asks.some(a => a.id === id)) b.delete(ref(id, "kerelmek"));
      return slow(b.commit());
    };
    const give = (id, n) => save(id, { k: folk[n].k, nev: folk[n].name.slice(0, 80), admin: false });
    const page = d => who(d) >= 0 ? folk[who(d)].name : d.nev;

    const when = d => d.toLocaleString("hu-HU", { ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const askRow = (a, i) => { const has = docs.find(d => d.id === a.id);
      return `<li class="ga__ask"><div class="ga__who"><b>${esc(a.nev || "(név nélkül)")}</b><span>${esc(a.id)}</span><small>${esc(when(a.at))}</small></div>
        ${a.uzenet ? `<p class="ga__text">${esc(a.uzenet)}</p>` : ""}
        ${has ? `<div class="ga__do"><p>Ez a cím közben hozzáférést kapott: ${esc(page(has))}.</p><button type="button" class="eb" data-drop="${i}">Kérés törlése</button></div>`
        : `<div class="ga__do"><select data-pick="${i}" aria-label="${esc(a.id)}: kihez tartozik?"><option value="">Kihez tartozik?</option>${folk.map((p, n) => p.k ? `<option value="${n}"${pick[a.id] === String(n) ? " selected" : ""}>${esc(p.name)}</option>` : "").join("")}</select>
          <button type="button" class="eb eb--sold" data-ok="${i}">Jóváhagyás</button><button type="button" class="eb" data-no="${i}">Elutasítás</button></div><p class="ga__msg" role="alert"></p>`}</li>`; };
    const askBox = () => { const shown = all ? asks : asks.slice(0, FEW);
      return asks.length ? `<section class="ga__asks"><h3>Hozzáférési kérések <span class="mbadge">${asks.length}${asks.length === MAX ? "+" : ""}</span></h3>
        <p>Csak olyan címet hagyj jóvá, amelyet ismersz, mert névnek bárki bármit beírhat.</p>
        <ul>${shown.map(askRow).join("")}</ul>${shown.length < asks.length ? `<button type="button" class="eb" data-all>További ${asks.length - shown.length} kérés mutatása</button>` : ""}</section>` : ""; };

    function draw() {
      const my = mail().toLowerCase(), own = docs.find(d => d.id === my), ownOk = own && own.k === mine.k && own.kp === mine.kp;
      const chip = (d, extra = "") => { const n = docs.indexOf(d); return `<span class="ga__mail"><span>${esc(d.id)}</span>${extra}<button type="button" data-del="${n}" aria-label="${esc(d.id)} törlése" title="Törlés">×</button></span>`; };
      const lost = docs.filter(d => d !== own && who(d) < 0 && stale(d) < 0);
      el.innerHTML = `<div class="ga__head">${head}<button type="button" class="eb" data-refresh>Frissítés</button></div><div class="ga">
        <p class="ga__msg" role="alert">${esc(note)}</p>${askBox()}
        <div class="ga__row"><b>Te</b><div>${ownOk ? chip(own) : `<p>${own ? "A jelszavad megváltozott, ezért újra be kell állítanod." : `Belépve: ${esc(my)}. Ha beállítod, legközelebb jelszó nélkül is beléphetsz ezzel a fiókkal.`}</p><button type="button" class="eb eb--sold" data-me>Google-belépés beállítása nekem</button>`}</div></div>
        ${folk.map((p, n) => { const a = docs.filter(d => d !== own && who(d) === n), b = docs.filter(d => d !== own && stale(d) === n);
          return `<div class="ga__row"><b>${esc(p.name)}</b><div>
            <div class="ga__mails">${a.map(d => chip(d)).join("")}${b.map(d => chip(d, `<button type="button" class="ga__fix" data-fix="${docs.indexOf(d)}|${n}">Új jelszó van: frissítés</button>`)).join("")}${a.length + b.length ? "" : `<span class="ga__none">Még nincs Google-fiókja</span>`}</div>
            ${p.k ? `<form class="ga__add" data-n="${n}" novalidate><input type="email" name="mail" placeholder="e-mail-cím" aria-label="${esc(p.name)} Google-fiókjának e-mail-címe" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254"><button class="eb">Hozzáadás</button></form>` : `<p>Az oldala nem nyitható meg, ezért nem adható hozzá e-mail-cím.</p>`}
          </div></div>`; }).join("")}
        ${lost.length ? `<div class="ga__row"><b>Senkihez nem tartozik</b><div><div class="ga__mails">${lost.map(d => chip(d)).join("")}</div></div></div>` : ""}
        <p class="note">Ha törölsz egy e-mail-címet, azzal a Google-fiókkal már nem lehet belépni, de az illető jelszava továbbra is működik.</p></div>`;
    }

    el.onsubmit = e => {
      e.preventDefault(); if (busy) return;
      const f = e.target, n = +f.dataset.n, p = folk[n], id = f.elements.mail.value.trim().toLowerCase();
      const bad = msg => { el.querySelector(".ga__msg").textContent = msg; f.elements.mail.focus(); };
      if (!MAIL.test(id) || id.length > 254) return bad("Ez nem tűnik teljes e-mail-címnek. Így add meg: nev@gmail.com");
      if (id === mail().toLowerCase()) return bad("Ez a te saját címed, ezt nem adhatod befektetőnek.");
      run(async () => {
        await list();                                  // friss állapot: lehet, hogy közben máshol már hozzáadtad
        const d = docs.find(x => x.id === id);
        if (d && who(d) === n) return `${id} már ${p.name} oldalát nyitja.`;
        if (d && !confirm(`${id} most ${page(d)} oldalához tartozik. Áttegyük ide: ${p.name}?`)) return;
        const had = asks.some(a => a.id === id);
        await give(id, n);
        return `${id} mostantól beléphet Google-lal.` + (MAIL_URL && had ? " Kézi hozzáadásnál nem megy e-mail, szólj neki." : "");
      }).then(() => { const i = here() && el.querySelector(`form[data-n="${n}"] input`); if (i) i.focus(); });
    };
    el.onclick = e => {
      const b = e.target.closest("[data-del],[data-fix],[data-me],[data-ok],[data-no],[data-drop],[data-all],[data-refresh]"); if (!b || busy) return;
      if ("refresh" in b.dataset) return run(async () => "Frissítve.");
      if ("all" in b.dataset) { all = true; draw(); const x = el.querySelectorAll(".ga__ask select, .ga__ask button")[0]; if (x) x.focus({ preventScroll: true }); return; }
      const gone = a => { if (!asks.some(x => x.id === a.id)) return `${a.id} kérése már nincs a listán.`; };
      if (b.dataset.ok) {
        const a = asks[b.dataset.ok], n = pick[a.id];
        if (!n) { const row = b.closest(".ga__ask"); row.querySelector(".ga__msg").textContent = "Előbb válaszd ki, kihez tartozik."; row.querySelector("select").focus(); return; }
        return run(async () => {
          await list();                                // friss állapot: lehet, hogy máshol már döntöttél róla
          if (gone(a)) return gone(a);
          if (docs.some(d => d.id === a.id)) return `${a.id} közben már hozzáférést kapott.`;
          await give(a.id, n); delete pick[a.id];
          const done = `${a.id} mostantól beléphet Google-lal (${folk[n].name}).`;
          if (!MAIL_URL) return done;
          if (here()) toast("Hozzáférés megadva, e-mail küldése…");
          const u = fb.auth.currentUser, sent = !!u && await u.getIdToken().then(t => post("approved", t, { to: a.id }, 20000)).catch(() => false);
          if (sent) return done + " E-mailt is küldtünk neki.";
          note = `Hozzáférés megadva, de az e-mailt nem sikerült elküldeni – szólj neki. (${a.id})`;
        });
      }
      if (b.dataset.no || b.dataset.drop) {
        const a = asks[b.dataset.no || b.dataset.drop];
        if (b.dataset.no && !confirm(`Elutasítod ${a.id} kérését? A kérés törlődik, de később újra kérhet hozzáférést.`)) return;
        return run(async () => { await slow(fb.F.deleteDoc(ref(a.id, "kerelmek"))); return `${a.id} kérése törölve.`; });
      }
      if ("me" in b.dataset) return run(async () => { await save(mail().toLowerCase(), { ...mine, nev: "Máté", admin: true }); return "Kész. Legközelebb Google-fiókkal is beléphetsz."; });
      if (b.dataset.fix) { const [i, n] = b.dataset.fix.split("|"), d = docs[i]; return run(async () => { await give(d.id, n); return `${d.id} újra beléphet.`; }); }
      const d = docs[b.dataset.del];
      if (!confirm(`Törlöd ezt a címet: ${d.id}? Ezzel a Google-fiókkal nem lehet majd belépni. A jelszó továbbra is működik.`)) return;
      run(async () => { await slow(fb.F.deleteDoc(ref(d.id))); return `${d.id} törölve.`; });
    };

    el.onchange = e => { const i = e.target.dataset.pick; if (i) { pick[asks[i].id] = e.target.value; e.target.closest(".ga__ask").querySelector(".ga__msg").textContent = ""; } };
    // ha visszatér erre a lapra, magától frissül, de félig kitöltött mezőt nem töröl
    const back = () => {
      if (!here()) return document.removeEventListener("visibilitychange", back);
      if (document.visibilityState !== "visible" || busy || !last || !mail() || Date.now() - last < 30000) return;
      if ([...el.querySelectorAll("input")].some(i => i.value) || el.contains(document.activeElement)) return;
      list().then(() => { if (here() && !busy) draw(); }).catch(() => {});
    };
    document.addEventListener("visibilitychange", back);

    if (!mail()) return gate();
    el.innerHTML = `${head}<p class="note">Betöltés…</p>`;
    refresh().catch(e => { if (here()) { signOut(); gate(text(e)); } });
  }

  // friss igazolás a belépett fiókról a rendeléskezelőnek (a szerver a Google-nél ellenőrzi); null, ha nincs belépve
  const idToken = () => fb && fb.auth.currentUser ? slow(fb.auth.currentUser.getIdToken()) : Promise.resolve(null);

  return { enabled, mails: !!MAIL_URL, button, wire, mail, name, idToken, myKeys, status, ask, leave, signOut, forget, mountAdmin };
})();
