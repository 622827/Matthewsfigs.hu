/**
 * Elállás az oldalon (45/2014. Korm. r. 22. §) és a kötelező jótállás jegye (151/2003. Korm. r.).
 *
 * Az elállás joga nem múlhat rajtunk, ezért:
 *   – minden nyilatkozatot eltárolunk, akkor is, ha egyik rendelésünkhöz sem illik (pl. Messengeren rendelt); a válaszból ez nem derül ki;
 *   – zárt bolt és hiányos beállítás mellett is működik; indoklást nem kérünk;
 *   – korlát csak az igazoló levélre van (címenként és összesen), mert azt idegen címre is lehetne küldetni. Ami kimarad, azt az időzítő pótolja, vagy az Admin szól.
 * Pénzt a program nem ad vissza: határidőt számol, és teendőt ír ki.
 */
const ELALL = { cimNap: 3, idegenNap: 30, potlas: 3, visszaNap: 14 };   // naponta ennyi igazolás megy egy címre / ismeretlen címekre összesen; ennyi napig pótoljuk; ennyi nap a visszatérítés

function elallSorok_(L) { L = L || lap_('ell'); return mind_(L).map(function (r, i) { var o = obj_(L, r); o._r = i + 2; return o; }).filter(function (o) { return o.id; }); }
function elallas_(o) {
  var en = o.lang === 'en', hiba = function (code, hu, eng) { return { ok: false, code: code, error: en ? eng : hu }; }, sor = function (v, n) { return str_(v, n).replace(/\s+/g, ' '); };
  var d = { name: sor(o.name, 120), email: str_(o.email, 160).toLowerCase(), contract: sor(o.contract, 300), items: str_(o.items, 1000), note: str_(o.note, 500), lang: en ? 'en' : 'hu', rid: /^[\w-]{8,64}$/.test(o.rid || '') ? o.rid : '' };
  if (!d.name || !d.contract || !MAIL_JO.test(d.email)) return hiba('data', 'Add meg a nevedet, a rendelést és egy működő e-mail-címet.', 'Please enter your name, the order and a working e-mail address.');
  if (!korlat_('elallas', 300, 3600)) return hiba('full', 'Most nem tudjuk rögzíteni. Küldd el e-mailben.', 'We cannot record it right now. Please send it by e-mail.');
  var uj = false, x = zarban_(function () {
    var L = lap_('ell'), now = Date.now(), regi = elallSorok_(L).filter(function (y) { return d.rid && y.rid === d.rid || now - y.at < 600e3 && ['name', 'email', 'contract', 'items', 'note'].every(function (k) { return y[k] === d[k]; }); })[0];
    if (regi) return regi;   // dupla kattintás vagy elveszett válasz
    var m = elallRend_(d); uj = true;
    d.id = 'E-' + Utilities.formatDate(new Date(now), 'Europe/Budapest', 'yyyyMMdd') + '-' + sha_(Utilities.getUuid()).slice(0, 6).toUpperCase(); d.at = new Date(now); d.no = m.no; d.match = m.match; d.state = 'nyitott'; d.refundBy = new Date(now + ELALL.visszaNap * NAP);
    hozzafuz_(L, [d]); if (d.no) naplo_(d.no, 'Vevő', 'Elállási nyilatkozat érkezett', d.id); return d;
  });
  if (uj) {
    try { elallIgazol_(x.id); } catch (err) { hiba_('elállás igazolása', err); }
    if (korlat_('elallert', 20, 3600)) tulajLevel_('ELÁLLÁS: ' + (x.no || x.id), 'Elállási nyilatkozat érkezett ' + idopont_(x.at) + '-kor.\n\n' + elallTartalom_(x, false).map(function (k) { return k[0] + ': ' + k[1]; }).join('\n') + '\n\n' + elallEgyezes_(x) +
      '\n\nA pénzt eddig kell visszaadni: ' + datum_(x.refundBy) + '. Addig visszatarthatod, amíg az áru vissza nem ért, vagy a vevő nem igazolta a feladását. A program nem térít vissza semmit magától.');
  }
  return { ok: true, id: x.id, at: ido_(x.at), time: idopont_(x.at, en) };   // se az egyezés, se a levél sorsa nem derül ki belőle
}
/** Melyik rendelésre szól? A vevő szabadon írja be, ezért minden szavát megnézzük. Csak az eladónak és a levélkorlátnak számít. */
function elallRend_(d) {
  var L = lap_('rend'), keys = oszlop_(L, 'keys'), no = oszlop_(L, 'no'), w = d.contract.split(/[\s,;:]+/), szavak = w.concat(w.map(function (v, i) { return v + (w[i + 1] || ''); })).map(norm_).filter(function (v, i, l) { return v.length >= 5 && l.indexOf(v) === i; }), talalt = {};
  szavak.forEach(function (v) { keys.forEach(function (k, i) { if (k.indexOf('|' + v + '|') > -1) talalt[no[i]] = i + 2; }); });
  var l = Object.keys(talalt), egy = l.length === 1 ? rendOlvas_(L, talalt[l[0]]) : null;
  if (egy) return { no: egy.no, match: egy.email && egy.email.toLowerCase() === d.email ? 'igen' : 'más e-mail-cím' };
  return { no: '', match: oszlop_(L, 'email').some(function (e) { return e.toLowerCase() === d.email; }) ? 'csak az e-mail-cím' : 'nincs' };
}
function elallEgyezes_(x) { return { igen: 'A rendelés megvan, az e-mail-cím egyezik.', 'más e-mail-cím': 'A rendelésszám megvan, de ott más e-mail-cím szerepel. Egyeztess a vevővel, mielőtt pénzt küldesz.', 'csak az e-mail-cím': 'Ilyen számú rendelés nincs, de ezzel az e-mail-címmel már rendeltek.' }[x.match] || 'A rendelések között nincs ilyen. Lehet, hogy Messengeren vagy személyesen vette.'; }
function elallTartalom_(x, en) {
  return [[en ? 'Declaration' : 'Nyilatkozat', en ? 'I withdraw from the contract below.' : 'Elállok az alábbi szerződéstől.'], [en ? 'Name' : 'Név', x.name], [en ? 'Order' : 'Rendelés', x.contract], [en ? 'Items' : 'Termékek', x.items || (en ? 'the whole order' : 'a teljes rendelés')], [en ? 'E-mail' : 'E-mail', x.email]].concat(x.note ? [[en ? 'Note' : 'Megjegyzés', x.note]] : [])
    .concat([[en ? 'Sent' : 'Elküldve', idopont_(x.at, en)], [en ? 'Reference' : 'Azonosító', x.id]]);
}
/** Az igazolás: a nyilatkozat tartalma és az elküldés napja, időpontja, tartós adathordozón. */
function elallLevel_(x) {
  var en = x.lang === 'en', cfg = {}; try { cfg = boltCfg_(); } catch (err) { hiba_('elállás beállítás', err); } var atv = atvetelCim_(cfg);
  var kv = elallTartalom_(x, en).map(function (k, i) { return i && k[1] !== x.email ? [k[0], idegen_(k[1])] : k; }), cim = en ? 'We have received your withdrawal' : 'Megkaptuk az elállásodat';
  var b = [['p', (en ? 'Hi ' : 'Szia ') + idegen_(x.name) + '!\n' + (en ? 'This e-mail confirms that we received your declaration of withdrawal. You do not have to give a reason.' : 'Ezzel a levéllel igazoljuk, hogy megkaptuk az elállási nyilatkozatodat. Indokolnod nem kell.')], ['kv', kv],
    ['box', en ? 'If you already have the goods' : 'Ha már nálad van a termék', (en ? 'Send it back or bring it back within 14 days of your declaration. You pay the cost of returning it.\nBy post: ' : 'Küldd vagy hozd vissza a nyilatkozatodtól számított 14 napon belül. A visszaküldés költségét te fizeted.\nPostán: ') + ELADO.nev + ', ' + (prop_('VISSZA_CIM') || ELADO.cim) + (atv ? (en ? '\nIn person, at an agreed time: ' : '\nSzemélyesen, egyeztetett időpontban: ') + atv : '')],
    ['box', en ? 'Your money' : 'A pénzed', en ? 'We refund you by ' + datum_(x.refundBy, en) + ', in the way you paid. We may wait until we have the goods back or you show that you have sent them.' : 'Eddig visszafizetjük: ' + datum_(x.refundBy) + ', ugyanúgy, ahogy fizettél. Addig várhatunk vele, amíg a termék vissza nem ér, vagy nem igazolod, hogy feladtad.'],
    ['small', en ? 'We write to you if we need anything to identify the order. If this was not you, please reply.' : 'Írunk, ha a rendelés azonosításához kell még valami. Ha nem te küldted, kérjük, válaszolj erre a levélre.']];
  var a = { o: { no: '' }, items: [] }; return { targy: cim + ' – ' + x.id, text: levelSzoveg_(en, b, a), html: levelHtml_(en, cim, x.id + ' · ' + idopont_(x.at, en), b, a, {}) };
}
/** kezi: az Admin gombja, ekkor nincs korlát. A jel a küldés előtt kerül a sorba, hogy két futás ne küldje el kétszer. */
function elallIgazol_(id, kezi) {
  var x = zarban_(function () {
    var L = lap_('ell'), l = elallSorok_(L), y = l.filter(function (v) { return v.id === id; })[0], nap = Date.now() - NAP; if (!y || y.email === '(törölve)' || y.sentAt && !kezi) return null;
    var friss = l.filter(function (v) { return v.sentAt && +v.sentAt > nap; }), ismert = function (v) { return v.match === 'igen' || v.match === 'csak az e-mail-cím'; };
    if (!kezi && (friss.filter(function (v) { return v.email === y.email; }).length >= ELALL.cimNap || !ismert(y) && friss.filter(function (v) { return !ismert(v); }).length >= ELALL.idegenNap)) return null;
    y.elozo = y.sentAt; modosit_(L, y._r, y, { sentAt: new Date() }); return y;
  });
  if (!x) return false;
  try { var m = elallLevel_(x); kuld_(x.email, m.targy, m.text, { html: m.html, fontos: true }); return true; }
  catch (err) { hiba_('elállás igazolása', err); zarban_(function () { var L = lap_('ell'), y = elallSorok_(L).filter(function (v) { return v.id === id; })[0]; if (y) modosit_(L, y._r, y, { sentAt: x.elozo || null }); }); return false; }
}
/** Időzítő: az elmaradt igazolások pótlása. */
function elallPotol_() { var lim = Date.now() - ELALL.potlas * NAP; elallSorok_().filter(function (x) { return !x.sentAt && x.state === 'nyitott' && +x.at > lim; }).slice(0, 10).forEach(function (x) { elallIgazol_(x.id); }); }

