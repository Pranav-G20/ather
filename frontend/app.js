/**
 * AI Resource Intelligence platform - Executive Dashboard
 * Core Frontend Logic: SPA Routing, Theme Management, and Auto-Wired Telemetry
 */

// --- Global Error Handler (to catch crashes) ---
window.onerror = function (msg, url, lineNo, columnNo, error) {
    if (url && url.includes('chrome-extension')) return; // Ignore extension noise
    console.error("APP CRASH:", msg, "at", url, ":", lineNo);
    setStatus('down', 'Script error');
    return false;
};

console.log("App.js version 12-C Loading [" + new Date().toLocaleTimeString() + "]");

const CONFIG = {
    BASE_URL: 'http://localhost:8000'
};

// --- Safe DOM helpers ---
// API-provided strings must never be parsed as HTML. Build nodes with these helpers
// (createElement + textContent); only static, trusted markup may be passed as `style`/`class`.
function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'style') node.style.cssText = value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
}

// Numbers from the API go into inline styles / handlers, so coerce them.
function safeNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

// --- Formatting: one policy for every number shown in the UI (en-US, display only) ---
//   health / utilization %  -> 0 decimals      confidence / efficiency / peer % -> 1 decimal
//   kg, kWh                 -> 1 decimals      kW                              -> 2 decimals
//   currency                -> $ with 2 decimals and thousands separators
const NUMBER_FORMATS = {};
function formatNumber(value, digits = 0) {
    const n = Number(value);
    if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '--';
    if (!NUMBER_FORMATS[digits]) {
        NUMBER_FORMATS[digits] = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return NUMBER_FORMATS[digits].format(n);
}
const formatPercent = (value, digits = 0) => `${formatNumber(value, digits)}%`;
const formatKg = value => `${formatNumber(value, 1)} kg`;
const formatKwh = value => `${formatNumber(value, 1)} kWh`;
const formatKw = value => `${formatNumber(value, 2)} kW`;
const formatCurrency = value => (value !== null && value !== '' && Number.isFinite(Number(value))) ? `$${formatNumber(value, 2)}` : '--';

// The API sends naive UTC timestamps ("2026-12-08T16:41:08.378289"); without a zone suffix the
// browser would read them as local time and every clock label would be off by the UTC offset.
function parseApiDate(value) {
    const text = String(value);
    return new Date(/T/.test(text) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text + 'Z' : text);
}

function formatClock(value) {
    const date = parseApiDate(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(11, 19);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Wrap an async poller so a slow response is never overlapped by the next tick.
function singleFlight(fn) {
    let running = false;
    return async (...args) => {
        if (running) return undefined;
        running = true;
        try { return await fn(...args); } finally { running = false; }
    };
}

// Set a KPI. `unavailable` renders the muted "Not measured / No data" style, never a number look-alike.
function setKpi(id, text, { unavailable = false } = {}) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-unavailable', unavailable);
}

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

// state: 'live' | 'down' | 'pending' (colours live in style.css)
function setStatus(state, text) {
    const status = document.getElementById('status');
    if (status) status.dataset.state = state;
    setText('status-text', text);
}

// Lists are polled every 2 s. Rebuilding an unchanged list would drop keyboard focus and scroll position.
const renderedData = {};
function alreadyRendered(key, data) {
    const signature = JSON.stringify(data);
    if (renderedData[key] === signature) return true;
    renderedData[key] = signature;
    return false;
}

function activePageId() {
    const active = document.querySelector('.page-view.active');
    return active ? active.id : null;
}

// localStorage can throw (blocked cookies, private mode); the dashboard must keep working without it.
function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* the preference just is not persisted */ }
}

// A metric counts as an anomaly only when flagged warning/critical; any other status
// ('optimal', or legacy 'stable') is healthy.
const ANOMALY_STATUSES = ['warning', 'critical'];

// --- 1. View Management (SPA) ---
const PAGE_HEADERS = {
    overview: ['Overview', 'Water, energy and waste across all regions.'],
    water: ['Water', 'Utilization, likely leaks and ways to save.'],
    electricity: ['Energy', 'Utilization and power drawn by idle devices.'],
    waste: ['Waste', 'Sort an item with the camera and check bin levels.'],
    sustainability: ['Impact', 'What wasted energy and water cost, in money and carbon.'],
    alerts: ['Alerts', 'Resolve what needs attention, most urgent first.']
};

function showPage(requestedId) {
    const pageId = PAGE_HEADERS[requestedId] ? requestedId : 'overview';  // e.g. a stale saved page

    document.querySelectorAll('.page-view').forEach(p => p.classList.toggle('active', p.id === pageId));
    document.querySelectorAll('.nav-item[data-page]').forEach(n => {
        const current = n.dataset.page === pageId;
        n.classList.toggle('active', current);
        if (current) n.setAttribute('aria-current', 'page');
        else n.removeAttribute('aria-current');
    });
    storageSet('lastPage', pageId);

    setText('page-title', PAGE_HEADERS[pageId][0]);
    setText('page-subtitle', PAGE_HEADERS[pageId][1]);

    // Camera only runs while the Waste page is open (privacy: no stray camera light).
    if (pageId === 'waste') {
        const video = document.getElementById('webcam-video');
        if (video) initCamera(video);
    } else {
        stopCamera();
    }

    // Page-specific insights refresh immediately instead of waiting for the next poll tick.
    if (pageId === 'water' && pollers.water) pollers.water();
    if (pageId === 'electricity' && pollers.energy) pollers.energy();

    // Desktop scrolls the content pane, phones scroll the window.
    document.querySelector('.main-content').scrollTop = 0;
    window.scrollTo(0, 0);
}

