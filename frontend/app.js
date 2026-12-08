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
    localStorage.setItem('lastPage', pageId);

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

    // Trigger Camera if entering Waste Logistics
    if (pageId === 'waste') {
        const video = document.getElementById('webcam-video');
        const fallback = document.getElementById('fallback-img');
        if (video && fallback) initCamera(video, fallback);
    }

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

const CHART_HISTORY_LIMIT = 20;
let virtualTimeCounter = 0; // Added for movement
// Points to show in real-time charts

// --- 1. View Management (SPA) ---

function toggleTheme() {
    const currentTheme = root.getAttribute('data-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

    root.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);

    // Update Icons/Text
    const icon = themeBtn ? themeBtn.querySelector('i') : null;
    const text = document.getElementById('theme-text');

    if (newTheme === 'light') {
        if (icon) icon.className = 'fas fa-sun';
        if (text) text.textContent = 'Light Mode';
    } else {
        if (icon) icon.className = 'fas fa-moon';
        if (text) text.textContent = 'Dark Mode';
    }

    updateChartThemes();
}

// Event listener for theme toggle
if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

// Initialize Theme from LocalStorage
// Force Light Mode by default for Forest Theme
document.body.classList.remove('dark-mode');
document.body.classList.add('light-mode');

// Check if recommendations exist, otherwise init
const container = document.getElementById('recommendations-container');
if (container && container.children.length === 0) {
    fetchRecommendations();
}

// Note: global chart instances moved to top

function getThemeColors() {
    const isDark = document.body.classList.contains('dark-mode');
    return {
        bg: isDark ? '#0d1117' : '#f0f7f4',
        sidebar: isDark ? '#161b22' : '#ffffff',
        text: isDark ? '#e6edf3' : '#3d5a4d',
        text_secondary: isDark ? '#8b949e' : '#7a9c8b',
        accent_blue: isDark ? '#58a6ff' : '#4fa8d1',
        accent_green: isDark ? '#3fb950' : '#66bb6a',
        accent_purple: isDark ? '#bc8cff' : '#ba68c8',
        grid: isDark ? 'rgba(230, 237, 243, 0.1)' : 'rgba(61, 90, 77, 0.05)'
    };
}

function updateChartThemes() {
    const colors = getThemeColors();
    Chart.defaults.color = colors.text;

    const instances = [sustainabilityChartInstance, waterChartInstance, electricityChartInstance, latencyChartInstance];
    instances.forEach(chart => {
        if (chart) {
            chart.options.scales.x.grid.color = colors.grid;
            chart.options.scales.y.grid.color = colors.grid;
            chart.update();
        }
    });
}

// --- 2. Advanced UI Effects (Antigravity Style) ---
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
        // Lighter, more vibrant colors
        const colors = ['#a5d6a7', '#c8e6c9', '#e8f5e9', '#80cbc4', '#b2dfdb'];

        for (let i = 0; i < leafCount; i++) {
            this.particles.push({
                x: Math.random() * this.canvas.width,
                y: Math.random() * this.canvas.height,
                radius: Math.random() * 8 + 3, // Slightly larger
                color: colors[Math.floor(Math.random() * colors.length)],
                dx: (Math.random() - 0.5) * 0.8,
                dy: Math.random() * 0.5 + 0.2,
                angle: Math.random() * Math.PI * 2,
                spin: (Math.random() - 0.5) * 0.05,
                opacity: Math.random() * 0.6 + 0.4 // More opaque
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
                color: colors[Math.floor(Math.random() * colors.length)]
            });
        }
    }

    animate() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        // Draw ambient energy orbs
        this.orbs.forEach(orb => {
            orb.x += orb.dx;
            orb.y += orb.dy;

            if (orb.x < 0 || orb.x > this.canvas.width) orb.dx *= -1;
            if (orb.y < 0 || orb.y > this.canvas.height) orb.dy *= -1;

            const gradient = this.ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.radius);
            gradient.addColorStop(0, orb.color + '40'); // More visible glow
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

            this.ctx.fillStyle = p.color;
            this.ctx.fill();
            this.ctx.restore();
        });
        requestAnimationFrame(() => this.animate());
    }
}

