/**
 * Matthew's Fig Supply Co. – a webshop pénztára és a kérések fogadása (Google Apps Script web app).
 *
 * Ide érkezik minden hívás (doPost): a pénztár (shop.js), a figura-rendelés, az értesítéskérés, a nyilvános
 * rendeléskereső (type: 'track') és az admin felület (type: 'admin'). A pénztár:
 *  1. ellenőrzi az adatokat, és a weboldal készletéből, a BrickLink élő darabszámával újraárazza a tételeket (Fizetes.gs);
 *  2. rendelésszámot ad (MF-ÉÉÉÉ-0001-K7QX), a rendelést a „Rendelések” lapra menti (Rendeleskezelo.gs), és lefoglalja a darabokat;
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
  var ship = str_(o.ship, 20), pay = str_(o.pay, 20), note = str_(o.note, 500);

  // ugyanaz a rendelés még egyszer (dupla kattintás, elveszett válasz): ugyanazt a rendelésszámot adjuk vissza
  var cache = CacheService.getScriptCache(), rid = /^[\w-]{8,64}$/.test(o.rid || '') ? o.rid : '';
  var ujj = 'dup:' + sha_(JSON.stringify([cust, bill, d, o.items, ship, pay, o.apt, note, o.totals, o.proba]));
  var volt = function () { if (cache.get(ujj)) return cache.get(ujj); if (!rid) return ''; var L = lap_('rend'), i = oszlop_(L, 'rid').lastIndexOf(rid); return i < 0 ? '' : String(L.sh.getRange(i + 2, L.idx.no + 1).getValue()); };
  var valasz = function (no, url) { var r = { ok: true, orderNo: no }; if (pay === 'card') { r.k = zarban_(function () { return fizJel_(no); }); if (url) r.url = url; } return r; };   // utánvétnél nem jelezzük, hogy jóváhagytuk-e
  var elozo = volt(); if (elozo) return valasz(elozo);
  if (cache.get('rl:' + cust.email)) return msg('Kérjük, várj fél percet az újabb rendeléssel.', 'Please wait half a minute before ordering again.');

  // ---- nyitva van-e, és választható-e, amit kért? ----
  var cfg = boltCfg_(), teszt = probaKod_(o);
  if (!teszt && !nyitva_(cfg) || teszt && eladoHiany_().length) return msg('A webshop még nem fogad rendelést. Írj nekünk Messengeren.', 'The shop does not take orders yet. Please message us.');
  var mod = sajat_(szallitasok_(cfg), ship), kind = mod && mod.kind;
  if (!mod || kind === 'pickup' && !atvetelCim_(cfg)) return msg('Ismeretlen szállítási mód.', 'Unknown delivery method.');
  if (!sajat_(fizetesek_(cfg, teszt), pay) || !fizetesOk_(pay, kind)) return msg('Ez a fizetési mód ennél a szállításnál nem választható.', 'This payment method is not available for this delivery.');
  var apt = null, cim = null;
  if (kind === 'locker') {
    apt = { id: automata_(o.apt && o.apt.id, true), name: str_(o.apt && o.apt.name, 200) };
    if (!apt.id) return msg('Válassz Foxpost-automatát.', 'Choose a Foxpost locker.');
  }
  if (kind === 'home' || kind === 'letter') {
    cim = { zip: str_(d.zip, 12), city: str_(d.city, 50), addr: str_(d.addr, 150) };
    if (!/^[1-9]\d{3}$/.test(cim.zip) || !cim.city || !cim.addr) return msg('Hiányzó vagy hibás szállítási cím. Magyarországi címet adj meg.', 'Missing or invalid delivery address. It must be in Hungary.');
  }
  if ((kind === 'locker' || kind === 'home') && !mobil_(cust.phone)) return msg('A Foxposthoz magyar mobilszám kell (+36 20/30/31/50/51/70 …).', 'Foxpost needs a Hungarian mobile number (+36 20/30/31/50/51/70 …).');

  // ---- újraárazás: a weboldal ára, a BrickLink élő darabszáma ----
  var ar = kosarAraz_(o.items, webKeszlet_(), msg); if (!ar.ok) return ar;
  var lines = ar.lines, sub = ar.sub;
  if (kind === 'letter' && !levelkent_(cfg, lines)) return msg('Ez a rendelés levélként nem adható fel. Válassz másik szállítási módot.', 'This order cannot be sent as a letter. Please choose another delivery method.');
  var shipFee = szallDij_(cfg, ship, sub), codFee = pay === 'cod' ? cfg.cod_fee : 0, total = sub + shipFee + codFee;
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
    order.regular = torzsvasarlo_(all, cust);
    if (pay === 'cod' && !order.regular) { order.pay = 'transfer'; order.utanvetHelyett = true; order.codFee = 0; order.total = sub + shipFee; }   // a döntést csak a megadott e-mail-címre küldött levél árulja el
    var hatar = order.pay === 'card' ? new Date(now + Math.min(1440, Math.max(35, Number(cfg.card_minutes) || 60)) * 60e3) : order.pay === 'transfer' ? napVege_(now, cfg.transfer_days) : null;
    var r = { src: 'Webshop', status: hatar ? 'Fizetésre vár' : 'Új', name: cust.name, email: cust.email, phone: cust.phone, country: 'HU', lang: en ? 'en' : 'hu', addr: cim ? cim.zip + ' ' + cim.city + ', ' + cim.addr : '', dzip: cim ? cim.zip : '', dcity: cim ? cim.city : '', dstreet: cim ? cim.addr : '',
      sub: sub, shipFee: shipFee, codFee: order.codFee, total: order.total, cur: 'HUF', pay: label_(cfg.payment[order.pay]), payKind: order.pay, payBy: hatar, ship: label_(mod), shipKey: ship, kind: kind, carrier: kind === 'letter' ? 'posta' : kind === 'pickup' ? '' : 'foxpost', apt: apt ? apt.id : '', aptName: apt ? apt.name : '',
      billing: bill.zip + ' ' + bill.city + ', ' + bill.addr, company: bill.company, tax: bill.tax, regular: order.regular ? 'igen' : '', note: note, accepted: new Date().toISOString(), rid: rid, stock: 'igen', test: teszt ? 'igen' : '' };
    var tetel = lines.map(function (l) { return { type: l.type, item: l.no, name: l.name, cond: '', qty: l.qty, price: Math.round(l.price / l.qty * 100) / 100, plan: l.plan }; });
    ujRendeles_(r, tetel, 'Webshop'); keszletEgyeztet_(r, tetel); order.payBy = hatar;
    if (order.utanvetHelyett) naplo_(r.no, 'Rendszer', 'Utánvét helyett átutalás', 'még nincs teljesített rendelése');
    cache.put(ujj, r.no, 1800); cache.put('rl:' + cust.email, '1', 30);
    return r.no;
  });
  if (tele) {
    if (tele === 'bolt' && !cache.get('tele')) { cache.put('tele', '1', 21600); tulajLevel_('A webshop átmenetileg nem fogad új rendelést', 'Egy nap alatt ' + MAX_NYITOTT + ' kifizetetlen rendelés gyűlt össze. Nézd meg, valódiak-e, és a hamisakat állítsd „Lemondva” állapotra.'); }
    return msg('Most nem tudunk több rendelést felvenni. Írj nekünk Messengeren, és segítünk.', 'We cannot take another order right now. Please message us and we will help.');
  }
  if (!uj) return valasz(order.no);

  // ---- foglalás: amíg a darabok nincsenek biztosan nálunk, nem kérünk pénzt ----
  var vissza = function (hu, eng) { cache.remove(ujj); cache.remove('rl:' + cust.email); elenged_(order.no, 'készlet', hu); return msg(hu, eng); };
  var megvan = false; try { megvan = foglal_(order.no); } catch (err) { hiba_('foglalás', err); }
  if (!megvan) return vissza('Nem sikerült lefoglalni a termékeket, mert valaki épp most vette meg, vagy a készlet nem érhető el. Nem történt fizetés. Frissítsd a kosarat, és próbáld újra.', 'We could not reserve the items: someone may have just bought them, or the stock system is unavailable. Nothing was charged. Please refresh the cart and try again.');
  var fiz = null;
  if (pay === 'card') {
    try { fiz = stripeNyit_(order.no); } catch (err) { hiba_('fizetőoldal', err); }
    if (!fiz) return vissza('A bankkártyás fizetés most nem érhető el. Nem történt fizetés. Próbáld újra később, vagy válassz másik fizetési módot.', 'Card payment is not available right now. Nothing was charged. Please try again later or choose another method.');
  }

  // ---- levelek: hibájuk a már elmentett rendelést nem érinti ----
  try { zarban_(function () { addMarketing_(cust.email, cust.name, 'rendelés: ' + order.no, o.marketing, en); }); } catch (err) { hiba_('ajánlatok', err); }
  try { sendConfirmation_(order); } catch (err) { hiba_('visszaigazolás', err); naplo_(order.no, 'Rendszer', 'A visszaigazoló levél nem ment el'); }
  tulajLevel_((teszt ? 'PRÓBA – ' : '') + 'Új rendelés: ' + order.no + ' – ' + ft_(order.total), orderText_(order, false) + (order.utanvetHelyett ? '\n\nUtánvétet kért, de még nincs teljesített rendelése, ezért átutalást kértünk tőle.' : '') + '\n\nTeendő: 48 órán belül elfogadó visszaigazolás (Elfogadom gomb).');
  return valasz(order.no, fiz && fiz.url);
}
/** Az átutalás határideje: ennyi nap múlva éjfél (magyar idő szerint). */
function napVege_(now, napok) { var n = Math.min(14, Math.max(1, Math.floor(Number(napok)) || 3)); return Utilities.parseDate(Utilities.formatDate(new Date(now + n * NAP), 'Europe/Budapest', 'yyyy-MM-dd') + ' 23:59:59', 'Europe/Budapest', 'yyyy-MM-dd HH:mm:ss'); }

