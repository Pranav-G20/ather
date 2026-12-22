/*
 * Frontend regression check (run by tests/test_frontend_xss.py, or directly:
 *   node tests/frontend_xss_check.js [frontend_dir]).
 *
 * Serves the static frontend, mocks the API, loads the dashboard in headless Chromium and checks:
 *   1. XSS: API text fields full of payloads are shown as text, never executed or parsed as HTML.
 *   2. Contract: Alert Center, nav badge and Recommendations render the real API field names.
 *   3. Themes: light by default, saved choice restored, charts re-coloured, text contrast (WCAG AA).
 *   4. KPIs: consistent formatting, deterministic values (nothing random), "Not measured" states,
 *      real Leak Confidence / Phantom Waste from the existing endpoints.
 *   5. Charts: one unique, human-readable label per timestamp.
 *   6. Camera: denied / missing / busy / unsupported devices give an empty state and a safe Scan button;
 *      scan failures never leave the button stuck.
 *   7. No requests to unexpected external hosts (only the stubbed CDN assets are allowed).
 * Needs the `playwright` npm package (exit code 2 = environment problem, 1 = a check failed).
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

const CHART_STUB = `
  window.Chart = class { constructor(c, cfg) { this.data = cfg.data; this.options = cfg.options || {}; this.config = cfg; } update() {} destroy() {} };
  window.Chart.defaults = { color: '', borderColor: '', font: {}, plugins: { legend: { labels: {} } } };`;

// ---------- API mocks (same field names as the real API, see tests/test_frontend_contract.py) ----------
const EMPTY_LOGISTICS = { status: 'waiting_for_camera_data' };
const XSS_API = {
  '/api/v1/stream': () => ({
    status: 'active', summary: {}, live_alerts: [],
    metrics: [{ id: 1, timestamp: NOW, resource_type: IMG, region: SCRIPT, health_status: 'critical',
                utilization_percentage: 50, cost_per_unit: 0.1 }],
  }),
  '/api/v1/logistics': () => ({
    route_optimization: { after_ai: { efficiency_gain_pct: 50, fuel_cost: 3 }, before_ai: { fuel_cost: 10 } },
    active_bins: [{ id: 1, region: IMG, category: SVG, fill_level: 90, requires_pickup: true, cv_confidence: 1 }],
  }),
  '/api/v1/sustainability': () => ({
    sustainability_score: 80, carbon_footprint_kg_co2: 1, financial_loss_usd: 1, energy_wasted_kwh: 1,
    visual_kpi_trend: { labels: ['a'], before_ai_kwh: [1], after_ai_kwh: [1] },
  }),
  '/api/v1/cognitive/recommendations': () => [
    { id: 1, timestamp: NOW, nudge_category: SVG, content: IMG, peer_benchmark_comparison: 12.5, user_response: 0 },
    { id: 2, timestamp: NOW, nudge_category: 'efficiency', content: SCRIPT, peer_benchmark_comparison: null, user_response: 0 },
  ],
  '/api/v1/alerts': () => [
    { id: 7, priority: 'High', title: IMG, reason: SCRIPT, resource_type: SVG, timestamp: NOW, is_resolved: false },
    { id: '1);window.__pwned="id";//', priority: ATTR, title: SVG, reason: IMG, resource_type: ATTR, timestamp: NOW, is_resolved: false },
  ],
  '/api/v1/alerts/rewards': () => [{ id: 1, action_description: IMG, points_awarded: 5, impact_category: SVG, timestamp: NOW }],
  '/api/v1/water/analytics': () => ({ status: 'active', total_readings: 100, recent_anomalies_detected: 0, alerts_with_explainability: [] }),
  '/api/v1/electricity/disaggregation': () => ({ status: 'active', total_readings: 200, total_quantified_waste_kwh: 0, active_phantom_loads: [] }),
};

// Realistic data for the KPI / chart scenario
const T = i => new Date(Date.UTC(2026, 11, 8, 12, 0, i * 30)).toISOString().replace('Z', '');  // naive UTC, like the API
function metricRows() {
  const rows = []; let id = 1;
  for (let i = 4; i >= 0; i--) {  // newest first, like the API
    for (const region of ['A', 'B', 'C']) {
      rows.push({ id: id++, timestamp: T(i), resource_type: 'water_usage', region, utilization_percentage: 40 + i * 2 + (region === 'B' ? 5 : 0),
                  cost_per_unit: 0.1, health_status: i === 0 && region === 'C' ? 'critical' : 'optimal' });
      rows.push({ id: id++, timestamp: T(i), resource_type: 'energy', region, utilization_percentage: 60 - i,
                  cost_per_unit: 0.4, health_status: region === 'A' && i < 2 ? 'warning' : 'optimal' });
    }
  }
  return rows;
}
const KPI_API = {
  ...XSS_API,
  '/api/v1/stream': () => ({ status: 'active', summary: {}, live_alerts: [], metrics: metricRows() }),
  '/api/v1/logistics': () => ({
    route_optimization: { before_ai: { fuel_cost: 100 }, after_ai: { efficiency_gain_pct: 12.34, fuel_cost: 80.5 } },
    active_bins: [{ id: 1, region: 'North', category: 'Recyclable', fill_level: 60, requires_pickup: false },
                  { id: 2, region: 'South', category: 'Organic', fill_level: 80, requires_pickup: true }],
  }),
  '/api/v1/sustainability': () => ({
    sustainability_score: 78.4, carbon_footprint_kg_co2: 1604.66, financial_loss_usd: 523.186, energy_wasted_kwh: 1887.94,
    visual_kpi_trend: { labels: ['Week 1', 'Week 2', 'Week 3', 'Current'], before_ai_kwh: [7000, 7500, 7600, 7500], after_ai_kwh: [7500, 4700, 2800, 1900] },
  }),
  '/api/v1/water/analytics': () => ({
    status: 'active', total_readings: 100, recent_anomalies_detected: 2,
    alerts_with_explainability: [{ region: 'C', utilization: 99, status: 'critical', ml_confidence_score: 0.912, reason: 'x' },
                                 { region: 'B', utilization: 90, status: 'warning', ml_confidence_score: 0.55, reason: 'y' }],
  }),
  '/api/v1/electricity/disaggregation': () => ({ status: 'active', total_readings: 200, total_quantified_waste_kwh: 12.345, active_phantom_loads: [] }),
  '/api/v1/alerts': () => [],
  '/api/v1/cognitive/recommendations': () => [],
};

// ---------- WCAG contrast helpers ----------
const lum = c => { const a = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgbOf = s => (s.match(/[\d.]+/g) || [0, 0, 0]).map(Number).slice(0, 3);

const failures = [];
const fail = msg => failures.push(msg);
const external = new Set();
let passedChecks = 0;
const check = (cond, msg) => { if (cond) passedChecks++; else fail(msg); };

async function newPage(browser, { api = XSS_API, lastPage = null, initScript = null, locale = 'en-US', viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, locale, timezoneId: 'UTC', permissions: ['camera'] });
  const page = await context.newPage();
  const state = { resolveCalls: [], vision: { status: 200, body: null }, errors: [] };
  page.on('dialog', async d => { fail(`dialog opened: ${d.message()}`); await d.dismiss(); });
  page.on('pageerror', e => fail(`page error: ${e.message}`));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' && url.port === String(server.address().port)) return route.continue();
    if (url.hostname.includes('jsdelivr')) return route.fulfill({ contentType: 'application/javascript', body: CHART_STUB });
    if (url.hostname.includes('cdnjs')) return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.port === '8000') {
      const m = url.pathname.match(/^\/api\/v1\/alerts\/(.*)\/resolve$/);
      if (m) { state.resolveCalls.push(decodeURIComponent(m[1])); return json(route, { status: 'success' }); }
      if (url.pathname === '/api/v1/vision/analyze') return json(route, state.vision.body || {}, state.vision.status);
      const handler = api[url.pathname];
      return handler ? json(route, handler()) : json(route, {}, 404);
    }
    external.add(url.hostname + url.pathname);  // anything else is an unexpected external request
    return route.abort();
  });
  if (initScript) await page.addInitScript(initScript);
  if (lastPage) await page.addInitScript(p => localStorage.setItem('lastPage', p), lastPage);
  return { page, context, state };
}

const base = () => `http://127.0.0.1:${server.address().port}`;

async function contrastOf(page, selector) {
  const box = await page.evaluate(s => {
    const e = document.querySelector(s); if (!e) return null;
    const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, color: getComputedStyle(e).color };
  }, selector);
  if (!box || box.w === 0) return null;
  const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: Math.max(4, Math.min(box.w, 300)), height: Math.max(4, box.h) } });
  const bg = await page.evaluate(async b64 => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; const ch = [[], [], []];
    for (let i = 0; i < d.length; i += 4) { ch[0].push(d[i]); ch[1].push(d[i + 1]); ch[2].push(d[i + 2]); }
    return ch.map(a => a.sort((p, q) => p - q)[a.length >> 1]);
  }, png.toString('base64'));
  return ratio(rgbOf(box.color), bg);
}

// =====================================================================================
async function scenarioXss(browser) {
  const { page, state } = await newPage(browser);
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForTimeout(3500);  // the dashboard polls every 2 s
  await page.evaluate(() => document.querySelectorAll('#alerts-container button').forEach(b => b.click()));  // DOM-level: page is hidden
  await page.waitForTimeout(300);

  const r = await page.evaluate(() => ({
    pwned: window.__pwned === undefined ? null : window.__pwned,
    injectedImgs: document.querySelectorAll('img[src="x"]').length,
    injectedSvgs: document.querySelectorAll('svg[onload]').length,
    injectedScripts: [...document.scripts].filter(s => s.textContent.includes('__pwned')).length,
    handlerAttrs: document.querySelectorAll('[onmouseover],[onerror],[onload]').length,
    badge: (document.getElementById('alert-count') || {}).textContent,
    badgeDisplay: (document.getElementById('alert-count') || { style: {} }).style.display,
    recommendationCards: document.querySelectorAll('#recommendations-container .glass-card').length,
    theme: document.documentElement.getAttribute('data-theme'),
    text: Object.fromEntries(['metricsTableBody', 'logisticsTableBody', 'recommendations-container', 'rewards-container', 'alerts-container']
      .map(id => [id, (document.getElementById(id) || {}).textContent || ''])),
  }));
  check(r.pwned === null, `payload executed: window.__pwned=${JSON.stringify(r.pwned)}`);
  check(!r.injectedImgs, `${r.injectedImgs} injected <img> element(s)`);
  check(!r.injectedSvgs, `${r.injectedSvgs} injected <svg> element(s)`);
  check(!r.injectedScripts, `${r.injectedScripts} injected <script> element(s)`);
  check(!r.handlerAttrs, `${r.handlerAttrs} element(s) with injected event-handler attributes`);
  const mustShow = { metricsTableBody: [IMG, SCRIPT], logisticsTableBody: [IMG, SVG],
    'recommendations-container': [IMG, SCRIPT, SVG, '12.5% above similar households', 'No peer benchmark available'],
    'rewards-container': [IMG, SVG], 'alerts-container': [IMG, SCRIPT, SVG] };
  for (const [id, payloads] of Object.entries(mustShow))
    for (const p of payloads) check(r.text[id].includes(p), `#${id} does not show payload as text: ${p.slice(0, 40)}`);

  check(r.badge === '2' && r.badgeDisplay !== 'none', `alert badge is ${JSON.stringify(r.badge)} (display ${r.badgeDisplay})`);
  check(r.recommendationCards === 2, `expected 2 recommendation cards, found ${r.recommendationCards}`);
  for (const id of ['alerts-container', 'recommendations-container'])
    check(!r.text[id].includes('undefined'), `#${id} shows "undefined"`);
  check(r.theme === 'light', `default theme should be light, got ${r.theme}`);
  check(state.resolveCalls[0] === '7', `Resolve button for id 7 sent ${JSON.stringify(state.resolveCalls[0])}`);
  check(state.resolveCalls[1] === '0', `non-numeric id was not coerced: ${JSON.stringify(state.resolveCalls[1])}`);
  await page.context().close();
}

// =====================================================================================
async function scenarioKpisAndCharts(browser) {
  const { page } = await newPage(browser, { api: KPI_API });
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.evaluate(() => showPage('water'));
  await page.waitForTimeout(500);
  await page.evaluate(() => showPage('electricity'));
  await page.waitForTimeout(500);
  await page.evaluate(() => showPage('overview'));
  await page.waitForTimeout(300);

  const kpis = ids => page.evaluate(list => Object.fromEntries(list.map(id => [id, document.getElementById(id).textContent.trim()])), ids);
  const IDS = ['kpi-health', 'kpi-latency', 'kpi-resources', 'kpi-sus-score', 'kpi-water-avg', 'kpi-water-conf', 'kpi-elec-phantom',
               'kpi-elec-eff', 'kpi-route-efficiency', 'kpi-route-ai-cost', 'kpi-sus-carbon', 'kpi-sus-finance', 'kpi-sus-wasted'];
  const first = await kpis(IDS);

  // water health: 15 water rows, 1 critical -> 93% ; energy: 15 rows, 2 warning -> 87%
  const expected = {
    'kpi-health': '93%', 'kpi-latency': '87%', 'kpi-resources': '70%', 'kpi-sus-score': '78',
    'kpi-water-conf': '91%', 'kpi-elec-phantom': '12.3 kWh', 'kpi-elec-eff': 'Not measured',
    'kpi-route-efficiency': '12.3%', 'kpi-route-ai-cost': '$19.50',
    'kpi-sus-carbon': '1,604.7 kg', 'kpi-sus-finance': '$523.19', 'kpi-sus-wasted': '1,887.9 kWh',
  };
  for (const [id, want] of Object.entries(expected)) check(first[id] === want, `${id}: expected ${JSON.stringify(want)}, got ${JSON.stringify(first[id])}`);
  check(/^\d+%$/.test(first['kpi-water-avg']), `kpi-water-avg should be a whole percentage, got ${first['kpi-water-avg']}`);
  for (const [id, text] of Object.entries(first)) {
    check(!/NaN|undefined|null|\d\.\d{4,}/.test(text), `${id} shows a malformed number: ${text}`);
  }

  // Nothing random: identical API data must give identical KPIs on later polls.
  await page.waitForTimeout(4500);
  const later = await kpis(IDS);
  check(JSON.stringify(first) === JSON.stringify(later), `KPIs changed between polls with identical data:\n${JSON.stringify(first)}\n${JSON.stringify(later)}`);

  // Off-Peak Efficiency is honestly unavailable and styled as such
  const eff = await page.evaluate(() => ({ unavailable: document.getElementById('kpi-elec-eff').classList.contains('is-unavailable'),
    note: document.getElementById('kpi-elec-eff-note').textContent }));
  check(eff.unavailable && /no backend metric/i.test(eff.note), 'Off-Peak Efficiency must be shown as "Not measured" with an explanation');

  // Charts: unique, readable labels, one per timestamp (5 timestamps x 3 regions -> 5 points)
  const charts = await page.evaluate(() => ({
    water: waterChartInstance.data.labels, waterValues: waterChartInstance.data.datasets[0].data,
    energy: electricityChartInstance.data.labels, overview: latencyChartInstance.data.labels,
  }));
  for (const [name, labels] of Object.entries({ water: charts.water, energy: charts.energy, overview: charts.overview })) {
    check(labels.length === 5, `${name} chart should have 5 points (one per timestamp), has ${labels.length}`);
    check(new Set(labels).size === labels.length, `${name} chart has duplicate labels: ${labels}`);
    check(labels.every(l => /^\d{1,2}:\d{2}:\d{2}\s?(AM|PM)?$/i.test(l)), `${name} chart labels are not clock times: ${labels}`);
  }
  // 12:00:00 UTC data must be labelled in local time, not misread: with the context's UTC timezone it is 12:00
  check(charts.water[0].replace(/\s/g, ' ') === '12:00:00 PM', `API timestamps must be parsed as UTC; first label was ${charts.water[0]}`);
  check(Math.abs(charts.waterValues[charts.waterValues.length - 1] - (40 + 4 * 2 + 5 / 3)) < 1e-9, `water chart value is not the cross-region average: ${charts.waterValues}`);

  const titles = await page.evaluate(() => [...document.querySelectorAll('#overview h3')].map(h => h.textContent));
  check(titles.includes('Average Resource Utilization') && !titles.some(t => /traffic/i.test(t)), `overview chart title is misleading: ${titles}`);

  // Page captions that make provenance clear
  const sim = await page.evaluate(() => ({
    badges: [...document.querySelectorAll('.badge-sim')].map(b => b.textContent.trim()),
    notes: [...document.querySelectorAll('.sim-note')].map(n => n.textContent),
    html: document.body.innerText,
  }));
  check(sim.badges.filter(b => /Illustrative simulation/i.test(b)).length === 2, `both animation previews need an "Illustrative simulation" badge: ${sim.badges}`);
  check(sim.notes.length === 2 && sim.notes.every(n => /not a live feed/i.test(n)), `animation notes must say "not a live feed": ${sim.notes}`);
  check(sim.badges.some(b => /Simulated model/i.test(b)), 'the scan result pane must be labelled as a simulated model');
  check(!/Video Demonstration/i.test(sim.html), 'the animations must not be called a "Video Demonstration"');
  await page.context().close();
}

// =====================================================================================
async function scenarioThemes(browser) {
  // 1. default light; contrast of key text in both themes
  const { page, context } = await newPage(browser, { api: KPI_API, lastPage: 'overview' });
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'default theme must be light');
  check((await page.evaluate(() => document.getElementById('theme-text').textContent)) === 'Dark Mode', 'in light mode the toggle should offer "Dark Mode"');

  const targets = [['#page-title', 3.0], ['#page-subtitle', 4.5], ['#overview .glass-card h3', 4.5], ['.nav-item:not(.active) span', 4.5],
                   ['#regen-sim-data', 4.5], ['#demo-reset-btn', 4.5], ['#kpi-health', 3.0]];
  const contrast = {};
  for (const theme of ['light', 'dark']) {
    if ((await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) !== theme) { await page.click('#theme-btn'); await page.waitForTimeout(700); }
    for (const [sel, min] of targets) {
      const c = await contrastOf(page, sel);
      contrast[`${theme} ${sel}`] = c && c.toFixed(2);
      check(c !== null && c >= min, `${theme} theme: ${sel} contrast ${c && c.toFixed(2)} < ${min}`);
    }
    // charts follow the theme
    const colors = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement); const v = n => css.getPropertyValue(n).trim();
      return { want: { tick: v('--text-secondary'), text: v('--text-primary'), grid: v('--chart-grid'), blue: v('--accent-blue'), green: v('--accent-green'), amber: v('--accent-amber'), red: v('--accent-red') },
               got: { tick: waterChartInstance.options.scales.y.ticks.color, xtick: waterChartInstance.options.scales.x.ticks.color, grid: waterChartInstance.options.scales.y.grid.color,
                      waterLine: waterChartInstance.data.datasets[0].borderColor, bars: electricityChartInstance.data.datasets[0].backgroundColor,
                      line: latencyChartInstance.data.datasets[0].borderColor, energyLine: latencyChartInstance.data.datasets[1].borderColor,
                      legend: sustainabilityChartInstance.options.plugins.legend.labels.color,
                      unmanaged: sustainabilityChartInstance.data.datasets[0].borderColor, optimized: sustainabilityChartInstance.data.datasets[1].borderColor,
                      defaultColor: Chart.defaults.color } };
    });
    const { want, got } = colors;
    check(got.tick === want.tick && got.xtick === want.tick, `${theme}: chart ticks ${got.tick}/${got.xtick} != ${want.tick}`);
    check(got.grid === want.grid, `${theme}: chart grid ${got.grid} != ${want.grid}`);
    check(got.waterLine === want.blue && got.bars === want.amber && got.line === want.blue && got.energyLine === want.amber, `${theme}: dataset colours do not follow the theme`);
    check(got.legend === want.text && got.defaultColor === want.text, `${theme}: legend/default text ${got.legend}/${got.defaultColor} != ${want.text}`);
    check(got.unmanaged === want.red && got.optimized === want.green && got.unmanaged, `${theme}: sustainability lines ${got.unmanaged}/${got.optimized}`);
    if (theme === 'dark') {
      const stored = await page.evaluate(() => localStorage.getItem('theme'));
      check(stored === 'dark', `toggle must persist the choice, localStorage.theme=${stored}`);
      check((await page.evaluate(() => document.getElementById('theme-text').textContent)) === 'Light Mode', 'in dark mode the toggle should offer "Light Mode"');
    }
  }
  // 2. the saved choice is restored on reload (we are in dark now)
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  check(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'dark', 'saved dark theme was not restored on reload');
  // 3. garbage in storage falls back to light, and blocked storage does not break the app
  await page.evaluate(() => localStorage.setItem('theme', 'neon'));
  await page.reload({ waitUntil: 'load' });
  check(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'invalid saved theme must fall back to light');
  await context.close();

  const blocked = await newPage(browser, { api: KPI_API, initScript: () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
  } });
  await blocked.page.goto(base() + '/', { waitUntil: 'load' });
  await blocked.page.waitForTimeout(1500);
  check(await blocked.page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'app must still start (light) when localStorage is blocked');
  await blocked.context.close();
  return contrast;
}

// =====================================================================================
const cameraInit = (mode) => {
  const err = name => () => Promise.reject(new DOMException('simulated ' + name, name));
  const md = navigator.mediaDevices;
  if (mode === 'unsupported') Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
  else if (md) md.getUserMedia = err(mode);
};

async function scenarioCameraEmptyStates(browser) {
  const cases = [['NotFoundError', 'No camera found'], ['NotAllowedError', 'Camera access blocked'],
                 ['NotReadableError', 'Camera is in use'], ['unsupported', 'Camera not available']];
  for (const [mode, title] of cases) {
    const { page, context } = await newPage(browser, { api: { ...XSS_API, '/api/v1/logistics': () => EMPTY_LOGISTICS }, lastPage: 'waste',
                                                      initScript: `(${cameraInit.toString()})(${JSON.stringify(mode)})` });
    await page.goto(base() + '/', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => ({
      emptyHidden: document.getElementById('camera-empty-state').hidden,
      title: document.getElementById('camera-empty-title').textContent,
      hint: document.getElementById('camera-empty-hint').textContent,
      scanDisabled: document.getElementById('scan-waste-btn').disabled,
      scanTitle: document.getElementById('scan-waste-btn').title,
      videoShown: getComputedStyle(document.getElementById('webcam-video')).display !== 'none',
      broken: [...document.querySelectorAll('img')].filter(i => i.getAttribute('src') && i.complete && i.naturalWidth === 0 && getComputedStyle(i).display !== 'none').length,
    }));
    check(!s.emptyHidden && s.title === title, `${mode}: expected empty state "${title}", got hidden=${s.emptyHidden} title="${s.title}"`);
    check(s.hint.length > 20, `${mode}: empty state needs an actionable hint`);
    check(s.scanDisabled && s.scanTitle === title, `${mode}: Scan must be disabled with an explanation, got disabled=${s.scanDisabled} title="${s.scanTitle}"`);
    check(!s.videoShown && s.broken === 0, `${mode}: no black video or broken image may be visible`);
    await context.close();
  }
}

async function scenarioScanFlow(browser) {
  const { page, state, context } = await newPage(browser, { api: { ...XSS_API, '/api/v1/logistics': () => EMPTY_LOGISTICS }, lastPage: 'waste' });
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => { const b = document.getElementById('scan-waste-btn'); const v = document.getElementById('webcam-video'); return !b.disabled && v.videoWidth > 0; }, null, { timeout: 15000 });
  check(await page.evaluate(() => document.getElementById('camera-empty-state').hidden), 'empty state must be hidden while the camera runs');

  const ui = () => page.evaluate(() => ({ disabled: document.getElementById('scan-waste-btn').disabled, label: document.getElementById('scan-waste-btn').textContent,
    name: document.getElementById('ai-class-name').textContent, nameClass: document.getElementById('ai-class-name').className,
    conf: document.getElementById('ai-class-conf').textContent, suggestion: document.getElementById('ai-suggestion-text').textContent,
    features: [...document.querySelectorAll('#ai-features-list li')].map(l => l.textContent),
    pwned: window.__pwned === undefined ? null : window.__pwned, imgs: document.querySelectorAll('#ai-results-pane img').length }));

  // 1. server error -> inline message, button usable again
  state.vision = { status: 500, body: { detail: 'model offline' } };
  await page.click('#scan-waste-btn');
  await page.waitForTimeout(600);
  let s = await ui();
  check(!s.disabled && s.label === 'Scan Object', `after a 500 the Scan button must be usable again, got disabled=${s.disabled} label="${s.label}"`);
  check(s.name === 'Scan failed' && /model offline/.test(s.suggestion), `scan failure must be shown inline, got "${s.name}" / "${s.suggestion}"`);

  // 2. FastAPI validation error (detail is a list) must not print "[object Object]"
  state.vision = { status: 422, body: { detail: [{ msg: 'bad' }] } };
  await page.click('#scan-waste-btn');
  await page.waitForTimeout(600);
  s = await ui();
  check(!s.disabled && !/object Object/.test(s.suggestion), `422 handling is wrong: disabled=${s.disabled} "${s.suggestion}"`);

  // 3. non-JSON failure body
  state.vision = { status: 502, body: null };
  await page.route('**/api/v1/vision/analyze', r => r.fulfill({ status: 502, contentType: 'text/html', body: '<html>bad gateway</html>' }));
  await page.click('#scan-waste-btn');
  await page.waitForTimeout(600);
  s = await ui();
  check(!s.disabled && s.name === 'Scan failed', `non-JSON error must not break the button: disabled=${s.disabled} name="${s.name}"`);
  await page.unroute('**/api/v1/vision/analyze');

  // 4. success with hostile text -> rendered as text only, error styling cleared
  await page.route('**/api/v1/vision/analyze', r => json(r, { category: IMG, confidence: 0.8771, suggestion: SCRIPT, salient_features: [SVG, 'ok'] }));
  await page.click('#scan-waste-btn');
  await page.waitForTimeout(600);
  s = await ui();
  check(s.name === IMG && s.suggestion === SCRIPT && s.features[0] === SVG, 'scan result must be rendered as text');
  check(s.conf === 'Confidence: 87.7%', `confidence formatting: ${s.conf}`);
  check(s.pwned === null && s.imgs === 0, 'scan result must not execute or inject HTML');
  check(/text-blue/.test(s.nameClass) && !/text-red/.test(s.nameClass), 'error styling must be cleared after a successful scan');
  check(!s.disabled && s.label === 'Scan Object', 'button usable after success');

  // 5. leaving the page releases the camera; coming back restarts it
  await page.evaluate(() => showPage('overview'));
  await page.waitForTimeout(300);
  check(await page.evaluate(() => cameraStream === null), 'camera must be released when leaving the Waste page');
  check(await page.evaluate(() => document.getElementById('scan-waste-btn').disabled), 'Scan must be disabled while there is no camera');
  await page.evaluate(() => showPage('waste'));
  await page.waitForFunction(() => !document.getElementById('scan-waste-btn').disabled, null, { timeout: 15000 });
  await context.close();
}

