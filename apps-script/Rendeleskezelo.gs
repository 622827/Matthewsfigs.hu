/**
 * Rendeléskezelő – a rendelések közös táblája, a belépés, az admin felület API-ja, a vevőnek menő levél,
 * a nyilvános rendeléskereső és a beállítás. A webshop pénztára: Code.gs, a fizetés és a nyitás: Fizetes.gs, a BrickLink: BrickLink.gs, a csomagok: Foxpost.gs.
 *
 * Minden rendelés egy sor a „Rendelések” lapon, bárhonnan jött. A lapokat a fejléc szövege alapján olvassuk,
 * ezért az oszlopok áthelyezhetők, és saját oszlop is felvehető melléjük; a fejlécet átnevezni nem szabad.
 *
 * Titok nincs a kódban: a kulcsok a Projektbeállítások → Szkripttulajdonságok között vannak (beallitas() felsorolja őket).
 */

// ---------- a lapok ----------
// típus: t szöveg, n szám, d időpont
const LAPOK = {
  rend: { nev: 'Rendelések', cols: [
    ['no', 'Rendelésszám', 't'], ['src', 'Forrás', 't'], ['date', 'Dátum', 'd'], ['status', 'Állapot', 't'], ['name', 'Név', 't'],
    ['phone', 'Telefon', 't'], ['email', 'E-mail', 't'], ['addr', 'Cím', 't'], ['country', 'Ország', 't'], ['itemsText', 'Tételek', 't'], ['pcs', 'Darab', 'n'],
    ['sub', 'Részösszeg', 'n'], ['shipFee', 'Szállítási díj', 'n'], ['codFee', 'Egyéb díj', 'n'], ['total', 'Végösszeg', 'n'], ['cur', 'Pénznem', 't'],
    ['pay', 'Fizetési mód', 't'], ['paidAt', 'Fizetve', 'd'], ['ship', 'Szállítási mód', 't'], ['carrier', 'Futár', 't'], ['track', 'Csomagszám', 't'],
    ['apt', 'Célautomata', 't'], ['aptName', 'Célautomata neve', 't'], ['shippedAt', 'Feladva', 'd'], ['dropApt', 'Feladási automata', 't'],
    ['note', 'Megjegyzés', 't'], ['ext', 'Külső azonosító', 't'], ['lang', 'Nyelv', 't'], ['mailOn', 'Levél a vevőnek', 't'], ['mailState', 'Levél állapota', 't'], ['mailAt', 'Levél elküldve', 'd'],
    ['stock', 'Készletlevonás', 't'], ['billing', 'Számlázási cím', 't'], ['company', 'Cégnév', 't'], ['tax', 'Adószám', 't'], ['regular', 'Törzsvásárló', 't'],
    ['accepted', 'ÁSZF + adatkezelés elfogadva', 't'], ['hand', 'Kézzel módosítva', 't'], ['statusAt', 'Állapot ideje', 'd'], ['updated', 'Frissítve', 'd'], ['created', 'Rögzítve', 'd'],
    ['keys', 'Keresőszámok (gépi)', 't'], ['clfox', 'Futár belső száma (gépi)', 't'], ['fxStatus', 'Csomagállapot (gépi)', 't'], ['fxHist', 'Csomagelőzmény (gépi)', 't'], ['fxAt', 'Csomag ellenőrizve (gépi)', 'd'],
    ['blStatus', 'BrickLink állapot (gépi)', 't'], ['blSig', 'BrickLink ellenőrző (gépi)', 't'], ['blDetail', 'BrickLink részletek (gépi)', 'd'],
    ['rid', 'Kérésazonosító (gépi)', 't'], ['labelRid', 'Címkekérés (gépi)', 't'], ['anon', 'Személyes adatok törölve', 'd'],
    ['dzip', 'Irányítószám', 't'], ['dcity', 'Település', 't'], ['dstreet', 'Utca, házszám', 't'], ['acceptedAt', 'Elfogadó levél elküldve', 'd'], ['invoice', 'Számlaszám', 't'], ['invAt', 'Számla kiállítva', 'd'],
    ['payBy', 'Fizetési határidő', 'd'], ['remindAt', 'Emlékeztető elküldve', 'd'], ['payIssue', 'Fizetési gond', 't'], ['refund', 'Visszatérítve', 'n'], ['test', 'Próbarendelés', 't'],
    ['kind', 'Szállítás fajtája (gépi)', 't'], ['shipKey', 'Szállítás kulcsa (gépi)', 't'], ['payKind', 'Fizetés fajtája (gépi)', 't'], ['cancelBy', 'Lemondás oka (gépi)', 't'],
    ['stripeId', 'Stripe-fizetőoldal (gépi)', 't'], ['stripePi', 'Stripe-fizetés (gépi)', 't'], ['stripeState', 'Stripe-állapot (gépi)', 't'], ['mails', 'Kiküldött levelek (gépi)', 't']] },
  tetel: { nev: 'Rendelt tételek', cols: [['no', 'Rendelésszám', 't'], ['line', 'Sor', 't'], ['type', 'Típus', 't'], ['item', 'Cikkszám', 't'], ['name', 'Megnevezés', 't'],
    ['cond', 'Új/használt', 't'], ['qty', 'Darab', 'n'], ['price', 'Egységár', 'n']] },
  mozg: { nev: 'Készletmozgások', cols: [['id', 'Azonosító', 't'], ['no', 'Rendelésszám', 't'], ['line', 'Sor', 't'], ['type', 'Típus', 't'], ['item', 'Cikkszám', 't'], ['cond', 'Új/használt', 't'],
    ['lot', 'BrickLink-tétel', 't'], ['delta', 'Változás', 'n'], ['before', 'Előtte', 'n'], ['after', 'Utána', 'n'], ['state', 'Állapot', 't'], ['at', 'Időpont', 'd'], ['err', 'Hiba', 't'],
    ['of', 'Ennek a visszavonása', 't'], ['tries', 'Próbálkozás', 'n']] },
  torzs: { nev: 'Törzsvásárlók', cols: [['email', 'E-mail', 't'], ['phone', 'Telefon', 't'], ['state', 'Törzsvásárló', 't'], ['at', 'Mikor', 'd'], ['who', 'Ki jelölte', 't']] },
  fiok: { nev: 'Fiókok', cols: [['uid', 'Azonosító', 't'], ['email', 'E-mail', 't'], ['at', 'Igazolva', 'd']] },
  ell: { nev: 'Elállások', cols: [['id', 'Azonosító', 't'], ['at', 'Beérkezett', 'd'], ['name', 'Név', 't'], ['email', 'E-mail', 't'], ['contract', 'Rendelés (ahogy a vevő írta)', 't'], ['items', 'Termékek', 't'], ['note', 'Megjegyzés', 't'], ['lang', 'Nyelv', 't'], ['no', 'Rendelésszám', 't'], ['match', 'Egyezés', 't'],
    ['state', 'Állapot', 't'], ['refundBy', 'Visszatérítés határideje', 'd'], ['sentAt', 'Igazolás elküldve', 'd'], ['goodsAt', 'Áru visszaért', 'd'], ['refundAt', 'Visszatérítve', 'd'], ['closed', 'Lezárás', 't'], ['rid', 'Kérésazonosító (gépi)', 't']] },
  naplo: { nev: 'Napló', cols: [['at', 'Időpont', 'd'], ['no', 'Rendelésszám', 't'], ['who', 'Ki', 't'], ['what', 'Esemény', 't'], ['info', 'Részlet', 't']] },
  hozzaf: { nev: 'Hozzáférési napló', cols: [['at', 'Időpont', 'd'], ['who', 'Ki', 't'], ['role', 'Minőség', 't'], ['what', 'Mit tett', 't'], ['no', 'Rendelésszám', 't']] }
};
const ALLAPOTOK = ['Új', 'Fizetésre vár', 'Fizetve', 'Csomagolva', 'Feladva', 'Úton', 'Átvehető', 'Átvéve', 'Lemondva'];
const FORRASOK = ['BrickLink', 'Webshop', 'Facebook', 'Személyes', 'Vinted', 'Egyéb'];
const FIGYELJ = { fizetes: 3, feladas: 2, automata: 5, automataElott: 2 };   // napok; a Foxpost-automata 5 napig őrzi a csomagot (Foxpost ÁSZF 9.2.)
const NAP = 864e5;

