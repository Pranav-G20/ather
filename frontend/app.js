/**
 * AI Resource Intelligence platform - Executive Dashboard
 * Core Frontend Logic: SPA Routing, Theme Management, and Auto-Wired Telemetry
 */

// --- Global Error Handler (to catch crashes) ---
window.onerror = function (msg, url, lineNo, columnNo, error) {
    if (url && url.includes('chrome-extension')) return; // Ignore extension noise
    console.error("APP CRASH:", msg, "at", url, ":", lineNo);
    const statusText = document.getElementById('status-text');
    const statusDot = document.getElementById('status-dot');
    if (statusText) statusText.textContent = "Script Error";
    if (statusDot) statusDot.style.background = "#ff7b72";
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
function showPage(pageId) {
    console.log("Showing page:", pageId);

    const pages = document.querySelectorAll('.page-view');
    const navItems = document.querySelectorAll('.nav-item');

    pages.forEach(p => p.classList.remove('active'));
    navItems.forEach(n => n.classList.remove('active'));

    const activePage = document.getElementById(pageId);
    if (activePage) activePage.classList.add('active');
    storageSet('lastPage', pageId);

    // Update nav item active state
    navItems.forEach(n => {
        const onclick = n.getAttribute('onclick');
        if (onclick && onclick.includes(pageId)) {
            n.classList.add('active');
        }
    });

    // Update Header Text
    const titles = {
        'water': ['Water Intelligence', 'Leak detection, behavioral trends, and conservation engine.'],
        'electricity': ['Energy Analytics', 'Phantom load disaggregation and efficiency projections.'],
        'waste': ['Waste & Logistics', 'Computer Vision segregation and fleet route optimization.'],
        'sustainability': ['Sustainability Impact', 'Carbon footprint, financial waste, and savings KPIs.'],
        'simulations': ['Scientific Simulations', 'MATLAB-style mathematical models of infrastructure anomalies.'],
        'alerts': ['Intelligent Alert Center', 'Prioritized anomalies with explainable AI reasoning and rewards.']
    };

    if (titles[pageId]) {
        document.getElementById('page-title').textContent = titles[pageId][0];
        document.getElementById('page-subtitle').textContent = titles[pageId][1];
    }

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

    // Responsive: scroll to top on change
    document.querySelector('.main-content').scrollTop = 0;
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

// Check if recommendations exist, otherwise init
const container = document.getElementById('recommendations-container');
if (container && container.children.length === 0) {
    fetchRecommendations();
}

// Chart colours come from the CSS variables, so charts and page always share one palette.
function getThemeColors() {
    const css = getComputedStyle(root);
    const v = name => css.getPropertyValue(name).trim();
    return {
        text: v('--text-primary'),
        text_secondary: v('--text-secondary'),
        accent_blue: v('--accent-blue'),
        accent_green: v('--accent-green'),
        accent_purple: v('--accent-purple'),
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
    const yTicks = { color: colors.text_secondary, font: { size: 11 } };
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
            ticks: { color: colors.text_secondary, font: { size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 }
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
    [sustainabilityChartInstance, waterChartInstance, electricityChartInstance, latencyChartInstance].forEach(chart => {
        if (!chart) return;
        applyChartTheme(chart, colors);
        chart.update('none');
    });
}

// --- 2. Advanced UI Effects (Antigravity Style) ---
// Decorative leaves/orbs must never sit between the reader and the text: light shapes on the light
// theme, deep greens on the dark theme, and low opacity in both, so text contrast stays above AA.
const PARTICLE_PALETTES = {
    light: ['#a5d6a7', '#c8e6c9', '#e8f5e9', '#80cbc4', '#b2dfdb'],
    dark: ['#1b5e20', '#14532d', '#0f4d3a', '#1e6b4f', '#12402a']
};

class BackgroundAnimation {
    constructor() {
        this.canvas = document.getElementById('bg-canvas');
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.orbs = [];
        this.resize();
        window.addEventListener('resize', () => this.resize());
        this.init();
        this.animate();
    }

    resize() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    init() {
        // Rich, dynamic sustainability theme - Lighter & More Visible
        const leafCount = 50;
        const orbCount = 10;
        const paletteSize = PARTICLE_PALETTES.light.length;

        for (let i = 0; i < leafCount; i++) {
            this.particles.push({
                x: Math.random() * this.canvas.width,
                y: Math.random() * this.canvas.height,
                radius: Math.random() * 8 + 3, // Slightly larger
                ci: Math.floor(Math.random() * paletteSize),
                dx: (Math.random() - 0.5) * 0.8,
                dy: Math.random() * 0.5 + 0.2,
                angle: Math.random() * Math.PI * 2,
                spin: (Math.random() - 0.5) * 0.05,
                opacity: Math.random() * 0.3 + 0.25
            });
        }

        // Add energy orbs
        for (let i = 0; i < orbCount; i++) {
            this.orbs.push({
                x: Math.random() * this.canvas.width,
                y: Math.random() * this.canvas.height,
                radius: Math.random() * 150 + 80, // Larger orbs
                dx: (Math.random() - 0.5) * 0.2,
                dy: (Math.random() - 0.5) * 0.2,
                ci: Math.floor(Math.random() * paletteSize)
            });
        }
    }

    animate() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        const palette = PARTICLE_PALETTES[document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'];

        // Draw ambient energy orbs
        this.orbs.forEach(orb => {
            orb.x += orb.dx;
            orb.y += orb.dy;

            if (orb.x < 0 || orb.x > this.canvas.width) orb.dx *= -1;
            if (orb.y < 0 || orb.y > this.canvas.height) orb.dy *= -1;

            const gradient = this.ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
            gradient.addColorStop(0, palette[orb.ci] + '40');
            gradient.addColorStop(1, 'transparent');

            this.ctx.fillStyle = gradient;
            this.ctx.beginPath();
            this.ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
            this.ctx.fill();
        });

        // Draw leaves/particles
        this.particles.forEach(p => {
            p.x += p.dx + Math.sin(p.angle) * 0.5;
            p.y += p.dy;
            p.angle += p.spin;

            if (p.y > this.canvas.height) {
                p.y = -20;
                p.x = Math.random() * this.canvas.width;
            }
            if (p.x > this.canvas.width + 20) p.x = -20;
            if (p.x < -20) p.x = this.canvas.width + 20;

            this.ctx.save();
            this.ctx.globalAlpha = p.opacity;
            this.ctx.translate(p.x, p.y);
            this.ctx.rotate(p.angle);
            this.ctx.beginPath();
            // Leaf profile
            this.ctx.moveTo(0, -p.radius);
            this.ctx.quadraticCurveTo(p.radius, 0, 0, p.radius);
            this.ctx.quadraticCurveTo(-p.radius, 0, 0, -p.radius);

            this.ctx.fillStyle = palette[p.ci];
            this.ctx.fill();
            this.ctx.restore();
        });
        requestAnimationFrame(() => this.animate());
    }
}

// --- 3. Illustrative simulations (canvas animations, not video or live feeds) ---
function initVideoDemos() {
    const demos = [
        { id: 'leakage-demo-canvas', color: '#58a6ff', label: 'Leak detected' },
        { id: 'phantom-demo-canvas', color: '#ff8a80', label: 'Phantom load' }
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
            ctx.font = '12px Inter, sans-serif';
            ctx.fillText(`ILLUSTRATIVE SIMULATION: ${demo.label} (not a live feed)`, 20, 30);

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
    const ordered = [...buckets.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .slice(-limit)
        .map(([, bucket]) => bucket);
    return {
        labels: ordered.map(b => formatClock(b.timestamp)),
        values: ordered.map(b => b.sum / b.count)
    };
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

        renderAnomaliesTable(metrics.filter(m => ANOMALY_STATUSES.includes(m.health_status)));
        updateLatencyChart(metrics);
        updateWaterChart(waterRows);
        updateElectricityChart(energyRows);

        // Overview: each health card only counts its own resource type.
        const waterHealth = healthyShare(waterRows);
        if (waterHealth === null) setKpi('kpi-health', 'No water data', { unavailable: true });
        else setKpi('kpi-health', formatPercent(waterHealth));

        const energyHealth = healthyShare(energyRows);
        if (energyHealth === null) setKpi('kpi-latency', 'No energy data', { unavailable: true });
        else setKpi('kpi-latency', formatPercent(energyHealth));

        // Water page: utilization of the most recent timestamp, averaged across regions.
        const waterSeries = aggregateByTimestamp(waterRows);
        if (waterSeries.values.length === 0) setKpi('kpi-water-avg', 'No water data', { unavailable: true });
        else setKpi('kpi-water-avg', formatPercent(waterSeries.values[waterSeries.values.length - 1]));
    } catch (e) { console.error("Stream fetch failed", e); }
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
    if (!tbody) return;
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

        const tbody = document.getElementById('logisticsTableBody');
        tbody.replaceChildren();
        bins.forEach(bin => {
            const fill = safeNumber(bin.fill_level);
            const tr = h('tr', { style: 'height: 50px;' },
                h('td', { style: 'padding: 8px;' }, String(bin.region)),
                h('td', {}, String(bin.category)),
                h('td', {},
                    h('div', { style: 'width: 100px; height: 6px; background: var(--border-color); border-radius: 3px;' },
                        h('div', { style: `width: ${fill}%; height: 100%; background: ${fill > 80 ? 'var(--accent-red)' : 'var(--accent-blue)'}; border-radius: 3px;` }))),
                h('td', {}, bin.requires_pickup
                    ? h('span', { class: 'text-red' }, 'DISPATCH')
                    : h('span', { class: 'text-green' }, 'STABLE')));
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

        if (data.length === 0) {
            container.replaceChildren(
                h('div', { class: 'glass-card', style: 'flex: 1; text-align: center; color: var(--text-secondary);' },
                    h('p', { style: 'font-size: 0.85rem;' }, 'No recommendations yet.')));
            return;
        }

        container.replaceChildren(...data.map(rec =>
            h('div', { class: 'glass-card', style: 'flex: 1;' },
                h('div', { style: 'display: flex; gap: 10px; align-items: flex-start;' },
                    h('i', { class: 'fas fa-lightbulb text-purple' }),
                    h('div', {},
                        h('h4', { style: 'font-size: 0.9rem;' }, String(rec.content)),
                        h('p', { style: 'font-size: 0.75rem; color: var(--text-secondary); margin-top: 4px;' },
                            `${String(rec.nudge_category)} • ${describePeerComparison(rec.peer_benchmark_comparison)}`))))));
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
                borderColor: colors.accent_green,
                backgroundColor: withAlpha(colors.accent_green, 0.12),
                fill: true,
                tension: 0.35,
                pointRadius: 3,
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
        ds.borderColor = c.accent_green;
        ds.backgroundColor = withAlpha(c.accent_green, 0.12);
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
                backgroundColor: colors.accent_purple,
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
        chart.data.datasets[0].backgroundColor = c.accent_purple;
    };
}

function updateLatencyChart(metrics) {
    const canvas = document.getElementById('latencyChart');
    if (!canvas) return;
    const series = aggregateByTimestamp(metrics);

    if (latencyChartInstance) {
        latencyChartInstance.data.labels = series.labels;
        latencyChartInstance.data.datasets[0].data = series.values;
        latencyChartInstance.update('none');
        return;
    }

    const colors = getThemeColors();
    latencyChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: series.labels,
            datasets: [{
                label: 'Average utilization, all resources (%)',
                data: series.values,
                borderColor: colors.accent_blue,
                backgroundColor: withAlpha(colors.accent_blue, 0.12),
                fill: true,
                tension: 0.35,
                pointRadius: 3,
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
    latencyChartInstance.$applyTheme = (chart, c) => {
        const ds = chart.data.datasets[0];
        ds.borderColor = c.accent_blue;
        ds.backgroundColor = withAlpha(c.accent_blue, 0.12);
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
                    label: 'Unmanaged (kWh)',
                    data: trendData.before_ai_kwh,
                    borderColor: colors.red,
                    borderDash: [6, 4],
                    borderWidth: 2,
                    pointRadius: 3,
                    tension: 0.4
                },
                {
                    label: 'AI-Optimized (kWh)',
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
                legend: { position: 'bottom', labels: { color: colors.text, usePointStyle: true, boxWidth: 8, font: { size: 12 } } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatNumber(ctx.parsed.y, 1)} kWh` } }
            }
        }
    });
    sustainabilityChartInstance.$applyTheme = (chart, c) => {
        chart.data.datasets[0].borderColor = c.red;
        chart.data.datasets[1].borderColor = c.green;
        chart.data.datasets[1].backgroundColor = withAlpha(c.green, 0.12);
    };
}

function renderAnomaliesTable(anomalies) {
    const container = document.getElementById('metricsTableBody');
    container.replaceChildren();

    if (anomalies.length === 0) {
        container.appendChild(h('p', { class: 'text-secondary', style: 'padding: 1rem;' }, 'No active anomalies detected.'));
        return;
    }

    anomalies.forEach(a => {
        const item = h('div', { style: 'padding: 12px; border-bottom: 1px solid var(--border-color);' },
            h('div', { style: 'display: flex; justify-content: space-between;' },
                h('span', { class: 'text-blue', style: 'text-transform: capitalize;' }, `${a.resource_type} Anomaly`),
                h('span', { class: 'text-red' }, String(a.health_status).toUpperCase())),
            h('p', { style: 'font-size: 0.75rem; color: var(--text-secondary); margin-top: 4px;' },
                `Detected in ${a.region} | Score: ${(100 - safeNumber(a.utilization_percentage)).toFixed(0)}`));
        container.appendChild(item);
    });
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

    if (alerts.length === 0) {
        container.replaceChildren(
            h('div', { class: 'glass-card', style: 'text-align: center; padding: 2rem;' },
                h('i', { class: 'fas fa-check-circle text-green', style: 'font-size: 2rem; margin-bottom: 1rem;' }),
                h('p', { class: 'text-secondary' }, 'No active alerts. Resource infrastructure is stable.')));
        return;
    }

    container.replaceChildren();
    alerts.forEach(alert => {
        const priorityColor = alert.priority === 'High' ? 'var(--accent-red)' : (alert.priority === 'Medium' ? 'var(--accent-purple)' : 'var(--accent-blue)');

        const alertId = safeNumber(alert.id);
        const card = h('div', { class: 'glass-card' },
            h('div', { style: 'display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem;' },
                h('div', {},
                    h('div', { style: 'display: flex; gap: 8px; align-items: center; margin-bottom: 0.5rem;' },
                        h('span', { class: 'badge', style: `background: ${priorityColor}1a; color: ${priorityColor}; border: 1px solid ${priorityColor}4d;` }, String(alert.priority)),
                        h('span', { class: 'text-secondary', style: 'font-size: 0.75rem;' },
                            `${alert.resource_type} • ${parseApiDate(alert.timestamp).toLocaleTimeString()}`)),
                    h('h3', { style: 'margin: 0.5rem 0;' }, String(alert.title)),
                    h('p', { class: 'text-secondary', style: 'font-size: 0.85rem; line-height: 1.4;' }, String(alert.reason))),
                h('button', {
                    class: 'btn glass-card',
                    style: 'border: 1px solid var(--accent-green); color: var(--accent-green); padding: 8px 16px; min-width: 100px;',
                    onclick: () => resolveAlert(alertId),
                }, h('i', { class: 'fas fa-tools' }), ' Resolve')));
        container.appendChild(card);
    });
}

async function resolveAlert(alertId) {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/alerts/${alertId}/resolve`, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            fetchAlerts();
            fetchRewards();
            // Show toast or subtle notification?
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

    if (rewards.length === 0) {
        container.replaceChildren(
            h('p', { class: 'text-secondary', style: 'font-size: 0.8rem;' }, 'No rewards earned yet. Acknowledge alerts to earn sustainability points.'));
        return;
    }

    container.replaceChildren();
    rewards.forEach(r => {
        const item = h('div', { style: 'padding: 10px 0; border-bottom: 1px solid var(--border-color);' },
            h('div', { style: 'display: flex; justify-content: space-between; align-items: center;' },
                h('div', {},
                    h('p', { style: 'font-size: 0.85rem; font-weight: 500;' }, String(r.action_description)),
                    h('p', { style: 'font-size: 0.7rem; color: var(--text-secondary);' },
                        `${parseApiDate(r.timestamp).toLocaleDateString()} • ${r.impact_category}`)),
                h('div', { class: 'text-green', style: 'font-weight: bold;' }, `+${r.points_awarded}`)));
        container.appendChild(item);
    });
}

// --- 7. Initialization & Polling ---
// Event listener moved inside DOMContentLoaded

async function resetDemo() {
    const btn = document.getElementById('demo-reset-btn');
    const sidebarBtn = document.getElementById('sidebar-reset-btn');

    if (!confirm("Are you sure you want to reset the platform? This will wipe the database and re-seed with fresh demo data.")) return;

    btn.disabled = true;
    sidebarBtn.style.opacity = '0.5';
    sidebarBtn.style.pointerEvents = 'none';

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
        sidebarBtn.style.opacity = '1';
        sidebarBtn.style.pointerEvents = 'auto';
    }
}

// Redundant listeners removed (consolidated inside DOMContentLoaded)

document.addEventListener('DOMContentLoaded', () => {
    // --- Touch Animation Logic ---
    document.addEventListener('click', function (e) {
        const target = e.target.closest('.btn, .nav-item, .glass-card');
        if (!target) return;

        const circle = document.createElement('span');
        const diameter = Math.max(target.clientWidth, target.clientHeight);
        const radius = diameter / 2;

        const rect = target.getBoundingClientRect();

        circle.style.width = circle.style.height = `${diameter}px`;
        circle.style.left = `${e.clientX - rect.left - radius}px`;
        circle.style.top = `${e.clientY - rect.top - radius}px`;
        circle.classList.add('ripple');

        const ripple = target.querySelector('.ripple');
        if (ripple) {
            ripple.remove();
        }

        target.appendChild(circle);
    });

    new BackgroundAnimation();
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

    const lastPage = storageGet('lastPage') || 'water';
    pollers.stream();
    pollers.sustainability();
    pollers.logistics();
    pollers.recommendations();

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
            simBtn.textContent = 'Processing Simulation...';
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
                simBtn.disabled = false;
            }
        });
    }

    const resetBtn = document.getElementById('demo-reset-btn');
    const sidebarResetBtn = document.getElementById('sidebar-reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetDemo);
    if (sidebarResetBtn) sidebarResetBtn.addEventListener('click', resetDemo);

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

    // Set Ready Status
    const statusText = document.getElementById('status-text');
    const statusDot = document.getElementById('status-dot');
    if (statusText) {
        statusText.textContent = "System Live";
        statusDot.style.background = "#3fb950";
    }
    console.log("App.js initialization complete.");
});
