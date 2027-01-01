// Hűséges Apps Script-utánzat: minden végrehajtás új globális környezet (mint a valóságban), a szolgáltatások állapota közös.
const vm = require('vm'), fs = require('fs'), crypto = require('crypto'), path = require('path');
const DIR = path.join(__dirname, '../../apps-script/');
class World {
  constructor(o = {}) { this.props = {}; this.cache = new Map(); this.mail = []; this.triggers = []; this.logs = []; this.lock = null; this.sheets = []; this.now = o.now || null; this.fetch = o.fetch; this.fetches = []; this.order = o.order || ['Code.gs', 'Fizetes.gs', 'Levelek.gs', 'Fiok.gs', 'Elallas.gs', 'Rendeleskezelo.gs', 'BrickLink.gs', 'Foxpost.gs']; this.kill = null; this.mailFail = false; this.offset = 0; }
  time() { return Date.now() + this.offset; }
  run(fn, ...args) {
    const W = this, self = { exec: Symbol('exec') };
    const ctx = vm.createContext({ console: { log: (...a) => W.logs.push(a.join(' ')), error: (...a) => W.logs.push('ERR ' + a.join(' ')) } });
    vm.runInContext(`const __RD=Date; { const off=()=>__off(); globalThis.__off=()=>0; Date=class extends __RD{ constructor(...a){ if(a.length) super(...a); else super(__RD.now()+__off()); } static now(){return __RD.now()+__off();} }; }`, ctx);
    ctx.__off = () => W.offset;
    const D = vm.runInContext('Date', ctx), Err = vm.runInContext('Error', ctx), Arr = x => vm.runInContext('(s)=>JSON.parse(s)', ctx)(JSON.stringify(x));
    const mkA = rows => { const A = vm.runInContext('(n)=>Array.from({length:n})', ctx); const out = A(rows.length); rows.forEach((r, i) => { const x = A(r.length); r.forEach((v, j) => x[j] = v && v.__d != null ? new D(v.__d) : v); out[i] = x; }); return out; };
    W.dead = false; const alive = () => { if (W.dead) throw new Error('KILLED'); };   // megölt futás: utána semmi sem hívható
    // --- Sheets: a beírt érték értelmezése ---
    const parse = v => {
      if (v === undefined || v === null || v === '') return '';
      if (Object.prototype.toString.call(v) === '[object Date]') { if (isNaN(v)) throw new Err('Invalid date'); return { __d: +v }; }
      if (typeof v === 'number') { if (!isFinite(v)) throw new Err('Invalid number'); return v; }
      if (typeof v === 'boolean') return v;
      if (typeof v !== 'string') throw new Err('Bad cell value ' + typeof v);
      if (v.length > 50000) throw new Err('Your input contains more than the maximum of 50000 characters in a single cell.');
      if (v[0] === "'") return v.slice(1);
      if (/^[=+@-]./.test(v) && !/^[+-]?[\d.]+$/.test(v)) { W.formulas = (W.formulas || 0) + 1; return '#FORMULA!'; }
      if (/^[+-]?\d+(\.\d+)?$/.test(v)) return Number(v);
      if (/^\d{4}-\d\d-\d\d/.test(v)) return { __d: +new Date(v) };
      return v;
    };
    const wrapSheet = S => {
      const pad = (r, c) => { while (S.rows.length < r) S.rows.push([]); const row = S.rows[r - 1]; while (row.length < c) row.push(''); };
      const guard = () => { if (W.requireLock && W.lock !== self.exec) { W.unlocked = (W.unlocked || 0) + 1; if (process.env.TRACE) console.log(new Error().stack.split('\n').filter(x => /\.gs/.test(x)).join('|')); } };
      const last = () => { for (let i = S.rows.length; i > 0; i--) if (S.rows[i - 1].some(x => x !== '')) return i; return 0; };
      const lastC = () => Math.max(0, ...S.rows.map(r => { for (let i = r.length; i > 0; i--) if (r[i - 1] !== '') return i; return 0; }));
      const write = (r, c, v) => { pad(r, c); S.rows[r - 1][c - 1] = parse(v); W.writes = (W.writes || 0) + 1; if (W.kill && W.kill(S, r, c, S.rows[r - 1][c - 1])) { W.kill = null; W.dead = true; } alive(); };
      const api = { getName: () => S.name, setName: n => { S.name = n; return api; }, getLastRow: last, getLastColumn: lastC, getMaxRows: () => S.max, insertRowsAfter: (_, n) => { S.max += n; }, setFrozenRows() {},
        appendRow(a) { alive(); const r = last() + 1; a.forEach((v, i) => write(r, i + 1, v)); if (r > S.max) S.max = r; }, clearContents() { S.rows = []; },
        deleteRows(from, n) { guard(); S.rows.splice(from - 1, n); S.max -= n; },
        getDataRange: () => api.getRange(1, 1, Math.max(1, last()), Math.max(1, lastC())),
        getRange(r, c, n = 1, m = 1) { alive();
          if (!(r >= 1 && c >= 1 && n >= 1 && m >= 1)) throw new Err('The number of rows in the range must be at least 1.');
          return { getValues() { const out = []; for (let i = 0; i < n; i++) { const row = S.rows[r - 1 + i] || []; out.push(Array.from({ length: m }, (_, j) => { const v = row[c - 1 + j]; return v === undefined ? '' : v; })); } W.reads = (W.reads || 0) + 1; return mkA(out); },
            getValue() { return this.getValues()[0][0]; },
            setValues(v) { guard(); if (v.length !== n || v.some(x => x.length !== m)) throw new Err('The number of rows/columns in the data does not match the range.'); if (r + n - 1 > S.max) throw new Err('Those rows are out of bounds.'); v.forEach((x, i) => x.forEach((y, j) => write(r + i, c + j, y))); return this; },
            setValue(v) { guard(); write(r, c, v); return this; } };
        } };
      return api;
    };
    const SS = { getId: () => 'SHEET1', getUrl: () => 'https://docs.google.com/spreadsheets/d/SHEET1', getSheetByName: n => { const s = W.sheets.find(x => x.name === n); return s ? wrapSheet(s) : null; }, insertSheet: n => { if (W.sheets.some(x => x.name === n)) throw new Err('exists'); const s = { name: n, rows: [], max: 1000 }; W.sheets.push(s); return wrapSheet(s); } };
    ctx.SpreadsheetApp = { openById: id => { if (id !== 'SHEET1') throw new Err('no sheet'); return SS; }, getActiveSpreadsheet: () => SS, flush() {} };
    const P = { getProperty: k => (k in W.props ? W.props[k] : null), setProperty: (k, v) => { if (String(v).length > 9216) throw new Err('Argument too large: value'); W.props[k] = String(v); return P; }, deleteProperty: k => { delete W.props[k]; return P; }, getKeys: () => Arr(Object.keys(W.props)), getProperties: () => Arr(W.props), setProperties: o => { Object.assign(W.props, JSON.parse(JSON.stringify(o))); return P; } };
    ctx.PropertiesService = { getScriptProperties: () => P };
    ctx.CacheService = { getScriptCache: () => ({ get: k => { alive(); if (k.length > 250) throw new Err('key too long'); const e = W.cache.get(k); if (!e || e.x < W.time()) return null; return e.v; }, put: (k, v, s = 600) => { if (typeof v !== 'string') throw new Err('cache value must be string'); if (v.length > 100 * 1024) throw new Err('Argument too large: value'); if (!(s >= 1 && s <= 21600)) throw new Err('bad ttl'); W.cache.set(k, { v, x: W.time() + s * 1000 }); }, remove: k => W.cache.delete(k) }) };
    ctx.LockService = { getScriptLock: () => ({ waitLock: () => { if (W.lock && W.lock !== self.exec) throw new Err('Lock timeout'); W.lock = self.exec; W.locks = (W.locks || 0) + 1; }, releaseLock: () => { if (W.lock === self.exec) W.lock = null; if (W.onRelease) { const f = W.onRelease; W.onRelease = null; f(); } } }) };
    const bytes = b => Arr([...b].map(x => x > 127 ? x - 256 : x)), buf = s => Buffer.from(typeof s === 'string' ? s : s.map(x => x & 255));
    ctx.Utilities = { DigestAlgorithm: { SHA_256: 'sha256' }, MacAlgorithm: { HMAC_SHA_1: 'sha1' }, Charset: { UTF_8: 'utf8' }, getUuid: () => crypto.randomUUID(), computeDigest: (a, s) => bytes(crypto.createHash(a).update(s, 'utf8').digest()), computeHmacSignature: (a, v, k) => bytes(crypto.createHmac(a, k).update(v).digest()),
      base64EncodeWebSafe: s => buf(s).toString('base64url') + '='.repeat((4 - buf(s).toString('base64url').length % 4) % 4), base64Encode: s => buf(s).toString('base64'), sleep() {}, formatString: (f, ...a) => { let i = 0; return f.replace(/%s/g, () => a[i++]); }, base64DecodeWebSafe: s => { if (s.length % 4) throw new Err('Could not decode string.'); return bytes(Buffer.from(s, 'base64url')); }, newBlob: (x) => ({ getDataAsString: () => buf(x).toString('utf8'), getAs: () => ({ setName: n => ({ pdf: n, getBytes: () => [37, 80, 68, 70] }) }) }),
      formatDate: (d, tz, f) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(+d)).map(x => [x.type, x.value])); return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second); },
      parseDate: (s, tz, f) => { const m = /^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d):(\d\d))?$/.exec(s); if (!m) throw new Err('Unparseable date: ' + s); const want = Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0, m[6] || 0); let t = want; for (let i = 0; i < 2; i++) { const q = new Date(t), g = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(q).map(x => [x.type, +x.value])); t += want - Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute, g.second); } return new D(t); } };
    ctx.UrlFetchApp = { fetch: (url, opt = {}) => { alive(); W.fetches.push([opt.method || 'get', url]); const r = W.fetch(url, opt, W); if (r.kill) { W.dead = true; alive(); } if (r.throw) throw new Err(r.throw); const b = Buffer.isBuffer(r.body) ? r.body : Buffer.from(typeof r.body === 'string' ? r.body : JSON.stringify(r.body)); if (r.code >= 400 && !opt.muteHttpExceptions) throw new Err('Request failed for ' + url + ' returned code ' + r.code); return { getResponseCode: () => r.code || 200, getContentText: () => b.toString('utf8'), getBlob: () => { const x = { getBytes: () => bytes(b), getContentType: () => r.type || 'application/octet-stream', setName: n => (x.name = n, x), _b: b }; return x; } }; }, fetchAll: l => l.map(q => ctx.UrlFetchApp.fetch(q.url, q)) };
    ctx.Session = { getEffectiveUser: () => ({ getEmail: () => 'fiok@pelda.hu' }) };
    ctx.GmailApp = { getAliases: () => W.aliases || [], createDraft: (to, sub, text, o) => { alive(); (W.drafts = W.drafts || []).push({ to, sub, text, o }); }, sendEmail: (to, sub, text, o) => { alive(); if (W.mailFail) throw new Err('Mail quota for ' + to); W.mail.push({ to, sub, text, o }); if (W.mailKill) { W.mailKill = false; W.dead = true; alive(); } } };
    ctx.HtmlService = { createHtmlOutput: t => ({ text: t, html: true }) };
    ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType() { return this; }, text: t }) };
    ctx.ScriptApp = { getProjectTriggers: () => W.triggers.map(t => ({ getHandlerFunction: () => t.fn, __t: t })), deleteTrigger: t => { W.triggers = W.triggers.filter(x => x !== t.__t); }, newTrigger: fn => { const t = { fn }, b = { timeBased: () => b, everyMinutes: n => { if (![1, 5, 10, 15, 30].includes(n)) throw new Err('bad minutes'); t.every = n; return b; }, everyHours: n => (t.h = n, b), everyDays: n => (t.d = n, b), atHour: () => b, after: ms => (t.after = ms, b), create: () => { if (W.triggers.length >= 20) throw new Err('too many triggers'); W.triggers.push(t); return t; } }; return b; } };
    for (const f of this.order) vm.runInContext(fs.readFileSync(DIR + f, 'utf8'), ctx, { filename: f });
    try { ctx.__a = args; return vm.runInContext(`${fn}(...__a)`, ctx); } finally { if (W.lock === self.exec) W.lock = null; }   // a megszakadt futás zárja felszabadul
  }
  post(o) { const r = this.run('doPost', { postData: { contents: typeof o === 'string' ? o : JSON.stringify(o) } }); return r.html ? { html: r.text } : JSON.parse(r.text); }
  sheet(n) { const s = this.sheets.find(x => x.name === n); if (!s) return []; const [h, ...r] = s.rows; return r.filter(x => x.some(y => y !== '')).map(x => Object.fromEntries(h.map((k, i) => { const v = x[i]; return [k, v && v.__d != null ? new Date(v.__d) : v === undefined ? '' : v]; }))); }
}
module.exports = { World };
