// Az oldal kiszolgálása + az Apps Script utánzata /exec alatt, valósághű (kb. 120 ms) késleltetéssel; hamis BrickLink és Foxpost.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { World } = require('./mock'), { Fake, blOrder, iso, props, sha } = require('./fake');
const ROOT = path.join(__dirname, '../..'), PW = 'teszt-admin-jelszo', PW2 = 'lebonyolito-jelszo-2';
const tok = p => crypto.pbkdf2Sync(p, 'matthewsfigs.hu/admin-orders/v1', 600000, 32, 'sha256').toString('hex');
function start(port, o = {}) {
  const F = new Fake(), W = new World({ fetch: F.handler() }), t = [tok(PW), tok(PW2)];
  W.props = props({ DRY_RUN: 'true', ADMIN_USER_1: 'Teszt Eladó; elado; ' + sha(t[0]), ADMIN_USER_2: 'Teszt Lebonyolító; lebonyolito; ' + sha(t[1]), ...(o.props || {}) });
  if (!o.empty) seed(F, W);
  const inv = b => { const s = crypto.pbkdf2Sync(b, 'matthewsfigs.hu/investors/v1', 600000, 48, 'sha256'); return { raw: s.toString('base64'), key: s.subarray(0, 32), id: s.subarray(32).toString('hex') }; };
  const enc = (key, d) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), x = Buffer.concat([c.update(JSON.stringify(d)), c.final(), c.getAuthTag()]); return JSON.stringify({ v: 1, iv: iv.toString('base64'), ct: x.toString('base64') }); };
  const inv2 = b => { const s = crypto.pbkdf2Sync(b, 'matthewsfigs.hu/packages/v1', 600000, 48, 'sha256'); return { raw: s.toString('base64') }; };
  const m = inv(PW), i1 = inv('befekteto-1'), blobs = { [m.id]: enc(m.key, { master: true, investors: [{ name: 'Próba Befektető', password: 'befekteto-1' }] }), [i1.id]: enc(i1.key, { investor: 'Próba Befektető', share: 0.7, deals: [] }) };
  const S = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), type = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml' };
    if (u.pathname === '/exec') { let b = ''; q.on('data', d => b += d).on('end', () => { let out; try { out = W.post(b); } catch (e) { out = { ok: false, error: 'MOCK ' + e.message }; } W.unlockedNote = W.unlocked; setTimeout(() => { r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); r.end(JSON.stringify(out)); }, o.delay ?? 120); }); return; }
    if (u.pathname === '/data/shop.json') { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ ...F.shop, endpoint: o.noEndpoint ? '' : `http://localhost:${port}/exec` })); }
    const x = /^\/data\/i\/(\w+)\.json$/.exec(u.pathname); if (x) { if (!blobs[x[1]]) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'application/json' }); return r.end(blobs[x[1]]); }
    const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': type[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  }).listen(port);
  F.stripe.offset = () => W.offset;
  return { F, W, S, PW, PW2, keys: { master: m, kp: inv2(PW), investor: i1 } };
}
function seed(F, W) {
  const N = ['Kovács Bence', 'Tóth Eszter', 'Szabó Márk', 'Horváth Lilla', 'Varga Dániel', 'Kiss Réka', 'Molnár Ádám', 'Németh Zsófia', 'Farkas Gergő', 'Balogh Hanna', 'Lukas Schneider', 'Anna Nowak', 'Papp Zoltán', 'Juhász Petra'];
  const items = F.inv.items.filter(i => i.qty > 0 && !i.preorder), st = ['PAID', 'PENDING', 'SHIPPED', 'COMPLETED', 'COMPLETED', 'PACKED', 'COMPLETED', 'CANCELLED', 'COMPLETED', 'RECEIVED'];
  items.forEach(i => (i.lots || [i.id]).forEach((l, k, a) => F.lots.set(String(l), { inventory_id: l, item: { no: i.no, type: i.type }, quantity: Math.max(1, Math.floor(i.qty / a.length)), is_retain: false, is_stock_room: false })));
  for (let k = 0; k < 160; k++) { const id = 32838354 - k * 7, a = items[(k * 5) % items.length], b = items[(k * 11 + 3) % items.length], q = 1 + k % 3, tot = a.price * q + b.price, D = k % 14 === 10; const o = blOrder(id, { date: iso(k * 1.7 + .3), status: st[k % 10], filed: k > 60, name: N[k % 14], country: D ? 'DE' : 'HU', method: D ? 'International post' : 'Foxpost', remarks: k % 9 === 0 ? 'Szia! Karácsonyra jó lenne, köszi.' : '', track: st[k % 10] === 'SHIPPED' ? 'CLFOX' + (4400000 + k) : '' });
    o.buyer_email = 'vevo' + k + '@pelda.hu'; o.shipping.address.full = '1' + (100 + k) + ' Budapest, Példa utca ' + (k + 1) + '.'; o.disp_cost = { currency_code: 'HUF', subtotal: tot, grandtotal: tot + 1490, shipping: 1490 };
    o.items = [a, b].map((i, n) => ({ item: { no: i.no, name: i.name, type: i.type }, new_or_used: i.cond, quantity: n ? 1 : q, disp_unit_price_final: i.price })); F.orders.set(String(id), o); if (o.shipping.tracking_no) F.parcels.set(o.shipping.tracking_no, { traces: [{ status: k === 2 ? 'OPERIN' : 'SORTIN', statusDate: iso(k === 2 ? 3.6 : 1).slice(0, 19), statusStationId: 'hu668' }, { status: 'C2CIN', statusDate: iso(k === 2 ? 5 : 2).slice(0, 19), statusStatidionId: '1568263' }, { status: 'CREATE', statusDate: iso(k === 2 ? 5.2 : 2.2).slice(0, 19) }] }); }
  F.parcels.set('CLFOX9876543', { traces: [{ status: 'SORTIN', statusDate: iso(.5).slice(0, 19) }, { status: 'C2CIN', statusDate: iso(1.2).slice(0, 19) }] });
  W.run('beallitas'); W.run('felorankent'); W.offset += 60e3; W.run('blFolytat'); W.offset = 0; W.cache.clear();
}
module.exports = { start };
if (require.main === module) { start(8099); console.log('http://localhost:8099'); }
