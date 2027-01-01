/**
 * Vásárlói fiók és hírlevél.
 *
 * A fiók a meglévő Firebase-projektben van, de a befektetői és az admin részhez semmi köze: a Firestore-t nem használja, és a „belepok”
 * gyűjteményt nem érinti. A fiók csak azt mutatja meg, ami a saját, IGAZOLT e-mail-címére szóló rendelés:
 *   – Google-belépésnél a címet a Google igazolja;
 *   – jelszavas fióknál mi küldünk egy levelet, és csak akkor igazolt, ha a levélben lévő hivatkozást ugyanazzal a fiókkal belépve nyitják meg.
 *     Így hiába regisztrál valaki más címével, és hiába kattint a cím gazdája: a két dolog csak együtt elég.
 */
function fiokJogos_(u) { if (u.google) return true; var L = lap_('fiok'), i = oszlop_(L, 'uid').lastIndexOf(u.uid); return i > -1 && rendOlvas_(L, i + 2).email === u.mail; }
function fiok_(o) {
  var en = o.lang === 'en', u = null, hiba = function (hu, eng, code) { return { ok: false, code: code || '', error: en ? eng : hu }; };
  try { u = firebase_(o.idToken, 'fiok'); } catch (err) { if (err && err.kerdes) return { ok: false, code: 'net', error: err.message }; throw err; }
  if (!u) return hiba('Lépj be újra.', 'Please sign in again.', 'auth');
  if (o.marketing && korlat_('fiokhir', 20, 3600)) addMarketing_(u.mail, '', 'regisztráció', o.marketing, en);
  var jogos = fiokJogos_(u);
  switch (String(o.action)) {
    case 'me': return jogos ? Object.assign({ ok: true, verified: true, email: u.mail }, fiokAdat_(u.mail)) : { ok: true, verified: false, email: u.mail };
    case 'mail': {   // igazoló levél: címenként tízpercenként egy, naponta három
      if (jogos) return { ok: true, verified: true };
      var c = CacheService.getScriptCache(), k = 'ig:' + sha_(u.mail).slice(0, 24), n = Number(c.get(k + 'n') || 0);
      if (c.get(k)) return { ok: true, sent: true }; if (n >= 3 || eladoHiany_().length) return hiba('Ma már több levelet küldtünk erre a címre. Nézd meg a Spam mappát is, vagy próbáld holnap.', 'We already sent several e-mails to this address today. Check your spam folder or try tomorrow.');
      c.put(k, '1', 600); c.put(k + 'n', String(n + 1), 21600);
      var link = SITE + '/fiok.html#igazol=' + zarban_(function () { return jel_('fiok', u.uid + '|' + u.mail); });
      var ment = levelSima_(u.mail, en, en ? 'Confirm your e-mail address' : 'Erősítsd meg az e-mail-címedet', [['p', en ? 'Someone, hopefully you, created an account at matthewsfigs.hu with this address. Confirm it, and you will see your orders in your account.' : 'Valaki, remélhetőleg te, fiókot készített ezzel a címmel a matthewsfigs.hu oldalon. Erősítsd meg, és a fiókodban látod majd a rendeléseidet.'],
        ['btn', en ? 'Confirm my address' : 'Megerősítem', link], ['small', en ? 'You need to be signed in with the password you chose. If it was not you, do nothing: without this step nobody sees your orders.' : 'Ehhez a magadnak választott jelszóval kell belépve lenned. Ha nem te voltál, nincs teendőd: e lépés nélkül senki nem látja a rendeléseidet.']]);
      if (!ment) { c.remove(k); return hiba('A levelet most nem tudtuk elküldeni. Próbáld később.', 'We could not send the e-mail now. Please try later.'); }
      return { ok: true, sent: true };
    }
    case 'verify': {
      if (jogos) return { ok: true, verified: true }; if (!prop_('FIZ_TITOK') || !egyezik_(str_(o.k, 40), jel_('fiok', u.uid + '|' + u.mail))) return hiba('Ez a hivatkozás nem ehhez a fiókhoz tartozik. Kérj új levelet.', 'This link does not belong to this account. Request a new e-mail.', 'k');
      zarban_(function () { var L = lap_('fiok'), i = oszlop_(L, 'uid').lastIndexOf(u.uid); if (i > -1) L.sh.deleteRows(i + 2, 1); hozzafuz_(L, [{ uid: u.uid, email: u.mail, at: new Date() }]); });
      return Object.assign({ ok: true, verified: true, email: u.mail }, fiokAdat_(u.mail));
    }
    case 'export': if (!jogos) return hiba('Előbb erősítsd meg az e-mail-címedet.', 'Please confirm your e-mail address first.', 'verify'); hozzafer_('Vevő letöltötte a saját adatait', ''); return { ok: true, data: fiokExport_(u.mail) };
    case 'delete': zarban_(function () { var L = lap_('fiok'), i = oszlop_(L, 'uid').lastIndexOf(u.uid); if (i > -1) L.sh.deleteRows(i + 2, 1); }); return { ok: true };   // a Firebase-fiókot a böngésző törli; a rendelés adatait a törvényi ideig őrizzük
  }
  return hiba('Ismeretlen művelet.', 'Unknown action.');
}
function fiokRend_(mail) { var L = lap_('rend'); return mind_(L).map(function (r) { return obj_(L, r); }).filter(function (x) { return x.no && !x.anon && !x.test && x.email && x.email.toLowerCase() === mail; }).sort(function (a, b) { return (b.date || 0) - (a.date || 0); }); }
/** Rendelések és az előtölthető adatok: a legutóbbi webshoprendelésből, így nincs külön tárolt címjegyzék. */
function fiokAdat_(mail) {
  var l = fiokRend_(mail).slice(0, 50), T = lap_('tetel'), by = {}, w = l.filter(function (x) { return x.src === 'Webshop'; })[0], e = null;
  l.forEach(function (x) { by[x.no] = []; }); mind_(T).forEach(function (r) { var t = obj_(T, r); if (by[t.no]) by[t.no].push({ name: t.name, no: t.item, qty: t.qty }); });
  if (w) { var m = /^(\S+) ([^,]*), (.*)$/.exec(w.billing) || []; e = { name: w.name, phone: w.phone, company: w.company, tax: w.tax, zip: m[1] || '', city: m[2] || '', addr: m[3] || '', dzip: w.dzip, dcity: w.dcity, daddr: w.dstreet, country: w.country || 'HU', ship: w.shipKey, aptId: w.apt, aptName: w.aptName }; }
  return { orders: l.map(function (x) { return { no: x.src === 'BrickLink' ? 'BrickLink ' + x.ext : x.no, date: ido_(x.date), status: x.status, total: x.total, cur: x.cur, paid: !!x.paidAt, items: by[x.no], link: kovetLink_(x.no) }; }), prefill: e };
}
function fiokExport_(mail) {
  var l = fiokRend_(mail), skip = { hand: 1, blSig: 1, rid: 1, labelRid: 1, keys: 1, blDetail: 1, stock: 1, mails: 1, stripeId: 1, stripeState: 1, cancelBy: 1, payIssue: 1, regular: 1 }, sor = function (lap, c) { var s = ss_().getSheetByName(lap); if (!s || s.getLastRow() < 2) return []; var v = s.getDataRange().getValues(); return v.slice(1).filter(function (r) { return String(r[c]).toLowerCase() === mail; }).map(function (r) { var x = {}; v[0].forEach(function (h, i) { x[h] = r[i]; }); return x; }); };
  return { keszult: new Date().toISOString(), adatkezelo: ELADO.nev, email: mail, rendelesek: l.map(function (x) { var r = {}; LAPOK.rend.cols.forEach(function (c) { if (!skip[c[0]] && x[c[0]] != null && x[c[0]] !== '') r[c[1].replace(' (gépi)', '')] = c[2] === 'd' ? ido_(x[c[0]]) : x[c[0]]; }); r['Rendelt tételek'] = tetelek_(x.no).map(function (t) { return { 'Cikkszám': t.item, 'Megnevezés': t.name, 'Darab': t.qty, 'Egységár': t.price }; }); return r; }),
    figuralistak: sor('Figura-rendelések', 2), kertErtesitesek: sor(SHEET_NOTIFY, 4), hirlevel: sor(SHEET_MKT, 2), elallasok: elallKiad_(mail) };
}

