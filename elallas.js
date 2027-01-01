/* Elállás a szerződéstől (45/2014. Korm. r. 22. §). Belépés nélkül, zárt boltnál is működik; a szerver párja: apps-script/Elallas.gs.
   Ha nincs szerver, vagy nem válaszol, ugyanebből a nyilatkozatból kész e-mail és letölthető szöveg lesz, így az elállás sosem akad el. */
(() => {
  "use strict";
  const MAIL = "csikos.mate.ovb@gmail.com", S = window.MFShop, T = (h, e) => S.hu() ? h : e, root = document.getElementById("ell");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), H = new URLSearchParams(location.hash.slice(1));
  const V = { name: "", contract: (H.get("r") || "").slice(0, 60), email: "", items: "", note: "" }, newRid = () => window.crypto?.randomUUID ? crypto.randomUUID() : "r" + Date.now() + Math.random().toString(36).slice(2, 12);
  let rid = newRid(), view = "form", done = null, sent = "";   // a rid miatt az újraküldés sem lesz második nyilatkozat
  if (H.get("lang") === "en" && S.hu()) document.getElementById("langBtn")?.click();
  const now = () => new Date().toLocaleString(S.hu() ? "hu-HU" : "en-GB", { dateStyle: "long", timeStyle: "short" });
  const text = () => [T("Címzett: Csikós Máté egyéni vállalkozó, 1093 Budapest, Lónyay utca 7. 2. em. 54.", "To: Csikós Máté egyéni vállalkozó, 1093 Budapest, Lónyay utca 7. 2. em. 54."), "", T("Kijelentem, hogy elállok az alábbi szerződéstől.", "I hereby withdraw from the contract below."), "", `${T("Név", "Name")}: ${V.name}`, `${T("Rendelés", "Order")}: ${V.contract}`, `${T("Termékek", "Items")}: ${V.items || T("a teljes rendelés", "the whole order")}`, `E-mail: ${V.email}`]
    .concat(V.note ? [`${T("Megjegyzés", "Note")}: ${V.note}`] : [], [`${T("Kelt", "Date")}: ${done ? done.time : sent}`], done ? [`${T("Azonosító", "Reference")}: ${done.id}`] : []).join("\n");
  const copyBox = () => `<pre class="ell__txt" tabindex="0">${esc(text())}</pre><div class="ell__btns"><button type="button" class="btn btn--line" data-copy>${T("Másolás", "Copy")}</button><button type="button" class="btn btn--line" data-save>${T("Letöltés", "Download")}</button></div><p class="co-muted co-small" role="status" data-msg></p>`;
  const mailto = () => `mailto:${MAIL}?subject=${encodeURIComponent(T("Elállás a szerződéstől", "Withdrawal from contract") + " – " + V.contract)}&body=${encodeURIComponent(text())}`;
  const field = (n, l, a = "", x = "") => `<label class="co-f">${l}${a.startsWith("area") ? `<textarea class="field" name="${n}" rows="2" ${a.slice(4)}>${esc(V[n])}</textarea>` : `<input class="field" name="${n}" value="${esc(V[n])}" ${a}>`}${x ? `<small>${x}</small>` : ""}</label>`;
  function draw(err = "") {
    const on = !!S.endpoint();
    if (view === "ok") root.innerHTML = `<div class="co-card" role="status"><h2>${T("Megkaptuk az elállásodat", "We have received your withdrawal")}</h2><p>${T("Időpont", "Time")}: <b>${esc(done.time)}</b>, ${T("azonosító", "reference")}: <b>${esc(done.id)}</b>.</p><p>${T("Az igazolást elküldjük ide:", "We will send the confirmation to")} <b>${esc(V.email)}</b>. ${T("Ha egy órán belül nem látod, nézd meg a Spam mappát, vagy írj nekünk. Addig is mentsd el ezt a szöveget.", "If it does not arrive within an hour, check your spam folder or write to us. Meanwhile, please keep this text.")}</p>${copyBox()}
      <h3>${T("Mi a következő lépés?", "What happens next?")}</h3><p>${T("Ha már nálad van a termék, 14 napon belül küldd vagy hozd vissza. A részletek a levélben vannak.", "If you already have the goods, send or bring them back within 14 days. The e-mail has the details.")}</p></div>`;
    else if (view === "mail") root.innerHTML = `<div class="co-card"><h2>${T("Küldd el e-mailben", "Send it by e-mail")}</h2><p>${on ? T("Most nem tudtuk itt rögzíteni a nyilatkozatodat. Ha e-mailben elküldöd, ugyanúgy érvényes.", "We could not record your declaration here. It is just as valid if you send it by e-mail.") : T("A nyilatkozatod készen van. Küldd el e-mailben, és ezzel elálltál.", "Your declaration is ready. Send it by e-mail, and you have withdrawn.")}</p>
      <p><a class="btn btn--gold" href="${esc(mailto())}">${T("E-mail megnyitása", "Open the e-mail")}</a></p><p>${T("Ha nem nyílik meg a leveleződ, másold ki a szöveget, és küldd ide:", "If your mail program does not open, copy the text and send it to")} <a href="mailto:${MAIL}">${MAIL}</a>.</p>${copyBox()}
      <div class="ell__btns">${on ? `<button type="button" class="ell__l" data-again>${T("Megpróbálom újra itt", "Try again here")}</button>` : ""}<button type="button" class="ell__l" data-back>${T("Javítok az adatokon", "Edit the details")}</button></div></div>`;
    else root.innerHTML = `<div class="co-card co-form"><p>${T("Ha fogyasztóként vásároltál, az átvételtől számított 14 napon belül elállhatsz. Indokolnod nem kell.", "If you bought as a consumer, you can withdraw within 14 days of receiving the goods. You do not have to give a reason.")}</p>
      <form novalidate>${field("name", T("Név", "Name"), 'autocomplete="name" maxlength="120" required')}
        ${field("contract", T("Rendelésszám", "Order number"), 'maxlength="300" required autocomplete="off"', T("Ha nincs meg, írd le, mit és mikor vettél. Messengeren vagy BrickLinken vett termékre is jó.", "If you don't have it, write what you bought and when. It also works for Messenger and BrickLink orders."))}
        ${field("email", T("E-mail-cím az igazoláshoz", "E-mail address for the confirmation"), 'type="email" autocomplete="email" autocapitalize="none" maxlength="160" required')}
        ${field("items", T("Melyik termékektől állsz el? (nem kötelező)", "Which items? (optional)"), 'area maxlength="1000"', T("Hagyd üresen, ha a teljes rendeléstől.", "Leave it empty to withdraw from the whole order."))}
        ${field("note", T("Megjegyzés (nem kötelező)", "Note (optional)"), 'area maxlength="500"')}
        <p class="co-err" role="alert"${err ? "" : " hidden"}>${esc(err)}</p><button class="btn btn--gold">${T("Elállás megerősítése", "Confirm withdrawal")}</button></form>
      <p class="co-muted co-small">${T(`E-mailben is elállhatsz: <a href="mailto:${MAIL}">${MAIL}</a>. Nyilatkozatmintát az <a href="aszf.html#elallasi-nyilatkozat">ÁSZF mellékletében</a> találsz. <a href="adatkezeles.html#celok">Adatkezelés</a>`, `You can also withdraw by e-mail: <a href="mailto:${MAIL}">${MAIL}</a>. There is a model form in the <a href="aszf.html#elallasi-nyilatkozat">Terms (HU)</a>. <a href="adatkezeles.html#celok">Privacy (HU)</a>`)}</p></div>`;
    const q = s => root.querySelector(s), f = q("form"), msg = m => q("[data-msg]").textContent = m;
    if (f) { f.oninput = e => { V[e.target.name] = e.target.value; e.target.classList.remove("is-bad"); }; f.onsubmit = submit; }
    if (q("[data-copy]")) q("[data-copy]").onclick = () => navigator.clipboard.writeText(text()).then(() => msg(T("Kimásolva.", "Copied.")), () => msg(T("Jelöld ki a szöveget, és másold ki kézzel.", "Select the text and copy it by hand.")));
    if (q("[data-save]")) q("[data-save]").onclick = () => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["\ufeff" + text().replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" })), download: T("elallas.txt", "withdrawal.txt") }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); };
    if (q("[data-again]")) q("[data-again]").onclick = e => send(e.target);
    if (q("[data-back]")) q("[data-back]").onclick = () => { view = "form"; draw(); q("[name=name]").focus(); };
  }
  const show = v => { view = v; draw(); const h = root.querySelector("h2"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } scrollTo(0, 0); };
  async function submit(e) {
    e.preventDefault(); const f = e.target; for (const k in V) V[k] = f.elements[k].value.trim();
    const bad = ["name", "contract", "email"].filter(k => !V[k] || k === "email" && !/^[^\s@,;:<>()"\\[\]]+@[^\s@,;:<>()"\\[\]]+\.[a-z]{2,}$/i.test(V[k]));
    if (bad.length) { draw(bad[0] === "email" ? T("Adj meg egy működő e-mail-címet, ide küldjük az igazolást.", "Enter a working e-mail address, we send the confirmation there.") : T("A nevedre és a rendelésre szükségünk van.", "We need your name and the order.")); bad.forEach(k => root.querySelector(`[name=${k}]`).classList.add("is-bad")); return root.querySelector(`[name=${bad[0]}]`).focus(); }
    return send(f.querySelector("button"));
  }
  async function send(b) {
    sent = now(); if (!S.endpoint()) return show("mail");
    const old = b.textContent; b.disabled = true; b.textContent = T("Küldöm…", "Sending…");
    try {
      const r = await Promise.race([S.post({ type: "withdraw", lang: S.hu() ? "hu" : "en", rid, ...V }), new Promise((_, no) => setTimeout(() => no(new Error("idő")), 30000))]);
      if (r && r.ok === true && r.id) { done = { id: r.id, time: r.time }; rid = newRid(); return show("ok"); }
      if (r && r.code === "data") { view = "form"; return draw(r.error); }
    } catch (x) { /* lent a másik út */ }
    b.disabled = false; b.textContent = old; show("mail");
  }
  S.ready.then(() => draw()); document.addEventListener("mfs:lang", () => draw());
})();
