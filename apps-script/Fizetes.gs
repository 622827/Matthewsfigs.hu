/**
 * Fizetés és nyitás: mikor fogadhat rendelést a bolt, mi választható, a készlet lefoglalása, a Stripe-fizetés, az átutalás
 * határideje, és a vevő fizetési oldala. A bankkártya adatait kizárólag a Stripe látja.
 *
 * Alapelv: egy fizetés csak akkor számít megtörténtnek, ha mi magunk kérdeztük le a Stripe-tól a saját kulcsunkkal. A böngésző
 * és a webhook csak jelzés („nézz rá”), a tartalmukat nem használjuk. Visszatérítést ez a program soha nem indít, csak mutatja.
 */
const STRIPE_API = 'https://api.stripe.com/v1', STRIPE_VER = '2024-06-20';   // rögzített API-változat
const FAJTAK = ['locker', 'home', 'letter', 'packeta', 'pickup'];
const MAX_NYITOTT = 30, MAX_VEVO = 3;   // ennyi kifizetetlen webshoprendelés foglalhat készletet egyszerre (összesen egy nap alatt, illetve vevőnként)

// ---------- mi választható? ----------
function boltCfg_() { return JSON.parse(UrlFetchApp.fetch(SITE + '/data/shop.json?t=' + Date.now()).getContentText()); }
function egesz_(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v && v < 1e7; }
/** Egy mód díja az adott országba, vagy null. Külföldre csak Packeta és sima levél mehet: ajánlott levélben a Posta külföldre nem visz árut (Terméklapok 1. és 17.1. pont). */
function dij_(x, c) {
  if (!x || FAJTAK.indexOf(x.kind) < 0) return null;
  var f = c === 'HU' ? x.fee : x.kind === 'packeta' || x.kind === 'letter' && !x.tracked ? sajat_(x.countries || {}, c) : null;
  return egesz_(f) ? f : null;
}
/** Az árazott szállítási módok. Aminek az ára null (vagy hibás), az sehol nem választható. */
function szallitasok_(cfg, c) {
  var out = {}, s = cfg.shipping || {}; c = c || 'HU';
  Object.keys(s).forEach(function (k) { var f = dij_(s[k], c); if (f != null) out[k] = Object.assign({}, s[k], { fee: f }); });
  return out;
}
function orszagOk_(cfg, c) { return c === 'HU' || /^[A-Z]{2}$/.test(c) && !!sajat_(cfg.countries || {}, c); }
function orszagNev_(cfg, c, en) { var o = sajat_(cfg.countries || {}, c); return c === 'HU' ? (en ? 'Hungary' : 'Magyarország') : o ? o[en ? 1 : 0] : c; }
/** Levélként csak az engedélyezett fajtájú termék mehet, legfeljebb ennyi darab. Hiányzó szabálynál semmi. */
function levelkent_(cfg, lines) {
  var L = cfg.letter || {}; if (!Array.isArray(L.types) || !(egesz_(L.max_pcs) && L.max_pcs > 0) || !lines.length) return false;
  var n = 0; return lines.every(function (l) { n += l.qty; return L.types.indexOf(l.type) > -1; }) && n <= L.max_pcs;
}
/** mod: a szallitasok_ egyik eleme. Az ingyenes szállítás csak Magyarországra szól. */
function szallDij_(cfg, mod, sub, c) { return c === 'HU' && egesz_(cfg.free_shipping_from) && cfg.free_shipping_from > 0 && sub >= cfg.free_shipping_from ? 0 : mod.fee; }
function atvetelCim_(cfg) { return prop_('ATVETEL_CIM') || str_(cfg && cfg.pickup_address, 200); }
/** A beállított fizetési módok. teszt: próbarendelésnél a Stripe tesztkulcsa is jó, éles vevőnél soha: azzal ingyen lehetne vásárolni. */
function fizetesek_(cfg, teszt) {
  var p = cfg.payment || {}, sz = szallitasok_(cfg), van = function (list) { return Object.keys(sz).some(function (k) { return list.indexOf(sz[k].kind) > -1; }); }, mod = stripeMod_(), out = {};
  out.card = !!p.card && (mod === 'live' && !teszt || mod === 'test' && !!teszt);
  out.transfer = !!p.transfer && !!prop_('BANK_ACCOUNT');
  out.cod = !!p.cod && egesz_(cfg.cod_fee) && out.transfer && van(['locker', 'home']);   // aki nem törzsvásárló, az helyette utalhat, ezért kell hozzá az átutalás
  out.onsite = !!p.onsite && van(['pickup']);
  return out;
}
function fizetesOk_(pay, kind, c) { return pay === 'cod' ? (!c || c === 'HU') && (kind === 'locker' || kind === 'home') : pay === 'onsite' ? kind === 'pickup' : pay === 'card' || pay === 'transfer'; }