// ---------- ajánlatok e-mailben (önkéntes, külön hozzájárulás) ----------
const SHEET_MKT = 'Ajánlatok e-mailben';
/** A hozzájárulást a pontosan megjelenített szöveggel és időponttal mentjük (bizonyíthatóság, Grt. 6. §). */
function addMarketing_(email, name, source, m, en) {
  if (!m || !m.text || !email) return;
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_MKT) || ss.insertSheet(SHEET_MKT);
  if (sh.getLastRow() === 0) { sh.appendRow(['Időpont', 'Név', 'E-mail', 'Forrás', 'Hozzájárulás szövege', 'Nyelv', 'Állapot']); sh.setFrozenRows(1); }
  var rows = sh.getDataRange().getValues();
  for (var r = 1; r < rows.length; r++) if (rows[r][2] === email && rows[r][6] === 'aktív') return;
  sh.appendRow([new Date(), szoveg_(name), szoveg_(email), szoveg_(source), szoveg_(str_(m.text, 300)), en ? 'en' : 'hu', 'aktív']);
}

// ---------- „Értesítést kérek” (előrendelés e-mailben) ----------
const SHEET_NOTIFY = 'Értesítések';
const NHEAD = ['Időpont', 'Termék', 'Terméknév', 'Név', 'E-mail', 'Nyelv', 'Állapot', 'Értesítve'];

function notifySheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_NOTIFY) || ss.insertSheet(SHEET_NOTIFY);
  if (sh.getLastRow() === 0) { sh.appendRow(NHEAD); sh.setFrozenRows(1); }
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
  try {
    if (!eladoHiany_().length) GmailApp.sendEmail(email, en ? 'We received your minifigure order' : 'Megkaptuk a figura-rendelésed',
      (en ? 'Hi ' + idegen_(name) + ',\n\nThanks! We received your list:\n\n' + idegen_(text) + '\n\nWe will get back to you soon with availability and a quote. Nothing is charged until you confirm.\n\nMatthew\'s Fig Supply Co.'
          : 'Kedves ' + idegen_(name) + '!\n\nKöszönjük, megkaptuk a listádat:\n\n' + idegen_(text) + '\n\nHamarosan jelentkezünk az elérhetőséggel és az árajánlattal. Amíg nem hagyod jóvá, semmit nem rendelünk meg és nem számlázunk.\n\nMatthew\'s Fig Supply Co.'),
      { name: MARKA, replyTo: ELADO.email });
    if (prop_('OWNER_EMAIL')) GmailApp.sendEmail(prop_('OWNER_EMAIL'), 'Figura-rendelés: ' + name + (known ? ' – raktárról ' + ft_(known) : ''),
      name + '\n' + email + '\n' + phone + '\n\n' + text + (o.note ? '\n\nMegjegyzés: ' + str_(o.note, 500) : '') + '\n\nTáblázat: ' + ss.getUrl(),
      { replyTo: email });
  } catch (err) { hiba_('levél', err); }
  return { ok: true };
}