// ---------- hírlevél: önkéntes, kétlépcsős feliratkozás ----------
const SHEET_MKT = 'Ajánlatok e-mailben', MHEAD = ['Időpont', 'Név', 'E-mail', 'Forrás', 'Hozzájárulás szövege', 'Nyelv', 'Állapot', 'Megerősítve', 'Leiratkozott'];
function mktLap_() {
  var ss = ss_(), sh = ss.getSheetByName(SHEET_MKT) || ss.insertSheet(SHEET_MKT);
  if (sh.getLastRow() === 0) { sh.appendRow(MHEAD); sh.setFrozenRows(1); } else if (sh.getLastColumn() < MHEAD.length) sh.getRange(1, 1, 1, MHEAD.length).setValues([MHEAD]);
  return sh;
}
function hirJel_(email) { return Utilities.base64EncodeWebSafe(email).replace(/=+$/, '') + '.' + jel_('hirlevel', email); }
/** Minden későbbi hírlevélbe ez a hivatkozás kell. */
function leiratLink_(email) { return SITE + '/hirlevel.html#le=' + hirJel_(email); }
/** A hozzájárulást a pontosan megjelenített szöveggel és időponttal mentjük (Grt. 6. §). Amíg a cím gazdája a levélben meg nem erősíti, hírlevél nem mehet neki. */
function addMarketing_(email, name, source, m, en) {
  if (!m || !m.text || !email) return;
  var kell = zarban_(function () {
    var sh = mktLap_(), rows = sh.getDataRange().getValues(), now = Date.now();
    for (var r = 1; r < rows.length; r++) if (rows[r][2] === email && (rows[r][6] === 'aktív' || rows[r][6] === 'megerősítésre vár' && now - new Date(rows[r][0]) < 7 * NAP)) return false;
    sh.appendRow([new Date(), szoveg_(name), szoveg_(email), szoveg_(source), szoveg_(str_(m.text, 300)), en ? 'en' : 'hu', 'megerősítésre vár', '', '']); return true;
  });
  if (kell && !eladoHiany_().length) levelSima_(email, en, en ? 'One more click to subscribe' : 'Már csak egy kattintás a hírlevélhez', [['p', en ? 'You asked us to e-mail you about new arrivals and deals. Please confirm it with the button. We write only if there is something worth it, and you can unsubscribe at any time.' : 'Azt kérted, hogy írjunk, ha új figura, szett vagy akció érkezik. Kérjük, erősítsd meg a gombbal. Csak akkor írunk, ha van miről, és bármikor leiratkozhatsz.'],
    ['btn', en ? 'Yes, sign me up' : 'Igen, kérem', SITE + '/hirlevel.html#igen=' + zarban_(function () { return hirJel_(email); })], ['small', en ? 'If you did not ask for this, do nothing, and you will not get any more.' : 'Ha nem te kérted, nincs teendőd: nem kapsz több ilyet.']]);
}
/** A megerősítő és a leiratkozó oldal hívása. A jel nélkül senki más címét nem lehet fel- vagy leiratni. */
function hirlevel_(o) {
  if (!korlat_('hir', 60, 60)) return { ok: false, error: 'rate' };
  var m = /^([\w-]{4,300})\.([0-9a-f]{32})$/.exec(String(o.k || '')), email = ''; if (!m || !prop_('FIZ_TITOK')) return { ok: false };
  try { email = Utilities.newBlob(Utilities.base64DecodeWebSafe(m[1] + '==='.slice(0, (4 - m[1].length % 4) % 4))).getDataAsString(); } catch (err) { return { ok: false }; }
  if (!egyezik_(m[2], jel_('hirlevel', email))) return { ok: false };
  return zarban_(function () {
    var sh = mktLap_(), rows = sh.getDataRange().getValues(), van = false;
    rows.forEach(function (r, i) {
      if (!i || r[2] !== email) return;
      if (o.action === 'igen' && r[6] === 'megerősítésre vár') { sh.getRange(i + 1, 7, 1, 2).setValues([['aktív', new Date()]]); van = true; }
      else if (o.action === 'igen' && r[6] === 'aktív') van = true;
      else if (o.action === 'le' && r[6] !== 'leiratkozott') { sh.getRange(i + 1, 7).setValue('leiratkozott'); sh.getRange(i + 1, 9).setValue(new Date()); van = true; } else if (o.action === 'le') van = true;
    });
    return { ok: van };
  });
}
/** A 30 napja meg nem erősített feliratkozás személyes adatai törlődnek. */
function hirlevelTakarit_() {
  zarban_(function () { var sh = mktLap_(), lim = Date.now() - 30 * NAP; sh.getDataRange().getValues().forEach(function (r, i) { if (i && r[6] === 'megerősítésre vár' && new Date(r[0]) < lim) { sh.getRange(i + 1, 2, 1, 2).setValues([['', '(törölve)']]); sh.getRange(i + 1, 7).setValue('lejárt'); } }); });
}
