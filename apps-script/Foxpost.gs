/**
 * Csomagok: a futárok közös felülete, a Foxpost követése és a csomagcímke (a scripts/packages.py megfelelője).
 * A Foxpost-fiók a lebonyolítóé, ezért a csomagokon ő a feladó; a feladó adatait a Foxpost a fiókból veszi.
 */
const FOX_API = 'https://webapi.foxpost.hu/api';
/**
 * Új futár bekötése: add meg a track(szám) függvényt, amely { code: 200, status, history: [{ s, d, st }], clfox } alakot ad.
 * Amíg nincs track, a csomagszám és a követőoldal él, az állapotot kézzel állítod.
 */
const FUTAROK = {
  foxpost: { nev: 'Foxpost', url: function (c) { return 'https://foxpost.hu/csomagkovetes?code=' + encodeURIComponent(c); }, track: function (c) { return fxLeker_(c); } },
  packeta: { nev: 'Packeta', url: function (c) { return 'https://tracking.packeta.com/hu/?id=' + encodeURIComponent(c); } },
  posta: { nev: 'Magyar Posta', url: function (c) { return 'https://posta.hu/nyomkovetes/nyitooldal?searchvalue=' + encodeURIComponent(c); } },
  egyeb: { nev: 'Egyéb futár', url: function () { return ''; } }
};
function futar_(k) { return FUTAROK.hasOwnProperty(k) ? FUTAROK[k] : FUTAROK.egyeb; }
function fxSzam_(c) { return /^CLFOX\w{6,}$|^FOX\w{6,}$|^\d{12,16}$/.test(norm_(c)); }
/** A csomagszám alakjából és a szállítási mód nevéből. Ha nem egyértelmű, „egyeb”. */
function futarTalal_(code, ship) {
  var c = norm_(code), s = String(ship || '');
  if (/foxpost/i.test(s) || /^(CL)?FOX/.test(c)) return 'foxpost';
  if (/packeta|zásilkovna|csomagküldő/i.test(s) || /^Z\d{10}$/.test(c)) return 'packeta';
  if (/posta|magyar post/i.test(s) || /^[A-Z]{2}\d{9}HU$|^JJ?H\w{8,}$/.test(c)) return 'posta';
  return c ? 'egyeb' : '';
}

// ---------- állapotok (ugyanazok a csoportok, mint a packages.py-ban és a terkep.js-ben) ----------
const FX_CSOPORT = { drop: 'DROPPED C2CIN MPSIN C2BIN WBXIN', todepot: 'OPEROUT COLLECTED COLLECTSENT WBXOUT', depot: 'SORTIN INWAREHOUSE HDDEPO MISSORT', tolocker: 'SORTOUT HDSENT HDINTRANSIT HDCOURIER RESENT REDIRECT PREREDIRECT',
  locker: 'OPERIN EXTOPERIN PREPAREDFORPD', done: 'RECEIVE HDRECEIVE', back: 'RETURNDELIVERED BACKTOSENDER RETURN RETURNED RETURNCOURIER EXTRETURN HDRETURN', problem: 'OVERTIMEOUT OVERTIMED HDUNDELIVERABLE BACKLOGINFULL BACKLOGINFAIL EMPTYSLOT DESTROYED' };
/** A nyilvános oldalon is megjelenő, saját szövegeink [magyar, angol]; a futár szövegeit nem másoljuk. */
const FX_SZOVEG = { label: ['Elkészült a csomagcímke', 'Label created'], drop: ['Bekerült a feladási automatába', 'Dropped off at the locker'], todepot: ['Átvette a Foxpost futára', 'Picked up by the Foxpost courier'], depot: ['Megérkezett a Foxpost raktárába', 'At the Foxpost depot'],
  tolocker: ['Elindult az automata felé', 'On its way to the locker'], transit: ['Úton van', 'In transit'], locker: ['Bekerült a célautomatába', 'Ready at the pick-up locker'], done: ['Átvéve', 'Picked up'], back: ['Visszaküldés alatt', 'Being returned'], problem: ['Kézbesítési probléma', 'Delivery problem'],
  over: ['Lejárt az átvételi idő', 'Pick-up time expired'], SHIPPED: ['Feladva', 'Shipped'], DELIVERED: ['Átvéve', 'Delivered'], CANCELLED: ['Lemondva', 'Cancelled'] };