function handleNotify_(o, en) {
  var c = o.customer || {}, name = str_(c.name, 120), email = str_(c.email, 160).toLowerCase(), no = str_(o.no, 40), title = idegen_(str_(o.name, 200));
  if (!/^[\w.-]{1,40}$/.test(no)) return { ok: false, error: en ? 'Unknown product.' : 'Ismeretlen termék.' };
  if (!name || !no || !MAIL_JO.test(email)) return { ok: false, error: en ? 'Missing name or e-mail.' : 'Hiányzó név vagy e-mail.' };
  if (!o.consent) return { ok: false, error: en ? 'Consent is required.' : 'A hozzájárulás szükséges.' };
  var cache = CacheService.getScriptCache();
  if (cache.get('nl:' + email)) return { ok: false, error: en ? 'Please wait a few seconds.' : 'Kérjük, várj pár másodpercet.' };
  var sh = notifySheet_(), rows = sh.getDataRange().getValues();
  for (var r = 1; r < rows.length; r++) if (rows[r][1] === no && rows[r][4] === email && rows[r][6] === 'vár') return { ok: true, dup: true };
  sh.appendRow([new Date(), szoveg_(no), szoveg_(title), szoveg_(name), szoveg_(email), en ? 'en' : 'hu', 'vár', '']);
  try { addMarketing_(email, name, 'értesítés: ' + no, o.marketing, en); } catch (err) { hiba_('levél', err); }
  cache.put('nl:' + email, '1', 10);
  var sn = no.replace(/-1$/, '');
  try {
    if (!eladoHiany_().length) GmailApp.sendEmail(email, (en ? 'We will let you know: ' : 'Értesítünk: ') + sn + ' ' + title,
      en ? 'Hi ' + idegen_(name) + ',\n\nThanks! We will e-mail you as soon as ' + sn + ' ' + title + ' is back in stock at ' + SITE + '.\n\nIf you no longer want this, just reply to this e-mail.\n\nMatthew\'s Fig Supply Co.'
         : 'Kedves ' + idegen_(name) + '!\n\nKöszönjük! E-mailben értesítünk, amint a(z) ' + sn + ' ' + title + ' újra elérhető lesz a ' + SITE + ' oldalon.\n\nHa már nem kéred, csak válaszolj erre a levélre, és töröljük a kérésedet.\n\nMatthew\'s Fig Supply Co.',
      { name: MARKA, replyTo: ELADO.email });
    if (prop_('OWNER_EMAIL')) GmailApp.sendEmail(prop_('OWNER_EMAIL'), 'Értesítést kértek: ' + sn + ' ' + title, name + ' <' + email + '> értesítést kér, ha újra elérhető: ' + sn + ' ' + title + '.');
  } catch (err) { hiba_('levél', err); }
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
      var sn = String(no).replace(/-1$/, ''), url = SITE + '/termek.html?no=' + encodeURIComponent(no);
      GmailApp.sendEmail(row[4], (en ? 'Back in stock: ' : 'Újra kapható: ') + sn + ' ' + row[2],
        (en ? 'Hi ' + row[3] + ',\n\nGood news: ' + sn + ' ' + row[2] + ' is back in stock (' + item.qty + ' pcs).\n' + url + '\n\nFirst come, first served.\n\nMatthew\'s Fig Supply Co.'
            : 'Kedves ' + row[3] + '!\n\nJó hír: a(z) ' + sn + ' ' + row[2] + ' újra kapható (' + item.qty + ' db).\n' + url + '\n\nAki előbb rendel, azé.\n\nMatthew\'s Fig Supply Co.'),
        { name: MARKA, replyTo: ELADO.email });
      sh.getRange(r + 1, 4, 1, 5).setValues([['', '(törölve)', row[5], 'értesítve', now]]);   // az értesítés után a nevet és a címet nem őrizzük
    } else if (now - new Date(row[0]) > 365 * 864e5) {
      sh.getRange(r + 1, 4, 1, 5).setValues([['', '(törölve)', row[5], 'lejárt', now]]);
    }
  }
}