/** Ami hiányzik az induláshoz, magyarul. block: emiatt a bolt zárva marad akkor is, ha a shop.json szerint nyitva van. */
function hianyok_(cfg) {
  var out = [], b = function (ok, text) { if (!ok) out.push({ text: text, block: true }); }, f = function (ok, text) { if (!ok) out.push({ text: text, block: false }); };
  var sz = szallitasok_(cfg), kulcs = Object.keys(sz), fiz = fizetesek_(cfg, false), fajta = function (k) { return kulcs.some(function (x) { return sz[x].kind === k; }); };
  b(/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.endpoint || ''), 'A weboldal még nem tudja, hova küldje a rendeléseket (shop.json: endpoint).');
  var e = eladoHiany_(); b(!e.length, 'Hiányzó adatok a szkripttulajdonságok között: ' + e.join(', ') + '.');
  b(kulcs.length, 'Egyik szállítási módnak sincs ára.');
  b(kulcs.some(function (k) { return ['card', 'transfer', 'onsite'].some(function (p) { return fiz[p] && fizetesOk_(p, sz[k].kind); }); }), 'Nincs egyetlen használható fizetési mód sem (bankszámlaszám vagy éles Stripe-kulcs kell).');
  b(!fajta('pickup') || atvetelCim_(cfg), 'A személyes átvétel pontos címe hiányzik (shop.json: pickup_address).');
  b(blVan_(), 'A BrickLink-kulcsok hiányoznak: nélkülük nem lehet lefoglalni a készletet, és ugyanaz a figura kétszer is elkelhetne.');
  b(!proba_(), 'Még próbaüzem van: a kifizetett darabok nem mennek le a BrickLinkről. Kapcsold be az éles módot.');
  f(stripeMod_() === 'live' || !(cfg.payment || {}).card, stripeKulcs_() ? stripeMod_() === 'test' ? 'A Stripe-kulcs tesztkulcs: bankkártyával a vevők nem fizethetnek.' : 'A Stripe-kulcs nem jó: korlátozott kulcs kell, amely rk_live_ kezdetű.' : 'Nincs Stripe-kulcs (STRIPE_KEY): bankkártyával nem lehet fizetni.');
  f(prop_('BANK_ACCOUNT') || !(cfg.payment || {}).transfer, 'Nincs bankszámlaszám (BANK_ACCOUNT): átutalással és utánvéttel nem lehet fizetni.');
  Object.keys(cfg.shipping || {}).forEach(function (k) { f(sz[k], 'Nincs ára, ezért nem választható: ' + label_(cfg.shipping[k]) + '.'); });
  f(!(fajta('locker') || fajta('home')) || prop_('FOXPOST_USER') && prop_('FOXPOST_PASS') && prop_('FOXPOST_APIKEY'), 'A Foxpost-kulcsok hiányoznak: a címkét a Foxpost oldalán kell elkészíteni.');
  f(levelFelado_().ok, 'A levelek nem a ' + MAIL_FROM_() + ' címről mennek: a Gmailben előbb fel kell venni küldő címnek (Beállítások → Fiókok → Levélküldés a következő néven). Addig a fiók saját címe a feladó.');
  f(prop_('OWNER_EMAIL'), 'Nincs megadva, hova jöjjön az értesítés az új rendelésekről (OWNER_EMAIL).');
  return out;
}
function nyitva_(cfg) { return cfg.open === true && !hianyok_(cfg).some(function (x) { return x.block; }); }
/** Az Admin „Indulási ellenőrzése”: a fentiek mellett megnézi a jogi oldalakat és az időzítőket is. */
function onellenorzes_() {
  var cfg = boltCfg_(), list = hianyok_(cfg), van = {};
  ['aszf', 'adatkezeles', 'impresszum'].forEach(function (f) { try { if (ELADO.nev && UrlFetchApp.fetch(SITE + '/' + f + '.html').getContentText().indexOf(esc_(ELADO.nev)) < 0) list.push({ text: f + '.html: nem az eladó neve van rajta.', block: false }); } catch (err) { hiba_('önellenőrzés', err); } });
  try { ScriptApp.getProjectTriggers().forEach(function (t) { van[t.getHandlerFunction()] = 1; }); if (!van.fizetesOra || !van.felorankent) list.push({ text: 'Az időzítők nem futnak: futtasd a „beallitas” függvényt.', block: false }); } catch (err) { hiba_('önellenőrzés', err); }
  return { open: nyitva_(cfg), wants: cfg.open === true, ready: !list.some(function (x) { return x.block; }), stripe: stripeMod_(), list: list };
}
/** Próbarendelés nyitás előtt: csak próbaüzemben, és csak a PROBA_KOD ismeretében. */
function probaKod_(o) { var k = prop_('PROBA_KOD'); return proba_() && k.length >= 16 && typeof o.proba === 'string' && egyezik_(o.proba, k); }
/** A pénztár ezt kérdezi meg betöltéskor. Titkot és vásárlói adatot nem tartalmaz. */
function boltAllapot_(o) {
  if (!korlat_('bolt', 120, 60)) return { ok: false, error: 'rate' };
  var cfg = boltCfg_(), teszt = probaKod_(o);
  return { ok: true, open: teszt || nyitva_(cfg), test: teszt, pays: fizetesek_(cfg, teszt) };
}

// ---------- törzsvásárló ----------
function telSzam_(s) { return String(s || '').replace(/\D/g, '').replace(/^06/, '36'); }
/**
 * Törzsvásárló: volt már kifizetett ÉS átvett rendelése ugyanezzel az e-mail-címmel és telefonszámmal, vagy a tulajdonos kézzel annak jelölte.
 * A kézi „nem” mindent felülír. Az eredményt a böngészőnek soha nem áruljuk el.
 */
