import { chromium } from 'playwright';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
await p.goto('http://127.0.0.1:5281/'); await p.waitForTimeout(2500);
await p.screenshot({ path: '/tmp/ao-dbg1.png' });
console.log(await p.locator('button:has-text("Archived")').count());
await p.locator('button:has-text("Archived")').first().click(); await p.waitForTimeout(1000);
await p.screenshot({ path: '/tmp/ao-dbg2.png' }); await b.close();
