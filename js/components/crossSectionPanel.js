// js/components/crossSectionPanel.js (PART 1 OF 3)
import { stateManager } from '../core/stateManager.js';
import * as lightPalettes from '../config/palettes.js';

const VO_PALETTE = lightPalettes.VO_PALETTE;
const CAPE_PALETTE = lightPalettes.CAPE_PALETTE;
const IVT_PALETTE = lightPalettes.IVT_PALETTE;
const LIGHT_OMEGA_PALETTE = lightPalettes.OMEGA_LIGHT_PALETTE;
const LIGHT_W500_PALETTE = lightPalettes.W500_PALETTE;
const LIGHT_TEMP_ADV_PALETTE = lightPalettes.TEMP_ADV_PALETTE;
import * as darkPalettes from '../config/darkPalettes.js';

const DARK_OMEGA_PALETTE = darkPalettes.OMEGA_DARK_PALETTE;
const DARK_W500_PALETTE = darkPalettes.W500_PALETTE;
const DARK_SEPV_PALETTE = darkPalettes.SEPV_DARK_PALETTE;
const DARK_TEMP_ADV_PALETTE = darkPalettes.TEMP_ADV_DARK_PALETTE;

const CATEGORIES = new Array(
    { id: 'dynamics', label: 'Dynamics' },
    { id: 'thermo', label: 'Thermodynamics' },
    { id: 'moisture', label: 'Moisture & Winter' },
    { id: 'kinematics', label: 'Kinematics' }
);

const MODES = new Array(
    { id: 'pv', cat: 'dynamics', field: 'PV', label: 'Potential Vorticity', unit: 'PVU', min: 0, max: 12 },
    { id: 'epv', cat: 'dynamics', field: 'EPV', label: 'EPV', unit: 'PVU', min: -4, max: 4 },
    { id: 'sepv', cat: 'dynamics', field: 'SEPV', label: 'Saturated EPV', unit: 'PVU', min: -4, max: 4 },
    { id: 'fronto', cat: 'dynamics', field: 'TADV', label: 'Frontogenesis & Temp Adv.', unit: '°C/hr', min: -8, max: 8 },
    { id: 'omega', cat: 'dynamics', field: 'W', label: 'Vertical Velocity (ω)', unit: 'μb/s', min: -25, max: 25 },
    { id: 'vort', cat: 'dynamics', field: 'VORT', label: 'Relative Vorticity', unit: '10⁻⁵ s⁻¹', min: -10, max: 75 },
    { id: 'div', cat: 'dynamics', field: 'DIV', label: 'Divergence', unit: '10⁻⁵ s⁻¹', min: -15, max: 15 },

    { id: 'temp', cat: 'thermo', field: 'T', label: 'Temperature', unit: '°C', min: -40, max: 35 },
    { id: 'thetae', cat: 'thermo', field: 'THE', label: 'Equiv. Potential Temp (θe)', unit: 'K', min: 265, max: 360 },
    { id: 'theta', cat: 'thermo', field: 'TH', label: 'Potential Temp (θ)', unit: 'K', min: 265, max: 365 },
    { id: 'tadv', cat: 'thermo', field: 'TADV', label: 'Temp. Advection', unit: '°C/hr', min: -6, max: 6 },
    { id: 'lapse', cat: 'thermo', field: 'LAPSE', label: 'Lapse Rate', unit: '°C/km', min: 4.5, max: 10.0 },

    { id: 'rh', cat: 'moisture', field: 'RH', label: 'Relative Humidity', unit: '%', min: 0, max: 100 },
    { id: 'td', cat: 'moisture', field: 'TD', label: 'Dew Point', unit: '°C', min: -40, max: 32 },
    { id: 'tdd', cat: 'moisture', field: 'TDD', label: 'Dewpoint Depression', unit: '°C', min: 0, max: 30 },
    { id: 'vpd', cat: 'moisture', field: 'VPD', label: 'Vapor Pressure Deficit', unit: 'hPa', min: 0, max: 35 },
    { id: 'wetbulb', cat: 'moisture', field: 'TW', label: 'Wet-Bulb Temp', unit: '°C', min: -30, max: 25 },
    { id: 'q', cat: 'moisture', field: 'Q', label: 'Specific Humidity', unit: 'g/kg', min: 0, max: 20 },
    { id: 'mflux', cat: 'moisture', field: 'MFLUX', label: 'Moisture Flux', unit: 'g/kg·m/s', min: 0, max: 400 },

    { id: 'wind', cat: 'kinematics', field: 'SPD', label: 'Total Wind Speed', unit: 'kt', min: 0, max: 150 },
    { id: 'norm', cat: 'kinematics', field: 'NORM', label: 'Normal Wind (In/Out)', unit: 'kt', min: -100, max: 100 },
    { id: 'along', cat: 'kinematics', field: 'ALONG', label: 'Along-Section Wind + ω', unit: 'kt', min: -100, max: 100 },
    { id: 'shear', cat: 'kinematics', field: 'SHEAR', label: 'Vertical Wind Shear', unit: 'kt/km', min: 0, max: 60 }
);

let activeCategory = 'dynamics';

let panelEl = null;
let canvasEl = null;
let statusEl = null;
let titleEl = null;
let subTitleEl = null;
let onModeChangeCb = null;
let onCloseCb = null;
let lastPayload = null;
let lastMapRef = null;
let hoverState = null;

function lerpColor(stops, t) {
    const clamped = Math.max(0, Math.min(1, t));
    for (let i = 0; i < stops.length - 1; i++) {
        const [p0, c0] = stops[i];
        const [p1, c1] = stops[i + 1];
        if (clamped >= p0 && clamped <= p1) {
            const f = (clamped - p0) / Math.max(1e-6, p1 - p0);
            return [
                Math.round(c0[0] + (c1[0] - c0[0]) * f),
                Math.round(c0[1] + (c1[1] - c0[1]) * f),
                Math.round(c0[2] + (c1[2] - c0[2]) * f)
            ];
        }
    }
    return stops[stops.length - 1][1];
}

const hexRgbCache = new Map();

function hexToRgb(hex, isLight = false) {
    if (!hex || hex === 'transparent') {
        return isLight ? new Array(248, 250, 252) : new Array(19, 24, 34);
    }
    if (hexRgbCache.has(hex)) return hexRgbCache.get(hex);
    const clean = hex.replace('#', '');
    const rgb = new Array(
        parseInt(clean.slice(0, 2), 16) || 0,
        parseInt(clean.slice(2, 4), 16) || 0,
        parseInt(clean.slice(4, 6), 16) || 0
    );
    hexRgbCache.set(hex, rgb);
    return rgb;
}

const MAUE_T_VALS = new Array(
    -40, -39, -38, -37, -36, -35, -34, -33, -32, -31, -30, -29, -28, -27, -26, -25, -24, -23, -22, -21, -20,
    -19, -18, -17, -16, -15, -14, -13, -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0,
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12.5, 13, 13.5, 14, 14.75, 15.5, 16.25, 17, 17.75, 18.5, 19.25, 20,
    20.75, 21.5, 22.25, 23, 23.75, 24.5, 25.25, 26, 26.75, 27.5, 28.25, 29, 29.75, 30.5, 31.25, 32, 32.75, 33.5, 34.25, 35
);