var SS_ = null, LAP_ = {}, ZAR_ = 0, KI_ = 'Rendszer', SZEREP_ = '';   // a belépett felhasználó neve, és hogy az eladóhoz vagy a lebonyolítóhoz tartozik
function ss_() { return SS_ || (SS_ = prop_('SHEET_ID') ? SpreadsheetApp.openById(prop_('SHEET_ID')) : SpreadsheetApp.getActiveSpreadsheet()); }
function hiba_(hol, err) { console.error(hol + ': ' + String(err && err.message || err).replace(/[^\s@]+@[^\s@]+/g, '(e-mail)').slice(0, 300)); }   // vásárlói adat nem kerülhet a naplóba
/** Írás előtt mindig ezen át: egyszerre csak egy futás ír. A flush a zár elengedése előtt kell, különben a következő futás a régi adatot látná. */
function zarban_(fn) {
  if (ZAR_) return fn();
  var lock = LockService.getScriptLock();
  lock.waitLock(25000); ZAR_ = 1;
  try { return fn(); } finally { ZAR_ = 0; try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}

function lap_(k) {
  if (LAP_[k]) return LAP_[k];
  var def = LAPOK[k], ss = ss_(), sh = ss.getSheetByName(def.nev), heads = def.cols.map(function (c) { return c[1]; });
  if (!ZAR_) {   // hiányzó lapot vagy oszlopot csak zárban hozunk létre, hogy két egyszerre induló futás ne duplázza meg
    var fej = sh && sh.getLastRow() > 0 ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String) : [];
    if (heads.some(function (h) { return fej.indexOf(h) < 0; })) return zarban_(function () { return lap_(k); });
  }
  if (sh && k === 'rend' && sh.getLastRow() > 0 && String(sh.getRange(1, 1).getValue()) === 'Időpont') {   // a webshop első változatának fejléce
    if (sh.getLastRow() > 1) sh.setName('Rendelések (régi)'); else sh.setName('Rendelések (régi, üres)');
    sh = null;
  }
  if (!sh) sh = ss.insertSheet(def.nev);
  if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, heads.length).setValues([heads]); sh.setFrozenRows(1); }
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), idx = {}, type = {};
  def.cols.forEach(function (c) {
    var i = head.indexOf(c[1]);
    if (i < 0) { i = head.length; head.push(c[1]); sh.getRange(1, i + 1).setValue(c[1]); }
    idx[c[0]] = i; type[c[0]] = c[2];
  });
  return (LAP_[k] = { sh: sh, idx: idx, type: type, n: head.length, keys: def.cols.map(function (c) { return c[0]; }) });
}
/** Érték → cella. A szöveg elé tett aposztróf miatt a táblázat soha nem futtatja képletként (=, +, -, @), és nem alakítja számmá vagy dátummá. */
function cella_(v, t) {
  if (t === 'n') return v === '' || v == null || !isFinite(Number(v)) ? '' : Number(v);
  if (t === 'd') return v ? new Date(v) : '';
  return szoveg_(v);
}
function szoveg_(v) { var s = String(v == null ? '' : v).slice(0, 45000); return s === '' ? '' : "'" + s; }
function ertek_(v, t) {
  var isD = Object.prototype.toString.call(v) === '[object Date]';
  if (t === 'n') return v === '' || v == null || !isFinite(Number(v)) ? null : Number(v);
  if (t === 'd') { if (v === '' || v == null) return null; var d = isD ? v : new Date(v); return isNaN(d) ? null : d; }
  return isD ? Utilities.formatDate(v, 'Europe/Budapest', 'yyyy-MM-dd') : String(v == null ? '' : v);
}
function obj_(L, row) { var o = {}; L.keys.forEach(function (k) { o[k] = ertek_(row[L.idx[k]], L.type[k]); }); return o; }
function mind_(L) { var n = L.sh.getLastRow() - 1; return n < 1 ? [] : L.sh.getRange(2, 1, n, L.n).getValues(); }
function oszlop_(L, k) { var n = L.sh.getLastRow() - 1; return n < 1 ? [] : L.sh.getRange(2, L.idx[k] + 1, n, 1).getValues().map(function (r) { return String(r[0]); }); }
function hozzafuz_(L, list) {
  if (!list.length) return;
  var rows = list.map(function (o) { var a = []; for (var i = 0; i < L.n; i++) a.push(''); L.keys.forEach(function (k) { a[L.idx[k]] = cella_(o[k], L.type[k]); }); return a; });
  var from = L.sh.getLastRow() + 1, need = from + rows.length - 1 - L.sh.getMaxRows();
  if (need > 0) L.sh.insertRowsAfter(L.sh.getMaxRows(), need);
  L.sh.getRange(from, 1, rows.length, L.n).setValues(rows);
}
/** Csak a megváltozott cellákat írja, így a saját oszlopok érintetlenek maradnak. */
function modosit_(L, r, o, patch) {
  var ch = [];
  Object.keys(patch).forEach(function (k) {
    if (!(k in L.idx)) return;
    var uj = cella_(patch[k], L.type[k]), regi = cella_(o[k], L.type[k]);
    if (L.type[k] === 'd' ? (+uj || 0) === (+regi || 0) : uj === regi) return;
    L.sh.getRange(r, L.idx[k] + 1).setValue(uj); o[k] = ertek_(L.type[k] === 't' ? String(patch[k] == null ? '' : patch[k]) : patch[k], L.type[k]); ch.push(k);
  });
  return ch;
}
/** A naplókba vásárlói adat (név, elérhetőség, cím) soha nem kerül, csak rendelésszám és esemény. Az appendRow zár nélkül is biztonságos. */
function naplo_(no, who, what, info) { sorNaplo_('naplo', { at: new Date(), no: no, who: who, what: what, info: info || '' }); }
function hozzafer_(what, no) { sorNaplo_('hozzaf', { at: new Date(), who: KI_, role: SZEREP_, what: what, no: no || '' }); }
function sorNaplo_(k, o) { var L = lap_(k), a = []; for (var i = 0; i < L.n; i++) a.push(''); L.keys.forEach(function (c) { a[L.idx[c]] = cella_(o[c], L.type[c]); }); L.sh.appendRow(a); }

// ---------- a rendelés ----------
/** Ugyanaz, mint a rendeles.js norm() és a packages.py track_norm(): szóköz, kötőjel, # és a BL előtag nem számít. */
function norm_(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(?:BRICKLINK|BL)(?=\d)/, ''); }
function kulcsok_(o) {
  var a = [o.no, o.ext, o.track, o.clfox].map(norm_).filter(function (x, i, l) { return x.length >= 5 && l.indexOf(x) === i; });
  return a.length ? '|' + a.join('|') + '|' : '';
}
function rang_(s) { return ALLAPOTOK.indexOf(s); }
function nyitott_(s) { return s !== 'Átvéve' && s !== 'Lemondva'; }
function rendIr_(L, r, o, patch) {
  var n = {}; Object.keys(o).forEach(function (k) { n[k] = o[k]; }); Object.keys(patch).forEach(function (k) { n[k] = patch[k]; });
  patch.keys = kulcsok_(n);
  if ('status' in patch && patch.status !== o.status && !patch.statusAt) patch.statusAt = new Date();
  var ch = modosit_(L, r, o, patch);
  if (ch.length) modosit_(L, r, o, { updated: new Date() });
  return ch;
}
function rendSor_(L, no) { var a = oszlop_(L, 'no'); for (var i = a.length - 1; i >= 0; i--) if (a[i] === no) return i + 2; return 0; }
function rendOlvas_(L, r) { return obj_(L, L.sh.getRange(r, 1, 1, L.n).getValues()[0]); }
function rend_(no) {
  var L = lap_('rend'), r = rendSor_(L, String(no || ''));
  if (!r) throw new Kerdes_('Nincs ilyen rendelés.');
  return { L: L, r: r, o: rendOlvas_(L, r) };
}
function kulcsSor_(L, n) { var a = oszlop_(L, 'keys'); for (var i = a.length - 1; i >= 0; i--) if (a[i].indexOf('|' + n + '|') > -1) return i + 2; return 0; }
/** A felhasználónak szánt hiba: a szövege megjelenhet a felületen. */
function Kerdes_(msg, code) { this.message = msg; this.code = code || ''; this.kerdes = true; }

function veletlen_(n) {
  var abc = 'ACDEFGHJKLMNPQRTUVWXY3479', out = '';   // 25 jel, összetéveszthetők nélkül (0/O, 1/I, 2/Z, 5/S, 6/G, 8/B)
  while (out.length < n) Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid()).forEach(function (b) {
    b = b & 255; if (b < 250 && out.length < n) out += abc.charAt(b % 25); });
  return out;
}
/** MF-0001, MF-0002 … folyamatosan. A próbarendelésnek saját sora van (PR-0001). Csak zárban hívható. A szám kitalálható, ezért a nyilvános kereső személyes adatot, tételt és árat soha nem mutat. */
function ujSzam_(teszt) {
  var P = PropertiesService.getScriptProperties(), k = teszt ? 'SEQ_PROBA' : 'SEQ', volt = oszlop_(lap_('rend'), 'no'), n = Number(P.getProperty(k) || 0), elo = teszt ? 'PR-' : 'MF-', no;
  do { n++; no = elo + (n < 10000 ? ('000' + n).slice(-4) : n); } while (volt.indexOf(no) > -1);   // ha a számláló elveszne, akkor sem adunk ki kétszer egy számot
  P.setProperty(k, String(n)); return no;
}
/** Az imént felvett, fizetőoldal nélkül maradt rendelés eltüntetése. Ha közben nem jött másik, a száma is felszabadul, így nem lesz hézag. */
function rendelesVissza_(no) {
  zarban_(function () {
    var x = rend_(no); if (x.o.paidAt || x.o.stripeId) return;
    var P = PropertiesService.getScriptProperties(), m = /^(MF|PR)-(\d+)$/.exec(no), k = m && (m[1] === 'PR' ? 'SEQ_PROBA' : 'SEQ');
    if (m && Number(P.getProperty(k)) === Number(m[2])) { tetelIr_(no, []); x.L.sh.deleteRows(x.r, 1); P.setProperty(k, String(Number(m[2]) - 1)); naplo_('', 'Rendszer', 'Sikertelen megrendelés törölve', 'a száma újra kiosztható'); }
    else { rendIr_(x.L, x.r, x.o, { status: 'Lemondva', cancelBy: 'hiba', rid: '' }); naplo_(no, 'Rendszer', 'Lemondva', 'nem készült el a fizetőoldal'); }
  });
}
function tetelSzoveg_(items) { return items.map(function (l) { return l.qty + ' × ' + (l.item ? l.item.replace(/-1$/, '') + ' ' : '') + l.name; }).join('\n').slice(0, 20000); }
/** Egy rendelés sorai egy másik lapról: csak a számoszlopot és a találatokat olvassa be, nem az egész lapot. */
function sorai_(k, no) {
  var L = lap_(k), a = oszlop_(L, 'no'), out = [];
  for (var i = 0; i < a.length; i++) if (a[i] === no) {
    var j = i; while (j + 1 < a.length && a[j + 1] === no) j++;
    L.sh.getRange(i + 2, 1, j - i + 1, L.n).getValues().forEach(function (r, n) { var o = obj_(L, r); o.row = i + 2 + n; out.push(o); });
    i = j;
  }
  return out;
}
function tetelek_(no) { return sorai_('tetel', no); }
/** A rendelés tételeinek cseréje. A meglévő sorok a sorazonosítójukat megtartják, mert a készletmozgások erre hivatkoznak. */
function tetelIr_(no, items, uj) {
  var L = lap_('tetel');
  if (!uj) {
    var a = oszlop_(L, 'no');
    for (var i = a.length - 1; i >= 0; i--) if (a[i] === no) { var j = i; while (j > 0 && a[j - 1] === no) j--; L.sh.deleteRows(j + 2, i - j + 1); i = j; }
  }
  hozzafuz_(L, items.map(function (x) { return { no: no, line: x.line, type: x.type, item: x.item, name: x.name, cond: x.cond, qty: x.qty, price: x.price }; }));
}
/** Új rendelés mentése. Csak zárban hívható; o.no nélkül saját számot kap. */
function ujRendeles_(o, items, who) {
  var L = lap_('rend'), now = new Date();
  o.no = o.no || ujSzam_(!!o.test);
  items.forEach(function (x, i) { x.line = 'T' + (i + 1); });
  o.date = o.date || now; o.created = o.updated = now; o.statusAt = o.statusAt || now; o.status = o.status || 'Új';
  o.itemsText = tetelSzoveg_(items); o.pcs = items.reduce(function (s, x) { return s + (x.qty || 0); }, 0);
  o.mailOn = o.mailOn || 'igen'; o.keys = kulcsok_(o);
  tetelIr_(o.no, items, true); hozzafuz_(L, [o]);
  naplo_(o.no, who, 'Rögzítve', o.src);
  return o.no;
}

