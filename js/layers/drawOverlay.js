// js/layers/drawOverlay.js
import { stateManager } from '../core/stateManager.js';
import { DEFAULT_EFFECT_PRESETS } from './legendOverlay.js';

const PRESET_COLORS = [
    { hex: '#0f172a', label: 'Navy' },
    { hex: '#ffffff', label: 'White' },
    { hex: '#dc2626', label: 'Red' },
    { hex: '#2563eb', label: 'Blue' },
    { hex: '#ea580c', label: 'Orange' },
    { hex: '#7c3aed', label: 'Purple' }
];

const WIDTH_PRESETS = [
    { id: 'thin', label: 'Thin', px: 2 },
    { id: 'med', label: 'Medium', px: 5 },
    { id: 'thick', label: 'Thick', px: 10 }
];

const FRONT_TYPES = [
    { id: 'cold', label: 'Cold' },
    { id: 'warm', label: 'Warm' },
    { id: 'stationary', label: 'Stationary' },
    { id: 'occluded', label: 'Occluded' },
    { id: 'trough', label: 'Trough' },
    { id: 'dryline', label: 'Dryline' }
];

const FADE_DIRS = ['middle', 'top', 'bottom', 'left', 'right'];

const TEXT_FONTS = [
    { label: 'Roboto', value: "'Roboto', sans-serif" },
    { label: 'Inter', value: "'Inter', sans-serif" },
    { label: 'Montserrat', value: "'Montserrat', sans-serif" },
    { label: 'Oswald', value: "'Oswald', sans-serif" },
    { label: 'Bebas Neue', value: "'Bebas Neue', Impact, sans-serif" },
    { label: 'JetBrains Mono', value: "'JetBrains Mono', monospace" },
    { label: 'Georgia', value: "Georgia, serif" }
];

const ALL_EFFECT_TYPES = [
    { id: 'none', label: 'None' },
    { id: 'drop', label: 'Drop' },
    { id: 'outline', label: 'Outline' },
    { id: 'background', label: 'Highlight' },
    { id: 'glow', label: 'Glow' },
    { id: 'echo', label: 'Echo' },
    { id: 'splice', label: 'Splice' },
    { id: 'hollow', label: 'Hollow' },
    { id: 'neon', label: 'Neon' },
    { id: 'glitch', label: 'Glitch' }
];

let mapRef = null;
let canvasEl = null;
let ctx = null;
let scratchCanvas = null;
let scratchCtx = null;
let uiWrap = null;
let optionsStripEl = null;
let toolbarEl = null;
let inlineTextInput = null;
let fileInputEl = null;
let ctxMenuEl = null;

const imgCache = new Map();

let drawModeActive = false;
let activeTool = 'pen'; // 'pan' | 'select' | 'pen' | 'highlighter' | 'line' | 'arrow' | 'shape' | 'text' | 'eraser' | 'front' | 'high' | 'low' | 'area'
let activeColor = '#2563eb';
let activeWidth = 5;
let widthPresetId = 'med';
let customWidthOpen = false;

// Tool-specific options
let frontType = 'cold';
let frontFlip = 1;
let strokeStyle = 'solid';
let strokeSmoothing = 45;

// Shape dual Fill & Outline + Curved Arrow options
let shapeType = 'rect';
let shapeFillStyle = 'solid'; // 'solid' | 'hatched'
let shapeFillColor = '#2563eb';
let shapeFillOpacity = 0.25;
let shapeStrokeColor = '#2563eb';
let shapeStrokeOpacity = 1.0;
let arrowCurved = false;
let fillToolStyle = 'solid'; // 'solid' | 'hatched'
let fillToolColor = '#2563eb';
let fillToolOpacity = 0.35;

// Universal Opacity & Multi-Direction Fade
let activeOpacity = 1.0;
let hlOpacity = 0.45;
let activeFadeDirs = [];
let activeFadeSpeed = 0.55;
let fadePanelOpen = false;

let textFont = "'Roboto', sans-serif";
let textSize = 20;
let textLabelBox = false;
let textEffectObj = { type: 'none' };
let effectsPanelOpen = false;

// Vector scene & history
let objects = [];
let selectedObjId = null;
let objCounter = 0;
let undoStack = [];
let redoStack = [];
let activeDraft = null;
let interaction = null;
let drawChangeCallback = null;
let animPlaybackActive = false;
let animElapsedSec = 0;
let animPlaybackList = null;
let animGlobalAlpha = 1;

function getCssZoomFactor() {
    if (canvasEl && typeof canvasEl.currentCSSZoom === 'number' && canvasEl.currentCSSZoom > 0) {
        return canvasEl.currentCSSZoom;
    }
    const htmlZ = parseFloat(getComputedStyle(document.documentElement).zoom);
    const bodyZ = parseFloat(getComputedStyle(document.body).zoom);
    const z = (Number.isFinite(htmlZ) && htmlZ > 0 ? htmlZ : 1) *
              (Number.isFinite(bodyZ) && bodyZ > 0 ? bodyZ : 1);
    return z > 0 ? z : 1;
}

function getViewportSize() {
    const z = getCssZoomFactor();
    return {
        w: Math.max(1, Math.round(canvasEl?.clientWidth || (window.innerWidth / z))),
        h: Math.max(1, Math.round(canvasEl?.clientHeight || (window.innerHeight / z)))
    };
}

function hexToRgba(hex, alpha = 1) {
    if (!hex || typeof hex !== 'string') return `rgba(37, 99, 235, ${alpha})`;
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function ensureImageLoaded(obj) {
    if (!obj || obj.type !== 'image' || !obj.src) return null;
    if (imgCache.has(obj.src)) return imgCache.get(obj.src);
    const img = new Image();
    img.onload = () => redrawAll();
    img.src = obj.src;
    imgCache.set(obj.src, img);
    return img;
}

function pushUndoSnapshot() {
    undoStack.push(JSON.stringify(objects));
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    syncActionButtons();
    if (typeof drawChangeCallback === 'function') {
        try { drawChangeCallback(); } catch (e) {}
    }
}

function undoDraw() {
    if (undoStack.length <= 1) return;
    const current = undoStack.pop();
    redoStack.push(current);
    objects = JSON.parse(undoStack[undoStack.length - 1]);
    objects.forEach((o) => { if (o.type === 'image') ensureImageLoaded(o); });
    selectedObjId = null;
    hideDrawContextMenu();
    redrawAll();
    syncActionButtons();
    renderOptionsStrip();
}

function redoDraw() {
    if (redoStack.length === 0) return;
    const next = redoStack.pop();
    undoStack.push(next);
    objects = JSON.parse(next);
    objects.forEach((o) => { if (o.type === 'image') ensureImageLoaded(o); });
    selectedObjId = null;
    hideDrawContextMenu();
    redrawAll();
    syncActionButtons();
    renderOptionsStrip();
}

function clearAllDrawings() {
    if (objects.length === 0) return;
    objects = [];
    selectedObjId = null;
    hideDrawContextMenu();
    pushUndoSnapshot();
    redrawAll();
    renderOptionsStrip();
}

function freezeMap(freeze) {
    if (!mapRef) return;
    const handlers = ['dragPan', 'scrollZoom', 'boxZoom', 'doubleClickZoom', 'touchZoomRotate'];
    handlers.forEach((key) => {
        const h = mapRef[key];
        if (!h) return;
        try {
            if (freeze) h.disable();
            else h.enable();
        } catch (e) {}
    });
    try { mapRef.keyboard?.disable?.(); } catch (e) {}
}

function syncCanvasPointerEvents() {
    if (!canvasEl) return;
    const interactive = drawModeActive && activeTool !== 'pan';
    canvasEl.style.pointerEvents = interactive ? 'auto' : 'none';
    freezeMap(interactive);
}

export function isDrawModeActive() {
    return drawModeActive;
}

export function toggleDrawMode(forceState = null) {
    const next = forceState !== null ? Boolean(forceState) : !drawModeActive;
    if (next === drawModeActive) return;

    drawModeActive = next;
    document.body.classList.toggle('draw-mode-active', drawModeActive);

    const railBtn = document.getElementById('btn-draw-mode');
    if (railBtn) {
        railBtn.classList.toggle('active', drawModeActive);
        railBtn.setAttribute('aria-expanded', String(drawModeActive));
    }

    if (uiWrap) {
        uiWrap.style.display = drawModeActive ? 'flex' : 'none';
    }

    if (!drawModeActive) {
        closeInlineTextInput(true);
        hideDrawContextMenu();
        selectedObjId = null;
        effectsPanelOpen = false;
        customWidthOpen = false;
        fadePanelOpen = false;
    } else {
        const basemapPanel = document.getElementById('basemap-editor-panel');
        if (basemapPanel?.classList.contains('open')) {
            document.getElementById('btn-close-basemap-editor')?.click();
        }
        renderToolbar();
        renderOptionsStrip();
    }

    syncCanvasPointerEvents();
    redrawAll();
}

/* =========================================================================
   GEO-ANCHORING (Objects pan & zoom/scale cleanly with the Map!)
   ========================================================================= */

function canGeoAnchor() {
    return Boolean(mapRef && stateManager.activeView !== 'polar' && typeof mapRef.unproject === 'function');
}

function toLngLat(px, py) {
    const z = getCssZoomFactor();
    const rect = mapRef.getContainer().getBoundingClientRect();
    const localX = px - rect.left / z;
    const localY = py - rect.top / z;
    const ll = mapRef.unproject([localX, localY]);
    return { lng: ll.lng, lat: ll.lat };
}

function fromLngLat(ll) {
    const z = getCssZoomFactor();
    const rect = mapRef.getContainer().getBoundingClientRect();
    const pt = mapRef.project([ll.lng, ll.lat]);
    return {
        x: pt.x + (rect.left / z),
        y: pt.y + (rect.top / z)
    };
}

function syncObjectToGeo(obj) {
    if (!obj || !canGeoAnchor()) return;
    try {
        obj.refZoom = mapRef.getZoom();
        if (obj.width !== undefined) obj.baseWidth = obj.width;
        if (obj.size !== undefined) obj.baseSize = obj.size;
        if (obj.fontSize !== undefined) obj.baseFontSize = obj.fontSize;

        if (obj.points) {
            obj.geoPoints = obj.points.map((p) => toLngLat(p.x, p.y));
        } else if (obj.type === 'line' || obj.type === 'arrow') {
            obj.geoP1 = toLngLat(obj.x1, obj.y1);
            obj.geoP2 = toLngLat(obj.x2, obj.y2);
        } else if (obj.type === 'shape' || obj.type === 'image') {
            obj.geoTL = toLngLat(obj.x, obj.y);
            obj.geoBR = toLngLat(obj.x + obj.w, obj.y + obj.h);
        } else if (obj.type === 'stamp' || obj.type === 'text') {
            obj.geoPos = toLngLat(obj.x, obj.y);
        }
    } catch (e) {}
}

function projectObjectFromGeo(obj) {
    if (!obj || !canGeoAnchor() || obj.refZoom === undefined) return;
    try {
        const scale = Math.pow(2, mapRef.getZoom() - obj.refZoom);
        if (!isFinite(scale) || scale <= 0) return;

        if (obj.baseWidth !== undefined) obj.width = Math.max(0.8, obj.baseWidth * scale);
        if (obj.baseSize !== undefined) obj.size = Math.max(8, obj.baseSize * scale);
        if (obj.baseFontSize !== undefined) obj.fontSize = Math.max(6, obj.baseFontSize * scale);

        if (obj.geoPoints) {
            obj.points = obj.geoPoints.map((ll) => fromLngLat(ll));
        } else if (obj.geoP1 && obj.geoP2) {
            const p1 = fromLngLat(obj.geoP1);
            const p2 = fromLngLat(obj.geoP2);
            obj.x1 = p1.x; obj.y1 = p1.y;
            obj.x2 = p2.x; obj.y2 = p2.y;
        } else if (obj.geoTL && obj.geoBR) {
            const tl = fromLngLat(obj.geoTL);
            const br = fromLngLat(obj.geoBR);
            obj.x = tl.x;
            obj.y = tl.y;
            obj.w = br.x - tl.x;
            obj.h = br.y - tl.y;
        } else if (obj.geoPos) {
            const p = fromLngLat(obj.geoPos);
            obj.x = p.x;
            obj.y = p.y;
        }
    } catch (e) {}
}

/* =========================================================================
   GEOMETRY HELPERS, SMOOTHING & SHIFT CURVE SNAP
   ========================================================================= */

function smoothPoints(pts, amountPct) {
    if (!pts || pts.length < 3 || amountPct <= 0) return pts;
    const passes = amountPct >= 75 ? 3 : (amountPct >= 35 ? 2 : 1);
    let curr = pts.map((p) => ({ x: p.x, y: p.y }));
    for (let pass = 0; pass < passes; pass++) {
        const next = [curr[0]];
        for (let i = 0; i < curr.length - 1; i++) {
            const p0 = curr[i];
            const p1 = curr[i + 1];
            next.push({ x: 0.75 * p0.x + 0.25 * p1.x, y: 0.75 * p0.y + 0.25 * p1.y });
            next.push({ x: 0.25 * p0.x + 0.75 * p1.x, y: 0.25 * p0.y + 0.75 * p1.y });
        }
        next.push(curr[curr.length - 1]);
        curr = next;
    }
    return curr;
}

function simplifyRDP(pts, eps) {
    if (pts.length <= 2) return pts;
    const a = pts[0], b = pts[pts.length - 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let maxD = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
        const d = len < 1e-4
            ? Math.hypot(pts[i].x - a.x, pts[i].y - a.y)
            : Math.abs((b.y - a.y) * pts[i].x - (b.x - a.x) * pts[i].y + b.x * a.y - b.y * a.x) / len;
        if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) {
        const left = simplifyRDP(pts.slice(0, idx + 1), eps);
        const right = simplifyRDP(pts.slice(idx), eps);
        return left.slice(0, -1).concat(right);
    }
    return [a, b];
}

function snapFreehandStroke(pts, isClosedLoop = false) {
    if (!pts || pts.length < 3) return pts;

    let pathLen = 0;
    for (let i = 1; i < pts.length; i++) {
        pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    if (pathLen < 12) return pts;

    const A = pts[0];
    const B = pts[pts.length - 1];
    const chord = Math.hypot(B.x - A.x, B.y - A.y);

    if ((isClosedLoop || chord < pathLen * 0.22) && pts.length >= 8) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach((p) => {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        });
        const rx = (maxX - minX) / 2;
        const ry = (maxY - minY) / 2;
        if (rx > 8 && ry > 8) {
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            let signedArea = 0;
            for (let i = 0; i < pts.length - 1; i++) {
                signedArea += (pts[i].x - cx) * (pts[i + 1].y - cy) - (pts[i + 1].x - cx) * (pts[i].y - cy);
            }
            const dir = signedArea >= 0 ? 1 : -1;
            const startAng = Math.atan2(pts[0].y - cy, pts[0].x - cx);
            const out = [];
            const steps = 48;
            for (let i = 0; i <= steps; i++) {
                const th = startAng + dir * (i / steps) * Math.PI * 2;
                out.push({ x: cx + rx * Math.cos(th), y: cy + ry * Math.sin(th) });
            }
            return out;
        }
    }

    let maxDev = 0;
    let peakPt = pts[Math.floor(pts.length / 2)];
    for (let i = 1; i < pts.length - 1; i++) {
        const d = chord < 1e-4
            ? Math.hypot(pts[i].x - A.x, pts[i].y - A.y)
            : Math.abs((B.y - A.y) * pts[i].x - (B.x - A.x) * pts[i].y + B.x * A.y - B.y * A.x) / chord;
        if (d > maxDev) {
            maxDev = d;
            peakPt = pts[i];
        }
    }

    if (chord > 10 && maxDev / chord < 0.085) {
        const steps = Math.max(8, Math.ceil(chord / 18));
        const out = [];
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t });
        }
        return out;
    }

    const ctrlX = 2 * peakPt.x - 0.5 * (A.x + B.x);
    const ctrlY = 2 * peakPt.y - 0.5 * (A.y + B.y);
    const bezPts = [];
    const steps = 44;
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        bezPts.push({
            x: u * u * A.x + 2 * u * t * ctrlX + t * t * B.x,
            y: u * u * A.y + 2 * u * t * ctrlY + t * t * B.y
        });
    }

    let sumErr = 0;
    for (let i = 0; i < pts.length; i++) {
        let best = Infinity;
        for (let j = 0; j < bezPts.length; j++) {
            const d = Math.hypot(pts[i].x - bezPts[j].x, pts[i].y - bezPts[j].y);
            if (d < best) best = d;
        }
        sumErr += best;
    }
    if (sumErr / pts.length < Math.max(14, pathLen * 0.045)) {
        return bezPts;
    }

    const keyPts = simplifyRDP(pts, Math.max(10, pathLen * 0.028));
    return smoothPoints(keyPts, 100);
}

