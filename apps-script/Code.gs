/**
 * Matthew's Fig Supply Co. – a webshop pénztára és a kérések fogadása (Google Apps Script web app).
 *
 * Ide érkezik minden hívás (doPost): a pénztár (shop.js), a figura-rendelés, az értesítéskérés, a nyilvános
 * rendeléskereső (type: 'track') és az admin felület (type: 'admin'). A pénztár:
 *  1. ellenőrzi az adatokat, és a weboldal aktuális készletéből (data/inventory.json) újraárazza a tételeket;
 *  2. rendelésszámot ad (MF-ÉÉÉÉ-0001-K7QX), és a rendelést a „Rendelések” lapra menti (Rendeleskezelo.gs);
 *  3. visszaigazolja a beérkezést a vevőnek (ÁSZF PDF-ben), értesíti az eladót, és levonja a BrickLink-készletet.
 *
 * Beállítás: docs/webshop-beallitas.md. Titkos vagy személyes adat nincs a kódban: az eladó és a lebonyolító adatai is
 * a Projektbeállítások → Szkripttulajdonságok között vannak.
 */

const SITE = 'https://matthewsfigs.hu';
const MARKA = "Matthew's Fig Supply Co.";
/** Az eladó (szerződő fél, adatkezelő) és a lebonyolító (csomagfeladó, adatfeldolgozó). Minden levél és szöveg innen veszi az adatokat. */
const ELADO = { get nev() { return prop_('ELADO_NEV'); }, get cim() { return prop_('ELADO_CIM'); }, get nyilv() { return prop_('ELADO_NYILV'); }, get ado() { return prop_('ELADO_ADOSZAM'); }, get email() { return prop_('ELADO_EMAIL'); }, get tel() { return prop_('ELADO_TEL'); } };
const LEBONYOLITO = { get nev() { return prop_('LEBONYOLITO_NEV'); } };
/** A lebonyolító neve, ha nem azonos az eladóval; különben üres. */
function masLebonyolito_() { var a = LEBONYOLITO.nev.trim(); return a && a.toLowerCase() !== ELADO.nev.trim().toLowerCase() ? a : ''; }

