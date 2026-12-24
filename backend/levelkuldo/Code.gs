/**
 * Levélküldő a matthewsfigs.hu Google-belépéséhez (Google Apps Script webalkalmazás). Leírás: README.md
 *
 *   { kind: "request",  token }      új hozzáférési kérés   ->  levél a tulajdonosnak
 *   { kind: "approved", token, to }  jóváhagyott kérés      ->  levél a kérőnek
 *
 * A token a hívó Firebase-belépésének igazolása. A címzettet és a szöveget soha nem a hívó adja meg: levél csak akkor
 * megy, ha a Firestore-ban ott van a hozzá tartozó, friss bejegyzés, és azt a hívó a saját jogán el is olvashatja.
 * Tokent, e-mail-címet és üzenetet nem naplózunk. A válasz mindig csak { ok: true } vagy { ok: false }.
 */
var PROJECT = 'matthewsfigs';
var API_KEY = 'AIzaSyCd-AJnVCw2vX-EQwgF3nRPzbTq8kr902U';   // nyilvános webes azonosító, nem titok
var OWNER = 'csikos.mate.ovb@gmail.com';
var PAGE = 'https://matthewsfigs.hu/befektetoknek.html';
var SENDER = "Matthew's Fig Supply Co.";
var TZ = 'Europe/Budapest';

var FRESH_MS = 15 * 60 * 1000;    // ennél régebbi kérésről, jóváhagyásról nem megy levél
var MAX_REQUEST = 20;             // naponta legfeljebb ennyi értesítés a tulajdonosnak
var MAX_APPROVED = 40;            // naponta legfeljebb ennyi jóváhagyó levél
var KEEP_QUOTA = 30;              // ennyi levél mindig maradjon a Gmail napi keretéből másra
var MAX_PER_MINUTE = 40;          // ennyi hívást nézünk meg percenként
var MAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

function doGet() { return ContentService.createTextOutput('ok'); }

function doPost(e) {
  var ok = false;
  try { ok = handle_(e && e.postData && e.postData.contents) === true; } catch (err) { /* a részletek a hívóra nem tartoznak */ }
  return ContentService.createTextOutput(JSON.stringify({ ok: ok })).setMimeType(ContentService.MimeType.JSON);
}

/** Kézi próba a szerkesztőből: ez kéri be az engedélyeket; levelet nem küld. */
function proba() {
  UrlFetchApp.fetch(PAGE, { muteHttpExceptions: true });
  Logger.log('Rendben. Ma még ennyi levél küldhető: ' + MailApp.getRemainingDailyQuota());
}

function handle_(raw) {
  if (typeof raw !== 'string' || raw.length > 8192) return false;
  var q = JSON.parse(raw);
  if (!q || (q.kind !== 'request' && q.kind !== 'approved') || !plausible_(q.token) || !calm_()) return false;
  var me = caller_(q.token);
  if (!me) return false;

  if (q.kind === 'request') {
    if (me === OWNER) return false;
    var r = ownRequest_(q.token, me);
    return !!r && sendOnce_('request', me, MAX_REQUEST, ownerMail_(me, r));
  }
  var to = q.to;
  if (me !== OWNER || typeof to !== 'string' || to.length > 254 || !MAIL_RE.test(to) || to === OWNER) return false;
  return hasAccess_(q.token, to) && sendOnce_('approved', to, MAX_APPROVED, approvedMail_(to));
}

// ---------- ki hív? ----------

/** Olcsó előszűrés: alakra jó, ehhez a projekthez szól, és nem járt le. Az aláírást a Google ellenőrzi (caller_). */
function plausible_(t) {
  if (typeof t !== 'string' || t.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(t)) return false;
  var p = t.split('.')[1];
  while (p.length % 4) p += '=';
  var c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p)).getDataAsString());
  return c.aud === PROJECT && c.exp * 1000 > Date.now();
}

/** Percenkénti fék, hogy szemét hívásokkal ne lehessen elhasználni a napi keretet. */
function calm_() {
  var c = CacheService.getScriptCache(), k = 'm' + Math.floor(Date.now() / 60000), n = Number(c.get(k)) || 0;
  if (n >= MAX_PER_MINUTE) return false;
  c.put(k, String(n + 1), 120);
  return true;
}