// --- 0. Global State & Initialization ---
const root = document.documentElement;
const themeBtn = document.getElementById('theme-btn');
let sustainabilityChartInstance = null;
let waterChartInstance = null;
let electricityChartInstance = null;
let latencyChartInstance = null;
const pollers = {};  // single-flight pollers, created once the DOM is ready

const CHART_HISTORY_LIMIT = 20;  // distinct timestamps shown per time-series chart

// --- Theme: light by default, the saved choice is restored on load ---
const THEME_KEY = 'theme';

function readSavedTheme() {
    const saved = storageGet(THEME_KEY);
    return saved === 'dark' || saved === 'light' ? saved : 'light';
}

function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    // The button names the theme it switches TO.
    const icon = themeBtn ? themeBtn.querySelector('i') : null;
    const text = document.getElementById('theme-text');
    if (icon) icon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
    if (text) text.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    updateChartThemes();  // charts and Chart.js defaults always follow the active theme
}

function toggleTheme() {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storageSet(THEME_KEY, next);
}

applyTheme(readSavedTheme());
if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

// Chart colours come from the CSS variables, so charts and page always share one palette.
function getThemeColors() {
    const css = getComputedStyle(root);
    const v = name => css.getPropertyValue(name).trim();
    return {
        text: v('--text-primary'),
        text_secondary: v('--text-secondary'),
        accent_blue: v('--accent-blue'),
        accent_green: v('--accent-green'),
        accent_amber: v('--accent-amber'),
        red: v('--accent-red'),
        green: v('--accent-green'),
        grid: v('--chart-grid')
    };
}

function withAlpha(color, alpha) {
    const hex = /^#([0-9a-f]{6})$/i.exec(color);
    if (!hex) return color;
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function baseScales(colors, { percent = false, yFormatter = null } = {}) {
    const yTicks = { color: colors.text_secondary, font: { size: 12 }, precision: 0, maxTicksLimit: 6 };
    if (percent) yTicks.callback = value => `${value}%`;
    else if (yFormatter) yTicks.callback = yFormatter;
    return {
        y: {
            beginAtZero: true,
            ...(percent ? { suggestedMax: 100 } : {}),
            grid: { color: colors.grid },
            border: { display: false },
            ticks: yTicks
        },
        x: {
            grid: { display: false },
            ticks: { color: colors.text_secondary, font: { size: 12 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 }
        }
    };
}

function applyChartTheme(chart, colors) {
    ['x', 'y'].forEach(axis => {
        const scale = chart.options.scales[axis];
        if (scale.grid && scale.grid.display !== false) scale.grid.color = colors.grid;
        scale.ticks.color = colors.text_secondary;
    });
    const legend = chart.options.plugins.legend;
    if (legend && legend.labels) legend.labels.color = colors.text;
    if (chart.$applyTheme) chart.$applyTheme(chart, colors);  // dataset colours (set per chart below)
}

function updateChartThemes() {
    if (typeof Chart === 'undefined') return;
    const colors = getThemeColors();
    Chart.defaults.color = colors.text;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    [sustainabilityChartInstance, waterChartInstance, electricityChartInstance, latencyChartInstance].forEach(chart => {
        if (!chart) return;
        applyChartTheme(chart, colors);
        chart.update('none');
    });
}

// --- 3. Illustrative simulations (canvas animations, not video or live feeds) ---
function initVideoDemos() {
    const demos = [
        { id: 'leakage-demo-canvas', color: '#6db6e6', label: 'Leak detected' },
        { id: 'phantom-demo-canvas', color: '#e4ae58', label: 'Phantom load' }
    ];

    demos.forEach(demo => {
        const canvas = document.getElementById(demo.id);
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const container = canvas.closest('.video-container');
        if (!container) return;

        let frame = 0;
        function draw() {
            if (!container.classList.contains('playing')) return;
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            // Draw dummy wave/pulse
            ctx.beginPath();
            ctx.moveTo(0, canvas.height / 2);
            for (let i = 0; i < canvas.width; i++) {
                ctx.lineTo(i, canvas.height / 2 + Math.sin(i * 0.05 + frame * 0.1) * 20);
            }
            ctx.strokeStyle = demo.color;
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = '#e8f5e9';
            ctx.font = '13px "Instrument Sans", sans-serif';
            ctx.fillText(`Illustrative simulation: ${demo.label}`, 20, 30);

            frame++;
            requestAnimationFrame(draw);
        }

        function toggle() {
            container.classList.toggle('playing');
            if (container.classList.contains('playing')) {
                canvas.width = container.clientWidth;
                canvas.height = container.clientHeight;
                draw();
            }
        }

        container.addEventListener('click', toggle);
        container.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                toggle();
            }
        });
    });
}

