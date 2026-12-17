// Smoke test for the Dec 2026 mobile loop: history search rules and highlight, paging, month heads,
// undo after an edit, "Log this again now" and the undo timer on toasts.
// Serve the folder first (npm start), or set KHARCHA_URL (file:// works too), then:
//   node tests/mobile-loop-smoke.cjs [screenshot-dir]
// On a TEST phone (it replaces the app's data!): adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>,
// then PHONE_CDP=http://localhost:9333 node tests/mobile-loop-smoke.cjs
const { chromium } = require('playwright');
const shots = process.argv[2];
(async () => {
  const phone = process.env.PHONE_CDP;
  const b = phone ? await chromium.connectOverCDP(phone) : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  const ctx = phone ? b.contexts()[0] : await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = phone ? ctx.pages()[0] : await ctx.newPage();
  const errs = [], fail = m => errs.push(m);
  p.on('pageerror', e => fail('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/service ?worker|sw\.js|fetching the script/i.test(m.text())) fail('console: ' + m.text()); });
  p.on('dialog', d => d.accept());
  const seed = (force) => {
    if (!force && localStorage.getItem('kharcha.v1')) return;
    const D = 864e5, now = Date.now(), tx = [], cats = ['food', 'travel', 'shopping', 'bills'];
    for (let i = 0; i < 300; i++) tx.push({ id: 't' + i, amt: 40 + (i * 37) % 700, cat: cats[i % 4], note: ['Chai', 'Metro', 'Shoes', 'Electricity'][i % 4], mode: 'UPI', ts: now - i * 0.45 * D - 3600e3, src: 'manual' });
    localStorage.setItem('kharcha.v1', JSON.stringify({ v: 1, created: now - 200 * D, settings: { name: 'Test', income: 40000, saveTarget: 8000, startDay: 1, currency: '₹', theme: 'dark', onboarded: true, catsV2: true, seenVersion: '9.9.9', wrapSeen: 'x', permLater: true },
      tx, goals: [], saves: [], subs: [], friends: [], bills: [], settles: [] }));
  };
  if (phone) { await p.evaluate(seed, true); await p.reload(); }
  else await p.addInitScript(seed, false);
  if (!phone) await p.goto(process.env.KHARCHA_URL || 'http://127.0.0.1:8080/index.html');
  await p.waitForTimeout(900);
  if (await p.locator('#sheet.show').count()) { await p.locator('#sheet [data-act=close], #sheet button:has-text("Done")').first().click().catch(() => {}); await p.waitForTimeout(400); }
  const shot = async n => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); };
  const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('kharcha.v1')));
  const step = async (name, fn) => { try { await fn(); } catch (e) { fail(name + ': ' + e.message.split('\n')[0]); } };

  await p.locator('#tabs [data-tab=history]').click(); await p.waitForTimeout(600);
  await step('paging', async () => {
    const n = await p.locator('#app .list .item').count(); if (n !== 120) throw new Error('expected 120 rows first, got ' + n);
    if (!(await p.locator('#app .mhead').count())) throw new Error('no month heads in All');
    await p.locator('[data-act=hmore]').click(); await p.waitForTimeout(400);
    const m = await p.locator('#app .list .item').count(); if (m !== 240) throw new Error('expected 240 after Show older, got ' + m);
  });
  await shot('history');
  await step('amount rules', async () => {
    await p.fill('#histq', '>600'); await p.waitForTimeout(300);
    const amts = await p.locator('#app .list .item .num').allTextContents();
    if (!amts.length || amts.some(a => +a.replace(/[^\d.]/g, '') <= 600)) throw new Error('>600 let through: ' + amts.slice(0, 5));
    if (!/match/.test(await p.locator('.hcount').textContent())) throw new Error('no match count');
    await p.fill('#histq', 'chai 100-300'); await p.waitForTimeout(300);
    const rows = await p.locator('#app .list .item').count(); if (!rows) throw new Error('no chai 100-300 rows');
    if (!(await p.locator('#app .list .item mark').count())) throw new Error('no highlight');
  });
  await shot('search');
  await step('empty + clear', async () => {
    await p.fill('#histq', 'zzzz'); await p.waitForTimeout(300);
    await p.locator('[data-act=hclear]').click(); await p.waitForTimeout(300);
    if (await p.inputValue('#histq')) throw new Error('search not cleared');
  });
  await step('edit undo', async () => {
    await p.locator('#app .list .item').first().click(); await p.waitForTimeout(500);
    const id = await p.evaluate(() => draft.id), before = (await st()).tx.find(t => t.id === id).amt;
    await p.locator('#sheet .pad button', { hasText: '9' }).first().click(); await p.waitForTimeout(100);
    await p.locator('#sheet [data-act=savetx]').click(); await p.waitForTimeout(400);
    if ((await st()).tx.find(t => t.id === id).amt === before) throw new Error('edit did not save');
    if (!/→/.test(await p.locator('#toast').textContent())) throw new Error('toast does not show old → new');
    await shot('undo-toast');
    await p.locator('#toast [data-act=toastact]').click(); await p.waitForTimeout(300);
    if ((await st()).tx.find(t => t.id === id).amt !== before) throw new Error('undo did not restore the amount');
  });
  await step('log again', async () => {
    const n0 = (await st()).tx.length;
    await p.locator('#app .list .item').nth(2).click(); await p.waitForTimeout(500);
    await p.locator('#sheet [data-act=again]').click(); await p.waitForTimeout(400);
    const s = await st(); if (s.tx.length !== n0 + 1) throw new Error('no new spend');
    if (Date.now() - Math.max(...s.tx.map(t => t.ts)) > 60e3) throw new Error('repeat not dated now');
  });
  await step('see all', async () => {
    await p.locator('#tabs [data-tab=home]').click(); await p.waitForTimeout(500);
    await p.locator('[data-act=seeall]').click(); await p.waitForTimeout(500);
    if (!(await p.locator('#histq').count())) throw new Error('See all did not open History');
  });
  if (!phone) await b.close(); else await b.close().catch(() => {});
  if (errs.length) { console.log('FAIL\n' + errs.join('\n')); process.exit(1); }
  console.log('mobile-loop smoke: all passed');
})();