function detectAndSnapArrow(pts) {
    if (!pts || pts.length < 6) return null;

    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
        totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    if (totalLen < 32) return null;

    // Scan backwards through the final 45% of the stroke for a sharp reversal tip
    let cumFromEnd = 0;
    for (let i = pts.length - 2; i >= 3; i--) {
        cumFromEnd += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        if (cumFromEnd < 12) continue;
        if (cumFromEnd > Math.min(130, totalLen * 0.45)) break;

        const prevIdx = Math.max(0, i - 3);
        const nextIdx = Math.min(pts.length - 1, i + 3);
        const vx1 = pts[i].x - pts[prevIdx].x;
        const vy1 = pts[i].y - pts[prevIdx].y;
        const vx2 = pts[nextIdx].x - pts[i].x;
        const vy2 = pts[nextIdx].y - pts[i].y;
        const m1 = Math.hypot(vx1, vy1);
        const m2 = Math.hypot(vx2, vy2);
        if (m1 < 4 || m2 < 4) continue;

        const dot = (vx1 * vx2 + vy1 * vy2) / (m1 * m2);
        // Sharp U-turn (> 105 deg) indicates the arrow tip where wings fold back!
        if (dot < -0.25) {
            const tailPts = pts.slice(0, i + 1);
            const snapped = snapFreehandStroke(tailPts, false);
            if (snapped.length >= 2) {
                return snapped;
            }
        }
    }
    return null;
}

function resamplePolyline(pts, spacing) {
    if (!pts || pts.length < 2) return pts || [];
    const out = [{ x: pts[0].x, y: pts[0].y }];
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
        let p0 = pts[i - 1];
        const p1 = pts[i];
        let segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (segLen < 0.001) continue;
        while (acc + segLen >= spacing) {
            const t = (spacing - acc) / segLen;
            const nx = p0.x + (p1.x - p0.x) * t;
            const ny = p0.y + (p1.y - p0.y) * t;
            const np = { x: nx, y: ny };
            out.push(np);
            p0 = np;
            segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            acc = 0;
        }
        acc += segLen;
    }
    return out;
}

function getObjectBounds(obj) {
    if (!obj) return null;
    if (obj.type === 'pen' || obj.type === 'highlighter' || obj.type === 'front' || obj.type === 'area' || (obj.type === 'arrow' && obj.points)) {
        const pts = obj.points || [];
        if (pts.length === 0) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach((p) => {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        });
        const pad = Math.max(8, (obj.width || 4) / 2 + (obj.type === 'front' ? 14 : 4));
        return { x: minX - pad, y: minY - pad, w: Math.max(20, maxX - minX + pad * 2), h: Math.max(20, maxY - minY + pad * 2) };
    }
    if (obj.type === 'line' || obj.type === 'arrow') {
        const minX = Math.min(obj.x1, obj.x2);
        const minY = Math.min(obj.y1, obj.y2);
        const maxX = Math.max(obj.x1, obj.x2);
        const maxY = Math.max(obj.y1, obj.y2);
        const pad = Math.max(10, (obj.width || 4) / 2 + 8);
        return { x: minX - pad, y: minY - pad, w: Math.max(20, maxX - minX + pad * 2), h: Math.max(20, maxY - minY + pad * 2) };
    }
    if (obj.type === 'shape') {
        const pad = Math.max(4, (obj.width || 4) / 2);
        return {
            x: Math.min(obj.x, obj.x + obj.w) - pad,
            y: Math.min(obj.y, obj.y + obj.h) - pad,
            w: Math.max(12, Math.abs(obj.w)) + pad * 2,
            h: Math.max(12, Math.abs(obj.h)) + pad * 2
        };
    }
    if (obj.type === 'image') {
        return {
            x: Math.min(obj.x, obj.x + obj.w),
            y: Math.min(obj.y, obj.y + obj.h),
            w: Math.max(16, Math.abs(obj.w)),
            h: Math.max(16, Math.abs(obj.h))
        };
    }
    if (obj.type === 'stamp') {
        const s = Math.max(26, obj.size || 40);
        return { x: obj.x - s * 0.6, y: obj.y - s * 0.6, w: s * 1.2, h: s * 1.2 };
    }
    if (obj.type === 'text') {
        const fs = obj.fontSize || 20;
        const lines = String(obj.text || 'Text').split('\n');
        let maxW = 40;
        if (ctx) {
            ctx.save();
            ctx.font = `700 ${fs}px ${obj.fontFamily || "'Roboto', sans-serif"}`;
            lines.forEach((line) => {
                maxW = Math.max(maxW, ctx.measureText(line).width);
            });
            ctx.restore();
        }
        const padX = obj.labelBox ? 12 : 6;
        const padY = obj.labelBox ? 8 : 4;
        const h = lines.length * fs * 1.22 + padY * 2;
        return { x: obj.x - padX, y: obj.y - padY, w: maxW + padX * 2, h };
    }
    return null;
}