// Navigation, region table, honest connection status, keyboard focus after resolving, and no sideways scroll.
async function scenarioShell(browser) {
  let down = false;
  const alertsLeft = [{ id: 1, priority: 'High', title: 'A', reason: 'r', resource_type: 'Water', timestamp: NOW },
                      { id: 2, priority: 'Low', title: 'B', reason: 'r', resource_type: 'Energy', timestamp: NOW }];
  const api = { ...KPI_API, '/api/v1/alerts': () => alertsLeft,
    '/api/v1/stream': () => (down ? { status: 'active' } : KPI_API['/api/v1/stream']()) };  // no metrics -> the poll fails
  const { page, context } = await newPage(browser, { api, viewport: { width: 375, height: 812 } });
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  check(await page.evaluate(() => activePageId()) === 'overview', 'first visit must open the Overview');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#regionTableBody tr')].map(r => r.textContent));
  // latest values (i = 4): water 48 (+5 in B), energy 56; region A has two energy warnings, C one critical water reading
  check(JSON.stringify(rows) === JSON.stringify(['A48%56%2 of 10', 'B53%56%0 of 10', 'C48%56%1 of 10']), `region table is wrong: ${JSON.stringify(rows)}`);
  for (const id of ['water', 'electricity', 'waste', 'sustainability', 'alerts', 'overview']) {
    await page.click(`[data-page="${id}"]`);
    const s = await page.evaluate(() => ({ page: activePageId(), title: document.getElementById('page-title').textContent,
      current: document.querySelector('[aria-current]').dataset.page, label: document.querySelector('.nav-item.active span').textContent,
      overflow: document.documentElement.scrollWidth - window.innerWidth }));
    check(s.page === id && s.current === id && s.title === s.label, `navigation to ${id} is wrong: ${JSON.stringify(s)}`);
    check(s.overflow <= 0, `${id} scrolls sideways on a phone by ${s.overflow}px`);
  }
  check(/^Live, updated/.test(await page.textContent('#status-text')), 'status should say Live while polling works');
  down = true;
  await page.waitForTimeout(2300);
  check(/Connection lost/.test(await page.textContent('#status-text')), 'status must say the connection is lost when polling fails');

  await page.click('[data-page="alerts"]');
  await page.focus('#alerts-container button');
  await page.waitForTimeout(2300);
  check(await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Resolve: A', 'polling must not steal focus from the Resolve button');
  alertsLeft.shift();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Resolve: B', 'after resolving, focus must move to the next alert');
  await context.close();
}

async function scenarioEmptyStates(browser) {
  const { page, context } = await newPage(browser, { api: { ...XSS_API, '/api/v1/logistics': () => EMPTY_LOGISTICS, '/api/v1/stream': () => ({ status: 'active', summary: {}, live_alerts: [], metrics: [] }),
    '/api/v1/cognitive/recommendations': () => [], '/api/v1/alerts': () => [] } });
  await page.goto(base() + '/', { waitUntil: 'load' });
  await page.waitForTimeout(3000);
  const s = await page.evaluate(() => ({
    fleet: document.getElementById('logisticsTableBody').textContent.trim(),
    kpis: Object.fromEntries(['kpi-route-efficiency', 'kpi-route-ai-cost', 'kpi-resources', 'kpi-health', 'kpi-latency'].map(id => [id, document.getElementById(id).textContent.trim()])),
    unavailable: ['kpi-route-efficiency', 'kpi-resources', 'kpi-health'].every(id => document.getElementById(id).classList.contains('is-unavailable')),
    recs: document.getElementById('recommendations-container').textContent.trim(),
    alerts: document.getElementById('alerts-container').textContent.trim(),
    anomalies: document.getElementById('metricsTableBody').textContent.trim(),
    features: document.getElementById('ai-features-list').textContent.trim(),
    badgeHidden: document.getElementById('alert-count').style.display === 'none',
  }));
  check(/No bins registered yet/.test(s.fleet), `empty fleet table needs an empty state, got "${s.fleet}"`);
  check(s.kpis['kpi-route-efficiency'] === 'No data yet' && s.kpis['kpi-resources'] === 'No bins yet', `fleet KPIs should say why they are empty: ${JSON.stringify(s.kpis)}`);
  check(s.kpis['kpi-health'] === 'No water data' && s.kpis['kpi-latency'] === 'No energy data', `health cards need a no-data state: ${JSON.stringify(s.kpis)}`);
  check(s.unavailable, 'no-data KPIs must use the muted "unavailable" style');
  check(/No recommendations yet/.test(s.recs), 'recommendations empty state missing');
  check(/No active alerts/.test(s.alerts) && s.badgeHidden, 'alert center empty state / hidden badge missing');
  check(/No active anomalies/.test(s.anomalies), 'anomalies empty state missing');
  check(/Features appear after a scan/.test(s.features), 'scan pane needs a placeholder for key features');
  check(!Object.values(s.kpis).some(t => /^--/.test(t)), `no KPI may be left as a bare "--": ${JSON.stringify(s.kpis)}`);
  await context.close();
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  let contrast = {};
  try {
    await scenarioXss(browser);
    await scenarioKpisAndCharts(browser);
    contrast = await scenarioThemes(browser);
    await scenarioCameraEmptyStates(browser);
    await scenarioScanFlow(browser);
    await scenarioEmptyStates(browser);
    await scenarioShell(browser);
  } finally {
    await browser.close(); server.close();
  }
  if (external.size) fail(`unexpected external requests: ${[...external].join(', ')}`);
  if (process.env.SHOW_CONTRAST) console.log(JSON.stringify(contrast, null, 1));
  if (failures.length) { console.log('FRONTEND CHECK FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log(`FRONTEND CHECK PASSED (${passedChecks} assertions): XSS payloads inert; contract fields rendered; light default, saved theme restored, charts themed, contrast >= AA; ` +
    'KPIs formatted and deterministic; chart labels unique; camera failures handled; empty states present; no unexpected external requests.');
})().catch(e => { console.error(e); process.exit(2); });