// ---------- Admin ----------
/** Piros teendők a rendeléslista tetején. */
function elallTeendo_(by) {
  var now = Date.now();
  return elallSorok_().filter(function (x) { return x.state === 'nyitott'; }).map(function (x) {
    var o = by[x.no] || {}, nap = Math.ceil((x.refundBy - now) / NAP), hat = datum_(x.refundBy), t = nap < 0 ? 'lejárt a 14 nap (' + hat + ').' : 'visszatérítés eddig: ' + hat;
    return { no: x.no || x.id, name: o.name || x.name, src: o.src || '', total: o.total, cur: o.cur, kind: 'elallas', act: 'ell', w: nap <= 3 ? 14 : 13,
      text: 'Elállás, ' + t + (o.status && rang_(o.status) < 4 ? ' Még ne add fel!' : x.goodsAt ? ' Az áru visszaért.' : ' Az áru még nem ért vissza.') + (x.sentAt ? '' : ' Az igazoló levél még nem ment el!') };
  });
}
function elallNezet_(x) { return { id: x.id, at: ido_(x.at), name: x.name, email: x.email, contract: x.contract, items: x.items, note: x.note, no: x.no, match: elallEgyezes_(x), bad: x.match !== 'igen', state: x.state, refundBy: ido_(x.refundBy), sentAt: ido_(x.sentAt), goodsAt: ido_(x.goodsAt), refundAt: ido_(x.refundAt), closed: x.closed }; }
function elallLista_() { return { list: elallSorok_().sort(function (a, b) { return (b.state === 'nyitott') - (a.state === 'nyitott') || (a.state === 'nyitott' ? a.at - b.at : b.at - a.at); }).slice(0, 200).map(elallNezet_) }; }
function elallAllit_(o) {
  var id = String(o.id || ''), mit = String(o.to || '');
  if (mit === 'mail') { if (!elallIgazol_(id, true)) throw new Kerdes_('A levelet nem sikerült elküldeni. Próbáld újra, vagy írj a vevőnek a saját leveleződből.'); }
  else zarban_(function () {
    var L = lap_('ell'), x = elallSorok_(L).filter(function (v) { return v.id === id; })[0]; if (!x) throw new Kerdes_('Nincs ilyen elállás.');
    var p = { goods: { goodsAt: new Date() }, refund: { refundAt: new Date(), state: 'lezárva', closed: 'Visszatérítve, ' + KI_ }, close: { state: 'lezárva', closed: 'Lezárva visszatérítés nélkül, ' + KI_ }, reopen: { state: 'nyitott', refundAt: null, closed: '' } }[mit];
    if (!p || !Object.prototype.hasOwnProperty.call({ goods: 1, refund: 1, close: 1, reopen: 1 }, mit)) throw new Kerdes_('Ismeretlen művelet.');
    modosit_(L, x._r, x, p); naplo_(x.no, KI_, { goods: 'Elállás: az áru visszaért', refund: 'Elállás: visszatérítve', close: 'Elállás lezárva visszatérítés nélkül', reopen: 'Elállás újranyitva' }[mit], x.id);
  });
  return elallLista_();
}

