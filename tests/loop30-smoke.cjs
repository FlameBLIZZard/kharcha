// Smoke test for the 30-round loop (Dec 2026): month pace card (under and over budget) and later rounds.
//   KHARCHA_URL=file:///.../index.html PW_CHANNEL=msedge node tests/loop30-smoke.cjs [screenshot-dir]
const { chromium } = require('playwright');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  const errs = [], fail = m => errs.push(m);
  async function open(daily, tag) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    p.on('pageerror', e => fail(tag + ' pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/service ?worker|sw\.js|fetching the script/i.test(m.text())) fail(tag + ' console: ' + m.text()); });
    await p.addInitScript(daily => {
      const D = 864e5, now = Date.now(), tx = [], cats = ['food', 'travel', 'shopping', 'bills'];
      for (let i = 0; i < 120; i++) tx.push({ id: 't' + i, amt: daily, cat: cats[i % 4], note: 'Thing ' + i, mode: 'UPI', ts: now - i * D - 3600e3, src: 'manual' });
      localStorage.setItem('kharcha.v1', JSON.stringify({ v: 1, created: now - 200 * D, settings: { name: 'Test', income: 40000, saveTarget: 8000, startDay: 1, currency: '₹', theme: 'dark', onboarded: true, catsV2: true, seenVersion: '9.9.9', wrapSeen: 'x', permLater: true },
        tx, goals: [], saves: [], subs: [], friends: [], bills: [], settles: [] }));
    }, daily);
    await p.goto(process.env.KHARCHA_URL || 'http://127.0.0.1:8080/index.html');
    await p.waitForTimeout(1200);
    if (await p.locator('#sheet.show').count()) { await p.locator('#sheet [data-act=close], #sheet button:has-text("Done")').first().click().catch(() => {}); await p.waitForTimeout(500); }
    await p.locator('.card.pace').scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(1100);
    return p;
  }
  const day = new Date().getDate();
  for (const [daily, want] of [[300, 'ok'], [3000, 'bad']]) {
    const p = await open(daily, want);
    const n = await p.locator('.card.pace').count();
    if (day < 4) { if (n) fail('pace card shows before day 4'); continue; }
    if (n !== 1) { fail(`pace card missing (${want})`); continue; }
    const cls = await p.locator('.card.pace').getAttribute('class');
    if (!cls.includes('pace-' + want)) fail(`pace card should be ${want}: ${cls}`);
    const txt = await p.locator('.card.pace').innerText();
    if (want === 'bad' && !/runs out around/.test(txt)) fail('over-budget card should say when the budget runs out');
    if (want === 'ok' && !/to spare/.test(txt)) fail('under-budget card should say "to spare"');
    const d = await p.locator('.pace-line').getAttribute('d');
    if (!/^M0(.0)? /.test(d || '')) fail('pace line not drawn from day 1');
    if (shots) await p.screenshot({ path: `${shots}/pace-${want}.png` });
  }
  await b.close();
  if (errs.length) { console.log('FAIL\n' + errs.join('\n')); process.exit(1); }
  console.log('ALL PASS');
})();