// --- 4. Data Fetching & UI Updates ---
const isWater = m => m.resource_type === 'water_usage';
const isEnergy = m => m.resource_type === 'energy';

// Share of readings that are not flagged warning/critical (0-100); null when there are none.
function healthyShare(rows) {
    if (!rows.length) return null;
    const healthy = rows.filter(m => !ANOMALY_STATUSES.includes(m.health_status)).length;
    return (healthy / rows.length) * 100;
}

// Chart series: one point per distinct timestamp (average across regions), oldest first.
// Every region is sampled at the same instant, so plotting raw rows would draw several
// unrelated values under one label; grouping keeps labels unique and meaningful.
function aggregateByTimestamp(metrics, limit = CHART_HISTORY_LIMIT) {
    const buckets = new Map();
    metrics.forEach(m => {
        const key = String(m.timestamp).slice(0, 19);  // second resolution
        const bucket = buckets.get(key) || { sum: 0, count: 0, timestamp: m.timestamp };
        bucket.sum += safeNumber(m.utilization_percentage);
        bucket.count += 1;
        buckets.set(key, bucket);
    });
    const entries = [...buckets.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .slice(-limit);
    const ordered = entries.map(([, bucket]) => bucket);
    return {
        keys: entries.map(([key]) => key),
        labels: ordered.map(b => formatClock(b.timestamp)),
        values: ordered.map(b => b.sum / b.count)
    };
}

// Series values lined up with another series' timestamps; null (a gap) where there is no reading.
function alignTo(keys, series) {
    const byKey = new Map(series.keys.map((key, i) => [key, series.values[i]]));
    return keys.map(key => (byKey.has(key) ? byKey.get(key) : null));
}

const isFlagged = m => ANOMALY_STATUSES.includes(m.health_status);

function describeFlagged(rows) {
    const flagged = rows.filter(isFlagged).length;
    return flagged === 0 ? `None of ${rows.length} recent readings flagged` : `${flagged} of ${rows.length} recent readings flagged`;
}

// Fill width is clamped to the track; the number always shows the real value.
function meter(value, className) {
    const width = Math.min(100, Math.max(0, safeNumber(value)));
    return h('div', { class: 'meter' },
        h('b', {}, formatPercent(value)),
        h('span', { class: 'meter-track' }, h('span', { class: `meter-fill ${className}`, style: `width: ${width}%;` })));
}

function renderRegions(metrics) {
    const tbody = document.getElementById('regionTableBody');
    if (!tbody || alreadyRendered('regions', metrics)) return;
    const regions = new Map();
    metrics.filter(m => isWater(m) || isEnergy(m)).forEach(m => {  // newest first, so the first hit is the latest
        const name = String(m.region);
        const row = regions.get(name) || { flagged: 0, total: 0 };
        const type = isWater(m) ? 'water' : 'energy';
        if (!row[type]) row[type] = m;
        row.total += 1;
        if (isFlagged(m)) row.flagged += 1;
        regions.set(name, row);
    });
    if (regions.size === 0) {
        tbody.replaceChildren(h('tr', { class: 'table-empty' }, h('td', { colspan: '4' }, 'No readings yet. Run the simulation to add some.')));
        return;
    }
    const cell = (m, type) => h('td', {}, m
        ? meter(m.utilization_percentage, isFlagged(m) ? 'meter-flagged' : `meter-${type}`)
        : h('span', { class: 'text-secondary' }, 'No reading'));
    tbody.replaceChildren(...[...regions.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, row]) =>
        h('tr', {},
            h('th', { scope: 'row' }, name),
            cell(row.water, 'water'),
            cell(row.energy, 'energy'),
            h('td', { class: row.flagged ? 'num text-red' : 'num' }, `${row.flagged} of ${row.total}`))));
}