// ---------- belépés ----------
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function egyezik_(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
/** Legfeljebb `max` hívás `sec` másodpercenként (mindenkire együtt: az Apps Script nem látja az IP-címet). */
function korlat_(nev, max, sec) {
  var c = CacheService.getScriptCache(), k = 'k:' + nev + ':' + Math.floor(Date.now() / (sec * 1000)), n = Number(c.get(k) || 0) + 1;
  c.put(k, String(n), sec * 2); return n <= max;
}
/** Felhasználók: ADMIN_USER_1, ADMIN_USER_2 … = „Név; elado; lenyomat” vagy „Név; lebonyolito; lenyomat”. A jelszó sehol sincs meg, csak a belőle számolt kulcs lenyomata. */
function userek_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(all).filter(function (k) { return /^ADMIN_USER_\w+$/.test(k); }).map(function (k) {
    var m = /^\s*([^;]{1,40}?)\s*;\s*(elad[oó]|lebonyol[ií]t[oó])\s*;\s*([0-9a-fA-F]{64})\s*$/i.exec(all[k]);
    return m ? { name: m[1], role: /^e/i.test(m[2]) ? 'eladó' : 'lebonyolító', hash: m[3].toLowerCase() } : null; }).filter(Boolean);
}
/** A böngésző a jelszóból számolt kulcsot küldi (PBKDF2). 8 hibás próbálkozás után 15 percig senki nem léphet be. */
function belep_(o) {
  if (o.idToken) return belepGoogle_(o.idToken);
  return zarban_(function () {
    var us = userek_(), c = CacheService.getScriptCache(), f = Number(c.get('lf') || 0), h = sha_(String(o.token || '')), u = null;
    if (!us.length) return { ok: false, code: 'setup', error: 'A rendeléskezelőhöz még nincs beállítva felhasználó.' };
    if (f >= 8) return { ok: false, code: 'throttle', error: 'Túl sok hibás próbálkozás. Várj 15 percet.' };
    us.forEach(function (x) { if (egyezik_(h, x.hash)) u = x; });
    if (!u) { c.put('lf', String(f + 1), 900); return { ok: false, code: 'bad', error: 'Ez a jelszó nem nyitja a rendeléskezelőt.' }; }
    c.remove('lf'); return munkamenet_(u);
  });
}
function munkamenet_(u) {
  var s = sha_(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid());
  CacheService.getScriptCache().put('s:' + sha_(s), JSON.stringify({ t: Date.now(), h: u.hash }), 3600);
  KI_ = u.name; SZEREP_ = u.role; hozzafer_('Belépett');
  return { ok: true, session: s, user: u.name, role: u.role };
}
/*
 * Google-belépés: a böngésző a tulajdonos friss Firebase-igazolását küldi, és azt a Google-lel ellenőriztetjük (mint a
 * backend/levelkuldo; jelszavas vásárlói fiókkal nem nyílik meg, akkor sem, ha ugyanaz a cím). Így jelszót és jelszóból számolt kulcsot sehol nem kell eltárolni. Csak ez az egy cím léphet be így;
 * az ADMIN_GOOGLE tulajdonsággal másik cím adható meg, a „nem” érték kikapcsolja.
 */
const FIREBASE_KULCS = 'AIzaSyCd-AJnVCw2vX-EQwgF3nRPzbTq8kr902U', FIREBASE_PROJEKT = 'matthewsfigs';   // nyilvános webes azonosítók, nem titkok
function googleUser_() { var m = (prop_('ADMIN_GOOGLE') || 'csikos.mate.ovb@gmail.com').trim().toLowerCase(); return MAIL_JO.test(m) ? { name: 'Google: ' + m.split('@')[0], role: 'eladó', hash: 'g:' + m, mail: m } : null; }
/** A Firebase-igazolás ellenőrzése a Google-nél: { uid, mail, google, ido } vagy null. google: ezzel a belépéssel tényleg a Google igazolta a címet. */
function firebase_(token, keret) {
  if (typeof token !== 'string' || token.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  // olcsó előszűrés, hogy szemét hívások ne jussanak el a Google-ig; az aláírást a Google ellenőrzi
  var p = token.split('.')[1], c = json_(Utilities.newBlob(Utilities.base64DecodeWebSafe(p + '==='.slice(0, (4 - p.length % 4) % 4))).getDataAsString(), {});
  if (c.aud !== FIREBASE_PROJEKT || !(c.exp * 1000 > Date.now()) || !korlat_(keret, 60, 60)) return null;
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_KULCS, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ idToken: token }) });
  if (r.getResponseCode() >= 500) throw new Kerdes_('A Google most nem válaszol. Próbáld újra.', 'net');
  var a = r.getResponseCode() === 200 && (json_(r.getContentText(), {}).users || [])[0], mail = a && typeof a.email === 'string' ? a.email.toLowerCase() : '';
  if (!a || a.disabled || !MAIL_JO.test(mail) || !a.localId || String(c.email || '').toLowerCase() !== mail || Number(a.validSince || 0) > Number(c.auth_time || 0)) return null;   // jelszócsere előtti belépés sem jó
  var g = (c.firebase || {}).sign_in_provider === 'google.com' && a.emailVerified === true && (a.providerUserInfo || []).some(function (x) { return x.providerId === 'google.com' && String(x.email).toLowerCase() === mail; });
  return { uid: String(a.localId), mail: mail, google: g, jelszo: (a.providerUserInfo || []).some(function (x) { return x.providerId === 'password'; }) };
}
function belepGoogle_(token) {
  var nem = { ok: false, code: 'google', error: 'Ezzel a Google-fiókkal nem nyitható meg a rendeléskezelő. Lépj ki, és lépj be jelszóval.' }, u = googleUser_();
  var a = null; try { a = u && firebase_(token, 'google'); } catch (err) { if (err && err.kerdes) return { ok: false, code: 'net', error: err.message }; throw err; }
  if (!a || !a.google || a.mail !== u.mail) return nem;
  return zarban_(function () { return munkamenet_(u); });
}
/** Egy órányi tétlenség vagy 8 óra után újra be kell lépni; törölt felhasználó azonnal kiesik. */
function belepve_(s) {
  if (!/^[0-9a-f]{64}$/.test(String(s || ''))) return false;
  var c = CacheService.getScriptCache(), k = 's:' + sha_(s), v = json_(c.get(k), null), u = v && userek_().concat(googleUser_() || []).filter(function (x) { return x.hash === v.h; })[0];
  if (!u || Date.now() - v.t > 8 * 3600e3) { c.remove(k); return false; }
  c.put(k, JSON.stringify(v), 3600); KI_ = u.name; SZEREP_ = u.role; return true;
}
function proba_() { return prop_('DRY_RUN') !== 'false'; }

// ---------- az admin felület hívásai ----------
function admin_(o) {
  if (o.action === 'login') return belep_(o);
  if (!belepve_(o.session)) return { ok: false, code: 'auth', error: 'Lejárt a belépés.' };
  var f = ADMIN_.hasOwnProperty(o.action) ? ADMIN_[o.action] : null;
  if (!f) return { ok: false, error: 'Ismeretlen művelet.' };
  try {
    var r = f(o) || {}, n = NEZET_[o.action]; r.ok = true;
    if (n && !(o.action === 'list' && !o.meta)) hozzafer_(n, r.order ? r.order.no : String(o.no || '').slice(0, 60));
    return r;
  }
  catch (err) {
    if (err && err.kerdes) return { ok: false, error: err.message, code: err.code };
    hiba_('admin/' + o.action, err);
    return { ok: false, error: 'Nem sikerült. Próbáld újra.' };
  }
}
/** Ami vásárlói adatot mutat, kiad vagy módosít, az a „Hozzáférési napló” lapra is bekerül. */
const NEZET_ = { list: 'Rendeléslista megnyitva', order: 'Rendelés megnyitva', quick: 'Gyorskeresés', create: 'Rendelés rögzítve', save: 'Rendelés módosítva', status: 'Állapot módosítva', paid: 'Állapot módosítva', accept: 'Rendelés elfogadva', regular: 'Törzsvásárló jelölve', wants: 'Előrendelések megnyitva', invoice: 'Számla rögzítve', payment: 'Fizetés lekérdezve', issueDone: 'Fizetési gond lezárva', drop: 'Állapot módosítva', attach: 'Csomagszám hozzárendelve',
  mailPreview: 'Levél előnézete', mailSend: 'Levél küldése', label: 'Csomagcímke készítése', labelPdf: 'Csomagcímke letöltése', labelCancel: 'Csomag törlése', messages: 'Üzenetek megnyitva', refresh: 'Rendelés frissítve', follow: 'Rendelés frissítve',
  exportRows: 'Táblázat letöltve', packages: 'Csomaglista megnyitva', subjectExport: 'Vevő adatainak kiadása', subjectErase: 'Vevő adatainak törlése', retentionRun: 'Lejárt adatok törlése', stockFix: 'Készlet rendezve', withdrawals: 'Elállások megnyitva', withdrawalSet: 'Elállás módosítva', warranty: 'Jótállási jegy letöltése' };
const ADMIN_ = {
  logout: function (o) { CacheService.getScriptCache().remove('s:' + sha_(String(o.session))); },
  list: lista_,
  order: function (o) { return { order: reszlet_(rend_(o.no)) }; },
  create: letrehoz_,
  save: ment_,
  status: allapotot_,
  paid: function (o) { muvelet_(o.no, function (x) { fizetve_(x, KI_); }); stripeLezar_(String(o.no)); if (levonHaKell_(String(o.no)) && rend_(o.no).o.src === 'Webshop') levelKi_(String(o.no), 'fizetes'); return { order: reszlet_(rend_(o.no)) }; },
  accept: elfogad_, invoice: szamlaz_, regular: function (o) { return torzsJelol_(o); }, wants: function () { return { wants: kivansagok_() }; },
  payment: function (o) { var no = String(o.no); if (rend_(no).o.stripeState === 'nyitva') stripeEgyeztet_(no); var p = rend_(no).o.stripePi ? stripeReszlet_(no) : null; return { payment: p, order: reszlet_(rend_(no)) }; },
  issueDone: function (o) { return muvelet_(o.no, function (x) { rendIr_(x.L, x.r, x.o, { payIssue: '' }); naplo_(x.o.no, KI_, 'Fizetési gond lezárva'); }); },
  selfcheck: function () { return { check: onellenorzes_() }; },
  drop: feladva_,
  mailPreview: function (o) { var m = feladasLevel_(rend_(o.no).o); delete m.kepek; return { mail: m, dry: proba_() }; },
  mailSend: function (o) { var m = levelKuld_(String(o.no), !!o.again); return { mail: m, order: reszlet_(rend_(o.no)) }; },
  label: function (o) { return cimke_(o); }, labelPdf: function (o) { return { pdf: cimkePdf_(rend_(o.no).o.track) }; }, labelCancel: function (o) { return cimkeTorol_(o); },
  quick: gyors_, attach: csatol_,
  refresh: function (o) { frissit_(String(o.no)); return { order: reszlet_(rend_(o.no)) }; },
  messages: function (o) { var x = rend_(o.no).o; return { messages: x.src === 'BrickLink' ? blUzenetek_(x.ext) : [] }; },
  follow: function (o) { zarban_(function () { var x = rend_(o.no), m = kez_(x.o); delete m[o.field]; rendIr_(x.L, x.r, x.o, { hand: Object.keys(m).join(', '), blSig: '' }); });   // a kézi javítás elengedése
    frissit_(String(o.no)); return { order: reszlet_(rend_(o.no)) }; },
  stockPlan: function (o) { return { plan: (o.items || []).slice(0, 60).map(function (x) { return lotTerv_(x.type, String(x.item || ''), x.cond, darab_(x.qty)); }), dry: proba_() }; },
  stockFix: function (o) { return keszletRendez_(o); },   // a másik fájlban lévő függvényre csak híváskor hivatkozunk: a fájlok betöltési sorrendje így mindegy
  sync: function () { var r = blSzinkron_(60e3); fxMind_(40e3); keszletFuttat_(null, 20e3); return { sync: r }; },
  withdrawals: function () { return elallLista_(); }, withdrawalSet: function (o) { return elallAllit_(o); },
  warranty: function (o) { var b = jotJegy_(String(o.no), 0); if (!b) throw new Kerdes_('Ehhez a rendeléshez nem kell jótállási jegy.'); return { pdf: Utilities.base64Encode(b.getBytes()) }; },
  exportRows: export_,
  packages: csomagLista_,
  subjectExport: erintettKiad_, subjectErase: erintettTorol_,
  retention: function () { return { retention: lejart_(false) }; }, retentionRun: function () { return { retention: lejart_(true) }; },
  dry: function (o) { PropertiesService.getScriptProperties().setProperty('DRY_RUN', o.on === false ? 'false' : 'true'); naplo_('', KI_, o.on === false ? 'Éles mód bekapcsolva' : 'Próbaüzem bekapcsolva'); return { dry: proba_() }; }
};
function darab_(v) { var n = Math.floor(Number(v)); return n > 0 && n <= 9999 ? n : 0; }
function penz_(v) { if (v === '' || v == null) return null; var n = Number(v); return isFinite(n) && Math.abs(n) < 1e9 ? Math.round(n * 100) / 100 : null; }
function kez_(o) { var m = {}; String(o.hand || '').split(/,\s*/).forEach(function (k) { if (k) m[k] = 1; }); return m; }
/** A rendelés betöltése zárban, módosítás, majd a friss adatlap vissza. */
function muvelet_(no, fn) { zarban_(function () { fn(rend_(no)); }); return { order: reszlet_(rend_(no)) }; }

