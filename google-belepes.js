/* Google-belépés a Befektetőknek oldalhoz (befektetoknek.html).
 *
 * A titkosított oldalak kulcsa eddig csak a jelszóból jött létre. Google-belépésnél ugyanez a kulcs
 * a Firestore „belepok” gyűjteményéből érkezik, ahol mindenki csak a saját bejegyzését olvashatja
 * (szabályok és leírás: firebase/). Kulcs, jelszó és befektetői e-mail-cím ebbe a nyilvános fájlba soha nem kerülhet.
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
        user = (await popup).user;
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

  const mail = () => fb && fb.auth.currentUser && fb.auth.currentUser.email || "";
  const signOut = () => fb ? fb.U.signOut(fb.auth).catch(() => {}) : Promise.resolve();
  // akinek nincs hozzáférése, annak a fiókadatát sem tartjuk meg a Firebase-ben
  const forget = () => fb && fb.auth.currentUser ? slow(fb.U.deleteUser(fb.auth.currentUser), 6000).catch(() => {}).then(signOut) : Promise.resolve();

  const ref = id => fb.F.doc(fb.db, "belepok", id);
  // a saját bejegyzés, vagy null, ha ennek a címnek nincs hozzáférése
  async function myKeys() {
    let d;
    try { d = await slow(fb.F.getDoc(ref(mail().toLowerCase()))); }
    catch (e) { if (e.code === "permission-denied") return null; throw e; }
    return d.exists() ? { k: from64(d.data().k), kp: from64(d.data().kp) } : null;
  }

  // ---------- kezelőfelület a tulajdonosnak ----------
  const MAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
  const G = `<svg viewBox="10 10 20 20" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M29.6 20.2273C29.6 19.5182 29.5364 18.8364 29.4182 18.1818H20V22.05H25.3818C25.15 23.3 24.4455 24.3591 23.3864 25.0682V27.5773H26.6182C28.5091 25.8364 29.6 23.2727 29.6 20.2273Z"/><path fill="#34A853" d="M20 30C22.7 30 24.9636 29.1045 26.6181 27.5773L23.3863 25.0682C22.4909 25.6682 21.3454 26.0227 20 26.0227C17.3954 26.0227 15.1909 24.2636 14.4045 21.9H11.0636V24.4909C12.7091 27.7591 16.0909 30 20 30Z"/><path fill="#FBBC04" d="M14.4045 21.9C14.2045 21.3 14.0909 20.6591 14.0909 20C14.0909 19.3409 14.2045 18.7 14.4045 18.1V15.5091H11.0636C10.3864 16.8591 10 18.3864 10 20C10 21.6136 10.3864 23.1409 11.0636 24.4909L14.4045 21.9Z"/><path fill="#E94235" d="M20 13.9773C21.4681 13.9773 22.7863 14.4818 23.8227 15.4727L26.6909 12.6045C24.9591 10.9909 22.6954 10 20 10C16.0909 10 12.7091 12.2409 11.0636 15.5091L14.4045 18.1C15.1909 15.7364 17.3954 13.9773 20 13.9773Z"/></svg>`;
  const button = label => `<button type="button" class="gbtn">${G}<span>${esc(label)}</span></button>`;

  /* el: üres doboz; me: { k, kp } a tulajdonos kulcsai; people: [{ name, k }] a befektetők (k nélkül: nem nyitható oldal) */
  function mountAdmin(el, { me, people, toast }) {
    const mine = { k: to64(me.k), kp: me.kp ? to64(me.kp) : "" }, folk = people.map(p => ({ name: p.name, k: p.k && to64(p.k) }));
    let docs = [], note = "", busy = false;
    const here = () => el.isConnected;
    const who = d => folk.findIndex(p => p.k === d.k);
    const stale = d => who(d) < 0 ? folk.findIndex(p => p.k && p.name.slice(0, 80) === d.nev) : -1;   // azóta új jelszót kapott
    const head = `<h2>Google-belépés</h2>`;

    function gate(msg = "") {
      el.innerHTML = `${head}<div class="ga"><p>Itt adhatod meg, ki melyik Google-fiókkal léphet be. Előbb lépj be a saját Google-fiókoddal, hogy biztosan te állítsd be.</p>
        ${button("Belépés Google-fiókkal")}<p class="ga__msg" role="alert"></p></div>`;
      const m = el.querySelector(".ga__msg"), b = el.querySelector(".gbtn"); m.textContent = msg;
      wire(b, { start: () => here, say: (t, info) => { m.textContent = t; m.classList.toggle("is-info", !!info); }, busy: on => b.disabled = on, done: refresh });
    }
    async function list() {
      const s = await slow(fb.F.getDocs(fb.F.collection(fb.db, "belepok")));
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
      el.querySelectorAll("button, input").forEach(b => b.disabled = true);
      try { const msg = await job(); await list(); if (msg && here()) toast(msg); }
      catch (e) { note = e.code === "permission-denied" ? "A Google nem engedte a mentést. Lépj ki, majd lépj be újra a saját Google-fiókoddal." : NET.includes(e.code) || !navigator.onLine ? "Nem sikerült: most nem érjük el a Google-t. Próbáld újra." : "Nem sikerült a mentés. Próbáld újra."; }
      busy = false; if (here()) draw();
    }
    const save = (id, data) => slow(fb.F.setDoc(ref(id), { ...data, at: fb.F.serverTimestamp() }));

    function draw() {
      const my = mail().toLowerCase(), own = docs.find(d => d.id === my), ownOk = own && own.k === mine.k && own.kp === mine.kp;
      const chip = (d, extra = "") => { const n = docs.indexOf(d); return `<span class="ga__mail"><span>${esc(d.id)}</span>${extra}<button type="button" data-del="${n}" aria-label="${esc(d.id)} törlése" title="Törlés">×</button></span>`; };
      const lost = docs.filter(d => d !== own && who(d) < 0 && stale(d) < 0);
      el.innerHTML = `${head}<div class="ga">
        <p class="ga__msg" role="alert">${esc(note)}</p>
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
        if (d && !confirm(`${id} most ${who(d) >= 0 ? folk[who(d)].name : d.nev} oldalához tartozik. Áttegyük ide: ${p.name}?`)) return;
        await save(id, { k: p.k, nev: p.name.slice(0, 80), admin: false });
        return `${id} mostantól beléphet Google-lal.`;
      }).then(() => { const i = here() && el.querySelector(`form[data-n="${n}"] input`); if (i) i.focus(); });
    };
    el.onclick = e => {
      const b = e.target.closest("[data-del],[data-fix],[data-me]"); if (!b || busy) return;
      if ("me" in b.dataset) return run(async () => { await save(mail().toLowerCase(), { ...mine, nev: "Máté", admin: true }); return "Kész. Legközelebb Google-fiókkal is beléphetsz."; });
      if (b.dataset.fix) { const [i, n] = b.dataset.fix.split("|"), d = docs[i], p = folk[n]; return run(async () => { await save(d.id, { k: p.k, nev: p.name.slice(0, 80), admin: false }); return `${d.id} újra beléphet.`; }); }
      const d = docs[b.dataset.del];
      if (!confirm(`Törlöd ezt a címet: ${d.id}? Ezzel a Google-fiókkal nem lehet majd belépni. A jelszó továbbra is működik.`)) return;
      run(async () => { await slow(fb.F.deleteDoc(ref(d.id))); return `${d.id} törölve.`; });
    };

    if (!mail()) return gate();
    el.innerHTML = `${head}<p class="note">Betöltés…</p>`;
    refresh().catch(e => { if (here()) { signOut(); gate(text(e)); } });
  }

  return { enabled, button, wire, mail, myKeys, signOut, forget, mountAdmin };
})();