async function fetchStreamAndUpdateDashboard() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/stream`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.status !== "active") return;

        const metrics = data.metrics;
        const waterRows = metrics.filter(isWater);
        const energyRows = metrics.filter(isEnergy);

        setStatus('live', `Live, updated ${new Date().toLocaleTimeString()}`);

        renderAnomaliesTable(metrics.filter(isFlagged));
        renderRegions(metrics);
        updateLatencyChart(metrics);
        updateWaterChart(waterRows);
        updateElectricityChart(energyRows);

        // Overview: each health card only counts its own resource type.
        const waterHealth = healthyShare(waterRows);
        if (waterHealth === null) setKpi('kpi-health', 'No water data', { unavailable: true });
        else setKpi('kpi-health', formatPercent(waterHealth));
        setText('kpi-health-note', waterRows.length ? describeFlagged(waterRows) : 'Waiting for readings');

        const energyHealth = healthyShare(energyRows);
        if (energyHealth === null) setKpi('kpi-latency', 'No energy data', { unavailable: true });
        else setKpi('kpi-latency', formatPercent(energyHealth));
        setText('kpi-latency-note', energyRows.length ? describeFlagged(energyRows) : 'Waiting for readings');

        // Water page: utilization of the most recent timestamp, averaged across regions.
        const waterSeries = aggregateByTimestamp(waterRows);
        if (waterSeries.values.length === 0) setKpi('kpi-water-avg', 'No water data', { unavailable: true });
        else setKpi('kpi-water-avg', formatPercent(waterSeries.values[waterSeries.values.length - 1]));
    } catch (e) {
        console.error("Stream fetch failed", e);
        setStatus('down', 'Connection lost, retrying');
    }
}

// Leak Confidence: the water model's own confidence for recently flagged anomalies.
async function fetchWaterInsights() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/water/analytics`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const flagged = Number(data.recent_anomalies_detected) || 0;
        const scores = (Array.isArray(data.alerts_with_explainability) ? data.alerts_with_explainability : [])
            .map(a => Number(a.ml_confidence_score))
            .filter(Number.isFinite);

        if (flagged === 0) {
            setKpi('kpi-water-conf', 'No leaks detected', { unavailable: true });
            setText('kpi-water-conf-note', `${formatNumber(data.total_readings)} recent readings checked`);
        } else if (scores.length === 0) {
            setKpi('kpi-water-conf', 'Not reported', { unavailable: true });
            setText('kpi-water-conf-note', `${formatNumber(flagged)} anomalies flagged without a confidence score`);
        } else {
            setKpi('kpi-water-conf', formatPercent(Math.max(...scores) * 100));
            setText('kpi-water-conf-note', `Highest confidence among ${formatNumber(flagged)} recent anomal${flagged === 1 ? 'y' : 'ies'}`);
        }
    } catch (e) { console.error("Water insights fetch failed", e); }
}

// Phantom waste: quantified by the phantom load detector over the latest device readings.
async function fetchEnergyInsights() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/electricity/disaggregation`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const waste = Number(data.total_quantified_waste_kwh);
        if (!Number.isFinite(waste)) {
            setKpi('kpi-elec-phantom', 'Not reported', { unavailable: true });
            return;
        }
        setKpi('kpi-elec-phantom', formatKwh(waste));
        setText('kpi-elec-phantom-note', `Across the latest ${formatNumber(data.total_readings)} device readings`);
    } catch (e) { console.error("Energy insights fetch failed", e); }
}

function renderFleetEmpty() {
    const tbody = document.getElementById('logisticsTableBody');
    if (!tbody || alreadyRendered('bins', [])) return;
    setText('kpi-resources-note', 'Scan waste to register a bin');
    tbody.replaceChildren(
        h('tr', { class: 'table-empty' },
            h('td', { colspan: '4' }, 'No bins registered yet. Run a waste scan or reset the demo to add bins.')));
}

async function fetchLogisticsAndUpdate() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/logistics`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        if (data.status === "waiting_for_camera_data" || !data.route_optimization || !Array.isArray(data.active_bins)) {
            setKpi('kpi-route-efficiency', 'No data yet', { unavailable: true });
            setKpi('kpi-route-ai-cost', 'No data yet', { unavailable: true });
            setKpi('kpi-resources', 'No bins yet', { unavailable: true });
            renderFleetEmpty();
            return;
        }

        const before = data.route_optimization.before_ai || {};
        const after = data.route_optimization.after_ai || {};
        setKpi('kpi-route-efficiency', formatPercent(after.efficiency_gain_pct, 1));
        // "Fuel Saved" is the static-route cost minus the AI-route cost.
        const saved = Number(before.fuel_cost) - Number(after.fuel_cost);
        if (Number.isFinite(saved)) setKpi('kpi-route-ai-cost', formatCurrency(saved));
        else setKpi('kpi-route-ai-cost', 'Not reported', { unavailable: true });

        const bins = data.active_bins;
        if (bins.length === 0) {
            setKpi('kpi-resources', 'No bins yet', { unavailable: true });
            renderFleetEmpty();
            return;
        }
        const averageFill = bins.reduce((sum, bin) => sum + safeNumber(bin.fill_level), 0) / bins.length;
        setKpi('kpi-resources', formatPercent(averageFill));

        const pickups = bins.filter(bin => bin.requires_pickup).length;
        setText('kpi-resources-note', `${bins.length} bin${bins.length === 1 ? '' : 's'}, ${pickups} need${pickups === 1 ? 's' : ''} pickup`);

        if (alreadyRendered('bins', bins)) return;
        const tbody = document.getElementById('logisticsTableBody');
        tbody.replaceChildren();
        bins.forEach(bin => {
            const fill = safeNumber(bin.fill_level);
            const tr = h('tr', {},
                h('th', { scope: 'row' }, String(bin.region)),
                h('td', {}, String(bin.category)),
                h('td', {}, meter(fill, fill > 80 ? 'meter-flagged' : '')),
                h('td', {}, bin.requires_pickup
                    ? h('span', { class: 'state text-red' }, 'Needs pickup')
                    : h('span', { class: 'state text-green' }, 'OK')));
            tbody.appendChild(tr);
        });
    } catch (e) { console.error("Logistics fetch failed", e); }
}

