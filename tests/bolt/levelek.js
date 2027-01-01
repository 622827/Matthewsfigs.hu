// Minden levél kirajzolva 360 és 700 képponton, és a mintalevél (kitalált vevő, valódi termékek a katalógusból). Használat: node levelek.js [minta-mappa]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), assert = require('assert'), { World } = require('./mock'), { Fake, props } = require('./fake');
const H = 3600e3, out = process.argv[2];
function world(x = {}) {
  const F = new Fake(), W = new World({ fetch: F.handler() }); F.noImg = true;   // a távoli képcímeket mutatja, így a minta bárhol megnyitható
  W.props = props({ ELADO_NEV: 'Csikós Máté egyéni vállalkozó', ELADO_CIM: '1093 Budapest, Lónyay utca 7. 2. em. 54.', VISSZA_CIM: '1111 Budapest, Bartók Béla út 10–12.', ELADO_NYILV: '58315839', ELADO_ADOSZAM: '45731484-1-43', ELADO_EMAIL: 'rendeles@matthewsfigs.hu', ELADO_TEL: '+36 20 313 3292', LEBONYOLITO_NEV: 'The Financial Company Kft.', BANK_ACCOUNT: '(itt lesz a számlaszám)', BANK_NAME: '', ...x }); W.run('beallitas'); W.offset = 0;
  F.inv.items.forEach(i => { if (!i.preorder) i.qty += 50; });
  F.inv.items.forEach(i => { if (!i.preorder) (i.lots || [i.id]).forEach(l => F.lots.set(String(l), { inventory_id: l, item: { no: i.no, type: i.type }, quantity: i.qty, is_retain: false, is_stock_room: false })); }); return { F, W };
}
const NOS = ['75345-1', 'sw0298', 'sw0059'];
function rendel(F, W, o = {}) {
  const nos = o.nos || NOS, pr = no => Math.min(...F.inv.items.filter(i => i.no === no && !i.preorder).map(i => i.price)), sub = nos.reduce((s, n, i) => s + pr(n) * (i ? 1 : o.qty || 2), 0), ship = o.ship || 'foxpost', fee = { foxpost: 1490, foxpost_hazhoz: 1990, posta_elsobbsegi: 600, pickup: 0 }[ship];
  const r = W.post({ v: 1, lang: o.lang || 'hu', rid: 'minta-' + Math.random().toString(36).slice(2, 12), items: nos.map((no, i) => ({ no, qty: i ? 1 : o.qty || 2 })), ship, pay: o.pay || 'transfer', apt: ship === 'foxpost' ? { id: 'hu101', name: 'Foxpost Próba Központ, 1111 Budapest, Példa tér 1.' } : null, delivery: /hazhoz|posta/.test(ship) ? { zip: '1234', city: 'Példaváros', addr: 'Minta utca 5.' } : null,
    customer: { name: 'Minta Márton', email: o.email || 'minta.marton@example.com', phone: o.email ? '+36 20 1' + String(Math.random()).slice(2, 8) : '+36 20 123 4567' }, billing: { zip: '1234', city: 'Példaváros', addr: 'Minta utca 5.' }, note: o.note || '', totals: { total: sub + fee }, accepted: { aszf: true, privacy: true } }); assert(r.ok, JSON.stringify(r)); W.cache.clear(); return r.orderNo;
}
(async () => {
  const b = await chromium.launch(), baj = [], { F, W } = world(), M = [];
  const add = (n, m) => M.push([n, m]), osszes = (no, mi, x) => W.run('levelOssze_', no, mi, x);
  const no = rendel(F, W, { note: 'Ha lehet, erős dobozban kérném.' }); add('visszaigazolas', osszes(no, 'visszaigazolas')); add('visszaigazolas_utanvet_helyett', osszes(no, 'visszaigazolas', { denied: true }));
  for (const mi of ['elfogad', 'fizetes', 'feladva', 'kezbesitve', 'felbehagyott', 'emlekezteto', 'lejart', 'elkelt']) add(mi, osszes(no, mi)); add('atveheto', osszes(no, 'atveheto', { hatarido: new Date(Date.now() + 5 * 24 * H) }));
  const en = rendel(F, W, { lang: 'en', ship: 'posta_elsobbsegi', nos: ['sw0298'], qty: 1, pay: 'card', email: 'en@example.com' }); for (const mi of ['visszaigazolas', 'fizetes', 'feladva', 'atveheto', 'kezbesitve', 'felbehagyott', 'elfogad']) add('en_' + mi, osszes(en, mi));
  const sz = rendel(F, W, { ship: 'pickup', pay: 'onsite', email: 'sz@example.com' }); add('szemelyes_visszaigazolas', osszes(sz, 'visszaigazolas')); add('szemelyes_atveheto', osszes(sz, 'atveheto'));
  const sok = F.inv.items.filter(i => i.type === 'MINIFIG' && !i.preorder && i.price).map(i => i.no).filter((x, i, a) => a.indexOf(x) === i).slice(0, 8); add('sok_tetel', osszes(rendel(F, W, { nos: sok, qty: 1, email: 'sok@example.com' }), 'visszaigazolas')); add('ket_tetel', osszes(rendel(F, W, { nos: sok.slice(3, 5), qty: 1, email: 'ket@example.com' }), 'fizetes'));
  // rendeléshez nem tartozó levelek
  W.cache.clear(); W.mail = []; W.post({ type: 'notify', kind: 'pre', qty: 2, no: 'sw0298', name: 'Clone Trooper', consent: true, customer: { name: 'Minta Márton', email: 'x@example.com' }, marketing: { text: 'Kérek.' } }); W.run('checkRestock'); W.mail.filter(m => m.to === 'x@example.com').forEach((m, i) => add('egyeb_' + i, { targy: m.sub, text: m.text, html: m.o.htmlBody }));
  for (const lang of ['hu', 'en']) { W.cache.clear(); W.mail = []; W.post({ type: 'withdraw', lang, rid: 'minta-rid-' + lang, name: 'Minta Márton', contract: 'MF-0001', email: `ell-${lang}@example.com`, items: '75345 501st Clone Troopers Battle Pack', note: '' }); const m = W.mail.find(x => x.to === `ell-${lang}@example.com`); add('elallas_' + lang, { targy: m.sub, text: m.text, html: m.o.htmlBody }); }
  for (const [n, m] of M) for (const w of [360, 700]) {
    const p = await (await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: w === 360 ? 2 : 1 })).newPage(); await p.setContent(m.html, { waitUntil: 'networkidle' }).catch(() => {}); await p.waitForTimeout(150);
    const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (o > 0) baj.push(`${n} ${w}: kilóg ${o}`); if (/undefined|null|NaN|\[object/.test(m.html + m.text + m.targy)) baj.push(n + ': hibás szöveg'); if (!/\+36 20 313 3292/.test(m.text)) baj.push(n + ': nincs telefonszám'); if (m.html.length > 100000) baj.push(n + ': a Gmail levágná');
    await p.screenshot({ path: `/tmp/bolt_level_${n}_${w}.png`, fullPage: true }); await p.context().close();
  }
  if (out) { const m = M[0][1]; fs.writeFileSync(path.join(out, 'minta-level.html'), m.html); fs.writeFileSync(path.join(out, 'minta-level.txt'), 'Tárgy: ' + m.targy + '\n\n' + m.text); }
  await b.close(); console.log(baj.join('\n') || `mind a ${M.length} levél rendben, 360 és 700 képponton`); console.log(M.map(x => x[1].targy).join('\n')); process.exit(baj.length ? 1 : 0);
})();