const MAUE_T_HEX = new Array(
    '#eb21d6', '#e528d4', '#df30d2', '#da37cf', '#d43fcd', '#ce46cb', '#c84ec9', '#c355c6', '#bd5dc4', '#b764c2', '#b16cc0',
    '#af6fbf', '#a872bd', '#a175ba', '#9a78b8', '#937bb5', '#8d7eb3', '#8680b1', '#7f83ae', '#7886ac', '#7189a9',
    '#638fa5', '#5988a8', '#4f81ac', '#457ab0', '#316cb8', '#2765bb', '#1d5ebf', '#0950c7', '#0049cb', '#0747cc',
    '#0959d9', '#0a6be7', '#0c7df2', '#0c96f4', '#0daef6', '#0dc7f7', '#0ee0f9', '#0ff9fa', '#0ef6e4', '#0ef1cd',
    '#12e8b5', '#16df9f', '#1ad68b', '#1dd375', '#20d060', '#24ce4d', '#27cb3b', '#2ac82b', '#45d322', '#68df1a',
    '#93ea11', '#c7f609', '#fffe03', '#f7f018', '#efe52d', '#e8dc41', '#e3d453', '#decf65', '#e8bb57', '#eba846',
    '#ee9233', '#f37620', '#f66217', '#f84d0f', '#fb3606', '#e81303', '#d2020e', '#bd0124', '#bd0025', '#b30043',
    '#a8005e', '#9e0075', '#930088', '#7a0089', '#59007e', '#5a098d', '#5b1598', '#5c24a1', '#5e36a7', '#644baa',
    '#6a58a8', '#7166a7', '#7874a6', '#7f82a5'
);

const RH_BANDS = new Array(
    new Array(0, '#78350f'),
    new Array(10, '#92400e'),
    new Array(20, '#b45309'),
    new Array(30, '#d97706'),
    new Array(40, '#f59e0b'),
    new Array(50, '#fde68a'),
    new Array(60, '#e2e8f0'),
    new Array(70, '#6ee7b7'),
    new Array(80, '#10b981'),
    new Array(90, '#047857')
);

const GWCFC_TD_F_STOPS = new Array(
    new Array(-41.0, '#996d4d'),
    new Array(-35.5, '#8e6949'),
    new Array(-27.5, '#7e5f47'),
    new Array(-25.5, '#7b5d43'),
    new Array(-15.5, '#675240'),
    new Array(-13.5, '#634f3d'),
    new Array(-0.5,  '#494136'),
    new Array(0.5,   '#4d4334'),
    new Array(2.5,   '#564c3c'),
    new Array(15.0,  '#847b67'),
    new Array(28.0,  '#bdb89d'),
    new Array(39.5,  '#f4f2d7'),
    new Array(40.5,  '#e6f6e6'),
    new Array(45.5,  '#9cda9b'),
    new Array(49.5,  '#5ec45f'),
    new Array(50.0,  '#30ae30'),
    new Array(51.5,  '#2da32c'),
    new Array(53.5,  '#228e24'),
    new Array(56.5,  '#176e16'),
    new Array(59.5,  '#064e09'),
    new Array(60.0,  '#61a3af'),
    new Array(65.0,  '#39656d'),
    new Array(69.5,  '#132c2b'),
    new Array(70.0,  '#66669a'),
    new Array(75.0,  '#47407c'),
    new Array(79.5,  '#2d1e64'),
    new Array(80.0,  '#724071'),
    new Array(87.5,  '#9a667d'),
    new Array(90.0,  '#a37181')
);

function getMaueTempColor(tempC) {
    if (tempC < -40) return hexToRgb('#f11ad8');
    let chosen = MAUE_T_HEX.at(0);
    for (let i = 0; i < MAUE_T_VALS.length; i++) {
        if (tempC >= MAUE_T_VALS.at(i)) {
            chosen = MAUE_T_HEX.at(i);
        } else {
            break;
        }
    }
    return hexToRgb(chosen);
}

function sampleWindPaletteIndex(kts) {
    const valPts = new Array(0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0);
    const bytePts = new Array(0, 40, 75, 110, 145, 180, 210, 235, 255);
    const v = Math.max(0, Math.min(250, kts));
    for (let j = 0; j < valPts.length - 1; j++) {
        if (v >= valPts.at(j) && v <= valPts.at(j + 1)) {
            const f = (v - valPts.at(j)) / (valPts.at(j + 1) - valPts.at(j));
            return Math.round(bytePts.at(j) + f * (bytePts.at(j + 1) - bytePts.at(j)));
        }
    }
    return 255;
}

// Quiet low-PV bins (0..1.5 calm slate/blue -> 2..4 gold/orange -> 6..12 red/magenta)
const PV_BINS = new Array(
    new Array(0.0,  '#f1f5f9'),
    new Array(0.25, '#e2e8f0'),
    new Array(0.5,  '#cbd5e1'),
    new Array(0.75, '#bae6fd'),
    new Array(1.0,  '#7dd3fc'),
    new Array(1.5,  '#38bdf8'),
    new Array(2.0,  '#fde047'),
    new Array(2.5,  '#facc15'),
    new Array(3.0,  '#fb923c'),
    new Array(4.0,  '#f97316'),
    new Array(5.0,  '#ef4444'),
    new Array(6.5,  '#dc2626'),
    new Array(8.0,  '#a21caf'),
    new Array(10.0, '#701a75'),
    new Array(12.0, '#4a044e')
);

// True -6..+6 K/100km/3h Frontogenesis bins (neutral off-white around 0)
const FRONTO_BINS = new Array(
    new Array(-6.0, '#1e3a8a'),
    new Array(-4.5, '#1d4ed8'),
    new Array(-3.0, '#2563eb'),
    new Array(-2.0, '#3b82f6'),
    new Array(-1.2, '#60a5fa'),
    new Array(-0.6, '#bae6fd'),
    new Array(-0.2, '#f8fafc'),
    new Array(0.2,  '#fef9c3'),
    new Array(0.6,  '#fde047'),
    new Array(1.2,  '#facc15'),
    new Array(2.0,  '#fb923c'),
    new Array(3.0,  '#f97316'),
    new Array(4.5,  '#dc2626'),
    new Array(6.0,  '#7f1d1d')
);

// Clean diverging palette for signed winds (Normal / Along-Section) & Frontogenesis (18 distinct bins)
const DIVERGING_WIND_BINS = new Array(
    new Array(-100, '#312e81'),
    new Array(-85,  '#1e40af'),
    new Array(-70,  '#1d4ed8'),
    new Array(-55,  '#2563eb'),
    new Array(-40,  '#3b82f6'),
    new Array(-25,  '#60a5fa'),
    new Array(-12,  '#bae6fd'),
    new Array(-4,   '#e0f2fe'),
    new Array(4,    '#f8fafc'),
    new Array(12,   '#fef08a'),
    new Array(25,   '#fde047'),
    new Array(40,   '#facc15'),
    new Array(55,   '#fb923c'),
    new Array(70,   '#f97316'),
    new Array(85,   '#ef4444'),
    new Array(100,  '#b91c1c'),
    new Array(120,  '#7f1d1d')
);

