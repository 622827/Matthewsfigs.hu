const { chromium } = require('playwright'), assert = require('assert'), { start } = require('./server'), fs = require('fs');
const apms = fs.readFileSync(__dirname + '/apms.json');
(async () => {
  const S = start(8099), b = await chromium.launch(), log = [];
  const open = async (w, h, port = 8099, pw = S.PW, touch = w < 700) => { const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, hasTouch: touch, isMobile: touch, acceptDownloads: true, ignoreHTTPSErrors: true, locale: 'hu-HU', timezoneId: 'Europe/Budapest', permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
    p.on('pageerror', e => log.push(w + ' HIBA ' + e.message)); p.on('console', m => m.type() === 'error' && !/404|ERR_|Failed to load/.test(m.text()) && log.push(w + ' konzol ' + m.text())); p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'Kézi tétel' : undefined));
    await c.route('https://cdn.foxpost.hu/**', r => r.fulfill({ body: apms, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }));
    await p.goto(`http://localhost:${port}/befektetoknek.html`); await p.fill('#pw', pw); await p.click('#go'); return p; };
  const over = async (p, n) => { const o = await p.evaluate(() => { const W = document.documentElement.clientWidth, d = document.querySelector('dialog[open]'), out = []; (d || document.body).querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && r.right > W + 1 && !e.closest('.om-chips')) out.push(e.className || e.tagName); }); return [document.documentElement.scrollWidth > W, out.slice(0, 4)]; }); if (o[0] || o[1].length) log.push(n + ' kilóg ' + JSON.stringify(o)); };
  const shot = async (p, n, full) => { await p.waitForTimeout(500); await over(p, n); await p.screenshot({ path: `/tmp/bolt_adm_${n}.png`, fullPage: !!full }); };
  try {
    for (const [w, h, t] of [[1440, 900, ''], [768, 1024, '_768'], [390, 844, '_phone']]) {
      const p = await open(w, h); await p.waitForSelector('.om-row'); await p.waitForFunction(() => document.fonts.status === 'loaded');
      if (w === 1440) assert(await p.evaluate(() => document.fonts.check('700 16px "Bricolage Grotesque"') && document.fonts.check('800 20px Fraunces')), 'betűk');
      await shot(p, 'list' + t); await shot(p, 'listfull' + t, true);
      const more = p.locator('[data-wall]'); if (await more.count()) await more.click(); await p.locator('#omWarn').screenshot({ path: `/tmp/bolt_adm_warnings${t}.png` });
      await p.locator('.om-row').nth(2).click(); await p.waitForSelector('#omOrder .om-cols'); await shot(p, 'order' + t); await p.evaluate(() => { const d = document.querySelector('#omOrder'); d.scrollTop = 520; }); await shot(p, 'order2' + t); await p.click('#omOrder [data-close]');
      await p.click('[data-new]'); await p.waitForSelector('#omForm[open]'); await shot(p, 'new0' + t); await p.fill('#omIt', 'battle droid'); await p.waitForSelector('#omItL button'); await shot(p, 'newsearch' + t); await p.locator('#omItL button').first().click(); await p.fill('#omForm [name=name]', 'Próba Vevő'); await p.fill('#omForm [name=phone]', '06 20 123 4567'); await p.fill('#omForm [name=email]', 'proba@pelda.hu');
      await p.fill('#omForm [name=aptQ]', 'karinthy'); await p.waitForSelector('#omForm [role=option]'); await p.locator('#omForm [role=option]').first().click(); await p.waitForSelector('#omPlan ul'); await p.evaluate(() => document.querySelector('#omForm').scrollTop = 0); await shot(p, 'new' + t); await p.evaluate(() => document.querySelector('#omForm').scrollTop = 9999); await shot(p, 'newb' + t);
      await p.click('#omForm [type=submit]'); await p.waitForSelector('#omOrder .om-cols'); assert.match(await p.textContent('#omOrder .om-dh p'), /MF-\d{4}-\d{4}-/); await shot(p, 'saved' + t);
      await p.click('#omOrder .om-next'); await p.waitForFunction(() => /Címke/.test(document.querySelector('#omOrder .om-next').textContent)); await p.click('#omOrder .om-next'); await p.waitForSelector('#omAsk[open]'); await shot(p, 'label' + t); const dl = p.waitForEvent('download'); await p.click('#omAsk [type=submit]'); assert.match((await dl).suggestedFilename(), /foxpost-CLFOX\d+\.pdf/);
      await p.waitForFunction(() => /Beraktam/.test(document.querySelector('#omOrder .om-next')?.textContent)); await p.click('#omOrder .om-next'); await p.waitForSelector('#omAsk .om-prev'); await p.click('#omAsk .om-prev summary'); await p.waitForSelector('#omAsk .om-pre'); await shot(p, 'drop' + t); await p.click('#omAsk [type=submit]'); await p.waitForFunction(() => /Feladva/.test(document.querySelector('#omOrder .om-dh').textContent)); await p.waitForTimeout(600); await shot(p, 'dropped' + t);
      await p.click('#omOrder [data-act=edit]'); await p.waitForSelector('#omForm[open]'); await shot(p, 'edit' + t); await p.fill('#omForm [name=note]', 'jegyzet'); await p.click('#omForm [type=submit]'); await p.waitForFunction(() => /jegyzet/.test(document.querySelector('#omOrder').textContent)); await p.click('#omOrder [data-close]');
      await p.fill('#omQ', 'clfox 987 6543'); await p.click('#omQuick button'); await p.waitForSelector('.om-sug, #omQres h3'); await shot(p, 'quick' + t); await p.click('.om-tools [data-set]'); await p.waitForSelector('#omNewU'); await shot(p, 'settings' + t); await p.click('#omAsk [data-close]'); await p.context().close();
    }
    fs.writeFileSync('/tmp/bolt_world.json', JSON.stringify(S.W.sheets).slice(0, 100));
  } catch (e) { log.push('MEGÁLLT ' + e.stack.slice(0, 700)); }
  console.log(log.join('\n') || 'nincs hiba'); console.log(S.W.logs.filter(x => /ERR/.test(x)).slice(0, 5)); await b.close(); S.S.close();
})();