function torzsvasarlo_(all, cust) {
  var tel = telSzam_(cust.phone), k = torzsKezi_(cust.email); if (k) return k.state === 'igen' && (!k.phone || k.phone === tel);
  return all.some(function (x) { return x.status === 'Átvéve' && !!x.paidAt && !x.anon && !x.test && x.email.toLowerCase() === cust.email && (!telSzam_(x.phone) || telSzam_(x.phone) === tel); });
}
function torzsKezi_(email) { if (!email) return null; var L = lap_('torzs'), i = oszlop_(L, 'email').lastIndexOf(String(email).toLowerCase()); return i < 0 ? null : rendOlvas_(L, i + 2); }
/** Admin: on = true / false kézi jelölés, null = vissza az automatikus szabályhoz. */
function torzsJelol_(o) {
  return muvelet_(o.no, function (x) {
    if (!x.o.email) throw new Kerdes_('Ehhez e-mail-cím kell a rendelésben.');
    var L = lap_('torzs'), i = oszlop_(L, 'email').lastIndexOf(x.o.email.toLowerCase());
    if (i > -1) L.sh.deleteRows(i + 2, 1);
    if (o.on !== null && o.on !== undefined) hozzafuz_(L, [{ email: x.o.email.toLowerCase(), phone: telSzam_(x.o.phone), state: o.on ? 'igen' : 'nem', at: new Date(), who: KI_ }]);
    rendIr_(x.L, x.r, x.o, { regular: o.on ? 'igen' : '' }); naplo_(x.o.no, KI_, o.on === true ? 'Törzsvásárlónak jelölve' : o.on === false ? 'Nem törzsvásárló' : 'Törzsvásárló: automatikus');
  });
}

// ---------- készlet: kosár, megrendelés, levonás ----------
/*
 * Három lépcső, hogy ugyanaz a darab ne kelhessen el kétszer:
 *   1. kosár: 20 percre félretesszük, de csak a webshop többi vevője elől (a BrickLink nem változik);
 *   2. megrendelés: a webshopban addig foglalt, amíg fizetni lehet (stock = „később”), és előtte megnézzük a BrickLink élő darabszámát;
 *   3. fizetés (utánvétnél és személyes fizetésnél a tulajdonos „Elfogadom” gombja): ekkor megy le a BrickLinkről (stock = „igen”).
 * Ha a BrickLinken közben elkelt, a levonás kiderül: hangos riasztás és levélpiszkozat készül, pénzt a program nem utal vissza.
 */
const TART_KULCS = 'tartas', TART_SOK = 6;   // ennyi lejárt, vásárlás nélküli félretétel után (3 óra alatt) a termék kosárba tétele már nem zár ki mást
/** { s: { látogató: { u: lejárat, i: { cikkszám: db } } }, x: { cikkszám: [lejárt félretételek ideje] } }. Csak zárban írható. Ha a gyorsítótár elveszik, csak a félretétel szűnik meg. */
function tartOlvas_() {
  var H = json_(CacheService.getScriptCache().get(TART_KULCS), null) || { s: {}, x: {} }, now = Date.now();
  Object.keys(H.s).forEach(function (k) { if (H.s[k].u > now) return; Object.keys(H.s[k].i).forEach(function (no) { (H.x[no] = H.x[no] || []).push(H.s[k].u); }); delete H.s[k]; });
  Object.keys(H.x).forEach(function (no) { H.x[no] = H.x[no].filter(function (t) { return now - t < 3 * 3600e3; }).slice(-TART_SOK); if (!H.x[no].length) delete H.x[no]; });
  return H;
}
function tartIr_(H) { var t = JSON.stringify(H); if (t.length < 90000) CacheService.getScriptCache().put(TART_KULCS, t, 21600); }
/** Mások félretett darabjai. Amit gyanúsan sokszor tettek félre vásárlás nélkül, az nem számít. */
function tartMasok_(H, sid) {
  var out = {}; Object.keys(H.s).forEach(function (k) { if (k !== sid) Object.keys(H.s[k].i).forEach(function (no) { if ((H.x[no] || []).length < TART_SOK) out[no] = (out[no] || 0) + H.s[k].i[no]; }); });
  return out;
}
/** A megrendelt, de a BrickLinkről még le nem vont darabok: { cikkszám: db }. */
function rendFoglal_() {
  var L = lap_('rend'), T = lap_('tetel'), n = L.sh.getLastRow() - 1, by = {}, out = {}, dry = proba_(); if (n < 1) return out;
  var no = oszlop_(L, 'no'), st = oszlop_(L, 'stock'), al = oszlop_(L, 'status'), te = oszlop_(L, 'test');
  no.forEach(function (x, i) { if (st[i] === 'később' && al[i] !== 'Lemondva' && (dry || !te[i])) by[x] = 1; });
  if (Object.keys(by).length) mind_(T).forEach(function (r) { var t = obj_(T, r); if (by[t.no]) out[t.item] = (out[t.item] || 0) + t.qty; });
  return out;
}
/** A közzétett készlet cikkszámonként, 5 percig megjegyezve. */
function kozzetett_() {
  var c = CacheService.getScriptCache(), m = json_(c.get('kozzetett'), null); if (m) return m;
  m = {}; webKeszlet_().items.forEach(function (i) { if (!i.preorder && i.qty > 0 && i.price > 0) m[i.no] = (m[i.no] || 0) + i.qty; }); c.put('kozzetett', JSON.stringify(m), 300); return m;
}
/**
 * A kosár félretétele. A látogatót csak egy véletlen jel azonosítja (az Apps Script nem lát IP-címet), ezért több korlát van:
 * egy termékből egy látogató legfeljebb a készlet felét, összesen 40 darabot köthet le, és a termékek legfeljebb 40%-a lehet lekötve.
 * Ami ebbe nem fér bele, az ugyanúgy megrendelhető, csak nincs félretéve. Válasz termékenként: tartva | szabad | nincs – darabszámot nem árulunk el.
 */