function getPaletteSpec(modeId, isLight) {
    const mCfg = MODES.find((m) => m.id === modeId) || MODES.at(0);
    if (modeId === 'temp' || modeId === 'wetbulb') {
        return { kind: 'maue', min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'theta' || modeId === 'thetae') {
        return { kind: 'maue_k', min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'rh') {
        return { kind: 'rh', min: 0, max: 100 };
    }
    if (modeId === 'td') {
        return { kind: 'gwcfc_td', min: -40, max: 32 };
    }
    if (modeId === 'tdd' || modeId === 'vpd') {
        return { kind: 'gwcfc_dry', min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'epv' || modeId === 'sepv') {
        const lightSepv = lightPalettes.SEPV_PALETTE || lightPalettes.SEPV_LIGHT_PALETTE || VO_PALETTE;
        return { kind: 'pal', pal: isLight ? lightSepv : DARK_SEPV_PALETTE, min: -4, max: 4 };
    }
    if (modeId === 'div') {
        const lightAnom = lightPalettes.TEMP_ANOM_PALETTE || lightPalettes.TEMP_ANOMALY_PALETTE || LIGHT_TEMP_ADV_PALETTE;
        const darkAnom = darkPalettes.TEMP_ANOM_DARK_PALETTE || darkPalettes.TEMP_ANOMALY_DARK_PALETTE || DARK_TEMP_ADV_PALETTE;
        return { kind: 'pal', pal: isLight ? lightAnom : darkAnom, min: -15, max: 15 };
    }
    if (modeId === 'norm' || modeId === 'along') {
        return { kind: 'div_wind', min: -100, max: 100 };
    }
    if (modeId === 'omega') {
        return { kind: 'pal', pal: isLight ? LIGHT_OMEGA_PALETTE : DARK_OMEGA_PALETTE, min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'pv') {
        return { kind: 'pv_bins', min: 0, max: 12 };
    }
    if (modeId === 'fronto') {
        return { kind: 'pal', pal: isLight ? LIGHT_TEMP_ADV_PALETTE : DARK_TEMP_ADV_PALETTE, min: -8, max: 8 };
    }
    if (modeId === 'vort') {
        return { kind: 'pal', pal: VO_PALETTE, min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'lapse') {
        // Trim top dark-blue tail (indices > 224) of CAPE_PALETTE so steep lapse rates end on vivid red/magenta
        return { kind: 'pal', pal: CAPE_PALETTE.slice(0, 224), min: 4.5, max: 10.0 };
    }
    if (modeId === 'q' || modeId === 'mflux') {
        return { kind: 'pal', pal: IVT_PALETTE, min: mCfg.min, max: mCfg.max };
    }
    if (modeId === 'wind' || modeId === 'shear') {
        return { kind: 'pal', pal: isLight ? LIGHT_W500_PALETTE : DARK_W500_PALETTE, min: mCfg.min, max: mCfg.max };
    }
    return { kind: 'pal', pal: isLight ? LIGHT_TEMP_ADV_PALETTE : DARK_TEMP_ADV_PALETTE, min: mCfg.min, max: mCfg.max };
}

function getModeColor(modeId, val) {
    const isLight = document.body.classList.contains('light-mode');
    const spec = getPaletteSpec(modeId, isLight);

    if (spec.kind === 'maue') {
        return getMaueTempColor(val);
    }
    if (spec.kind === 'maue_k') {
        // Map 265K..365K linearly across the 85-color Maue thermal table
        const norm = Math.max(0, Math.min(1, (val - spec.min) / Math.max(1, spec.max - spec.min)));
        const idx = Math.min(MAUE_T_HEX.length - 1, Math.floor(norm * MAUE_T_HEX.length));
        return hexToRgb(MAUE_T_HEX.at(idx), isLight);
    }
    if (spec.kind === 'pv_bins') {
        let chosen = PV_BINS.at(0).at(1);
        for (let i = 0; i < PV_BINS.length; i++) {
            if (val >= PV_BINS.at(i).at(0)) chosen = PV_BINS.at(i).at(1);
            else break;
        }
        return hexToRgb(chosen, isLight);
    }
    if (spec.kind === 'fronto_bins') {
        let chosen = FRONTO_BINS.at(0).at(1);
        for (let i = 0; i < FRONTO_BINS.length; i++) {
            if (val >= FRONTO_BINS.at(i).at(0)) chosen = FRONTO_BINS.at(i).at(1);
            else break;
        }
        return hexToRgb(chosen, isLight);
    }
    if (spec.kind === 'div_wind') {
        let chosen = DIVERGING_WIND_BINS.at(0).at(1);
        for (let i = 0; i < DIVERGING_WIND_BINS.length; i++) {
            if (val >= DIVERGING_WIND_BINS.at(i).at(0)) chosen = DIVERGING_WIND_BINS.at(i).at(1);
            else break;
        }
        return hexToRgb(chosen, isLight);
    }
    if (spec.kind === 'gwcfc_td') {
        const tempF = (val * 9) / 5 + 32;
        let chosen = GWCFC_TD_F_STOPS.at(0).at(1);
        for (let i = 0; i < GWCFC_TD_F_STOPS.length; i++) {
            if (tempF >= GWCFC_TD_F_STOPS.at(i).at(0)) chosen = GWCFC_TD_F_STOPS.at(i).at(1);
            else break;
        }
        return hexToRgb(chosen, isLight);
    }
    if (spec.kind === 'gwcfc_dry') {
        const revStops = GWCFC_TD_F_STOPS.slice(0, 24).reverse();
        const norm = Math.max(0, Math.min(1, (val - spec.min) / Math.max(1e-6, spec.max - spec.min)));
        const idx = Math.min(revStops.length - 1, Math.floor(norm * revStops.length));
        return hexToRgb(revStops.at(idx).at(1), isLight);
    }
    if (spec.kind === 'rh') {
        let rhHex = RH_BANDS.at(0).at(1);
        for (let i = 0; i < RH_BANDS.length; i++) {
            if (val >= RH_BANDS.at(i).at(0)) rhHex = RH_BANDS.at(i).at(1);
            else break;
        }
        return hexToRgb(rhHex, isLight);
    }
    if (modeId === 'wind') {
        const idx = sampleWindPaletteIndex(val);
        return hexToRgb(spec.pal.at(idx), isLight);
    }
    if (!spec || !spec.pal || !spec.pal.length) {
        return isLight ? new Array(226, 232, 240) : new Array(30, 41, 59);
    }
    const maxIdx = spec.pal.length - 1;
    const safeVal = Number.isFinite(val) ? val : spec.min;
    const norm = Math.max(0, Math.min(1, (safeVal - spec.min) / Math.max(1e-6, spec.max - spec.min)));
    const idx = Math.min(maxIdx, Math.floor(norm * maxIdx));
    return hexToRgb(spec.pal.at(idx), isLight);
}

function drawWindBarb(ctx, x, y, uKt, vKt, color) {
    const spd = Math.hypot(uKt, vKt);
    if (spd < 2.5) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.stroke();
        return;
    }
    const len = 20;
    const ang = Math.atan2(-vKt, -uKt);
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const perpX = -sin, perpY = cos;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + cos * len, y + sin * len);
    ctx.stroke();

    let rem = Math.round(spd / 5) * 5;
    let pos = len;
    while (rem >= 50) {
        ctx.beginPath();
        ctx.moveTo(x + cos * pos, y + sin * pos);
        ctx.lineTo(x + cos * (pos - 2.5) + perpX * 8, y + sin * (pos - 2.5) + perpY * 8);
        ctx.lineTo(x + cos * (pos - 5), y + sin * (pos - 5));
        ctx.closePath();
        ctx.fill();
        rem -= 50;
        pos -= 6.5;
    }
    while (rem >= 10) {
        ctx.beginPath();
        ctx.moveTo(x + cos * pos, y + sin * pos);
        ctx.lineTo(x + cos * (pos + 1.5) + perpX * 8, y + sin * (pos + 1.5) + perpY * 8);
        ctx.stroke();
        rem -= 10;
        pos -= 3.5;
    }
    if (rem >= 5) {
        ctx.beginPath();
        ctx.moveTo(x + cos * pos, y + sin * pos);
        ctx.lineTo(x + cos * (pos + 0.8) + perpX * 4.5, y + sin * (pos + 0.8) + perpY * 4.5);
        ctx.stroke();
    }
    ctx.restore();
}

function drawCirculationArrow(ctx, x, y, alongKt, omegaUbs, color) {
    // Scale horizontal along-section wind (kt) and vertical motion (-omega = upward)
    const dx = Math.max(-26, Math.min(26, alongKt * 0.32));
    const dy = Math.max(-24, Math.min(24, omegaUbs * 1.6));
    const len = Math.hypot(dx, dy);
    if (len < 3) return;

    const ex = x + dx;
    const ey = y + dy;
    const ang = Math.atan2(dy, dx);
    const headLen = Math.min(7, Math.max(4.5, len * 0.35));

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - headLen * Math.cos(ang - 0.45), ey - headLen * Math.sin(ang - 0.45));
    ctx.lineTo(ex - headLen * Math.cos(ang + 0.45), ey - headLen * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawNormalSymbol(ctx, x, y, normKt, color) {
    const mag = Math.abs(normKt);
    if (mag < 8) return;
    const r = Math.min(8.5, Math.max(3.5, mag / 12));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    if (normKt > 0) {
        // Into page: X inside circle
        const d = r * 0.68;
        ctx.beginPath();
        ctx.moveTo(x - d, y - d);
        ctx.lineTo(x + d, y + d);
        ctx.moveTo(x + d, y - d);
        ctx.lineTo(x - d, y + d);
        ctx.stroke();
    } else {
        // Out of page: center dot inside circle
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.6, r * 0.28), 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}
// js/components/crossSectionPanel.js (PART 2 OF 3)
function drawMarchingContours(ctx, grid, rows, cols, plotX, plotY, plotW, plotH, levels, strokeStyle, lineWidth = 1.1, labelStep = 2, unitSuffix = '') {
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.fillStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.font = 'bold 10px Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const dx = plotW / (cols - 1);
    const dy = plotH / (rows - 1);

    levels.forEach((iso, isoIdx) => {
        const segs = [];
        for (let r = 0; r < rows - 1; r++) {
            for (let c = 0; c < cols - 1; c++) {
                const v00 = grid[r][c];
                const v10 = grid[r][c + 1];
                const v11 = grid[r + 1][c + 1];
                const v01 = grid[r + 1][c];
                if (isNaN(v00) || isNaN(v10) || isNaN(v11) || isNaN(v01)) continue;

                const mask = (v00 >= iso ? 1 : 0) | (v10 >= iso ? 2 : 0) | (v11 >= iso ? 4 : 0) | (v01 >= iso ? 8 : 0);
                if (mask === 0 || mask === 15) continue;

                const interp = (a, b) => (Math.abs(b - a) < 1e-6 ? 0.5 : (iso - a) / (b - a));
                const top = [plotX + (c + interp(v00, v10)) * dx, plotY + r * dy];
                const right = [plotX + (c + 1) * dx, plotY + (r + interp(v10, v11)) * dy];
                const bot = [plotX + (c + interp(v01, v11)) * dx, plotY + (r + 1) * dy];
                const left = [plotX + c * dx, plotY + (r + interp(v00, v01)) * dy];

                if (mask === 1 || mask === 14) segs.push([left, top]);
                else if (mask === 2 || mask === 13) segs.push([top, right]);
                else if (mask === 3 || mask === 12) segs.push([left, right]);
                else if (mask === 4 || mask === 11) segs.push([right, bot]);
                else if (mask === 6 || mask === 9) segs.push([top, bot]);
                else if (mask === 7 || mask === 8) segs.push([left, bot]);
                else if (mask === 5) { segs.push([left, top]); segs.push([right, bot]); }
                else if (mask === 10) { segs.push([top, right]); segs.push([left, bot]); }
            }
        }

        if (lineWidth >= 2.0) {
            ctx.save();
            ctx.strokeStyle = strokeStyle === '#ffffff' ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)';
            ctx.lineWidth = lineWidth + 1.8;
            ctx.beginPath();
            for (const s of segs) {
                ctx.moveTo(s[0][0], s[0][1]);
                ctx.lineTo(s[1][0], s[1][1]);
            }
            ctx.stroke();
            ctx.restore();
        }

        ctx.beginPath();
        for (const s of segs) {
            ctx.moveTo(s[0][0], s[0][1]);
            ctx.lineTo(s[1][0], s[1][1]);
        }
        ctx.stroke();

        if (segs.length > 10 && isoIdx % labelStep === 0) {
            const mid = segs[Math.floor(segs.length * 0.45)];
            const lx = (mid[0][0] + mid[1][0]) * 0.5;
            const ly = (mid[0][1] + mid[1][1]) * 0.5;
            const numStr = String(Math.round(iso * 10) / 10);
            const txt = typeof unitSuffix === 'string' && unitSuffix ? `${numStr}${unitSuffix}` : numStr;
            const w = ctx.measureText(txt).width + 6;
            ctx.fillStyle = document.body.classList.contains('light-mode') ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.82)';
            ctx.fillRect(lx - w / 2, ly - 7, w, 14);
            ctx.fillStyle = strokeStyle;
            ctx.fillText(txt, lx, ly);
        }
    });
    ctx.restore();
}

let insetCanvasEl = null;

let cachedMapImg = null;
let cachedMapSnapKey = '';
let isCapturingSnap = false;

function captureMapSnapshot(mapRef) {
    if (!mapRef || isCapturingSnap) return;
    const key = `${mapRef.getCenter().lng.toFixed(2)}_${mapRef.getCenter().lat.toFixed(2)}_${mapRef.getZoom().toFixed(2)}_${stateManager.activeModel}_${stateManager.activeParam}_${stateManager.currentStepIndex}`;
    if (cachedMapImg && cachedMapSnapKey === key) return;
    isCapturingSnap = true;
    mapRef.once('render', () => {
        try {
            const mc = mapRef.getCanvas();
            const dataUrl = mc.toDataURL('image/jpeg', 0.88);
            const img = new Image();
            img.onload = () => {
                cachedMapImg = img;
                cachedMapSnapKey = key;
                isCapturingSnap = false;
                renderHeaderInsetMap();
            };
            img.onerror = () => { isCapturingSnap = false; };
            img.src = dataUrl;
        } catch (e) {
            isCapturingSnap = false;
        }
    });
    mapRef.triggerRepaint();
}

function renderHeaderInsetMap() {
    if (!insetCanvasEl || !lastMapRef || !lastPayload?.pts || lastPayload.pts.length < 2) return;
    captureMapSnapshot(lastMapRef);
    const pts = lastPayload.pts;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = insetCanvasEl.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || 184));
    const h = Math.max(80, Math.round(rect.height || 124));
    if (insetCanvasEl.width !== w * dpr || insetCanvasEl.height !== h * dpr) {
        insetCanvasEl.width = w * dpr;
        insetCanvasEl.height = h * dpr;
    }

    const ctx = insetCanvasEl.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isLight = document.body.classList.contains('light-mode');
    ctx.fillStyle = isLight ? '#e2e8f0' : '#0f172a';
    ctx.fillRect(0, 0, w, h);

    try {
        const liveCanvas = lastMapRef.getCanvas();
        const mc = cachedMapImg || liveCanvas;
        const cssW = Math.max(1, liveCanvas.clientWidth);
        const cssH = Math.max(1, liveCanvas.clientHeight);
        const scaleX = (mc.width || liveCanvas.width) / cssW;
        const scaleY = (mc.height || liveCanvas.height) / cssH;

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        const projPts = pts.map((pt) => {
            const pr = lastMapRef.project([pt.lng, pt.lat]);
            if (pr.x < minX) minX = pr.x;
            if (pr.x > maxX) maxX = pr.x;
            if (pr.y < minY) minY = pr.y;
            if (pr.y > maxY) maxY = pr.y;
            return new Array(pr.x, pr.y);
        });

        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const aspect = w / h;

        const rawW = Math.max(maxX - minX, 90) * 1.45;
        const rawH = Math.max(maxY - minY, 60) * 1.45;
        let spanW = Math.min(cssW, Math.max(rawW, rawH * aspect));
        let spanH = spanW / aspect;
        if (spanH > cssH) {
            spanH = cssH;
            spanW = spanH * aspect;
        }

        const sx = Math.max(0, Math.min(cssW - spanW, cx - spanW * 0.5));
        const sy = Math.max(0, Math.min(cssH - spanH, cy - spanH * 0.5));

        ctx.drawImage(
            mc,
            sx * scaleX,
            sy * scaleY,
            spanW * scaleX,
            spanH * scaleY,
            0,
            0,
            w,
            h
        );

        const toBox = (idx) => {
            const p = projPts[idx];
            return new Array(
                ((p[0] - sx) / spanW) * w,
                ((p[1] - sy) / spanH) * h
            );
        };

        // Draw A -> B transect line
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < projPts.length; i++) {
            const xy = toBox(i);
            if (i === 0) ctx.moveTo(xy[0], xy[1]);
            else ctx.lineTo(xy[0], xy[1]);
        }
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 4.0;
        ctx.stroke();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Draw A and B endpoint pins
        const drawPin = (xy, label) => {
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(xy[0], xy[1], 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 9px Roboto, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, xy[0], xy[1] + 0.5);
        };
        drawPin(toBox(0), 'A');
        drawPin(toBox(projPts.length - 1), 'B');

        // Draw live yellow hover locator dot
        if (hoverState && hoverState.colIdx >= 0 && hoverState.colIdx < projPts.length) {
            const hxy = toBox(hoverState.colIdx);
            ctx.fillStyle = '#facc15';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(hxy[0], hxy[1], 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    } catch (e) {}
}

// js/components/crossSectionPanel.js (PART 3 OF 3)
function drawCanvas() {
    if (!canvasEl || !lastPayload) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || 780));
    const h = Math.max(240, Math.round(rect.height || 360));
    if (canvasEl.width !== w * dpr || canvasEl.height !== h * dpr) {
        canvasEl.width = w * dpr;
        canvasEl.height = h * dpr;
    }

    const ctx = canvasEl.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isLight = document.body.classList.contains('light-mode');
    ctx.fillStyle = isLight ? '#ffffff' : '#0f131a';
    ctx.fillRect(0, 0, w, h);

    const padL = 54, padR = 66, padT = 26, padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const pBot = 1000, pTop = 100;
    const lnBot = Math.log(pBot), lnTop = Math.log(pTop);
    const pToY = (p) => padT + ((Math.log(Math.max(pTop, Math.min(pBot, p))) - lnTop) / (lnBot - lnTop)) * plotH;
    const yToP = (y) => Math.exp(lnTop + ((y - padT) / plotH) * (lnBot - lnTop));

    const { pts, totalKm, levels, sfcP, fields, mode } = lastPayload;
    const cols = pts.length;
    const modeCfg = MODES.find((m) => m.id === mode) || MODES.at(0);
    const scalarGrid = fields[modeCfg.field] || fields.PV;

    // Top legend strip inside canvas (visible both live and in Save Image exports)
    ctx.save();
    ctx.fillStyle = isLight ? '#334155' : '#94a3b8';
    ctx.font = '600 10.5px Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(describeChartLegend(mode), padL, 12);
    ctx.restore();

    // 1) Coarse 96-row grid for fast Marching Squares contours
    const R = 96;
    const regGrid = Array.from({ length: R }, () => new Float32Array(cols));
    const thReg = Array.from({ length: R }, () => new Float32Array(cols));

    for (let r = 0; r < R; r++) {
        const p = yToP(padT + (r / (R - 1)) * plotH);
        let k1 = 1;
        while (k1 < levels.length - 1 && levels[k1] > p) k1++;
        const k0 = Math.max(0, k1 - 1);
        const f = Math.abs(levels[k1] - levels[k0]) < 1e-4 ? 0 : (levels[k0] - p) / (levels[k0] - levels[k1]);

        for (let c = 0; c < cols; c++) {
            regGrid[r][c] = scalarGrid[k0][c] * (1 - f) + scalarGrid[k1][c] * f;
            thReg[r][c] = fields.TH[k0][c] * (1 - f) + fields.TH[k1][c] * f;
        }
    }

    // 2) Full-resolution (plotW x plotH) bilinear scalar interpolation + crisp stepped bin lookup
    // Produces razor-sharp, smooth curved boundaries between bins with zero pixelation or blending
    const pw = Math.max(1, Math.round(plotW));
    const ph = Math.max(1, Math.round(plotH));
    const hiImg = ctx.createImageData(pw, ph);
    const hiData = hiImg.data;

    // Precompute a 1024-entry RGB LUT once per frame so 1M+ full-screen pixels render in <4ms
    const lutSize = 1024;
    const lutMin = modeCfg.min;
    const lutMax = modeCfg.max;
    const lutSpan = Math.max(1e-6, lutMax - lutMin);
    const lutR = new Uint8Array(lutSize);
    const lutG = new Uint8Array(lutSize);
    const lutB = new Uint8Array(lutSize);
    for (let li = 0; li < lutSize; li++) {
        const sampleV = lutMin + (li / (lutSize - 1)) * lutSpan;
        const rgb = getModeColor(mode, sampleV);
        lutR[li] = rgb[0];
        lutG[li] = rgb[1];
        lutB[li] = rgb[2];
    }

    for (let py = 0; py < ph; py++) {
        const gy = (py / Math.max(1, ph - 1)) * (R - 1);
        const r0 = Math.floor(gy);
        const r1 = Math.min(R - 1, r0 + 1);
        const fy = gy - r0;
        const row0 = regGrid[r0];
        const row1 = regGrid[r1];

        for (let px = 0; px < pw; px++) {
            const gx = (px / Math.max(1, pw - 1)) * (cols - 1);
            const c0 = Math.floor(gx);
            const c1 = Math.min(cols - 1, c0 + 1);
            const fx = gx - c0;

            const top = row0[c0] * (1 - fx) + row0[c1] * fx;
            const bot = row1[c0] * (1 - fx) + row1[c1] * fx;
            const val = top * (1 - fy) + bot * fy;

            const norm = Number.isFinite(val) ? Math.max(0, Math.min(1, (val - lutMin) / lutSpan)) : 0;
            const lIdx = Math.min(lutSize - 1, (norm * (lutSize - 1)) | 0);
            const idx = (py * pw + px) * 4;
            hiData[idx] = lutR[lIdx];
            hiData[idx + 1] = lutG[lIdx];
            hiData[idx + 2] = lutB[lIdx];
            hiData[idx + 3] = 255;
        }
    }

    const off = document.createElement('canvas');
    off.width = pw;
    off.height = ph;
    off.getContext('2d').putImageData(hiImg, 0, 0);
    ctx.drawImage(off, padL, padT, plotW, plotH);

    // Helper to resample any vertical field onto the R x cols log-pressure grid
    const resampleToReg = (srcField) => Array.from({ length: R }, (_, r) => {
        const p = yToP(padT + (r / (R - 1)) * plotH);
        let k1 = 1;
        while (k1 < levels.length - 1 && levels[k1] > p) k1++;
        const k0 = Math.max(0, k1 - 1);
        const f = Math.abs(levels[k1] - levels[k0]) < 1e-4 ? 0 : (levels[k0] - p) / (levels[k0] - levels[k1]);
        const row = new Float32Array(cols);
        for (let c = 0; c < cols; c++) row[c] = srcField[k0][c] * (1 - f) + srcField[k1][c] * f;
        return row;
    });

    // Overlay Isentropes (theta in K) + Primary Contours
    if (mode !== 'fronto') {
        drawMarchingContours(ctx, thReg, R, cols, padL, padT, plotW, plotH, new Array(270, 280, 290, 300, 310, 320, 330, 340, 350, 360), isLight ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.45)', 1.0, 2, 'K');
    }
    if (mode === 'pv') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, new Array(2.0), '#dc2626', 2.2, 1, ' PVU');
    } else if (mode === 'temp') {
        const tempIsos = new Array(30, 20, 10, 0, -6, -8, -10, -15, -20, -30);
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, tempIsos, isLight ? '#0f172a' : '#ffffff', 2.4, 1, '°C');
    } else if (mode === 'wetbulb') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, new Array(0, -12, -18), '#38bdf8', 2.2, 1, '°C');
    } else if (mode === 'norm' || mode === 'along') {
        const windIsos = new Array(-90, -75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75, 90);
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, windIsos, isLight ? '#0f172a' : '#ffffff', 1.6, 1, ' kt');
    } else if (mode === 'fronto') {
        const theReg = resampleToReg(fields.THE);
        const fgenReg = resampleToReg(fields.FRONTO);
        const tReg = resampleToReg(fields.T);
        const theIsos = new Array(280, 284, 288, 292, 296, 300, 304, 308, 312, 316, 320, 325, 330, 335, 340);
        drawMarchingContours(ctx, theReg, R, cols, padL, padT, plotW, plotH, theIsos, isLight ? 'rgba(15,23,42,0.42)' : 'rgba(255,255,255,0.42)', 1.0, 2, 'K');
        drawMarchingContours(ctx, tReg, R, cols, padL, padT, plotW, plotH, new Array(0, -12, -18), '#0284c7', 1.7, 1, '°C');
        const fgenIsos = new Array(0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0, 20.0, 25.0, 30.0);
        drawMarchingContours(ctx, fgenReg, R, cols, padL, padT, plotW, plotH, fgenIsos, '#c026d3', 2.0, 1, '');
    } else if (mode === 'theta' || mode === 'thetae') {
        const kIsos = new Array(272, 276, 280, 284, 288, 292, 296, 300, 304, 308, 312, 316, 320, 325, 330, 335, 340, 345, 350);
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, kIsos, isLight ? '#0f172a' : '#ffffff', 1.6, 1, 'K');
    } else if (mode === 'tadv' || mode === 'omega' || mode === 'div' || mode === 'epv' || mode === 'sepv') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, new Array(0), isLight ? '#0f172a' : '#ffffff', 2.0, 1, '');
    } else if (mode === 'td') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, new Array(15, 10, 5, 0, -10, -20), isLight ? '#0f172a' : '#ffffff', 2.0, 1, '°C');
    }

    // Wind symbols: Circulation Arrows (along), X/O In-Out Markers (norm), or Standard Wind Barbs
    const barbColor = isLight ? '#0f172a' : '#f8fafc';
    const colStride = mode === 'along' ? 12 : 16;
    const lvlStride = mode === 'along' ? 1 : 2;
    for (let k = 0; k < levels.length; k += lvlStride) {
        if (levels[k] < pTop || levels[k] > pBot) continue;
        const y = pToY(levels[k]);
        for (let c = 8; c < cols - 8; c += colStride) {
            if (levels[k] > sfcP[c]) continue;
            const x = padL + (c / (cols - 1)) * plotW;
            if (mode === 'along') {
                drawCirculationArrow(ctx, x, y, fields.ALONG[k][c], fields.W[k][c], barbColor);
            } else if (mode === 'norm') {
                drawNormalSymbol(ctx, x, y, fields.NORM[k][c], barbColor);
            } else {
                drawWindBarb(ctx, x, y, fields.U[k][c] * 1.94384, fields.V[k][c] * 1.94384, barbColor);
            }
        }
    }

    // Terrain mask from surface pressure (sp)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    for (let c = 0; c < cols; c++) {
        const x = padL + (c / (cols - 1)) * plotW;
        const y = Math.min(padT + plotH, pToY(sfcP[c]));
        ctx.lineTo(x, y);
    }
    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.closePath();
    ctx.fillStyle = isLight ? '#64748b' : '#334155';
    ctx.fill();
    ctx.strokeStyle = isLight ? '#1e293b' : '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Axes & Pressure Ticks
    ctx.strokeStyle = isLight ? '#94a3b8' : '#475569';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.font = '600 11px Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    new Array(1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100).forEach((p) => {
        const y = pToY(p);
        ctx.fillText(`${p}`, padL - 6, y);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + 4, y);
        ctx.stroke();
    });

    // Bottom Distance Axis (A -> km -> B)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('A', padL, padT + plotH + 8);
    ctx.fillText('B', padL + plotW, padT + plotH + 8);
    const rawStep = Math.max(50, totalKm / 5);
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const stepKm = Math.ceil(rawStep / mag) * mag;
    for (let d = stepKm; d < totalKm - stepKm * 0.55; d += stepKm) {
        const x = padL + (d / totalKm) * plotW;
        ctx.fillText(`${Math.round(d)} km`, x, padT + plotH + 8);
    }

    // Right Vertical Colorbar — every single color in the active palette, spaced evenly
    const cbX = padL + plotW + 10, cbW = 14;
    const buildPaletteEntries = () => {
        const spec = getPaletteSpec(mode, isLight);
        if (spec.kind === 'maue') {
            const entries = new Array();
            for (let i = 0; i < MAUE_T_VALS.length; i++) {
                const v = MAUE_T_VALS.at(i);
                if (v >= spec.min && v <= spec.max) {
                    entries.push(new Array(v, MAUE_T_HEX.at(i)));
                }
            }
            return entries;
        }
        if (spec.kind === 'maue_k') {
            const entries = new Array();
            for (let i = 0; i < MAUE_T_HEX.length; i++) {
                const v = spec.min + (i / (MAUE_T_HEX.length - 1)) * (spec.max - spec.min);
                entries.push(new Array(v, MAUE_T_HEX.at(i)));
            }
            return entries;
        }
        if (spec.kind === 'pv_bins') {
            return PV_BINS.map((pair) => new Array(pair.at(0), pair.at(1)));
        }
        if (spec.kind === 'fronto_bins') {
            return FRONTO_BINS.map((pair) => new Array(pair.at(0), pair.at(1)));
        }
        if (spec.kind === 'div_wind') {
            return DIVERGING_WIND_BINS.map((pair) => new Array(pair.at(0), pair.at(1)));
        }
        if (spec.kind === 'gwcfc_td') {
            return GWCFC_TD_F_STOPS.map((pair) => new Array(((pair.at(0) - 32) * 5) / 9, pair.at(1)));
        }
        if (spec.kind === 'gwcfc_dry') {
            const revStops = GWCFC_TD_F_STOPS.slice(0, 24).reverse();
            return revStops.map((pair, idx) => {
                const v = spec.min + (idx / Math.max(1, revStops.length - 1)) * (spec.max - spec.min);
                return new Array(v, pair.at(1));
            });
        }
        if (spec.kind === 'rh') {
            return RH_BANDS.map((pair) => new Array(pair.at(0), pair.at(1)));
        }
        const pal = spec.pal;
        const entries = new Array();
        let lastHex = null;
        for (let idx = 0; idx < pal.length; idx++) {
            const hex = pal.at(idx);
            if (hex !== lastHex) {
                const v = spec.min + (idx / Math.max(1, pal.length - 1)) * (spec.max - spec.min);
                entries.push(new Array(v, hex));
                lastHex = hex;
            }
        }
        return entries;
    };

    const entries = buildPaletteEntries();
    const nEntries = entries.length;
    const sliceH = plotH / nEntries;

    for (let b = 0; b < nEntries; b++) {
        // Top of bar = highest value, bottom = lowest value
        const pair = entries.at(nEntries - 1 - b);
        const rgb = hexToRgb(pair.at(1), isLight);
        ctx.fillStyle = `rgb(${rgb.at(0)},${rgb.at(1)},${rgb.at(2)})`;
        ctx.fillRect(cbX, padT + b * sliceH, cbW, Math.ceil(sliceH));
    }

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1;
    ctx.strokeRect(cbX, padT, cbW, plotH);

    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px Roboto, sans-serif';
    const targetTicks = 11;
    const stepIdx = Math.max(1, Math.floor((nEntries - 1) / targetTicks));
    for (let i = 0; i < nEntries; i += stepIdx) {
        const pair = entries.at(nEntries - 1 - i);
        const val = pair.at(0);
        const y = padT + (i + 0.5) * sliceH;
        const rounded = Math.round(val * 10) / 10;
        const fmt = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
        ctx.fillText(fmt, cbX + cbW + 5, y);
    }

    // Interactive Hover Readout
    if (hoverState && hoverState.x >= padL && hoverState.x <= padL + plotW && hoverState.y >= padT && hoverState.y <= padT + plotH) {
        const colIdx = Math.max(0, Math.min(cols - 1, Math.round(((hoverState.x - padL) / plotW) * (cols - 1))));
        const rowIdx = Math.max(0, Math.min(R - 1, Math.round(((hoverState.y - padT) / plotH) * (R - 1))));
        hoverState.colIdx = colIdx;
        const hP = Math.round(yToP(hoverState.y));
        const hVal = regGrid[rowIdx][colIdx];

        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(hoverState.x, padT);
        ctx.lineTo(hoverState.x, padT + plotH);
        ctx.moveTo(padL, hoverState.y);
        ctx.lineTo(padL + plotW, hoverState.y);
        ctx.stroke();

        let extraFronto = '';
        if (mode === 'fronto' && fields.FRONTO) {
            const hp = yToP(hoverState.y);
            let k1 = 1;
            while (k1 < levels.length - 1 && levels[k1] > hp) k1++;
            const k0 = Math.max(0, k1 - 1);
            const f = Math.abs(levels[k1] - levels[k0]) < 1e-4 ? 0 : (levels[k0] - hp) / (levels[k0] - levels[k1]);
            const fgVal = fields.FRONTO[k0][colIdx] * (1 - f) + fields.FRONTO[k1][colIdx] * f;
            extraFronto = ` · FGEN: ${fgVal.toFixed(2)} K/100km/3h`;
        }
        const tip = `${hP} hPa · ${hVal.toFixed(1)} ${modeCfg.unit}${extraFronto}`;
        ctx.font = 'bold 11px Roboto, sans-serif';
        const tw = ctx.measureText(tip).width + 12;
        const tx = Math.min(padL + plotW - tw - 4, hoverState.x + 8);
        const ty = Math.max(padT + 4, hoverState.y - 24);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(tx, ty, tw, 20);
        ctx.fillStyle = '#facc15';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tip, tx + 6, ty + 10);
        ctx.restore();
    }
    renderHeaderInsetMap();
}

