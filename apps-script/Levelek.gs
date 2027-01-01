/**
 * A vevőnek menő levelek: egy közös, telefonon is jól olvasható sablon, minden levélnek egyszerű szöveges párja van.
 * A rendeléshez tartozó levelek mindig a táblázatból készülnek, ezért bármikor újra előállíthatók.
 *
 * Montázs: a rendelt termékek valódi fotói a levélbe ágyazva (cid), a bolt színeiben, csempékből rakva. Ingyenes, a Gmail és az Outlook is
 * kirajzolja, nem függ attól, hogy a levelező letölti-e a távoli képeket, és ha egy fotó hiányzik, a többi a helyén marad.
 */
const LEVEL_FIN = { zold: '#12321b', arany: '#ffcd03', krem: '#f7f3e3', vonal: '#e3dcc0', szurke: '#5e6253', fekete: '#15170f' };
const LEVEL_KEP = 6, LEVEL_KEP_MERET = 400000;   // ennyi fotó kerül a montázsba, és ekkora lehet egy

// ---------- küldés: feladó, napi keret ----------
function MAIL_FROM_() { return prop_('MAIL_FROM') || 'rendeles@matthewsfigs.hu'; }
/** A rendeles@ cím csak akkor lehet feladó, ha a Gmailben fel van véve küldő címnek. Ha nincs, a fiók saját címe megy. */
function levelFelado_() {
  var c = CacheService.getScriptCache(), k = 'alias:' + MAIL_FROM_(), v = c.get(k); if (v) return { ok: v === '1' };
  var ok = false; try { ok = GmailApp.getAliases().map(function (x) { return String(x).toLowerCase(); }).indexOf(MAIL_FROM_().toLowerCase()) > -1 || Session.getEffectiveUser().getEmail().toLowerCase() === MAIL_FROM_().toLowerCase(); } catch (err) { hiba_('feladó', err); }
  c.put(k, ok ? '1' : '0', 1800); return { ok: ok };
}
/** Minden levél ezen megy ki. A napi keret utolsó 30%-a a rendelésekhez tartozó (fontos) leveleké. Hibánál kivételt dob. */
function kuld_(to, targy, text, o) {
  o = o || {}; var P = PropertiesService.getScriptProperties(), k = 'LEVEL_' + Utilities.formatDate(new Date(), 'Europe/Budapest', 'yyyyMMdd'), n = Number(P.getProperty(k) || 0), max = Number(prop_('MAIL_NAPI')) || 90;
  if (n >= (o.fontos ? max : max * 0.7)) throw new Error('elfogyott a mai levélkeret');
  if (!n) P.getKeys().forEach(function (x) { if (/^LEVEL_\d{8}$/.test(x) && x !== k) P.deleteProperty(x); });
  P.setProperty(k, String(n + 1));
  var opt = { name: MARKA, replyTo: ELADO.email }; if (levelFelado_().ok) { opt.from = MAIL_FROM_(); opt.replyTo = MAIL_FROM_(); }
  if (o.html) opt.htmlBody = o.html; if (o.kepek) opt.inlineImages = o.kepek; if (o.mellekletek) opt.attachments = o.mellekletek;
  GmailApp.sendEmail(to, String(targy).replace(/[\r\n]+/g, ' ').slice(0, 200), text, opt);
}

// ---------- képek ----------
function kepCim_(type, no) { var t = { SET: 'SN', MINIFIG: 'MN', GEAR: 'GN', BOOK: 'BN' }[type]; return t && /^[\w.-]{1,40}$/.test(no) ? 'https://img.bricklink.com/ItemImage/' + t + '/0/' + encodeURIComponent(no) + '.png' : ''; }
/** A tételek fotói egyszerre letöltve. { cid: blob }; ami nem jön le, annál a levél a távoli képre mutat. */
function levelKepek_(items) {
  var out = {}, req = [], ids = [];
  items.slice(0, LEVEL_KEP).forEach(function (t, i) { var u = kepCim_(t.type, t.item); if (u) { req.push({ url: u, muteHttpExceptions: true }); ids.push('kep' + i); } });
  if (!req.length) return out;
  try { UrlFetchApp.fetchAll(req).forEach(function (r, i) { if (r.getResponseCode() !== 200) return; var b = r.getBlob(); if (/^image\/(png|jpe?g|gif)$/.test(b.getContentType() || '') && b.getBytes().length <= LEVEL_KEP_MERET) out[ids[i]] = b.setName(ids[i]); }); } catch (err) { hiba_('levélkép', err); }
  return out;
}

