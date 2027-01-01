/**
 * BrickLink: a rendelések behúzása félóránként, és a készlet csökkentése a máshol eladott darabokkal.
 * A BrickLink rendeléseit soha nem módosítjuk, csak a készlet darabszámát.
 *
 * Mettől jönnek be a rendelések (blKezdet_):
 *   GO_LIVE nélkül semmi · GO_LIVE: az induló naptól leadottak · IMPORT_FROM: a korábbiak is, ettől a dátumtól.
 *   A megőrzési időnél (RETENTION_YEARS) régebbi rendelés soha nem kerül be.
 */
const BL_API = 'https://api.bricklink.com/api/store/v1';
const BL_NAPI = 3000;            // ennyi hívást használunk el legfeljebb egy nap (a keretet a weboldal készletszinkronja is használja)
const BL_IMPORT_PERC = 40;       // az első behúzás ennyi percet futhat naponta: az időzítők napi kerete Gmail-fiókkal 90 perc
/** Ezeket a mezőket tölti a szinkron; amelyikhez kézzel hozzányúltál, ahhoz többé nem nyúl. */
const BL_MEZO = ['date', 'status', 'name', 'email', 'phone', 'addr', 'country', 'sub', 'shipFee', 'codFee', 'total', 'cur', 'pay', 'paidAt', 'ship', 'carrier', 'track', 'note', 'items'];

// ---------- aláírt hívás ----------
function kod_(s) { return encodeURIComponent(String(s)).replace(/[!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); }
/** OAuth 1.0 HMAC-SHA1 aláírás (RFC 5849). A nonce és az idő paraméter, hogy ismert mintával ellenőrizhető legyen. */
function oauth_(method, url, params, k, nonce, ts) {
  var a = { oauth_consumer_key: k.ck, oauth_token: k.tk, oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: String(ts), oauth_nonce: nonce, oauth_version: '1.0' }, all = [];
  [params || {}, a].forEach(function (o) { Object.keys(o).forEach(function (n) { all.push([kod_(n), kod_(o[n])]); }); });
  all.sort(function (x, y) { return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0; });
  var base = [method, kod_(url), kod_(all.map(function (p) { return p.join('='); }).join('&'))].join('&');
  a.oauth_signature = Utilities.base64Encode(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, base, kod_(k.cs) + '&' + kod_(k.ts)));
  return 'OAuth ' + Object.keys(a).map(function (n) { return n + '="' + kod_(a[n]) + '"'; }).join(', ');
}
function blKulcs_() { return { ck: prop_('BL_CONSUMER_KEY'), cs: prop_('BL_CONSUMER_SECRET'), tk: prop_('BL_TOKEN'), ts: prop_('BL_TOKEN_SECRET') }; }
function blVan_() { var k = blKulcs_(); return !!(k.ck && k.cs && k.tk && k.ts); }
function blMa_() { return 'BL_HIVAS_' + Utilities.formatDate(new Date(), 'America/New_York', 'yyyyMMdd'); }
function blHasznalt_() { return Number(prop_(blMa_()) || 0); }
/** { ok, data } vagy { ok: false, code, error }. code 0: nem tudni, hogy a kérés célba ért-e. */
function bl_(method, path, params, body) {
  var P = PropertiesService.getScriptProperties(), key = blMa_(), n = blHasznalt_() + 1;
  if (n > BL_NAPI + 500) return { ok: false, code: 429, error: 'elfogyott a mai BrickLink-keret' };
  if (n === 1) P.getKeys().forEach(function (k) { if (k.indexOf('BL_HIVAS_') === 0 && k !== key) P.deleteProperty(k); });
  P.setProperty(key, String(n));
  var url = BL_API + path, q = Object.keys(params || {}).map(function (k) { return kod_(k) + '=' + kod_(params[k]); }).join('&');
  var opt = { method: method.toLowerCase(), muteHttpExceptions: true, headers: { Authorization: oauth_(method, url, params, blKulcs_(), Utilities.getUuid().replace(/-/g, ''), Math.floor(Date.now() / 1000)) } };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  try {
    var r = UrlFetchApp.fetch(url + (q ? '?' + q : ''), opt), code = r.getResponseCode(), j = null;
    try { j = JSON.parse(r.getContentText()); } catch (e) { return { ok: false, code: 0, error: 'a BrickLink válasza nem értelmezhető' }; }
    var m = j.meta || {}; if (code >= 500 || m.code >= 500) return { ok: false, code: 0, error: 'BrickLink-hiba (' + (m.code || code) + ')' };
    if (m.code >= 200 && m.code < 300) return { ok: true, data: j.data };
    return { ok: false, code: m.code || code, error: 'BrickLink: ' + String(m.description || m.message || code).slice(0, 120) };
  } catch (err) { return { ok: false, code: 0, error: 'a BrickLink most nem érhető el' }; }
}