function ensurePanel() {
    if (panelEl) return;
    panelEl = document.createElement('aside');
    panelEl.className = 'xsect-panel';
    panelEl.style.display = 'none';
    panelEl.innerHTML = `
        <div class="xsect-panel-header">
            <div class="xsect-panel-title-wrap">
                <span id="xsect-title" class="xsect-panel-title">Cross Section</span>
                <span id="xsect-subtitle" class="xsect-panel-subtitle"></span>
            </div>
            <div class="xsect-panel-actions">
                <button type="button" id="btn-xsect-expand" class="ctrl-btn" title="Expand / Restore Full Screen">⛶</button>
                <button type="button" id="btn-xsect-save" class="xsect-save-btn">Save image</button>
                <button type="button" id="btn-xsect-close" class="ctrl-btn close-btn" title="Close Cross Section">✕</button>
            </div>
        </div>
        <div class="xsect-top-strip">
            <div class="xsect-selector-stack">
                <div id="xsect-cat-bar" class="xsect-cat-bar">
                    ${CATEGORIES.map((c) => `<button type="button" class="xsect-cat-tab" data-xcat="${c.id}">${c.label}</button>`).join('')}
                </div>
                <div id="xsect-mode-bar" class="xsect-mode-bar"></div>
            </div>
            <div class="xsect-inset-card" title="Transect locator">
                <canvas id="xsect-inset-canvas"></canvas>
            </div>
        </div>
        <div class="xsect-canvas-wrap">
            <canvas id="xsect-canvas"></canvas>
            <div id="xsect-status" class="xsect-status-overlay" style="display: none;"></div>
        </div>
    `;
    document.body.appendChild(panelEl);

    new MutationObserver(() => {
        if (panelEl && panelEl.style.display !== 'none' && lastPayload) {
            cachedMapSnapKey = '';
            drawCanvas();
        }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

    titleEl = panelEl.querySelector('#xsect-title');
    subTitleEl = panelEl.querySelector('#xsect-subtitle');
    canvasEl = panelEl.querySelector('#xsect-canvas');
    insetCanvasEl = panelEl.querySelector('#xsect-inset-canvas');
    statusEl = panelEl.querySelector('#xsect-status');

    const toggleExpand = () => {
        if (!panelEl) return;
        const expanding = !panelEl.classList.contains('xsect-expanded');
        panelEl.classList.toggle('xsect-expanded', expanding);
        if (expanding) {
            panelEl.style.left = '';
            panelEl.style.top = '';
            panelEl.style.transform = '';
        }
        const expBtn = panelEl.querySelector('#btn-xsect-expand');
        if (expBtn) expBtn.textContent = expanding ? '🗗' : '⛶';
        requestAnimationFrame(() => drawCanvas());
    };

    panelEl.querySelector('#btn-xsect-expand')?.addEventListener('click', toggleExpand);
    canvasEl.style.cursor = 'zoom-in';
    canvasEl.addEventListener('click', () => {
        toggleExpand();
        canvasEl.style.cursor = panelEl.classList.contains('xsect-expanded') ? 'zoom-out' : 'zoom-in';
    });

    panelEl.querySelector('#btn-xsect-close').addEventListener('click', () => {
        panelEl.classList.remove('xsect-expanded');
        onCloseCb?.();
    });
    panelEl.querySelector('#btn-xsect-save').addEventListener('click', () => {
        if (!canvasEl) return;
        const a = document.createElement('a');
        a.download = `baroclinic_xsect_${(stateManager.activeModel || 'gfs')}_f${String(lastPayload?.step || 0).padStart(3, '0')}.png`;
        a.href = canvasEl.toDataURL('image/png');
        a.click();
    });

    panelEl.querySelectorAll('[data-xcat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeCategory = btn.dataset.xcat;
            renderModeSelector(lastPayload?.mode || 'pv');
        });
    });

    canvasEl.addEventListener('mousemove', (e) => {
        const r = canvasEl.getBoundingClientRect();
        hoverState = { x: e.clientX - r.left, y: e.clientY - r.top, colIdx: -1 };
        drawCanvas();
    });
    canvasEl.addEventListener('mouseleave', () => {
        hoverState = null;
        drawCanvas();
    });

    const hdr = panelEl.querySelector('.xsect-panel-header');
    hdr.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        const rect = panelEl.getBoundingClientRect();
        panelEl.style.transform = 'none';
        panelEl.style.left = `${rect.left}px`;
        panelEl.style.top = `${rect.top}px`;
        const ox = e.clientX - rect.left, oy = e.clientY - rect.top;
        const onMove = (me) => {
            panelEl.style.left = `${Math.max(8, Math.min(window.innerWidth - rect.width - 8, me.clientX - ox))}px`;
            panelEl.style.top = `${Math.max(48, Math.min(window.innerHeight - 120, me.clientY - oy))}px`;
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    });
}