// --- 3. Video Demonstrations ---
function initVideoDemos() {
    const demos = [
        { id: 'leakage-demo-canvas', color: '#58a6ff', label: 'Leak detected' },
        { id: 'phantom-demo-canvas', color: '#ff7b72', label: 'Phantom load' }
    ];

    demos.forEach(demo => {
        const canvas = document.getElementById(demo.id);
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const container = canvas.closest('.video-container');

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

            ctx.fillStyle = demo.color;
            ctx.font = '12px Inter';
            ctx.fillText(`AI SIMULATION: ${demo.label}`, 20, 30);

            frame++;
            requestAnimationFrame(draw);
        }

        container.addEventListener('click', () => {
            container.classList.toggle('playing');
            if (container.classList.contains('playing')) {
                canvas.width = container.clientWidth;
                canvas.height = container.clientHeight;
                draw();
            }
        });
    });
}

// --- 4. Data Fetching & UI Updates ---
async function fetchStreamAndUpdateDashboard() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/stream`);
        const data = await res.json();
        if (data.status !== "active") return;

        const metrics = data.metrics;

        // Update Overview KPIs
        renderAnomaliesTable(metrics.filter(m => ANOMALY_STATUSES.includes(m.health_status)));
        updateLatencyChart(metrics);

        const healthyCount = metrics.filter(m => !ANOMALY_STATUSES.includes(m.health_status)).length;
        const total = metrics.length || 1;
        document.getElementById('kpi-health').textContent = Math.round((healthyCount / total) * 100) + '%';

        // Update Specific Domain Charts
        const waterData = metrics.filter(m => m.resource_type === 'water_usage').reverse();
        const energyData = metrics.filter(m => m.resource_type === 'energy').reverse();

        updateWaterChart(waterData);
        updateElectricityChart(energyData);

        if (waterData.length > 0) {
            const latestWater = waterData[waterData.length - 1];
            document.getElementById('kpi-water-avg').textContent = (latestWater.utilization_percentage * 12).toFixed(0) + ' Gal';
            document.getElementById('kpi-water-conf').textContent = (0.95 + Math.random() * 0.04).toFixed(3) * 100 + '%';
        }

        if (data.leak_confidence) {
            document.getElementById('leak-confidence').textContent = data.leak_confidence.toFixed(1) + '%';
            document.getElementById('leak-confidence').style.color = '#2e7d32'; // Force dark green for light mode
        }
        if (data.avg_daily_flow) {
            document.getElementById('avg-flow').textContent = Math.round(data.avg_daily_flow) + ' Gal';
            document.getElementById('avg-flow').style.color = '#0288d1'; // Force dark blue for light mode
        }

        if (energyData.length > 0) {
            const latestElec = energyData[energyData.length - 1];
            const isOffPeak = new Date().getHours() < 8 || new Date().getHours() > 18;
            const phantom = isOffPeak ? (latestElec.utilization_percentage / 10).toFixed(2) : '0.12';
            document.getElementById('kpi-elec-phantom').textContent = phantom + ' kW';
            document.getElementById('kpi-elec-eff').textContent = (94.5 + Math.random() * 2).toFixed(1) + '%';
        }

    } catch (e) { console.error("Stream fetch failed", e); }
}

async function fetchLogisticsAndUpdate() {
    try {
        const res = await fetch(`${CONFIG.BASE_URL}/api/v1/logistics`);
        const data = await res.json();
        if (data.status === "waiting_for_camera_data") return;

        document.getElementById('kpi-route-efficiency').textContent = data.route_optimization.after_ai.efficiency_gain_pct.toFixed(1) + '%';
        document.getElementById('kpi-route-ai-cost').textContent = '$ ' + data.route_optimization.after_ai.fuel_cost.toFixed(2);

        const tbody = document.getElementById('logisticsTableBody');
        tbody.replaceChildren();
        data.active_bins.forEach(bin => {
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
        const data = await res.json();

        document.getElementById('kpi-sus-score').textContent = data.sustainability_score.toFixed(0);
        document.getElementById('kpi-sus-carbon').textContent = data.carbon_footprint_kg_co2.toFixed(1) + ' kg';
        document.getElementById('kpi-sus-finance').textContent = '$ ' + data.financial_loss_usd.toFixed(2);
        document.getElementById('kpi-sus-wasted').textContent = data.energy_wasted_kwh.toFixed(1) + ' kWh';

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
function updateWaterChart(data) {
    const ctx = document.getElementById('waterChart').getContext('2d');
    const colors = getThemeColors();

    // Guarantee Panning by using high-precision timestamps as labels
    virtualTimeCounter++;
    const labels = data.map((d, i) => {
        const time = new Date(d.timestamp);
        // Add virtual offset to labels to force Chart.js to treat them as new
        const displayTime = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `${displayTime}-${i + virtualTimeCounter}`; // Unique and sequential
    }).slice(-CHART_HISTORY_LIMIT);

    const values = data.map(d => d.utilization_percentage).slice(-CHART_HISTORY_LIMIT);

    if (waterChartInstance) {
        waterChartInstance.data.labels = labels;
        waterChartInstance.data.datasets[0].data = values;
        waterChartInstance.update('none'); // Update without jumping
        return;
    }

    waterChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Flow Rate (GPM)',
                data: values,
                borderColor: colors.accent_green || '#66bb6a',
                backgroundColor: 'rgba(102, 187, 106, 0.05)',
                fill: true,
                tension: 0.4,
                pointRadius: 0,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false, // Disable animations to avoid "jumping"
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: colors.grid, drawBorder: false },
                    ticks: { color: colors.text_secondary, font: { size: 10 } }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: colors.text_secondary, font: { size: 10 }, maxRotation: 0 }
                }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });
}

function updateElectricityChart(data) {
    const ctx = document.getElementById('electricityChart').getContext('2d');
    const colors = getThemeColors();
    // Ensure labels are unique
    const labels = data.map((d, i) => {
        const time = new Date(d.timestamp);
        const displayTime = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `${displayTime}-${i + virtualTimeCounter}`;
    }).slice(-CHART_HISTORY_LIMIT);

    const values = data.map(d => d.utilization_percentage).slice(-CHART_HISTORY_LIMIT);

    if (electricityChartInstance) {
        electricityChartInstance.data.labels = labels;
        electricityChartInstance.data.datasets[0].data = values;
        electricityChartInstance.update('none');
        return;
    }

    electricityChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Power Load (kW)',
                data: values,
                backgroundColor: colors.accent_purple || '#9c27b0',
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 800, easing: 'linear' },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: colors.grid, drawBorder: false },
                    ticks: { color: colors.text_secondary }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: colors.text_secondary }
                }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });
}

function updateLatencyChart(metrics) {
    const ctx = document.getElementById('latencyChart');
    if (!ctx) return;
    const colors = getThemeColors();

    // Group metrics by timestamp to show cross-resource traffic
    const crossMetrics = metrics.slice(0, 15).reverse();
    const labels = crossMetrics.map(m => new Date(m.timestamp).toLocaleTimeString([], { second: '2-digit' }));
    const values = crossMetrics.map(m => m.utilization_percentage);

    if (latencyChartInstance) {
        latencyChartInstance.data.labels = labels.map((l, i) => `${l}-${i + virtualTimeCounter}`);
        latencyChartInstance.data.datasets[0].data = values;
        latencyChartInstance.update('none');
        return;
    }

    latencyChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Global Network Traffic (Gbps)',
                data: values,
                borderColor: colors.accent_blue || '#2196f3',
                backgroundColor: 'rgba(33, 150, 243, 0.1)',
                fill: true,
                tension: 0.4,
                pointRadius: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 800, easing: 'linear' },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: colors.grid, drawBorder: false },
                    ticks: { color: colors.text_secondary }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: colors.text_secondary }
                }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });
}

function updateSustainabilityChart(trendData) {
    const ctx = document.getElementById('sustainabilityChart').getContext('2d');
    const colors = getThemeColors();

    if (sustainabilityChartInstance) {
        sustainabilityChartInstance.data.labels = trendData.labels;
        sustainabilityChartInstance.data.datasets[0].data = trendData.before_ai_kwh;
        sustainabilityChartInstance.data.datasets[1].data = trendData.after_ai_kwh;
        sustainabilityChartInstance.update();
        return;
    }

    sustainabilityChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: trendData.labels,
            datasets: [
                {
                    label: 'Unmanaged (kWh)',
                    data: trendData.before_ai_kwh,
                    borderColor: colors.red,
                    borderDash: [5, 5],
                    tension: 0.4
                },
                {
                    label: 'AI-Optimized (kWh)',
                    data: trendData.after_ai_kwh,
                    borderColor: colors.green,
                    backgroundColor: 'rgba(63, 185, 80, 0.1)',
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, grid: { color: colors.grid } },
                x: { grid: { display: false } }
            }
        }
    });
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
async function initCamera(video, fallback) {
    console.log("Initializing camera with relaxed constraints...");

    // Robust constraints - prioritize connection over quality if needed
    const constraints = [
        { video: { width: { ideal: 640 }, height: { ideal: 480 } } },
        { video: true }, // Absolute fallback constraint
    ];

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.error("Camera API not supported in this browser.");
        showCameraFallback(video, fallback);
        return;
    }

    for (const config of constraints) {
        try {
            const stream = await navigator.mediaDevices.getUserMedia(config);
            video.srcObject = stream;
            // Use oncanplay to be safe
            video.oncanplay = () => {
                video.play().catch(e => console.warn("Auto-play blocked, wait for user:", e));
                console.log("Camera stream active with config:", config);
            };
            video.style.display = 'block';
            fallback.style.display = 'none';
            return; // Success!
        } catch (err) {
            console.warn(`Camera attempt with ${JSON.stringify(config)} failed:`, err);
        }
    }

    // If all attempts fail
    showCameraFallback(video, fallback);
}

function showCameraFallback(video, fallback) {
    if (video) video.style.display = 'none';
    if (fallback) {
        fallback.style.display = 'block';
        // Generic Placeholder instead of Forest Image if requested
        fallback.src = 'https://via.placeholder.com/640x480/f0f7f4/3d5a4d?text=Camera+Unavailable';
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
                            `${alert.resource_type} • ${new Date(alert.timestamp).toLocaleTimeString()}`)),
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
                        `${new Date(r.timestamp).toLocaleDateString()} • ${r.impact_category}`)),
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

    // Initial camera setup if starting on waste page
    const lastPage = localStorage.getItem('lastPage') || 'water';
    if (lastPage === 'waste') {
        const video = document.getElementById('webcam-video');
        const fallback = document.getElementById('fallback-img');
        if (video && fallback) initCamera(video, fallback);
    }

    fetchStreamAndUpdateDashboard();
    fetchSustainabilityAndUpdate();
    fetchLogisticsAndUpdate();
    fetchRecommendations();

    // Restore last page
    showPage(lastPage);

    // Event Listeners inside DOMContentLoaded
    const scanBtn = document.getElementById('scan-waste-btn');
    if (scanBtn) {
        console.log("Scan button found and listener attached");
        scanBtn.addEventListener('click', async () => {
            console.log("Scan button clicked");
            const video = document.getElementById('webcam-video');
            const fallback = document.getElementById('fallback-img');
            const canvas = document.getElementById('snapped-canvas');

            scanBtn.disabled = true;
            scanBtn.textContent = 'Analyzing...';

            const source = (video.style.display !== 'none') ? video : fallback;
            canvas.width = 400; canvas.height = 300;
            canvas.getContext('2d').drawImage(source, 0, 0, 400, 300);
            const b64 = canvas.toDataURL('image/jpeg');

            try {
                console.log("Sending vision analysis request...");
                const res = await fetch(`${CONFIG.BASE_URL}/api/v1/vision/analyze`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image_data: b64 })
                });
                console.log("Vision response status:", res.status);
                const data = await res.json();
                if (!res.ok) throw new Error(data.detail || "Vision analysis failed");
                console.log("Vision analysis successful:", data.category);

                document.getElementById('ai-class-name').textContent = data.category;
                document.getElementById('ai-class-conf').textContent = (data.confidence * 100).toFixed(1) + '%';
                document.getElementById('ai-suggestion-text').textContent = data.suggestion;

                const list = document.getElementById('ai-features-list');
                list.replaceChildren();
                data.salient_features.forEach(f => {
                    const li = document.createElement('li'); li.textContent = f; list.appendChild(li);
                });
            } catch (e) {
                console.error("Vision Analyze failed", e);
                alert("Vision analysis failed: " + e.message + "\n\nTry refreshing (F5) or using Chrome/Edge.");
            } finally {
                scanBtn.disabled = false;
                scanBtn.textContent = 'Scan Object';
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
        fetchStreamAndUpdateDashboard();
        fetchLogisticsAndUpdate();
        fetchSustainabilityAndUpdate();
        fetchRecommendations();
        fetchAlerts();
        fetchRewards();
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