function prop_(k, d) { return PropertiesService.getScriptProperties().getProperty(k) || d || ''; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ft_(n) { return Utilities.formatString('%s Ft', String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function str_(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }

function doGet() { return out_({ ok: true, service: 'matthewsfigs-orders' }); }

function webKeszlet_() { return JSON.parse(UrlFetchApp.fetch(SITE + '/data/inventory.json?t=' + Date.now()).getContentText()); }

function doPost(e) {
  var o;
  try { o = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Hibás kérés.' }); }
  if (!o || typeof o !== 'object') return out_({ ok: false, error: 'Hibás kérés.' });
  var en = o.lang === 'en';
  try {
    if (o.type === 'admin') return out_(admin_(o));
    if (o.type === 'track') return out_(kovet_(o));
    if (o.website) return out_({ ok: true, orderNo: 'MF-0' });               // honeypot: bot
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
  if (eladoHiany_().length) return msg('A webshop még nem fogad rendelést. Írj nekünk Messengeren.', 'The shop does not take orders yet. Please message us.');
  // ---- adatok ellenőrzése ----
  var c = o.customer || {}, b = o.billing || {};
  var cust = { name: str_(c.name, 120), email: str_(c.email, 160).toLowerCase(), phone: str_(c.phone, 40) };
  var bill = { zip: str_(b.zip, 12), city: str_(b.city, 80), addr: str_(b.addr, 160), company: str_(b.company, 160), tax: str_(b.tax, 30) };
  if (!cust.name || !cust.phone || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cust.email) || !bill.zip || !bill.city || !bill.addr) return msg('Hiányzó vagy hibás adat.', 'Missing or invalid details.');
  if (!o.accepted || !o.accepted.aszf || !o.accepted.privacy) return msg('Az ÁSZF elfogadása kötelező.', 'You must accept the Terms.');
  // ugyanaz a rendelés még egyszer (dupla kattintás, elveszett válasz): ugyanazt a rendelésszámot adjuk vissza
  var cache = CacheService.getScriptCache(), rid = /^[\w-]{8,64}$/.test(o.rid || '') ? o.rid : '';
  var ujj = 'dup:' + sha_(JSON.stringify([cust, bill, o.items, o.ship, o.pay, o.apt, o.note, o.totals]));
  var volt = function () { if (cache.get(ujj)) return cache.get(ujj); if (!rid) return ''; var L = lap_('rend'), i = oszlop_(L, 'rid').lastIndexOf(rid); return i < 0 ? '' : String(L.sh.getRange(i + 2, L.idx.no + 1).getValue()); };
  var elozo = volt(); if (elozo) return { ok: true, orderNo: elozo };
  if (cache.get('rl:' + cust.email)) return msg('Kérjük, várj fél percet az újabb rendeléssel.', 'Please wait half a minute before ordering again.');

  var cfg = JSON.parse(UrlFetchApp.fetch(SITE + '/data/shop.json?t=' + Date.now()).getContentText()), inv = webKeszlet_();
  var ship = str_(o.ship, 20), pay = str_(o.pay, 20);
  if (!cfg.shipping || !cfg.shipping[ship]) return msg('Ismeretlen szállítási mód.', 'Unknown delivery method.');
  var payOk = cfg.payment && cfg.payment[pay] && (pay !== 'cod' || (ship === 'foxpost' && o.regular)) && (pay !== 'onsite' || ship === 'pickup');
  if (!payOk) return msg('Ez a fizetési mód ennél a szállításnál nem választható.', 'This payment method is not available for this delivery.');
  var apt = null;
  if (ship === 'foxpost') {
    apt = { id: str_(o.apt && o.apt.id, 40), name: str_(o.apt && o.apt.name, 200) };
    if (!apt.id) return msg('Válassz Foxpost-automatát.', 'Choose a Foxpost locker.');
  }

  // ---- újraárazás a weboldal készletéből (legolcsóbb tételek elöl) ----
  var items = (o.items || []).slice(0, 60), lines = [], sub = 0;
  if (!items.length) return msg('Üres a kosár.', 'Your cart is empty.');
  for (var k = 0; k < items.length; k++) {
    var no = str_(items[k].no, 40), qty = Math.floor(Number(items[k].qty));
    if (!no || !(qty > 0) || qty > 999) return msg('Hibás tétel.', 'Invalid item.');
    var lots = inv.items.filter(function (l) { return l.no === no && !l.preorder && l.qty > 0 && l.price; }).sort(function (x, y) { return x.price - y.price; });
    var left = qty, sum = 0, first = inv.items.filter(function (l) { return l.no === no; })[0] || {}, name = first.name || no;
    for (var j = 0; j < lots.length && left; j++) { var n = Math.min(left, lots[j].qty); sum += n * lots[j].price; left -= n; }
    if (left) return msg('„' + name + '” időközben elfogyott vagy kevesebb van belőle. Frissítsd a kosarat.', '"' + name + '" is no longer available in this quantity. Please refresh your cart.');
    lines.push({ no: no, name: name, type: first.type || '', qty: qty, price: sum });
    sub += sum;
  }
  var shipFee = cfg.shipping[ship].fee || 0, codFee = pay === 'cod' ? (cfg.cod_fee || 0) : 0, total = sub + shipFee + codFee;
  if (!o.totals || Number(o.totals.total) !== total) return msg('Időközben változott az ár. Frissítsd az oldalt, és nézd át újra az összesítőt.', 'Prices changed in the meantime. Please reload and check the summary again.');

  // ---- mentés ----
  var order = { cust: cust, bill: bill, ship: ship, apt: apt, pay: pay, regular: !!o.regular, lines: lines, sub: sub, shipFee: shipFee, codFee: codFee, total: total, note: str_(o.note, 500), en: en, cfg: cfg }, uj = true;
  order.no = zarban_(function () {
    var regi = volt(); if (regi) { uj = false; return regi; }
    var r = { src: 'Webshop', status: pay === 'cod' || pay === 'onsite' ? 'Új' : 'Fizetésre vár', name: cust.name, email: cust.email, phone: cust.phone, country: 'HU', lang: en ? 'en' : 'hu',
      sub: sub, shipFee: shipFee, codFee: codFee, total: total, cur: 'HUF', pay: label_(cfg.payment[pay]), ship: label_(cfg.shipping[ship]), carrier: apt ? 'foxpost' : '', apt: apt ? apt.id : '', aptName: apt ? apt.name : '',
      billing: bill.zip + ' ' + bill.city + ', ' + bill.addr, company: bill.company, tax: bill.tax, regular: o.regular ? 'igen' : '', note: order.note, accepted: str_(o.accepted.at, 40) || new Date().toISOString(), rid: rid, stock: 'igen' };
    var tetel = lines.map(function (l) { return { type: l.type, item: l.no, name: l.name, cond: '', qty: l.qty, price: Math.round(l.price / l.qty * 100) / 100 }; });
    ujRendeles_(r, tetel, 'Webshop'); keszletEgyeztet_(r, tetel);
    cache.put(ujj, r.no, 1800); cache.put('rl:' + cust.email, '1', 30);
    try { addMarketing_(cust.email, cust.name, 'rendelés: ' + r.no, o.marketing, en); } catch (err) { hiba_('ajánlatok', err); }
    return r.no;
  });
  if (!uj) return { ok: true, orderNo: order.no };

  // ---- levelek és készlet: hibájuk a már elmentett rendelést nem érinti ----
  try { sendConfirmation_(order); } catch (err) { hiba_('visszaigazolás', err); naplo_(order.no, 'Rendszer', 'A visszaigazoló levél nem ment el'); }
  try {
    GmailApp.sendEmail(prop_('OWNER_EMAIL') || ELADO.email, 'Új rendelés: ' + order.no + ' – ' + ft_(total), orderText_(order, false) + '\n\nRendeléskezelő: ' + SITE + '/befektetoknek.html' +
      '\n\nTeendő: 48 órán belül elfogadó visszaigazolás.');
  } catch (err) { hiba_('értesítő levél', err); }
  try { keszletFuttat_(order.no, 15e3); } catch (err) { hiba_('készlet', err); }   // ami most nem fér bele, azt az időzítő befejezi
  return { ok: true, orderNo: order.no };
}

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
  if (!name || !phone || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: en ? 'Missing name, e-mail or phone.' : 'Hiányzó név, e-mail vagy telefonszám.' };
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
  sh.appendRow([new Date(), szoveg_(name), szoveg_(email), szoveg_(phone), szoveg_(text), known, szoveg_(str_(o.note, 500)), en ? 'en' : 'hu', 'új']);
  cache.put('rq:' + email, '1', 30);
  try {
    if (!eladoHiany_().length) GmailApp.sendEmail(email, en ? 'We received your minifigure order' : 'Megkaptuk a figura-rendelésed',
      (en ? 'Hi ' + name + ',\n\nThanks! We received your list:\n\n' + text + '\n\nWe will get back to you soon with availability and a quote. Nothing is charged until you confirm.\n\nMatthew\'s Fig Supply Co.'
          : 'Kedves ' + name + '!\n\nKöszönjük, megkaptuk a listádat:\n\n' + text + '\n\nHamarosan jelentkezünk az elérhetőséggel és az árajánlattal. Amíg nem hagyod jóvá, semmit nem rendelünk meg és nem számlázunk.\n\nMatthew\'s Fig Supply Co.'),
      { name: MARKA, replyTo: ELADO.email });
    if (prop_('OWNER_EMAIL')) GmailApp.sendEmail(prop_('OWNER_EMAIL'), 'Figura-rendelés: ' + name + (known ? ' – raktárról ' + ft_(known) : ''),
      name + '\n' + email + '\n' + phone + '\n\n' + text + (o.note ? '\n\nMegjegyzés: ' + str_(o.note, 500) : '') + '\n\nTáblázat: ' + ss.getUrl(),
      { replyTo: email });
  } catch (err) { hiba_('levél', err); }
  return { ok: true };
}

function handleNotify_(o, en) {
  var c = o.customer || {}, name = str_(c.name, 120), email = str_(c.email, 160).toLowerCase(), no = str_(o.no, 40), title = str_(o.name, 200);
  if (!name || !no || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: en ? 'Missing name or e-mail.' : 'Hiányzó név vagy e-mail.' };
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
      en ? 'Hi ' + name + ',\n\nThanks! We will e-mail you as soon as ' + sn + ' ' + title + ' is back in stock at ' + SITE + '.\n\nIf you no longer want this, just reply to this e-mail.\n\nMatthew\'s Fig Supply Co.'
         : 'Kedves ' + name + '!\n\nKöszönjük! E-mailben értesítünk, amint a(z) ' + sn + ' ' + title + ' újra elérhető lesz a ' + SITE + ' oldalon.\n\nHa már nem kéred, csak válaszolj erre a levélre, és töröljük a kérésedet.\n\nMatthew\'s Fig Supply Co.',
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

function label_(o) { return o ? (o.label_hu || '') : ''; }

function orderText_(o, en) {
  var L = [];
  L.push((en ? 'Order number: ' : 'Rendelésszám: ') + o.no);
  L.push((en ? 'Buyer: ' : 'Vevő: ') + o.cust.name + ', ' + o.cust.email + ', ' + o.cust.phone);
  o.lines.forEach(function (l) { L.push('  ' + l.qty + ' × ' + l.no + ' ' + l.name + ' – ' + ft_(l.price)); });
  L.push((en ? 'Delivery: ' : 'Szállítás: ') + label_(o.cfg.shipping[o.ship]) + (o.apt ? ' – ' + o.apt.name : '') + ' – ' + ft_(o.shipFee));
  if (o.codFee) L.push((en ? 'COD fee: ' : 'Utánvét díja: ') + ft_(o.codFee));
  L.push((en ? 'Payment: ' : 'Fizetés: ') + label_(o.cfg.payment[o.pay]) + (o.regular ? ' (törzsvásárló)' : ''));
  L.push((en ? 'Billing: ' : 'Számlázás: ') + (o.bill.company ? o.bill.company + ', ' : '') + o.bill.zip + ' ' + o.bill.city + ', ' + o.bill.addr + (o.bill.tax ? ', ' + o.bill.tax : ''));
  if (o.note) L.push((en ? 'Note: ' : 'Megjegyzés: ') + o.note);
  L.push((en ? 'TOTAL: ' : 'VÉGÖSSZEG: ') + ft_(o.total));
  return L.join('\n');
}

function payText_(o, en) {
  var acc = prop_('BANK_ACCOUNT'), bank = prop_('BANK_NAME');
  switch (o.pay) {
    case 'transfer': return en
      ? 'Please transfer ' + ft_(o.total) + ' to ' + ELADO.nev + (bank ? ' (' + bank + ')' : '') + ', account ' + acc + ', reference: ' + o.no + '. We ship once the payment arrives.'
      : 'Kérjük, utald át a ' + ft_(o.total) + ' összeget: kedvezményezett ' + ELADO.nev + (bank ? ' (' + bank + ')' : '') + ', számlaszám ' + acc + ', közlemény: ' + o.no + '. A terméket a jóváírás után adjuk fel.';
    case 'card': return en
      ? 'We will send you a link to Stripe\'s secure payment page in a separate e-mail. Your card details never reach us.'
      : 'A Stripe biztonságos fizetőoldalának linkjét külön e-mailben küldjük. A kártyaadataid hozzánk nem jutnak el.';
    case 'cod': return en
      ? 'Cash on delivery is for regular customers: we approve it in our acceptance e-mail. You pay by card at the Foxpost locker.'
      : 'Az utánvét törzsvásárlóknak szól: az elfogadó visszaigazolásban jóváhagyjuk. A Foxpost-automatánál bankkártyával fizetsz.';
    default: return en ? 'You pay in cash or by card when you pick up the order.' : 'Átvételkor készpénzzel vagy kártyával fizetsz.';
  }
}

function sendConfirmation_(o) {
  var en = o.en, m = o.cfg.manufacturer || {};
  var rows = o.lines.map(function (l) {
    return '<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">' + l.qty + ' ×</td><td style="padding:6px 8px;border-bottom:1px solid #eee">' + esc_(l.no.replace(/-1$/, '')) + ' ' + esc_(l.name) +
      '</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">' + ft_(l.price) + '</td></tr>';
  }).join('');
  var sumRow = function (a, b, strong) { return '<tr><td></td><td style="padding:4px 8px;text-align:right">' + (strong ? '<b>' + a + '</b>' : a) + '</td><td style="padding:4px 8px;text-align:right;white-space:nowrap">' + (strong ? '<b>' + b + '</b>' : b) + '</td></tr>'; };
  var html = '<div style="font-family:Arial,sans-serif;font-size:15px;color:#15170f;max-width:640px">' +
    '<h2 style="color:#12321b">' + (en ? 'We have received your order' : 'Megkaptuk a rendelésedet') + ' – ' + o.no + '</h2>' +
    '<p>' + (en ? 'Dear ' : 'Kedves ') + esc_(o.cust.name) + '!</p>' +
    '<p>' + (en ? 'Thank you for your order. This e-mail confirms that it has arrived. We will send our acceptance (which forms the contract) within 48 hours.'
      : 'Köszönjük a rendelésedet! Ez az e-mail a rendelés beérkezését igazolja vissza. Az elfogadó visszaigazolást – amellyel a szerződés létrejön – 48 órán belül küldjük.') + '</p>' +
    '<table style="border-collapse:collapse;width:100%">' + rows +
    sumRow(en ? 'Subtotal' : 'Részösszeg', ft_(o.sub)) +
    sumRow((en ? 'Delivery: ' : 'Szállítás: ') + esc_(label_(o.cfg.shipping[o.ship])), o.shipFee ? ft_(o.shipFee) : (en ? 'free' : 'ingyenes')) +
    (o.codFee ? sumRow(en ? 'COD fee' : 'Utánvét díja', ft_(o.codFee)) : '') +
    sumRow(en ? 'Total' : 'Fizetendő összesen', ft_(o.total), true) + '</table>' +
    (o.apt ? '<p><b>' + (en ? 'Foxpost locker' : 'Foxpost-automata') + ':</b> ' + esc_(o.apt.name) + '</p>' : '') +
    '<p><b>' + (en ? 'Payment' : 'Fizetés') + ':</b> ' + esc_(label_(o.cfg.payment[o.pay])) + '<br>' + esc_(payText_(o, en)) + '</p>' +
    '<p><b>' + (en ? 'Billing' : 'Számlázás') + ':</b> ' + esc_((o.bill.company ? o.bill.company + ', ' : '') + o.bill.zip + ' ' + o.bill.city + ', ' + o.bill.addr + (o.bill.tax ? ', ' + o.bill.tax : '')) + '</p>' +
    (o.note ? '<p><b>' + (en ? 'Note' : 'Megjegyzés') + ':</b> ' + esc_(o.note) + '</p>' : '') +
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