function kosar_(o) {
  var nem = { ok: false, error: 'rate' }; if (!korlat_('kosar', 240, 60)) return nem;
  if (!/^[\w-]{16,64}$/.test(o.sid || '') || !Array.isArray(o.items) || o.items.length > 60) return { ok: false, error: 'hibás' };
  var cfg = boltCfg_(), h = cfg.hold || {}, perc = Math.min(60, Math.max(5, Number(h.minutes) || 20)), max = Math.min(200, Number(h.max_pcs) || 40), m = kozzetett_(), fajta = Object.keys(m).length, want = {};
  o.items.forEach(function (x) { var q = Math.floor(Number(x && x.qty)), no = str_(x && x.no, 40); if (q > 0 && q < 1000 && Object.prototype.hasOwnProperty.call(m, no)) want[no] = q; else if (no && /^[\w.-]{1,40}$/.test(no)) want[no] = 0; });
  return zarban_(function () {
    var H = tartOlvas_(), me = H.s[o.sid], now = Date.now(), R = rendFoglal_(), M = tartMasok_(H, o.sid), out = {}, tart = {}, sum = 0, uj = !me;
    if (uj && !korlat_('ujkosar', 40, 60)) return nem;
    var lekotve = {}; Object.keys(H.s).forEach(function (k) { if (k !== o.sid) Object.keys(H.s[k].i).forEach(function (no) { lekotve[no] = 1; }); });
    Object.keys(want).forEach(function (no) {
      var q = want[no], van = (m[no] || 0) - (R[no] || 0) - (M[no] || 0); if (!q || van < q) { out[no] = 'nincs'; return; }
      var fer = q <= Math.max(1, Math.ceil(m[no] / 2)) && sum + q <= max && (lekotve[no] || Object.keys(lekotve).length < Math.max(5, fajta * 0.4)) && (H.x[no] || []).length < TART_SOK;
      out[no] = fer ? 'tartva' : 'szabad'; if (fer) { tart[no] = q; sum += q; lekotve[no] = 1; }
    });
    if (Object.keys(tart).length) H.s[o.sid] = { u: me ? me.u : now + perc * 60e3, i: tart }; else delete H.s[o.sid];   // új termék nem hosszabbítja meg az időt
    tartIr_(H);
    return { ok: true, items: out, until: H.s[o.sid] ? H.s[o.sid].u : null, now: now };
  });
}
/** Élő készlet a BrickLinkről. { ok, lines, sub } vagy { ok: false, error, short }. foglalt: mások félretett és megrendelt darabjai. */
function kosarAraz_(items, inv, msg, foglalt) {
  var M = lap_('mozg'), fugg = {}, lines = [], sub = 0, hivas = 0, seen = {}, dry = proba_();
  mind_(M).forEach(function (r) { var m = obj_(M, r); if (m.state === 'terv' || m.state === 'folyamatban' || dry && m.state === 'próba') { var k = m.lot ? 'l' + m.lot : 'i' + m.item; fugg[k] = (fugg[k] || 0) - m.delta; } });
  for (var k = 0; k < items.length; k++) {
    var it = items[k] || {}, no = str_(it.no, 40), qty = Number(it.qty);
    if (!no || !(qty > 0) || Math.floor(qty) !== qty || qty > 999 || seen[no]) return msg('Hibás tétel.', 'Invalid item.'); seen[no] = 1;
    var mind = inv.items.filter(function (l) { return l.no === no; }), first = mind[0] || {}, name = str_(first.name || no, 200), lots = [], elo = 0;
    var adag = mind.filter(function (l) { return !l.preorder && l.qty > 0 && egesz_(l.price) && l.price > 0; }).sort(function (x, y) { return x.price - y.price; });
    for (var a = 0; a < adag.length; a++) {
      var ids = adag[a].lots || [adag[a].id], keret = adag[a].qty;
      for (var b = 0; b < ids.length && keret > 0; b++) {
        var have = keret;
        if (blVan_()) {
          if (++hivas > 80) return msg('Túl sokféle termék van a kosárban. Kérjük, bontsd két rendelésre.', 'Too many different items. Please split the order.');
          var g = bl_('GET', '/inventories/' + Number(ids[b]));
          if (!g.ok && g.code !== 404) return msg('A készletet most nem tudjuk ellenőrizni. Próbáld újra pár perc múlva.', 'We cannot check the stock right now. Please try again in a few minutes.');
          have = g.ok && !g.data.is_stock_room ? Number(g.data.quantity) || 0 : 0;
        } else if (!dry) return msg('A webshop most nem fogad rendelést.', 'The shop does not take orders right now.');
        have = Math.min(keret, have - (fugg['l' + ids[b]] || 0)); if (have > 0) { lots.push({ cond: adag[a].cond || '', have: have, price: adag[a].price }); keret -= have; elo += have; }
      }
    }
    elo -= fugg['i' + no] || 0;
    if (elo - (foglalt[no] || 0) < qty) return elfogyott_(msg, no, name, elo - (foglalt[no] || 0));
    var left = qty, sum = 0, resz = [];
    lots.forEach(function (l) { var n = Math.min(left, l.have); if (n > 0) { var e = resz[resz.length - 1]; if (e && e.cond === l.cond && e.price === l.price) e.qty += n; else resz.push({ cond: l.cond, qty: n, price: l.price }); sum += n * l.price; left -= n; } });
    if (left) return elfogyott_(msg, no, name, 0);
    lines.push({ no: no, name: name, type: first.type || '', qty: qty, price: sum, resz: resz, elo: elo }); sub += sum;
  }
  return { ok: true, lines: lines, sub: sub };
}
/** A pontos darabszámot nem áruljuk el, csak azt, hogy van-e még belőle valamennyi. */
function elfogyott_(msg, no, name, van) { var r = van > 0 ? msg('„' + name + '”: ennyi már nincs belőle. Csökkentsd a darabszámot.', '"' + name + '": we do not have that many left. Please lower the quantity.') : msg('„' + name + '” időközben elfogyott. Kivettük a kosárból.', '"' + name + '" has just sold out. We removed it from your cart.'); r.short = {}; r.short[no] = van > 0 ? 1 : 0; return r; }
/** Zárban, közvetlenül a mentés előtt: az élő darabszám óta nem vitte-e el más? t0: az élő lekérdezés kezdete. */
function megSzabad_(lines, sid, t0) {
  var R = rendFoglal_(), T = tartMasok_(tartOlvas_(), sid), M = lap_('mozg'), ment = {};
  mind_(M).forEach(function (r) { var m = obj_(M, r); if (m.state === 'kész' && m.at && +m.at > t0) ment[m.item] = (ment[m.item] || 0) - m.delta; });
  for (var i = 0; i < lines.length; i++) { var l = lines[i]; if (l.elo - (R[l.no] || 0) - (T[l.no] || 0) - (ment[l.no] || 0) < l.qty) return l; }
  return null;
}
/** A rendelés levonásainak azonnali végrehajtása. Csak akkor igaz, ha minden darab tényleg a miénk. */
function foglal_(no) {
  for (var i = 0; i < 3; i++) {
    keszletFuttat_(no, 15e3);
    var st = sorai_('mozg', no).filter(function (m) { return m.state !== 'törölve'; }).map(function (m) { return m.state; });
    if (st.every(function (s) { return s === 'kész' || s === 'próba'; })) return true;
    if (st.some(function (s) { return s === 'hiány' || s === 'ellenőrizni'; })) return false;
  }
  return false;
}
/**
 * A darabok levonása a BrickLinkről, amikor eljött az ideje (fizetés, elfogadott utánvét vagy helyszíni fizetés, feladás). Egyszer fut le.
 * Hamis, ha közben elkelt: ilyenkor riasztás és levélpiszkozat készül.
 */