// ---------- sablon ----------
const LEGO_POTLAS = 'https://www.lego.com/';
/** A tömb elemei: ['montazs'] ['tetelek'] ['p', szöveg] ['box', cím, szöveg] ['kv', [[név, érték]…]] ['btn', felirat, cím] ['small', szöveg] ['figy', szöveg]. Minden szöveg itt kap HTML-védelmet. */
function levelHtml_(en, cim, elo, blokk, a, kepek) {
  var F = LEVEL_FIN, br = function (s) { return esc_(s).replace(/\n/g, '<br>'); }, body = blokk.map(function (b) {
    switch (b[0]) {
      case 'p': return '<p style="margin:0 0 16px">' + br(b[1]) + '</p>';
      case 'small': return '<p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:' + F.szurke + '">' + br(b[1]) + '</p>';
      case 'figy': return '<p style="margin:0 0 14px;padding:12px 14px;border:1px solid #e7c4c4;border-radius:10px;background:#fff7f6;font-size:14px;line-height:1.5">' + br(b[1]) + '</p>';
      case 'box': return '<div style="margin:0 0 18px;padding:16px 18px;background:' + F.krem + ';border-radius:12px"><b style="display:block;margin:0 0 6px;color:' + F.zold + '">' + esc_(b[1]) + '</b>' + br(b[2]) + '</div>';
      case 'kv': return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px">' + b[1].map(function (x) { return '<tr><td style="padding:5px 12px 5px 0;color:' + F.szurke + ';vertical-align:top;width:38%">' + esc_(x[0]) + '</td><td style="padding:5px 0;vertical-align:top;word-break:break-word">' + br(x[1]) + '</td></tr>'; }).join('') + '</table>';
      case 'btn': return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="background:' + F.arany + ';border-radius:999px"><a href="' + esc_(b[2]) + '" style="display:inline-block;padding:14px 30px;color:' + F.zold + ';font-weight:bold;font-size:17px;text-decoration:none">' + esc_(b[1]) + '</a></td></tr></table>';
      case 'link': return '<p style="margin:0 0 12px"><a href="' + esc_(b[2]) + '" style="color:' + F.zold + ';font-weight:bold">' + esc_(b[1]) + '</a></p>';
      case 'montazs': return montazs_(a, en, kepek);
      case 'tetelek': return tetelTabla_(a, en, kepek);
    }
    return '';
  }).join('');
  return '<!doctype html><html lang="' + (en ? 'en' : 'hu') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>' + esc_(cim) + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + F.krem + '"><div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc_(elo) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + F.krem + '"><tr><td align="center" style="padding:20px 10px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid ' + F.vonal + ';border-radius:16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:' + F.fekete + '">' +
    '<tr><td style="padding:18px 22px;background:' + F.zold + ';border-bottom:4px solid ' + F.arany + ';border-radius:15px 15px 0 0;font-family:Georgia,serif;font-size:20px;font-weight:bold;color:' + F.krem + '">Matthew&#39;s <span style="color:' + F.arany + '">Fig Supply Co.</span></td></tr>' +
    '<tr><td style="padding:24px 22px 8px"><h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:26px;line-height:1.2;color:' + F.zold + '">' + esc_(cim) + '</h1>' + body + mate_(en, true) + '</td></tr>' +
    '<tr><td style="padding:14px 22px 20px;border-top:1px solid ' + F.vonal + ';font-size:13px;line-height:1.5;color:' + F.szurke + '">' + esc_(ceg_(en)) + '</td></tr></table></td></tr></table></body></html>';
}
function levelSzoveg_(en, blokk, a) {
  return blokk.map(function (b) {
    switch (b[0]) {
      case 'p': case 'small': case 'figy': return b[1];
      case 'box': return b[1] + '\n' + b[2];
      case 'kv': return b[1].map(function (x) { return x[0] + ': ' + x[1]; }).join('\n');
      case 'btn': case 'link': return b[1] + ': ' + b[2];
      case 'tetelek': return a.items.map(function (t) { return t.qty + ' × ' + tetelNev_(t) + ' – ' + penzSz_(t.qty * (t.price || 0), a.cur); }).concat(osszesito_(a, en).map(function (x) { return x[0] + ': ' + x[1]; })).join('\n');
    }
    return '';
  }).filter(String).join('\n\n') + '\n\n' + mate_(en, false) + '\n\n' + ceg_(en);
}
function mate_(en, html) {
  var s = en ? ['Máté Csikós, owner of the shop, +36 20 313 3292', 'If anything is wrong, contact me directly.'] : ['Csikós Máté, a webshop tulajdonosa, +36 20 313 3292', 'Ha bármi gond van, engem keress.'];
  return html ? '<p style="margin:6px 0 18px;padding:14px 16px;border-left:4px solid ' + LEVEL_FIN.arany + ';background:' + LEVEL_FIN.krem + '"><b>' + esc_(s[0]).replace('+36 20 313 3292', '<a href="tel:+36203133292" style="color:' + LEVEL_FIN.zold + ';white-space:nowrap">+36 20 313 3292</a>') + '</b><br>' + esc_(s[1]) + '</p>' : s.join('\n');
}
function ceg_(en) { return [MARKA, ELADO.nev, ELADO.cim, (en ? 'Reg. no. ' : 'Nyilvántartási szám: ') + ELADO.nyilv, (en ? 'Tax no. ' : 'Adószám: ') + ELADO.ado, ELADO.email].filter(String).join(' · '); }
function penzSz_(v, cur) { return !cur || cur === 'HUF' ? ft_(v) : (Math.round(v * 100) / 100) + ' ' + cur; }
function tetelNev_(t) { return (t.item ? String(t.item).replace(/-1$/, '') + ' ' : '') + idegen_(t.name); }
function osszesito_(a, en) {
  var o = a.o, out = [[en ? 'Subtotal' : 'Részösszeg', penzSz_(o.sub || 0, a.cur)], [en ? 'Delivery' : 'Szállítás', o.shipFee ? penzSz_(o.shipFee, a.cur) : en ? 'free' : 'ingyenes']];
  if (o.codFee) out.push([en ? 'Cash on delivery fee' : 'Utánvét díja', penzSz_(o.codFee, a.cur)]);
  out.push([en ? 'Total' : 'Végösszeg', penzSz_(o.total || 0, a.cur)]); return out;
}
/** A letöltött kép a levélben van (cid); ha nem jött le, a BrickLink képe; ha olyan sincs, a cikkszám. */
function kepTag_(a, i, kepek, st) {
  var t = a.items[i], src = kepek['kep' + i] ? 'cid:kep' + i : kepCim_(t.type, t.item), nev = tetelNev_(t);
  return src ? '<img src="' + esc_(src) + '" alt="' + esc_(nev) + '" style="display:block;margin:0 auto;border:0;' + st + '">' : '<span style="font-size:13px;color:' + LEVEL_FIN.szurke + '">' + esc_(nev) + '</span>';
}
/** Montázs: egy nagy és két kicsi csempe, alattuk legfeljebb három; 1–2 terméknél egymás mellett. Táblázat, hogy az Outlook se rendezze át. */
function montazs_(a, en, kepek) {
  var F = LEVEL_FIN, n = Math.min(LEVEL_KEP, a.items.length), tobb = a.items.length - n; if (!n) return '';
  var cs = function (i, h, w, x) { var meg = tobb > 0 && i === n - 1; return '<td ' + (x || '') + ' align="center" valign="middle" width="' + w + '" style="width:' + w + ';height:' + h + 'px;padding:8px;background:#ffffff;border-radius:12px;border:1px solid ' + F.vonal + '">' + kepTag_(a, i, kepek, 'width:auto;height:auto;max-width:100%;max-height:' + (h - (a.items[i].qty > 1 || meg ? 30 : 6)) + 'px') +
    (a.items[i].qty > 1 || meg ? '<div style="margin-top:4px;font-size:14px;line-height:20px;font-weight:bold;color:' + F.zold + '">' + (a.items[i].qty > 1 ? a.items[i].qty + ' ×' : '') + (meg ? (a.items[i].qty > 1 ? ' · ' : '') + '+' + tobb + (en ? ' more' : ' további') : '') + '</div>' : '') + '</td>'; };
  var T = function (rows) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="8" style="width:100%;table-layout:fixed">' + rows + '</table>'; }, r = '';
  if (n === 1) r = T('<tr>' + cs(0, 230, '100%') + '</tr>'); else if (n === 2) r = T('<tr>' + cs(0, 210, '50%') + cs(1, 210, '50%') + '</tr>');
  else { r = T('<tr>' + cs(0, 236, '62%', 'rowspan="2"') + cs(1, 110, '38%') + '</tr><tr>' + cs(2, 110, '38%') + '</tr>'); if (n > 3) { var s = ''; for (var i = 3; i < n; i++) s += cs(i, 110, Math.floor(100 / (n - 3)) + '%'); r += T('<tr>' + s + '</tr>'); } }
  return '<div style="margin:0 0 20px;padding:10px 8px 12px;background:' + F.zold + ';border:3px solid ' + F.arany + ';border-radius:16px">' + r.replace(/<\/table><table/g, '</table><table') +
    '<div style="padding:8px 10px 2px;text-align:center;font-family:Georgia,serif;font-size:20px;font-weight:bold;color:' + F.arany + '">' + esc_(a.o.no) + '</div></div>';
}
function tetelTabla_(a, en, kepek) {
  var F = LEVEL_FIN, td = 'padding:10px 0;border-bottom:1px solid ' + F.vonal + ';vertical-align:middle;', S = osszesito_(a, en);
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">' + a.items.map(function (t, i) {
    return '<tr><td width="58" style="' + td + 'width:58px">' + (i < LEVEL_KEP ? kepTag_(a, i, kepek, 'width:auto;height:auto;max-width:50px;max-height:50px') : '') + '</td><td style="' + td + 'padding-right:10px;padding-left:10px;word-break:break-word">' + esc_(idegen_(t.name)) + '<br><span style="font-size:13px;color:' + F.szurke + '">' + esc_([String(t.item || '').replace(/-1$/, ''), t.qty + (en ? ' pc' : ' db')].filter(String).join(' · ')) + '</span></td><td align="right" style="' + td + 'white-space:nowrap;font-weight:bold">' + penzSz_(t.qty * (t.price || 0), a.cur) + '</td></tr>'; }).join('') +
    S.map(function (x, i) { var v = i === S.length - 1; return '<tr><td colspan="2" style="padding:' + (v ? '12px' : '6px') + ' 0 0;' + (v ? 'font-size:18px;font-weight:bold;color:' + F.zold : 'color:' + F.szurke) + '">' + esc_(x[0]) + '</td><td align="right" style="padding:' + (v ? '12px' : '6px') + ' 0 0;white-space:nowrap;' + (v ? 'font-size:20px;font-weight:bold;color:' + F.zold : '') + '">' + esc_(x[1]) + '</td></tr>'; }).join('') + '</table>';
}

