/**
 * Matthew's Fig Supply Co. – a webshop pénztára és a kérések fogadása (Google Apps Script web app).
 *
 * Ide érkezik minden hívás (doPost): a pénztár (shop.js), a figura-rendelés, az értesítéskérés, a nyilvános
 * rendeléskereső (type: 'track') és az admin felület (type: 'admin'). A pénztár:
 *  1. ellenőrzi az adatokat, és a weboldal készletéből, a BrickLink élő darabszámával újraárazza a tételeket (Fizetes.gs);
 *  2. rendelésszámot ad (MF-0001, MF-0002 …), a rendelést a „Rendelések” lapra menti (Rendeleskezelo.gs), és a webshopban lefoglalja a darabokat;
 *  3. bankkártyánál megnyitja a Stripe fizetőoldalát, visszaigazolja a beérkezést a vevőnek (ÁSZF PDF-ben), és értesíti az eladót.
 * A böngészőből érkező árnak, díjnak, szállítási és fizetési módnak nem hiszünk: mindent itt számolunk újra.
 *
 * Beállítás: docs/webshop-beallitas.md. Titkos vagy személyes adat nincs a kódban: az eladó és a lebonyolító adatai is
 * a Projektbeállítások → Szkripttulajdonságok között vannak.
 */

const SITE = 'https://matthewsfigs.hu';
const MARKA = "Matthew's Fig Supply Co.";
/** Az eladó (szerződő fél, számlakiállító, a készlet tulajdonosa, adatkezelő) és a lebonyolító (csomagolás, feladás, domain, logisztika; adatfeldolgozó). Minden levél innen veszi az adatokat. */
const ELADO = { get nev() { return prop_('ELADO_NEV'); }, get cim() { return prop_('ELADO_CIM'); }, get nyilv() { return prop_('ELADO_NYILV'); }, get ado() { return prop_('ELADO_ADOSZAM'); }, get email() { return prop_('ELADO_EMAIL'); }, get tel() { return prop_('ELADO_TEL'); } };
const LEBONYOLITO = { get nev() { return prop_('LEBONYOLITO_NEV'); } };
/** A lebonyolító neve, ha nem azonos az eladóval; különben üres. */
function masLebonyolito_() { var a = LEBONYOLITO.nev.trim(); return a && a.toLowerCase() !== ELADO.nev.trim().toLowerCase() ? a : ''; }