function fxSzakasz_(s) {
  if (!s || s === 'CREATE') return 'label';
  for (var k in FX_CSOPORT) if ((' ' + FX_CSOPORT[k] + ' ').indexOf(' ' + s + ' ') > -1) return k;
  return s === 'SHIPPED' ? 'transit' : s === 'DELIVERED' ? 'done' : 'transit';
}
function fxSzoveg_(s, en) { var t = /^HD(SENT|INTRANSIT|COURIER)$/.test(s) ? ['Úton a címzetthez', 'On its way to the address'] : FX_SZOVEG[s] || FX_SZOVEG[/^OVERTIME/.test(s) ? 'over' : fxSzakasz_(s)]; return t[en ? 1 : 0]; }
/** A Foxpost időzóna nélküli ideje magyar idő. */
function fxIdo_(d) {
  d = String(d || ''); var m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::(\d\d))?/.exec(d); if (!m) return null;
  if (/(Z|[+-]\d\d:?\d\d)$/.test(d)) { var t = new Date(d.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')); return isNaN(t) ? null : t; }
  return Utilities.parseDate(m[1] + ' ' + m[2] + ':' + (m[3] || '00'), 'Europe/Budapest', 'yyyy-MM-dd HH:mm:ss');
}
function fxIso_(d) { return ido_(fxIdo_(d)); }
/** Automata azonosítója (pl. hu5689 vagy 1568263). Az állapotokban lévő 1–3 jegyű értékről nem tudni, az-e; amit mi választottunk (own), az igen. */
function automata_(v, own) { v = String(v || '').trim(); return (own ? /^([A-Za-z]{1,4}\d{1,8}|\d{1,10})$/ : /^([A-Za-z]{1,4}\d{1,8}|\d{4,10})$/).test(v) ? v : ''; }

// ---------- hívások ----------
function fox_(method, path, body, pdf) {
  var u = prop_('FOXPOST_USER'), p = prop_('FOXPOST_PASS'), k = prop_('FOXPOST_APIKEY');
  if (!u || !p || !k) return { code: -1, error: 'A Foxpost-kulcsok még hiányoznak.' };
  var opt = { method: method.toLowerCase(), muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(u + ':' + p), 'Api-key': k, Accept: pdf ? 'application/pdf' : 'application/json' }, contentType: 'application/json' };
  if (body) opt.payload = JSON.stringify(body);
  try {
    var r = UrlFetchApp.fetch(FOX_API + path, opt), code = r.getResponseCode();
    if (pdf && code === 200) return { code: 200, blob: r.getBlob() };
    var j = json_(r.getContentText(), {});
    return { code: code, data: j, error: code < 300 ? '' : { 404: 'A Foxpost nem ismeri ezt a csomagszámot (még).', 401: 'Hibás Foxpost felhasználónév vagy jelszó.', 403: 'A Foxpost elutasította (API-kulcs?).' }[code] || 'Foxpost-hiba (' + code + ')' };
  } catch (err) { return { code: 0, error: 'A Foxpost most nem érhető el.' }; }
}
function fxLeker_(code) {
  var r = fox_('GET', '/tracking/' + encodeURIComponent(norm_(code)));
  if (r.code !== 200) return { code: r.code, error: r.error };
  var tr = r.data && r.data.traces; if (!tr) return { code: 404, error: 'A Foxpost nem ismeri ezt a csomagszámot (még).' };
  var h = tr.map(function (t) { return { s: String(t.status || ''), d: String(t.statusDate || ''), st: String(t.statusStatidionId || t.statusStationId || ''), sn: String(t.shortName || '').slice(0, 60) }; }).filter(function (t) { return /^[A-Z0-9_]{2,24}$/.test(t.s); }).slice(0, 40);
  return { code: 200, status: h.length ? h[0].s : 'CREATE', history: h, clfox: norm_(r.data.clFox) };
}
/** Az előzmény kiegészítve a saját „beraktam az automatába” jelöléssel, amíg a Foxpost első eseménye meg nem érkezik; a legfrissebb elöl. */
function fxLista_(o) {
  var h = json_(o.fxHist, []).map(function (e) { return { s: e.s, d: fxIso_(e.d), st: e.st }; }).filter(function (e) { return e.d; }), fox = h.filter(function (e) { return e.s !== 'CREATE'; });
  if (o.shippedAt && o.dropApt && !fox.some(function (e) { return fxSzakasz_(e.s) === 'drop'; }) && !(fox.length && new Date(fox[fox.length - 1].d) < o.shippedAt)) {
    var i = h.map(function (e) { return e.s; }).indexOf('CREATE'); h.splice(i < 0 ? h.length : i, 0, { s: 'DROPPED', d: ido_(o.shippedAt), st: o.dropApt });
  }
  return h;
}
/** A lekért állapot beírása; a rendelés állapota csak előre léphet, lemondott és lezárt rendelés nem változik. */
function fxBeir_(L, r, o, t) {
  var g = fxSzakasz_(t.status), to = { drop: 'Feladva', todepot: 'Úton', depot: 'Úton', tolocker: 'Úton', transit: 'Úton', locker: 'Átvehető', done: 'Átvéve' }[g], p = { fxStatus: t.status, fxHist: JSON.stringify(t.history), fxAt: new Date() }, from = o.status, fox = t.history.filter(function (e) { return e.s !== 'CREATE'; });
  if (t.clfox) p.clfox = t.clfox;
  if (to && nyitott_(from) && rang_(to) > rang_(from)) { p.status = to; var ev = fox[0] && fxIdo_(fox[0].d); p.statusAt = ev && ev <= new Date() ? ev : new Date(); }
  if (fox.length && !o.shippedAt) p.shippedAt = fxIdo_(fox[fox.length - 1].d);
  if (to === 'Átvéve' && !o.paidAt && /utánvét/i.test(o.pay)) p.paidAt = p.statusAt || new Date();   // utánvétnél az átvétel egyben fizetés
  rendIr_(L, r, o, p);
  if (p.status) naplo_(o.no, 'Foxpost', 'Állapot: ' + p.status, fxSzoveg_(t.status, false));
}
/** Friss-e még a követés: lezárt csomagot egy nap után nem kérdezünk többet. */
function fxKell_(o) {
  if (o.carrier !== 'foxpost' || !o.track || o.anon || o.status === 'Lemondva') return false;
  if (o.status === 'Átvéve' || /^(RETURNDELIVERED|DESTROYED)$/.test(o.fxStatus)) return !!o.fxAt && !!o.fxStatus && Date.now() - (o.statusAt || 0) < NAP;
  return Date.now() - (o.shippedAt || o.date || 0) < 60 * NAP;
}
/** Egy rendelés csomagja most. maxAge: ennyi másodpercnél frissebb adatnál nem kérdezünk újra. */
function fxFriss_(no, maxAge) {
  var x = rend_(no), c = CacheService.getScriptCache(), k = 'fx:' + norm_(x.o.track);
  if (!fxKell_(x.o) || maxAge && (c.get(k) || x.o.fxAt && Date.now() - x.o.fxAt < maxAge * 1000)) return false;
  c.put(k, '1', Math.max(20, maxAge || 20));
  var t = fxLeker_(x.o.track); if (t.code !== 200) return false;
  zarban_(function () { var y = rend_(no); if (y.o.track === x.o.track) fxBeir_(y.L, y.r, y.o, t); });
  return true;
}
/** Az összes nyitott csomag (időzítő). A leghosszabb ideje nem nézettel kezdi, így időkeretbe szorítva is mindegyik sorra kerül. */
function fxMind_(ms) {
  if (!prop_('FOXPOST_USER')) return;
  var t0 = Date.now(), L = lap_('rend'), list = mind_(L).map(function (r) { return obj_(L, r); }).filter(fxKell_).sort(function (a, b) { return (a.fxAt || 0) - (b.fxAt || 0); }), got = [], hiba = 0;
  while (list.length && Date.now() - t0 < ms && hiba < 5) {
    var o = list.shift(), t = fxLeker_(o.track);
    if (t.code === 200) got.push({ no: o.no, track: o.track, t: t }); else if (t.code !== 404) hiba++;
    Utilities.sleep(300);
  }
  if (got.length) zarban_(function () { got.forEach(function (g) { var y = rend_(g.no); if (y.o.track === g.track) fxBeir_(y.L, y.r, y.o, g.t); }); });
}