// ---------- a rendelés levelei ----------
function datum_(d, en) { return d ? Utilities.formatDate(d, 'Europe/Budapest', en ? 'yyyy-MM-dd' : 'yyyy. MM. dd.') : ''; }
/** A bankszámla adata csak innen, levélben jut el a vevőhöz; a weboldalon nem szerepel. */
function utalas_(total, no, en) {
  var acc = prop_('BANK_ACCOUNT'), bank = prop_('BANK_NAME');
  return en ? 'Amount: ' + ft_(total) + '\nBeneficiary: ' + ELADO.nev + (bank ? ' (' + bank + ')' : '') + '\nAccount: ' + acc + '\nReference: ' + no : 'Összeg: ' + ft_(total) + '\nKedvezményezett: ' + ELADO.nev + (bank ? ' (' + bank + ')' : '') + '\nSzámlaszám: ' + acc + '\nKözlemény: ' + no;
}
/** Őszintén arról, mit tud a postai levél, és mit nem. */
function postaSzoveg_(o, en) {
  return o.shipKey === 'posta_ajanlott' ? (en ? 'Registered letter: the delivery is recorded; if it is lost, Magyar Posta pays only a flat compensation.' : 'Ajánlott levél: a Posta rögzíti a kézbesítést, elveszés esetén csak átalányt fizet.')
    : (en ? 'Ordinary letter: it has no tracking number, and the post pays no compensation if it is lost. Your rights towards us as a buyer do not change.' : 'Sima levél: nincs csomagszáma, és a Posta nem fizet kártérítést, ha elvész. A vevői jogaid velünk szemben ettől nem változnak.');
}
function kosarLink_(items) { return SITE + '/kosar.html#kosar=' + items.filter(function (t) { return t.item; }).map(function (t) { return encodeURIComponent(t.item) + 'x' + t.qty; }).join(','); }
/** Egy levél teljes tartalma: { to, targy, text, html, kepek, rovid }. mi: a T kulcsai. */
function levelOssze_(no, mi, x) {
  var o = rend_(no).o, en = angol_(o), items = tetelek_(no), cfg = {}, egy = {}; x = x || {};
  try { cfg = boltCfg_(); } catch (err) { hiba_('levél beállítás', err); }
  items.forEach(function (t) { var k = t.type + t.item + t.name; if (egy[k]) { egy[k].osszeg += t.qty * (t.price || 0); egy[k].qty += t.qty; egy[k].price = egy[k].osszeg / egy[k].qty; } else egy[k] = { type: t.type, item: t.item, name: t.name, qty: t.qty, cond: t.cond, price: t.price, osszeg: t.qty * (t.price || 0) }; });
  var a = { o: o, cur: o.cur, items: Object.keys(egy).map(function (k) { return egy[k]; }) }, m = sajat_(cfg.shipping || {}, o.shipKey) || {}, szia = (en ? 'Hi ' : 'Szia ') + idegen_(o.name) + '!', kov = ['btn', en ? 'Where is my order?' : 'Hol tart a rendelésem?', kovetLink_(no)];
  var mod = en && m.label_en || o.ship, eta = m[en ? 'eta_en' : 'eta_hu'] || '', hova = o.kind === 'pickup' ? atvetelCim_(cfg) : o.aptName || idegen_(o.addr), fox = o.carrier === 'foxpost', mas = masLebonyolito_();
  var hovaCim = o.kind === 'pickup' ? (en ? 'Pick-up point' : 'Átvétel helye') : fox && o.kind !== 'home' ? (en ? 'Foxpost locker' : 'Foxpost-automata') : o.kind === 'packeta' ? (en ? 'Packeta point' : 'Packeta-átvevőpont') : en ? 'Address' : 'Cím';
  var kvS = ['kv', [[en ? 'Delivery' : 'Szállítás', mod]].concat(hova ? [[hovaCim, hova]] : []).concat(o.kind === 'packeta' && o.addr ? [[en ? 'Address' : 'Cím', idegen_(o.addr)]] : []).concat([[en ? 'Name, phone' : 'Név, telefon', idegen_(o.name) + ', ' + idegen_(o.phone)], [en ? 'Billing' : 'Számlázás', idegen_([o.company, o.billing, o.tax].filter(String).join(', '))]]).concat(o.note && o.src === 'Webshop' ? [[en ? 'Your note' : 'Megjegyzésed', idegen_(o.note)]] : []).filter(function (y) { return y[1]; })];
  var utal = ['box', (en ? 'Please transfer by ' : 'Kérjük, utald át eddig: ') + datum_(o.payBy, en), utalas_(o.total, no, en) + (en ? '\n\nWe keep the items for you until then, and ship once the payment arrives.' : '\n\nA termékeket addig félretesszük neked, és a jóváírás után adjuk fel őket.')];
  var M = cfg.manufacturer || {}, gyarto = (M.name || 'LEGO A/S') + ', ' + (en ? M.address_en || 'Aastvej 1, 7190 Billund, Denmark' : M.address || 'Aastvej 1, 7190 Billund, Dánia') + ' · ' + (M.web || 'www.lego.com/service');
  var fiz = function () {
    if (o.payKind === 'transfer') return (x.denied ? [['p', en ? 'You asked for cash on delivery. It is for customers who already have a completed order with us, and we did not find one for this e-mail address and phone number, so please pay by bank transfer. If you do not want that, you have nothing to do: the order is cancelled after the deadline.'
      : 'Utánvétet kértél, de azt csak törzsvásárlóinknak tudjuk adni, és ehhez az e-mail-címhez és telefonszámhoz nem találtunk korábbi, teljesített rendelést. Kérjük, utalással fizess. Ha így nem kéred, nincs teendőd: a rendelés a határidő után törlődik.']] : []).concat([utal]);
    if (o.payKind === 'card') return o.paidAt ? [] : [['box', en ? 'Payment by card' : 'Bankkártyás fizetés', en ? 'You pay on Stripe\'s secure page; your card details never reach us. If you have not paid yet, you can do so until ' + idopont_(o.payBy, en) + '.' : 'A Stripe biztonságos oldalán fizetsz, a kártyaadataid hozzánk nem jutnak el. Ha még nem fizettél, eddig megteheted: ' + idopont_(o.payBy, en) + '.'], ['btn', en ? 'Pay now' : 'Kifizetem', fizLink_(no)]];
    if (o.payKind === 'cod') return [['box', en ? 'Cash on delivery' : 'Utánvét', o.kind === 'home' ? (en ? 'You pay the Foxpost courier when you receive the parcel.' : 'A Foxpost futáránál fizetsz, amikor átveszed a csomagot.') : (en ? 'You pay by card at the Foxpost locker.' : 'A Foxpost-automatánál bankkártyával fizetsz.')]];
    return o.payKind === 'onsite' ? [['box', en ? 'Payment' : 'Fizetés', en ? 'You pay in cash or by card when you pick up the order.' : 'Átvételkor készpénzzel vagy kártyával fizetsz.']] : [];
  };
  var egyeztet = ['box', en ? 'Let\'s agree on a time' : 'Egyeztessünk időpontot', en ? 'Reply to this e-mail with the days and times that suit you, and we will confirm one. Please do not come without an agreed time: we are not always there.' : 'Válaszolj erre a levélre, melyik nap és mikor lenne jó neked, és visszaigazoljuk. Kérjük, egyeztetés nélkül ne gyere, mert nem vagyunk mindig ott.'];
  var feladott = fox ? (en ? 'Foxpost delivers it' : 'A Foxpost viszi') : o.kind === 'letter' ? (en ? 'It travels as a letter with Magyar Posta' : 'A Magyar Posta viszi levélként') : '';
  var T = {
    visszaigazolas: function () { return { cim: en ? 'We have received your order' : 'Megkaptuk a rendelésedet', elo: no + ' · ' + penzSz_(o.total, a.cur), b: [['p', szia + '\n' + (en ? 'Thank you for your order! This e-mail confirms that it has arrived. Within 48 hours we send our acceptance, which forms the contract.' : 'Köszönjük a rendelésedet! Ezzel a levéllel igazoljuk, hogy beérkezett. 48 órán belül küldjük az elfogadó visszaigazolást, azzal jön létre a szerződés.')], ['montazs'], ['tetelek']]
      .concat(fiz(), [kvS], o.kind === 'pickup' ? [egyeztet] : o.kind === 'letter' ? [['small', postaSzoveg_(o, en)]] : [], [kov, ['small', (en ? 'We send the invoice in a separate e-mail.' : 'A számlát külön levélben küldjük.') + (mas && o.kind !== 'pickup' ? en ? ' The sender on the parcel may be ' + mas + ', who ships our orders.' : ' A csomagon feladóként a ' + mas + ' szerepelhet: ők adják fel a rendeléseinket.' : '')],
        ['small', en ? 'Right of withdrawal: as a consumer you may withdraw within 14 days of receiving the goods without giving a reason. You bear the cost of returning them. Use the link below, or write to us. Details and a model form are in section 8 of the attached Terms (in Hungarian).' : 'Elállási jog: fogyasztóként az átvételtől számított 14 napon belül indoklás nélkül elállhatsz a vásárlástól. A visszaküldés költségét te viseled. Az alábbi hivatkozáson vagy nekünk írva is megteheted. A részletek és a nyilatkozatminta a mellékelt ÁSZF 8. pontjában vannak.'], elallLink_(no, en), szavLink_(en)].concat(jotSor_(a, en), [
        ['figy', (en ? 'Warning! Not suitable for children under 3 years. Contains small parts, choking hazard. Manufacturer: ' : 'Figyelem! 3 éven aluli gyermekeknek nem adható. Apró alkatrészeket tartalmaz, fulladásveszély. Gyártó: ') + gyarto]])) }; },
    elfogad: function () { return { cim: en ? 'We accept your order' : 'Elfogadtuk a rendelésedet', elo: no, b: [['p', szia + '\n' + (en ? 'We accept your order, so the contract is now concluded.' : 'Elfogadtuk a rendelésedet, ezzel a szerződés létrejött.')], ['tetelek']].concat(o.paidAt ? [['p', en ? 'Your payment has arrived.' : 'A fizetésed megérkezett.']] : fiz(), o.kind === 'pickup' ? [kvS, egyeztet] : [], [kov, elallLink_(no, en)]) }; },
    fizetes: function () { return { cim: en ? 'Your payment has arrived' : 'Megérkezett a fizetésed', elo: penzSz_(o.total, a.cur) + ' · ' + no, b: [['p', szia + '\n' + (en ? 'We received your payment of ' + penzSz_(o.total, a.cur) + ', thank you. ' + (o.kind === 'pickup' ? 'We are preparing your order and will write when you can collect it.' : 'We are packing your order and will write as soon as it is on its way.') : 'Megkaptuk a ' + penzSz_(o.total, a.cur) + ' összeget, köszönjük. ' + (o.kind === 'pickup' ? 'Összekészítjük a rendelésedet, és írunk, amikor jöhetsz érte.' : 'Már csomagoljuk a rendelésedet, és írunk, amint elindult.'))], ['montazs'], kov, ['small', en ? 'We send the invoice in a separate e-mail.' : 'A számlát külön levélben küldjük.']] }; },
    feladva: function () { return { cim: en ? 'Your parcel is on its way' : 'Úton van a csomagod', elo: no, b: [['p', szia + '\n' + (en ? 'We have shipped your order.' : 'Feladtuk a rendelésedet.') + (feladott ? ' ' + feladott + '.' : '')], ['montazs'],
      ['kv', [[en ? 'Delivery' : 'Szállítás', mod]].concat(o.track ? [[o.kind === 'letter' ? (en ? 'Registered no.' : 'Ajánlott szám') : (en ? 'Parcel number' : 'Csomagszám'), o.track]] : [], hova ? [[hovaCim, hova]] : [], eta ? [[en ? 'Arrives' : 'Mikor ér oda?', eta]] : [])], kov].concat(o.kind === 'letter' ? [['small', postaSzoveg_(o, en)]] : [], fox && o.kind !== 'home' ? [['small', en ? 'When it is in the locker, Foxpost sends you the opening code by e-mail or text message.' : 'Amikor az automatában van, a nyitókódot a Foxpost küldi el neked.']] : [], mas ? [['small', en ? 'The sender on the parcel may be ' + mas + ', who ships our orders.' : 'A csomagon feladóként a ' + mas + ' szerepelhet: ők adják fel a rendeléseinket.']] : [], [elallLink_(no, en)]) }; },
    atveheto: function () { var sz = o.kind === 'pickup' || szemelyes_(o); return { cim: sz ? (en ? 'Your order is ready' : 'Átveheted a rendelésedet') : (en ? 'Your parcel is waiting for you' : 'Vár rád a csomagod'), elo: hova, b: sz ? [['p', szia + '\n' + (en ? 'Your order is packed and ready for you.' : 'Összekészítettük a rendelésedet, jöhetsz érte.')], ['montazs'], ['kv', [[en ? 'Pick-up point' : 'Átvétel helye', hova]].concat(o.paidAt ? [] : [[en ? 'To pay' : 'Fizetendő', penzSz_(o.total, a.cur)]])], egyeztet]
      : [['p', szia + '\n' + (en ? 'Your parcel is in the Foxpost locker.' : 'A csomagod bekerült a Foxpost-automatába.')], ['montazs'], ['kv', [[en ? 'Locker' : 'Automata', hova]].concat(x.hatarido ? [[en ? 'Collect it by' : 'Eddig vedd át', datum_(x.hatarido, en)]] : [], o.payKind === 'cod' && !o.paidAt ? [[en ? 'To pay at the locker' : 'Fizetendő az automatánál', penzSz_(o.total, a.cur)]] : [])], ['box', en ? 'Opening code' : 'Nyitókód', en ? 'For security the code is sent to you directly by Foxpost, in an e-mail or text message. We do not see it.' : 'A nyitókódot biztonsági okból közvetlenül a Foxpost küldi el neked, mi nem látjuk.'], kov] }; },
    kezbesitve: function () { var v = /^https:\/\//.test(cfg.review_url || ''); return { cim: en ? 'Enjoy your new pieces!' : 'Jó szórakozást hozzájuk!', elo: no, b: [['p', szia + '\n' + (en ? 'You have received your order. Thank you for choosing us!' : 'Átvetted a rendelésedet. Köszönjük, hogy minket választottál!')], ['montazs'], ['p', en ? 'Is everything all right? Reply in a sentence or two: I read every message, and it helps us do better.' : 'Minden rendben volt? Írj pár szót válaszban: minden levelet elolvasok, és sokat segít, hogy jobbak legyünk.']].concat(v ? [['btn', en ? 'Write a review' : 'Értékelem a boltot', cfg.review_url]] : [], [['box', en ? 'Is a piece missing or broken?' : 'Hiányzik vagy törött egy elem?', en ? 'In a LEGO set, the quickest way is usually to request the piece from LEGO. If that does not work, or something else is wrong, write to us and we will sort it out.' : 'LEGO-szettnél általában az a leggyorsabb, ha a LEGO-tól kéred az elemet. Ha ott nem sikerül, vagy más a gond, írj, és megoldjuk.'], ['link', en ? 'Request a piece from LEGO' : 'Elem igénylése a LEGO-tól', LEGO_POTLAS + (en ? 'en-gb' : 'hu-hu') + '/service/replacement-parts'], ['small', en ? 'As a consumer you may withdraw within 14 days of receiving the goods, without giving a reason.' : 'Fogyasztóként az átvételtől számított 14 napon belül, indoklás nélkül elállhatsz a vásárlástól.'], elallLink_(no, en)]) }; },
    felbehagyott: function () { return { cim: en ? 'Your payment was not completed' : 'Félbemaradt a fizetésed', elo: no, b: [['p', szia + '\n' + (en ? 'You started an order, but the card payment was not completed, so we cancelled it. Nothing was charged, and you have nothing to do.' : 'Elkezdtél egy rendelést, de a bankkártyás fizetés nem fejeződött be, ezért töröltük. Nem vontunk le semmit, és nincs teendőd.')], ['montazs'], ['p', en ? 'If you still want the items, we put your basket together again. They may sell out in the meantime.' : 'Ha mégis kéred őket, újra összeraktuk a kosaradat. Közben elkelhetnek.'], ['btn', en ? 'Open my basket' : 'Megnyitom a kosaramat', kosarLink_(a.items)], ['small', en ? 'Did something go wrong with the payment? Reply, and we will help. This is the only message we send about this order.' : 'Valami nem működött a fizetésnél? Válaszolj, és segítünk. Erről a rendelésről több levelet nem küldünk.']] }; },
    emlekezteto: function () { return { cim: en ? 'Your transfer is due soon' : 'Hamarosan lejár a fizetési határidő', elo: no + ' · ' + datum_(o.payBy, en), b: [['p', szia + '\n' + (en ? 'We have not received your transfer yet. If you have already sent it, you have nothing to do.' : 'Még nem érkezett meg az átutalásod. Ha már elküldted, nincs teendőd.')], utal, ['small', en ? 'After the deadline we cancel the order and put the items back on sale.' : 'A határidő után a rendelést töröljük, és a termékeket újra eladásra kínáljuk.']] }; },
    lejart: function () { return { cim: en ? 'We cancelled your order' : 'Töröltük a rendelésedet', elo: no, b: [['p', szia + '\n' + (en ? 'Your transfer did not arrive by the deadline, so we cancelled the order and put the items back on sale. If you have already paid, reply to this e-mail, and we will sort it out.' : 'Az átutalásod nem érkezett meg a határidőig, ezért a rendelést töröltük, és a termékeket újra eladásra kínáljuk. Ha már elutaltad, válaszolj erre a levélre, és rendezzük.')], ['btn', en ? 'Open my basket' : 'Megnyitom a kosaramat', kosarLink_(a.items)]] }; },
    elkelt: function () { return { cim: en ? 'We are sorry: an item has sold out' : 'Sajnáljuk, közben elfogyott egy termék', elo: no, b: [['p', szia + '\n' + (en ? 'We also sell on BrickLink, and an item of your order was bought there at nearly the same time. We are really sorry about this.' : 'A BrickLinken is árulunk, és a rendelésed egyik termékét szinte veled egy időben ott is megvették. Nagyon sajnáljuk.')], ['tetelek'], ['p', o.paidAt ? (en ? 'Tell us what you prefer: we refund your payment in full, or we try to find the item again. We will not do anything until you reply, but if you choose the refund, you get it within 14 days at the latest.' : 'Írd meg, mit szeretnél: visszautaljuk a teljes összeget, vagy megpróbáljuk újra beszerezni a terméket. Ha a visszafizetést választod, legkésőbb 14 napon belül megkapod.') : (en ? 'We cancelled the order. Nothing was charged.' : 'A rendelést töröljük, fizetned nem kell.')]] }; }
  };
  if (!T[mi]) throw new Error('ismeretlen levél');
  var l = T[mi](), teszt = o.test ? (en ? 'TEST – ' : 'PRÓBA – ') : ''; if (o.test) l.b.unshift(['figy', en ? 'This is only a test, not a real purchase.' : 'Ez csak próba, nem valódi vásárlás.']);
  var kepek = l.b.some(function (b) { return b[0] === 'montazs' || b[0] === 'tetelek'; }) && !x.kepNelkul ? levelKepek_(a.items) : {};
  return { to: o.email, targy: teszt + l.cim + ' – ' + (o.src === 'BrickLink' ? 'BrickLink ' + o.ext : no), text: levelSzoveg_(en, l.b, a), html: levelHtml_(en, l.cim, l.elo, l.b, a, kepek), kepek: kepek,
    rovid: [no, idegen_(o.name) + ', ' + o.email + ', ' + idegen_(o.phone), a.items.map(function (t) { return t.qty + ' × ' + tetelNev_(t); }).join('\n'), o.ship + (hova ? ': ' + hova : ''), o.pay, 'Végösszeg: ' + penzSz_(o.total, a.cur)].filter(String).join('\n') };
}
function idopont_(d, en) { return Utilities.formatDate(d, 'Europe/Budapest', 'yyyy-MM-dd HH:mm') + (en ? ' (Budapest time)' : ''); }
/** Egy rendeléshez egy fajta levél csak egyszer megy ki. A jel a küldés előtt mentődik; ha a küldés hibázik, a jel lekerül, és a napló szól. */
function levelKi_(no, mi, x) {
  if (eladoHiany_().length) return false;
  var mehet = zarban_(function () { var y = rend_(no), l = String(y.o.mails || '').split(' '); if (!y.o.email || y.o.anon || l.indexOf(mi) > -1) return false; rendIr_(y.L, y.r, y.o, { mails: (y.o.mails ? y.o.mails + ' ' : '') + mi }); return true; });
  if (!mehet) return false;
  try {
    var m = levelOssze_(no, mi, x), mell = levelMell_(no, mi, angol_(rend_(no).o));
    kuld_(m.to, m.targy, m.text, { html: m.html, kepek: m.kepek, mellekletek: mell, fontos: true }); return true;
  } catch (err) {
    hiba_('levél ' + mi, err); zarban_(function () { var y = rend_(no); rendIr_(y.L, y.r, y.o, { mails: String(y.o.mails || '').split(' ').filter(function (v) { return v !== mi; }).join(' ') }); naplo_(no, 'Rendszer', 'Egy levél nem ment el a vevőnek', mi); }); return false;
  }
}
/** A vevőnek szánt levél piszkozatként a Gmailbe: a tulajdonos nézi át és küldi el. */
function levelPiszkozat_(no) {
  try { var m = levelOssze_(no, 'elkelt'), opt = { htmlBody: m.html, inlineImages: m.kepek, name: MARKA, replyTo: ELADO.email }; if (levelFelado_().ok) opt.from = MAIL_FROM_(); GmailApp.createDraft(m.to, m.targy, m.text, opt); naplo_(no, 'Rendszer', 'Levélpiszkozat készült a vevőnek'); } catch (err) { hiba_('piszkozat', err); }
}
/** Ami az állapotból következik: átvehető, átvette. Csak webshoprendelésnél, éles módban, és csak friss változásnál. */
function levelSor_(no) {
  if (proba_()) return; var L = lap_('rend'), now = Date.now();
  (no ? [rend_(no).o] : mind_(L).map(function (r) { return obj_(L, r); })).forEach(function (o) {
    if (o.src !== 'Webshop' || o.anon || !o.statusAt || now - o.statusAt > 3 * NAP) return; var l = ' ' + o.mails + ' ';
    if (o.status === 'Átvehető' && l.indexOf(' atveheto ') < 0) { var e = json_(o.fxHist, []).filter(function (h) { return fxSzakasz_(h.s) === 'locker'; }).pop(), t = e && fxIdo_(e.d); levelKi_(o.no, 'atveheto', { hatarido: t ? new Date(+t + FIGYELJ.automata * NAP) : null }); }
    if (o.status === 'Átvéve' && l.indexOf(' kezbesitve ') < 0) levelKi_(o.no, 'kezbesitve');
  });
}
/** Rendeléshez nem tartozó levél (értesítés, feliratkozás, fiók). Hamis, ha nem ment ki. */
function levelSima_(to, en, cim, blokk, no, type) {
  try {
    var a = { o: { no: '' }, items: no ? [{ type: type, item: no, name: '', qty: 1 }] : [] }, kepek = no ? levelKepek_(a.items) : {}, b = no ? [blokk[0], ['montazs']].concat(blokk.slice(1)) : blokk;
    kuld_(to, cim, levelSzoveg_(en, blokk, a), { html: levelHtml_(en, cim, '', b, a, kepek), kepek: kepek }); return true;
  } catch (err) { hiba_('levél', err); return false; }
}