function ido_(d) { return d ? d.toISOString() : null; }
function json_(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
function rovid_(o) {
  return { no: o.no, src: o.src, ext: o.ext, date: ido_(o.date), name: o.name, status: o.status, total: o.total, cur: o.cur, pcs: o.pcs, items: o.itemsText.split('\n').slice(0, 2).join(' · ').slice(0, 160), more: Math.max(0, o.itemsText.split('\n').length - 2),
    paid: !!o.paidAt, test: !!o.test, inv: szamlaKell_(o), pay: o.pay, ship: o.ship, carrier: o.carrier, track: o.track, note: !!o.note };
}
function reszlet_(x) {
  var o = x.o, out = {}, no = o.no;
  ['no', 'src', 'ext', 'status', 'name', 'phone', 'email', 'addr', 'country', 'pcs', 'sub', 'shipFee', 'codFee', 'total', 'cur', 'pay', 'ship', 'carrier', 'track', 'apt', 'aptName', 'dropApt', 'note', 'lang', 'mailState',
    'billing', 'company', 'tax', 'regular', 'fxStatus', 'blStatus', 'stock', 'dzip', 'dcity', 'dstreet', 'kind', 'payKind', 'invoice', 'payIssue', 'refund', 'stripeState', 'test'].forEach(function (k) { out[k] = o[k]; });
  out.mails = o.mails;
  ['date', 'paidAt', 'shippedAt', 'mailAt', 'updated', 'fxAt', 'blDetail', 'payBy', 'acceptedAt', 'invAt'].forEach(function (k) { out[k] = ido_(o[k]); });
  out.invNeed = szamlaKell_(o); out.acceptNeed = elfogadKell_(o); out.stripe = !!o.stripePi; out.regularManual = (torzsKezi_(o.email) || {}).state || ''; out.pickup = o.kind === 'pickup' ? prop_('ATVETEL_CIM') || '' : ''; out.tracked = o.shipKey === 'posta_ajanlott' || /ajánlott/i.test(o.ship);
  out.mailOn = o.mailOn !== 'nem'; out.hand = Object.keys(kez_(o)); out.labelStuck = !!o.labelRid;
  out.items = tetelek_(no);
  out.blNow = o.src === 'BrickLink' && kez_(o).status ? blElter_(o) : '';
  out.history = json_(o.fxHist, []).map(function (h) { return { s: h.s, d: fxIso_(h.d), t: fxSzoveg_(h.s, false) }; });
  out.public = nyilvanos_(o, true); out.trackUrl = o.track ? futar_(o.carrier).url(o.track) : '';
  out.link = kovetLink_(no);
  out.anon = ido_(o.anon);
  out.warranty = o.anon ? '' : jotTetelek_(no, JOT_JEGY).length ? 'jegy' : jotTetelek_(no, 0).length ? 'szamla' : '';
  out.withdrawals = elallSorok_().filter(function (w) { return w.no === no; }).map(elallNezet_);
  out.log = sorai_('naplo', no).map(function (l) { return { at: ido_(l.at), who: l.who, what: l.what, info: l.info }; }).reverse().slice(0, 60);
  out.moves = sorai_('mozg', no).map(function (m) { m.at = ido_(m.at); return m; });
  return out;
}

function lista_(o) {
  var L = lap_('rend'), all = mind_(L).map(function (r) { return obj_(L, r); }).filter(function (x) { return x.no; });
  var size = Math.min(200, Math.max(10, darab_(o.size) || 50)), counts = {}, srcs = {}, hits;
  hits = szur_(all, { q: o.q, src: o.src });
  hits.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
  all.forEach(function (x) { srcs[x.src] = (srcs[x.src] || 0) + 1; });
  var n = hits.length; hits = szur_(hits, { status: o.status });
  hits.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
  var pages = Math.max(1, Math.ceil(hits.length / size)), page = Math.min(pages - 1, Math.max(0, Math.floor(Number(o.page)) || 0));
  var out = { rows: hits.slice(page * size, page * size + size).map(rovid_), total: hits.length, all: n, page: page, pages: pages, counts: counts, srcs: srcs };
  if (o.meta) { out.warnings = figyelmeztetes_(all); out.meta = { user: KI_, role: SZEREP_, dry: proba_(), missing: hianyzo_(), seller: eladoHiany_(), bl: blAllas_(all), at: prop_('SYNC_AT'), expired: megorzes_().auto ? 0 : lejartSorok_(all).length + elallLejart_().length }; }
  return out;
}
function ekezet_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function szur_(all, f) {
  var q = ekezet_(f.q).replace(/\s+/g, ' ').trim(), nq = norm_(f.q), dq = String(f.q || '').replace(/\D/g, ''), words = q ? q.split(' ') : [];
  if (dq.indexOf('06') === 0) dq = '36' + dq.slice(2);
  return all.filter(function (x) {
    if (f.src && x.src !== f.src) return false;
    if (f.status === 'nyitott' ? !nyitott_(x.status) : f.status && x.status !== f.status) return false;
    if (!q) return true;
    if (nq.length >= 3 && x.keys.indexOf(nq) > -1) return true;
    if (dq.length >= 5 && !/[a-z]/.test(q) && x.phone.replace(/\D/g, '').replace(/^06/, '36').indexOf(dq) > -1) return true;
    var h = ekezet_([x.no, x.ext, x.track, x.name, x.email, x.phone, x.itemsText, x.note, x.company].join(' '));
    return words.every(function (w) { return h.indexOf(w) > -1; });
  });
}
function export_(o) {
  var L = lap_('rend'), skip = /\(gépi\)$/, cols = LAPOK.rend.cols.filter(function (c) { return !skip.test(c[1]); });
  var rows = szur_(mind_(L).map(function (r) { return obj_(L, r); }).filter(function (x) { return x.no; }), o).sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
  return { head: cols.map(function (c) { return c[1]; }), rows: rows.map(function (x) { return cols.map(function (c) { var v = x[c[0]]; return v == null ? '' : c[2] === 'd' ? Utilities.formatDate(v, 'Europe/Budapest', 'yyyy-MM-dd HH:mm') : v; }); }) };
}

/** Amivel ma dolgod van. Minden sorhoz egy közvetlen teendő tartozik. */
function figyelmeztetes_(all) {
  var now = Date.now(), out = [], napja = function (d) { return Math.floor((now - d) / NAP); }, M = lap_('mozg');
  var add = function (x, kind, text, act, w) { out.push({ no: x.no, name: x.name, src: x.src, total: x.total, cur: x.cur, kind: kind, text: text, act: act, w: w }); };
  all.forEach(function (x) {
    if (x.payIssue) add(x, 'fizgond', x.payIssue.split('\n').pop(), 'open', 12);
    if (elfogadKell_(x)) add(x, 'elfogad', 'Elfogadó visszaigazolásra vár: a vevőnek 48 órán belül járna', 'accept', now - x.date > NAP ? 8 : 6.5);
    if (szamlaKell_(x)) add(x, 'szamla', 'Számla kiállítandó', 'open', 4);
    if (x.mailState === 'hiba' || x.mailState === 'küldés') add(x, 'level', 'A feladásról szóló levél nem biztos, hogy elment', 'open', 5);
    if (x.src === 'BrickLink' && kez_(x).status) { var bl = blElter_(x); if (bl) add(x, 'bl', 'A BrickLinken már: ' + bl + ', itt: ' + x.status, 'follow', 3); }
    if (!nyitott_(x.status)) return;
    var r = rang_(x.status), fx = x.fxStatus ? fxSzakasz_(x.fxStatus) : '';
    if (fx === 'back' || fx === 'problem') return add(x, 'gond', fxSzoveg_(x.fxStatus, false), 'open', 9);
    if (x.status === 'Átvehető') {
      var ev = json_(x.fxHist, []).filter(function (h) { return fxSzakasz_(h.s) === 'locker'; }).pop(), t = ev ? fxIdo_(ev.d) : x.statusAt;
      var left = t ? Math.ceil((+t + FIGYELJ.automata * NAP - now) / NAP) : 9;
      if (left <= FIGYELJ.automataElott) add(x, 'atvetel', left <= 0 ? 'Lejárt az átvételi idő az automatában' : left === 1 ? 'Ma vagy holnap lejár az átvételi idő' : 'Még ' + left + ' napig veheti át', 'call', 8);
      return;
    }
    if (x.payKind === 'transfer' && !x.paidAt && x.payBy && x.payBy - now < NAP) return add(x, 'fizetes', 'Lejár a fizetési határidő: nézd meg, megjött-e az utalás', 'paid', 9);
    if (x.payKind === 'card' && !x.paidAt) return;
    var fizet = !x.paidAt && !/utánvét|átvételkor/i.test(x.pay);
    if (fizet && r < 3 && x.date && now - x.date >= FIGYELJ.fizetes * NAP) return add(x, 'fizetes', napja(x.date) + ' napja nincs kifizetve', 'paid', 6);
    var since = fizet ? null : x.paidAt || x.date;
    if (r < 4 && since && now - since >= FIGYELJ.feladas * NAP) add(x, 'feladas', (x.paidAt ? 'Kifizetve ' : 'Megrendelve ') + napja(since) + ' napja, még nincs ' + (szemelyes_(x) ? 'átadva' : 'feladva'), szemelyes_(x) ? 'handed' : x.track || x.kind === 'letter' ? 'drop' : 'label', 7);
  });
  var by = {}; all.forEach(function (x) { by[x.no] = x; });
  mind_(M).forEach(function (row) { var m = obj_(M, row); if (m.state === 'ellenőrizni' || m.state === 'hiány') { if (m.state === 'hiány' && now - m.at > 3 * NAP) return;
    add(by[m.no] || { no: m.no, name: '', src: '' }, 'keszlet', m.state === 'hiány' ? m.item.replace(/-1$/, '') + ': nem volt elég a BrickLinken (' + -m.delta + ' db hiányzik)' : m.item.replace(/-1$/, '') + ': ' + (m.err || 'nézd meg a BrickLink-készletet'), 'open', 10); } });
  elallTeendo_(by).forEach(function (x) { out.push(x); });
  var ido = function (x) { return by[x.no] && +by[x.no].date || 0; };
  out.sort(function (a, b) { return b.w - a.w || ido(b) - ido(a); });
  return { n: out.length, list: out.slice(0, 100) };
}
function szemelyes_(o) { return /személyes|pickup|local pick/i.test(o.ship); }

// ---------- létrehozás és szerkesztés ----------
const SZERK = { ext: 60, name: 120, email: 160, phone: 40, country: 40, addr: 300, pay: 60, ship: 80, carrier: 20, track: 60, apt: 40, aptName: 200, note: 2000, billing: 300, company: 160, tax: 30, dzip: 12, dcity: 50, dstreet: 150 };
const SZERK_N = ['shipFee', 'codFee', 'total', 'sub'];
function mezok_(f) {
  var p = {};
  Object.keys(SZERK).forEach(function (k) { if (k in f) p[k] = str_(f[k], SZERK[k]); });
  SZERK_N.forEach(function (k) { if (k in f) p[k] = penz_(f[k]); });
  if ('email' in p) { p.email = p.email.toLowerCase(); if (p.email && !MAIL_JO.test(p.email)) throw new Kerdes_('Az e-mail-cím hibás.'); }
  if ('kind' in f) p.kind = FAJTAK.indexOf(f.kind) > -1 ? f.kind : '';
  if (p.dzip && p.dcity && p.dstreet) p.addr = p.dzip + ' ' + p.dcity + ', ' + p.dstreet;
  if ('cur' in f) p.cur = /^[A-Z]{3}$/.test(f.cur) ? f.cur : 'HUF';
  if ('lang' in f) p.lang = f.lang === 'en' ? 'en' : 'hu';
  if ('mailOn' in f) p.mailOn = f.mailOn ? 'igen' : 'nem';
  if ('stock' in f) p.stock = f.stock ? 'igen' : 'nem';
  if ('track' in p) { p.track = p.track.toUpperCase().replace(/\s+/g, ''); }
  if ('carrier' in p && !FUTAROK.hasOwnProperty(p.carrier)) p.carrier = '';
  if ('date' in f) { var d = new Date(f.date); if (isNaN(d)) throw new Kerdes_('A dátum hibás.'); p.date = d; }
  if ('paidAt' in f) { var q = f.paidAt ? new Date(f.paidAt) : null; if (q && isNaN(q)) throw new Kerdes_('A fizetés dátuma hibás.'); p.paidAt = q; }
  return p;
}
function tetelBe_(list) {
  return (list || []).slice(0, 400).map(function (x) {
    return { line: /^T\d{1,5}$/.test(x.line || '') ? x.line : '', type: /^[A-Z_]{1,20}$/.test(x.type || '') ? x.type : '', item: str_(x.item, 40), name: str_(x.name, 200) || str_(x.item, 40), cond: x.cond === 'U' ? 'U' : x.cond === 'N' ? 'N' : '',
      qty: darab_(x.qty), price: penz_(x.price), plan: Array.isArray(x.plan) ? x.plan : null };
  }).filter(function (x) { return x.qty && x.name; });
}
function letrehoz_(o) {
  var f = o.order || {}, items = tetelBe_(o.items), p = mezok_(f), rid = str_(o.rid, 64);
  p.src = FORRASOK.indexOf(f.src) > 0 && f.src !== 'Webshop' ? f.src : 'Egyéb';   // BrickLink- és webshoprendelés csak magától jöhet létre
  if (!p.name) throw new Kerdes_('Add meg a nevet.');
  p.cur = p.cur || 'HUF'; p.lang = p.lang || 'hu'; p.rid = rid; p.stock = f.stock === false ? 'nem' : 'igen';
  p.sub = items.reduce(function (s, x) { return s + x.qty * (x.price || 0); }, 0);
  if (p.total == null) p.total = p.sub + (p.shipFee || 0) + (p.codFee || 0);
  p.status = p.paidAt ? 'Fizetve' : 'Fizetésre vár';
  if (!p.paidAt && /utánvét|átvételkor/i.test(p.pay || '')) p.status = 'Új';
  if (f.done) { p.status = 'Átvéve'; p.paidAt = p.paidAt || new Date(); }
  if (p.track && !p.carrier) p.carrier = futarTalal_(p.track);
  var no = zarban_(function () {
    var L = lap_('rend');
    if (rid) { var i = oszlop_(L, 'rid').lastIndexOf(rid); if (i > -1) return String(L.sh.getRange(i + 2, L.idx.no + 1).getValue()); }   // ugyanaz a mentés még egyszer
    if (p.track && kulcsSor_(L, norm_(p.track))) throw new Kerdes_('Ez a csomagszám már egy másik rendelésnél van.');
    if (p.ext && norm_(p.ext).length >= 5 && kulcsSor_(L, norm_(p.ext))) throw new Kerdes_('Ez a rendelésszám már szerepel.');
    ujRendeles_(p, items, KI_); keszletEgyeztet_(p, items);
    return p.no;
  });
  keszletFuttat_(no, 40e3);
  return { order: reszlet_(rend_(no)) };
}
function ment_(o) {
  var f = o.order || {}, p = mezok_(f), no = String(o.no || '');
  zarban_(function () {
    var x = rend_(no), hand = kez_(x.o), items = null;
    if (p.track && norm_(p.track) !== norm_(x.o.track)) {
      var other = kulcsSor_(x.L, norm_(p.track)); if (other && other !== x.r) throw new Kerdes_('Ez a csomagszám már egy másik rendelésnél van.');
      if (!('carrier' in p) || !p.carrier) p.carrier = futarTalal_(p.track) || x.o.carrier;
    }
    if ('track' in p && norm_(p.track) !== norm_(x.o.track)) { p.clfox = ''; p.fxStatus = ''; p.fxHist = ''; p.fxAt = null; }   // másik csomag: a régi állapot nem érvényes
    if (Array.isArray(o.items)) {
      items = sorszamoz_(no, tetelBe_(o.items), tetelek_(no));
      p.itemsText = tetelSzoveg_(items); p.pcs = items.reduce(function (s, y) { return s + y.qty; }, 0);
      if (!('sub' in p)) p.sub = items.reduce(function (s, y) { return s + y.qty * (y.price || 0); }, 0);
      hand.items = 1;
    }
    if ('name' in p && !p.name) throw new Kerdes_('A név nem lehet üres.');
    var ch = Object.keys(p).filter(function (k) { return JSON.stringify(ertekN_(p[k])) !== JSON.stringify(ertekN_(x.o[k])); });
    if (x.o.src === 'BrickLink') { ch.forEach(function (k) { if (BL_MEZO.indexOf(k) > -1) hand[k] = 1; }); p.hand = Object.keys(hand).join(', '); }
    rendIr_(x.L, x.r, x.o, p);
    if (items) tetelIr_(no, items);
    var nevek = ch.filter(function (k) { return k in SZERK || SZERK_N.indexOf(k) > -1 || k === 'date' || k === 'paidAt' || k === 'stock' || k === 'mailOn'; }).map(fejlec_);
    if (items) nevek.push('Tételek');
    if (nevek.length) naplo_(no, KI_, 'Módosítva', nevek.join(', '));
    if (items || ch.indexOf('stock') > -1) keszletEgyeztet_(x.o, items || tetelek_(no));
  });
  keszletFuttat_(no, 40e3);
  return { order: reszlet_(rend_(no)) };
}
function ertekN_(v) { return v == null || v === '' ? null : v; }
function fejlec_(k) { var c = LAPOK.rend.cols.filter(function (c) { return c[0] === k; })[0]; return c ? c[1] : k; }
/** A meglévő sor megtartja az azonosítóját, ha ugyanaz a termék; az új sor sosem kap már használt számot. */
function sorszamoz_(no, items, regi) {
  var by = {}, max = 0, used = {}; regi.forEach(function (x) { by[x.line] = x; max = Math.max(max, +x.line.slice(1) || 0); });
  sorai_('mozg', no).forEach(function (m) { max = Math.max(max, +m.line.slice(1) || 0); });
  items.forEach(function (x) { var y = by[x.line]; if (!y || used[x.line] || y.item !== x.item || y.type !== x.type || (y.cond || '') !== (x.cond || '')) x.line = 'T' + (++max); used[x.line] = 1; });
  return items;
}

// ---------- állapotváltások ----------
function fizetve_(x, who) {
  if (x.o.paidAt) return;
  if (x.o.status === 'Lemondva') throw new Kerdes_('Ez a rendelés le van mondva, és a darabjai már visszakerültek a készletbe. Ha mégis él, a Szerkesztésnél állítsd „Fizetve” állapotra: akkor a darabokat is újra lefoglaljuk.');
  var p = { paidAt: new Date() }; if (rang_(x.o.status) < 2) p.status = 'Fizetve';
  kezJel_(x.o, p); rendIr_(x.L, x.r, x.o, p); naplo_(x.o.no, who, 'Fizetve');
}
/**
 * Kézi módosítás jele, mezőnként: ezt a BrickLink-szinkron többé nem írja felül. A munkafolyamat gombjai (Fizetve, Csomagolva, Beraktam …) az állapotot nem jelölik:
 * onnan a BrickLink előre léptetheti a rendelést, vissza soha. Az állapotlistából kézzel választott állapot viszont jelölt, az úgy marad (allapotJel).
 */
function kezJel_(o, p, allapotJel) { if (o.src !== 'BrickLink') return; var h = kez_(o); Object.keys(p).forEach(function (k) { if (BL_MEZO.indexOf(k) > -1 && (k !== 'status' || allapotJel)) h[k] = 1; }); p.hand = Object.keys(h).join(', '); }
function allapotot_(o) {
  var to = String(o.to || ''), no = String(o.no || '');
  if (rang_(to) < 0) throw new Kerdes_('Ismeretlen állapot.');
  zarban_(function () {
    var x = rend_(no), from = x.o.status; if (from === to) return;
    var p = { status: to };
    if (rang_(to) < 2) p.paidAt = null;
    if (x.o.payBy) p.payBy = null;                       // amit kézzel állítottál be, azt a határidő már nem mondja le
    if (x.o.cancelBy) p.cancelBy = '';
    if (to === 'Fizetve' && !x.o.paidAt) p.paidAt = new Date();
    if (to === 'Átvéve' && !x.o.paidAt) p.paidAt = new Date();
    if ((to === 'Feladva' || to === 'Úton') && !x.o.shippedAt) p.shippedAt = new Date();
    kezJel_(x.o, p, !!o.hand || rang_(to) < rang_(from)); rendIr_(x.L, x.r, x.o, p); naplo_(no, KI_, 'Állapot: ' + to, 'előtte: ' + from);
    if (to === 'Lemondva' || from === 'Lemondva') keszletEgyeztet_(x.o, tetelek_(no));
  });
  try { if (to === 'Lemondva' || rang_(to) >= 2) stripeLezar_(no); } catch (err) { hiba_('fizetőoldal lezárása', err); }   // ha nem sikerül, az időzítő újrapróbálja
  if (to !== 'Lemondva') levonHaKell_(no);
  levelSor_(no);
  keszletFuttat_(no, 40e3);
  return { order: reszlet_(rend_(no)) };
}
/** „Beraktam az automatába” (más futárnál: „Feladtam”): állapot, feladási automata, és – ha kérte – levél a vevőnek. */
function feladva_(o) {
  var no = String(o.no || ''), at = o.at ? new Date(o.at) : new Date(), apt = String(o.apt || '');
  if (isNaN(at) || at > Date.now() + 5 * 60e3) throw new Kerdes_('A feladás ideje nem lehet a jövőben.');
  zarban_(function () {
    var x = rend_(no);
    if (x.o.status === 'Lemondva') throw new Kerdes_('Ez a rendelés le van mondva.');
    if (x.o.date && at < x.o.date - 60e3) throw new Kerdes_('A feladás nem lehet korábbi a rendelésnél.');
    if (x.o.status === 'Fizetésre vár' && x.o.src === 'Webshop' && !x.o.paidAt) throw new Kerdes_('Ez a rendelés még nincs kifizetve.');
    var p = { shippedAt: at, dropApt: automata_(apt, true) }, kod = norm_(o.track);
    if (kod && kod !== norm_(x.o.track)) {
      if (!/^[A-Z0-9]{8,30}$/.test(kod)) throw new Kerdes_('Hibás csomagszám.');
      var mas = kulcsSor_(x.L, kod); if (mas && mas !== x.r) throw new Kerdes_('Ez a csomagszám már egy másik rendelésnél van.');
      p.track = kod; if (x.o.kind === 'letter') p.carrier = 'posta';
    }
    if (rang_(x.o.status) < 4) p.status = 'Feladva';
    if ('mail' in o) p.mailOn = o.mail ? 'igen' : 'nem';
    kezJel_(x.o, p); rendIr_(x.L, x.r, x.o, p); naplo_(no, KI_, x.o.carrier === 'foxpost' ? 'Az automatába téve' : 'Feladva');
  });
  levonHaKell_(no);
  var mail = null; if (o.mail) mail = levelKuld_(no, false);
  return { order: reszlet_(rend_(no)), mail: mail };
}

/** A vevőnek járó elfogadó visszaigazolás (ezzel jön létre a szerződés, ÁSZF 4. pont). Egyszer megy ki. */
function elfogadKell_(o) { return o.src === 'Webshop' && !o.acceptedAt && !o.anon && o.status !== 'Lemondva' && o.status !== 'Átvéve' && !(o.payKind === 'card' && !o.paidAt); }
function elfogad_(o) {
  var no = String(o.no || ''), x = rend_(no).o, utolag = x.payKind === 'cod' || x.payKind === 'onsite';
  if (!elfogadKell_(x)) throw new Kerdes_(x.acceptedAt ? 'Ezt a rendelést már elfogadtad.' : 'Ez a rendelés most nem fogadható el.');
  zarban_(function () {
    var y = rend_(no), p = { acceptedAt: new Date() }; if (y.o.acceptedAt) throw new Kerdes_('Ezt a rendelést már elfogadtad.');
    if (utolag && y.o.stock === 'később') p.stock = 'igen'; rendIr_(y.L, y.r, y.o, p); if (p.stock) keszletEgyeztet_(y.o, tetelek_(no));
  });
  var vissza = function (szoveg) {
    zarban_(function () { var y = rend_(no), p = { acceptedAt: null }; if (utolag && x.stock === 'később') p.stock = 'később'; rendIr_(y.L, y.r, y.o, p); if (p.stock) keszletEgyeztet_(y.o, tetelek_(no)); });
    if (utolag) keszletFuttat_(no, 15e3); throw new Kerdes_(szoveg);
  };
  if (utolag && x.stock === 'később' && !foglal_(no)) vissza('Ezt most nem lehet elfogadni: közben elkelt a BrickLinken, vagy nem sikerült levonni. Nézd meg a készletet, és ha nincs meg, szólj a vevőnek, majd állítsd „Lemondva” állapotra.');
  if (!levelKi_(no, 'elfogad')) vissza('A levelet nem sikerült elküldeni, ezért a rendelés még nincs elfogadva. Próbáld újra.');
  naplo_(no, KI_, 'Elfogadva, levél elküldve a vevőnek'); return { order: reszlet_(rend_(no)) };
}
/** Amit a vevők kérnek: előrendelések, „szólj, ha megérkezik”, figuralisták. */
function kivansagok_() {
  var out = [], d = function (v) { var t = new Date(v); return isNaN(t) ? null : t.toISOString(); };
  notifySheet_().getDataRange().getValues().slice(1).forEach(function (r) { if (r[6] === 'vár') out.push({ kind: r[8] || 'értesítés', at: d(r[0]), no: String(r[1]), item: String(r[2]), name: String(r[3]), email: String(r[4]), qty: Number(r[9]) || 1, phone: String(r[10] || '') }); });
  var sh = ss_().getSheetByName('Figura-rendelések'); if (sh && sh.getLastRow() > 1) sh.getDataRange().getValues().slice(1).forEach(function (r) { if (r[8] === 'új' && r[2] && r[2] !== '(törölve)') out.push({ kind: 'figuralista', at: d(r[0]), item: String(r[4]), name: String(r[1]), email: String(r[2]), phone: String(r[3]), qty: 0, note: String(r[6] || '') }); });
  return out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 300);
}
/** Számla: a program nem állít ki, csak nyilvántartja, melyikhez kell még. Ide köthető be később egy számlázó. */
function szamlaKell_(o) {
  var go = prop_('GO_LIVE'); if (o.invoice || o.test || o.anon || o.status === 'Lemondva' || !go || !o.date || Utilities.formatDate(o.date, 'Europe/Budapest', 'yyyy-MM-dd') < go) return false;
  return !!o.paidAt || o.payKind === 'cod' && rang_(o.status) >= 3;
}
function szamlaz_(o) {
  var szam = str_(o.invoice, 40); if (szam && !/^[\wÁÉÍÓÖŐÚÜŰáéíóöőúüű \/.-]{2,40}$/.test(szam)) throw new Kerdes_('Hibás számlaszám.');
  return muvelet_(o.no, function (x) { rendIr_(x.L, x.r, x.o, { invoice: szam, invAt: szam ? new Date() : null }); naplo_(x.o.no, KI_, szam ? 'Számla kiállítva' : 'Számla törölve a nyilvántartásból', szam); });
}

