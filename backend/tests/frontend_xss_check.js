/*
 * Frontend XSS regression check (run by tests/test_frontend_xss.py, or directly:
 *   node tests/frontend_xss_check.js [frontend_dir]).
 *
 * Serves the static frontend, mocks every API call with responses whose text fields are
 * XSS payloads, loads the dashboard in headless Chromium and asserts that the payloads
 * are shown as text and never executed or turned into elements.
 * Needs the `playwright` npm package (exit code 2 = environment problem, 1 = XSS found).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.error('playwright not available'); process.exit(2); }

const FRONTEND = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'frontend'));
const IMG = '<img src=x onerror="window.__pwned=(window.__pwned||[]).concat(\'img\')">';
const SCRIPT = '<script>window.__pwned=(window.__pwned||[]).concat("script")</script>';
const ATTR = '" onmouseover="window.__pwned=1" x="';
const SVG = '<svg onload="window.__pwned=(window.__pwned||[]).concat(\'svg\')">';
const NOW = new Date().toISOString();

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(FRONTEND, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(FRONTEND) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const json = (route, body, status = 200) => route.fulfill({
  status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
});

const API = {
  '/api/v1/stream': () => ({
    status: 'active', summary: {}, live_alerts: [],
    metrics: [{ id: 1, timestamp: NOW, resource_type: IMG, region: SCRIPT, health_status: 'critical',
                utilization_percentage: 50, cost_per_unit: 0.1 }],
  }),
  '/api/v1/logistics': () => ({
    route_optimization: { after_ai: { efficiency_gain_pct: 50, fuel_cost: 3 }, before_ai: {} },
    active_bins: [{ id: 1, region: IMG, category: SVG, fill_level: 90, requires_pickup: true, cv_confidence: 1 }],
  }),
  '/api/v1/sustainability': () => ({
    sustainability_score: 80, carbon_footprint_kg_co2: 1, financial_loss_usd: 1, energy_wasted_kwh: 1,
    visual_kpi_trend: { labels: ['a'], before_ai_kwh: [1], after_ai_kwh: [1] },
  }),
  // Same field names as the real API (see tests/test_frontend_contract.py)
  '/api/v1/cognitive/recommendations': () => [
    { id: 1, timestamp: NOW, nudge_category: SVG, content: IMG, peer_benchmark_comparison: 12.5, user_response: 0 },
    { id: 2, timestamp: NOW, nudge_category: 'efficiency', content: SCRIPT, peer_benchmark_comparison: null, user_response: 0 },
  ],
  '/api/v1/alerts': () => [
    { id: 7, priority: 'High', title: IMG, reason: SCRIPT, resource_type: SVG, timestamp: NOW, is_resolved: false },
    { id: '1);window.__pwned="id";//', priority: ATTR, title: SVG, reason: IMG, resource_type: ATTR, timestamp: NOW, is_resolved: false },
  ],
  '/api/v1/alerts/rewards': () => [{ id: 1, action_description: IMG, points_awarded: 5, impact_category: SVG, timestamp: NOW }],
};

const CHART_STUB = `
  window.Chart = class { constructor(c, cfg) { this.data = cfg.data; this.options = cfg.options || {}; } update() {} destroy() {} };
  window.Chart.defaults = { color: '', borderColor: '', font: {}, plugins: { legend: { labels: {} } } };`;

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const failures = [];
  const resolveCalls = [];

  page.on('dialog', async d => { failures.push(`dialog opened: ${d.message()}`); await d.dismiss(); });
  page.on('pageerror', e => failures.push(`page error: ${e.message}`));

  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' && url.port === String(server.address().port)) return route.continue();
    if (url.hostname.includes('jsdelivr')) return route.fulfill({ contentType: 'application/javascript', body: CHART_STUB });
    if (url.hostname.includes('cdnjs')) return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.port === '8000') {
      const m = url.pathname.match(/^\/api\/v1\/alerts\/(.*)\/resolve$/);
      if (m) { resolveCalls.push(decodeURIComponent(m[1])); return json(route, { status: 'success' }); }
      const handler = API[url.pathname];
      return handler ? json(route, handler()) : json(route, {}, 404);
    }
    return route.abort();
  });

  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForTimeout(3500);  // the dashboard polls every 2 s
  // DOM-level click: the Alert Center page is not the visible page
  await page.evaluate(() => document.querySelectorAll('#alerts-container button').forEach(b => b.click()));
  await page.waitForTimeout(300);

  const result = await page.evaluate(() => ({
    pwned: window.__pwned === undefined ? null : window.__pwned,
    injectedImgs: document.querySelectorAll('img[src="x"]').length,
    injectedSvgs: document.querySelectorAll('svg[onload]').length,
    injectedScripts: [...document.scripts].filter(s => s.textContent.includes('__pwned')).length,
    handlerAttrs: document.querySelectorAll('[onmouseover],[onerror],[onload]').length,
    badge: (document.getElementById('alert-count') || {}).textContent,
    badgeDisplay: (document.getElementById('alert-count') || { style: {} }).style.display,
    recommendationCards: document.querySelectorAll('#recommendations-container .glass-card').length,
    text: Object.fromEntries(['metricsTableBody', 'logisticsTableBody', 'recommendations-container',
                              'rewards-container', 'alerts-container']
      .map(id => [id, (document.getElementById(id) || {}).textContent || ''])),
  }));

  if (result.pwned !== null) failures.push(`payload executed: window.__pwned=${JSON.stringify(result.pwned)}`);
  if (result.injectedImgs) failures.push(`${result.injectedImgs} injected <img> element(s)`);
  if (result.injectedSvgs) failures.push(`${result.injectedSvgs} injected <svg> element(s)`);
  if (result.injectedScripts) failures.push(`${result.injectedScripts} injected <script> element(s)`);
  if (result.handlerAttrs) failures.push(`${result.handlerAttrs} element(s) with injected event-handler attributes`);

  // Text must be displayed literally, i.e. escaped rather than interpreted
  const mustShow = { metricsTableBody: [IMG, SCRIPT], logisticsTableBody: [IMG, SVG],
                     'recommendations-container': [IMG, SCRIPT, SVG, '12.5% above similar households', 'No peer benchmark available'],
                     'rewards-container': [IMG, SVG], 'alerts-container': [IMG, SCRIPT, SVG] };
  for (const [id, payloads] of Object.entries(mustShow))
    for (const p of payloads) if (!result.text[id].includes(p)) failures.push(`#${id} does not show payload as text: ${p.slice(0, 40)}`);

  // Contract: the Alert Center is populated from GET /alerts, the nav badge counts the alerts,
  // and the recommendations panel renders the real fields (no 'undefined').
  if (result.badge !== '2' || result.badgeDisplay === 'none') failures.push(`alert badge is ${JSON.stringify(result.badge)} (display ${result.badgeDisplay})`);
  if (result.recommendationCards !== 2) failures.push(`expected 2 recommendation cards, found ${result.recommendationCards}`);
  for (const id of ['alerts-container', 'recommendations-container'])
    if (result.text[id].includes('undefined')) failures.push(`#${id} shows "undefined"`);

  // The Resolve buttons must still work (listener, not inline onclick), with a coerced id
  if (resolveCalls[0] !== '7') failures.push(`Resolve button for id 7 sent ${JSON.stringify(resolveCalls[0])}`);
  if (resolveCalls[1] !== '0') failures.push(`non-numeric id was not coerced: ${JSON.stringify(resolveCalls[1])}`);

  await browser.close(); server.close();
  if (failures.length) { console.log('XSS CHECK FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log('XSS CHECK PASSED: 5 containers rendered payloads as text; no execution, no injected elements; Resolve buttons work; Alert Center, badge and Recommendations render the real API fields.');
})().catch(e => { console.error(e); process.exit(2); });