async function fetchSustainabilityAndUpdate() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/sustainability`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        setKpi('kpi-sus-score', formatNumber(data.sustainability_score));
        setKpi('kpi-sus-carbon', formatKg(data.carbon_footprint_kg_co2));
        setKpi('kpi-sus-finance', formatCurrency(data.financial_loss_usd));
        setKpi('kpi-sus-wasted', formatKwh(data.energy_wasted_kwh));

        updateSustainabilityChart(data.visual_kpi_trend);
    } catch (e) { console.error("Sustainability fetch failed", e); }
}

// Contract: GET /api/v1/cognitive/recommendations ->
//   [{id, timestamp, nudge_category, content, peer_benchmark_comparison, user_response}]
// peer_benchmark_comparison is a signed % versus anonymous peers (may be null).
function describePeerComparison(value) {
    if (value === null || value === undefined) return 'No peer benchmark available';
    const pct = safeNumber(value);
    if (pct === 0) return 'On par with similar households';
    return `${Math.abs(pct).toFixed(1)}% ${pct > 0 ? 'above' : 'below'} similar households`;
}

async function fetchRecommendations() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/cognitive/recommendations`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const container = document.getElementById('recommendations-container');
        if (!container || !Array.isArray(data)) return;

        if (alreadyRendered('recommendations', data)) return;
        if (data.length === 0) {
            container.replaceChildren(h('p', { class: 'row row-note' }, 'No recommendations yet.'));
            return;
        }

        container.replaceChildren(...data.map(rec =>
            h('div', { class: 'glass-card' },
                h('p', { class: 'row-title' }, String(rec.content)),
                h('p', { class: 'row-note' },
                    `${String(rec.nudge_category)}, ${describePeerComparison(rec.peer_benchmark_comparison)}`))));
    } catch (e) { console.error("Recommendations fetch failed", e); }
}

// --- 5. Chart Renderers ---
// Colours follow the active theme: charts read the same CSS variables as the page, and
// `$applyTheme` re-colours each chart's datasets when the theme is toggled.
function updateWaterChart(data) {
    const canvas = document.getElementById('waterChart');
    if (!canvas) return;
    const series = aggregateByTimestamp(data);

    if (waterChartInstance) {
        waterChartInstance.data.labels = series.labels;
        waterChartInstance.data.datasets[0].data = series.values;
        waterChartInstance.update('none');
        return;
    }

    const colors = getThemeColors();
    waterChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: series.labels,
            datasets: [{
                label: 'Average water utilization (%)',
                data: series.values,
                borderColor: colors.accent_blue,
                backgroundColor: withAlpha(colors.accent_blue, 0.12),
                fill: true,
                tension: 0.35,
                pointRadius: 0,
                pointHitRadius: 12,
                pointHoverRadius: 5,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            scales: baseScales(colors, { percent: true }),
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => `${formatNumber(ctx.parsed.y, 1)}% average utilization` } }
            }
        }
    });
    waterChartInstance.$applyTheme = (chart, c) => {
        const ds = chart.data.datasets[0];
        ds.borderColor = c.accent_blue;
        ds.backgroundColor = withAlpha(c.accent_blue, 0.12);
    };
}

function updateElectricityChart(data) {
    const canvas = document.getElementById('electricityChart');
    if (!canvas) return;
    const series = aggregateByTimestamp(data);

    if (electricityChartInstance) {
        electricityChartInstance.data.labels = series.labels;
        electricityChartInstance.data.datasets[0].data = series.values;
        electricityChartInstance.update('none');
        return;
    }

    const colors = getThemeColors();
    electricityChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: series.labels,
            datasets: [{
                label: 'Average energy utilization (%)',
                data: series.values,
                backgroundColor: colors.accent_amber,
                borderRadius: 4,
                maxBarThickness: 36
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            scales: baseScales(colors, { percent: true }),
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => `${formatNumber(ctx.parsed.y, 1)}% average utilization` } }
            }
        }
    });
    electricityChartInstance.$applyTheme = (chart, c) => {
        chart.data.datasets[0].backgroundColor = c.accent_amber;
    };
}