function renderModeSelector(activeMode, syncCategory = false) {
    if (!panelEl) return;
    if (syncCategory) {
        const found = MODES.find((m) => m.id === activeMode);
        if (found) activeCategory = found.cat;
    }

    panelEl.querySelectorAll('[data-xcat]').forEach((b) => {
        b.classList.toggle('active', b.dataset.xcat === activeCategory);
    });

    const modeBar = panelEl.querySelector('#xsect-mode-bar');
    if (!modeBar) return;
    const filtered = MODES.filter((m) => m.cat === activeCategory);
    modeBar.innerHTML = filtered
        .map((m) => `<button type="button" class="xsect-mode-pill ${m.id === activeMode ? 'active' : ''}" data-xmode="${m.id}">${m.label}</button>`)
        .join('');
    modeBar.querySelectorAll('[data-xmode]').forEach((btn) => {
        btn.addEventListener('click', () => onModeChangeCb?.(btn.dataset.xmode));
    });
}

export function openCrossSectionPanel(activeMode) {
    ensurePanel();
    panelEl.style.display = 'flex';
    renderModeSelector(activeMode, true);
}

export function closeCrossSectionPanel() {
    if (panelEl) panelEl.style.display = 'none';
    lastPayload = null;
}

export function setCrossSectionLoading() {
    ensurePanel();
    if (statusEl) {
        statusEl.textContent = 'Loading vertical atmosphere cube...';
        statusEl.style.display = 'flex';
    }
}