function unrotatePoint(px, py, obj) {
    if (!obj || !obj.rotationDeg) return { x: px, y: py };
    const b = getObjectBounds(obj);
    if (!b) return { x: px, y: py };
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const rad = (-obj.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const dx = px - cx, dy = py - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

function isPointInPolygon(px, py, pts) {
    if (!pts || pts.length < 3) return false;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x, yi = pts[i].y;
        const xj = pts[j].x, yj = pts[j].y;
        const intersect = ((yi > py) !== (yj > py)) &&
            (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

function hitTestObject(obj, px, py) {
    const b = getObjectBounds(obj);
    if (!b) return false;
    const p = unrotatePoint(px, py, obj);
    return p.x >= b.x - 6 && p.x <= b.x + b.w + 6 && p.y >= b.y - 6 && p.y <= b.y + b.h + 6;
}

function findTopHitObject(px, py) {
    // Check non-highlighters first (top-down), then highlighters underneath
    for (let i = objects.length - 1; i >= 0; i--) {
        if (objects[i].type !== 'highlighter' && hitTestObject(objects[i], px, py)) {
            return { obj: objects[i], idx: i };
        }
    }
    for (let i = objects.length - 1; i >= 0; i--) {
        if (objects[i].type === 'highlighter' && hitTestObject(objects[i], px, py)) {
            return { obj: objects[i], idx: i };
        }
    }
    return null;
}

function moveObject(obj, dx, dy) {
    if (obj.points) {
        obj.points.forEach((p) => { p.x += dx; p.y += dy; });
    } else if (obj.type === 'line' || obj.type === 'arrow') {
        obj.x1 += dx; obj.y1 += dy;
        obj.x2 += dx; obj.y2 += dy;
    } else {
        obj.x += dx; obj.y += dy;
    }
    syncObjectToGeo(obj);
}

function scaleObject(obj, origBounds, nextBounds) {
    const sx = nextBounds.w / Math.max(1, origBounds.w);
    const sy = nextBounds.h / Math.max(1, origBounds.h);
    if (obj.points) {
        obj.points.forEach((p) => {
            p.x = nextBounds.x + (p.x - origBounds.x) * sx;
            p.y = nextBounds.y + (p.y - origBounds.y) * sy;
        });
    } else if (obj.type === 'line' || obj.type === 'arrow') {
        obj.x1 = nextBounds.x + (obj.x1 - origBounds.x) * sx;
        obj.y1 = nextBounds.y + (obj.y1 - origBounds.y) * sy;
        obj.x2 = nextBounds.x + (obj.x2 - origBounds.x) * sx;
        obj.y2 = nextBounds.y + (obj.y2 - origBounds.y) * sy;
    } else if (obj.type === 'shape') {
        const pad = Math.max(4, (obj.width || 4) / 2);
        obj.x = nextBounds.x + pad;
        obj.y = nextBounds.y + pad;
        obj.w = Math.max(8, nextBounds.w - pad * 2);
        obj.h = Math.max(8, nextBounds.h - pad * 2);
    } else if (obj.type === 'image') {
        obj.x = nextBounds.x;
        obj.y = nextBounds.y;
        obj.w = Math.max(16, nextBounds.w);
        obj.h = Math.max(16, nextBounds.h);
    } else if (obj.type === 'stamp') {
        const avgScale = (sx + sy) * 0.5;
        obj.size = Math.max(18, Math.min(220, Math.round((obj.origSize || obj.size) * avgScale)));
        obj.x = nextBounds.x + nextBounds.w / 2;
        obj.y = nextBounds.y + nextBounds.h / 2;
    } else if (obj.type === 'text') {
        obj.x = nextBounds.x + (obj.labelBox ? 12 : 6);
        obj.y = nextBounds.y + (obj.labelBox ? 8 : 4);
        obj.fontSize = Math.max(10, Math.min(140, Math.round((obj.origFontSize || obj.fontSize) * sy)));
    }
    syncObjectToGeo(obj);
}

/* =========================================================================
   UNIVERSAL RENDERING + ALL 10 LEGEND EFFECTS + MULTI-DIRECTION FADE
   ========================================================================= */

function applyDashPattern(c, style, width) {
    if (style === 'dashed') c.setLineDash([Math.max(8, width * 2.6), Math.max(5, width * 1.6)]);
    else if (style === 'dotted') c.setLineDash([Math.max(1.5, width * 0.6), Math.max(4, width * 1.8)]);
    else c.setLineDash([]);
}

function drawPolylinePath(c, pts) {
    if (!pts || pts.length < 2) return;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
        c.lineTo(pts[i].x, pts[i].y);
    }
}

function drawWeatherFront(c, obj) {
    const pts = obj.points || [];
    if (pts.length < 2) return;

    const w = Math.max(1.5, obj.width || 4);
    const fType = obj.frontType || 'cold';
    const flip = obj.flipSide || 1;
    const symSize = Math.max(7, Math.min(28, w * 2.3 + 4));
    const step = Math.max(22, symSize * 2.2);

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    if (fType === 'trough') {
        c.strokeStyle = '#b45309';
        c.lineWidth = w;
        c.setLineDash([Math.max(8, w * 2.5), Math.max(6, w * 1.8)]);
        drawPolylinePath(c, pts);
        c.stroke();
        c.restore();
        return;
    }

    if (fType === 'stationary') {
        const segs = resamplePolyline(pts, step);
        c.lineWidth = w;
        for (let i = 0; i < segs.length - 1; i++) {
            c.strokeStyle = i % 2 === 0 ? '#2563eb' : '#dc2626';
            c.beginPath();
            c.moveTo(segs[i].x, segs[i].y);
            c.lineTo(segs[i + 1].x, segs[i + 1].y);
            c.stroke();
        }
    } else {
        const lineCol = fType === 'cold' ? '#2563eb'
            : fType === 'warm' ? '#dc2626'
            : fType === 'occluded' ? '#7c3aed'
            : '#b45309';
        c.strokeStyle = lineCol;
        c.lineWidth = w;
        c.setLineDash([]);
        drawPolylinePath(c, pts);
        c.stroke();
    }

    const samples = resamplePolyline(pts, step);
    for (let i = 0; i < samples.length - 1; i++) {
        const p0 = samples[i];
        const p1 = samples[i + 1];
        const mx = (p0.x + p1.x) * 0.5;
        const my = (p0.y + p1.y) * 0.5;
        const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);

        c.save();
        c.translate(mx, my);
        c.rotate(ang);

        const drawTriangle = (color, dir) => {
            c.fillStyle = color;
            c.beginPath();
            c.moveTo(-symSize * 0.48, 0);
            c.lineTo(symSize * 0.48, 0);
            c.lineTo(0, -symSize * 0.92 * dir);
            c.closePath();
            c.fill();
        };

        const drawSemiCircle = (color, dir, openOnly = false) => {
            c.beginPath();
            if (dir > 0) c.arc(0, 0, symSize * 0.45, Math.PI, 0, false);
            else c.arc(0, 0, symSize * 0.45, 0, Math.PI, false);
            if (openOnly) {
                c.strokeStyle = color;
                c.lineWidth = Math.max(1.5, w * 0.75);
                c.stroke();
            } else {
                c.closePath();
                c.fillStyle = color;
                c.fill();
            }
        };

        if (fType === 'cold') drawTriangle('#2563eb', flip);
        else if (fType === 'warm') drawSemiCircle('#dc2626', flip, false);
        else if (fType === 'stationary') {
            if (i % 2 === 0) drawTriangle('#2563eb', flip);
            else drawSemiCircle('#dc2626', -flip, false);
        } else if (fType === 'occluded') {
            if (i % 2 === 0) drawTriangle('#7c3aed', flip);
            else drawSemiCircle('#7c3aed', flip, false);
        } else if (fType === 'dryline') {
            drawSemiCircle('#b45309', flip, true);
        }

        c.restore();
    }

    c.restore();
}

function drawHatchedArea(c, obj) {
    const pts = obj.points || [];
    if (pts.length < 3) return;
    const b = getObjectBounds(obj);
    if (!b) return;

    c.save();
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
    c.closePath();

    c.save();
    c.clip();
    c.globalAlpha = 0.14;
    c.fillStyle = obj.color;
    c.fillRect(b.x, b.y, b.w, b.h);

    c.globalAlpha = 0.8;
    c.strokeStyle = obj.color;
    c.lineWidth = Math.max(1, (obj.width || 3) * 0.45);
    const gap = Math.max(8, (obj.width || 3) * 2.2);
    const diag = b.w + b.h;
    c.beginPath();
    for (let d = -diag; d < diag * 2; d += gap) {
        c.moveTo(b.x + d, b.y);
        c.lineTo(b.x + d - b.h, b.y + b.h);
    }
    c.stroke();
    c.restore();

    c.strokeStyle = obj.color;
    c.lineWidth = Math.max(1.5, (obj.width || 3) * 0.7);
    c.lineJoin = 'round';
    c.stroke();
    c.restore();
}

function getObjEffect(obj) {
    if (obj.effectObj && typeof obj.effectObj === 'object') return obj.effectObj;
    if (obj.effect && typeof obj.effect === 'string' && obj.effect !== 'none') {
        return { type: obj.effect, ...(DEFAULT_EFFECT_PRESETS[obj.effect] || {}) };
    }
    return { type: 'none' };
}

function drawTextObject(c, obj, effOverride = null) {
    const fs = obj.fontSize || 20;
    const font = `700 ${fs}px ${obj.fontFamily || "'Roboto', sans-serif"}`;
    const lines = String(obj.text || 'Text').split('\n');
    const lineH = fs * 1.22;
    const eff = effOverride || getObjEffect(obj);

    c.save();
    c.font = font;
    c.textBaseline = 'top';

    let maxW = 20;
    lines.forEach((l) => { maxW = Math.max(maxW, c.measureText(l).width); });

    if (obj.labelBox || eff.type === 'background') {
        const isBgEff = eff.type === 'background';
        const padX = isBgEff ? 6 + ((eff.spread ?? 50) / 100) * 14 : 10;
        const padY = isBgEff ? 4 + ((eff.spread ?? 50) / 100) * 8 : 6;
        const radius = isBgEff ? ((eff.roundness ?? 50) / 100) * 18 : 6;
        const boxH = lines.length * lineH + padY * 2;
        const isDarkText = ['#0f172a', '#000000', '#111827'].includes((obj.color || '').toLowerCase());
        c.save();
        c.fillStyle = isBgEff
            ? hexToRgba(eff.color || '#facc15', (eff.transparency ?? 100) / 100)
            : (isDarkText ? 'rgba(255, 255, 255, 0.92)' : 'rgba(15, 23, 42, 0.88)');
        c.beginPath();
        c.roundRect(obj.x - padX, obj.y - padY, maxW + padX * 2, boxH, radius);
        c.fill();
        if (obj.labelBox && !isBgEff) {
            c.strokeStyle = obj.color || '#ffffff';
            c.lineWidth = 1.5;
            c.stroke();
        }
        c.restore();
    }

    const rad = ((eff.direction ?? -45) * Math.PI) / 180;
    const dist = ((eff.offset ?? 20) / 100) * Math.max(12, fs * 0.55);
    const ox = Math.cos(rad) * dist;
    const oy = -Math.sin(rad) * dist;

    lines.forEach((line, idx) => {
        const ly = obj.y + idx * lineH;

        if (eff.type === 'echo') {
            c.save();
            c.globalAlpha = 0.45;
            c.fillStyle = eff.color || obj.color;
            c.fillText(line, obj.x + ox, ly + oy);
            c.globalAlpha = 0.2;
            c.fillText(line, obj.x + ox * 2, ly + oy * 2);
            c.restore();
        } else if (eff.type === 'glitch') {
            c.save();
            c.fillStyle = eff.color || '#ff00ff';
            c.fillText(line, obj.x + ox, ly + oy);
            c.fillStyle = eff.color2 || '#00ffff';
            c.fillText(line, obj.x - ox, ly - oy);
            c.restore();
        } else if (eff.type === 'splice') {
            c.save();
            c.fillStyle = eff.color || '#6b7280';
            c.fillText(line, obj.x + ox, ly + oy);
            c.restore();
        }

        if (eff.type === 'outline') {
            c.strokeStyle = eff.color || '#000000';
            c.lineWidth = Math.max(1.5, ((eff.thickness ?? 50) / 100) * fs * 0.28);
            c.lineJoin = 'round';
            c.strokeText(line, obj.x, ly);
        }

        if (eff.type === 'hollow' || eff.type === 'splice') {
            c.strokeStyle = obj.color;
            c.lineWidth = Math.max(1, ((eff.thickness ?? 50) / 100) * fs * 0.14);
            c.lineJoin = 'round';
            c.strokeText(line, obj.x, ly);
        } else {
            c.fillStyle = obj.color;
            c.fillText(line, obj.x, ly);
        }
    });

    c.restore();
}

function drawObjectGeometry(c, obj) {
    if (obj.type === 'front') {
        drawWeatherFront(c, obj);
        return;
    }
    if (obj.type === 'area') {
        drawHatchedArea(c, obj);
        return;
    }
    if (obj.type === 'text') {
        drawTextObject(c, obj);
        return;
    }
    if (obj.type === 'image') {
        const img = ensureImageLoaded(obj);
        if (img && img.complete && img.naturalWidth > 0) {
            c.drawImage(img, obj.x, obj.y, obj.w, obj.h);
        }
        return;
    }

    c.save();
    c.strokeStyle = obj.color;
    c.fillStyle = obj.color;
    c.lineWidth = obj.width || 4;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    applyDashPattern(c, obj.type === 'highlighter' ? 'solid' : (obj.strokeStyle || 'solid'), obj.width || 4);

    if (obj.type === 'pen' || obj.type === 'highlighter') {
        if (obj.type === 'pen' && obj.closed && obj.points?.length >= 3) {
            const path = new Path2D();
            path.moveTo(obj.points[0].x, obj.points[0].y);
            for (let i = 1; i < obj.points.length; i++) path.lineTo(obj.points[i].x, obj.points[i].y);
            path.closePath();

            const fCol = obj.fillColor || obj.color;
            const fOp = obj.fillOpacity ?? 0.35;
            if (fOp > 0.01) {
                const b = getObjectBounds(obj);
                c.save();
                if (obj.fillStyle === 'hatched' && b) {
                    c.clip(path);
                    c.fillStyle = hexToRgba(fCol, fOp * 0.22);
                    c.fillRect(b.x, b.y, b.w, b.h);
                    c.strokeStyle = hexToRgba(fCol, Math.min(1, fOp * 1.15));
                    c.lineWidth = Math.max(1.2, (obj.width || 3) * 0.45);
                    const gap = Math.max(8, (obj.width || 3) * 2.2);
                    const diag = b.w + b.h;
                    c.beginPath();
                    for (let d = -diag; d < diag * 2; d += gap) {
                        c.moveTo(b.x + d, b.y);
                        c.lineTo(b.x + d - b.h, b.y + b.h);
                    }
                    c.stroke();
                } else {
                    c.fillStyle = hexToRgba(fCol, fOp);
                    c.fill(path);
                }
                c.restore();
            }
            if ((obj.width || 4) > 0 && (obj.strokeOpacity ?? 1) > 0.01) {
                c.stroke(path);
            }
        } else {
            drawPolylinePath(c, obj.points);
            c.stroke();
        }
    } else if (obj.type === 'line' || obj.type === 'arrow') {
        let tx1, ty1, tx2, ty2;
        if (obj.points && obj.points.length >= 2) {
            drawPolylinePath(c, obj.points);
            c.stroke();
            const n = obj.points.length;
            const prevIdx = Math.max(0, n - 4);
            tx1 = obj.points[prevIdx].x;
            ty1 = obj.points[prevIdx].y;
            tx2 = obj.points[n - 1].x;
            ty2 = obj.points[n - 1].y;
        } else {
            tx1 = obj.x1; ty1 = obj.y1;
            tx2 = obj.x2; ty2 = obj.y2;
            c.beginPath();
            c.moveTo(tx1, ty1);
            c.lineTo(tx2, ty2);
            c.stroke();
        }
        if (obj.type === 'arrow') {
            const ang = Math.atan2(ty2 - ty1, tx2 - tx1);
            const headLen = Math.max(10, (obj.width || 4) * 2.8 + 4);
            c.setLineDash([]);
            c.beginPath();
            c.moveTo(tx2, ty2);
            c.lineTo(tx2 - headLen * Math.cos(ang - Math.PI / 6), ty2 - headLen * Math.sin(ang - Math.PI / 6));
            c.moveTo(tx2, ty2);
            c.lineTo(tx2 - headLen * Math.cos(ang + Math.PI / 6), ty2 - headLen * Math.sin(ang + Math.PI / 6));
            c.stroke();
        }
    } else if (obj.type === 'shape') {
        c.setLineDash([]);
        const x = obj.x, y = obj.y, w = obj.w, h = obj.h;
        const path = new Path2D();
        if (obj.shapeType === 'circle') {
            path.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
        } else if (obj.shapeType === 'triangle') {
            path.moveTo(x + w / 2, y);
            path.lineTo(x + w, y + h);
            path.lineTo(x, y + h);
            path.closePath();
        } else {
            path.rect(x, y, w, h);
        }

        const fCol = obj.fillColor || obj.color;
        const fOp = obj.fillOpacity !== undefined ? obj.fillOpacity : (obj.fill ? 0.25 : 0);
        const fStyle = obj.fillStyle || 'solid';
        const sCol = obj.strokeColor || obj.color;
        const sOp = obj.strokeOpacity !== undefined ? obj.strokeOpacity : 1.0;

        if (fOp > 0.01) {
            c.save();
            if (fStyle === 'hatched') {
                c.clip(path);
                const bx = Math.min(x, x + w);
                const by = Math.min(y, y + h);
                const bw = Math.abs(w);
                const bh = Math.abs(h);

                c.fillStyle = hexToRgba(fCol, fOp * 0.22);
                c.fillRect(bx, by, bw, bh);

                c.strokeStyle = hexToRgba(fCol, Math.min(1, fOp * 1.15));
                c.lineWidth = Math.max(1.2, (obj.width || 3) * 0.45);
                const gap = Math.max(8, (obj.width || 3) * 2.2);
                const diag = bw + bh;
                c.beginPath();
                for (let d = -diag; d < diag * 2; d += gap) {
                    c.moveTo(bx + d, by);
                    c.lineTo(bx + d - bh, by + bh);
                }
                c.stroke();
            } else {
                c.fillStyle = hexToRgba(fCol, fOp);
                c.fill(path);
            }
            c.restore();
        }
        if (sOp > 0.01 && (obj.width || 4) > 0) {
            c.save();
            c.strokeStyle = hexToRgba(sCol, sOp);
            c.stroke(path);
            c.restore();
        }
    } else if (obj.type === 'stamp') {
        const s = obj.size || 40;
        const isHigh = obj.stampType === 'H';
        const col = isHigh ? '#2563eb' : '#dc2626';
        c.font = `900 ${s}px 'Inter', 'Roboto', sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineWidth = Math.max(2.5, s * 0.14);
        c.strokeStyle = '#ffffff';
        c.strokeText(obj.stampType, obj.x, obj.y);
        c.fillStyle = col;
        c.fillText(obj.stampType, obj.x, obj.y);
    }

    c.restore();
}

function getNormalizedFadeDirs(obj) {
    if (Array.isArray(obj.fadeDirs)) return obj.fadeDirs;
    if (obj.fadeDir && obj.fadeDir !== 'none') return [obj.fadeDir];
    return [];
}

function applyCanvasShadowEffect(targetCtx, obj) {
    const eff = getObjEffect(obj);
    if (!eff || eff.type === 'none') return;

    if (eff.type === 'drop') {
        const rad = ((eff.direction ?? -45) * Math.PI) / 180;
        const dist = ((eff.offset ?? 20) / 100) * 28;
        targetCtx.shadowColor = hexToRgba(eff.color || '#000000', (eff.transparency ?? 50) / 100);
        targetCtx.shadowBlur = ((eff.blur ?? 10) / 100) * 36;
        targetCtx.shadowOffsetX = Math.cos(rad) * dist;
        targetCtx.shadowOffsetY = -Math.sin(rad) * dist;
    } else if (eff.type === 'glow' || eff.type === 'neon') {
        const inten = (eff.intensity ?? 45) / 100;
        targetCtx.shadowColor = eff.color || obj.color || '#3b82f6';
        targetCtx.shadowBlur = 4 + inten * 30;
        targetCtx.shadowOffsetX = 0;
        targetCtx.shadowOffsetY = 0;
    }
}

function applyObjRotation(targetCtx, obj) {
    if (!obj || !obj.rotationDeg) return;
    const b = getObjectBounds(obj);
    if (!b) return;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    targetCtx.translate(cx, cy);
    targetCtx.rotate((obj.rotationDeg * Math.PI) / 180);
    targetCtx.translate(-cx, -cy);
}

function drawObject(obj) {
    if (!obj) return;

    const fadeDirs = getNormalizedFadeDirs(obj);
    const opacity = Number.isFinite(obj.opacity) ? obj.opacity : (obj.type === 'highlighter' ? 0.45 : 1.0);
    if (opacity <= 0.001) return;
    const eff = getObjEffect(obj);
    const needsScratch = obj.type === 'highlighter' || fadeDirs.length > 0 || opacity < 0.999;

    if (!needsScratch) {
        ctx.save();
        applyObjRotation(ctx, obj);
        if (obj.type !== 'text' && eff.type === 'echo') {
            const rad = ((eff.direction ?? -52) * Math.PI) / 180;
            const dist = ((eff.offset ?? 13) / 100) * 24;
            ctx.save();
            ctx.globalAlpha = 0.38;
            ctx.translate(Math.cos(rad) * dist, -Math.sin(rad) * dist);
            drawObjectGeometry(ctx, obj);
            ctx.restore();
        }
        applyCanvasShadowEffect(ctx, obj);
        drawObjectGeometry(ctx, obj);
        ctx.restore();
        return;
    }

    const { w: vw, h: vh } = getViewportSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (!scratchCanvas) {
        scratchCanvas = document.createElement('canvas');
        scratchCtx = scratchCanvas.getContext('2d');
    }
    if (scratchCanvas.width !== vw * dpr || scratchCanvas.height !== vh * dpr) {
        scratchCanvas.width = vw * dpr;
        scratchCanvas.height = vh * dpr;
    }

    const sc = scratchCtx;
    sc.setTransform(dpr, 0, 0, dpr, 0, 0);
    sc.clearRect(0, 0, vw, vh);
    sc.globalCompositeOperation = 'source-over';
    sc.save(); applyObjRotation(sc, obj);
    drawObjectGeometry(sc, obj);
    sc.restore();

    if (fadeDirs.length > 0) {
        const b = getObjectBounds(obj);
        if (b) {
            sc.globalCompositeOperation = 'destination-in';
            const spd = Math.max(0.1, Math.min(1.0, obj.fadeSpeed ?? 0.55));
            const hasTopAndBot = fadeDirs.includes('top') && fadeDirs.includes('bottom');
            const hasLeftAndRight = fadeDirs.includes('left') && fadeDirs.includes('right');

            const pad = 16;
            const rx = b.x - pad, ry = b.y - pad, rw = b.w + pad * 2, rh = b.h + pad * 2;

            fadeDirs.forEach((dir) => {
                let grad = null;
                if (dir === 'middle') {
                    const cx = b.x + b.w / 2;
                    const cy = b.y + b.h / 2;
                    const reach = Math.max(0.18, 1.15 - spd * 0.85);
                    const maxR = Math.max(12, Math.hypot(b.w / 2, b.h / 2) * reach);
                    grad = sc.createRadialGradient(cx, cy, maxR * 0.06, cx, cy, maxR);
                    grad.addColorStop(0, 'rgba(0,0,0,1)');
                    grad.addColorStop(1, 'rgba(0,0,0,0)');
                } else if (dir === 'top') {
                    const depth = hasTopAndBot ? Math.max(0.12, 0.5 - spd * 0.36) : Math.max(0.15, 1.0 - spd * 0.82);
                    grad = sc.createLinearGradient(0, b.y, 0, b.y + b.h * depth);
                    grad.addColorStop(0, 'rgba(0,0,0,0)');
                    grad.addColorStop(1, 'rgba(0,0,0,1)');
                } else if (dir === 'bottom') {
                    const depth = hasTopAndBot ? Math.max(0.12, 0.5 - spd * 0.36) : Math.max(0.15, 1.0 - spd * 0.82);
                    grad = sc.createLinearGradient(0, b.y + b.h, 0, b.y + b.h - b.h * depth);
                    grad.addColorStop(0, 'rgba(0,0,0,0)');
                    grad.addColorStop(1, 'rgba(0,0,0,1)');
                } else if (dir === 'left') {
                    const depth = hasLeftAndRight ? Math.max(0.12, 0.5 - spd * 0.36) : Math.max(0.15, 1.0 - spd * 0.82);
                    grad = sc.createLinearGradient(b.x, 0, b.x + b.w * depth, 0);
                    grad.addColorStop(0, 'rgba(0,0,0,0)');
                    grad.addColorStop(1, 'rgba(0,0,0,1)');
                } else if (dir === 'right') {
                    const depth = hasLeftAndRight ? Math.max(0.12, 0.5 - spd * 0.36) : Math.max(0.15, 1.0 - spd * 0.82);
                    grad = sc.createLinearGradient(b.x + b.w, 0, b.x + b.w - b.w * depth, 0);
                    grad.addColorStop(0, 'rgba(0,0,0,0)');
                    grad.addColorStop(1, 'rgba(0,0,0,1)');
                }

                if (grad) {
                    sc.fillStyle = grad;
                    sc.fillRect(rx, ry, rw, rh);
                }
            });
        }
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1.0, opacity));
    applyCanvasShadowEffect(ctx, obj);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(scratchCanvas, 0, 0);
    ctx.restore();
}

function drawSelectionBox(obj) {
    const b = getObjectBounds(obj);
    if (!b) return;
    ctx.save();
    applyObjRotation(ctx, obj);

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.setLineDash([]);

    const corners = [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x + b.w, b.y + b.h],
        [b.x, b.y + b.h]
    ];
    corners.forEach(([cx, cy]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.rect(cx - 4.5, cy - 4.5, 9, 9);
        ctx.fill();
        ctx.stroke();
    });

    // Top rotation stalk + handle rotates with the shape
    const rcx = b.x + b.w / 2;
    const rcy = b.y - 22;
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rcx, b.y);
    ctx.lineTo(rcx, rcy);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(rcx, rcy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
}

function redrawAll() {
    if (!canvasEl || !ctx) return;
    const { w, h } = getViewportSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvasEl.width !== w * dpr || canvasEl.height !== h * dpr) {
        canvasEl.width = w * dpr;
        canvasEl.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const renderSource = animPlaybackActive && Array.isArray(animPlaybackList) ? animPlaybackList : objects;

    // Re-project every geo-anchored object to the current map viewport/zoom!
    const activeDragId = (interaction?.kind === 'move' || interaction?.kind === 'resize') ? interaction.obj?.id : null;
    renderSource.forEach((obj) => {
        if (obj.id !== activeDragId) projectObjectFromGeo(obj);
    });

    if (animPlaybackActive) {
        if (animGlobalAlpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = animGlobalAlpha;
            const schedule = computeAnimSchedule(renderSource);
            // Pass 1: Highlighters behind everything
            schedule.forEach(({ obj, anim, start, dur }) => {
                if (obj.type !== 'highlighter') return;
                const prog = anim.type === 'none' ? 1 : Math.max(0, Math.min(1, (animElapsedSec - start) / dur));
                drawAnimatedObject(obj, anim.type, prog);
            });
            // Pass 2: All other drawings/fronts/text on top
            schedule.forEach(({ obj, anim, start, dur }) => {
                if (obj.type === 'highlighter') return;
                const prog = anim.type === 'none' ? 1 : Math.max(0, Math.min(1, (animElapsedSec - start) / dur));
                drawAnimatedObject(obj, anim.type, prog);
            });
            ctx.restore();
        }
    } else {
        // Normal 2-pass render
        renderSource.forEach((obj) => {
            if (obj.type === 'highlighter') drawObject(obj);
        });
        if (activeDraft?.type === 'highlighter') drawObject(activeDraft);

        renderSource.forEach((obj) => {
            if (obj.type !== 'highlighter') drawObject(obj);
        });
        if (activeDraft && activeDraft.type !== 'highlighter') drawObject(activeDraft);
    }
    if (drawModeActive && !animPlaybackActive && selectedObjId) {
        const sel = objects.find((o) => o.id === selectedObjId);
        if (sel) drawSelectionBox(sel);
    }
}

/* =========================================================================
   RIGHT-CLICK CONTEXT MENU (Order + Full Legend Effects Picker)
   ========================================================================= */

function reorderDrawObject(objId, action) {
    const obj = objects.find((o) => o.id === objId);
    if (!obj) return;

    const isHl = obj.type === 'highlighter';
    const group = objects.filter((o) => (o.type === 'highlighter') === isHl);
    const other = objects.filter((o) => (o.type === 'highlighter') !== isHl);
    const idx = group.findIndex((o) => o.id === objId);
    if (idx === -1) return;

    if (action === 'front') {
        group.splice(idx, 1);
        group.push(obj);
    } else if (action === 'back') {
        group.splice(idx, 1);
        group.unshift(obj);
    } else if (action === 'forward' && idx < group.length - 1) {
        [group[idx], group[idx + 1]] = [group[idx + 1], group[idx]];
    } else if (action === 'backward' && idx > 0) {
        [group[idx], group[idx - 1]] = [group[idx - 1], group[idx]];
    }

    objects = isHl ? [...group, ...other] : [...other, ...group];
    pushUndoSnapshot();
    redrawAll();
}

function hideDrawContextMenu() {
    if (ctxMenuEl) ctxMenuEl.style.display = 'none';
}

function showDrawContextMenu(clientX, clientY, obj, openEffectsDirectly = false) {
    if (!obj || !drawModeActive) return;
    selectedObjId = obj.id;
    redrawAll();
    renderOptionsStrip();

    if (!ctxMenuEl) {
        ctxMenuEl = document.createElement('div');
        ctxMenuEl.id = 'draw-context-menu';
        ctxMenuEl.className = 'legend-context-menu draw-context-menu';
        document.body.appendChild(ctxMenuEl);
        ctxMenuEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

    let subPanel = openEffectsDirectly ? 'effects' : 'root'; // 'root' | 'order' | 'effects'

    const renderMenu = () => {
        const eff = getObjEffect(obj);
        if (subPanel === 'order') {
            ctxMenuEl.innerHTML = `
                <button type="button" class="legend-ctx-item is-back-row" data-sub="root">← Order</button>
                <button type="button" class="legend-ctx-item" data-order="front">Bring to front</button>
                <button type="button" class="legend-ctx-item" data-order="forward">Bring forward</button>
                <button type="button" class="legend-ctx-item" data-order="backward">Send backward</button>
                <button type="button" class="legend-ctx-item" data-order="back">Send to back</button>
            `;
        } else if (subPanel === 'effects') {
            const avail = obj.type === 'text'
                ? ALL_EFFECT_TYPES
                : ALL_EFFECT_TYPES.filter((e) => ['none', 'drop', 'glow', 'echo'].includes(e.id));

            let slidersHtml = '';
            if (eff.type === 'drop') {
                slidersHtml = `
                    <label class="draw-ctx-slider-row"><span>Offset</span><input type="range" min="0" max="100" value="${eff.offset ?? 20}" data-eff-p="offset"></label>
                    <label class="draw-ctx-slider-row"><span>Blur</span><input type="range" min="0" max="100" value="${eff.blur ?? 10}" data-eff-p="blur"></label>
                    <label class="draw-ctx-slider-row"><span>Opacity</span><input type="range" min="0" max="100" value="${eff.transparency ?? 50}" data-eff-p="transparency"></label>
                    <label class="draw-ctx-slider-row"><span>Color</span><input type="color" value="${eff.color || '#000000'}" data-eff-c="color"></label>
                `;
            } else if (eff.type === 'glow' || eff.type === 'neon') {
                slidersHtml = `
                    <label class="draw-ctx-slider-row"><span>Intensity</span><input type="range" min="0" max="100" value="${eff.intensity ?? 45}" data-eff-p="intensity"></label>
                    <label class="draw-ctx-slider-row"><span>Color</span><input type="color" value="${eff.color || '#3b82f6'}" data-eff-c="color"></label>
                `;
            } else if (eff.type === 'echo') {
                slidersHtml = `
                    <label class="draw-ctx-slider-row"><span>Offset</span><input type="range" min="0" max="100" value="${eff.offset ?? 13}" data-eff-p="offset"></label>
                    <label class="draw-ctx-slider-row"><span>Color</span><input type="color" value="${eff.color || '#000000'}" data-eff-c="color"></label>
                `;
            } else if (eff.type === 'outline' || eff.type === 'hollow' || eff.type === 'splice') {
                slidersHtml = `
                    <label class="draw-ctx-slider-row"><span>Thick</span><input type="range" min="0" max="100" value="${eff.thickness ?? 50}" data-eff-p="thickness"></label>
                    ${eff.type !== 'hollow' ? `<label class="draw-ctx-slider-row"><span>Color</span><input type="color" value="${eff.color || '#000000'}" data-eff-c="color"></label>` : ''}
                `;
            } else if (eff.type === 'background') {
                slidersHtml = `
                    <label class="draw-ctx-slider-row"><span>Spread</span><input type="range" min="0" max="100" value="${eff.spread ?? 50}" data-eff-p="spread"></label>
                    <label class="draw-ctx-slider-row"><span>Round</span><input type="range" min="0" max="100" value="${eff.roundness ?? 50}" data-eff-p="roundness"></label>
                    <label class="draw-ctx-slider-row"><span>Color</span><input type="color" value="${eff.color || '#facc15'}" data-eff-c="color"></label>
                `;
            }

            ctxMenuEl.innerHTML = `
                <button type="button" class="legend-ctx-item is-back-row" data-sub="root">← Effects</button>
                <div class="draw-ctx-eff-grid">
                    ${avail.map((ef) => `
                        <button type="button" class="draw-ctx-eff-btn ${eff.type === ef.id ? 'active' : ''}" data-pick-eff="${ef.id}">${ef.label}</button>
                    `).join('')}
                </div>
                ${slidersHtml ? `<div class="draw-ctx-sliders">${slidersHtml}</div>` : ''}
            `;
        } else {
            ctxMenuEl.innerHTML = `
                <button type="button" class="legend-ctx-item" data-sub="order">
                    <span>Order</span><span style="margin-left:auto;opacity:0.6;">▸</span>
                </button>
                <button type="button" class="legend-ctx-item" data-sub="effects">
                    <span>Effects…</span><span style="margin-left:auto;opacity:0.6;">▸</span>
                </button>
                <button type="button" class="legend-ctx-item is-danger-item" data-del="1">
                    <span>Delete</span>
                </button>
            `;
        }

        ctxMenuEl.querySelectorAll('[data-sub]').forEach((b) => {
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                subPanel = b.dataset.sub;
                renderMenu();
            });
        });

        ctxMenuEl.querySelectorAll('[data-order]').forEach((b) => {
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                reorderDrawObject(obj.id, b.dataset.order);
                hideDrawContextMenu();
            });
        });

        ctxMenuEl.querySelector('[data-del]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            objects = objects.filter((o) => o.id !== obj.id);
            selectedObjId = null;
            pushUndoSnapshot();
            redrawAll();
            renderOptionsStrip();
            hideDrawContextMenu();
        });

        ctxMenuEl.querySelectorAll('[data-pick-eff]').forEach((b) => {
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                const type = b.dataset.pickEff;
                obj.effectObj = { type, ...(DEFAULT_EFFECT_PRESETS[type] || {}) };
                pushUndoSnapshot();
                redrawAll();
                renderMenu();
            });
        });

        ctxMenuEl.querySelectorAll('[data-eff-p]').forEach((inp) => {
            inp.addEventListener('input', (e) => {
                const prop = e.target.dataset.effP;
                obj.effectObj = { ...(getObjEffect(obj)), [prop]: parseFloat(e.target.value) };
                redrawAll();
            });
            inp.addEventListener('change', () => pushUndoSnapshot());
        });

        ctxMenuEl.querySelectorAll('[data-eff-c]').forEach((inp) => {
            inp.addEventListener('input', (e) => {
                const prop = e.target.dataset.effC;
                obj.effectObj = { ...(getObjEffect(obj)), [prop]: e.target.value };
                redrawAll();
            });
            inp.addEventListener('change', () => pushUndoSnapshot());
        });
    };

    renderMenu();
    ctxMenuEl.style.display = 'flex';

    const z = getCssZoomFactor();
    const menuW = ctxMenuEl.offsetWidth || 210;
    const menuH = ctxMenuEl.offsetHeight || 190;
    const cx = Math.max(8, Math.min((window.innerWidth / z) - menuW - 8, clientX / z));
    const cy = Math.max(8, Math.min((window.innerHeight / z) - menuH - 8, clientY / z));
    ctxMenuEl.style.left = `${Math.round(cx)}px`;
    ctxMenuEl.style.top = `${Math.round(cy)}px`;
}

/* =========================================================================
   INLINE TEXT INPUT
   ========================================================================= */

function closeInlineTextInput(commit = true) {
    if (!inlineTextInput) return;
    const val = inlineTextInput.value.trim();
    const targetId = inlineTextInput.dataset.targetId;
    const x = parseFloat(inlineTextInput.dataset.x);
    const y = parseFloat(inlineTextInput.dataset.y);

    inlineTextInput.remove();
    inlineTextInput = null;

    if (commit && val) {
        if (targetId) {
            const existing = objects.find((o) => o.id === targetId);
            if (existing) existing.text = val;
        } else {
            const newObj = {
                id: `draw_${++objCounter}`,
                type: 'text',
                x, y,
                text: val,
                color: activeColor,
                fontFamily: textFont,
                fontSize: textSize,
                labelBox: textLabelBox,
                effectObj: { ...textEffectObj },
                opacity: activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            syncObjectToGeo(newObj);
            objects.push(newObj);
            selectedObjId = newObj.id;
        }
        pushUndoSnapshot();
    }
    redrawAll();
    renderOptionsStrip();
}

function openInlineTextInput(x, y, existingObj = null) {
    closeInlineTextInput(true);
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'draw-inline-text-input';
    inp.placeholder = 'Type label...';
    inp.value = existingObj ? existingObj.text : '';
    inp.dataset.targetId = existingObj ? existingObj.id : '';
    inp.dataset.x = String(existingObj ? existingObj.x : x);
    inp.dataset.y = String(existingObj ? existingObj.y : y);
    inp.style.left = `${Math.round(existingObj ? existingObj.x : x)}px`;
    inp.style.top = `${Math.round(existingObj ? existingObj.y : y)}px`;
    inp.style.fontFamily = existingObj ? existingObj.fontFamily : textFont;
    inp.style.fontSize = `${existingObj ? existingObj.fontSize : textSize}px`;
    inp.style.color = existingObj ? existingObj.color : activeColor;

    document.body.appendChild(inp);
    inlineTextInput = inp;
    setTimeout(() => { inp.focus(); inp.select(); }, 10);

    inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') closeInlineTextInput(true);
        else if (e.key === 'Escape') closeInlineTextInput(false);
    });
    inp.addEventListener('blur', () => closeInlineTextInput(true));
}

/* =========================================================================
   FLOATING TOOLBAR & CONTEXTUAL OPTIONS STRIP UI
   ========================================================================= */

function syncActionButtons() {
    const undoBtn = toolbarEl?.querySelector('#btn-draw-undo');
    const redoBtn = toolbarEl?.querySelector('#btn-draw-redo');
    const clearBtn = toolbarEl?.querySelector('#btn-draw-clear');
    if (undoBtn) undoBtn.disabled = undoStack.length <= 1;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;
    if (clearBtn) clearBtn.disabled = objects.length === 0;
}

function getFrontMiniSvg(type) {
    if (type === 'cold') return `<svg width="24" height="12" viewBox="0 0 24 12"><line x1="1" y1="9" x2="23" y2="9" stroke="#2563eb" stroke-width="2"/><polygon points="5,9 9,9 7,3" fill="#2563eb"/><polygon points="15,9 19,9 17,3" fill="#2563eb"/></svg>`;
    if (type === 'warm') return `<svg width="24" height="12" viewBox="0 0 24 12"><line x1="1" y1="9" x2="23" y2="9" stroke="#dc2626" stroke-width="2"/><path d="M4,9 A3,3 0 0,1 10,9 Z" fill="#dc2626"/><path d="M14,9 A3,3 0 0,1 20,9 Z" fill="#dc2626"/></svg>`;
    if (type === 'stationary') return `<svg width="24" height="14" viewBox="0 0 24 14"><line x1="1" y1="7" x2="12" y2="7" stroke="#2563eb" stroke-width="2"/><line x1="12" y1="7" x2="23" y2="7" stroke="#dc2626" stroke-width="2"/><polygon points="4,7 9,7 6.5,12" fill="#2563eb"/><path d="M14,7 A3,3 0 0,1 20,7 Z" fill="#dc2626"/></svg>`;
    if (type === 'occluded') return `<svg width="24" height="12" viewBox="0 0 24 12"><line x1="1" y1="3" x2="23" y2="3" stroke="#7c3aed" stroke-width="2"/><polygon points="4,3 9,3 6.5,9" fill="#7c3aed"/><path d="M14,3 A3,3 0 0,0 20,3 Z" fill="#7c3aed"/></svg>`;
    if (type === 'trough') return `<svg width="24" height="12" viewBox="0 0 24 12"><line x1="1" y1="6" x2="23" y2="6" stroke="#b45309" stroke-width="2.2" stroke-dasharray="4 3"/></svg>`;
    return `<svg width="24" height="12" viewBox="0 0 24 12"><line x1="1" y1="9" x2="23" y2="9" stroke="#b45309" stroke-width="2"/><path d="M4,9 A3,3 0 0,1 10,9" fill="none" stroke="#b45309" stroke-width="1.8"/><path d="M14,9 A3,3 0 0,1 20,9" fill="none" stroke="#b45309" stroke-width="1.8"/></svg>`;
}

function renderOptionsStrip() {
    if (!optionsStripEl) return;

    const selObj = selectedObjId ? objects.find((o) => o.id === selectedObjId) : null;
    const contextTool = selObj ? selObj.type : activeTool;
    const isHighlighter = contextTool === 'highlighter';
    const canFade = contextTool !== 'eraser' && contextTool !== 'pan' && !(contextTool === 'select' && !selObj);

    const curDirs = selObj ? getNormalizedFadeDirs(selObj) : activeFadeDirs;
    const curOp = Math.round((selObj ? (selObj.opacity ?? (isHighlighter ? 0.45 : 1)) : (isHighlighter ? hlOpacity : activeOpacity)) * 100);
    const curSpeed = Math.round((selObj ? (selObj.fadeSpeed ?? 0.55) : activeFadeSpeed) * 100);
    const showFadeControls = isHighlighter || fadePanelOpen || curDirs.length > 0;

    let html = '';

    if (customWidthOpen) {
        html += `
            <div class="draw-opt-group">
                <span class="draw-opt-kicker">SIZE</span>
                <input id="draw-custom-width-slider" class="draw-opt-slider is-wide" type="range" min="1" max="80" step="1" value="${activeWidth}" />
                <span id="draw-custom-width-val" class="draw-opt-val">${activeWidth}px</span>
            </div>
        `;
    }

    if (contextTool === 'front') {
        const curType = selObj ? selObj.frontType : frontType;
        html += `
            <div class="draw-opt-group">
                <span class="draw-opt-kicker">FRONT</span>
                ${FRONT_TYPES.map((f) => `
                    <button type="button" class="draw-opt-pill ${curType === f.id ? 'active' : ''}" data-front-type="${f.id}">
                        ${getFrontMiniSvg(f.id)}
                        <span>${f.label}</span>
                    </button>
                `).join('')}
                <span class="draw-opt-sep"></span>
                <button type="button" id="btn-front-flip" class="draw-opt-pill"><span>↺ Flip side</span></button>
            </div>
        `;
        } else if (contextTool === 'fill' || (selObj?.type === 'pen' && selObj.closed)) {
        const curFillStyle = selObj ? (selObj.fillStyle || 'solid') : fillToolStyle;
        const curFillCol = selObj ? (selObj.fillColor || selObj.color) : fillToolColor;
        const curFillOp = Math.round((selObj ? (selObj.fillOpacity ?? 0.35) : fillToolOpacity) * 100);
        html += `
            <div class="draw-opt-group">
                <span class="draw-opt-kicker">FILL</span>
                <button type="button" class="draw-opt-pill ${curFillStyle === 'solid' ? 'active' : ''}" data-free-fill-style="solid">Solid</button>
                <button type="button" class="draw-opt-pill ${curFillStyle === 'hatched' ? 'active' : ''}" data-free-fill-style="hatched">Hatched</button>
                <input id="draw-free-fill-col" class="draw-opt-color" type="color" value="${curFillCol}" title="Fill Color" />
                <input id="draw-free-fill-op" class="draw-opt-slider" type="range" min="0" max="100" step="5" value="${curFillOp}" title="Fill Opacity" />
                <span id="draw-free-fill-op-val" class="draw-opt-val">${curFillOp}%</span>
            </div>
        `;
    } else if (contextTool === 'pen' || contextTool === 'line' || contextTool === 'arrow') {
        const curStyle = selObj ? (selObj.strokeStyle || 'solid') : strokeStyle;
        html += `
            <div class="draw-opt-group">
                ${contextTool === 'arrow' && !selObj ? `
                    <span class="draw-opt-kicker">ARROW</span>
                    <button type="button" class="draw-opt-pill ${!arrowCurved ? 'active' : ''}" data-arrow-curved="0">Straight</button>
                    <button type="button" class="draw-opt-pill ${arrowCurved ? 'active' : ''}" data-arrow-curved="1">Curved</button>
                    <span class="draw-opt-sep"></span>
                ` : '<span class="draw-opt-kicker">STROKE</span>'}
                ${['solid', 'dashed', 'dotted'].map((s) => `
                    <button type="button" class="draw-opt-pill ${curStyle === s ? 'active' : ''}" data-stroke-style="${s}">
                        <span>${s[0].toUpperCase() + s.slice(1)}</span>
                    </button>
                `).join('')}
                ${contextTool === 'pen' ? `
                    <span class="draw-opt-sep"></span>
                    <span class="draw-opt-label">Smooth</span>
                    <input id="draw-smooth-slider" class="draw-opt-slider" type="range" min="0" max="100" step="5" value="${strokeSmoothing}" />
                    <span id="draw-smooth-val" class="draw-opt-val">${strokeSmoothing}%</span>
                ` : ''}
            </div>
        `;
    } else if (contextTool === 'shape') {
        const curShape = selObj ? selObj.shapeType : shapeType;
        const curFillStyle = selObj ? (selObj.fillStyle || 'solid') : shapeFillStyle;
        const curFillCol = selObj ? (selObj.fillColor || selObj.color) : shapeFillColor;
        const curFillOp = Math.round((selObj ? (selObj.fillOpacity ?? 0.25) : shapeFillOpacity) * 100);
        const curStrokeCol = selObj ? (selObj.strokeColor || selObj.color) : shapeStrokeColor;
        const curStrokeOp = Math.round((selObj ? (selObj.strokeOpacity ?? 1) : shapeStrokeOpacity) * 100);

        html += `
            <div class="draw-opt-group">
                <span class="draw-opt-kicker">SHAPE</span>
                ${[
                    { id: 'rect', label: 'Rect' },
                    { id: 'circle', label: 'Circle' },
                    { id: 'triangle', label: 'Tri' }
                ].map((sh) => `
                    <button type="button" class="draw-opt-pill ${curShape === sh.id ? 'active' : ''}" data-shape-type="${sh.id}">${sh.label}</button>
                `).join('')}
                <span class="draw-opt-sep"></span>
                <span class="draw-opt-label">Fill</span>
                <button type="button" class="draw-opt-pill ${curFillStyle === 'solid' ? 'active' : ''}" data-shape-fill-style="solid">Solid</button>
                <button type="button" class="draw-opt-pill ${curFillStyle === 'hatched' ? 'active' : ''}" data-shape-fill-style="hatched">Hatched</button>
                <input id="draw-shape-fill-col" class="draw-opt-color" type="color" value="${curFillCol}" title="Fill Color" />
                <input id="draw-shape-fill-op" class="draw-opt-slider" type="range" min="0" max="100" step="5" value="${curFillOp}" title="Fill Opacity" />
                <span id="draw-shape-fill-op-val" class="draw-opt-val">${curFillOp}%</span>
                <span class="draw-opt-sep"></span>
                <span class="draw-opt-label">Line</span>
                <input id="draw-shape-stroke-col" class="draw-opt-color" type="color" value="${curStrokeCol}" title="Outline Color" />
                <input id="draw-shape-stroke-op" class="draw-opt-slider" type="range" min="0" max="100" step="5" value="${curStrokeOp}" title="Outline Opacity" />
                <span id="draw-shape-stroke-op-val" class="draw-opt-val">${curStrokeOp}%</span>
            </div>
        `;
    } else if (contextTool === 'text') {
        const curFont = selObj ? selObj.fontFamily : textFont;
        const curSize = selObj ? Math.round(selObj.baseFontSize || selObj.fontSize || 20) : textSize;
        const curBox = selObj ? selObj.labelBox : textLabelBox;
        const curEff = selObj ? getObjEffect(selObj) : textEffectObj;
        html += `
            <div class="draw-opt-group">
                <span class="draw-opt-kicker">TEXT</span>
                <select id="draw-text-font" class="draw-opt-select">
                    ${TEXT_FONTS.map((f) => `<option value="${f.value}" ${curFont === f.value ? 'selected' : ''}>${f.label}</option>`).join('')}
                </select>
                <input id="draw-text-size" class="draw-opt-num" type="number" min="10" max="120" value="${curSize}" />
                <button type="button" id="btn-draw-label-box" class="draw-opt-pill ${curBox ? 'active' : ''}">Label Box</button>
                <button type="button" id="btn-draw-text-effects" class="draw-opt-pill ${effectsPanelOpen || curEff.type !== 'none' ? 'active' : ''}">Effects…</button>
                ${effectsPanelOpen ? `
                    <span class="draw-opt-sep"></span>
                    ${ALL_EFFECT_TYPES.map((ef) => `
                        <button type="button" class="draw-opt-pill ${curEff.type === ef.id ? 'active' : ''}" data-text-effect="${ef.id}">${ef.label}</button>
                    `).join('')}
                ` : ''}
            </div>
        `;
    }

    if (canFade) {
        if (!isHighlighter) {
            html += `
                <div class="draw-opt-group">
                    ${html ? '<span class="draw-opt-sep"></span>' : ''}
                    <button type="button" id="btn-toggle-universal-fade" class="draw-opt-pill ${showFadeControls ? 'active' : ''}">
                        <span>Fade${curDirs.length > 0 ? ` (${curDirs.length})` : ''}</span>
                    </button>
                </div>
            `;
        }

        if (showFadeControls) {
            html += `
                <div class="draw-opt-group">
                    <span class="draw-opt-sep"></span>
                    <span class="draw-opt-kicker">${isHighlighter ? 'HIGHLIGHT' : 'FADE'}</span>
                    <span class="draw-opt-label">Opacity</span>
                    <input id="draw-hl-opacity" class="draw-opt-slider" type="range" min="10" max="100" step="5" value="${curOp}" />
                    <span id="draw-hl-opacity-val" class="draw-opt-val">${curOp}%</span>
                    <span class="draw-opt-sep"></span>
                    <button type="button" class="draw-opt-pill ${curDirs.length === 0 ? 'active' : ''}" data-hl-fade="none">None</button>
                    ${FADE_DIRS.map((dir) => `
                        <button type="button" class="draw-opt-pill ${curDirs.includes(dir) ? 'active' : ''}" data-hl-fade="${dir}">
                            ${dir[0].toUpperCase() + dir.slice(1)}
                        </button>
                    `).join('')}
                    ${curDirs.length > 0 ? `
                        <span class="draw-opt-sep"></span>
                        <span class="draw-opt-label">Speed</span>
                        <input id="draw-hl-speed" class="draw-opt-slider" type="range" min="10" max="100" step="5" value="${curSpeed}" />
                        <span id="draw-hl-speed-val" class="draw-opt-val">${curSpeed}%</span>
                    ` : ''}
                </div>
            `;
        }
    }

    if (!html) {
        optionsStripEl.style.display = 'none';
        optionsStripEl.innerHTML = '';
        return;
    }

    optionsStripEl.style.display = 'flex';
    optionsStripEl.innerHTML = html;

    // Custom Width Slider
    const cwSlider = optionsStripEl.querySelector('#draw-custom-width-slider');
    cwSlider?.addEventListener('input', (e) => {
        const v = parseInt(e.target.value, 10);
        activeWidth = v;
        widthPresetId = 'custom';
        const vEl = optionsStripEl.querySelector('#draw-custom-width-val');
        if (vEl) vEl.textContent = `${v}px`;
        if (selObj && selObj.type !== 'text') {
            if (selObj.type === 'stamp') { selObj.size = Math.max(20, v * 2); selObj.baseSize = selObj.size; }
            else { selObj.width = v; selObj.baseWidth = v; }
            syncObjectToGeo(selObj);
            redrawAll();
        }
        renderToolbar(false);
    });
    cwSlider?.addEventListener('change', () => { if (selObj) pushUndoSnapshot(); });

    // Front options
    optionsStripEl.querySelectorAll('[data-front-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
            frontType = btn.dataset.frontType;
            if (selObj?.type === 'front') {
                selObj.frontType = frontType;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });

    optionsStripEl.querySelector('#btn-front-flip')?.addEventListener('click', () => {
        frontFlip *= -1;
        if (selObj?.type === 'front') {
            selObj.flipSide = (selObj.flipSide || 1) * -1;
            pushUndoSnapshot();
            redrawAll();
        }
    });

    // Stroke style & smoothing
    optionsStripEl.querySelectorAll('[data-arrow-curved]').forEach((btn) => {
        btn.addEventListener('click', () => {
            arrowCurved = btn.dataset.arrowCurved === '1';
            renderOptionsStrip();
        });
    });
    optionsStripEl.querySelectorAll('[data-stroke-style]').forEach((btn) => {
        btn.addEventListener('click', () => {
            strokeStyle = btn.dataset.strokeStyle;
            if (selObj && (selObj.type === 'pen' || selObj.type === 'line' || selObj.type === 'arrow')) {
                selObj.strokeStyle = strokeStyle;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });

    optionsStripEl.querySelector('#draw-smooth-slider')?.addEventListener('input', (e) => {
        strokeSmoothing = parseInt(e.target.value, 10);
        const valEl = optionsStripEl.querySelector('#draw-smooth-val');
        if (valEl) valEl.textContent = `${strokeSmoothing}%`;
    });

    // Shape type, dual Fill & Outline color + opacity
    optionsStripEl.querySelectorAll('[data-shape-fill-style]').forEach((btn) => {
        btn.addEventListener('click', () => {
            shapeFillStyle = btn.dataset.shapeFillStyle;
            if (selObj?.type === 'shape') {
                selObj.fillStyle = shapeFillStyle;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });
    optionsStripEl.querySelectorAll('[data-shape-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
            shapeType = btn.dataset.shapeType;
            if (selObj?.type === 'shape') {
                selObj.shapeType = shapeType;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });

    optionsStripEl.querySelector('#draw-shape-fill-col')?.addEventListener('input', (e) => {
        shapeFillColor = e.target.value;
        if (selObj?.type === 'shape') { selObj.fillColor = shapeFillColor; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-shape-fill-col')?.addEventListener('change', () => { if (selObj?.type === 'shape') pushUndoSnapshot(); });

    optionsStripEl.querySelector('#draw-shape-fill-op')?.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        shapeFillOpacity = pct / 100;
        const vEl = optionsStripEl.querySelector('#draw-shape-fill-op-val');
        if (vEl) vEl.textContent = `${pct}%`;
        if (selObj?.type === 'shape') { selObj.fillOpacity = shapeFillOpacity; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-shape-fill-op')?.addEventListener('change', () => { if (selObj?.type === 'shape') pushUndoSnapshot(); });

    optionsStripEl.querySelector('#draw-shape-stroke-col')?.addEventListener('input', (e) => {
        shapeStrokeColor = e.target.value;
        if (selObj?.type === 'shape') { selObj.strokeColor = shapeStrokeColor; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-shape-stroke-col')?.addEventListener('change', () => { if (selObj?.type === 'shape') pushUndoSnapshot(); });

    optionsStripEl.querySelector('#draw-shape-stroke-op')?.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        shapeStrokeOpacity = pct / 100;
        const vEl = optionsStripEl.querySelector('#draw-shape-stroke-op-val');
        if (vEl) vEl.textContent = `${pct}%`;
        if (selObj?.type === 'shape') { selObj.strokeOpacity = shapeStrokeOpacity; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-shape-stroke-op')?.addEventListener('change', () => { if (selObj?.type === 'shape') pushUndoSnapshot(); });

    optionsStripEl.querySelectorAll('[data-free-fill-style]').forEach((btn) => {
        btn.addEventListener('click', () => {
            fillToolStyle = btn.dataset.freeFillStyle;
            if (selObj?.type === 'pen' && selObj.closed) {
                selObj.fillStyle = fillToolStyle;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });

    optionsStripEl.querySelector('#draw-free-fill-col')?.addEventListener('input', (e) => {
        fillToolColor = e.target.value;
        if (selObj?.type === 'pen' && selObj.closed) { selObj.fillColor = fillToolColor; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-free-fill-col')?.addEventListener('change', () => { if (selObj?.type === 'pen') pushUndoSnapshot(); });

    optionsStripEl.querySelector('#draw-free-fill-op')?.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        fillToolOpacity = pct / 100;
        const vEl = optionsStripEl.querySelector('#draw-free-fill-op-val');
        if (vEl) vEl.textContent = `${pct}%`;
        if (selObj?.type === 'pen' && selObj.closed) { selObj.fillOpacity = fillToolOpacity; redrawAll(); }
    });
    optionsStripEl.querySelector('#draw-free-fill-op')?.addEventListener('change', () => { if (selObj?.type === 'pen') pushUndoSnapshot(); });

    // Universal Fade & Opacity
    optionsStripEl.querySelector('#btn-toggle-universal-fade')?.addEventListener('click', () => {
        fadePanelOpen = !fadePanelOpen;
        renderOptionsStrip();
    });

    const hlOpEl = optionsStripEl.querySelector('#draw-hl-opacity');
    hlOpEl?.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        if (isHighlighter) hlOpacity = pct / 100;
        else activeOpacity = pct / 100;
        const valEl = optionsStripEl.querySelector('#draw-hl-opacity-val');
        if (valEl) valEl.textContent = `${pct}%`;
        if (selObj) { selObj.opacity = pct / 100; redrawAll(); }
    });
    hlOpEl?.addEventListener('change', () => { if (selObj) pushUndoSnapshot(); });

    optionsStripEl.querySelectorAll('[data-hl-fade]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const dir = btn.dataset.hlFade;
            const targetArr = selObj ? [...getNormalizedFadeDirs(selObj)] : [...activeFadeDirs];
            const nextArr = dir === 'none'
                ? []
                : (targetArr.includes(dir) ? targetArr.filter((d) => d !== dir) : [...targetArr, dir]);

            if (selObj) {
                selObj.fadeDirs = nextArr;
                delete selObj.fadeDir;
                pushUndoSnapshot();
                redrawAll();
            } else {
                activeFadeDirs = nextArr;
            }
            renderOptionsStrip();
        });
    });

    const hlSpdEl = optionsStripEl.querySelector('#draw-hl-speed');
    hlSpdEl?.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        activeFadeSpeed = pct / 100;
        const valEl = optionsStripEl.querySelector('#draw-hl-speed-val');
        if (valEl) valEl.textContent = `${pct}%`;
        if (selObj) { selObj.fadeSpeed = activeFadeSpeed; redrawAll(); }
    });
    hlSpdEl?.addEventListener('change', () => { if (selObj) pushUndoSnapshot(); });

    // Text Options
    optionsStripEl.querySelector('#draw-text-font')?.addEventListener('change', (e) => {
        textFont = e.target.value;
        if (selObj?.type === 'text') {
            selObj.fontFamily = textFont;
            pushUndoSnapshot();
            redrawAll();
        }
    });

    optionsStripEl.querySelector('#draw-text-size')?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        if (!Number.isFinite(val) || val < 10) return;
        textSize = Math.min(120, val);
        if (selObj?.type === 'text') {
            selObj.fontSize = textSize;
            selObj.baseFontSize = textSize;
            syncObjectToGeo(selObj);
            redrawAll();
        }
    });

    optionsStripEl.querySelector('#btn-draw-label-box')?.addEventListener('click', () => {
        textLabelBox = !textLabelBox;
        if (selObj?.type === 'text') {
            selObj.labelBox = textLabelBox;
            pushUndoSnapshot();
            redrawAll();
        }
        renderOptionsStrip();
    });

    optionsStripEl.querySelector('#btn-draw-text-effects')?.addEventListener('click', () => {
        effectsPanelOpen = !effectsPanelOpen;
        renderOptionsStrip();
    });

    optionsStripEl.querySelectorAll('[data-text-effect]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const type = btn.dataset.textEffect;
            const effObj = { type, ...(DEFAULT_EFFECT_PRESETS[type] || {}) };
            textEffectObj = effObj;
            if (selObj?.type === 'text') {
                selObj.effectObj = effObj;
                pushUndoSnapshot();
                redrawAll();
            }
            renderOptionsStrip();
        });
    });
}

function renderToolbar(refreshStrip = true) {
    if (!toolbarEl) return;

    const isPresetColor = PRESET_COLORS.some((c) => c.hex.toLowerCase() === activeColor.toLowerCase());

    toolbarEl.innerHTML = `
        <!-- Group 1: Move Map + Basic Tools + Image Uploader -->
        <div class="draw-bar-group">
            <button type="button" class="draw-tool-btn ${activeTool === 'pan' ? 'active' : ''}" data-tool="pan" title="Move / Zoom Map">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8l-1.5-1.5a2 2 0 0 0-2.8 2.8l5.3 5.3A4 4 0 0 0 9.8 22H16a4 4 0 0 0 4-4v-5a2 2 0 0 0-2-2z"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'select' ? 'active' : ''}" data-tool="select" title="Select, Move & Resize (Right-click for Order/Effects)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 3l7.2 17 2.6-6.2L20 11.2 4 3z"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'pen' ? 'active' : ''}" data-tool="pen" title="Pen (Hold Shift to snap smooth curve/line)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'highlighter' ? 'active' : ''}" data-tool="highlighter" title="Highlighter (Always behind objects)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'line' ? 'active' : ''}" data-tool="line" title="Line">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="20" x2="20" y2="4"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'arrow' ? 'active' : ''}" data-tool="arrow" title="Arrow">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="19" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'shape' ? 'active' : ''}" data-tool="shape" title="Shape">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="11" height="11" rx="1.5"/><circle cx="16.5" cy="16.5" r="4.5"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'text' ? 'active' : ''}" data-tool="text" title="Text">
                <span class="draw-text-glyph">T</span>
            </button>
            <button type="button" id="btn-draw-upload-img" class="draw-tool-btn" title="Upload Image">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'eraser' ? 'active' : ''}" data-tool="eraser" title="Eraser">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20H7L3 16c-.6-.6-.6-1.5 0-2.1l9.9-9.9c.6-.6 1.5-.6 2.1 0l6 6c.6.6.6 1.5 0 2.1L13 20"/><path d="M6.5 11.5L13 18"/></svg>
            </button>
            <button type="button" class="draw-tool-btn ${activeTool === 'fill' ? 'active' : ''}" data-tool="fill" title="Fill Closed Area (Click inside a closed drawing or draw a new area)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 11l-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11z"/><path d="M5 2l5 5"/><path d="M20 14c1.2 1.4 2 2.8 2 4a2 2 0 1 1-4 0c0-1.2.8-2.6 2-4z"/></svg>
            </button>
        </div>

        <span class="draw-bar-divider"></span>

        <!-- Group 2: Weather Tools -->
        <div class="draw-bar-group">
            <button type="button" class="draw-wx-btn ${activeTool === 'front' ? 'active' : ''}" data-tool="front" title="Weather Front (Hold Shift to snap smooth curve)">
                <svg width="22" height="12" viewBox="0 0 24 12"><line x1="1" y1="6" x2="12" y2="6" stroke="#2563eb" stroke-width="2"/><line x1="12" y1="6" x2="23" y2="6" stroke="#dc2626" stroke-width="2"/><polygon points="4,6 9,6 6.5,11" fill="#2563eb"/><path d="M14,6 A3,3 0 0,1 20,6 Z" fill="#dc2626"/></svg>
                <span>Front</span>
            </button>
            <button type="button" class="draw-wx-stamp-btn is-high ${activeTool === 'high' ? 'active' : ''}" data-tool="high" title="High Pressure (H)">H</button>
            <button type="button" class="draw-wx-stamp-btn is-low ${activeTool === 'low' ? 'active' : ''}" data-tool="low" title="Low Pressure (L)">L</button>
        </div>

        <span class="draw-bar-divider"></span>

        <!-- Group 3: Colors -->
        <div class="draw-bar-group draw-colors-group">
            ${PRESET_COLORS.map((c) => `
                <button
                    type="button"
                    class="draw-color-swatch ${activeColor.toLowerCase() === c.hex ? 'active' : ''}"
                    data-color="${c.hex}"
                    style="background: ${c.hex};"
                    title="${c.label}"
                ></button>
            `).join('')}
            <label class="draw-custom-color-btn ${!isPresetColor ? 'active' : ''}" title="Custom Color" style="${!isPresetColor ? `background:${activeColor};color:#fff;` : ''}">
                <span>+</span>
                <input id="draw-custom-color-input" type="color" value="${activeColor}" />
            </label>
        </div>

        <span class="draw-bar-divider"></span>

        <!-- Group 4: Line Width / Size -->
        <div class="draw-bar-group draw-width-group">
            ${WIDTH_PRESETS.map((wp) => `
                <button type="button" class="draw-width-btn ${widthPresetId === wp.id ? 'active' : ''}" data-width-id="${wp.id}" data-width-px="${wp.px}" title="${wp.label} (${wp.px}px)">
                    <span class="draw-width-line" style="height: ${Math.max(1.5, Math.min(6, wp.px * 0.55))}px;"></span>
                </button>
            `).join('')}
            <button type="button" id="btn-draw-custom-width" class="draw-width-btn ${widthPresetId === 'custom' || customWidthOpen ? 'active' : ''}" title="Custom Size Slider (1–80px)">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="15" cy="7" r="2.5" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="17" r="2.5" fill="currentColor"/></svg>
            </button>
        </div>

        <span class="draw-bar-divider"></span>

        <!-- Group 5: Finishing -->
        <div class="draw-bar-group">
            <button type="button" id="btn-draw-undo" class="draw-tool-btn" title="Undo (Cmd+Z)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
            </button>
            <button type="button" id="btn-draw-redo" class="draw-tool-btn" title="Redo">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>
            </button>
            <button type="button" id="btn-draw-clear" class="draw-tool-btn is-danger" title="Clear All Drawings">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
            </button>
            <button type="button" id="btn-draw-done" class="draw-done-btn">Done</button>
        </div>
    `;

    toolbarEl.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeTool = btn.dataset.tool;
            if (activeTool !== 'select') selectedObjId = null;
            effectsPanelOpen = false;
            hideDrawContextMenu();
            syncCanvasPointerEvents();
            if (canvasEl) {
                canvasEl.style.cursor = activeTool === 'select' ? 'default'
                    : activeTool === 'text' ? 'text'
                    : 'crosshair';
            }
            renderToolbar();
            redrawAll();
        });
    });

    toolbarEl.querySelector('#btn-draw-upload-img')?.addEventListener('click', () => {
        fileInputEl?.click();
    });

    const applyColor = (hex) => {
        activeColor = hex;
        const sel = selectedObjId ? objects.find((o) => o.id === selectedObjId) : null;
        if (sel && sel.type !== 'front' && sel.type !== 'stamp' && sel.type !== 'image') {
            sel.color = hex;
            if (sel.type === 'shape') {
                sel.strokeColor = hex;
            }
            pushUndoSnapshot();
            redrawAll();
        }
        renderToolbar(false);
    };

    toolbarEl.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => applyColor(btn.dataset.color));
    });

    toolbarEl.querySelector('#draw-custom-color-input')?.addEventListener('input', (e) => {
        applyColor(e.target.value);
    });

    toolbarEl.querySelectorAll('[data-width-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
            widthPresetId = btn.dataset.widthId;
            activeWidth = parseInt(btn.dataset.widthPx, 10);
            customWidthOpen = false;
            const sel = selectedObjId ? objects.find((o) => o.id === selectedObjId) : null;
            if (sel && sel.type !== 'text') {
                if (sel.type === 'stamp') { sel.size = Math.max(24, activeWidth * 4); sel.baseSize = sel.size; }
                else { sel.width = activeWidth; sel.baseWidth = activeWidth; }
                syncObjectToGeo(sel);
                pushUndoSnapshot();
                redrawAll();
            }
            renderToolbar();
        });
    });

    toolbarEl.querySelector('#btn-draw-custom-width')?.addEventListener('click', () => {
        customWidthOpen = !customWidthOpen;
        renderToolbar();
    });

    toolbarEl.querySelector('#btn-draw-undo')?.addEventListener('click', undoDraw);
    toolbarEl.querySelector('#btn-draw-redo')?.addEventListener('click', redoDraw);
    toolbarEl.querySelector('#btn-draw-clear')?.addEventListener('click', clearAllDrawings);
    toolbarEl.querySelector('#btn-draw-done')?.addEventListener('click', () => toggleDrawMode(false));

    syncActionButtons();
    if (refreshStrip) renderOptionsStrip();
}

/* =========================================================================
   CANVAS POINTER EVENTS + RIGHT-CLICK / LONG-PRESS MENU
   ========================================================================= */

function attachCanvasEvents() {
    const getPos = (e) => {
        const z = getCssZoomFactor();
        return { x: e.clientX / z, y: e.clientY / z };
    };

    let lpTimer = null;
    let lpX = 0, lpY = 0;
    const cancelLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };

    window.addEventListener('pointerdown', (e) => {
        if (ctxMenuEl && !e.target?.closest?.('#draw-context-menu')) {
            hideDrawContextMenu();
        }
    });

    canvasEl.addEventListener('contextmenu', (e) => {
        if (!drawModeActive || activeTool === 'pan') return;
        const pos = getPos(e);
        const hitRes = findTopHitObject(pos.x, pos.y);
        if (!hitRes) return;
        e.preventDefault();
        e.stopPropagation();
        showDrawContextMenu(e.clientX, e.clientY, hitRes.obj);
    });

    canvasEl.addEventListener('pointerdown', (e) => {
        cancelLp();
        if (!drawModeActive || activeTool === 'pan') return;

        if (e.pointerType === 'touch') {
            lpX = e.clientX; lpY = e.clientY;
            const pos = getPos(e);
            const hitRes = findTopHitObject(pos.x, pos.y);
            if (hitRes) {
                lpTimer = setTimeout(() => {
                    lpTimer = null;
                    interaction = null;
                    activeDraft = null;
                    showDrawContextMenu(lpX, lpY, hitRes.obj);
                }, 450);
            }
        }

        if (e.button !== 0) return;
        closeInlineTextInput(true);

        const pos = getPos(e);

        // 1. Eraser
        if (activeTool === 'eraser') {
            interaction = { kind: 'erase', erasedAny: false };
            const hitRes = findTopHitObject(pos.x, pos.y);
            if (hitRes) {
                objects.splice(hitRes.idx, 1);
                interaction.erasedAny = true;
                redrawAll();
            }
            return;
        }

        // 2. Select / Move / Corner-Resize
        if (activeTool === 'select') {
            if (selectedObjId) {
                const sel = objects.find((o) => o.id === selectedObjId);
                const b = getObjectBounds(sel);
                if (sel && b) {
                    const uPos = unrotatePoint(pos.x, pos.y, sel);
                    const rotX = b.x + b.w / 2;
                    const rotY = b.y - 22;
                    if (Math.hypot(uPos.x - rotX, uPos.y - rotY) <= 10) {
                        interaction = {
                            kind: 'rotate',
                            obj: sel,
                            cx: b.x + b.w / 2,
                            cy: b.y + b.h / 2,
                            didMove: false
                        };
                        return;
                    }
                    const corners = [
                        { dir: 'nw', x: b.x, y: b.y },
                        { dir: 'ne', x: b.x + b.w, y: b.y },
                        { dir: 'se', x: b.x + b.w, y: b.y + b.h },
                        { dir: 'sw', x: b.x, y: b.y + b.h }
                    ];
                    const hitCorner = corners.find((c) => Math.hypot(uPos.x - c.x, uPos.y - c.y) <= 10);
                    if (hitCorner) {
                        sel.origSize = sel.size;
                        sel.origFontSize = sel.fontSize;
                        interaction = {
                            kind: 'resize',
                            dir: hitCorner.dir,
                            obj: sel,
                            origBounds: { ...b },
                            startX: pos.x,
                            startY: pos.y,
                            didMove: false
                        };
                        return;
                    }
                }
            }

            const hitRes = findTopHitObject(pos.x, pos.y);
            const hit = hitRes ? hitRes.obj : null;
            selectedObjId = hit ? hit.id : null;
            redrawAll();
            renderOptionsStrip();

            if (hit) {
                interaction = {
                    kind: 'move',
                    obj: hit,
                    lastX: pos.x,
                    lastY: pos.y,
                    didMove: false
                };
            }
            return;
        }

        // 2b. Fill closed freehand Pen loop or Shape
        if (activeTool === 'fill') {
            for (let i = objects.length - 1; i >= 0; i--) {
                const o = objects[i];
                const uPos = unrotatePoint(pos.x, pos.y, o);
                if (o.type === 'pen' && o.points?.length >= 5 && isPointInPolygon(uPos.x, uPos.y, o.points)) {
                    o.closed = true;
                    o.fillStyle = fillToolStyle;
                    o.fillColor = fillToolColor;
                    o.fillOpacity = fillToolOpacity;
                    selectedObjId = o.id;
                    pushUndoSnapshot();
                    redrawAll();
                    renderOptionsStrip();
                    return;
                }
                if (o.type === 'shape' && hitTestObject(o, pos.x, pos.y)) {
                    o.fillStyle = fillToolStyle;
                    o.fillColor = fillToolColor;
                    o.fillOpacity = fillToolOpacity;
                    selectedObjId = o.id;
                    pushUndoSnapshot();
                    redrawAll();
                    renderOptionsStrip();
                    return;
                }
            }
            // Or drag a brand-new freehand closed filled region
            activeDraft = {
                id: `draw_${++objCounter}`,
                type: 'pen',
                closed: true,
                color: activeColor,
                width: activeWidth,
                fillStyle: fillToolStyle,
                fillColor: fillToolColor,
                fillOpacity: fillToolOpacity,
                points: [{ x: pos.x, y: pos.y }],
                opacity: activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            interaction = { kind: 'draw-poly', shiftSnap: Boolean(e.shiftKey) };
            return;
        }

        // 3. Text
        if (activeTool === 'text') {
            for (let i = objects.length - 1; i >= 0; i--) {
                if (objects[i].type === 'text' && hitTestObject(objects[i], pos.x, pos.y)) {
                    openInlineTextInput(pos.x, pos.y, objects[i]);
                    return;
                }
            }
            openInlineTextInput(pos.x, pos.y, null);
            return;
        }

        // 4. H / L Stamps
        if (activeTool === 'high' || activeTool === 'low') {
            const stampSize = widthPresetId === 'custom'
                ? Math.max(22, activeWidth * 2 + 12)
                : (widthPresetId === 'thin' ? 28 : (widthPresetId === 'thick' ? 54 : 40));
            const stampObj = {
                id: `draw_${++objCounter}`,
                type: 'stamp',
                stampType: activeTool === 'high' ? 'H' : 'L',
                x: pos.x,
                y: pos.y,
                size: stampSize,
                opacity: activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            syncObjectToGeo(stampObj);
            objects.push(stampObj);
            pushUndoSnapshot();
            redrawAll();
            return;
        }

        // 5. Freehand / Front / Highlighter / Area / Line / Arrow / Shape
        const id = `draw_${++objCounter}`;
        if (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'front' || (activeTool === 'arrow' && arrowCurved)) {
            const w = activeTool === 'highlighter' && widthPresetId !== 'custom'
                ? activeWidth * 3.5 + 8
                : activeWidth;
            activeDraft = {
                id,
                type: activeTool,
                color: activeColor,
                width: w,
                strokeStyle,
                points: [{ x: pos.x, y: pos.y }],
                frontType,
                flipSide: frontFlip,
                opacity: activeTool === 'highlighter' ? hlOpacity : activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            interaction = { kind: 'draw-poly', shiftSnap: Boolean(e.shiftKey) };
        } else if (activeTool === 'line' || activeTool === 'arrow') {
            activeDraft = {
                id,
                type: activeTool,
                color: activeColor,
                width: activeWidth,
                strokeStyle,
                x1: pos.x, y1: pos.y,
                x2: pos.x, y2: pos.y,
                opacity: activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            interaction = { kind: 'draw-line' };
        } else if (activeTool === 'shape') {
            activeDraft = {
                id,
                type: 'shape',
                shapeType,
                fillStyle: shapeFillStyle,
                fillColor: shapeFillColor,
                fillOpacity: shapeFillOpacity,
                strokeColor: shapeStrokeColor,
                strokeOpacity: shapeStrokeOpacity,
                color: shapeStrokeColor,
                width: activeWidth,
                x: pos.x, y: pos.y, w: 0, h: 0,
                startX: pos.x, startY: pos.y,
                opacity: activeOpacity,
                fadeDirs: [...activeFadeDirs],
                fadeSpeed: activeFadeSpeed
            };
            interaction = { kind: 'draw-shape' };
        }
    });

    window.addEventListener('pointermove', (e) => {
        if (lpTimer && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 6) cancelLp();
        if (!drawModeActive || !interaction) return;
        const pos = getPos(e);
        if (e.shiftKey && interaction.kind === 'draw-poly') {
            interaction.shiftSnap = true;
        }

        if (interaction.kind === 'erase') {
            const hitRes = findTopHitObject(pos.x, pos.y);
            if (hitRes) {
                objects.splice(hitRes.idx, 1);
                interaction.erasedAny = true;
                redrawAll();
            }
        } else if (interaction.kind === 'move') {
            const dx = pos.x - interaction.lastX;
            const dy = pos.y - interaction.lastY;
            if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) interaction.didMove = true;
            moveObject(interaction.obj, dx, dy);
            interaction.lastX = pos.x;
            interaction.lastY = pos.y;
            redrawAll();
            } else if (interaction.kind === 'rotate') {
            interaction.didMove = true;
            let angDeg = (Math.atan2(pos.y - interaction.cy, pos.x - interaction.cx) * 180) / Math.PI + 90;
            if (angDeg > 180) angDeg -= 360;
            if (angDeg < -180) angDeg += 360;
            if (e.shiftKey) {
                angDeg = Math.round(angDeg / 22.5) * 22.5;
            } else {
                if (Math.abs(angDeg) <= 3) angDeg = 0;
                else if (Math.abs(angDeg - 90) <= 3) angDeg = 90;
                else if (Math.abs(angDeg + 90) <= 3) angDeg = -90;
                else if (Math.abs(Math.abs(angDeg) - 180) <= 3) angDeg = 180;
            }
            interaction.obj.rotationDeg = angDeg;
            redrawAll();
        } else if (interaction.kind === 'resize') {
            let dx = pos.x - interaction.startX;
            let dy = pos.y - interaction.startY;
            if (interaction.obj.rotationDeg) {
                const uPos = unrotatePoint(pos.x, pos.y, interaction.obj);
                const uStart = unrotatePoint(interaction.startX, interaction.startY, interaction.obj);
                dx = uPos.x - uStart.x;
                dy = uPos.y - uStart.y;
            }
            interaction.didMove = true;
            const ob = interaction.origBounds;
            let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h;
            if (interaction.dir.includes('e')) nw = Math.max(16, ob.w + dx);
            if (interaction.dir.includes('s')) nh = Math.max(16, ob.h + dy);
            if (interaction.dir.includes('w')) { nw = Math.max(16, ob.w - dx); nx = ob.x + (ob.w - nw); }
            if (interaction.dir.includes('n')) { nh = Math.max(16, ob.h - dy); ny = ob.y + (ob.h - nh); }

            if (e.shiftKey && interaction.obj.type !== 'text') {
                const aspect = ob.w / Math.max(1, ob.h);
                nh = nw / aspect;
                if (interaction.dir.includes('n')) ny = ob.y + (ob.h - nh);
            }
            scaleObject(interaction.obj, getObjectBounds(interaction.obj), { x: nx, y: ny, w: nw, h: nh });
            redrawAll();
        } else if (interaction.kind === 'draw-poly' && activeDraft) {
            const pts = activeDraft.points;
            const last = pts[pts.length - 1];
            if (Math.hypot(pos.x - last.x, pos.y - last.y) >= 2.5) {
                pts.push({ x: pos.x, y: pos.y });
                redrawAll();
            }
        } else if (interaction.kind === 'draw-line' && activeDraft) {
            activeDraft.x2 = pos.x;
            activeDraft.y2 = pos.y;
            redrawAll();
        } else if (interaction.kind === 'draw-shape' && activeDraft) {
            let w = pos.x - activeDraft.startX;
            let h = pos.y - activeDraft.startY;
            if (e.shiftKey) {
                const m = Math.max(Math.abs(w), Math.abs(h));
                w = (w < 0 ? -1 : 1) * m;
                h = (h < 0 ? -1 : 1) * m;
            }
            activeDraft.x = w < 0 ? activeDraft.startX + w : activeDraft.startX;
            activeDraft.y = h < 0 ? activeDraft.startY + h : activeDraft.startY;
            activeDraft.w = Math.abs(w);
            activeDraft.h = Math.abs(h);
            redrawAll();
        }
    });

    window.addEventListener('pointerup', (e) => {
        cancelLp();
        if (!drawModeActive || !interaction) return;

        if (interaction.kind === 'erase' && interaction.erasedAny) {
            pushUndoSnapshot();
        } else if ((interaction.kind === 'move' || interaction.kind === 'resize') && interaction.didMove) {
            pushUndoSnapshot();
        } else if (activeDraft) {
            let valid = false;
            if (activeDraft.points) {
                if (activeDraft.points.length >= 2) {
                    if (activeDraft.type === 'arrow') {
                        activeDraft.points = snapFreehandStroke(activeDraft.points, false);
                    } else if (interaction.shiftSnap || e.shiftKey) {
                        const arrowShaft = activeDraft.type === 'pen' ? detectAndSnapArrow(activeDraft.points) : null;
                        if (arrowShaft) {
                            activeDraft.type = 'arrow';
                            activeDraft.points = arrowShaft;
                        } else {
                            activeDraft.points = snapFreehandStroke(activeDraft.points, false);
                        }
                    } else if (activeDraft.type === 'pen' && strokeSmoothing > 0) {
                        activeDraft.points = smoothPoints(activeDraft.points, strokeSmoothing);
                    }
                    valid = true;
                }
            } else if (activeDraft.type === 'line' || activeDraft.type === 'arrow') {
                valid = Math.hypot(activeDraft.x2 - activeDraft.x1, activeDraft.y2 - activeDraft.y1) >= 4;
            } else if (activeDraft.type === 'shape') {
                valid = activeDraft.w >= 6 && activeDraft.h >= 6;
            }

            if (valid) {
                syncObjectToGeo(activeDraft);
                objects.push(activeDraft);
                pushUndoSnapshot();
            }
            activeDraft = null;
            redrawAll();
        }

        interaction = null;
    });

    window.addEventListener('pointercancel', cancelLp);

    canvasEl.addEventListener('dblclick', (e) => {
        if (!drawModeActive || activeTool === 'pan') return;
        const pos = getPos(e);
        for (let i = objects.length - 1; i >= 0; i--) {
            if (objects[i].type === 'text' && hitTestObject(objects[i], pos.x, pos.y)) {
                openInlineTextInput(pos.x, pos.y, objects[i]);
                return;
            }
        }
    });

    window.addEventListener('keydown', (e) => {
        if (!drawModeActive) return;
        if (document.activeElement?.tagName === 'INPUT') return;

        if (e.key === 'Escape') {
            if (ctxMenuEl && ctxMenuEl.style.display !== 'none') {
                hideDrawContextMenu();
                return;
            }
            toggleDrawMode(false);
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) redoDraw();
            else undoDraw();
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjId) {
            e.preventDefault();
            objects = objects.filter((o) => o.id !== selectedObjId);
            selectedObjId = null;
            pushUndoSnapshot();
            redrawAll();
            renderOptionsStrip();
        }
    });
}

/* =========================================================================
   INIT
   ========================================================================= */

export function initDrawOverlay(map) {
    if (map) {
        mapRef = map;
        mapRef.on('render', redrawAll);
    }
    if (canvasEl) return;

    canvasEl = document.createElement('canvas');
    canvasEl.id = 'draw-canvas';
    canvasEl.className = 'draw-canvas';
    document.body.appendChild(canvasEl);
    ctx = canvasEl.getContext('2d');

    fileInputEl = document.createElement('input');
    fileInputEl.type = 'file';
    fileInputEl.accept = 'image/*';
    fileInputEl.style.display = 'none';
    document.body.appendChild(fileInputEl);

    fileInputEl.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== 'string') return;
            const img = new Image();
            img.onload = () => {
                const { w: vw, h: vh } = getViewportSize();
                const ratio = img.naturalWidth && img.naturalHeight ? (img.naturalWidth / img.naturalHeight) : 1;
                const h = 150;
                const w = Math.max(40, Math.round(h * ratio));
                const newImg = {
                    id: `draw_${++objCounter}`,
                    type: 'image',
                    src: reader.result,
                    x: Math.round(vw / 2 - w / 2),
                    y: Math.round(vh / 2 - h / 2),
                    w, h,
                    opacity: activeOpacity,
                    fadeDirs: [...activeFadeDirs],
                    fadeSpeed: activeFadeSpeed,
                    effectObj: { type: 'none' }
                };
                imgCache.set(newImg.src, img);
                syncObjectToGeo(newImg);
                objects.push(newImg);
                activeTool = 'select';
                selectedObjId = newImg.id;
                syncCanvasPointerEvents();
                pushUndoSnapshot();
                renderToolbar();
                redrawAll();
            };
            img.src = reader.result;
            e.target.value = '';
        };
        reader.readAsDataURL(file);
    });

    uiWrap = document.createElement('div');
    uiWrap.id = 'draw-toolbar-wrap';
    uiWrap.className = 'draw-toolbar-wrap';
    uiWrap.style.display = 'none';
    uiWrap.innerHTML = `
        <div id="draw-options-strip" class="draw-options-strip" style="display: none;"></div>
        <div id="draw-toolbar" class="draw-toolbar"></div>
    `;
    document.body.appendChild(uiWrap);

    optionsStripEl = document.getElementById('draw-options-strip');
    toolbarEl = document.getElementById('draw-toolbar');

    const railBtn = document.getElementById('btn-draw-mode');
    if (railBtn) {
        railBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleDrawMode();
        });
    }

    pushUndoSnapshot();
    attachCanvasEvents();
    window.addEventListener('resize', redrawAll);
}

function computeAnimSchedule(list) {
    let prevStart = 0;
    let prevEnd = 0;
    return (list || []).map((obj) => {
        const anim = obj.anim || { type: getDefaultAnimForDrawObj(obj), timing: 'after', startAt: 0, duration: 1.5 };
        const dur = Math.max(0.05, Number(anim.duration) || 1.5);
        let start = 0;
        if (anim.timing === 'with') start = prevStart;
        else if (anim.timing === 'at') start = Math.max(0, Number(anim.startAt) || 0);
        else start = prevEnd;
        const end = anim.type === 'none' ? start : start + dur;
        prevStart = start;
        prevEnd = end;
        return { obj, anim, start, end, dur };
    });
}

function slicePolylineAtProgress(pts, progress) {
    if (!pts || pts.length < 2) return pts || [];
    if (progress >= 1) return pts;
    if (progress <= 0) return [];

    let totalLen = 0;
    const segLens = [];
    for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        segLens.push(d);
        totalLen += d;
    }
    if (totalLen < 0.5) return pts;

    const targetLen = totalLen * progress;
    const out = [{ x: pts[0].x, y: pts[0].y }];
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
        const d = segLens[i];
        if (acc + d >= targetLen) {
            const t = d > 0 ? (targetLen - acc) / d : 0;
            out.push({
                x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
                y: pts[i].y + (pts[i + 1].y - pts[i].y) * t
            });
            break;
        }
        out.push({ x: pts[i + 1].x, y: pts[i + 1].y });
        acc += d;
    }
    return out;
}

function drawAnimatedObject(obj, animType, progress) {
    if (progress <= 0) return;
    if (progress >= 1 || animType === 'none') {
        drawObject(obj);
        return;
    }

    const easeOut = 1 - Math.pow(1 - progress, 3);

    if (animType === 'fade') {
        const clone = { ...obj, opacity: (obj.opacity ?? (obj.type === 'highlighter' ? 0.45 : 1)) * easeOut };
        drawObject(clone);
        return;
    }

    if (animType === 'pop') {
        const b = getObjectBounds(obj);
        if (!b) return;
        const s = progress < 0.7
            ? (progress / 0.7) * 1.16
            : 1.16 - ((progress - 0.7) / 0.3) * 0.16;
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.translate(-cx, -cy);
        const clone = { ...obj, opacity: (obj.opacity ?? 1) * Math.min(1, progress * 3) };
        drawObject(clone);
        ctx.restore();
        return;
    }

    if (animType === 'wipe') {
        const b = getObjectBounds(obj);
        if (!b) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(b.x - 18, b.y - 18, (b.w + 36) * easeOut, b.h + 36);
        ctx.clip();
        drawObject(obj);
        ctx.restore();
        return;
    }

    if (animType === 'type' && obj.type === 'text') {
        const full = String(obj.text || '');
        const count = Math.max(0, Math.round(full.length * progress));
        const cursor = progress < 0.98 ? '|' : '';
        const clone = { ...obj, text: full.slice(0, count) + cursor };
        drawObject(clone);
        return;
    }

    if (animType === 'draw') {
        if (obj.points && obj.points.length >= 2) {
            const sliced = slicePolylineAtProgress(obj.points, easeOut);
            if (sliced.length >= 2) {
                drawObject({ ...obj, points: sliced });
            }
            return;
        }
        if (obj.type === 'line' || obj.type === 'arrow') {
            drawObject({
                ...obj,
                x2: obj.x1 + (obj.x2 - obj.x1) * easeOut,
                y2: obj.y1 + (obj.y2 - obj.y1) * easeOut
            });
            return;
        }
        // Fallback for shapes/stamps/text: crisp wipe reveal
        const b = getObjectBounds(obj);
        if (b) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(b.x - 12, b.y - 12, (b.w + 24) * easeOut, b.h + 24);
            ctx.clip();
            drawObject(obj);
            ctx.restore();
        }
        return;
    }

    drawObject(obj);
}

export function setDrawChangeCallback(cb) {
    drawChangeCallback = cb;
}

export function getDrawCanvasElement() {
    return canvasEl;
}

export function getDefaultAnimForDrawObj(obj) {
    if (!obj) return 'fade';
    if (obj.type === 'text') return 'type';
    if (obj.type === 'stamp' || obj.type === 'image') return 'pop';
    if (obj.type === 'highlighter' || (obj.type === 'shape' && obj.fillStyle === 'hatched')) return 'wipe';
    if (obj.type === 'front' || obj.type === 'pen' || obj.type === 'line' || obj.type === 'arrow') return 'draw';
    return 'pop';
}

export function getDrawObjectDisplayName(obj) {
    if (!obj) return 'Drawing';
    if (obj.type === 'text') return `"${String(obj.text || 'Text').slice(0, 24)}"`;
    if (obj.type === 'stamp') return obj.stampType === 'H' ? 'H (High)' : 'L (Low)';
    if (obj.type === 'front') {
        const f = obj.frontType || 'cold';
        return `${f[0].toUpperCase() + f.slice(1)} front`;
    }
    if (obj.type === 'arrow') return obj.points ? 'Curved arrow' : 'Arrow';
    if (obj.type === 'line') return 'Line';
    if (obj.type === 'highlighter') return 'Highlight';
    if (obj.type === 'shape') {
        const s = obj.shapeType || 'rect';
        return s[0].toUpperCase() + s.slice(1);
    }
    if (obj.type === 'image') return 'Image';
    if (obj.type === 'pen') return obj.closed ? 'Filled area' : 'Freehand';
    return 'Drawing';
}

export function getDrawingsSnapshot() {
    return objects.map((obj) => {
        const clone = JSON.parse(JSON.stringify(obj));
        if (!clone.anim) {
            clone.anim = {
                type: getDefaultAnimForDrawObj(clone),
                timing: 'after',
                startAt: 0,
                duration: 1.5
            };
        }
        return clone;
    });
}

export function loadDrawingsSnapshot(snapList = []) {
    closeInlineTextInput(false);
    hideDrawContextMenu();
    selectedObjId = null;
    objects = Array.isArray(snapList) ? JSON.parse(JSON.stringify(snapList)) : [];
    objects.forEach((o) => {
        if (o.type === 'image') ensureImageLoaded(o);
    });
    undoStack = [JSON.stringify(objects)];
    redoStack = [];
    syncActionButtons();
    redrawAll();
    if (drawModeActive) renderOptionsStrip();
}

export function setDrawPlaybackState(active, elapsedSec = 0, listOverride = null, globalAlpha = 1) {
    animPlaybackActive = Boolean(active);
    animElapsedSec = Number(elapsedSec) || 0;
    animPlaybackList = listOverride;
    animGlobalAlpha = Math.max(0, Math.min(1, Number(globalAlpha) ?? 1));
    redrawAll();
}

export function redrawDrawOverlay() {
    redrawAll();
}