function updateLatencyChart(metrics) {
    const canvas = document.getElementById('latencyChart');
    if (!canvas) return;
    const { keys, labels } = aggregateByTimestamp(metrics);
    const water = alignTo(keys, aggregateByTimestamp(metrics.filter(isWater)));
    const energy = alignTo(keys, aggregateByTimestamp(metrics.filter(isEnergy)));

    if (latencyChartInstance) {
        latencyChartInstance.data.labels = labels;
        latencyChartInstance.data.datasets[0].data = water;
        latencyChartInstance.data.datasets[1].data = energy;
        latencyChartInstance.update('none');
        return;
    }

    const colors = getThemeColors();
    const line = (label, data, color) => ({
        label, data, borderColor: color, backgroundColor: color,
        tension: 0.35, pointRadius: 0, pointHitRadius: 12, pointHoverRadius: 5, borderWidth: 2
    });
    latencyChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels, datasets: [line('Water', water, colors.accent_blue), line('Energy', energy, colors.accent_amber)] },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: baseScales(colors, { percent: true }),
            plugins: {
                legend: { position: 'bottom', labels: { color: colors.text, usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 20, font: { size: 13 } } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatNumber(ctx.parsed.y, 1)}% average utilization` } }
            }
        }
    });
    latencyChartInstance.$applyTheme = (chart, c) => {
        [c.accent_blue, c.accent_amber].forEach((color, i) => {
            chart.data.datasets[i].borderColor = color;
            chart.data.datasets[i].backgroundColor = color;
        });
    };
}

function updateSustainabilityChart(trendData) {
    const canvas = document.getElementById('sustainabilityChart');
    if (!canvas || !trendData) return;

    if (sustainabilityChartInstance) {
        sustainabilityChartInstance.data.labels = trendData.labels;
        sustainabilityChartInstance.data.datasets[0].data = trendData.before_ai_kwh;
        sustainabilityChartInstance.data.datasets[1].data = trendData.after_ai_kwh;
        sustainabilityChartInstance.update();
        return;
    }

    const colors = getThemeColors();
    sustainabilityChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: trendData.labels,
            datasets: [
                {
                    label: 'Without AI (kWh)',
                    data: trendData.before_ai_kwh,
                    borderColor: colors.red,
                    backgroundColor: withAlpha(colors.red, 0.12),
                    borderDash: [6, 4],
                    borderWidth: 2,
                    pointRadius: 3,
                    tension: 0.4
                },
                {
                    label: 'With AI (kWh)',
                    data: trendData.after_ai_kwh,
                    borderColor: colors.green,
                    backgroundColor: withAlpha(colors.green, 0.12),
                    borderWidth: 2,
                    pointRadius: 3,
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: baseScales(colors, { yFormatter: value => formatNumber(value) }),
            plugins: {
                legend: { position: 'bottom', labels: { color: colors.text, usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 20, font: { size: 13 } } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label.replace(' (kWh)', '')}: ${formatNumber(ctx.parsed.y, 1)} kWh` } }
            }
        }
    });
    sustainabilityChartInstance.$applyTheme = (chart, c) => {
        chart.data.datasets[0].borderColor = c.red;
        chart.data.datasets[0].backgroundColor = withAlpha(c.red, 0.12);
        chart.data.datasets[1].borderColor = c.green;
        chart.data.datasets[1].backgroundColor = withAlpha(c.green, 0.12);
    };
}

const RESOURCE_NAMES = { water_usage: 'Water', energy: 'Energy' };
const resourceName = type => (Object.hasOwn(RESOURCE_NAMES, type) ? RESOURCE_NAMES[type] : String(type));

function renderAnomaliesTable(anomalies) {
    if (alreadyRendered('anomalies', anomalies)) return;
    const container = document.getElementById('metricsTableBody');

    if (anomalies.length === 0) {
        container.replaceChildren(h('p', { class: 'row row-note' }, 'No active anomalies detected.'));
        return;
    }

    container.replaceChildren(...anomalies.map(a => {
        const critical = a.health_status === 'critical';
        return h('div', { class: 'row' },
            h('div', { class: 'row-line' },
                h('span', { class: 'row-title' }, `${resourceName(a.resource_type)}, ${a.region}`),
                h('span', { class: `state ${critical ? 'text-red' : 'text-amber'}` }, critical ? 'Critical' : 'Warning')),
            h('p', { class: 'row-note' }, `${formatPercent(a.utilization_percentage)} utilization at ${formatClock(a.timestamp)}`));
    }));
}

// --- 6. Vision API Integration ---
let cameraStream = null;
let cameraStarting = false;

const CAMERA_MESSAGES = {
    unsupported: ['Camera not available', 'This browser cannot reach a camera here. Camera access needs a modern browser on HTTPS or localhost.'],
    denied: ['Camera access blocked', 'Allow camera permission for this site in your browser settings, then reopen this page.'],
    missing: ['No camera found', 'Connect a camera to use live waste scanning.'],
    busy: ['Camera is in use', 'Close other apps that are using the camera, then reopen this page.'],
    unknown: ['Camera unavailable', 'The camera could not be started.']
};

function classifyCameraError(err) {
    const name = err && err.name;
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'missing';
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
    return 'unknown';
}

function setScanEnabled(enabled, reason = '') {
    const btn = document.getElementById('scan-waste-btn');
    if (!btn) return;
    btn.disabled = !enabled;
    btn.title = enabled ? '' : reason;
}

function showCameraEmpty(kind) {
    const [title, hint] = CAMERA_MESSAGES[kind] || CAMERA_MESSAGES.unknown;
    const video = document.getElementById('webcam-video');
    if (video) video.style.display = 'none';
    setText('camera-empty-title', title);
    setText('camera-empty-hint', hint);
    const empty = document.getElementById('camera-empty-state');
    if (empty) empty.hidden = false;
    setScanEnabled(false, title);
}

function stopCamera() {
    if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    const video = document.getElementById('webcam-video');
    if (video) video.srcObject = null;
    setScanEnabled(false, 'Waiting for the camera');
}