// ---------- levél a feladásról ----------
function angol_(o) { return o.lang ? o.lang === 'en' : !!o.country && !/^(HU|HUN|Hungary|Magyarorsz)/i.test(o.country); }
function feladasLevel_(o) { var m = levelOssze_(o.no, 'feladva'); return { to: o.email, lang: angol_(o) ? 'en' : 'hu', subject: m.targy, text: m.text, html: m.html, kepek: m.kepek }; }
function kovetLink_(no) { return SITE + '/rendeles.html#k=' + encodeURIComponent(no) + '&t=' + zarban_(function () { return jel_('kovet', no); }); }
/** Egyszer megy ki. A küldés előtt „küldés” jelet teszünk; ha a futás közben megszakad, nem küldjük újra magunktól, hanem figyelmeztetünk. */
function levelKuld_(no, again) {
  var m = zarban_(function () {
    var x = rend_(no), o = x.o;
    if (!again && o.mailOn === 'nem') return { skip: 'A levél ennél a rendelésnél ki van kapcsolva.' };
    if (!o.email) return { skip: 'Nincs e-mail-cím, ezért nem megy levél.' };
    if (!again && o.mailState) return { skip: o.mailState === 'elküldve' ? 'Ez a levél már elment.' : 'Ez a levél már sorra került.' };
    if (eladoHiany_().length) return { skip: 'Amíg az eladó adatai hiányoznak, nem megy levél a vevőnek.' };
    if (proba_()) { rendIr_(x.L, x.r, o, { mailState: 'próba', mailAt: new Date() }); naplo_(no, 'Rendszer', 'Levél (próbaüzem, nem ment ki)'); return { skip: 'Próbaüzem: a levél nem ment ki, csak a naplóba került.', dry: true }; }
    rendIr_(x.L, x.r, o, { mailState: 'küldés' });
    return { mail: feladasLevel_(o) };
  });
  if (!m.mail) return m;
  var ok = true;
  try { kuld_(m.mail.to, m.mail.subject, m.mail.text, { html: m.mail.html, kepek: m.mail.kepek, mellekletek: levelMell_(no, 'feladva', m.mail.lang === 'en'), fontos: true }); }
  catch (err) { hiba_('levél', err); ok = false; }
  zarban_(function () { var x = rend_(no); rendIr_(x.L, x.r, x.o, ok ? { mailState: 'elküldve', mailAt: new Date() } : { mailState: 'hiba' }); naplo_(no, 'Rendszer', ok ? 'Levél elküldve a vevőnek' : 'A levél nem ment el'); });
  return ok ? { sent: true } : { skip: 'A levelet nem sikerült elküldeni.' };
}

