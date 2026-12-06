// Subscription fees (fees.ts): the plan prices from Anthropic's pricing page, plans from the OAuth profile or picked by
// hand, the part of a month in the days shown, the files and the broken state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DAYS_A_MONTH, detectPlan, feeFor, feeRows, forgetDetected, loadPicks, parsePricingPage, planFromProfile, planPrices, refreshPlanPrices, resetPlanPrices, savePick } from './fees.ts';

// The shape of claude.com/pricing: a plan heading, then its price marked with data-plan; Team has seats.
const PAGE = `
<div><h3 class="PricingPage-module__x__planName text-headline">Pro</h3><p class="PricingPage-module__x__price" data-plan="pro_annual" data-plan-field="amount_per_month">$17</p>
<span data-plan="pro_monthly">$20</span> if billed monthly.</div>
<div><h3 class="PricingPage-module__x__planName">Max</h3><p class="PricingPage-module__x__price" data-plan="max_5x_monthly">$100</p></div>
<div><h3 class="PricingPage-module__x__planName">Ultra</h3><p class="PricingPage-module__x__price" data-plan="max_20x_monthly">$200</p></div>
<div><h3 class="PricingPage-module__x__planName">Team</h3>
<p class="PricingPage-module__x__seatName">Standard seat</p><p data-plan="team_annual_per_seat" data-plan-field="amount_per_month">$20</p><span data-plan="team_monthly_per_seat">$25</span>
<p class="PricingPage-module__x__seatName">Premium seat</p><p data-plan="team_premium_annual_per_seat" data-plan-field="amount_per_month">$100</p><span data-plan="team_premium_monthly_per_seat">$125</span></div>`;

test('the pricing page: monthly prices with the names the page gives them', () => {
  assert.deepEqual(parsePricingPage(PAGE), [
    { id: 'pro', name: 'Pro', monthly: 20 },
    { id: 'max_5x', name: 'Max', monthly: 100 },
    { id: 'max_20x', name: 'Ultra', monthly: 200 },
    { id: 'team', name: 'Team · Standard seat', monthly: 25 },
    { id: 'team_premium', name: 'Team · Premium seat', monthly: 125 },
  ]);
  assert.deepEqual(parsePricingPage('<html>redesigned</html>'), []);
});

test('the plan from an OAuth profile; null when it does not say', () => {
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_max', rate_limit_tier: 'default_claude_max_20x' } }), 'max_20x');
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_max', rate_limit_tier: 'default_claude_max_5x' } }), 'max_5x');
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_pro', rate_limit_tier: 'default_claude_ai' } }), 'pro');
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_team', rate_limit_tier: 'default_claude_max_5x' } }), 'team_premium');
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_team' } }), 'team');
  assert.equal(planFromProfile({ organization: { organization_type: 'claude_enterprise' } }), null);
  assert.equal(planFromProfile(null), null);
});

test('rows: Anthropic wins over a pick, a pick is flagged manual, unknown counts nothing, no prices count nothing', () => {
  const plans = parsePricingPage(PAGE);
  const accounts = [{ id: 'a', label: 'A', owner: 'alice' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }];
  const picks = { a: { plan: 'pro', at: 1, by: 'bob' }, b: { plan: 'max_20x', at: 5, by: 'bob' } };
  const rows = feeRows(accounts, { a: 'max_5x' }, picks, plans, DAYS_A_MONTH);
  assert.deepEqual(rows[0], { id: 'a', label: 'A', owner: 'alice', plan: 'max_5x', planName: 'Max', source: 'api', monthly: 100, inPeriod: 100 });
  assert.deepEqual(rows[1], { id: 'b', label: 'B', plan: 'max_20x', planName: 'Ultra', source: 'manual', setAt: 5, setBy: 'bob', monthly: 200, inPeriod: 200 });
  assert.deepEqual(rows[2], { id: 'c', label: 'C', plan: null, planName: null, source: null, monthly: null, inPeriod: 0 });
  assert.ok(feeRows(accounts, {}, picks, null, 7).every((r) => r.monthly === null && r.inPeriod === 0));
  assert.ok(Math.abs(feeFor(200, 7) - (200 * 7 * 12) / 365) < 1e-9);
});

test('picks are kept with who and when; null clears', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-plans-'));
  savePick(dir, 'a', 'max_5x', 'alice', 10);
  savePick(dir, 'b', 'pro', 'bob', 11);
  savePick(dir, 'b', null, 'bob');
  assert.deepEqual(loadPicks(dir), { a: { plan: 'max_5x', at: 10, by: 'alice' } });
});

test('prices: fetched and kept; a changed page or old list is broken with a reason', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-planprices-'));
  resetPlanPrices(dir);
  assert.equal(planPrices().plans, null);
  const page = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  assert.equal(await refreshPlanPrices(page(PAGE), 1000), true);
  assert.equal(planPrices(2000).plans?.length, 5);
  resetPlanPrices(dir); // read back from the file
  assert.equal(planPrices(2000).plans?.length, 5);
  assert.equal(await refreshPlanPrices(page('<html>new design</html>'), 3000), false);
  assert.equal(planPrices(4000).plans?.length, 5, 'one failed refresh keeps the list');
  const later = planPrices(1000 + 4 * 86_400_000);
  assert.equal(later.plans, null);
  assert.match(later.error ?? '', /no longer lists/);
  resetPlanPrices(null);
});

test('detectPlan: the profile when the token may read it, else null; cached per account', async () => {
  forgetDetected();
  let calls = 0;
  const f = (status: number, body: unknown) => (async () => (calls++, new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  assert.equal(await detectPlan('x', 'tok', f(200, { organization: { organization_type: 'claude_max', rate_limit_tier: 'default_claude_max_20x' } }), 1), 'max_20x');
  assert.equal(await detectPlan('x', 'tok', f(200, {}), 2), 'max_20x');
  assert.equal(calls, 1);
  assert.equal(await detectPlan('y', 'tok', f(403, { error: { type: 'permission_error' } }), 1), null);
  assert.equal(await detectPlan('z', null), null);
  forgetDetected();
});