// ---------- megőrzés, kiadás, törlés ----------
function elallLejart_() { var lim = Date.now() - megorzes_().ev * EV; return elallSorok_().filter(function (x) { return x.email !== '(törölve)' && +x.at < lim; }); }
function elallTorol_(list) { var L = lap_('ell'); list.forEach(function (x) { modosit_(L, x._r, x, { name: '(törölve)', email: '(törölve)', contract: '', items: '', note: '', state: 'lezárva' }); }); return list.length; }
function elallVevo_(mail) { return mail ? elallSorok_().filter(function (x) { return x.email === mail; }) : []; }
function elallKiad_(mail) { return elallVevo_(mail).map(function (x) { var r = {}; elallTartalom_(x, false).forEach(function (k) { r[k[0]] = k[1]; }); r['Állapot'] = x.state; return r; }); }

// ---------- kötelező jótállás ----------
/** Év: új, bontatlan szettnél 10 000 Ft-tól 2, 250 000 Ft felett 3; másnál 0. Az egységár számít. */
function jotEv_(t, cur) { var p = Number(t.price) || 0; return (!cur || cur === 'HUF') && t.type === 'SET' && t.cond === 'N' && p >= 10000 ? p > 250000 ? 3 : 2 : 0; }
function jotTetelek_(no, felett) { var cur = rend_(no).o.cur; return tetelek_(no).filter(function (t) { return jotEv_(t, cur) && (Number(t.price) || 0) > (felett || 0); }).map(function (t) { t.ev = jotEv_(t, cur); return t; }); }
/** 100 000 Ft-ig a számla elég; felette jegyet adunk, a feladáskor magától megy. */
const JOT_JEGY = 100000;
function jotJegy_(no, felett) {
  var l = jotTetelek_(no, felett), o = rend_(no).o; if (!l.length) return null;
  var atad = o.status === 'Átvéve' && o.statusAt ? datum_(o.statusAt) : 'az a nap, amikor a vevő a terméket átvette (a futár vagy az átvételi elismervény igazolja)', M = {}; try { M = boltCfg_().manufacturer || {}; } catch (err) { hiba_('jótállás', err); }
  var sor = function (a, b) { return '<tr><td class="k">' + esc_(a) + '</td><td>' + esc_(b) + '</td></tr>'; };
  var html = '<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:10.5pt;line-height:1.45;color:#111}h1{font-size:20pt;color:#12321b;margin:0 0 8pt}h2{font-size:12.5pt;color:#12321b;margin:14pt 0 4pt}table{border-collapse:collapse;width:100%}td{border:1px solid #ccc;padding:5pt;vertical-align:top}.k{width:34%;font-weight:bold}.uj{page-break-before:always}li{margin:3pt 0}</style></head><body>' + l.map(function (t, i) {
    return '<div' + (i ? ' class="uj"' : '') + '><h1>Jótállási jegy</h1><table>' + sor('Eladó (a jótállás kötelezettje)', ELADO.nev + ', ' + ELADO.cim + ' · ' + ELADO.email + ' · ' + ELADO.tel) + sor('Termék', 'LEGO® ' + idegen_(t.name) + ', új, bontatlan szett') + sor('Típus, azonosító', 'LEGO cikkszám: ' + String(t.item).replace(/-1$/, '') + '. Egyedi gyártási száma nincs.') + sor('Darab', String(t.qty)) + sor('Egységár', ft_(t.price)) +
      sor('Gyártó', (M.name || 'LEGO A/S') + ', ' + (M.address || 'Aastvej 1, 7190 Billund, Dánia')) + sor('Rendelés', o.no + (o.invoice ? ', számla: ' + o.invoice : '')) + sor('Szerződéskötés napja', datum_(o.acceptedAt || o.date)) + sor('Átadás napja', atad) + sor('A jótállás ideje', t.ev + ' év az átadás napjától') + '</table>' + JOT_SZOVEG + '</div>'; }).join('') + '</body></html>';
  return Utilities.newBlob(html, 'text/html', 'jotallas.html').getAs('application/pdf').setName('Jotallasi_jegy_' + String(o.no).replace(/[^\w-]/g, '_') + '.pdf');
}
const JOT_SZOVEG = '<h2>Mire jó?</h2><p>A 151/2003. (IX. 22.) Korm. rendelet alapján kötelező jótállást vállalunk. Amíg tart, a hibáért mi felelünk, kivéve, ha bizonyítjuk, hogy a hiba oka az átadás után keletkezett.</p>' +
  '<h2>Mit kérhetsz?</h2><ul><li>Elsősorban kijavítást vagy kicserélést, választásod szerint, kivéve, ha az lehetetlen vagy aránytalan többletköltséggel jár.</li><li>Ha egyiket sem vállaljuk vagy nem tudjuk megfelelő határidőn belül teljesíteni, árleszállítást kérhetsz, vagy elállhatsz a szerződéstől. Jelentéktelen hiba miatt elállni nem lehet.</li>' +
  '<li>Ha a termék a vásárlástól számított 3 munkanapon belül úgy hibásodik meg, hogy nem használható rendeltetésszerűen, és cserét kérsz, kicseréljük.</li><li>Ha a jótállás ideje alatt bármikor kiderül, hogy a termék nem javítható, 8 napon belül kicseréljük. Ha csere nem lehetséges, 8 napon belül visszafizetjük a vételárat.</li><li>Ha a termék háromszori javítás után ismét elromlik, vagy a javítás 30 napon belül nem készül el, 8 napon belül kicseréljük, vagy ha az nem lehetséges, visszafizetjük a vételárat. Kérésedre ehelyett árleszállítást adunk, vagy a mi költségünkre te javítod, javíttatod ki.</li><li>Törekszünk arra, hogy a javítás vagy a csere 15 napon belül kész legyen. Ha tovább tart, szólunk.</li></ul>' +
  '<h2>Hogyan jelezd?</h2><p>A hibát a felfedezése után minél előbb jelezd a fenti elérhetőségek egyikén. Ehhez a jótállási jegy vagy a számla kell. A javítás és a csere, a szállítással együtt, ingyenes. A kicserélt termékre a jótállás újra kezdődik, a javítás idejével pedig meghosszabbodik. A doboz felbontása nem szünteti meg a jótállást. Hiányzó vagy törött elemet a LEGO-tól is kérhetsz: lego.com/hu-hu/service/replacement-parts. Ez csak lehetőség, a jótállásért mi felelünk.</p>' +
  '<h2>Mire nem terjed ki?</h2><p>Arra a hibára, amelynek az oka az átadás után keletkezett, például rendeltetésellenes használat, helytelen tárolás vagy erőszakos sérülés miatt.</p>' +
  '<h2>Más jogaid</h2><p>A jótállás nem érinti a jogszabályból eredő jogaidat, különösen a kellék- és a termékszavatosságot. Vita esetén a lakóhelyed vagy a tartózkodási helyed szerinti békéltető testülethez fordulhatsz (bekeltetes.hu), a mi székhelyünk szerint a Budapesti Békéltető Testülethez (1016 Budapest, Krisztina krt. 99.).</p>';