// ---------- gyorskereső ----------
/** Bármilyen rendelés- vagy csomagszám: ha ismerjük, a rendelés friss állapottal; ha nem, megkérdezzük a Foxpostot. */
function gyors_(o) {
  var n = norm_(o.q), L = lap_('rend');
  if (n.length < 4) throw new Kerdes_('Írj be egy rendelés- vagy csomagszámot.');
  var r = kulcsSor_(L, n);
  if (r) { var no = rendOlvas_(L, r).no; try { fxFriss_(no, 120); } catch (e) { hiba_('gyors', e); } return { found: 'order', order: reszlet_(rend_(no)) }; }
  if (!fxSzam_(n)) return { found: '' };
  var t = fxLeker_(n);
  if (t.code !== 200) return { found: '', error: t.code === 404 ? '' : t.error };
  var all = mind_(L).map(function (row) { return obj_(L, row); }).filter(function (x) { return x.no && !x.track && nyitott_(x.status) && !szemelyes_(x); }).sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
  return { found: 'parcel', code: n, stage: fxSzakasz_(t.status), text: fxSzoveg_(t.status, false), history: t.history.map(function (h) { return { d: fxIso_(h.d), t: fxSzoveg_(h.s, false) }; }), url: futar_('foxpost').url(n), suggest: all.slice(0, 8).map(rovid_) };
}
function csatol_(o) {
  var code = norm_(o.code); if (code.length < 5) throw new Kerdes_('Hibás csomagszám.');
  ment_({ no: o.no, order: { track: code, carrier: o.carrier || futarTalal_(code) } });
  try { fxFriss_(String(o.no), 0); } catch (e) { hiba_('csatol', e); }
  return { order: reszlet_(rend_(o.no)) };
}
function frissit_(no) {
  var x = rend_(no);
  if (x.o.src === 'BrickLink') blEgy_(x.o.ext);
  try { fxFriss_(no, 0); } catch (e) { hiba_('frissít', e); }
}

