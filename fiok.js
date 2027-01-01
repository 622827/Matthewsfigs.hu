/* Vásárlói fiók (fiok.html, és egy lépésben a rendelés végén). A belépést a Firebase kezeli, a rendeléseket a rendelésfogadó adja ki,
   és csak az igazolt e-mail-címhez tartozókat (apps-script/Fiok.gs). A befektetői belépéshez (google-belepes.js) semmi köze:
   külön Firebase-példányt használ, a Firestore-hoz nem nyúl. A Google programja csak akkor töltődik be, ha valaki belép vagy regisztrál. */
window.MFFiok = (() => {
  "use strict";
  const CONF = { apiKey: "AIzaSyCd-AJnVCw2vX-EQwgF3nRPzbTq8kr902U", authDomain: "matthewsfigs.firebaseapp.com", projectId: "matthewsfigs", appId: "1:101568318616:web:78c8bd5559d995a2f454ed" };   // nyilvános azonosítók
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/firebase-", S = window.MFShop, hu = () => S.hu(), T = (h, e) => hu() ? h : e;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger/i.test(navigator.userAgent);
  let fb = null, loading = null;
  const load = () => loading ||= (async () => {
    const [A, U] = await Promise.all(["app", "auth"].map(m => import(`${SDK}${m}.js`)));
    const auth = U.initializeAuth(A.initializeApp(CONF, "bolt"), { persistence: U.browserSessionPersistence, popupRedirectResolver: U.browserPopupRedirectResolver });   // a böngésző bezárásáig marad belépve
    auth.languageCode = hu() ? "hu" : "en"; await auth.authStateReady(); return fb = { auth, U };
  })().catch(e => { loading = null; throw e; });
  const user = () => fb && fb.auth.currentUser;
  const ERR = { "auth/email-already-in-use": ["Ezzel a címmel már van fiók. Lépj be, vagy kérj új jelszót.", "There is already an account with this address. Sign in or request a new password."],
    "auth/weak-password": ["A jelszó legyen legalább 10 karakter.", "Use at least 10 characters for the password."], "auth/too-many-requests": ["Túl sok próbálkozás. Várj pár percet.", "Too many attempts. Wait a few minutes."],
    "auth/popup-closed-by-user": ["Bezártad a Google ablakát, ezért nem történt belépés.", "You closed the Google window, so you are not signed in."], "auth/popup-blocked": ["A böngésződ nem engedte megnyitni a Google ablakát. Próbáld újra.", "Your browser blocked the Google window. Try again."],
    "auth/requires-recent-login": ["A törléshez lépj ki, lépj be újra, és próbáld meg még egyszer.", "To delete the account, sign out, sign in again and retry."], "auth/operation-not-allowed": ["A jelszavas fiók még nincs bekapcsolva. Lépj be Google-fiókkal.", "Password accounts are not available yet. Sign in with Google."] };
  const text = e => { const x = ERR[e && e.code]; return x ? x[hu() ? 0 : 1] : ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/user-disabled"].includes(e && e.code) ? T("Hibás e-mail-cím vagy jelszó.", "Wrong e-mail address or password.") : e && e.told ? e.message : T("Most nem sikerült. Nézd meg az internetkapcsolatot, és próbáld újra.", "It did not work. Check your connection and try again."); };
  async function api(action, more) {
    const r = await S.post({ type: "account", action, lang: hu() ? "hu" : "en", idToken: await user().getIdToken(), ...more });
    if (!r.ok) throw Object.assign(new Error(r.error || ""), { told: !!r.error, code: r.code }); return r;
  }
  const mkt = f => f.elements.mkt && f.elements.mkt.checked ? { text: S.mktText(), at: new Date().toISOString() } : undefined;
  /** Regisztráció: a fiók azonnal kész, de rendelést csak azután mutat, hogy a levélben igazolta a címét. */
  async function register(mail, pw, marketing) { if (String(pw).length < 10) throw { code: "auth/weak-password" }; await load(); await fb.U.createUserWithEmailAndPassword(fb.auth, mail, pw); await api("mail", { marketing }); }
  async function google(marketing) { await load(); const p = new fb.U.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" }); await fb.U.signInWithPopup(fb.auth, p); if (marketing) await api("me", { marketing }); }

  // ---------- egy lépés a rendelés végén ----------
  function box(el, mail) {
    el.innerHTML = `<form novalidate><h2>${T("Legyen fiókod egy lépésben", "Create an account in one step")}</h2><p>${T("Adj meg egy jelszót, és legközelebb nem kell újra beírnod az adataidat. A rendeléseid is egy helyen lesznek.", "Choose a password, and next time you don't have to type your details. Your orders will be in one place too.")}</p>
      <input type="email" name="email" autocomplete="username" value="${esc(mail)}" hidden>
      <label class="co-f">${T("Jelszó (legalább 10 karakter)", "Password (at least 10 characters)")}<input class="field" name="pw" type="password" autocomplete="new-password" minlength="10"></label>
      <p class="co-err" role="alert" hidden></p><button class="btn btn--line">${T("Fiók készítése", "Create account")}</button><p class="co-muted co-small">${esc(mail)}</p></form>`;
    const f = el.querySelector("form"), err = f.querySelector(".co-err"), b = f.querySelector("button");
    f.onsubmit = async e => {
      e.preventDefault(); err.hidden = true; b.disabled = true;
      try { await register(mail, f.elements.pw.value); el.innerHTML = `<h2>${T("Már csak egy kattintás", "Just one more click")}</h2><p>${T("Küldtünk egy levelet ide:", "We sent an e-mail to")} <b>${esc(mail)}</b>. ${T("Nyisd meg benne a hivatkozást, és a rendelésed megjelenik a fiókodban.", "Open the link in it, and your order appears in your account.")}</p>`; }
      catch (x) { err.textContent = text(x); err.hidden = false; b.disabled = false; }
    };
  }

  // ---------- fiok.html ----------
  const ST = { hu: {}, en: { "Új": "New", "Fizetésre vár": "Waiting for payment", "Fizetve": "Paid", "Csomagolva": "Packed", "Feladva": "Shipped", "Úton": "In transit", "Átvehető": "Ready to collect", "Átvéve": "Delivered", "Lemondva": "Cancelled" } };
  const money = (v, c) => new Intl.NumberFormat(hu() ? "hu-HU" : "en-GB", { style: "currency", currency: /^[A-Z]{3}$/.test(c || "") ? c : "HUF", maximumFractionDigits: c && c !== "HUF" ? 2 : 0 }).format(v || 0);
  const H = new URLSearchParams(location.hash.slice(1)), back = new URLSearchParams(location.search).get("vissza") === "kosar";
  let root = null, mode = "be", info = "", data = null, igazol = (H.get("igazol") || "").slice(0, 40);
  function page(el) { root = el; if (igazol) { history.replaceState(null, "", location.pathname); info = T("Lépj be a jelszavaddal, és kész.", "Sign in with your password to finish."); } draw(); let was = false; try { was = !!Object.keys(sessionStorage).find(k => /^firebase:authUser:.*:bolt$/.test(k)); } catch (e) {} if (was) load().then(() => user() && inside()).catch(() => {}); }
  function draw(err = "") {
    document.querySelector(".co h1").textContent = T("Fiókom", "My account");
    if (data) return account(err);
    const uj = mode === "uj", el = mode === "el";
    root.innerHTML = `<div class="co-card fk"><h2>${uj ? T("Új fiók", "Create an account") : el ? T("Új jelszó kérése", "Request a new password") : T("Belépés", "Sign in")}</h2>${info ? `<p class="fk__info" role="status">${esc(info)}</p>` : ""}
      ${el ? "" : `<button type="button" class="btn btn--line fk__g" id="fkG">${T("Folytatás Google-fiókkal", "Continue with Google")}</button><p class="fk__or">${T("vagy", "or")}</p>`}
      <form novalidate><label class="co-f">E-mail<input class="field" name="email" type="email" autocomplete="username" autocapitalize="none" required></label>
        ${el ? "" : `<label class="co-f">${uj ? T("Jelszó (legalább 10 karakter)", "Password (at least 10 characters)") : T("Jelszó", "Password")}<input class="field" name="pw" type="password" autocomplete="${uj ? "new" : "current"}-password" required></label>`}
        ${uj ? `<label class="co-check mkt"><input type="checkbox" name="mkt"><span>${esc(S.mktText())} <a href="adatkezeles.html#celok" target="_blank">${T("Részletek", "Details")}</a></span></label>` : ""}
        <p class="co-err" role="alert"${err ? "" : " hidden"}>${esc(err)}</p><button class="btn btn--gold" id="fkGo">${uj ? T("Fiók készítése", "Create account") : el ? T("Küldjétek el", "Send it") : T("Belépek", "Sign in")}</button></form>
      <p class="fk__sw">${uj || el ? `<button type="button" data-m="be">${T("Van már fiókom, belépek", "I have an account")}</button>` : `<button type="button" data-m="uj">${T("Új fiókot készítek", "Create an account")}</button><button type="button" data-m="el">${T("Elfelejtettem a jelszavam", "I forgot my password")}</button>`}</p>
      <p class="co-muted co-small">${T('Rendelni fiók nélkül is lehet. A fiókodban csak az e-mail-címed van, a rendeléseid a bolt rendszerében. <a href="adatkezeles.html#fiok" target="_blank">Adatkezelés</a>', 'You can order without an account. The account holds only your e-mail address; your orders are in the shop\'s system. <a href="adatkezeles.html#fiok" target="_blank">Privacy</a>')}</p></div>`;
    root.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { mode = b.dataset.m; info = ""; draw(); });
    const g = root.querySelector("#fkG"), f = root.querySelector("form"), busy = on => root.querySelectorAll("button").forEach(b => b.disabled = on), fail = e => { busy(false); const p = root.querySelector(".co-err"); p.textContent = text(e); p.hidden = false; };
    if (g) { ["pointerdown", "focus"].forEach(n => g.addEventListener(n, () => load().catch(() => {}))); g.onclick = async () => { if (inApp) return fail({ told: true, message: T("Itt a Messenger vagy a Facebook ablakában nem megy a Google-belépés. Nyisd meg az oldalt a böngésződben, vagy használj jelszót.", "Google sign-in does not work inside Messenger or Facebook. Open the page in your browser or use a password.") }); busy(true); try { await google(mkt(f)); await inside(); } catch (e) { fail(e); } }; }
    f.onsubmit = async e => {
      e.preventDefault(); const mail = f.elements.email.value.trim(), pw = f.elements.pw && f.elements.pw.value; busy(true);
      try {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw { code: "auth/invalid-email" }; await load();
        if (el) { await fb.U.sendPasswordResetEmail(fb.auth, mail).catch(x => { if (x.code !== "auth/user-not-found") throw x; }); mode = "be"; info = T("Ha van ilyen fiók, elküldtük a levelet. Nézd meg a Spam mappát is.", "If there is such an account, we have sent the e-mail. Check your spam folder too."); return draw(); }   // nem áruljuk el, van-e ilyen fiók
        if (uj) await register(mail, pw, mkt(f)); else await fb.U.signInWithEmailAndPassword(fb.auth, mail, pw);
        await inside();
      } catch (x) { if (uj && user()) return inside().catch(fail); fail(x); }
    };
  }
  async function inside() {
    let r = igazol ? await api("verify", { k: igazol }).catch(e => { info = e.told ? e.message : ""; return null; }) : null; igazol = "";
    data = r && r.verified ? r : await api("me"); if (data.verified) { info = ""; prefill(data.prefill); if (back) { location.href = "kosar.html"; return; } } draw();
  }
  /** Az utolsó rendelés adatai a pénztár űrlapjába (csak ennek a böngészőnek a tárhelyére). */
  function prefill(p) { let f = {}; try { f = JSON.parse(localStorage.getItem("mfs-checkout")) || {}; } catch (e) {} const n = { ...f, email: data.email }; if (p) for (const [k, v] of Object.entries(p)) if (v && !f[k]) n[k] = v; if (n.ship == null) n.ship = "foxpost"; if (n.sameBill == null) n.sameBill = true; try { localStorage.setItem("mfs-checkout", JSON.stringify(n)); } catch (e) {} }
  function account(err) {
    const d = data, b = (id, t, c = "") => `<button type="button" class="${c || "fk__l"}" id="${id}">${t}</button>`;
    root.innerHTML = `<div class="co-card fk"><p>${T("Belépve:", "Signed in as")} <b>${esc(d.email)}</b> ${b("fkOut", T("Kilépés", "Sign out"))}</p>${info ? `<p class="fk__info" role="status">${esc(info)}</p>` : ""}
      ${d.verified ? `<h2>${T("Rendeléseim", "My orders")}</h2>${d.orders.length ? `<ul class="fk__o">${d.orders.map(o => `<li><div><b>${esc(o.no)}</b><span class="badge">${esc(hu() ? o.status : ST.en[o.status] || o.status)}</span><small>${esc(new Date(o.date).toLocaleDateString(hu() ? "hu-HU" : "en-GB", { dateStyle: "medium" }))}</small></div><p>${o.items.map(i => `${i.qty} × ${esc(i.name)}`).join("<br>")}</p><div><b>${esc(money(o.total, o.cur))}</b>${/^https:\/\/matthewsfigs\.hu\//.test(o.link) ? `<a href="${esc(o.link.replace("https://matthewsfigs.hu/", ""))}">${T("Hol tart?", "Where is it?")}</a>` : ""}</div></li>`).join("")}</ul>` : `<p>${T("Még nincs rendelésed ezzel a címmel.", "You have no orders with this address yet.")}</p>`}<p><a class="btn btn--gold" href="${back ? "kosar.html" : "szettek.html"}">${back ? T("Vissza a kosárhoz", "Back to the cart") : T("Kínálat böngészése", "Browse products")}</a></p>`
      : `<h2>${T("Erősítsd meg az e-mail-címedet", "Confirm your e-mail address")}</h2><p>${T("Küldtünk egy levelet. Nyisd meg benne a hivatkozást ebben a böngészőben, és itt lesznek a rendeléseid. Nézd meg a Spam mappát is.", "We sent you an e-mail. Open the link in this browser, and your orders appear here. Check your spam folder too.")}</p>${b("fkMail", T("Új levelet kérek", "Send it again"), "btn btn--line")}`}
      <p><a href="elallas.html">${T("Elállás a szerződéstől", "Withdraw from contract here")}</a></p>
      <p class="co-err" role="alert"${err ? "" : " hidden"}>${esc(err)}</p>
      <details class="fk__d"><summary>${T("Adataim és a fiók törlése", "My data and deleting the account")}</summary><p class="co-muted">${T("A fiók törlésével a belépésed szűnik meg. A rendelések adatait a törvényi ideig meg kell őriznünk, utána töröljük. Ha előbb szeretnéd, írj nekünk.", "Deleting the account removes your sign-in. We must keep order data for the period required by law and delete it afterwards. Write to us if you have a request.")}</p>${d.verified ? b("fkExp", T("Adataim letöltése", "Download my data"), "btn btn--line") : ""} ${b("fkDel", T("Fiók törlése", "Delete account"), "btn btn--line")}</details></div>`;
    const on = (id, fn) => { const x = root.querySelector("#" + id); if (x) x.onclick = async () => { x.disabled = true; try { await fn(); } catch (e) { draw(text(e)); } x.disabled = false; }; };
    on("fkOut", async () => { await fb.U.signOut(fb.auth); try { localStorage.removeItem("mfs-checkout"); } catch (e) {} data = null; info = ""; draw(); });
    on("fkMail", async () => { await api("mail"); info = T("Elküldtük. Egy címre tízpercenként egy levelet küldünk.", "Sent. We send one e-mail per address every ten minutes."); draw(); });
    on("fkExp", async () => { const r = await api("export"), a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" })), download: "matthewsfigs-adataim.json" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); });
    on("fkDel", async () => { if (!confirm(T("Biztosan törlöd a fiókodat?", "Delete your account?"))) return; const t = await user().getIdToken(); await fb.U.deleteUser(user()); S.post({ type: "account", action: "delete", idToken: t }).catch(() => {}); data = null; info = T("A fiókodat töröltük.", "Your account has been deleted."); draw(); });
  }
  document.addEventListener("mfs:lang", () => root && draw());
  return { box, page };
})();