function levonHaKell_(no) {
  var kell = zarban_(function () {
    var x = rend_(no), o = x.o; if (o.stock !== 'később' || o.status === 'Lemondva' || !(o.paidAt || rang_(o.status) >= 3)) return false;
    rendIr_(x.L, x.r, o, { stock: 'igen' }); keszletEgyeztet_(o, tetelek_(no)); return true;
  });
  if (!kell) return true;
  var ok = false; try { ok = foglal_(no); } catch (err) { hiba_('levonás', err); }
  if (!ok) { riaszt_(no, 'Kifizették, de közben elfogyott a BrickLinken (vagy nem sikerült levonni). Nézd meg a BrickLink-készlet részt. A Gmail piszkozatai között van egy levél a vevőnek. Visszatéríteni a Stripe-ban vagy utalással lehet.'); levelPiszkozat_(no); }
  return ok;
}
/** Óránként: a fizetésre váró rendelések darabjai megvannak-e még a BrickLinken? Ha nem, még a fizetés előtt szólunk. */
function varoEllenor_() {
  var c = CacheService.getScriptCache(); if (!blVan_() || c.get('varo')) return; c.put('varo', '1', 3300);
  var L = lap_('rend'), elo = {};
  mind_(L).map(function (r) { return obj_(L, r); }).filter(function (o) { return o.stock === 'később' && o.status !== 'Lemondva' && !o.test && !/elkelt/.test(o.payIssue); }).sort(function (a, b) { return a.date - b.date; }).forEach(function (o) {
    var baj = false; tetelek_(o.no).forEach(function (t) {
      if (!t.type || !t.item) return; var k = t.type + t.item + t.cond;
      if (!(k in elo)) { elo[k] = 0; lotok_(t.type, t.item, t.cond).some(function (id) { var g = bl_('GET', '/inventories/' + id); if (!g.ok && g.code !== 404) { elo[k] = Infinity; return true; } if (g.ok && !g.data.is_stock_room) elo[k] += Number(g.data.quantity) || 0; return false; }); }
      elo[k] -= t.qty; if (elo[k] < 0) baj = true;
    });
    if (!baj) return;
    if (o.payKind === 'card' && o.stripeState === 'nyitva') { stripeLezar_(o.no); if (!rend_(o.no).o.paidAt && elenged_(o.no, 'készlet', 'közben elkelt a BrickLinken')) levelKi_(o.no, 'elkelt'); return; }
    riaszt_(o.no, 'A rendelt termék közben elkelt a BrickLinken. A vevő még nem fizetett: szólj neki. A Gmail piszkozatai között van egy levél.'); levelPiszkozat_(o.no);
  });
}
/** A rendelés lemondása és a darabok visszaadása. by: 'idő' (nem fizetett) vagy 'készlet' (közben elkelt). */
function elenged_(no, by, why) {
  var ok = zarban_(function () {
    var x = rend_(no); if (x.o.status === 'Lemondva' || by === 'idő' && (x.o.paidAt || x.o.status !== 'Fizetésre vár')) return false;
    rendIr_(x.L, x.r, x.o, { status: 'Lemondva', cancelBy: by, rid: '' }); naplo_(no, 'Rendszer', 'Lemondva', why); keszletEgyeztet_(x.o, tetelek_(no)); return true;
  });
  if (ok) try { keszletFuttat_(no, 20e3); } catch (err) { hiba_('készlet vissza', err); }   // ami most nem sikerül, azt az időzítő befejezi
  return ok;
}