// ---------- nyilvános rendeléskereső ----------
/** Csak ezek a mezők mehetnek ki. Név, elérhetőség, cím, tétel, ár, megjegyzés soha. */
const NYILVANOS = ['v', 'how', 'kind', 'stage', 'history', 'dest', 'drop', 'carrier', 'parcel', 'updated'];
const KOVET_NAP = 30, KOVET_MAX = 180;   // lezárt rendelés ennyi napig kereshető; a nyitva felejtett régiek ennyi nap után nem
function kovet_(o) {
  if (!korlat_('kovet', 60, 60) || !korlat_('kovetora', 900, 3600)) return { ok: false, error: 'rate' };
  var n = norm_(o.no), nincs = { ok: true, found: false };
  if (n.length < 5 || n.length > 40) return nincs;
  var L = lap_('rend'), r = kulcsSor_(L, n); if (!r) return nincs;
  var x = rendOlvas_(L, r), now = Date.now();
  if (!nyitott_(x.status) && now - (x.statusAt || x.date || 0) > KOVET_NAP * NAP || now - (x.date || now) > KOVET_MAX * NAP) return nincs;
  try { if (fxFriss_(x.no, 600)) x = rendOlvas_(L, rendSor_(L, x.no)); } catch (e) { hiba_('követés', e); }
  var csomag = n === norm_(x.track) || n === norm_(x.clfox);
  var d = nyilvanos_(x, !csomag, o.lang === 'en'), sajat = csomag || typeof o.t === 'string' && egyezik_(o.t, jel_('kovet', x.no));
  if (!sajat) { delete d.dest; delete d.drop; delete d.parcel; }   // a rendelésszám kitalálható: az automatát csak a levélben lévő link vagy a csomagszám mutatja meg
  return { ok: true, found: true, d: d };
}
function nyilvanos_(x, order, en) {
  var fx = x.carrier === 'foxpost' && x.track, h = [], stage, st = fx ? fxLista_(x) : [];
  if (x.status === 'Lemondva') stage = 'cancelled';
  else if (x.status === 'Átvéve') stage = 'done';
  else if (szemelyes_(x) && rang_(x.status) >= 4) stage = 'locker';   // átvehető
  else if (fx && x.fxStatus && x.fxStatus !== 'CREATE') stage = fxSzakasz_(x.fxStatus);
  else stage = { 'Csomagolva': x.track ? 'label' : 'packed', 'Feladva': fx ? 'drop' : 'transit', 'Úton': 'transit', 'Átvehető': 'locker' }[x.status] || 'order';
  if (fx) h = st.map(function (e) { return { s: e.s, d: e.d }; });   // más szállítónál csak annyi látszik, hogy feladtuk
  if (x.status === 'Átvéve' && x.statusAt && !h.some(function (e) { return fxSzakasz_(e.s) === 'done'; })) h.unshift({ s: 'DELIVERED', d: ido_(x.statusAt) });
  if (x.status === 'Lemondva' && x.statusAt) h.unshift({ s: 'CANCELLED', d: ido_(x.statusAt) });
  var at = function (g, list) { var e = list.filter(function (y) { return g.indexOf(fxSzakasz_(y.s)) > -1 && y.st; })[0]; return e ? automata_(e.st) : ''; };
  var full = { v: 2, kind: order ? 'order' : 'parcel', stage: stage, carrier: fx ? 'foxpost' : '', how: x.kind || (szemelyes_(x) ? 'pickup' : fx ? 'locker' : ''), updated: ido_(x.fxAt && x.fxAt > x.statusAt ? x.fxAt : x.statusAt || x.updated),
    history: h.slice(0, 30).map(function (e) { return { s: e.s, d: e.d, t: fxSzoveg_(e.s, en) }; }),
    dest: fx ? automata_(x.apt, true) || at(['locker', 'done'], st) : '', drop: fx ? automata_(x.dropApt, true) || at(['drop'], st) || at(['todepot'], st.slice().reverse()) : '',
    parcel: order && fx ? norm_(x.track).slice(-4) : '' }, out = {};
  NYILVANOS.forEach(function (k) { if (full[k] !== '' && full[k] != null) out[k] = full[k]; });
  return out;
}

// ---------- a csomagoldal (csomagok.html) adatai, a packages.py listájával azonos alakban ----------
function csomagLista_() {
  var L = lap_('rend'), T = lap_('tetel'), by = {}, now = Date.now();
  mind_(T).forEach(function (r) { var t = obj_(T, r); (by[t.no] = by[t.no] || []).push({ no: t.item, name: t.name, type: t.type, qty: t.qty }); });
  var all = mind_(L).map(function (r) { return obj_(L, r); }).filter(function (x) { return x.no; }), vege = { RECEIVE: 1, HDRECEIVE: 1, RETURNDELIVERED: 1, BACKTOSENDER: 1, DESTROYED: 1 };
  return { data: { checked: prop_('SYNC_AT') || null,
    packages: all.filter(function (x) { return x.track && x.carrier === 'foxpost' && x.status !== 'Lemondva' && now - (x.shippedAt || x.date || 0) < 400 * NAP; }).map(function (x) {
      return { code: x.track, clFox: x.clfox, note: (x.src === 'BrickLink' ? 'BL #' + x.ext + ' – ' : '') + x.name, src: x.src, ord: x.no, bl: x.src === 'BrickLink' ? x.ext : undefined, added: ido_(x.date), status: x.fxStatus || 'CREATE', history: json_(x.fxHist, []),
        aut: x.apt || undefined, dropped: x.shippedAt && x.dropApt && (!x.fxStatus || x.fxStatus === 'CREATE') ? { at: ido_(x.shippedAt), apm: x.dropApt } : undefined, checked: ido_(x.fxAt), final: !!vege[x.fxStatus] || x.status === 'Átvéve' }; }),
    orders: all.filter(function (x) { return rang_(x.status) < 4 && !szemelyes_(x); }).map(function (x) {
      return { id: x.src === 'BrickLink' ? x.ext : x.no, no: x.no, src: x.src, date: ido_(x.date), status: x.status === 'Csomagolva' ? 'PACKED' : x.paidAt ? 'PAID' : 'PENDING', buyer: x.name, name: x.name, email: x.email, phone: x.phone, country: x.country, addr: x.addr, aut: x.apt,
        method: x.ship, tracking: x.track, remarks: x.note, total: x.total, cur: x.cur, msgs: [], items: by[x.no] || [] }; }) } };
}

// ---------- beállítás ----------
/** ELADO_*: aki szerződik a vevővel (levelek, visszaigazolás, fizetés; ő az adatkezelő). LEBONYOLITO_*: aki csomagol és felad, az ő Foxpost-fiókjával (adatfeldolgozó). */
const KELL = [['ELADO_NEV', 'az eladó hivatalos neve'], ['ELADO_CIM', 'az eladó székhelye'], ['VISSZA_CIM', 'a postai visszaküldés teljes címe, emelettel és ajtóval'], ['ELADO_NYILV', 'az eladó nyilvántartási száma'], ['ELADO_ADOSZAM', 'az eladó adószáma'],
  ['ELADO_EMAIL', 'az eladó e-mail-címe (erre válaszolnak a vevők)'], ['ELADO_TEL', 'az eladó telefonszáma'],
  ['LEBONYOLITO_NEV', 'aki a csomagokat feladja, és akié a Foxpost-fiók (ha ugyanaz, írd be újra az eladó nevét)'], ['BANK_ACCOUNT', 'az eladó bankszámlaszáma az átutaláshoz'], ['BANK_NAME', 'a bank neve'], ['STRIPE_KEY', 'korlátozott Stripe-kulcs (rk_live_…) a bankkártyás fizetéshez'],
  ['OWNER_EMAIL', 'ide jön az értesítés az új rendelésekről (rendeles@matthewsfigs.hu)'], ['GO_LIVE', 'az induló nap, pl. 2027-01-05: az ettől leadott BrickLink-rendelések jönnek be'],
  ['BL_CONSUMER_KEY', 'BrickLink: Consumer Key'], ['BL_CONSUMER_SECRET', 'BrickLink: Consumer Secret'], ['BL_TOKEN', 'BrickLink: Token'], ['BL_TOKEN_SECRET', 'BrickLink: Token Secret'],
  ['FOXPOST_USER', 'Foxpost API-felhasználónév'], ['FOXPOST_PASS', 'Foxpost API-jelszó'], ['FOXPOST_APIKEY', 'Foxpost API-kulcs']];