function label_(o, en) { return o ? (en && o.label_en || o.label_hu || '') : ''; }

/** Hova megy: automata, cím, vagy személyes átvételnél a pontos hely (ez csak a levélben szerepel, a weboldalon nem). */
function celja_(o, en) {
  if (o.apt) return o.apt.name;
  if (o.cim) return o.cim.zip + ' ' + o.cim.city + ', ' + o.cim.addr;
  return o.kind === 'pickup' ? atvetelCim_(o.cfg) + (en ? ' – by appointment: reply to this e-mail to agree on a time' : ' – előre egyeztetett időpontban: válaszolj erre a levélre, és megbeszéljük') : '';
}
function orderText_(o, en) {
  var L = [];
  L.push((en ? 'Order number: ' : 'Rendelésszám: ') + o.no);
  L.push((en ? 'Buyer: ' : 'Vevő: ') + idegen_(o.cust.name) + ', ' + o.cust.email + ', ' + idegen_(o.cust.phone));
  o.lines.forEach(function (l) { L.push('  ' + l.qty + ' × ' + l.no + ' ' + l.name + ' – ' + ft_(l.price)); });
  L.push((en ? 'Delivery: ' : 'Szállítás: ') + label_(o.cfg.shipping[o.ship], en) + ' – ' + idegen_(celja_(o, en)) + ' – ' + (o.shipFee ? ft_(o.shipFee) : en ? 'free' : 'ingyenes'));
  if (o.codFee) L.push((en ? 'COD fee: ' : 'Utánvét díja: ') + ft_(o.codFee));
  L.push((en ? 'Payment: ' : 'Fizetés: ') + label_(o.cfg.payment[o.pay], en) + (o.regular && !en ? ' (törzsvásárló)' : ''));
  L.push((en ? 'Billing: ' : 'Számlázás: ') + idegen_((o.bill.company ? o.bill.company + ', ' : '') + o.bill.zip + ' ' + o.bill.city + ', ' + o.bill.addr + (o.bill.tax ? ', ' + o.bill.tax : '')));
  if (o.note) L.push((en ? 'Note: ' : 'Megjegyzés: ') + idegen_(o.note));
  L.push((en ? 'TOTAL: ' : 'VÉGÖSSZEG: ') + ft_(o.total));
  return L.join('\n');
}

function payText_(o, en) {
  switch (o.pay) {
    case 'transfer': return (o.utanvetHelyett ? (en ? 'Cash on delivery is only for customers who already have a completed order with us. We did not find one for this e-mail address and phone number, so please pay by bank transfer. If you do not want that, you have nothing to do: the order is cancelled after the deadline.\n\n'
        : 'Utánvéttel csak az fizethet, akinek már volt nálunk teljesített rendelése. Ehhez az e-mail-címhez és telefonszámhoz nem találtunk ilyet, ezért kérjük, utalással fizess. Ha így nem kéred, nincs teendőd: a rendelés a határidő után törlődik.\n\n') : '') +
      (en ? 'Please transfer by ' + datum_(o.payBy, en) + ':\n' : 'Kérjük, utald át eddig: ' + datum_(o.payBy, en) + '\n') + utalas_(o.total, o.no, en) +
      (en ? '\n\nWe keep the items for you until then, and ship once the payment arrives.' : '\n\nA termékeket addig félretesszük neked, és a jóváírás után adjuk fel.');
    case 'card': { var h = Utilities.formatDate(o.payBy, 'Europe/Budapest', 'yyyy-MM-dd HH:mm'); return en
      ? 'You pay on Stripe\'s secure page; your card details never reach us. If you have not paid yet, you can do it until ' + h + ' (Budapest time) here: ' + fizLink_(o.no) + '\nAfter that the order is cancelled.'
      : 'A Stripe biztonságos oldalán fizetsz, a kártyaadataid hozzánk nem jutnak el. Ha még nem fizettél, eddig megteheted: ' + h + ', itt: ' + fizLink_(o.no) + '\nUtána a rendelés törlődik.'; }
    case 'cod': return o.kind === 'home' ? (en ? 'Cash on delivery: you pay the Foxpost courier on delivery.' : 'Utánvét: a Foxpost futáránál fizetsz, amikor átveszed a csomagot.')
      : (en ? 'Cash on delivery: you pay by card at the Foxpost locker.' : 'Utánvét: a Foxpost-automatánál bankkártyával fizetsz.');
    default: return en ? 'You pay in cash or by card when you pick up the order.' : 'Átvételkor készpénzzel vagy kártyával fizetsz.';
  }
}