/** A hívó ellenőrzött, kisbetűs Google-címe, vagy null. */
function caller_(token) {
  var r = json_('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }) });
  var u = r && r.users && r.users[0];
  if (!u || u.disabled || u.emailVerified !== true || typeof u.email !== 'string') return null;
  var mail = u.email.toLowerCase();
  var google = (u.providerUserInfo || []).some(function (p) { return p.providerId === 'google.com' && String(p.email).toLowerCase() === mail; });
  return google && MAIL_RE.test(mail) && mail.length <= 254 ? mail : null;
}

// ---------- Firestore, mindig a hívó saját jogán (a szabályok érvényesek) ----------
var DB = 'projects/' + PROJECT + '/databases/(default)/documents';
var API = 'https://firestore.googleapis.com/v1/';

function json_(url, opt) {
  opt.muteHttpExceptions = true;
  var r = UrlFetchApp.fetch(url, opt);
  return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null;
}
function fresh_(iso) {
  var age = Date.now() - Date.parse(iso);
  return age > -60000 && age < FRESH_MS;
}

/** A hívó saját, friss kérése: { nev, uzenet, at }, vagy null. */
function ownRequest_(token, mail) {
  var d = json_(API + DB + '/kerelmek/' + encodeURIComponent(mail), { method: 'get', headers: { Authorization: 'Bearer ' + token } });
  var f = d && d.fields;
  if (!f || !f.at || !fresh_(f.at.timestampValue)) return null;
  return { nev: f.nev && f.nev.stringValue, uzenet: f.uzenet && f.uzenet.stringValue, at: new Date(f.at.timestampValue) };
}

/** Van-e friss hozzáférése ennek a címnek? Listázni csak a tulajdonos tud; a titkos kulcsot nem kérjük le, csak az időpontot. */
function hasAccess_(token, mail) {
  var r = json_(API + DB + ':runQuery', {
    method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ structuredQuery: {
      select: { fields: [{ fieldPath: 'at' }] },
      from: [{ collectionId: 'belepok' }],
      where: { fieldFilter: { field: { fieldPath: '__name__' }, op: 'EQUAL', value: { referenceValue: DB + '/belepok/' + mail } } },
      limit: 1
    } })
  });
  var d = r && r[0] && r[0].document;
  return !!d && d.name === DB + '/belepok/' + mail && !!d.fields.at && fresh_(d.fields.at.timestampValue);
}

// ---------- küldés: címenként és fajtánként naponta egyszer, napi felső határral ----------
function sendOnce_(kind, about, max, mail) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return false;
  try {
    var props = PropertiesService.getScriptProperties(), key = 'd' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd');
    // csak a mai nap marad meg, és abban is csak naponta változó sóval képzett lenyomat, e-mail-cím nem
    props.getKeys().forEach(function (k) { if (/^d\d{8}$/.test(k) && k !== key) props.deleteProperty(k); });
    var day = JSON.parse(props.getProperty(key) || 'null') || { salt: Utilities.getUuid(), n: {}, seen: [] };
    var mark = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, day.salt + kind + about)).slice(0, 20);
    if (day.seen.indexOf(mark) >= 0) return true;                    // ma már ment
    if ((day.n[kind] || 0) >= max || MailApp.getRemainingDailyQuota() <= KEEP_QUOTA) return false;
    MailApp.sendEmail({ to: mail.to, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: SENDER });
    day.n[kind] = (day.n[kind] || 0) + 1; day.seen.push(mark);
    props.setProperty(key, JSON.stringify(day));
    return true;
  } finally { lock.releaseLock(); }
}