// ---------- csomagcímke ----------
function mobil_(v) {
  var d = String(v || '').replace(/[^\d+]/g, ''); if (d.indexOf('+36') === 0) d = d.slice(1); else if (d.indexOf('06') === 0) d = '36' + d.slice(2);
  return /^36(20|30|31|70|50|51)\d{7}$/.test(d) ? '+' + d : '';
}
/** A Foxpost hibaüzenetei emberi formában. */
function fxHiba_(res) {
  var out = [], hu = { recipientName: 'név', recipientPhone: 'telefonszám', recipientEmail: 'e-mail', destination: 'automata', recipientZip: 'irányítószám', recipientCity: 'település', recipientAddress: 'utca, házszám', deliveryNote: 'üzenet a futárnak', size: 'méret', cod: 'utánvét', INVALID_FORMAT: 'hibás formátum', INVALID_APM_ID: 'ismeretlen', REQUIRED: 'hiányzik', TOO_LONG: 'túl hosszú' };
  (function walk(x) {
    if (Array.isArray(x)) return x.forEach(walk); if (!x || typeof x !== 'object') return;
    if (x.message || x.field) out.push([x.field, x.message].filter(Boolean).join(' '));
    ['errors', 'parcels', 'fieldErrors'].forEach(function (k) { walk(x[k]); }); if (typeof x.error === 'string') out.push(x.error);
  })(res);
  var t = out.filter(function (x, i) { return x && out.indexOf(x) === i; }).join('; ').slice(0, 400) || 'ismeretlen hiba';
  Object.keys(hu).forEach(function (k) { t = t.split(k).join(hu[k]); }); return t;
}
/** Csomag létrehozása a Foxpostnál. A kérés jele a hívás előtt mentődik: ha a válasz elveszik, nem hozunk létre magunktól második csomagot. */
function cimke_(o) {
  var no = String(o.no || ''), x = zarban_(function () {
    var x = rend_(no), d = x.o, tel = mobil_(d.phone);
    if (d.track) throw new Kerdes_('Ennek a rendelésnek már van csomagszáma.');
    if (d.status === 'Lemondva') throw new Kerdes_('Ez a rendelés le van mondva.');
    if (!d.name) throw new Kerdes_('Hiányzik a név.');
    if (!tel) throw new Kerdes_('A telefonszám legyen magyar mobilszám (+36 20/30/31/50/51/70 …).', 'phone');
    if (!d.email) throw new Kerdes_('A Foxposthoz e-mail-cím is kell.', 'email');
    if (d.kind === 'home') { if (!/^[1-9]\d{3}$/.test(d.dzip) || !d.dcity || !d.dstreet) throw new Kerdes_('A házhozszállításhoz kell az irányítószám, a település és az utca, házszám.', 'dzip'); }
    else if (!automata_(d.apt, true)) throw new Kerdes_('Válassz csomagautomatát.', 'apt');
    if (d.src === 'Webshop' && !d.paidAt && d.payKind !== 'cod') throw new Kerdes_('Ez a rendelés még nincs kifizetve.');
    if (d.payKind === 'cod' && !d.paidAt && darab9_(o.cod) !== Math.round(d.total)) throw new Kerdes_('Utánvétes rendelés: a beszedendő összeg ' + ft_(d.total) + ' legyen.', 'cod');
    if (d.paidAt && darab9_(o.cod)) throw new Kerdes_('Ezt a rendelést már kifizették, ne kérj utánvétet.', 'cod');
    if (d.labelRid && !o.force) throw new Kerdes_('Az előző címkekérésre nem jött válasz. Nézd meg a Foxpost oldalán, létrejött-e a csomag. Ha nem, készítsd el újra.', 'stuck');
    if (!prop_('FOXPOST_USER')) throw new Kerdes_('A Foxpost-kulcsok még hiányoznak.');
    var rid = sha_(Utilities.getUuid()).slice(0, 24); rendIr_(x.L, x.r, d, { labelRid: rid }); return { o: d, tel: tel, rid: rid };
  });
  var body = { recipientName: x.o.name.slice(0, 150), recipientPhone: x.tel, recipientEmail: x.o.email, size: /^(xs|s|m|l|xl)$/i.test(o.size || '') ? String(o.size).toLowerCase() : 's', refCode: x.rid }, cod = darab9_(o.cod);
  if (x.o.kind === 'home') { body.recipientZip = x.o.dzip; body.recipientCity = x.o.dcity; body.recipientAddress = x.o.dstreet; if (o.deliveryNote) body.deliveryNote = str_(o.deliveryNote, 50); }   // cím: házhozszállítás, destination: automata
  else body.destination = x.o.apt;
  if (cod > 1000000) { zarban_(function () { var y = rend_(no); rendIr_(y.L, y.r, y.o, { labelRid: '' }); }); throw new Kerdes_('Az utánvét legfeljebb 1 000 000 Ft lehet.'); }
  if (cod) body.cod = cod;
  var r = fox_('POST', '/parcel?isWeb=true', [body]), pc = r.data && (r.data.parcels || [])[0] || {}, code = norm_(pc.clFoxId || pc.barcode || pc.newBarcode);
  if (r.code === 0 || r.code >= 500) throw new Kerdes_('A Foxpost nem válaszolt, ezért nem tudni, létrejött-e a csomag. Nézd meg a Foxpost oldalán, mielőtt újra próbálod.', 'stuck');
  if (r.code !== 200 && r.code !== 201 || !code || r.data.valid === false) {
    zarban_(function () { var y = rend_(no); rendIr_(y.L, y.r, y.o, { labelRid: '' }); });
    throw new Kerdes_(r.code === 401 || r.code === 403 ? r.error : 'A Foxpost nem fogadta el: ' + fxHiba_(r.data));
  }
  zarban_(function () {
    var y = rend_(no), p = { track: code, clfox: norm_(pc.clFoxId), carrier: 'foxpost', labelRid: '', fxStatus: 'CREATE', fxHist: '', shippedAt: null, dropApt: '' };
    if (rang_(y.o.status) < 3) p.status = 'Csomagolva';
    kezJel_(y.o, p);   // a BrickLink-szinkron ezt a csomagszámot már ne írja felül
    rendIr_(y.L, y.r, y.o, p); naplo_(no, KI_, 'Csomagcímke elkészült');
  });
  levonHaKell_(no);
  var pdf = ''; try { pdf = cimkePdf_(code); } catch (e) { hiba_('címke', e); }
  return { code: code, pdf: pdf, order: reszlet_(rend_(no)) };
}
function darab9_(v) { var n = Math.round(Number(v)); return n > 0 ? n : 0; }
function cimkePdf_(code) {
  if (!code) throw new Kerdes_('Ehhez a rendeléshez még nincs csomag.');
  for (var i = 0; i < 3; i++) {
    if (i) Utilities.sleep(2500);
    var r = fox_('POST', '/label/A6', [code], true);
    if (r.code === 200 && r.blob) { var b = r.blob.getBytes(); if (b[0] === 37 && b[1] === 80 && b[2] === 68 && b[3] === 70) return Utilities.base64Encode(b); }
  }
  throw new Kerdes_('A csomag megvan, de a címkét most nem adta ki a Foxpost. Próbáld újra, vagy töltsd le a Foxpost oldalán.');
}
/** Még fel nem adott csomag törlése a Foxpostnál. */
function cimkeTorol_(o) {
  var no = String(o.no || ''), x = rend_(no).o;
  if (x.carrier !== 'foxpost' || !x.track) throw new Kerdes_('Ehhez a rendeléshez nincs Foxpost-csomag.');
  if (x.fxStatus && x.fxStatus !== 'CREATE' || rang_(x.status) >= 4 && x.status !== 'Lemondva') throw new Kerdes_('Ezt a csomagot már feladtad, nem törölhető.');
  var r = fox_('DELETE', '/parcel/' + encodeURIComponent(x.track));
  if (r.code !== 200 && r.code !== 202 && r.code !== 204) throw new Kerdes_('A Foxpost nem törölte: ' + (r.code > 0 && r.code !== 404 ? fxHiba_(r.data) : r.error));
  zarban_(function () { var y = rend_(no), p = { track: '', clfox: '', fxStatus: '', fxHist: '', fxAt: null, dropApt: '' }; if (y.o.status === 'Csomagolva') p.status = y.o.paidAt ? 'Fizetve' : 'Új'; rendIr_(y.L, y.r, y.o, p); naplo_(no, KI_, 'Csomag törölve a Foxpostnál'); });
  return { order: reszlet_(rend_(no)) };
}