function prop_(k, d) { return PropertiesService.getScriptProperties().getProperty(k) || d || ''; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ft_(n) { return Utilities.formatString('%s Ft', String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
/** Kívülről jövő kulccsal csak így olvasunk: a „constructor” vagy a „__proto__” ne találjon semmit. */
function sajat_(o, k) { return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; }
function str_(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }
/** Egyetlen, egyszerű e-mail-cím: vessző, kacsacsőr vagy idézőjel nem lehet benne, mert azzal több címzett is megadható lenne. */
const MAIL_JO = /^[^\s@,;:<>()"\\[\]]+@[^\s@,;:<>()"\\[\]]+\.[a-z]{2,}$/i;
/** Idegen szöveg levélbe: vezérlőjelek nélkül, és a benne lévő webcím ne legyen kattintható (a leveleinkkel ne lehessen reklámot vagy csaló linket küldeni). */
function idegen_(s) { return String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/:\/\//g, ': //').replace(/([^\s.])\.(?=[a-z]{2,})/gi, '$1. '); }

function doGet() { return out_({ ok: true, service: 'matthewsfigs-orders' }); }

function webKeszlet_() { return JSON.parse(UrlFetchApp.fetch(SITE + '/data/inventory.json?t=' + Date.now()).getContentText()); }

function doPost(e) {
  var o, raw = e && e.postData && e.postData.contents;
  if (typeof raw !== 'string' || raw.length > 400000) return out_({ ok: false, error: 'Hibás kérés.' });
  try { o = JSON.parse(raw); } catch (err) { return out_({ ok: false, error: 'Hibás kérés.' }); }
  if (!o || typeof o !== 'object') return out_({ ok: false, error: 'Hibás kérés.' });
  var en = o.lang === 'en';
  try {
    if (o.type === 'admin') return out_(admin_(o));
    if (raw.length > 60000) return out_({ ok: false, error: 'Hibás kérés.' });   // csak az admin küldhet nagyobbat
    if (o.object === 'event' && /^evt_\w{5,100}$/.test(o.id || '')) {   // Stripe-webhook; HtmlService, mert a ContentService átirányítását a Stripe hibának venné
      try { stripeJel_(o); } catch (err) { hiba_('webhook', err); }
      return HtmlService.createHtmlOutput('ok');
    }
    if (o.type === 'track') return out_(kovet_(o));
    if (o.type === 'shop') return out_(boltAllapot_(o));
    if (o.type === 'cart') return out_(kosar_(o));
    if (o.type === 'account') return out_(fiok_(o));
    if (o.type === 'newsletter') return out_(hirlevel_(o));
    if (o.type === 'withdraw') return out_(elallas_(o));   // zárt boltnál is
    if (o.type === 'payment') return out_(fizetesAllapot_(o));
    if (o.website) return out_({ ok: true, orderNo: 'MF-0' });               // honeypot: bot
    if ((o.type === 'notify' || o.type === 'request') && !korlat_('keres', 30, 3600)) return out_({ ok: false, error: en ? 'Please try again later.' : 'Kérjük, próbáld újra később.' });
    if (o.type === 'notify') return out_(zarban_(function () { return handleNotify_(o, en); }));
    if (o.type === 'request') return out_(zarban_(function () { return handleRequest_(o, en); }));
    return out_(penztar_(o, en));
  } catch (err) {
    hiba_(o.type || 'pénztár', err);
    return out_({ ok: false, error: en ? 'Server error, please try again.' : 'Szerverhiba, kérjük próbáld újra.' });
  }
}

function penztar_(o, en) {
  var msg = function (hu, eng) { return { ok: false, error: en ? eng : hu }; };
  if (!korlat_('penztar', 40, 600)) return msg('Most nagyon sok rendelés érkezik. Kérjük, próbáld újra pár perc múlva.', 'We are receiving many orders right now. Please try again in a few minutes.');
  // ---- adatok ellenőrzése ----
  var c = o.customer || {}, b = o.billing || {}, d = o.delivery || {};
  var cust = { name: str_(c.name, 120), email: str_(c.email, 160).toLowerCase(), phone: str_(c.phone, 40) };
  var bill = { zip: str_(b.zip, 12), city: str_(b.city, 80), addr: str_(b.addr, 160), company: str_(b.company, 160), tax: str_(b.tax, 30) };
  if (!cust.name || !cust.phone || !MAIL_JO.test(cust.email) || !bill.zip || !bill.city || !bill.addr) return msg('Hiányzó vagy hibás adat.', 'Missing or invalid details.');
  if (!o.accepted || !o.accepted.aszf || !o.accepted.privacy) return msg('Az ÁSZF elfogadása kötelező.', 'You must accept the Terms.');
  if (!Array.isArray(o.items) || !o.items.length || o.items.length > 60) return msg('Üres a kosár.', 'Your cart is empty.');
  var sid = /^[\w-]{16,64}$/.test(o.sid || '') ? o.sid : '', orszag = str_(o.country, 2).toUpperCase() || 'HU', ship = str_(o.ship, 20), pay = str_(o.pay, 20), note = str_(o.note, 500);

  // ugyanaz a rendelés még egyszer (dupla kattintás, elveszett válasz): ugyanazt a rendelésszámot adjuk vissza
  var cache = CacheService.getScriptCache(), rid = /^[\w-]{8,64}$/.test(o.rid || '') ? o.rid : '';
  var ujj = 'dup:' + sha_(JSON.stringify([cust, bill, d, o.items, ship, pay, o.apt, note, orszag, o.totals, o.proba]));
  var volt = function () { if (cache.get(ujj)) return cache.get(ujj); if (!rid) return ''; var L = lap_('rend'), i = oszlop_(L, 'rid').lastIndexOf(rid); return i < 0 ? '' : String(L.sh.getRange(i + 2, L.idx.no + 1).getValue()); };
  var valasz = function (no, url) { var r = { ok: true, orderNo: no }; if (pay === 'card') { r.k = zarban_(function () { return fizJel_(no); }); if (url) r.url = url; } return r; };   // utánvétnél nem jelezzük, hogy jóváhagytuk-e
  var elozo = volt(); if (elozo) return valasz(elozo);
  if (cache.get('rl:' + cust.email)) return msg('Kérjük, várj fél percet az újabb rendeléssel.', 'Please wait half a minute before ordering again.');

  // ---- nyitva van-e, és választható-e, amit kért? ----
  var cfg = boltCfg_(), teszt = probaKod_(o);
  if (!teszt && !nyitva_(cfg) || teszt && eladoHiany_().length) return msg('A webshop még nem fogad rendelést. Írj nekünk Messengeren.', 'The shop does not take orders yet. Please message us.');
  if (!orszagOk_(cfg, orszag)) return msg('Ebbe az országba nem szállítunk.', 'We do not ship to this country.');
  var mod = sajat_(szallitasok_(cfg, orszag), ship), kind = mod && mod.kind;
  if (!mod || kind === 'pickup' && !atvetelCim_(cfg)) return msg('Ismeretlen szállítási mód.', 'Unknown delivery method.');
  if (!sajat_(fizetesek_(cfg, teszt), pay) || !fizetesOk_(pay, kind, orszag)) return msg('Ez a fizetési mód ennél a szállításnál nem választható.', 'This payment method is not available for this delivery.');
  var apt = null, cim = null;
  if (kind === 'locker') {
    apt = { id: automata_(o.apt && o.apt.id, true), name: str_(o.apt && o.apt.name, 200) };
    if (!apt.id) return msg('Válassz Foxpost-automatát.', 'Choose a Foxpost locker.');
  }
  if (kind === 'home' || kind === 'letter' || kind === 'packeta') {
    cim = { zip: str_(d.zip, 12), city: str_(d.city, 50), addr: str_(d.addr, 150) };
    if (!(orszag === 'HU' ? /^[1-9]\d{3}$/ : /^[A-Z0-9][A-Z0-9 -]{2,9}$/i).test(cim.zip) || !cim.city || !cim.addr) return msg('Hiányzó vagy hibás szállítási cím.', 'Missing or invalid delivery address.');
  }
  if (kind === 'packeta') { apt = { id: '', name: str_(o.apt && o.apt.name, 200) }; if (!apt.name) return msg('Írd be a Packeta-átvevőpont nevét vagy címét.', 'Enter the name or address of the Packeta pick-up point.'); }
  if (telSzam_(cust.phone).length < 8) return msg('Hibás telefonszám.', 'Invalid phone number.');
  if ((kind === 'locker' || kind === 'home') && !mobil_(cust.phone)) return msg('A Foxposthoz magyar mobilszám kell (+36 20/30/31/50/51/70 …).', 'Foxpost needs a Hungarian mobile number (+36 20/30/31/50/51/70 …).');

  // ---- újraárazás: a weboldal ára, a BrickLink élő darabszáma ----
  var t0 = Date.now(), foglalt = zarban_(function () { var R = rendFoglal_(), T = tartMasok_(tartOlvas_(), sid); Object.keys(T).forEach(function (k) { R[k] = (R[k] || 0) + T[k]; }); return R; });
  var ar = kosarAraz_(o.items, webKeszlet_(), msg, foglalt); if (!ar.ok) return ar;
  var lines = ar.lines, sub = ar.sub;
  if (kind === 'letter' && !levelkent_(cfg, lines)) return msg('Ez a rendelés levélként nem adható fel. Válassz másik szállítási módot.', 'This order cannot be sent as a letter. Please choose another delivery method.');
  var shipFee = szallDij_(cfg, mod, sub, orszag), codFee = pay === 'cod' ? cfg.cod_fee : 0, total = sub + shipFee + codFee;
  if (!egesz_(total) || !o.totals || o.totals.total !== total) return msg('Időközben változott az ár. Frissítsd az oldalt, és nézd át újra az összesítőt.', 'Prices changed in the meantime. Please reload and check the summary again.');
  if (pay === 'card' && total < 175) return msg('Bankkártyával legalább 175 Ft fizethető.', 'Card payments start at HUF 175.');

  // ---- mentés ----
  var uj = true, tele = '', order = { cust: cust, bill: bill, ship: ship, kind: kind, apt: apt, cim: cim, pay: pay, lines: lines, sub: sub, shipFee: shipFee, codFee: codFee, total: total, note: note, en: en, cfg: cfg, teszt: teszt };
  order.no = zarban_(function () {
    var regi = volt(); if (regi) { uj = false; return regi; }
    var L = lap_('rend'), all = mind_(L).map(function (r) { return obj_(L, r); }), now = Date.now();
    var fuggo = all.filter(function (x) { return x.src === 'Webshop' && !x.paidAt && x.status !== 'Lemondva' && rang_(x.status) < 4; });
    if (fuggo.filter(function (x) { return x.email === cust.email || telSzam_(x.phone) === telSzam_(cust.phone); }).length >= MAX_VEVO) { tele = 'vevo'; return ''; }
    if (fuggo.filter(function (x) { return now - x.date < NAP; }).length >= MAX_NYITOTT) { tele = 'bolt'; return ''; }
    var elvitte = megSzabad_(lines, sid, t0); if (elvitte) { tele = 'elkelt'; order.hiba = elfogyott_(msg, elvitte.no, elvitte.name, 0); return ''; }
    order.regular = torzsvasarlo_(all, cust);
    if (pay === 'cod' && !order.regular) { order.pay = 'transfer'; order.utanvetHelyett = true; order.codFee = 0; order.total = sub + shipFee; }   // a döntést csak a megadott e-mail-címre küldött levél árulja el
    var hatar = order.pay === 'card' ? new Date(now + Math.min(1440, Math.max(35, Number(cfg.card_minutes) || 60)) * 60e3) : order.pay === 'transfer' ? munkanapVege_(now, cfg) : null;
    var r = { src: 'Webshop', status: hatar ? 'Fizetésre vár' : 'Új', name: cust.name, email: cust.email, phone: cust.phone, country: orszag, lang: en ? 'en' : 'hu', addr: cim ? cim.zip + ' ' + cim.city + ', ' + cim.addr + (orszag === 'HU' ? '' : ', ' + orszagNev_(cfg, orszag, en)) : '', dzip: cim ? cim.zip : '', dcity: cim ? cim.city : '', dstreet: cim ? cim.addr : '',
      sub: sub, shipFee: shipFee, codFee: order.codFee, total: order.total, cur: 'HUF', pay: label_(cfg.payment[order.pay]), payKind: order.pay, payBy: hatar, ship: label_(mod), shipKey: ship, kind: kind, carrier: kind === 'letter' ? 'posta' : kind === 'packeta' ? 'packeta' : kind === 'pickup' ? '' : 'foxpost', apt: apt ? apt.id : '', aptName: apt ? apt.name : '',
      billing: bill.zip + ' ' + bill.city + ', ' + bill.addr, company: bill.company, tax: bill.tax, regular: order.regular ? 'igen' : '', note: note, accepted: new Date().toISOString(), rid: rid, stock: 'később', test: teszt ? 'igen' : '' };
    var tetel = []; lines.forEach(function (l) { l.resz.forEach(function (e) { tetel.push({ type: l.type, item: l.no, name: l.name, cond: e.cond, qty: e.qty, price: e.price }); }); });
    ujRendeles_(r, tetel, 'Webshop'); order.payBy = hatar;
    if (sid) { var H = tartOlvas_(); delete H.s[sid]; tartIr_(H); }   // a kosár félretétele átadta a helyét a rendelésnek
    if (order.utanvetHelyett) naplo_(r.no, 'Rendszer', 'Utánvét helyett átutalás', 'még nincs teljesített rendelése');
    cache.put(ujj, r.no, 1800); cache.put('rl:' + cust.email, '1', 30);
    return r.no;
  });
  if (tele === 'elkelt') return order.hiba;
  if (tele) {
    if (tele === 'bolt' && !cache.get('tele')) { cache.put('tele', '1', 21600); tulajLevel_('A webshop átmenetileg nem fogad új rendelést', 'Egy nap alatt ' + MAX_NYITOTT + ' kifizetetlen rendelés gyűlt össze. Nézd meg, valódiak-e, és a hamisakat állítsd „Lemondva” állapotra.'); }
    return msg('Most nem tudunk több rendelést felvenni. Írj nekünk Messengeren, és segítünk.', 'We cannot take another order right now. Please message us and we will help.');
  }
  if (!uj) return valasz(order.no);

  // ---- fizetőoldal: ha nem nyílik meg, a rendelés nyom nélkül eltűnik, és a száma újra kiosztható ----
  var vissza = function (hu, eng) { cache.remove(ujj); cache.remove('rl:' + cust.email); rendelesVissza_(order.no); return msg(hu, eng); };
  var fiz = null;
  if (pay === 'card') {
    try { fiz = stripeNyit_(order.no); } catch (err) { hiba_('fizetőoldal', err); }
    if (!fiz) return vissza('A bankkártyás fizetés most nem érhető el. Nem történt fizetés. Próbáld újra később, vagy válassz másik fizetési módot.', 'Card payment is not available right now. Nothing was charged. Please try again later or choose another method.');
  }

  // ---- levelek: hibájuk a már elmentett rendelést nem érinti ----
  try { zarban_(function () { addMarketing_(cust.email, cust.name, 'rendelés: ' + order.no, o.marketing, en); }); } catch (err) { hiba_('ajánlatok', err); }
  levelKi_(order.no, 'visszaigazolas', { denied: order.utanvetHelyett });
  tulajLevel_((teszt ? 'PRÓBA – ' : '') + 'Új rendelés: ' + order.no + ' – ' + ft_(order.total), levelOssze_(order.no, 'visszaigazolas', { denied: order.utanvetHelyett }).rovid + (order.utanvetHelyett ? '\n\nUtánvétet kért, de még nincs teljesített rendelése, ezért átutalást kértünk tőle.' : '') + '\n\nTeendő: 48 órán belül elfogadó visszaigazolás (Elfogadom gomb).');
  return valasz(order.no, fiz && fiz.url);
}
/** Magyar munkaszüneti napok (Mt. 102. §), a húsvét szerint mozgókkal együtt: { '2027-03-15': 1, … }. */
function unnepek_(ev) {
  var a = ev % 19, b = Math.floor(ev / 100), c = ev % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), ho = Math.floor((h + l - 7 * m + 114) / 31), nap = (h + l - 7 * m + 114) % 31 + 1, out = {};   // húsvétvasárnap (Meeus–Jones–Butcher)
  ['01-01', '03-15', '05-01', '08-20', '10-23', '11-01', '12-24', '12-25', '12-26'].forEach(function (x) { out[ev + '-' + x] = 1; });
  [-2, 0, 1, 49, 50].forEach(function (n) { out[new Date(Date.UTC(ev, ho - 1, nap + n)).toISOString().slice(0, 10)] = 1; });   // nagypéntek, húsvét, pünkösd
  return out;
}
/** off: külön szabadnapok (áthelyezett pihenőnap, zárva tartás), on: ledolgozott szombatok. */
function munkanap_(iso, cfg) {
  var w = cfg && cfg.workdays || {}; if ((w.on || []).indexOf(iso) > -1) return true; if ((w.off || []).indexOf(iso) > -1) return false;
  var d = new Date(iso + 'T12:00:00Z'), n = d.getUTCDay(); return n > 0 && n < 6 && !unnepek_(d.getUTCFullYear())[iso];
}
/** A fizetési határidő: a mai nap utáni n-edik munkanap éjfélig (magyar idő szerint). */
function munkanapVege_(now, cfg) {
  var n = Math.min(10, Math.max(1, Math.floor(Number(cfg.transfer_workdays)) || 3)), t = new Date(Utilities.formatDate(new Date(now), 'Europe/Budapest', 'yyyy-MM-dd') + 'T12:00:00Z'), iso = '';
  for (var i = 0; i < 60 && n; i++) { t = new Date(+t + NAP); iso = t.toISOString().slice(0, 10); if (munkanap_(iso, cfg)) n--; }
  return Utilities.parseDate(iso + ' 23:59:59', 'Europe/Budapest', 'yyyy-MM-dd HH:mm:ss');
}

// ---------- „Értesítést kérek” (előrendelés e-mailben) ----------
const SHEET_NOTIFY = 'Értesítések';
const NHEAD = ['Időpont', 'Termék', 'Terméknév', 'Név', 'E-mail', 'Nyelv', 'Állapot', 'Értesítve', 'Fajta', 'Darab', 'Telefon'];

function notifySheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NOTIFY) || ss.insertSheet(SHEET_NOTIFY);
  if (sh.getLastRow() === 0) { sh.appendRow(NHEAD); sh.setFrozenRows(1); } else if (sh.getLastColumn() < NHEAD.length) zarban_(function () { sh.getRange(1, 1, 1, NHEAD.length).setValues([NHEAD]); });
  return sh;
}

/** Figura-rendelés a főoldali „Mi kell a seregedbe?” ablakból: név + e-mail + telefon + figuralista. */
function handleRequest_(o, en) {
  var c = o.customer || {}, name = str_(c.name, 120), email = str_(c.email, 160).toLowerCase(), phone = str_(c.phone, 40);
  if (!name || !phone || !MAIL_JO.test(email)) return { ok: false, error: en ? 'Missing name, e-mail or phone.' : 'Hiányzó név, e-mail vagy telefonszám.' };
  var lines = (o.lines || []).slice(0, 80).map(function (l) {
    return { no: str_(l.no, 40), name: str_(l.name, 200), qty: Math.max(1, Math.min(999, Math.floor(Number(l.qty)) || 1)), price: Number(l.price) > 0 ? Number(l.price) : null };
  }).filter(function (l) { return l.name; });
  if (!lines.length) return { ok: false, error: en ? 'The list is empty.' : 'Üres a lista.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('rq:' + email)) return { ok: true, dup: true };
  var text = lines.map(function (l) { return l.qty + ' × ' + (l.no ? l.no + ' ' : '') + l.name + (l.price ? ' (' + ft_(l.price) + '/db)' : ' (árajánlat)'); }).join('\n');
  var known = lines.reduce(function (s, l) { return s + (l.price ? l.price * l.qty : 0); }, 0);
  var ss = ss_();
  var sh = ss.getSheetByName('Figura-rendelések') || ss.insertSheet('Figura-rendelések');
  if (sh.getLastRow() === 0) { sh.appendRow(['Időpont', 'Név', 'E-mail', 'Telefon', 'Figurák', 'Raktári érték (Ft)', 'Megjegyzés', 'Nyelv', 'Állapot']); sh.setFrozenRows(1); }
  text = text.slice(0, 20000);
  sh.appendRow([new Date(), szoveg_(name), szoveg_(email), szoveg_(phone), szoveg_(text), known, szoveg_(str_(o.note, 500)), en ? 'en' : 'hu', 'új']);
  cache.put('rq:' + email, '1', 30);
  if (!eladoHiany_().length) levelSima_(email, en, en ? 'We received your minifigure list' : 'Megkaptuk a figuralistádat', [['p', (en ? 'Hi ' : 'Szia ') + idegen_(name) + '!'],
    ['p', en ? 'Thanks, we have your list. We will get back to you with availability and a quote. Nothing is charged until you confirm.' : 'Köszönjük, megvan a listád. Hamarosan jelentkezünk, hogy mi elérhető, és mennyiért. Amíg nem hagyod jóvá, semmit nem kell fizetned.'], ['box', en ? 'Your list' : 'A listád', idegen_(text)]]);
  tulajLevel_('Figuralista: ' + idegen_(name) + (known ? ' – raktárról ' + ft_(known) : ''), idegen_(name) + '\n' + email + '\n' + idegen_(phone) + '\n\n' + idegen_(text) + (o.note ? '\n\nMegjegyzés: ' + idegen_(str_(o.note, 500)) : ''));
  return { ok: true };
}

/** „Szólj, ha megérkezik” és előrendelés (kind: 'pre'). Az előrendelés nem jár fizetéssel, és egyik felet sem köti, amíg a vevő meg nem rendeli a terméket. */
function handleNotify_(o, en) {
  var c = o.customer || {}, name = str_(c.name, 120), email = str_(c.email, 160).toLowerCase(), no = str_(o.no, 40), title = idegen_(str_(o.name, 200));
  if (!/^[\w.-]{1,40}$/.test(no)) return { ok: false, error: en ? 'Unknown product.' : 'Ismeretlen termék.' };
  var elo = o.kind === 'pre', db = Math.min(99, darab_(o.qty) || 1), tel = str_(c.phone, 40);
  if (!name || !no || !MAIL_JO.test(email)) return { ok: false, error: en ? 'Missing name or e-mail.' : 'Hiányzó név vagy e-mail.' };
  if (!o.consent) return { ok: false, error: en ? 'Consent is required.' : 'A hozzájárulás szükséges.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('nl:' + email)) return { ok: false, error: en ? 'Please wait a few seconds.' : 'Kérjük, várj pár másodpercet.' };
  var sh = notifySheet_(), rows = sh.getDataRange().getValues();
  var fajta = elo ? 'előrendelés' : 'értesítés';
  for (var r = 1; r < rows.length; r++) if (rows[r][1] === no && rows[r][4] === email && rows[r][6] === 'vár' && (rows[r][8] || 'értesítés') === fajta) return { ok: true, dup: true };
  sh.appendRow([new Date(), szoveg_(no), szoveg_(title), szoveg_(name), szoveg_(email), en ? 'en' : 'hu', 'vár', '', fajta, db, szoveg_(tel)]);
  try { addMarketing_(email, name, fajta + ': ' + no, o.marketing, en); } catch (err) { hiba_('levél', err); }
  cache.put('nl:' + email, '1', 10);
  var t = no.replace(/-1$/, '') + ' ' + title;
  if (!eladoHiany_().length) levelSima_(email, en, (elo ? en ? 'We noted your pre-order: ' : 'Feljegyeztük az előrendelésed: ' : en ? 'We will let you know: ' : 'Szólni fogunk: ') + t, [['p', (en ? 'Hi ' : 'Szia ') + idegen_(name) + '!'],
    ['p', elo ? (en ? 'Thanks! We noted ' + db + ' × ' + t + '. You pay nothing now, and this does not bind you: when it arrives, we e-mail you, and you decide whether to order it.' : 'Köszönjük! Feljegyeztük: ' + db + ' × ' + t + '. Most nem kell fizetned, és ez még nem kötelez semmire: ha megérkezett, írunk, és akkor döntöd el, hogy megrendeled-e.')
      : (en ? 'Thanks! We will send you one e-mail as soon as ' + t + ' is back in stock.' : 'Köszönjük! Egy levélben szólunk, amint a(z) ' + t + ' megérkezik.')], ['small', en ? 'Changed your mind? Just reply, and we delete your request.' : 'Ha meggondoltad magad, csak válaszolj erre a levélre, és töröljük a kérésedet.']]);
  if (prop_('OWNER_EMAIL')) tulajLevel_((elo ? 'Előrendelés: ' : 'Értesítést kértek: ') + t, idegen_(name) + ' <' + email + '>' + (tel ? ', ' + idegen_(tel) : '') + (elo ? ' – ' + db + ' db' : ''));
  return { ok: true };
}

/**
 * Óránként futtasd (Eseményindítók → Idővezérelt → óránként): ha egy kért termék újra raktáron van
 * a weboldalon, e-mailt küld a jelentkezőknek. Az egy évnél régebbi, teljesítetlen kéréseket lezárja,
 * és törli belőlük az e-mail címet (adattakarékosság).
 */
function checkRestock() {
  var inv = JSON.parse(UrlFetchApp.fetch(SITE + '/data/inventory.json?t=' + Date.now()).getContentText());
  var inStock = {};
  inv.items.forEach(function (i) { if (!i.preorder && i.qty > 0) inStock[i.no] = i; });
  if (eladoHiany_().length) return;   // az eladó adatai nélkül vevőnek nem megy levél
  var sh = notifySheet_(), rows = sh.getDataRange().getValues(), now = new Date();
  for (var r = 1; r < rows.length; r++) {
    var row = rows[r]; if (row[6] !== 'vár') continue;
    var no = row[1], en = row[5] === 'en', item = inStock[no];
    if (item) {
      var t = String(no).replace(/-1$/, '') + ' ' + row[2], elo = row[8] === 'előrendelés';
      if (!levelSima_(String(row[4]), en, (en ? 'It has arrived: ' : 'Megérkezett: ') + t, [['p', (en ? 'Hi ' : 'Szia ') + idegen_(row[3]) + '!'],
        ['p', elo ? (en ? 'The item you pre-ordered is here: ' : 'Megérkezett, amit előrendeltél: ') + t + (en ? '. If you still want it, order it now: first come, first served.' : '. Ha még kéred, rendeld meg most: aki előbb rendel, azé.')
          : t + (en ? ' is back in stock. First come, first served.' : ' újra kapható. Aki előbb rendel, azé.')], ['btn', en ? 'Show me' : 'Megnézem', SITE + '/termek.html?no=' + encodeURIComponent(no)]], String(no), item.type)) continue;   // ha ma már nem fér a keretbe, holnap megy
      zarban_(function () { sh.getRange(r + 1, 4, 1, 5).setValues([['', '(törölve)', row[5], 'értesítve', now]]); sh.getRange(r + 1, 11).setValue(''); });   // az értesítés után a nevet és az elérhetőséget nem őrizzük
    } else if (now - new Date(row[0]) > 365 * 864e5) {
      zarban_(function () { sh.getRange(r + 1, 4, 1, 5).setValues([['', '(törölve)', row[5], 'lejárt', now]]); sh.getRange(r + 1, 11).setValue(''); });
    }
  }
}

function label_(o, en) { return o ? (en && o.label_en || o.label_hu || '') : ''; }

/** Az aktuális ÁSZF (matthewsfigs.hu/aszf.html) PDF-ben – mindig a weboldalon érvényes szöveg. */
function aszfPdf_() {
  var page = UrlFetchApp.fetch(SITE + '/aszf.html?t=' + Date.now()).getContentText();
  var a = page.indexOf('<h1'), z = page.indexOf('</article>');
  var body = a > -1 && z > a ? page.slice(a, z) : page;
  body = body.replace(/<nav[\s\S]*?<\/nav>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="(?!https?:|mailto:|tel:|#)/g, 'href="' + SITE + '/');
  var html = '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.45;color:#111}' +
    'h1{font-size:20pt;color:#12321b}h2{font-size:13pt;color:#12321b;margin-top:16pt}dt{font-weight:bold}dd{margin:0 0 4pt 0}' +
    'table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4pt}</style></head><body>' + body + '</body></html>';
  return Utilities.newBlob(html, 'text/html', 'ASZF.html').getAs('application/pdf').setName("ASZF_Matthews_Fig_Supply_Co.pdf");
}

/** Kézi próba a szerkesztőből: futtasd egyszer, és engedélyezd a hozzáférést. */
function teszt() {
  console.log(aszfPdf_().getBytes().length + ' bájtos ÁSZF PDF');
  console.log(UrlFetchApp.fetch(SITE + '/data/shop.json').getContentText().slice(0, 200));
}