/** Enélkül a vevőnek semmilyen levél nem megy ki, és a pénztár nem fogad rendelést. */
function eladoHiany_() { return KELL.slice(0, 8).map(function (k) { return k[0]; }).filter(function (k) { return !prop_(k); }); }
function hianyzo_() { return KELL.map(function (k) { return k[0]; }).filter(function (k) { return !prop_(k); }).concat(userek_().length || googleUser_() ? [] : ['ADMIN_USER_1']); }
/** Ezt futtasd a szerkesztőből. Többször is nyugodtan futtatható: meglévő adatot nem töröl. */
function beallitas() {
  var P = PropertiesService.getScriptProperties(), out = [];
  if (!prop_('SHEET_ID')) P.setProperty('SHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  [['DRY_RUN', 'true'], ['RETENTION_YEARS', '5'], ['TRACK_RETENTION_YEARS', '1'], ['RETENTION_AUTO', 'false']].forEach(function (x) { if (!prop_(x[0])) P.setProperty(x[0], x[1]); });
  zarban_(function () { Object.keys(LAPOK).forEach(lap_); notifySheet_(); });
  out.push('✓ A táblázat lapjai készen vannak.');
  var van = {}; ScriptApp.getProjectTriggers().forEach(function (t) { van[t.getHandlerFunction()] = 1; });
  if (!van.felorankent) ScriptApp.newTrigger('felorankent').timeBased().everyMinutes(30).create();
  if (!van.fizetesOra) ScriptApp.newTrigger('fizetesOra').timeBased().everyMinutes(10).create();
  if (!van.checkRestock) ScriptApp.newTrigger('checkRestock').timeBased().everyHours(1).create();
  if (!van.napiTorles) ScriptApp.newTrigger('napiTorles').timeBased().atHour(3).everyDays(1).create();
  out.push('✓ Az időzítők működnek: tízpercenként a fizetések, félóránként rendelések és csomagok, óránként az „újra kapható” értesítések, naponta a lejárt adatok.');
  var h = KELL.filter(function (k) { return !prop_(k[0]); });
  if (h.length) out.push('✗ Hiányzik a Szkripttulajdonságok közül:\n' + h.map(function (k) { return '   ' + k[0] + ' – ' + k[1]; }).join('\n'));
  if (eladoHiany_().length) out.push('✗ Az eladó adatai hiányosak: a vevőnek nem megy levél, és a pénztár nem fogad rendelést.');
  try { var I = onellenorzes_(); out.push(I.ready ? '✓ A bolt kész az indulásra.' + (I.open ? ' Most nyitva van.' : ' A nyitáshoz a shop.json fájlban „open”: true kell.') : '✗ A bolt még nem nyitható ki.'); I.list.forEach(function (x) { out.push((x.block ? '   ✗ ' : '   • ') + x.text); }); } catch (err) { hiba_('beállítás', err); out.push('✗ Az indulási ellenőrzés most nem futott le. Próbáld újra.'); }
  var us = userek_(); if (googleUser_()) out.push('✓ Google-fiókkal beléphet: ' + googleUser_().mail); out.push(us.length ? '✓ Jelszóval beléphet: ' + us.map(function (u) { return u.name + ' (' + u.role + ')'; }).join(', ') : '• Jelszóval még senki nem léphet be. Ha kell: az Admin oldal Rendelések füle kiírja, mit kell az ADMIN_USER_1 sorba másolni.');
  out.push(proba_() ? '• Próbaüzem: a készletlevonás és a vevőnek menő feladási levél csak naplózódik.' : '• Éles mód: a készletlevonás és a vevőnek menő levél működik.');
  var K = blKezdet_(); out.push(K ? '• BrickLink: a ' + Utilities.formatDate(K, 'Europe/Budapest', 'yyyy-MM-dd') + ' óta leadott rendelések jönnek be.' + (prop_('IMPORT_FROM') ? '' : ' A korábbiakhoz az IMPORT_FROM dátumot is meg kell adni.') : '• BrickLink: nincs induló nap (GO_LIVE), ezért semmi nem jön be.');
  var R = megorzes_(); out.push('• Megőrzés: ' + R.ev + ' év a lezárás után, csomagkövetés ' + R.csomagEv + ' év. A törlés ' + (R.auto ? 'magától megy.' : 'most csak listát készít (RETENTION_AUTO = true kapcsolja be).'));
  var s = out.join('\n'); console.log(s); return s;
}
/** Kapcsolatpróba a szerkesztőből: a kulcsokat elfogadják-e. Csak lekérdez, semmit nem módosít; kulcs és vevői adat nem kerül a naplóba. */
function kapcsolatProba() {
  var out = [], f = function (nev, ok, hiba) { out.push((ok ? '✓ ' : '✗ ') + nev + (ok ? ': rendben' : ': ' + (hiba || 'nem jó'))); };
  var b = bl_('GET', '/orders', { direction: 'in', filed: 'false' }); f('BrickLink, rendelések', b.ok, b.error);
  b = bl_('GET', '/inventories', { status: 'S' }); f('BrickLink, készlet', b.ok, b.error);
  var x = fox_('GET', '/tracking/CLFOX000000000000'); f('Foxpost', x.code === 200 || x.code === 404 || x.code === 400, x.error);
  ['/checkout/sessions', '/payment_intents', '/charges'].forEach(function (p) { var s = stripe_('GET', p, { limit: 1 }); f('Stripe ' + p, s.ok, s.error || 'hiányzó jog?'); });
  f('Levél feladója', levelFelado_().ok, 'a feladó cím nincs megerősítve a Gmailben');
  var t = out.join('\n'); console.log(t); return t;
}
/** Időzítő: BrickLink-rendelések, függőben lévő készletmozgások, Foxpost-csomagok. */
function felorankent() {
  [varoEllenor_, function () { blSzinkron_(150e3); }, function () { keszletFuttat_(null, 40e3); }, function () { fxMind_(80e3); }].forEach(function (f, i) { try { f(); } catch (err) { hiba_('időzítő ' + i, err); } });
  PropertiesService.getScriptProperties().setProperty('SYNC_AT', new Date().toISOString());
}

// ---------- megőrzési idő, a vevő adatainak kiadása és törlése ----------
const SZEMELYES = ['name', 'phone', 'email', 'addr', 'dzip', 'dcity', 'dstreet', 'billing', 'company', 'tax', 'note', 'track', 'clfox', 'apt', 'aptName', 'fxHist', 'accepted'];
const KOVETES = ['track', 'clfox', 'fxHist', 'fxStatus', 'fxAt'];
const EV = 365.25 * NAP;
function megorzes_() { var n = function (k, d) { var v = Number(prop_(k)); return v > 0 ? v : d; }; return { ev: n('RETENTION_YEARS', 5), csomagEv: n('TRACK_RETENTION_YEARS', 1), auto: prop_('RETENTION_AUTO') === 'true' }; }
/** Melyik rendelésnél mi járt le. A lezárástól (nyitva felejtett rendelésnél az utolsó állapotváltástól) számoljuk. */
function lejartSorok_(all) {
  var M = megorzes_(), now = Date.now(), out = [];
  all.forEach(function (o, i) {
    if (o.anon) return; var t = +(o.statusAt || o.date || 0); if (!t) return;
    if (now - t > M.ev * EV) out.push({ i: i, no: o.no, what: 'személyes adatok', due: new Date(t + M.ev * EV) });
    else if (now - t > M.csomagEv * EV && (o.track || o.fxHist)) out.push({ i: i, no: o.no, what: 'csomagkövetés', due: new Date(t + M.csomagEv * EV) });
  });
  return out;
}
/** A lejárt adatok listája („Törlésre vár” lap), és – ha del – a törlésük is. A listán személyes adat nincs. */
function lejart_(del) {
  return zarban_(function () {
    var L = lap_('rend'), rows = mind_(L).map(function (r) { return obj_(L, r); }), list = lejartSorok_(rows), ss = ss_(), sh = ss.getSheetByName('Törlésre vár') || ss.insertSheet('Törlésre vár'), egyeb = 0;
    if (del) {
      list.forEach(function (x) { if (x.what === 'csomagkövetés') { var p = {}; KOVETES.forEach(function (k) { p[k] = ''; }); p.fxAt = null; csendben_(L, x.i + 2, rows[x.i], p); } else anonim_(L, x.i + 2, rows[x.i]); });
      egyeb = regiKeresek_(null) + elallTorol_(elallLejart_());
      if (list.length || egyeb) naplo_('', KI_, 'Lejárt adatok törölve', list.length + ' rendelés, ' + egyeb + ' megkeresés');
    }
    if (!del) list = list.concat(elallLejart_().map(function (x) { return { no: x.id, what: 'elállási nyilatkozat', due: new Date(+x.at + megorzes_().ev * EV) }; }));
    sh.clearContents();
    sh.getRange(1, 1, 1, 3).setValues([['Rendelésszám', 'Mi járt le', 'Lejárt']]);
    if (!del && list.length) sh.getRange(2, 1, list.length, 3).setValues(list.map(function (x) { return [szoveg_(x.no), szoveg_(x.what), x.due]; }));
    return { done: del ? list.length : 0, waiting: del ? 0 : list.length, list: del ? [] : list.slice(0, 200).map(function (x) { return { no: x.no, what: x.what, due: ido_(x.due) }; }) };
  });
}
function napiTorles() { try { hirlevelTakarit_(); } catch (err) { hiba_('hírlevél', err); } var r = lejart_(megorzes_().auto); console.log(r.done + ' törölve, ' + r.waiting + ' törlésre vár.'); }
/** Írás úgy, hogy az „Állapot ideje” és a megőrzési határidő ne változzon. */
function csendben_(L, r, o, p) { var n = {}; Object.keys(o).forEach(function (k) { n[k] = k in p ? p[k] : o[k]; }); p.keys = kulcsok_(n); modosit_(L, r, o, p); }
function anonim_(L, r, o) { var p = { anon: new Date(), keys: '' }; SZEMELYES.forEach(function (k) { p[k] = ''; }); p.name = '(törölve)'; p.mailOn = 'nem'; csendben_(L, r, o, p); }
/** Figura-rendelések, értesítéskérések, ajánlatlista: egy vevő sorai, vagy (email nélkül) az egy évnél régebbi megkeresések törlése. */
function regiKeresek_(email) {
  var n = 0, lim = Date.now() - EV;
  [['Figura-rendelések', [1, 2, 3, 6], 2, true], [SHEET_NOTIFY, [3, 4, 10], 4, false], [SHEET_MKT, [1, 2], 2, false], ['Törzsvásárlók', [1], 0, false], ['Fiókok', [0], 1, false]].forEach(function (d) {
    var sh = ss_().getSheetByName(d[0]); if (!sh || sh.getLastRow() < 2) return;
    sh.getDataRange().getValues().forEach(function (row, i) {
      if (!i || !row[d[2]] || row[d[2]] === '(törölve)') return;
      if (email ? String(row[d[2]]).toLowerCase() !== email : !d[3] || !(new Date(row[0]) < lim)) return;
      sh.getRange(i + 1, d[2] + 1).setValue('(törölve)'); d[1].forEach(function (c) { if (c !== d[2]) sh.getRange(i + 1, c + 1).setValue(''); });
      if (d[0] === SHEET_NOTIFY || d[0] === SHEET_MKT) sh.getRange(i + 1, 7).setValue('törölve'); n++;
    });
  });
  return n;
}
/** Ugyanannak a vevőnek a rendelései: azonos e-mail-cím, ennek híján azonos telefonszám. */
function erintett_(no) {
  var x = rend_(no), tel = function (s) { return s.replace(/\D/g, '').replace(/^06/, '36'); }, L = x.L, all = mind_(L).map(function (r, i) { var o = obj_(L, r); o._r = i + 2; return o; });
  if (x.o.anon) throw new Kerdes_('Ennél a rendelésnél már nincsenek személyes adatok.');
  return { L: L, email: x.o.email, list: all.filter(function (o) { return o.no === x.o.no || !o.anon && (x.o.email ? o.email === x.o.email : tel(x.o.phone).length >= 9 && tel(o.phone) === tel(x.o.phone)); }) };
}
function erintettKiad_(o) {
  var e = erintett_(String(o.no)), skip = { mails: 1, stripeId: 1, stripeState: 1, cancelBy: 1, kind: 1, shipKey: 1, payKind: 1, hand: 1, blSig: 1, rid: 1, labelRid: 1, keys: 1, blDetail: 1, stock: 1 }, sor = function (sh, c) {
    var s = ss_().getSheetByName(sh); if (!s || !e.email || s.getLastRow() < 2) return []; var v = s.getDataRange().getValues();
    return v.slice(1).filter(function (r) { return String(r[c]).toLowerCase() === e.email; }).map(function (r) { var x = {}; v[0].forEach(function (h, i) { x[h] = r[i]; }); return x; }); };
  return { data: { keszult: new Date().toISOString(), adatkezelo: ELADO.nev, adatfeldolgozo: masLebonyolito_() || undefined, rendelesek: e.list.map(function (x) {
    var r = {}; LAPOK.rend.cols.forEach(function (c) { if (!skip[c[0]] && x[c[0]] != null && x[c[0]] !== '') r[c[1].replace(' (gépi)', '')] = c[2] === 'd' ? ido_(x[c[0]]) : x[c[0]]; });
    r['Rendelt tételek'] = tetelek_(x.no).map(function (t) { return { 'Cikkszám': t.item, 'Megnevezés': t.name, 'Darab': t.qty, 'Egységár': t.price }; }); return r; }),
    figuraRendelesek: sor('Figura-rendelések', 2), ertesitesKeresek: sor(SHEET_NOTIFY, 4), ajanlatok: sor(SHEET_MKT, 2), elallasok: elallKiad_(e.email) }, count: e.list.length };
}
/** Törlési kérelem: előbb számot ad (mennyi rendelést érint), és csak confirm mellett töröl. Nyitott rendelés mellett nem lehet. */
function erintettTorol_(o) {
  return zarban_(function () {
    var e = erintett_(String(o.no)), open = e.list.filter(function (x) { return nyitott_(x.status); });
    if (open.length) throw new Kerdes_('Ennek a vevőnek van még nyitott rendelése (' + open[0].no + '). Előbb zárd le.');
    if (elallVevo_(e.email).some(function (w) { return w.state === 'nyitott'; })) throw new Kerdes_('Ennek a vevőnek van még nyitott elállása. Előbb zárd le.');
    if (!o.confirm) return { count: e.list.length, done: false };
    e.list.forEach(function (x) { anonim_(e.L, x._r, x); naplo_(x.no, KI_, 'Vevő adatai törölve'); });
    if (e.email) { regiKeresek_(e.email); elallTorol_(elallVevo_(e.email)); }
    return { count: e.list.length, done: true, order: reszlet_(rend_(String(o.no))) };
  });
}