/** Amit a tulajdonosnak mindenképp látnia kell: a rendelésen megmarad, amíg el nem intézi, és levél is megy róla. */
function riaszt_(no, text) {
  zarban_(function () { var x = rend_(no); if (x.o.payIssue.indexOf(text) < 0) rendIr_(x.L, x.r, x.o, { payIssue: (x.o.payIssue ? x.o.payIssue + '\n' : '') + text }); naplo_(no, 'Rendszer', 'Fizetési gond', text); });
  tulajLevel_('FIGYELEM, fizetési gond: ' + no, text + '\n\nRendelés: ' + no);
}
function tulajLevel_(targy, text) {
  var to = prop_('OWNER_EMAIL') || ELADO.email; if (!to) return;
  try { kuld_(to, targy, text + '\n\nRendeléskezelő: ' + SITE + '/befektetoknek.html', { fontos: true }); } catch (err) { hiba_('értesítő levél', err); }
}

// ---------- Stripe ----------
function stripeKulcs_() { return prop_('STRIPE_KEY').trim(); }
/** Élesben csak korlátozott (rk_live_) kulcsot fogadunk el: a teljes jogú sk_live_ kulccsal pénzt is ki lehetne venni a fiókból. */
function stripeMod_() { var k = stripeKulcs_(); return /^rk_live_\w{10,}$/.test(k) ? 'live' : /^(rk|sk)_test_\w{10,}$/.test(k) ? 'test' : ''; }
function urlap_(o, elo) {   // beágyazott mezők a Stripe alakjában: a[b][c]=x
  return Object.keys(o).map(function (k) { var n = elo ? elo + '[' + k + ']' : k, v = o[k]; return v && typeof v === 'object' ? urlap_(v, n) : encodeURIComponent(n) + '=' + encodeURIComponent(String(v)); }).join('&');
}
/** { ok, data } vagy { ok: false, code, error }. code 0: nem tudni, hogy a kérés célba ért-e. */
function stripe_(method, path, params, idem) {
  if (!stripeMod_()) return { ok: false, code: -1, error: 'nincs használható Stripe-kulcs' };
  var q = params ? urlap_(params) : '', opt = { method: method.toLowerCase(), muteHttpExceptions: true, followRedirects: false, headers: { Authorization: 'Bearer ' + stripeKulcs_(), 'Stripe-Version': STRIPE_VER } };
  if (idem) opt.headers['Idempotency-Key'] = idem;
  if (method === 'POST') { opt.contentType = 'application/x-www-form-urlencoded'; opt.payload = q; }
  try {
    var r = UrlFetchApp.fetch(STRIPE_API + path + (method === 'GET' && q ? '?' + q : ''), opt), code = r.getResponseCode(), j = json_(r.getContentText(), null);
    if (!j) return { ok: false, code: 0, error: 'a Stripe válasza nem értelmezhető' };
    if (code === 200) return { ok: true, data: j };
    var e = j.error || {}; hiba_('Stripe ' + code, e.code || e.type || '');   // a hibaszöveget nem naplózzuk: a kulcs vagy vásárlói adat része is lehet benne
    return { ok: false, code: code >= 500 || code === 409 || code === 429 ? 0 : code, error: 'Stripe-hiba (' + (e.code || code) + ')' };
  } catch (err) { return { ok: false, code: 0, error: 'a Stripe most nem érhető el' }; }
}
/** A forintot a Stripe két tizedessel számolja: 1490 Ft = 149000. */
function fillerben_(ft) { return Math.round(ft) * 100; }
/** Fizetőoldal a rendeléshez. Az összeg a táblázatból jön, a Stripe-hoz csak a rendelésszám és az e-mail-cím megy át. */
function stripeNyit_(no) {
  var o = rend_(no).o, lang = o.lang === 'en' ? 'en' : 'hu', vissza = fizLink_(no), nev = (lang === 'en' ? 'Order ' : 'Rendelés ') + no;
  if (o.stripeId) return stripe_('GET', '/checkout/sessions/' + o.stripeId).data || null;
  var p = { mode: 'payment', payment_method_types: ['card'], locale: lang, client_reference_id: no, metadata: { order: no }, customer_email: o.email, expires_at: Math.floor(Math.max(+o.payBy, Date.now() + 31 * 60e3) / 1000),
    line_items: [{ quantity: 1, price_data: { currency: 'huf', unit_amount: fillerben_(o.total), product_data: { name: nev } } }], payment_intent_data: { description: nev, metadata: { order: no } },
    success_url: vissza + '&fizetes=kesz', cancel_url: vissza + '&fizetes=megse' };
  var egyedi = 'mf-' + no + '-' + veletlen_(12);   // a sikertelenül indult rendelés száma újra kiosztható, ezért a kulcsban véletlen rész is van
  var r = null; for (var i = 0; i < 2; i++) { r = stripe_('POST', '/checkout/sessions', p, egyedi); if (r.ok || r.code) break; }   // ugyanazzal a kulccsal ismételve sem jön létre második fizetés
  var d = r.ok ? r.data : null; if (!d || !/^cs_(test|live)_\w+$/.test(d.id || '') || !stripeCim_(d.url)) return null;
  zarban_(function () { var x = rend_(no); rendIr_(x.L, x.r, x.o, { stripeId: d.id, stripeState: 'nyitva' }); });
  return d;
}
function stripeCim_(u) { return typeof u === 'string' && /^https:\/\/checkout\.stripe\.com\//.test(u) ? u : ''; }
/** A rendelés fizetésének egyeztetése a Stripe-pal. Ugyanaz a hívás többször is ugyanazt eredményezi. */
function stripeEgyeztet_(no) {
  var o = rend_(no).o; if (!o.stripeId) return null;
  var s = stripe_('GET', '/checkout/sessions/' + o.stripeId), d = s.data;
  if (!s.ok) {
    if (s.code === 404 && o.stripeState === 'nyitva' && Date.now() > +o.payBy) {   // kulcscsere (teszt → éles) után a régi fizetőoldal már nem kérdezhető le
      zarban_(function () { var x = rend_(no); rendIr_(x.L, x.r, x.o, { stripeState: 'ismeretlen' }); });
      if (elenged_(no, 'idő', 'a fizetőoldal már nem kérdezhető le') && !o.test) riaszt_(no, 'A Stripe ezt a fizetést nem ismeri a mostani kulccsal. Nézd meg a Stripe-ban, történt-e fizetés.');
    }
    return null;
  }
  if (d.payment_status === 'paid') fizetesBeir_(no, d);
  else if (d.status === 'expired') {
    zarban_(function () { var x = rend_(no); if (x.o.stripeState === 'nyitva') rendIr_(x.L, x.r, x.o, { stripeState: 'lejárt' }); });
    if (elenged_(no, 'idő', 'nem érkezett meg a bankkártyás fizetés') && Date.now() - o.date < NAP) levelKi_(no, 'felbehagyott');   // 24 órán túl már nem írunk
  }
  return d;
}
/** Megérkezett fizetés beírása. d: a Stripe-tól az imént lekért fizetőoldal. */
function fizetesBeir_(no, d) {
  var pi = String(d.payment_intent || ''), gond = '', uj = false;
  zarban_(function () {
    var x = rend_(no), o = x.o, p = { stripePi: pi, stripeState: 'fizetve' };
    if (o.stripePi) return;                                                             // ezt a fizetést már feldolgoztuk
    if (d.id !== o.stripeId || !d.metadata || d.metadata.order !== no) { gond = 'A Stripe-fizetés nem ehhez a rendeléshez tartozik.'; p = { stripeState: 'gond' }; }
    else if (d.livemode !== true && !o.test) { gond = 'Tesztfizetés érkezett egy valódi rendelésre. Valódi pénz nem jött, ne add fel a csomagot.'; p.stripeState = 'gond'; }
    else if (d.currency !== 'huf' || d.amount_total !== fillerben_(o.total)) { gond = 'Eltérő összeg érkezett: ' + ft_(Number(d.amount_total) / 100 || 0) + ' a ' + ft_(o.total) + ' helyett. A rendelést nem jelöltük kifizetettnek.'; p.stripeState = 'gond'; }
    else if (o.paidAt) gond = 'Kétszer fizették ki: bankkártyával is megérkezett a pénz. Az egyiket vissza kell téríteni.';
    else {
      p.paidAt = new Date(); uj = true;
      if (o.status === 'Lemondva') {
        if (o.cancelBy === 'idő') { p.status = 'Fizetve'; p.cancelBy = ''; }   // lejárt, de mégis kifizették: él tovább, ha a darab még megvan
        else gond = 'Lemondott rendelésre érkezett bankkártyás fizetés. Az összeget vissza kell téríteni.';
      } else if (rang_(o.status) < 2) p.status = 'Fizetve';
    }
    rendIr_(x.L, x.r, o, p); if (uj) naplo_(no, 'Stripe', 'Fizetve', ft_(o.total));
  });
  if (gond) return riaszt_(no, gond);
  if (uj && levonHaKell_(no)) levelKi_(no, 'fizetes');
}
/** A nyitott fizetőoldal lezárása, hogy egy lemondott vagy máshogy kifizetett rendelést már ne lehessen kifizetni. */
function stripeLezar_(no) {
  var o = rend_(no).o; if (!o.stripeId || o.stripeState !== 'nyitva') return;
  var r = stripe_('POST', '/checkout/sessions/' + o.stripeId + '/expire', {});
  if (r.ok) zarban_(function () { var x = rend_(no); rendIr_(x.L, x.r, x.o, { stripeState: 'lejárt' }); }); else stripeEgyeztet_(no);   // ha épp most fizették ki, az egyeztetés észreveszi
}
/** A fizetés mostani állása: visszatérítés és vitatott fizetés. Csak olvas. */
function stripeReszlet_(no) {
  var o = rend_(no).o; if (!o.stripePi) throw new Kerdes_('Ehhez a rendeléshez nincs bankkártyás fizetés.');
  var r = stripe_('GET', '/payment_intents/' + encodeURIComponent(o.stripePi), { expand: ['latest_charge'] }); if (!r.ok) throw new Kerdes_('A Stripe most nem adta ki a fizetést: ' + r.error + '.');
  var c = r.data.latest_charge || {}, vissza = Math.round((Number(c.amount_refunded) || 0) / 100);
  if (vissza !== (o.refund || 0)) zarban_(function () { var x = rend_(no); rendIr_(x.L, x.r, x.o, { refund: vissza }); naplo_(no, 'Stripe', 'Visszatérítve összesen', ft_(vissza)); });
  if (c.disputed && o.payIssue.indexOf('vitatja') < 0) riaszt_(no, 'A vevő a bankjánál vitatja a fizetést. Válaszolni a Stripe-ban kell, határidőre.');
  return { paid: Math.round((Number(r.data.amount_received) || 0) / 100), refunded: vissza, disputed: !!c.disputed, url: 'https://dashboard.stripe.com/' + (r.data.livemode ? '' : 'test/') + 'payments/' + o.stripePi };
}
/** Stripe-webhook. Az aláírást az Apps Script nem látja, ezért a beküldött adatból csak az esemény azonosítóját használjuk, és azt mi kérdezzük le. */
function stripeJel_(o) {
  if (!stripeMod_() || !korlat_('stripe', 30, 60)) return;
  var e = stripe_('GET', '/events/' + o.id); if (!e.ok) return;
  var x = e.data.data && e.data.data.object || {}, t = String(e.data.type || ''), L = lap_('rend'), no = '';
  var hol = function (k, v) { var i = v ? oszlop_(L, k).lastIndexOf(String(v)) : -1; return i < 0 ? '' : rendOlvas_(L, i + 2).no; };
  if (/^checkout\.session\./.test(t)) { no = hol('stripeId', x.id); if (no) stripeEgyeztet_(no); }
  else if (/^charge\./.test(t)) { no = hol('stripePi', x.payment_intent); if (no) stripeReszlet_(no); }
}

// ---------- a vevő fizetési oldala (kosar.html) ----------
/** A hivatkozásban lévő jel a rendelésszámból és egy titokból számolt kód: a rendelésszám ismerete önmagában nem elég hozzá. */
function fizJel_(no) { return jel_('', no); }
/** Titokból számolt jel (fizetési oldal, követőlink, hírlevél, e-mail-igazolás); a cél is benne van, ezért az egyik jel a másik helyen nem jó. */
function jel_(cel, v) { var t = prop_('FIZ_TITOK'); if (!t) { t = sha_(Utilities.getUuid() + Utilities.getUuid()); PropertiesService.getScriptProperties().setProperty('FIZ_TITOK', t); } return sha_(t + '|' + (cel ? cel + '|' : '') + v).slice(0, 32); }
function fizLink_(no) { return SITE + '/kosar.html#rendeles=' + encodeURIComponent(no) + '&k=' + zarban_(function () { return fizJel_(no); }); }
function fizetesAllapot_(o) {
  if (!korlat_('fizet', 90, 60)) return { ok: false, error: 'rate' };
  var no = str_(o.no, 30), nincs = { ok: true, found: false }, d = null;
  if (!prop_('FIZ_TITOK') || !egyezik_(str_(o.k, 40), fizJel_(no))) return nincs;
  var L = lap_('rend'), r = rendSor_(L, no); if (!r) return nincs;
  var x = rendOlvas_(L, r), c = CacheService.getScriptCache();
  if (x.stripeState === 'nyitva' && !c.get('fz:' + no)) { c.put('fz:' + no, '1', 3); d = stripeEgyeztet_(no); x = rend_(no).o; }
  var st = x.paidAt && /elfogyott|vissza kell téríteni/.test(x.payIssue) || x.stripeState === 'gond' ? 'gond' : x.paidAt ? 'fizetve' : x.status === 'Lemondva' ? 'lemondva' : x.payKind === 'card' ? 'var' : 'mas';
  return { ok: true, found: true, state: st, total: x.total, test: !!x.test, until: st === 'var' ? ido_(x.payBy) : undefined, url: st === 'var' && d && d.status === 'open' ? stripeCim_(d.url) : undefined };
}

// ---------- időzítő ----------
/** Tízpercenként: a nyitott kártyás fizetések egyeztetése, emlékeztető az átutalásokról, a lejárt foglalások feloldása. */
function fizetesOra() {
  var t0 = Date.now(), L = lap_('rend'), ma = [], list = mind_(L).map(function (r) { return obj_(L, r); }).filter(function (o) { return o.stripeState === 'nyitva' || o.src === 'Webshop' && o.status === 'Fizetésre vár' && !o.paidAt && o.payBy; });
  list.forEach(function (o) {
    if (Date.now() - t0 > 200e3) return;
    try {
      if (o.stripeState === 'nyitva') { if (o.status === 'Lemondva' || o.paidAt) stripeLezar_(o.no); else stripeEgyeztet_(o.no); return; }
      if (Date.now() > +o.payBy) { if (o.payKind !== 'transfer') { elenged_(o.no, 'idő', 'nem készült el a fizetőoldal'); return; } if (elenged_(o.no, 'idő', 'nem érkezett meg az átutalás')) levelKi_(o.no, 'lejart'); return; }
      if (o.payKind === 'transfer' && !o.remindAt && +o.payBy - Date.now() < NAP && Date.now() - o.date > NAP / 2) {
        zarban_(function () { var x = rend_(o.no); rendIr_(x.L, x.r, x.o, { remindAt: new Date() }); }); levelKi_(o.no, 'emlekezteto'); ma.push(o.no);
      }
    } catch (err) { hiba_('fizetés ' + o.no, err); }
  });
  if (ma.length) tulajLevel_('Nézd meg a bankszámlát: ' + ma.length + ' átutalás határideje jár le', 'Ha megjött a pénz, a rendelésnél nyomd meg a „Fizetve” gombot. Ami a határidőig nincs kifizetettnek jelölve, azt a rendszer törli, és a darabok újra megvehetők:\n\n' + ma.join('\n'));
  try { levelSor_(); } catch (err) { hiba_('levelek', err); }
  try { elallPotol_(); } catch (err) { hiba_('elállások', err); }
}
