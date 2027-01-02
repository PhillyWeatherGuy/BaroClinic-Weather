// js/components/crossSectionPanel.js (PART 1 OF 3)
import { stateManager } from '../core/stateManager.js';
import {
    tempToColorF,
    W500_PALETTE as LIGHT_W500_PALETTE,
    SEPV_PALETTE as LIGHT_SEPV_PALETTE,
    TEMP_ADV_PALETTE as LIGHT_TEMP_ADV_PALETTE
} from '../config/palettes.js';
import {
    W500_PALETTE as DARK_W500_PALETTE,
    SEPV_DARK_PALETTE as DARK_SEPV_PALETTE,
    TEMP_ADV_DARK_PALETTE as DARK_TEMP_ADV_PALETTE
} from '../config/darkPalettes.js';

const MODES = [
    { id: 'pv', label: 'Potential Vorticity', unit: 'PVU', min: -1, max: 6, step: 0.5 },
    { id: 'temp', label: 'Temperature', unit: '°C', min: -55, max: 35, step: 5 },
    { id: 'wind', label: 'Wind', unit: 'kt', min: 0, max: 140, step: 10 },
    { id: 'fronto', label: 'Frontogenesis', unit: 'K/100km/3h', min: -4, max: 12, step: 1 },
    { id: 'rh', label: 'Relative Humidity', unit: '%', min: 0, max: 100, step: 10 }
];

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

function hexToRgb(hex) {
    if (!hex || hex === 'transparent') return;
    if (hexRgbCache.has(hex)) return hexRgbCache.get(hex);
    const clean = hex.replace('#', '');
    const rgb = [
        parseInt(clean.slice(0, 2), 16) || 0,
        parseInt(clean.slice(2, 4), 16) || 0,
        parseInt(clean.slice(4, 6), 16) || 0
    ];
    hexRgbCache.set(hex, rgb);
    return rgb;
}

function sampleWindPaletteIndex(kts) {
    const valPts = [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0];
    const bytePts = new Array(0, 40, 75, 110, 145, 180, 210, 235, 255);
    const v = Math.max(0, Math.min(250, kts));
    for (let j = 0; j < valPts.length - 1; j++) {
        if (v >= valPts[j] && v <= valPts[j + 1]) {
            const f = (v - valPts[j]) / (valPts[j + 1] - valPts[j]);
            return Math.round(bytePts[j] + f * (bytePts[j + 1] - bytePts[j]));
        }
    }
    return 255;
}

