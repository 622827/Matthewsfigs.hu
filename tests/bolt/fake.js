// Hamis BrickLink (az OAuth-aláírást független számítással ellenőrzi), Foxpost és weboldal.
const crypto = require('crypto'), fs = require('fs');
const REPO = require('path').join(__dirname, '../../'), KEYS = { ck: 'CK1', cs: 'CS&1', tk: 'TK1', ts: 'TS/1' };
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
class Fake {
  constructor() { this.orders = new Map(); this.lots = new Map(); this.parcels = new Map(); this.calls = []; this.badSig = 0; this.blDown = false; this.fxDown = false; this.lose = null; this.nonces = new Set(); this.shop = JSON.parse(fs.readFileSync(REPO + 'data/shop.json')); this.inv = JSON.parse(fs.readFileSync(REPO + 'data/inventory.json')); this.seq = 100; this.onGet = null; this.stripe = new Stripe(); this.google = {}; this.legal = 'Próba Eladó egyéni vállalkozó';
    Object.assign(this.shop, { open: true, endpoint: 'https://script.google.com/macros/s/PROBA/exec' }); /* a próbák saját árakkal mennek, hogy az élő árak módosítása ne törje el őket */ this.shop.shipping.posta_elsobbsegi = { kind: 'letter', tracked: false, label_hu: 'Magyar Posta, sima elsőbbségi levél', label_en: 'Magyar Posta, ordinary priority letter', countries: {} }; this.shop.shipping.packeta.countries = {}; this.shop.letter.max_pcs = 4; for (const [k, v] of Object.entries({ foxpost: 1490, pickup: 0, foxpost_hazhoz: 1990, posta_elsobbsegi: 600, posta_ajanlott: 1500 })) this.shop.shipping[k].fee = v; }   // a díjak kitaláltak, csak a próbához
  sig(method, url, auth) {
    const a = {}; auth.replace(/^OAuth /, '').split(', ').forEach(p => { const m = /^(\w+)="(.*)"$/.exec(p); a[m[1]] = decodeURIComponent(m[2]); });
    const u = new URL(url), ps = []; const got = a.oauth_signature; delete a.oauth_signature;
    for (const [k, v] of Object.entries(a)) ps.push([enc(k), enc(v)]); for (const [k, v] of u.searchParams) ps.push([enc(k), enc(v)]);
    ps.sort((x, y) => (x[0] + '=' + x[1] < y[0] + '=' + y[1] ? -1 : 1));
    const base = [method, enc(u.origin + u.pathname), enc(ps.map(p => p.join('=')).join('&'))].join('&');
    const want = crypto.createHmac('sha1', enc(KEYS.cs) + '&' + enc(KEYS.ts)).update(base).digest('base64');
    const ok = got === want && a.oauth_consumer_key === KEYS.ck && a.oauth_token === KEYS.tk && !this.nonces.has(a.oauth_nonce); this.nonces.add(a.oauth_nonce); return ok;
  }
  head(o) { const { items, messages, shipping, buyer_email, remarks, ...h } = o; return h; }
  handler() { return (url, opt, W) => this.handle(url, opt, W); }
  handle(url, opt, W) {
    const m = (opt.method || 'get').toUpperCase();
    if (url.startsWith('https://matthewsfigs.hu/')) { const p = new URL(url).pathname; return p === '/data/shop.json' ? { body: this.shop } : p === '/data/inventory.json' ? { body: this.inv } : p.startsWith('/assets/') ? { type: 'image/jpeg', body: fs.readFileSync(REPO + p.slice(1)) } : { body: '<h1>ÁSZF</h1>' + this.legal + '</article>' }; }
    if (url.startsWith('https://api.bricklink.com/api/store/v1')) {
      this.calls.push(m + ' ' + url.slice(38)); if (this.blDown) return { throw: 'Address unavailable' };
      if (!this.sig(m, url, opt.headers.Authorization)) { this.badSig++; return { body: { meta: { code: 401, message: 'BAD_OAUTH_REQUEST', description: 'SIGNATURE_INVALID' } } }; }
      const u = new URL(url), p = u.pathname.replace('/api/store/v1', ''), ok = data => ({ body: { meta: { code: 200, message: 'OK' }, data } }), nf = () => ({ body: { meta: { code: 404, message: 'RESOURCE_NOT_FOUND', description: 'not found' } } });
      if (this.blCall) { const r = this.blCall(m, p, u); if (r) return r; }
      if (p === '/orders') return ok([...this.orders.values()].filter(o => String(!!o.is_filed) === (u.searchParams.get('filed') || 'false')).map(o => this.head(o)));
      let x; if ((x = /^\/orders\/(\d+)$/.exec(p))) { const o = this.orders.get(x[1]); if (!o || o.gone) return nf(); const { items, messages, ...d } = o; return ok(d); }
      if ((x = /^\/orders\/(\d+)\/(items|messages)$/.exec(p))) { const o = this.orders.get(x[1]); return o ? ok(x[2] === 'items' ? [o.items] : o.messages || []) : nf(); }
      if ((x = /^\/inventories\/(\d+)$/.exec(p))) {
        const l = this.lots.get(x[1]); if (!l) return nf();
        if (m === 'PUT') {
          const b = JSON.parse(opt.payload); if (b.quantity !== undefined && !/^[+-]\d+$/.test(b.quantity)) return { body: { meta: { code: 400, message: 'PARAMETER_MISSING_OR_INVALID', description: 'quantity' } } };
          const f = this.lose; if (f === 'before') { this.lose = null; return { throw: 'Timeout' }; }
          if (l.quantity + Number(b.quantity || 0) < 0) return { body: { meta: { code: 400, message: 'INVALID', description: 'below zero' } } };
          l.quantity += Number(b.quantity || 0); if ('is_retain' in b) l.is_retain = b.is_retain; if ('is_stock_room' in b) l.is_stock_room = b.is_stock_room;
          if (l.quantity === 0) { if (l.is_retain) l.is_stock_room = true; else { this.lots.delete(x[1]); this.lost = (this.lost || 0) + 1; } }   // retain nélkül eltűnik
          if (f === 'after') { this.lose = null; return { throw: 'Timeout' }; } if (f === '500') { this.lose = null; return { code: 502, body: { meta: { code: 502 } } }; }
          return ok({ ...l });
        }
        const r = ok({ ...l }); if (this.onGet) { const g = this.onGet; this.onGet = null; g(l); } return r;
      }
      return nf();
    }
    if (url.startsWith('https://webapi.foxpost.hu/api')) {
      this.calls.push('FX ' + m + ' ' + url.slice(29)); if (this.fxDown) return { throw: 'Timeout' };
      if (opt.headers['Api-key'] !== 'FK' || opt.headers.Authorization !== 'Basic ' + Buffer.from('fu:fp').toString('base64')) return { code: 401, body: {} };
      const p = url.slice(29); let x;
      if ((x = /^\/tracking\/(\w+)$/.exec(p))) { const c = this.parcels.get(x[1]); return c ? { body: { clFox: c.clFox || x[1], traces: c.traces } } : { code: 404, body: { error: 'nf' } }; }
      if (m === 'POST' && p.startsWith('/parcel?')) { const b = JSON.parse(opt.payload)[0]; if (b.destination === 'hu999') return { code: 400, body: { valid: false, parcels: [{ errors: [{ field: 'destination', message: 'INVALID_APM_ID' }] }] } }; const code = 'CLFOX' + (1000000 + ++this.seq); this.parcels.set(code, { traces: [], body: b }); if (this.fxLose) { this.fxLose = false; return { throw: 'Timeout' }; } return { code: 201, body: { valid: true, parcels: [{ clFoxId: code, refCode: b.refCode }] } }; }
      if (p.startsWith('/label/')) return { body: Buffer.from('%PDF-1.4 fake') };
      if (m === 'DELETE') { const c = p.split('/').pop(); return this.parcels.delete(c) ? { code: 204, body: '' } : { code: 404, body: {} }; }
    }
    if (url.startsWith('https://img.bricklink.com/')) return this.noImg ? { code: 404, body: '' } : { type: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
    if (url.startsWith('https://api.stripe.com/v1/')) { this.calls.push('ST ' + m + ' ' + url.slice(25)); return this.stripe.handle(m, url, opt); }
    if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) { this.calls.push('GOOGLE'); const u = this.google[JSON.parse(opt.payload).idToken]; return u ? { body: { users: [u] } } : { code: 400, body: { error: { message: 'INVALID_ID_TOKEN' } } }; }
    throw new Error('Váratlan hívás: ' + m + ' ' + url);
  }
}
/** Hamis Stripe: űrlapkódolt kérések, ismétlésbiztos kulcs, lejárat, fizetés, visszatérítés. */
class Stripe {
  constructor() { this.sessions = new Map(); this.pis = new Map(); this.events = new Map(); this.idem = new Map(); this.n = 0; this.down = false; this.lose = 0; this.badKey = 0; this.offset = () => 0; }
  handle(m, url, opt) {
    if (this.down) return { throw: 'Timeout' };
    const key = String(opt.headers.Authorization).replace(/^Bearer /, ''), live = key === LIVE; if (key !== LIVE && key !== TEST) { this.badKey++; return { code: 401, body: { error: { type: 'invalid_request_error' } } }; }
    const u = new URL(url), p = u.pathname.replace('/v1', ''), nf = { code: 404, body: { error: { code: 'resource_missing' } } }; let x;
    const see = s => { if (s.status === 'open' && s.expires_at * 1000 < Date.now() + this.offset()) { s.status = 'expired'; s.url = null; } return { ...s }; };
    if (m === 'POST' && p === '/checkout/sessions') {
      const q = new URLSearchParams(opt.payload), ik = opt.headers['Idempotency-Key']; if (!ik) throw new Error('nincs Idempotency-Key');
      if (this.idem.has(ik)) { const [b, id] = this.idem.get(ik); return b === opt.payload ? { body: see(this.sessions.get(id)) } : { code: 400, body: { error: { type: 'idempotency_error' } } }; }
      const exp = Number(q.get('expires_at')) - (Date.now() + this.offset()) / 1000; if (exp < 1800 || exp > 86400) return { code: 400, body: { error: { code: 'expires_at' } } };
      const amount = Number(q.get('line_items[0][price_data][unit_amount]')) * Number(q.get('line_items[0][quantity]')); if (!Number.isInteger(amount) || amount < 17500) return { code: 400, body: { error: { code: 'amount_too_small' } } };
      const id = `cs_${live ? 'live' : 'test'}_${'a'.repeat(10)}${++this.n}`, s = { id, object: 'checkout.session', livemode: live, status: 'open', payment_status: 'unpaid', currency: q.get('line_items[0][price_data][currency]'), amount_total: amount, metadata: { order: q.get('metadata[order]') }, payment_intent: null, expires_at: Number(q.get('expires_at')), url: 'https://checkout.stripe.com/c/pay/' + id, _q: Object.fromEntries(q) };
      this.sessions.set(id, s); this.idem.set(ik, [opt.payload, id]); if (this.lose) { this.lose--; return { throw: 'Timeout' }; } return { body: see(s) };
    }
    if ((x = /^\/checkout\/sessions\/(\w+)$/.exec(p)) && m === 'GET') { const s = this.sessions.get(x[1]); return s && s.livemode === live ? { body: see(s) } : nf; }
    if ((x = /^\/checkout\/sessions\/(\w+)\/expire$/.exec(p)) && m === 'POST') { const s = this.sessions.get(x[1]); if (!s) return nf; if (see(s) && s.status !== 'open') return { code: 400, body: { error: { code: 'not_open' } } }; s.status = 'expired'; s.url = null; return { body: { ...s } }; }
    if ((x = /^\/payment_intents\/(\w+)$/.exec(p)) && m === 'GET') { const i = this.pis.get(x[1]); return i ? { body: i } : nf; }
    if ((x = /^\/events\/(\w+)$/.exec(p)) && m === 'GET') { const e = this.events.get(x[1]); return e ? { body: e } : nf; }
    throw new Error('Tiltott Stripe-hívás: ' + m + ' ' + p);
  }
  pay(id, o = {}) { const s = this.sessions.get(id); Object.assign(s, { status: 'complete', payment_status: 'paid', url: null, payment_intent: 'pi_' + id.slice(-6) }, o); this.pis.set(s.payment_intent, { id: s.payment_intent, livemode: s.livemode, amount_received: s.amount_total, latest_charge: { amount_refunded: 0, disputed: false } }); return s; }
  event(type, object) { const id = 'evt_' + (++this.n) + 'proba'; this.events.set(id, { id, type, data: { object } }); return { id, object: 'event', type: 'hamis.tartalom', data: { object: { id: 'cs_live_hamis', payment_status: 'paid' } } }; }
}
const LIVE = 'rk_live_' + 'x'.repeat(16), TEST = 'rk_test_' + 'x'.repeat(16);
const jwt = (o = {}) => 'e30.' + Buffer.from(JSON.stringify({ aud: 'matthewsfigs', exp: Math.floor(Date.now() / 1000) + 3000, auth_time: Math.floor(Date.now() / 1000), email: 'csikos.mate.ovb@gmail.com', firebase: { sign_in_provider: 'google.com' }, n: Math.random(), ...o })).toString('base64url') + '.x';
const iso = (days, base = Date.now()) => new Date(base - days * 864e5).toISOString();
function blOrder(id, o = {}) {
  const date = o.date || iso(1), st = o.status || 'PAID';
  return { order_id: Number(id), date_ordered: date, date_status_changed: o.changed || date, buyer_name: o.buyer || 'buyer' + id, buyer_email: `v${id}@pelda.hu`, status: st, is_filed: !!o.filed, total_count: 3, unique_count: 2, remarks: o.remarks || '',
    payment: { method: 'PayPal.com', currency_code: 'EUR', date_paid: /PAID|PACKED|SHIPPED|COMPLETED|RECEIVED/.test(st) ? date : undefined, status: st === 'PENDING' ? 'None' : 'Received' },
    shipping: { method_id: 1, method: o.method || 'Foxpost', tracking_no: o.track || '', address: { name: { full: o.name || 'Teszt &#40;Vev&#337;&#41; ' + id }, full: '1111 Budapest\r\nTitkos utca ' + id, country_code: o.country || 'HU', phone_number: '+36201234567' } },
    cost: { currency_code: 'EUR', subtotal: '10.0000', grandtotal: '12.5000', shipping: '2.5000' }, disp_cost: { currency_code: 'HUF', subtotal: '4000.00', grandtotal: '5000.00', shipping: '1000.00' },
    items: [{ inventory_id: 1, item: { no: 'sw0001a', name: 'Battle Droid &amp; Co', type: 'MINIFIG' }, new_or_used: 'U', quantity: 2, unit_price_final: '4.0', disp_unit_price_final: '1500.00', color_name: '(Not Applicable)' }, { inventory_id: 2, item: { no: '3001', name: 'Brick 2 x 4', type: 'PART' }, new_or_used: 'N', quantity: 1, unit_price_final: '2.0', disp_unit_price_final: '1000.00', color_name: 'Red' }],
    messages: [{ from: 'buyer' + id, subject: 'Automata', body: 'Karinthy <b>parkoló</b>', dateSent: date }], ...(o.x || {}) };
}
const TOKEN = 'a'.repeat(64), TOKEN2 = 'b'.repeat(64), sha = s => crypto.createHash('sha256').update(s).digest('hex');
function props(o = {}) { return { SHEET_ID: 'SHEET1', DRY_RUN: 'false', BL_CONSUMER_KEY: KEYS.ck, BL_CONSUMER_SECRET: KEYS.cs, BL_TOKEN: KEYS.tk, BL_TOKEN_SECRET: KEYS.ts, FOXPOST_USER: 'fu', FOXPOST_PASS: 'fp', FOXPOST_APIKEY: 'FK', OWNER_EMAIL: 'tulaj@pelda.hu', BANK_ACCOUNT: '11111111-22222222', BANK_NAME: 'Bank',
  ELADO_NEV: 'Próba Eladó egyéni vállalkozó', ELADO_CIM: '1000 Budapest, Próba u. 1.', VISSZA_CIM: '1000 Budapest, Vissza u. 2. 1/1', ELADO_NYILV: '123', ELADO_ADOSZAM: '456', ELADO_EMAIL: 'elado@pelda.hu', ELADO_TEL: '+36 1 111 1111', LEBONYOLITO_NEV: 'Próba Lebonyolító Kft.', GO_LIVE: '2020-01-01', STRIPE_KEY: LIVE, ADMIN_USER_1: 'Teszt Eladó; elado; ' + sha(TOKEN), ADMIN_USER_2: 'Teszt Lebonyolító; lebonyolito; ' + sha(TOKEN2), ...o }; }
module.exports = { LIVE, TEST, jwt, Fake, blOrder, iso, props, TOKEN, TOKEN2, sha, KEYS };