// ---------- mellékletek, jogi hivatkozások a levelekben ----------
/** Az EU egységes tájékoztatója változtatás nélkül, a vevő nyelvén. */
function szavKep_(en) {
  var b = UrlFetchApp.fetch(SITE + '/assets/szavatossag-' + (en ? 'en' : 'hu') + '.jpg').getBlob(); if (!/^image\/jpe?g$/.test(b.getContentType() || '')) throw new Error('nem kép');
  return b.setName(en ? 'EU_legal_guarantee_notice.jpg' : 'EU_jogszabalyi_szavatossag.jpg');
}
function levelMell_(no, mi, en) {
  var out = [], tesz = function (f) { try { var b = f(); if (b) out.push(b); } catch (err) { hiba_('melléklet', err); } };
  if (mi === 'visszaigazolas') { tesz(aszfPdf_); tesz(function () { return szavKep_(en); }); }
  if (mi === 'feladva' || mi === 'kezbesitve' || mi === 'atveheto' && rend_(no).o.kind === 'pickup') tesz(function () { return jotJegy_(no, JOT_JEGY); });
  return out.length ? out : null;
}
function elallLink_(no, en) { return ['link', en ? 'Withdraw from contract here' : 'Elállás a szerződéstől', SITE + '/elallas.html#r=' + encodeURIComponent(no) + (en ? '&lang=en' : '')]; }
function szavLink_(en) { return ['link', en ? 'Your statutory legal guarantee rights' : 'Az Ön jogszabályi szavatossági jogai', SITE + '/szavatossag.html#' + (en ? 'en' : 'hu')]; }
function jotSor_(a, en) {
  var l = a.items.filter(function (t) { return jotEv_(t, a.cur); }); if (!l.length) return [];
  return [['small', en ? 'Statutory warranty: for new, sealed sets Hungarian law requires a warranty of 2 years from HUF 10,000 and 3 years above HUF 250,000. Keep the invoice, it is enough to use it.' + (l.some(function (t) { return t.price > JOT_JEGY; }) ? ' Above HUF 100,000 we also send a warranty card.' : '')
    : 'Kötelező jótállás: új, bontatlan szettre a jogszabály 10 000 Ft-tól 2 év, 250 000 Ft felett 3 év jótállást ír elő. Őrizd meg a számlát, az érvényesítéshez elég.' + (l.some(function (t) { return t.price > JOT_JEGY; }) ? ' 100 000 Ft felett jótállási jegyet is küldünk.' : '')]];
}