async function initCamera(video) {
    if (cameraStarting) return;
    if (cameraStream && cameraStream.active) return;  // already running

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showCameraEmpty('unsupported');
        return;
    }

    cameraStarting = true;
    // Robust constraints - prioritize connection over quality if needed
    const constraints = [
        { video: { width: { ideal: 640 }, height: { ideal: 480 } } },
        { video: true }  // absolute fallback
    ];

    let lastError = null;
    try {
        for (const config of constraints) {
            try {
                cameraStream = await navigator.mediaDevices.getUserMedia(config);
                if (activePageId() !== 'waste') {  // the user already left this page
                    stopCamera();
                    return;
                }
                video.srcObject = cameraStream;
                video.onloadedmetadata = () => video.play().catch(e => console.warn("Auto-play blocked:", e));
                video.style.display = 'block';
                const empty = document.getElementById('camera-empty-state');
                if (empty) empty.hidden = true;
                setScanEnabled(true);
                return;
            } catch (err) {
                lastError = err;
                console.warn(`Camera attempt with ${JSON.stringify(config)} failed:`, err);
                if (classifyCameraError(err) === 'denied') break;  // retrying will not help
            }
        }
        showCameraEmpty(classifyCameraError(lastError));
    } finally {
        cameraStarting = false;
    }
}

// Event listeners moved inside DOMContentLoaded to ensure elements exist

// --- 7. Alert & Reward Engine Integration ---
// Contract: GET /api/v1/alerts -> [{id, timestamp, resource_type, priority, title, reason, ...}]
// (already ordered High > Medium > Low, newest first, unresolved only).
async function fetchAlerts() {
    try {
        const response = await fetch(`${CONFIG.BASE_URL}/api/v1/alerts`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const alerts = await response.json();
        if (!Array.isArray(alerts)) return;
        updateAlertBadge(alerts.length);
        renderAlerts(alerts);
    } catch (err) {
        console.warn("Could not fetch alerts:", err);
    }
}

function updateAlertBadge(count) {
    const badge = document.getElementById('alert-count');
    if (!badge) return;
    badge.textContent = String(count);
    badge.style.display = count > 0 ? '' : 'none';
}

function renderAlerts(alerts) {
    const container = document.getElementById('alerts-container');
    if (!container) return;

    if (alreadyRendered('alerts', alerts)) return;

    if (alerts.length === 0) {
        container.replaceChildren(h('p', { class: 'row row-note' }, 'No active alerts. Flagged readings are listed on the Overview page.'));
        return;
    }

    const priorityClass = { High: 'text-red', Medium: 'text-amber' };
    container.replaceChildren(...alerts.map(alert => {
        const alertId = safeNumber(alert.id);
        return h('div', { class: 'row alert-row' },
            h('div', {},
                h('div', { class: 'alert-meta' },
                    h('span', { class: `badge ${priorityClass[alert.priority] || 'text-blue'}` }, String(alert.priority)),
                    h('span', {}, `${alert.resource_type}, ${parseApiDate(alert.timestamp).toLocaleTimeString()}`)),
                h('p', { class: 'row-title' }, String(alert.title)),
                h('p', { class: 'row-note' }, String(alert.reason))),
            h('button', { type: 'button', class: 'btn', 'aria-label': `Resolve: ${alert.title}`, onclick: () => resolveAlert(alertId) }, 'Resolve'));
    }));
}

async function resolveAlert(alertId) {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/alerts/${alertId}/resolve`, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            fetchRewards();
            await fetchAlerts();
            // The pressed button is gone: move focus to the next alert, or the title when none are left.
            if (activePageId() === 'alerts') {
                (document.querySelector('#alerts-container button') || document.getElementById('page-title')).focus();
            }
        }
    } catch (e) { console.error("Resolve failed", e); }
}

async function fetchRewards() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/alerts/rewards`);
        const rewards = await res.json();

        const total = rewards.reduce((acc, r) => acc + r.points_awarded, 0);
        document.getElementById('total-points').textContent = total + ' pts';

        renderRewards(rewards);
    } catch (e) { console.error("Rewards fetch failed", e); }
}

function renderRewards(rewards) {
    const container = document.getElementById('rewards-container');
    if (!container) return;

    if (alreadyRendered('rewards', rewards)) return;
    if (rewards.length === 0) {
        container.replaceChildren(h('p', { class: 'row row-note' }, 'No rewards yet. Resolve an alert to earn points.'));
        return;
    }

    container.replaceChildren(...rewards.map(r =>
        h('div', { class: 'row' },
            h('div', { class: 'row-line' },
                h('span', { class: 'row-title' }, String(r.action_description)),
                h('span', { class: 'state text-green' }, `+${r.points_awarded}`)),
            h('p', { class: 'row-note' }, `${parseApiDate(r.timestamp).toLocaleDateString()}, ${r.impact_category}`))));
}

// --- 7. Initialization & Polling ---
// Event listener moved inside DOMContentLoaded

