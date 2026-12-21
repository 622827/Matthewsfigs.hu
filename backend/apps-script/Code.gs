/**
 * Matthewsfigs rendelés-szinkron (Google Apps Script web app).
 * Tárolás: Google Táblázat (egy sor / rendelés). Titkok: Script Properties (WRITE_KEY, SHEET_ID).
 *  - GET  ?action=public&slug=...   -> nyilvános állapot (kedvezmény + darabszámok), pipák NÉLKÜL
 *  - POST (text/plain JSON) {action:"load"|"save", key, orderId, ...} -> csak írókulccsal
 * A kulcs NEM kerül a repóba: setup() a SETUP_KEY értékét menti a Script Properties-be.
 */
var SETUP_KEY = '__WRITE_KEY__'; // csak a telepített példányban van kitöltve
var SHEET_TITLE = 'Matthewsfigs rendelések – szinkron';
var SHEET_NAME = 'Rendelések';
var HEADERS = ['orderId', 'slug', 'discountPercent', 'discountAmountFt', 'quantities', 'checks', 'updatedAt', 'savedByAdmin'];
var ORDERS = {
  '17012': { slug: '7lis0tvoq11', orig: {"sw1320": 16, "sw1321": 10, "sw0228": 1, "sw1338": 2, "sw1427": 1, "sw0115": 5, "sw1179": 1, "sw1103": 1, "sw0005a": 1, "sw0188": 1, "sw1275": 1, "sw0691": 4, "sw1161": 1, "sw0515": 1, "sw0446": 1, "sw0704": 1, "sw1220": 1, "sw1096": 1, "sw0055": 1, "sw0319": 1, "sw0909": 1, "sw0198": 1, "sw0911": 1, "sw0308": 1, "sw0808": 1, "sw1107": 1, "sw0316": 1, "sw1325": 1, "sw1364": 1, "75333-1": 1, "75383-1": 1}, seedPercent: 10,
    noAcc: ["75333-1", "75383-1"],
    accDefault: ["sw1320", "sw1427", "sw0115", "sw1179", "sw1103", "sw0005a", "sw0188", "sw1275", "sw0691", "sw1161", "sw0515", "sw0446", "sw0704", "sw1220", "sw1096", "sw0055", "sw0319", "sw0909", "sw0198", "sw0911", "sw0308", "sw0808", "sw1107", "sw0316", "sw1325", "sw1364"] }
};

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (SETUP_KEY && SETUP_KEY.indexOf('__') !== 0) props.setProperty('WRITE_KEY', SETUP_KEY);
  var id = props.getProperty('SHEET_ID'), ss;
  if (id) { ss = SpreadsheetApp.openById(id); }
  else { ss = SpreadsheetApp.create(SHEET_TITLE); props.setProperty('SHEET_ID', ss.getId()); }
  var sh = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0].setName(SHEET_NAME);
  if (sh.getLastRow() === 0) { sh.appendRow(HEADERS); sh.setFrozenRows(1); }
  Object.keys(ORDERS).forEach(function (oid) {
    if (findRow_(sh, oid) < 0) {
      sh.appendRow([oid, ORDERS[oid].slug, ORDERS[oid].seedPercent == null ? '' : ORDERS[oid].seedPercent, '', '{}', '', new Date().toISOString(), 'FALSE']);
    }
  });
  return ss.getUrl();
}

function sheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('setup() még nem futott');
  var ss = SpreadsheetApp.openById(id);
  return ss.getSheetByName(SHEET_NAME);
}
function findRow_(sh, oid) {
  var v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues();
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === String(oid)) return i + 1;
  return -1;
}
function readRow_(sh, r) {
  var v = sh.getRange(r, 1, 1, HEADERS.length).getValues()[0];
  var num = function (x) { return x === '' || x === null ? null : Number(x); };
  var parse = function (s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
  return { orderId: String(v[0]), slug: String(v[1]), discountPercent: num(v[2]), discountAmountFt: num(v[3]),
    quantities: parse(v[4], {}), checks: parse(v[5], null), updatedAt: String(v[6]), savedByAdmin: String(v[7]).toUpperCase() === 'TRUE' };
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function effective_(oid, q) {
  var orig = ORDERS[oid].orig, res = {};
  Object.keys(orig).forEach(function (c) { res[c] = (q && typeof q[c] === 'number') ? q[c] : orig[c]; });
  return res;
}

function accList_(oid, checks) {
  var cfg = ORDERS[oid], stored = (checks && checks.acc) || {}, res = [];
  Object.keys(cfg.orig).forEach(function (c) {
    if (cfg.noAcc.indexOf(c) >= 0) return;
    var v = stored.hasOwnProperty(c) ? stored[c] === true : cfg.accDefault.indexOf(c) >= 0;
    if (v) res.push(c);
  });
  return res;
}

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    if (p.action !== 'public') return out_({ ok: false, error: 'bad action' });
    var oid = null;
    Object.keys(ORDERS).forEach(function (k) { if (ORDERS[k].slug === p.slug) oid = k; });
    if (!oid) return out_({ ok: false, error: 'not found' });
    var sh = sheet_(), r = findRow_(sh, oid);
    if (r < 0) return out_({ ok: false, error: 'not found' });
    var s = readRow_(sh, r);
    return out_({ ok: true, discountPercent: s.discountPercent, discountAmountFt: s.discountAmountFt,
      quantities: effective_(oid, s.quantities), acc: accList_(oid, s.checks), updatedAt: s.updatedAt });
  } catch (err) { return out_({ ok: false, error: 'server' }); }
}

function throttle_() {
  var cache = CacheService.getScriptCache(), k = 'thr' + Math.floor(Date.now() / 60000);
  var n = Number(cache.get(k) || 0) + 1;
  cache.put(k, String(n), 120);
  return n <= 120;
}
function validNum_(x, lo, hi) { return typeof x === 'number' && isFinite(x) && x >= lo && x <= hi; }

function doPost(e) {
  try {
    if (!throttle_()) return out_({ ok: false, error: 'rate' });
    var b = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('WRITE_KEY');
    if (!key || typeof b.key !== 'string' || b.key.length !== key.length) return out_({ ok: false, error: 'auth' });
    var diff = 0; for (var i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ b.key.charCodeAt(i);
    if (diff !== 0) return out_({ ok: false, error: 'auth' });
    var oid = String(b.orderId);
    if (!ORDERS[oid]) return out_({ ok: false, error: 'order' });
    var orig = ORDERS[oid].orig;
    var sh = sheet_(), r = findRow_(sh, oid);
    if (r < 0) return out_({ ok: false, error: 'order' });

    if (b.action === 'load') {
      var s = readRow_(sh, r);
      return out_({ ok: true, discountPercent: s.discountPercent, discountAmountFt: s.discountAmountFt,
        quantities: s.quantities, checks: s.checks, savedByAdmin: s.savedByAdmin, updatedAt: s.updatedAt });
    }
    if (b.action !== 'save') return out_({ ok: false, error: 'bad action' });

    var dp = b.discountPercent === undefined ? null : b.discountPercent;
    var da = b.discountAmountFt === undefined ? null : b.discountAmountFt;
    if (dp !== null && !validNum_(dp, 0, 100)) return out_({ ok: false, error: 'discount' });
    if (da !== null && !validNum_(da, 0, 10000000)) return out_({ ok: false, error: 'discount' });
    if (dp !== null && da !== null) return out_({ ok: false, error: 'discount' });
    var q = {};
    var inQ = b.quantities || {};
    for (var c in inQ) {
      if (!orig.hasOwnProperty(c) || !validNum_(inQ[c], 0, 999) || inQ[c] !== Math.floor(inQ[c])) return out_({ ok: false, error: 'quantity' });
      if (inQ[c] !== orig[c]) q[c] = inQ[c];
    }
    var checks = { acc: {}, done: {} };
    var inC = b.checks || {};
    ['acc', 'done'].forEach(function (g) {
      var src = inC[g] || {};
      for (var c in src) {
        if (!orig.hasOwnProperty(c)) return;
        checks[g][c] = src[c] === true;
      }
    });
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var now = new Date().toISOString();
      sh.getRange(r, 3, 1, 6).setValues([[dp === null ? '' : dp, da === null ? '' : da, JSON.stringify(q), JSON.stringify(checks), now, 'TRUE']]);
      return out_({ ok: true, updatedAt: now });
    } finally { lock.releaseLock(); }
  } catch (err) { return out_({ ok: false, error: 'server' }); }
}