export function setCrossSectionError(msg) {
    ensurePanel();
    if (statusEl) {
        statusEl.textContent = `⚠️ ${msg}`;
        statusEl.style.display = 'flex';
    }
}

function describeChartLegend(modeId) {
    const map = {
        pv: 'Shaded: Potential Vorticity (PVU) · Red line: 2 PVU Dynamic Tropopause · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        epv: 'Shaded: Equivalent Potential Vorticity (PVU; <0 = CSI slantwise instability) · Bold line: 0 PVU · Thin lines: θ (K) · Wind barbs (kt)',
        sepv: 'Shaded: Saturated EPV (PVU; <0 = potential CSI) · Bold line: 0 PVU · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        fronto: 'Shaded: Temp. Advection (°C/hr) · Magenta lines: Frontogenesis (K/100km/3h) · Blue lines: 0°C/−12°C/−18°C · Thin lines: θe (K)',
        omega: 'Shaded: Vertical Velocity ω (μb/s; − = ascent) · Bold line: 0 μb/s · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        vort: 'Shaded: Relative Vorticity (10⁻⁵ s⁻¹) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        div: 'Shaded: Horizontal Divergence (10⁻⁵ s⁻¹; + = divergence, − = convergence) · Bold line: 0 · Thin lines: θ (K) · Wind barbs (kt)',

        temp: 'Shaded: Temperature (°C) · Bold lines: Isotherms (30 to −30°C) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        thetae: 'Shaded: Equivalent Potential Temp θe (K) · Bold lines: θe contours (4K) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        theta: 'Shaded: Potential Temperature θ (K) · Bold lines: Isentropes (4K) · Wind barbs (kt)',
        tadv: 'Shaded: Temp. Advection (°C/hr; + = WAA, − = CAA) · Bold line: 0°C/hr · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        lapse: 'Shaded: Environmental Lapse Rate (°C/km) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',

        rh: 'Shaded: Relative Humidity (%) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        td: 'Shaded: Dew Point (°C) · Bold lines: Isodrosotherms (°C) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        tdd: 'Shaded: Dewpoint Depression T − Td (°C; lower = nearer saturation) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        vpd: 'Shaded: Vapor Pressure Deficit (hPa; higher = drier air) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        wetbulb: 'Shaded: Wet-Bulb Temp Tw (°C) · Cyan lines: 0°C, −12°C, −18°C Tw · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        q: 'Shaded: Specific Humidity (g/kg) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        mflux: 'Shaded: Moisture Flux q·|V| (g/kg·m/s) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',

        wind: 'Shaded: Total Wind Speed (kt) · Thin lines: Isentropes θ (K) · Wind barbs (kt)',
        norm: 'Shaded: Cross-Section Normal Wind (kt) · Bold lines: Isotachs (15 kt) · Symbols: ⊗ Into page (+), ⊙ Out of page (−) · Thin lines: θ (K)',
        along: 'Shaded: Along-Section Wind (kt; + = A→B) · Bold lines: Isotachs (15 kt) · Arrows: Transverse (Along + ω) Circulation · Thin lines: θ (K)',
        shear: 'Shaded: Vertical Wind Shear (kt/km) · Thin lines: Isentropes θ (K) · Wind barbs (kt)'
    };
    return map[modeId] || 'Thin lines: Isentropes θ (K) · Wind barbs (kt)';
}

export function renderCrossSectionData(payload, mapRef) {
    ensurePanel();
    lastPayload = payload;
    lastMapRef = mapRef;
    if (statusEl) statusEl.style.display = 'none';
    const mCfg = MODES.find((m) => m.id === payload.mode) || MODES.at(0);
    if (titleEl) titleEl.textContent = `${(payload.model || 'GFS').toUpperCase()} Cross Section · ${mCfg.label} (${mCfg.unit})`;
    if (subTitleEl) {
        subTitleEl.textContent = `F${String(payload.step).padStart(3, '0')} · ${Math.round(payload.totalKm)} km · ${describeChartLegend(payload.mode)}`;
    }
    drawCanvas();
}

export function setCrossSectionModeChangeCallback(cb) { onModeChangeCb = cb; }
export function setCrossSectionCloseCallback(cb) { onCloseCb = cb; }