async function resetDemo() {
    const btn = document.getElementById('demo-reset-btn');

    if (!confirm("Are you sure you want to reset the platform? This will wipe the database and re-seed with fresh demo data.")) return;

    btn.disabled = true;

    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/demo/reset`, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            alert("Demo environment reset and re-seeded successfully!");
            location.reload();
        }
    } catch (e) {
        console.error("Demo reset failed", e);
        alert("Failed to reset demo. Check console for details.");
    } finally {
        btn.disabled = false;
    }
}

// Redundant listeners removed (consolidated inside DOMContentLoaded)

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav-item[data-page]').forEach(item =>
        item.addEventListener('click', () => showPage(item.dataset.page)));

    initVideoDemos();

    // Every poller is single-flight: a slow response is never overlapped by the next tick.
    pollers.stream = singleFlight(fetchStreamAndUpdateDashboard);
    pollers.logistics = singleFlight(fetchLogisticsAndUpdate);
    pollers.sustainability = singleFlight(fetchSustainabilityAndUpdate);
    pollers.recommendations = singleFlight(fetchRecommendations);
    pollers.alerts = singleFlight(fetchAlerts);
    pollers.rewards = singleFlight(fetchRewards);
    pollers.water = singleFlight(fetchWaterInsights);
    pollers.energy = singleFlight(fetchEnergyInsights);

    const lastPage = storageGet('lastPage') || 'overview';
    pollers.stream();
    pollers.sustainability();
    pollers.logistics();
    pollers.recommendations();
    pollers.alerts();
    pollers.rewards();

    // Restore last page (also starts the camera when that page is the waste page)
    showPage(lastPage);

    // Event Listeners inside DOMContentLoaded
    const scanBtn = document.getElementById('scan-waste-btn');
    if (scanBtn) {
        const showScanError = message => {
            const name = document.getElementById('ai-class-name');
            name.textContent = 'Scan failed';
            name.classList.replace('text-blue', 'text-red');
            setText('ai-class-conf', 'Confidence: --');
            setText('ai-suggestion-text', message);
        };

        scanBtn.addEventListener('click', async () => {
            if (scanBtn.disabled) return;
            const video = document.getElementById('webcam-video');
            const canvas = document.getElementById('snapped-canvas');

            scanBtn.disabled = true;
            scanBtn.textContent = 'Analyzing...';

            try {
                if (!video || !video.videoWidth) {
                    throw new Error('The camera is not ready yet. Allow camera access, wait for the preview, then try again.');
                }
                canvas.width = 400; canvas.height = 300;
                canvas.getContext('2d').drawImage(video, 0, 0, 400, 300);
                const b64 = canvas.toDataURL('image/jpeg');

                const res = await fetch(`${CONFIG.BASE_URL}/api/v1/vision/analyze`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image_data: b64 })
                });
                let data = null;
                try { data = await res.json(); } catch (parseError) { /* non-JSON error body */ }
                if (!res.ok) {
                    const detail = data && typeof data.detail === 'string' ? data.detail : `HTTP ${res.status}`;
                    throw new Error(`Vision analysis failed (${detail}).`);
                }

                const name = document.getElementById('ai-class-name');
                name.textContent = String(data.category);
                name.classList.replace('text-red', 'text-blue');
                setText('ai-class-conf', `Confidence: ${formatPercent(safeNumber(data.confidence) * 100, 1)}`);
                setText('ai-suggestion-text', String(data.suggestion));

                const list = document.getElementById('ai-features-list');
                list.replaceChildren();
                (Array.isArray(data.salient_features) ? data.salient_features : []).forEach(f => {
                    const li = document.createElement('li'); li.textContent = String(f); list.appendChild(li);
                });
            } catch (e) {
                console.error("Vision Analyze failed", e);
                showScanError(e instanceof Error ? e.message : 'Vision analysis failed.');
            } finally {
                // Always leave the button usable again while the camera is running.
                scanBtn.textContent = 'Scan Object';
                const cameraRunning = Boolean(cameraStream && cameraStream.active);
                setScanEnabled(cameraRunning, 'Waiting for the camera');
            }
        });
    }

    const simBtn = document.getElementById('regen-sim-data');
    if (simBtn) {
        console.log("Simulation button found and listener attached");
        simBtn.addEventListener('click', async () => {
            console.log("Simulation button clicked");
            simBtn.disabled = true;
            simBtn.textContent = 'Running simulation';
            try {
                console.log("Sending simulation trigger request...");
                const res = await fetch(`${CONFIG.BASE_URL}/api/v1/simulate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ days: 1 })
                });
                console.log("Simulation response status:", res.status);
                if (!res.ok) throw new Error("Simulation failed");
                console.log("Simulation successful, reloading...");
                location.reload();
            } catch (e) {
                console.error("Simulation failed", e);
                alert("Simulation failed to trigger. Check console (F12).");
                simBtn.textContent = 'Run AI Simulation';
                simBtn.disabled = false;
            }
        });
    }

    const resetBtn = document.getElementById('demo-reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetDemo);

    setInterval(() => {
        pollers.stream();
        pollers.logistics();
        pollers.sustainability();
        pollers.recommendations();
        pollers.alerts();
        pollers.rewards();
        // Page-specific endpoints are only polled while their page is open.
        const page = activePageId();
        if (page === 'water') pollers.water();
        if (page === 'electricity') pollers.energy();
    }, 2000); // Polling faster for "real-time" feel

    console.log("App.js initialization complete.");
});