// ---------- a levelek ----------
function esc_(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

/** Idegen szöveg: vezérlő, láthatatlan és írásirányt fordító jelek nélkül, rövidítve; a benne lévő cím ne legyen kattintható. */
function foreign_(s, max) {
  var t = String(s == null ? '' : s).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/[\p{Cf}\p{Co}\p{Cs}]/gu, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim();
  t = Array.from(t).slice(0, max).join('');
  return t.replace(/:\/\//g, ': //').replace(/([^\s.])\.(?=[^\s.])/g, '$1. ').replace(/@(?=\S)/g, '@ ');
}

function approvedMail_(to) {
  var why = 'Azért kaptad ezt a levelet, mert ezzel a Google-fiókkal hozzáférést kértél a matthewsfigs.hu oldalon. Ha nem te voltál, válaszolj erre a levélre.';
  return {
    to: to,
    subject: "Megkaptad a hozzáférést – Matthew's Fig Supply Co.",
    text: 'Szia!\n\nMáté jóváhagyta a kérésedet, mostantól megnyithatod a befektetői oldaladat.\n\n'
      + 'Így lépj be:\n1. Nyisd meg ezt az oldalt: ' + PAGE + '\n2. Nyomd meg a „Belépés Google-fiókkal” gombot.\n3. Válaszd ezt a fiókot: ' + to + '\n\n'
      + "Matthew's Fig Supply Co.\n\n" + why + '\n',
    html: frame_('Megkaptad a hozzáférést', p_('Szia!') + p_('Máté jóváhagyta a kérésedet, mostantól megnyithatod a befektetői oldaladat.')
      + p_('Nyomd meg a „Belépés Google-fiókkal” gombot, és válaszd ezt a fiókot:') + box_('<b>' + esc_(to) + '</b>')
      + button_('Belépek'), why)
  };
}

function ownerMail_(mail, r) {
  var nev = foreign_(r.nev, 80) || '(nincs név)', uz = foreign_(r.uzenet, 300) || '(nem írt üzenetet)';
  var mikor = Utilities.formatDate(r.at, TZ, 'yyyy. MM. dd. HH:mm');
  var warn = 'Csak olyan címet hagyj jóvá, amelyet ismersz. A nevet és az üzenetet bárki szabadon írhatja, csak az e-mail-cím biztos.';
  var how = 'Lépj be a Google-fiókoddal, és a Befektetők fülön, a „Google-belépés” résznél dönthetsz róla.';
  var row = function (a, b) { return '<tr><td style="padding:4px 12px 4px 0;color:#5e6253;vertical-align:top;white-space:nowrap">' + a + '</td><td style="padding:4px 0;word-break:break-word">' + esc_(b) + '</td></tr>'; };
  return {
    to: OWNER,
    subject: 'Új hozzáférési kérés a matthewsfigs.hu oldalon',      // idegen szöveg a tárgyba nem kerül
    text: 'Szia Máté!\n\nValaki hozzáférést kért a befektetői oldalhoz.\n\nNév: ' + nev + '\nE-mail: ' + mail + '\nMikor: ' + mikor + '\nÜzenet: ' + uz
      + '\n\n' + how + '\n' + PAGE + '\n\n' + warn + '\n',
    html: frame_('Új hozzáférési kérés', p_('Szia Máté! Valaki hozzáférést kért a befektetői oldalhoz.')
      + box_('<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.45">' + row('Név', nev) + row('E-mail', mail) + row('Mikor', mikor) + row('Üzenet', uz) + '</table>')
      + p_(how) + button_('Döntök róla') + p_('<b>' + warn + '</b>'), 'Ezt a levelet a matthewsfigs.hu küldte, mert új kérés érkezett. Egy címről naponta legfeljebb egy ilyen levél jön.')
  };
}

function p_(html) { return '<p style="margin:0 0 14px">' + html + '</p>'; }
function box_(html) { return '<div style="margin:0 0 18px;padding:12px 16px;background:#f7f3e3;border-radius:10px;word-break:break-word">' + html + '</div>'; }
function button_(label) {
  return '<p style="margin:0 0 18px"><a href="' + PAGE + '" style="display:inline-block;padding:13px 28px;background:#ffcd03;color:#12321b;font-weight:bold;text-decoration:none;border-radius:999px">' + label + '</a></p>';
}
function frame_(title, body, foot) {
  return '<!doctype html><html lang="hu"><body style="margin:0;padding:0;background:#f7f3e3">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3e3"><tr><td align="center" style="padding:24px 12px">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e3dcc0;border-radius:14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#15170f">'
    + '<tr><td style="padding:18px 24px;background:#12321b;border-bottom:3px solid #ffcd03;border-radius:13px 13px 0 0;font-family:Georgia,serif;font-size:18px;font-weight:bold;color:#f7f3e3">Matthew&#39;s <span style="color:#ffcd03">Fig Supply Co.</span></td></tr>'
    + '<tr><td style="padding:24px"><h1 style="margin:0 0 14px;font-family:Georgia,serif;font-size:24px;line-height:1.2;color:#12321b">' + title + '</h1>' + body
    + '<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e3dcc0;font-size:13px;color:#5e6253">' + foot + '</p></td></tr></table></td></tr></table></body></html>';
}