function getModeColor(modeId, val) {
    const isLight = document.body.classList.contains('light-mode');

    if (modeId === 'pv') {
        // SEPV_PALETTE spans -8..+8 centered at index 127.5 (0 PVU)
        const pal = isLight ? LIGHT_SEPV_PALETTE : DARK_SEPV_PALETTE;
        const norm = Math.max(-1, Math.min(1, val / 6.0));
        const idx = Math.round(((norm + 1) * 0.5) * 255);
        return hexToRgb(pal[idx]);
    }

    if (modeId === 'temp') {
        // val is °C; convert to °F to index BaroClinic's exact TEMP_COLORS (-58°F..104°F)
        const tempF = (val * 9) / 5 + 32;
        return hexToRgb(tempToColorF(tempF));
    }

    if (modeId === 'wind') {
        const pal = isLight ? LIGHT_W500_PALETTE : DARK_W500_PALETTE;
        const idx = sampleWindPaletteIndex(val);
        return hexToRgb(pal[idx]);
    }

    if (modeId === 'fronto') {
        // TEMP_ADV_PALETTE spans -15..+15 centered at 0
        const pal = isLight ? LIGHT_TEMP_ADV_PALETTE : DARK_TEMP_ADV_PALETTE;
        const clamped = Math.max(-12, Math.min(12, val));
        const idx = Math.round(((clamped + 15) / 30) * 255);
        return hexToRgb(pal[idx]);
    }

    // Keep custom Relative Humidity gradient
    const t = val / 100;
    return lerpColor([
        [0.0, [146, 64, 14]],
        [0.35, [253, 230, 138]],
        [0.6, [226, 232, 240]],
        [0.8, [52, 211, 153]],
        [1.0, [4, 120, 87]]
    ], t);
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
// js/components/crossSectionPanel.js (PART 2 OF 3)
function drawMarchingContours(ctx, grid, rows, cols, plotX, plotY, plotW, plotH, levels, strokeStyle, lineWidth = 1.1, labelStep = 2) {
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

        ctx.beginPath();
        for (const s of segs) {
            ctx.moveTo(s[0][0], s[0][1]);
            ctx.lineTo(s[1][0], s[1][1]);
        }
        ctx.stroke();

        if (segs.length > 18 && isoIdx % labelStep === 0) {
            const mid = segs[Math.floor(segs.length * 0.45)];
            const lx = (mid[0][0] + mid[1][0]) * 0.5;
            const ly = (mid[0][1] + mid[1][1]) * 0.5;
            const txt = String(Math.round(iso * 10) / 10);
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
    const w = 114, h = 114;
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
        const mDpr = liveCanvas.width / Math.max(1, liveCanvas.clientWidth);

        // Compute tight bounding box across all great-circle transect points
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        const projPts = pts.map((pt) => {
            const pr = lastMapRef.project([pt.lng, pt.lat]);
            const px = pr.x * mDpr;
            const py = pr.y * mDpr;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
            return [px, py];
        });

        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const aspect = w / h;

        // Add 35% breathing room around the transect without expanding to full screen
        const rawW = Math.max(maxX - minX, 60 * mDpr) * 1.35;
        const rawH = Math.max(maxY - minY, 40 * mDpr) * 1.35;
        let spanW = Math.max(rawW, rawH * aspect);
        let spanH = spanW / aspect;

        const sx = cx - spanW * 0.5;
        const sy = cy - spanH * 0.5;

        // Clamp source crop to valid canvas bounds while mapping coordinates identically
        const cropX0 = Math.max(0, sx);
        const cropY0 = Math.max(0, sy);
        const cropX1 = Math.min(liveCanvas.width, sx + spanW);
        const cropY1 = Math.min(liveCanvas.height, sy + spanH);

        if (cropX1 > cropX0 && cropY1 > cropY0) {
            const dstX = ((cropX0 - sx) / spanW) * w;
            const dstY = ((cropY0 - sy) / spanH) * h;
            const dstW = ((cropX1 - cropX0) / spanW) * w;
            const dstH = ((cropY1 - cropY0) / spanH) * h;
            ctx.drawImage(mc, cropX0, cropY0, cropX1 - cropX0, cropY1 - cropY0, dstX, dstY, dstW, dstH);
        }

        const toBox = (idx) => {
            const p = projPts[idx];
            return [
                ((p[0] - sx) / spanW) * w,
                ((p[1] - sy) / spanH) * h
            ];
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

    const padL = 54, padR = 54, padT = 18, padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const pBot = 1000, pTop = 200;
    const lnBot = Math.log(pBot), lnTop = Math.log(pTop);
    const pToY = (p) => padT + ((Math.log(Math.max(pTop, Math.min(pBot, p))) - lnTop) / (lnBot - lnTop)) * plotH;
    const yToP = (y) => Math.exp(lnTop + ((y - padT) / plotH) * (lnBot - lnTop));

    const { pts, totalKm, levels, sfcP, fields, mode } = lastPayload;
    const cols = pts.length;
    const modeCfg = MODES.find((m) => m.id === mode) || MODES[0];
    const fieldKey = mode === 'pv' ? 'PV' : mode === 'temp' ? 'T' : mode === 'wind' ? 'SPD' : mode === 'fronto' ? 'FRONTO' : 'RH';
    const scalarGrid = fields[fieldKey];

    // Resample to 96 log-pressure rows for smooth color fill & contours
    const R = 96;
    const regGrid = Array.from({ length: R }, () => new Float32Array(cols));
    const thReg = Array.from({ length: R }, () => new Float32Array(cols));
    const imgData = ctx.createImageData(cols, R);

    for (let r = 0; r < R; r++) {
        const p = yToP(padT + (r / (R - 1)) * plotH);
        let k1 = 1;
        while (k1 < levels.length - 1 && levels[k1] > p) k1++;
        const k0 = Math.max(0, k1 - 1);
        const f = Math.abs(levels[k1] - levels[k0]) < 1e-4 ? 0 : (levels[k0] - p) / (levels[k0] - levels[k1]);

        for (let c = 0; c < cols; c++) {
            const val = scalarGrid[k0][c] * (1 - f) + scalarGrid[k1][c] * f;
            regGrid[r][c] = val;
            thReg[r][c] = fields.TH[k0][c] * (1 - f) + fields.TH[k1][c] * f;

            const rgb = getModeColor(mode, val);
            const idx = (r * cols + c) * 4;
            imgData.data[idx] = rgb[0];
            imgData.data[idx + 1] = rgb[1];
            imgData.data[idx + 2] = rgb[2];
            imgData.data[idx + 3] = 255;
        }
    }

    const off = document.createElement('canvas');
    off.width = cols;
    off.height = R;
    off.getContext('2d').putImageData(imgData, 0, 0);
    ctx.drawImage(off, padL, padT, plotW, plotH);

    // Overlay Isentropes (theta) + Primary Contours
    drawMarchingContours(ctx, thReg, R, cols, padL, padT, plotW, plotH, [270, 280, 290, 300, 310, 320, 330, 340, 350, 360], isLight ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.45)', 1.0, 2);
    if (mode === 'pv') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, [2.0], '#dc2626', 2.2, 1);
    } else if (mode === 'temp') {
        drawMarchingContours(ctx, regGrid, R, cols, padL, padT, plotW, plotH, [0, -12, -18], '#0284c7', 1.8, 1);
    }

    // Wind barbs along section
    const barbColor = isLight ? '#0f172a' : '#f8fafc';
    for (let k = 0; k < levels.length; k += 2) {
        if (levels[k] < pTop || levels[k] > pBot) continue;
        const y = pToY(levels[k]);
        for (let c = 8; c < cols - 8; c += 16) {
            if (levels[k] > sfcP[c]) continue;
            const x = padL + (c / (cols - 1)) * plotW;
            drawWindBarb(ctx, x, y, fields.U[k][c] * 1.94384, fields.V[k][c] * 1.94384, barbColor);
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
    [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200].forEach((p) => {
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

    // Right Vertical Colorbar
    const cbX = padL + plotW + 10, cbW = 12;
    for (let py = 0; py < plotH; py++) {
        const val = modeCfg.max - (py / plotH) * (modeCfg.max - modeCfg.min);
        const rgb = getModeColor(mode, val);
        ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        ctx.fillRect(cbX, padT + py, cbW, 1.5);
    }
    ctx.strokeRect(cbX, padT, cbW, plotH);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px monospace';
    for (let i = 0; i <= 4; i++) {
        const f = i / 4;
        const val = modeCfg.max - f * (modeCfg.max - modeCfg.min);
        ctx.fillText(String(Math.round(val * 10) / 10), cbX + cbW + 4, padT + f * plotH);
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

        const tip = `${hP} hPa · ${hVal.toFixed(1)} ${modeCfg.unit}`;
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
                <button type="button" id="btn-xsect-save" class="xsect-save-btn">Save image</button>
                <button type="button" id="btn-xsect-close" class="ctrl-btn close-btn" title="Close Cross Section">✕</button>
            </div>
        </div>
        <div class="xsect-top-strip">
            <div id="xsect-mode-bar" class="xsect-mode-bar">
                ${MODES.map((m) => `<button type="button" class="xsect-mode-pill" data-xmode="${m.id}">${m.label}</button>`).join('')}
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

    panelEl.querySelector('#btn-xsect-close').addEventListener('click', () => onCloseCb?.());
    panelEl.querySelector('#btn-xsect-save').addEventListener('click', () => {
        if (!canvasEl) return;
        const a = document.createElement('a');
        a.download = `baroclinic_xsect_${(stateManager.activeModel || 'gfs')}_f${String(lastPayload?.step || 0).padStart(3, '0')}.png`;
        a.href = canvasEl.toDataURL('image/png');
        a.click();
    });

    panelEl.querySelectorAll('[data-xmode]').forEach((btn) => {
        btn.addEventListener('click', () => onModeChangeCb?.(btn.dataset.xmode));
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

export function openCrossSectionPanel(activeMode) {
    ensurePanel();
    panelEl.style.display = 'flex';
    panelEl.querySelectorAll('[data-xmode]').forEach((b) => b.classList.toggle('active', b.dataset.xmode === activeMode));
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

export function renderCrossSectionData(payload, mapRef) {
    ensurePanel();
    lastPayload = payload;
    lastMapRef = mapRef;
    if (statusEl) statusEl.style.display = 'none';
    const mCfg = MODES.find((m) => m.id === payload.mode) || MODES[0];
    if (titleEl) titleEl.textContent = `${(payload.model || 'GFS').toUpperCase()} Cross Section · ${mCfg.label} (${mCfg.unit})`;
    if (subTitleEl) subTitleEl.textContent = `F${String(payload.step).padStart(3, '0')} · ${Math.round(payload.totalKm)} km transect`;
    drawCanvas();
}

export function setCrossSectionModeChangeCallback(cb) { onModeChangeCb = cb; }
export function setCrossSectionCloseCallback(cb) { onCloseCb = cb; }