/** Őszintén arról, mit tud a levél, és mit nem. */
function levelSzoveg_(m, en) {
  return m && m.tracked ? (en ? 'Registered letter: Magyar Posta records the delivery; if it is lost, it pays only a flat compensation.' : 'Ajánlott levél: a Posta rögzíti a kézbesítést, elveszés esetén csak átalányt fizet.')
    : (en ? 'Ordinary letter: it has no tracking number, and Magyar Posta pays no compensation if it is lost. Your rights towards us as a buyer do not change.' : 'Sima levél: nincs csomagszáma, és a Posta nem fizet kártérítést, ha elvész. A vevői jogaid velünk szemben ettől nem változnak.');
}
function linkel_(html) { return html.replace(SITE_LINK, '<a href="$1">$1</a>'); }
const SITE_LINK = /(https:\/\/matthewsfigs\.hu\/kosar\.html#[\w=&;%.-]+)/g;
function sendConfirmation_(o) {
  var en = o.en, m = o.cfg.manufacturer || {};
  var rows = o.lines.map(function (l) {
    return '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">' + l.qty + ' ×</td><td style="padding:6px 8px;border-bottom:1px solid #eee">' + esc_(l.no.replace(/-1$/, '')) + ' ' + esc_(l.name) +
      '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">' + ft_(l.price) + '</td></tr>';
  }).join('');
  var sumRow = function (a, b, strong) { return '<tr><td></td><td style="padding:4px 8px;text-align:right">' + (strong ? '<b>' + a + '</b>' : a) + '</td><td style="padding:4px 8px;text-align:right;white-space:nowrap">' + (strong ? '<b>' + b + '</b>' : b) + '</td></tr>'; };
  var html = '<div style="font-family:Arial,sans-serif;font-size:15px;color:#15170f;max-width:640px">' +
    '<h2 style="color:#12321b">' + (en ? 'We have received your order' : 'Megkaptuk a rendelésedet') + ' – ' + o.no + '</h2>' +
    (o.teszt ? '<p style="background:#ffcd03;padding:8px 12px"><b>PRÓBARENDELÉS</b> – ' + (en ? 'this is only a test' : 'ez csak teszt, nem valódi vásárlás') + '</p>' : '') +
    '<p>' + (en ? 'Dear ' : 'Kedves ') + esc_(idegen_(o.cust.name)) + '!</p>' +
    '<p>' + (en ? 'Thank you for your order. This e-mail confirms that it has arrived. We will send our acceptance (which forms the contract) within 48 hours.'
      : 'Köszönjük a rendelésedet! Ez az e-mail a rendelés beérkezését igazolja vissza. Az elfogadó visszaigazolást – amellyel a szerződés létrejön – 48 órán belül küldjük.') + '</p>' +
    '<table style="border-collapse:collapse;width:100%">' + rows +
    sumRow(en ? 'Subtotal' : 'Részösszeg', ft_(o.sub)) +
    sumRow((en ? 'Delivery: ' : 'Szállítás: ') + esc_(label_(o.cfg.shipping[o.ship], en)), o.shipFee ? ft_(o.shipFee) : (en ? 'free' : 'ingyenes')) +
    (o.codFee ? sumRow(en ? 'COD fee' : 'Utánvét díja', ft_(o.codFee)) : '') +
    sumRow(en ? 'Total' : 'Fizetendő összesen', ft_(o.total), true) + '</table>' +
    '<p><b>' + (o.apt ? (en ? 'Foxpost locker' : 'Foxpost-automata') : o.cim ? (en ? 'Delivery address' : 'Szállítási cím') : (en ? 'Pickup' : 'Átvétel helye')) + ':</b> ' + esc_(idegen_(celja_(o, en))) +
    (o.kind === 'letter' ? '<br>' + esc_(levelSzoveg_(o.cfg.shipping[o.ship], en)) : '') + '</p>' +
    '<p><b>' + (en ? 'Payment' : 'Fizetés') + ':</b> ' + esc_(label_(o.cfg.payment[o.pay], en)) + '<br>' + linkel_(esc_(payText_(o, en)).replace(/\n/g, '<br>')) + '</p>' +
    '<p><b>' + (en ? 'Billing' : 'Számlázás') + ':</b> ' + esc_(idegen_((o.bill.company ? o.bill.company + ', ' : '') + o.bill.zip + ' ' + o.bill.city + ', ' + o.bill.addr + (o.bill.tax ? ', ' + o.bill.tax : ''))) + '</p>' +
    (o.note ? '<p><b>' + (en ? 'Note' : 'Megjegyzés') + ':</b> ' + esc_(idegen_(o.note)) + '</p>' : '') +
    '<p style="background:#f6f3e6;padding:10px 12px;border-radius:8px">' + (en
      ? 'Right of withdrawal: as a consumer you may withdraw within 14 days of receiving the goods without giving a reason; you bear the cost of return. Details and a model withdrawal form are in the attached Terms (section 8).'
      : 'Elállási jog: fogyasztóként a termék átvételétől számított 14 napon belül indoklás nélkül elállhatsz a vásárlástól; a visszaküldés költségét te viseled. A részleteket és az elállási nyilatkozatmintát a mellékelt ÁSZF 8. pontja tartalmazza.') + '</p>' +
    '<p style="border:1px solid #e7c4c4;background:#fff7f6;padding:10px 12px;border-radius:8px;font-size:13px"><b>' +
    (en ? 'Warning! Not suitable for children under 3 years. Contains small parts – choking hazard.' : 'Figyelem! 3 éven aluli gyermekeknek nem adható. Apró alkatrészeket tartalmaz – fulladásveszély.') + '</b><br>' +
    (en ? 'Manufacturer: ' : 'Gyártó: ') + esc_((m.name || 'LEGO A/S') + ', ' + (en ? (m.address_en || m.address) : (m.address || 'Aastvej 1, 7190 Billund, Dánia')) + ' · ' + (m.web || 'www.lego.com/service')) + '</p>' +
    '<p style="font-size:13px;color:#5e6253">' + esc_(ELADO.nev) + ' (' + esc_(MARKA) + ') · ' + esc_(ELADO.cim) + ' · ' +
    (en ? 'Reg. no. ' : 'Nyilvántartási szám: ') + esc_(ELADO.nyilv) + ' · ' + (en ? 'Tax no. ' : 'Adószám: ') + esc_(ELADO.ado) + ' · ' + esc_(ELADO.email) + ' · ' + esc_(ELADO.tel) + '<br>' +
    (masLebonyolito_() ? (en ? 'The sender on the parcel may be ' + esc_(masLebonyolito_()) + ', who ships our orders.' : 'A csomagon feladóként ' + esc_(masLebonyolito_()) + ' szerepelhet: ők adják fel a rendeléseinket.') + '<br>' : '') +
    (en ? 'Attached: our Terms and Conditions (in Hungarian).' : 'Melléklet: Általános Szerződési Feltételek (ÁSZF).') + '</p></div>';
  var attachments = [];
  try { attachments.push(aszfPdf_()); } catch (err) { hiba_('ÁSZF PDF', err); }
  GmailApp.sendEmail(o.cust.email, (en ? 'Order received: ' : 'Rendelés visszaigazolása: ') + o.no + " – Matthew's Fig Supply Co.",
    orderText_(o, en) + '\n\n' + payText_(o, en), {
      htmlBody: html, name: MARKA, replyTo: ELADO.email, attachments: attachments });
}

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