// ---------- rendelés → mezők ----------
function kibont_(s) {   // a BrickLink HTML-kódolva adja a neveket
  return String(s == null ? '' : s).replace(/&#(\d+);/g, function (_, n) { return String.fromCodePoint(+n); }).replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCodePoint(parseInt(n, 16)); })
    .replace(/&(lt|gt|quot|apos|nbsp|amp);/g, function (_, n) { return { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' }[n]; });
}
function blFizetett_(d) { var p = d.payment || {}; return !!p.date_paid || /^(received|completed|clearing)$/i.test(p.status || '') || /^(PAID|PACKED|SHIPPED|RECEIVED|COMPLETED)$/.test(d.status || ''); }
function blAllapot_(status, paid) {
  switch (String(status || '').toUpperCase()) {
    case 'PENDING': case 'UPDATED': case 'PROCESSING': return paid ? 'Fizetve' : 'Új';
    case 'READY': return paid ? 'Fizetve' : 'Fizetésre vár';
    case 'PAID': return 'Fizetve';
    case 'PACKED': return 'Csomagolva';
    case 'SHIPPED': return 'Feladva';
    case 'RECEIVED': case 'COMPLETED': return 'Átvéve';
    case 'OCR': case 'NPB': case 'NPX': case 'NRS': case 'NSS': case 'CANCELLED': case 'PURGED': return 'Lemondva';
    default: return paid ? 'Fizetve' : 'Új';
  }
}
function blSzam_(v) { return v == null || v === '' || !isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100; }
function blPenz_(d) {
  var c = d.cost || {}, x = d.disp_cost || {}, g = function (k, alt) { var v = [x[k], alt && x[alt], c['disp_' + k], c[k], alt && c[alt]]; for (var i = 0; i < v.length; i++) if (v[i] != null && v[i] !== '' && v[i] !== false) return blSzam_(v[i]); return null; };
  return { total: g('grandtotal', 'grand_total'), sub: g('subtotal'), ship: g('shipping'), cur: x.currency_code || c.display_currency_code || c.currency_code || 'EUR' };
}
/** A lista és a részletes válasz ugyanazokat a mezőket adja; a listából a cím és a kapcsolat hiányzik. */
function blMezok_(d) {
  var s = d.shipping || {}, a = s.address || {}, p = d.payment || {}, m = blPenz_(d), paid = blFizetett_(d), st = String(d.status || '').toUpperCase(), when = d.date_status_changed || d.date_ordered;
  var f = { date: d.date_ordered ? new Date(d.date_ordered) : null, status: blAllapot_(st, paid), name: kibont_((a.name || {}).full || d.buyer_name || ''), email: String(d.buyer_email || '').toLowerCase(), phone: String(a.phone_number || a.phone || ''),
    addr: kibont_(a.full || [a.address1, a.address2, [a.postal_code, a.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')).replace(/\s*[\r\n]+\s*/g, ', '), country: String(a.country_code || ''), sub: m.sub, shipFee: m.ship, total: m.total, cur: m.cur,
    pay: kibont_(p.method || ''), paidAt: p.date_paid ? new Date(p.date_paid) : paid ? new Date(when) : null, ship: kibont_(s.method || ''), track: norm_(s.tracking_no), note: kibont_(d.remarks || '') };
  f.carrier = futarTalal_(f.track, f.ship); f.statusAt = when ? new Date(when) : null;
  if (rang_(f.status) >= 4 && f.status !== 'Lemondva') f.shippedAt = s.date_shipped ? new Date(s.date_shipped) : f.statusAt;
  if (!nyitott_(f.status) && f.statusAt && Date.now() - f.statusAt > megorzes_().csomagEv * EV) f.track = '';   // a csomagkövetés adatai ennyi idő után már nem kellenek
  f.blStatus = st; return f;
}
function blAlair_(d) { var p = d.payment || {}, m = blPenz_(d); return [d.status, d.date_status_changed, p.status, p.date_paid, m.total, d.total_count].map(function (x) { return x == null ? '' : x; }).join('|'); }
function blTetelek_(items) {
  var flat = []; (items || []).forEach(function (b) { (Array.isArray(b) ? b : [b]).forEach(function (x) { flat.push(x); }); });
  return flat.map(function (x) { var it = x.item || {}; return { type: it.type || '', item: String(it.no || ''), name: kibont_(it.name || it.no) + (x.color_name && !/not applicable/i.test(x.color_name) ? ' (' + kibont_(x.color_name) + ')' : ''), cond: x.new_or_used || '', qty: Number(x.quantity) || 0,
    price: blSzam_(x.disp_unit_price_final != null ? x.disp_unit_price_final : x.unit_price_final != null ? x.unit_price_final : x.unit_price) }; });
}
/** A BrickLink adatainak beírása egy sorba. Kézzel módosított mezőt nem ír felül, meglévő adatot nem cserél üresre, törölt személyes adatot nem hoz vissza. */
function blBeir_(L, r, o, f, items) {
  if (o.anon) { modosit_(L, r, o, { blStatus: f.blStatus, blSig: f.blSig, blDetail: new Date() }); return; }
  var hand = kez_(o), p = { blStatus: f.blStatus, blSig: f.blSig, blDetail: new Date() }, from = o.status;
  BL_MEZO.forEach(function (k) { if (k !== 'items' && k !== 'status' && !hand[k] && f[k] != null && f[k] !== '') p[k] = f[k]; });
  if (hand.track) delete p.carrier;
  if (!nyitott_(o.status) && o.statusAt && Date.now() - o.statusAt > megorzes_().csomagEv * EV) delete p.track;   // a lejárt csomagkövetést nem hozza vissza
  if (!hand.status && f.status !== o.status) {
    // amit itt vagy a Foxpost már előrébb vitt, azt a BrickLink nem húzza vissza: visszafelé csak a tőle kapott állapot változhat
    if (f.status === 'Lemondva' || o.status !== 'Lemondva' && rang_(f.status) > rang_(o.status) || o.status === blAllapot_(o.blStatus, !!o.paidAt)) { p.status = f.status; p.statusAt = f.statusAt || new Date(); }
  }
  if (f.shippedAt && !o.shippedAt) p.shippedAt = f.shippedAt;
  if (items && !hand.items) { p.itemsText = tetelSzoveg_(items); p.pcs = items.reduce(function (s, x) { return s + x.qty; }, 0); }
  rendIr_(L, r, o, p);
  if (items && !hand.items) {
    var regi = tetelek_(o.no), kulcs = function (l) { return l.map(function (x) { return [x.item, x.type, x.cond, x.qty, x.price, x.name].join('~'); }).join('|'); };
    if (kulcs(regi) !== kulcs(items)) { items.forEach(function (x, i) { x.line = 'T' + (i + 1); }); tetelIr_(o.no, items); }
  }
  if (p.status && p.status !== from) naplo_(o.no, 'BrickLink', 'Állapot: ' + p.status, 'előtte: ' + from);
}
/** Kézzel átírt állapotnál: hol tart közben a BrickLink, ha ott már előrébb (vagy lemondva) van. */
function blElter_(o) { if (!o.blStatus) return ''; var s = blAllapot_(o.blStatus, !!o.paidAt); return s !== o.status && nyitott_(o.status) && rang_(s) > rang_(o.status) && !(o.fxStatus && s !== 'Lemondva') ? s : ''; }

// ---------- szinkron ----------
/** Ettől a naptól jöhetnek be rendelések; null: semmi. A dátum hibás formátuma ugyanúgy „semmi”, nem „minden”. */
function blKezdet_() {
  var d = function (k) { var m = /^\s*(\d{4})[-.\/ ]+(\d{1,2})[-.\/ ]+(\d{1,2})/.exec(prop_(k)); return m ? Utilities.parseDate(m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2), 'Europe/Budapest', 'yyyy-MM-dd') : null; };
  if (prop_('IMPORT_FROM') && !d('IMPORT_FROM')) return null;
  var t = d('IMPORT_FROM') || d('GO_LIVE'); if (!t) return null;
  return new Date(Math.max(+t, Date.now() - megorzes_().ev * EV));
}
function blReszlet_(id, withItems) {
  var d = bl_('GET', '/orders/' + id); if (!d.ok) return d;
  if (!withItems) return { ok: true, d: d.data };
  var it = bl_('GET', '/orders/' + id + '/items'); if (!it.ok) return it;
  return { ok: true, d: d.data, items: blTetelek_(it.data) };
}
/** Egyszerre csak egy BrickLink-szinkron fut (a kézi frissítés és az időzítő nem kerülgeti egymást). */
function blSzinkron_(ms) {
  if (!blVan_()) return { state: 'nincs kulcs' };
  if (!blKezdet_()) return { state: 'nincs induló nap' };
  var c = CacheService.getScriptCache(), my = Utilities.getUuid(), t0 = Date.now();
  if (!zarban_(function () { if (c.get('blfut')) return false; c.put('blfut', my, 340); return true; })) return { state: 'fut' };
  try { return blFut_(t0, ms); } finally { if (c.get('blfut') === my) c.remove('blfut'); }
}
function blFut_(t0, ms) {
  var P = PropertiesService.getScriptProperties(), kezdet = +blKezdet_(), list = bl_('GET', '/orders', { direction: 'in', filed: 'false' });
  if (!list.ok) { P.setProperty('BL_HIBA', list.error); return { state: 'hiba', error: list.error }; }
  P.deleteProperty('BL_HIBA');
  var heads = list.data || [], lezart = prop_('IMPORT_FROM') + '|' + prop_('GO_LIVE');
  if (Date.now() - Number(prop_('BL_LEZART_AT') || 0) > 6 * 3600e3 || prop_('BL_LEZART_HOL') !== lezart) {   // a lerakott („filed”) rendelések ritkán változnak
    var filed = bl_('GET', '/orders', { direction: 'in', filed: 'true' });
    if (filed.ok) { heads = heads.concat(filed.data || []); P.setProperties({ BL_LEZART_AT: String(Date.now()), BL_LEZART_HOL: lezart }); }
  }
  var jobs = zarban_(function () {   // 1. az ismeretlen rendelések azonnal bekerülnek a lista adataival
    var L = lap_('rend'), by = {}, uj = [], seen = {}, out = [], now = new Date();
    mind_(L).forEach(function (row) { var o = obj_(L, row); if (o.src === 'BrickLink') by[o.ext] = o; });
    heads.forEach(function (d) {
      var id = String(d.order_id || ''); if (!/^\d+$/.test(id) || seen[id]) return; seen[id] = 1;
      var o = by[id], sig = blAlair_(d), t = +new Date(d.date_ordered);
      if (o && o.anon) return;
      if (!o) {
        if (!(t >= kezdet)) return;   // az induló nap előtti (vagy dátum nélküli) rendelés nem jön be
        var f = blMezok_(d); f.no = 'BL-' + id; f.src = 'BrickLink'; f.ext = id; f.mailOn = 'igen'; f.created = f.updated = now; f.statusAt = f.statusAt || f.date; f.pcs = Number(d.total_count) || 0; f.keys = kulcsok_(f); uj.push(f);
        out.push({ id: id, items: true, t: t, fresh: 1 });
      } else if (!o.blDetail) out.push({ id: id, items: true, t: +o.date || 0, fresh: nyitott_(o.status) ? 1 : 0 });
      else if (o.blSig !== sig) out.push({ id: id, items: true, t: +o.date || 0, fresh: 2 });
      else if (nyitott_(o.status)) out.push({ id: id, items: false, t: +o.date || 0, fresh: 1 });   // cím, csomagszám, megjegyzés a lista jele nélkül is változhat
    });
    Object.keys(by).forEach(function (id) { if (!seen[id] && !by[id].blDetail && !by[id].anon) out.push({ id: id, items: true, t: +by[id].date || 0, fresh: 0 }); });
    uj.sort(function (a, b) { return (a.date || 0) - (b.date || 0); }); hozzafuz_(L, uj);
    if (uj.length) naplo_('', 'BrickLink', uj.length + ' új rendelés');
    return out;
  });
  jobs.sort(function (a, b) { return b.fresh - a.fresh || b.t - a.t; });
  return blReszletek_(jobs, t0, ms);
}
/** 2. a részletek tízesével, zár nélkül lekérve. Megszakadás után ott folytatja, ahol a táblázatban hiányzik a részlet. */
function blReszletek_(jobs, t0, ms) {
  var P = PropertiesService.getScriptProperties(), done = 0, bad = 0, err = '', rossz = json_(prop_('BL_ROSSZ'), {}), rosszV = false;
  while (jobs.length && Date.now() - t0 < ms && blHasznalt_() < BL_NAPI && bad < 3) {
    var got = [];
    while (jobs.length && got.length < 10 && Date.now() - t0 < ms && bad < 3 && blHasznalt_() < BL_NAPI) {
      var j = jobs.shift(), x = blReszlet_(j.id, j.items);
      if (x.ok) { got.push({ id: j.id, d: x.d, items: x.items }); bad = 0; }
      else if (x.code >= 400 && x.code < 500 && x.code !== 401 && x.code !== 403 && x.code !== 429) {   // ezt az egyet nem adja ki (pl. törölt rendelés)
        rossz[j.id] = (rossz[j.id] || 0) + 1; rosszV = true; if (rossz[j.id] >= 3) got.push({ id: j.id, none: true });
      } else { bad++; err = x.error; }
    }
    if (got.length) zarban_(function () {
      var L = lap_('rend'), ids = oszlop_(L, 'no');
      got.forEach(function (g) {
        var r = ids.lastIndexOf('BL-' + g.id) + 2; if (r < 2) return; var o = rendOlvas_(L, r);
        if (g.none) { modosit_(L, r, o, { blDetail: new Date() }); naplo_(o.no, 'BrickLink', 'A részletek már nem kérhetők le'); delete rossz[g.id]; return; }
        var f = blMezok_(g.d); f.blSig = blAlair_(g.d); blBeir_(L, r, o, f, g.items); done++;
      });
    });
  }
  if (rosszV) P.setProperty('BL_ROSSZ', JSON.stringify(rossz).slice(0, 8000));
  if (bad >= 3) P.setProperty('BL_HIBA', err);
  var need = zarban_(function () { var L = lap_('rend'), src = oszlop_(L, 'src'), dt = oszlop_(L, 'blDetail'), an = oszlop_(L, 'anon'); return src.filter(function (s, i) { return s === 'BrickLink' && !dt[i] && !an[i]; }).length; });
  if (need) blFolytatas_();
  return { state: need ? 'import' : 'kész', done: done, left: need, error: err || undefined };
}
/** Az első behúzás folytatása egy perc múlva, a napi futási és hívási kereten belül. */
function blFolytatas_() {
  var k = 'BL_PERC_' + Utilities.formatDate(new Date(), 'Europe/Budapest', 'yyyyMMdd');
  if (Number(prop_(k) || 0) >= BL_IMPORT_PERC * 60 || blHasznalt_() >= BL_NAPI) return;
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'blFolytat'; })) return;
  ScriptApp.newTrigger('blFolytat').timeBased().after(60e3).create();
}
function blFolytat() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'blFolytat') ScriptApp.deleteTrigger(t); });
  var P = PropertiesService.getScriptProperties(), k = 'BL_PERC_' + Utilities.formatDate(new Date(), 'Europe/Budapest', 'yyyyMMdd'), t0 = Date.now();
  P.getKeys().forEach(function (x) { if (x.indexOf('BL_PERC_') === 0 && x !== k) P.deleteProperty(x); });
  try { blSzinkron_(270e3); } finally { P.setProperty(k, String(Number(prop_(k) || 0) + Math.round((Date.now() - t0) / 1000))); }
}
function blEgy_(id) {
  if (!blVan_()) return;
  var x = blReszlet_(id, true); if (!x.ok) throw new Kerdes_('A BrickLink most nem adta ki ezt a rendelést. Próbáld újra később.');
  zarban_(function () { var y = rend_('BL-' + id), f = blMezok_(x.d); f.blSig = blAlair_(x.d); blBeir_(y.L, y.r, y.o, f, x.items); });
}
function blAllas_(all) {
  var n = 0, left = 0; all.forEach(function (o) { if (o.src === 'BrickLink') { n++; if (!o.blDetail && !o.anon) left++; } });
  var K = blVan_() ? blKezdet_() : null;
  return { n: n, left: left, error: prop_('BL_HIBA'), from: K ? ido_(K) : null, past: !!prop_('IMPORT_FROM') };
}
/** A vevő üzenetei csak megnyitáskor töltődnek le, nem tároljuk őket. */
function blUzenetek_(id) {
  var r = bl_('GET', '/orders/' + id + '/messages'); if (!r.ok) throw new Kerdes_('Az üzenetek most nem érhetők el.');
  return (r.data || []).slice(-12).map(function (m) { return { from: kibont_(m.from), subject: kibont_(m.subject).slice(0, 120), body: kibont_(String(m.body || '').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').trim().slice(0, 1500), at: m.dateSent || m.date_sent || null }; });
}

// ---------- készlet: a máshol eladott darabok levonása ----------
/*
 * Minden levonás és visszaadás egy sor a „Készletmozgások” lapon:
 *   terv → folyamatban → kész      (próbaüzemben: terv → próba, a BrickLinken semmi nem változik)
 *   hiány: nem volt elég a BrickLinken · ellenőrizni: kézzel kell megnézni · törölve: még a végrehajtás előtt okafogyottá vált
 * A „folyamatban” jel és az előtte mért darabszám a hívás ELŐTT mentődik. Ha a válasz elveszik, a mostani darabszámból látszik, megtörtént-e,
 * ezért ugyanaz a tétel nem vonódik le kétszer. BrickLink-rendelés sosem kerül ide: azt a BrickLink maga vonja le.
 */
function lotok_(type, item, cond) {
  var c = CacheService.getScriptCache(), inv = json_(c.get('inv:' + item), null);
  if (!inv) { inv = webKeszlet_().items.filter(function (i) { return i.no === item && !i.preorder; }).map(function (i) { return { type: i.type, cond: i.cond, lots: i.lots || [i.id] }; }); c.put('inv:' + item, JSON.stringify(inv), 300); }
  var out = []; inv.forEach(function (i) { if ((!type || i.type === type) && (!cond || i.cond === cond)) out = out.concat(i.lots); });
  return out.map(Number).filter(function (x, i, a) { return x > 0 && a.indexOf(x) === i; }).sort(function (a, b) { return a - b; });   // a legrégebbi BrickLink-tétel elöl
}
/** Melyik BrickLink-tételből mennyi menne le. Semmit nem változtat. */
function lotTerv_(type, item, cond, qty) {
  var out = { item: item, qty: qty, lots: [], short: 0, error: '' }, left = qty;
  if (!item || !type) { out.short = qty; out.error = 'nincs kapcsolva készlethez'; return out; }
  if (!blVan_()) { out.short = qty; out.error = 'nincsenek BrickLink-kulcsok'; return out; }
  var ids = lotok_(type, item, cond);
  for (var i = 0; i < ids.length && left; i++) {
    var g = bl_('GET', '/inventories/' + ids[i]);
    if (!g.ok) { if (g.code !== 404) { out.error = g.error; break; } continue; }
    var have = Number(g.data.quantity) || 0; if (have < 1 || g.data.is_stock_room) continue;
    var n = Math.min(have, left); out.lots.push({ lot: String(ids[i]), have: have, take: n, after: have - n }); left -= n;
  }
  out.short = left; return out;
}
/** A mozgások összehangolása a rendeléssel. Ugyanaz a hívás többször is ugyanazt az eredményt adja. Csak zárban hívható. */
function keszletEgyeztet_(o, items) {
  if (o.src === 'BrickLink') return;
  var M = lap_('mozg'), mv = sorai_('mozg', o.no), on = o.stock !== 'nem' && o.stock !== 'később' && o.status !== 'Lemondva', want = {}, lines = {}, uj = [], seq = mv.length, now = new Date();
  items.forEach(function (x) { if (x.item && x.type) { want[x.line] = on ? x.qty : 0; lines[x.line] = x; } });
  mv.forEach(function (m) { if (!(m.line in want)) want[m.line] = 0; });
  var add = function (m) { m.id = o.no + '/' + (++seq); m.no = o.no; m.state = 'terv'; m.at = now; m.tries = 0; uj.push(m); };
  Object.keys(want).forEach(function (line) {
    var my = mv.filter(function (m) { return m.line === line && m.state !== 'törölve'; }), back = {}, have = 0;
    my.forEach(function (m) { have -= m.delta; if (m.of) back[m.of] = (back[m.of] || 0) + m.delta; });
    var diff = want[line] - have, x = lines[line];
    if (diff > 0) {
      var plan = (x.plan || []).filter(function (p) { return p && /^\d+$/.test(p.lot) && darab_(p.take); }), sum = plan.reduce(function (s, p) { return s + darab_(p.take); }, 0), ok = plan.length && sum <= diff ? lotok_(x.type, x.item, x.cond).map(String) : [];
      if (ok.length && plan.every(function (p) { return ok.indexOf(String(p.lot)) > -1; })) { plan.forEach(function (p) { add({ line: line, type: x.type, item: x.item, cond: x.cond, lot: String(p.lot), delta: -darab_(p.take) }); }); diff -= sum; }
      if (diff > 0) add({ line: line, type: x.type, item: x.item, cond: x.cond, lot: '', delta: -diff });
    } else if (diff < 0) {
      var need = -diff;
      my.filter(function (m) { return m.delta < 0; }).reverse().forEach(function (m) {
        var free = -m.delta - (back[m.id] || 0), n = Math.min(free, need); if (n <= 0) return; need -= n;
        if ((m.state === 'terv' || m.state === 'hiány') && !back[m.id]) modosit_(M, m.row, m, n === -m.delta ? { state: 'törölve', at: now } : { delta: m.delta + n });   // még nem ment el: elég a tervet csökkenteni
        else add({ line: line, type: m.type, item: m.item, cond: m.cond, lot: m.lot, delta: n, of: m.id });
      });
    }
  });
  hozzafuz_(M, uj);
}
/** A függő mozgások végrehajtása egyesével, mindegyik külön zárban, hogy a pénztár közben is mehessen. */
function keszletFuttat_(no, ms) {
  var t0 = Date.now(), volt = {}, fut = true;
  while (fut && Date.now() - t0 < ms) fut = zarban_(function () {
    var M = lap_('mozg'), st = oszlop_(M, 'state'), nos = no ? oszlop_(M, 'no') : null;
    for (var i = 0; i < st.length; i++) {
      if (st[i] !== 'terv' && st[i] !== 'folyamatban' || nos && nos[i] !== no) continue;
      var r = i + 2, m = rendOlvas_(M, r); if (volt[m.id]) continue; volt[m.id] = 1;
      try { mozgas_(M, r, m); } catch (err) { hiba_('készlet', err); }
      return true;
    }
    return false;
  });
}
function mozgas_(M, r, m) {
  var ir = function (p) { p.at = new Date(); modosit_(M, r, m, p); }, take = m.delta < 0, n = Math.abs(m.delta), sn = m.item.replace(/-1$/, ''), sokadik = (m.tries || 0) >= 4;
  var parent = m.of ? sorai_('mozg', m.no).filter(function (x) { return x.id === m.of; })[0] : null;
  if (parent && (parent.state === 'terv' || parent.state === 'folyamatban' || parent.state === 'ellenőrizni')) return;   // előbb a levonásnak kell eldőlnie
  if (proba_() && m.state === 'terv' || parent && parent.state === 'próba') { ir({ state: 'próba', err: '' }); naplo_(m.no, 'Rendszer', 'Készlet (próbaüzem)', sn + ': ' + (take ? '−' : '+') + n + ' db lenne'); return; }
  if (!blVan_()) return;
  if (m.state === 'folyamatban') return dontes_(M, r, m, bl_('GET', '/inventories/' + m.lot), 'megszakadt a művelet');
  if (!m.lot) {   // melyik tételből? a legrégebbivel kezdve; több tételre is szétoszolhat
    var t = lotTerv_(m.type, m.item, m.cond, n); if (t.error) return ir({ err: t.error, tries: (m.tries || 0) + 1 });
    var parts = t.lots.map(function (l) { return { lot: l.lot, delta: -l.take, state: 'terv' }; });
    if (t.short) parts.push({ lot: '', delta: -t.short, state: 'hiány' });
    hozzafuz_(M, parts.slice(1).map(function (p) { return { id: m.id + '.' + veletlen_(3), no: m.no, line: m.line, type: m.type, item: m.item, cond: m.cond, lot: p.lot, delta: p.delta, state: p.state, at: new Date(), tries: 0 }; }));
    ir(parts[0]); n = Math.abs(m.delta);
    if (t.short) naplo_(m.no, 'Rendszer', 'Nem volt elég a BrickLinken', sn + ': ' + t.short + ' db hiányzik');
    if (m.state === 'hiány') return;
  }
  var g = bl_('GET', '/inventories/' + m.lot);
  if (!g.ok) {
    if (g.code !== 404) return ir({ err: g.error, tries: (m.tries || 0) + 1 });
    return take ? ir({ lot: '', err: 'a tétel közben elfogyott, másikat keresünk', tries: (m.tries || 0) + 1 }) : ir({ state: 'ellenőrizni', err: 'ez a tétel már nincs a BrickLinken – tedd vissza kézzel: ' + n + ' db' });
  }
  var cur = Number(g.data.quantity) || 0;
  if (g.data.item && g.data.item.no && String(g.data.item.no) !== m.item) return ir({ state: 'ellenőrizni', err: 'a BrickLink-tételben más termék van' });
  if (take && cur < n) return ir({ lot: '', err: 'közben fogyott belőle, újratervezzük', tries: (m.tries || 0) + 1 });   // nulla alá soha nem megyünk
  var body = { quantity: (take ? '-' : '+') + n };
  if (take && cur === n && !g.data.is_retain) body.is_retain = true;            // „retain” nélkül a BrickLink törölhetné a nullára fogyott tételt
  if (!take && cur === 0 && g.data.is_stock_room) body.is_stock_room = false;   // a nullára fogyott tétel a raktárba (stockroom) került: visszatesszük a boltba
  ir({ state: 'folyamatban', before: cur, err: '' }); SpreadsheetApp.flush();
  var u = bl_('PUT', '/inventories/' + m.lot, null, body);
  if (u.ok) return kesz_(M, r, m, (u.data || {}).quantity);
  if (u.code) return ir({ state: sokadik ? 'ellenőrizni' : 'terv', err: u.error, tries: (m.tries || 0) + 1 });   // a BrickLink egyértelműen visszautasította
  dontes_(M, r, m, bl_('GET', '/inventories/' + m.lot), u.error);
}
function kesz_(M, r, m, after) {
  modosit_(M, r, m, { state: 'kész', after: after != null && isFinite(after) ? Number(after) : m.before + m.delta, at: new Date(), err: '' });
  naplo_(m.no, 'Rendszer', 'BrickLink-készlet', m.item.replace(/-1$/, '') + ': ' + (m.delta < 0 ? '−' : '+') + Math.abs(m.delta) + ' db (tétel: ' + m.lot + ')');
}
/** Elveszett válasz után a mostani darabszámból dől el, megtörtént-e a változás. */
function dontes_(M, r, m, g, why) {
  if (!g.ok) { if (g.code === 404) modosit_(M, r, m, { state: 'ellenőrizni', err: 'a tétel eltűnt a BrickLinkről művelet közben', at: new Date() }); return; }   // marad „folyamatban”, a következő kör újra megnézi
  var cur = Number(g.data.quantity) || 0;
  if (cur === m.before + m.delta) return kesz_(M, r, m, cur);
  if (cur === m.before) return modosit_(M, r, m, { state: 'terv', err: why, tries: (m.tries || 0) + 1, at: new Date() });
  modosit_(M, r, m, { state: 'ellenőrizni', err: 'nem egyértelmű, lement-e: előtte ' + m.before + ', most ' + cur + ' db', at: new Date() });
}
/** „Ellenőrizni” jelű mozgás lezárása: done = rendben van, retry = nem történt meg, próbálja újra. */
function keszletRendez_(o) {
  var no = zarban_(function () {
    var M = lap_('mozg'), r = oszlop_(M, 'id').indexOf(String(o.id)) + 2; if (r < 2) throw new Kerdes_('Nincs ilyen készletmozgás.');
    var m = rendOlvas_(M, r); if (m.state !== 'ellenőrizni' && m.state !== 'hiány') throw new Kerdes_('Ez már rendben van.');
    if (o.how === 'retry') modosit_(M, r, m, { state: 'terv', err: '', tries: 0, at: new Date(), lot: m.state === 'hiány' ? '' : m.lot });
    else modosit_(M, r, m, { state: m.state === 'hiány' ? 'hiány' : 'kész', err: 'kézzel lezárva', at: new Date() });
    naplo_(m.no, KI_, o.how === 'retry' ? 'Készlet: újrapróbálás' : 'Készlet: kézzel rendezve', m.item.replace(/-1$/, '')); return m.no;
  });
  keszletFuttat_(no, 30e3); return { order: reszlet_(rend_(no)) };
}
