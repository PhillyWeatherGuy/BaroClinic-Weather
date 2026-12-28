// js/layers/vectorContours.js
// GPU contour renderer: the lines are drawn by ONE MapLibre custom WebGL layer.
// Switching steps = swapping one vertex buffer. No GeoJSON tiling, no worker, no tile loading.
// Isobar labels stay a tiny GeoJSON point layer (a few hundred points, so setData is cheap).
import { stateManager } from '../core/stateManager.js';

let mapInstance = null;
let activeMasterContours = null;
let activeMasterKey = null;
let fetchPromise = null;
let activeContourBinary = null;
let activeContourFeatures = [];
let currentVisibleStep = 0;
let currentMember = 0; // 🌟 Tracks the active ensemble member (0-9)
let lastCullCenter = null; // 🌟 Tracks the last parsed map center for spatial culling
let onContoursReadyCallback = null;

let displayedStep = null;
let pendingApply = null;
let applyQueued = false;

// Prepared GPU data per step (a compact byte array + label points), filled slowly in the background
const stepCache = new Map();
let preloadRun = 0;
let preloadStartedFor = null;
const PRELOAD_INTERVAL_MS = 30;

const GPU_LAYER_ID = 'contour-gpu-layer';
const LABEL_SOURCE_ID = 'contour-label-source';
const LABEL_LAYER_ID = 'contour-master-label-layer';
const EMPTY_GEOJSON = { type: 'FeatureCollection', features: [] };
const ENSEMBLE_MODEL_REGEX = /^aifs_ens(?:_(?:11_20|21_30|31_40|41_50))?$/;

function isEnsembleModel() {
    const m = (stateManager.activeModel || stateManager.manifest?.model || '').toLowerCase();
    return ENSEMBLE_MODEL_REGEX.test(m);
}

function getPvaContourThemeColor() {
    return stateManager.currentTheme === 'dark' ? '#ffffff' : '#000000';
}

function getPvaContourGlowColor() {
    return stateManager.currentTheme === 'dark' ? '#00c8ff' : '#007c91';
}

function pvaZoomWidthExpression(baseWidth, isGlow = false) {
    const expression = ['interpolate', ['linear'], ['zoom']];
    const zoomStops = [[2, 0.9, 2.4], [5, 1.0, 2.6], [8, 1.4, 3.2], [11, 1.8, 4.0], [14, 2.1, 4.8]];

    for (const [zoom, scale, glowWidth] of zoomStops) {
        const scaledWidth = ['*', baseWidth, scale];
        expression.push(zoom, isGlow
            ? ['+', scaledWidth, glowWidth]
            : ['case', ['has', 'outlineColor'], scaledWidth, baseWidth]);
    }

    return expression;
}

function themeContourFeatures(featureCollection, masterData) {
    if (!featureCollection || !Array.isArray(featureCollection.features)) {
        return featureCollection;
    }

    const activeParam = (
        masterData?.parameter ||
        stateManager.paramConfig?.id ||
        stateManager.activeParam ||
        stateManager.manifest?.parameter ||
        ''
    ).toLowerCase();

    // 1. 2m Temperature (Freezing Line) & Temp Advection (Frontogenesis) - Lines only, labels disabled
    if (activeParam === '2t' || activeParam.startsWith('tadv')) {
        for (const feature of featureCollection.features) {
            if (feature?.properties) {
                feature.properties.name = null;
            }
        }
        return featureCollection;
    }

    // 2. Surface Precipitation Rate (MSLP Isobars + 1000-500mb Thickness)
    const isPrate = activeParam.includes('prate') || activeParam.includes('precip') || activeParam === 'w10' || activeParam === 'gust10' || masterData?.parameter === 'prate';
    if (isPrate) {
        const isDark = stateManager.currentTheme === 'dark';
        const mslpColor = isDark ? '#ffffff' : '#000000';
        const zoom = mapInstance ? mapInstance.getZoom() : 5;

        let mslpCount = 0;
        for (let i = 0; i < featureCollection.features.length; i++) {
            const v = parseFloat(String(featureCollection.features[i]?.properties?.name || ''));
            if (v >= 850 && v <= 1100) {
                mslpCount = i + 1;
            }
        }

        const totalFeatures = featureCollection.features.length;
        const thicknessCount = Math.max(1, totalFeatures - mslpCount);

        for (let i = 0; i < totalFeatures; i++) {
            const feature = featureCollection.features[i];
            if (!feature) continue;
            const props = feature.properties || (feature.properties = {});

            const rawVal = props.name ?? props.level ?? props.value ?? props.val ?? props.target;
            let val = parseFloat(String(rawVal || '').replace(/[^0-9.-]/g, ''));

            const unit = String(props.unit || '').toLowerCase();
            const idStr = String(props.id || '').toLowerCase();
            const nameStr = String(props.name || '').toLowerCase();

            let isThickness = (mslpCount > 0 && i >= mslpCount) ||
                              unit === 'dam' ||
                              idStr.includes('thick') ||
                              nameStr.includes('thick') ||
                              (val >= 350 && val <= 750) ||
                              (val >= 3500 && val <= 7500);

            if (isThickness) {
                let thickDam = val;
                if (isNaN(thickDam) || thickDam < 350) {
                    const thickIdx = i - mslpCount;
                    const anchor540Idx = Math.round(thicknessCount * 0.4);
                    thickDam = 540 + (thickIdx - anchor540Idx) * 6;
                    props.name = String(thickDam);
                } else if (thickDam >= 3500) {
                    thickDam = thickDam / 10.0;
                    props.name = String(Math.round(thickDam));
                }

                const isCold = thickDam <= 540;
                const thickColor = isCold ? '#2563eb' : '#dc2626';

                props.color = thickColor;
                props.stroke = thickColor;
                props.labelColor = thickColor;
                props.labelHaloColor = isDark ? '#0b0f19' : '#ffffff';
                props.width = Math.abs(thickDam - 540) < 0.5 ? 3.5 : 1.8;
                props.opacity = 0.95;
                props.dotted = true;
            } else {
                props.color = mslpColor;
                props.stroke = mslpColor;
                props.labelColor = mslpColor;
                props.labelHaloColor = isDark ? '#0b0f19' : '#ffffff';
                props.width = 1.5;
                props.opacity = 0.9;
                props.dotted = false;
            }
        }

        if (zoom < 5.0) {
            featureCollection.features = featureCollection.features.filter(f => {
                if (f?.properties?.dotted) return true;
                const v = parseFloat(String(f?.properties?.name || ''));
                return isNaN(v) || Math.round(v) % 4 === 0;
            });
        }

        return featureCollection;
    }

    // 3. 500mb & 250mb Heights (PVA, Anomaly, or 250mb Wind)
    if (activeParam === 'pva' || activeParam === 'z500_anom' || activeParam === 'w250' || activeParam === 'z250') {
        const isDarkTheme = stateManager.currentTheme === 'dark';
        const isW250 = (activeParam === 'w250' || activeParam === 'z250');

        const contourColor = isW250
            ? (isDarkTheme ? '#000000' : '#000000')
            : getPvaContourThemeColor();

        const glowColor = isW250
            ? (isDarkTheme ? '#000000' : null)
            : getPvaContourGlowColor();

        for (const feature of featureCollection.features) {
            if (!feature || !feature.properties) continue;
            const is540Line = Number(feature.properties.name) === 540;
            const featureColor = is540Line ? '#2e28a1' : contourColor;

            feature.properties.color = featureColor;
            feature.properties.stroke = featureColor;

            feature.properties.outlineColor = isDarkTheme ? glowColor : null;
            feature.properties.outlineOpacity = isDarkTheme ? (isW250 ? 0.75 : 0.8) : 0;
            feature.properties.outlineBlur = isDarkTheme ? 2.0 : 0;

            feature.properties.labelColor = is540Line ? featureColor : (isDarkTheme ? (isW250 ? '#E0F2FE' : '#ffffff') : '#000000');
            feature.properties.labelHaloColor = isDarkTheme ? '#0b0f19' : '#ffffff';

            if (is540Line) {
                feature.properties.width = Math.max(Number(feature.properties.width) || 1.6, 5.0);
            } else if (isW250) {
                feature.properties.width = 1.8;
            }
        }
    }

    // 4. 850mb/925mb/1000mb/700mb Temperature Advection (Frontogenesis)
    if (activeParam.startsWith('tadv_')) {
        const contourColor = '#7c3aed';
        for (const feature of featureCollection.features) {
            if (!feature || !feature.properties) continue;
            feature.properties.color = contourColor;
            feature.properties.stroke = contourColor;
            feature.properties.labelColor = contourColor;
            feature.properties.labelHaloColor = stateManager.currentTheme === 'dark' ? '#0b0f19' : '#ffffff';
            feature.properties.width = Number(feature.properties.width) || 1.8;
            feature.properties.opacity = 0.9;
        }
    }

    return featureCollection;
}

// ───────────────────────── GPU line layer ─────────────────────────

// 🌟 32-byte instance stride [p0(8), p1(8), width(4), color(4), outline(4), dist(4)]
const INSTANCE_STRIDE = 32;

const WIDTH_STOPS = [
    [1.0,  0.45, 1.6, 0.30],
    [1.6,  0.55, 1.8, 0.55],
    [2.0,  0.70, 2.0, 1.00],
    [3.2,  0.85, 2.2, 1.00],
    [5.0,  1.00, 2.6, 1.00],
    [8.0,  1.30, 3.2, 1.00],
    [11.0, 1.70, 4.0, 1.00],
    [14.0, 2.10, 4.8, 1.00]
];

const VERT_BODY = `
layout(location=0) in vec2 a_corner;
layout(location=1) in vec2 a_p0;
layout(location=2) in vec2 a_p1;
layout(location=3) in float a_width;
layout(location=4) in vec4 a_color;
layout(location=5) in vec4 a_outline;
layout(location=6) in float a_dist;

uniform vec2 u_viewport;
uniform float u_offsetX;
uniform float u_pass;
uniform float u_scale;
uniform float u_glow;
uniform float u_alpha;
uniform float u_dpr;
uniform vec4 u_grid_transform;

out vec4 v_color;
out float v_dist;
out float v_dashed;

void main() {
    vec4 c0 = PROJECT(vec2(a_p0.x + u_offsetX, a_p0.y));
    vec4 c1 = PROJECT(vec2(a_p1.x + u_offsetX, a_p1.y));
    c0.xy = c0.xy * u_grid_transform.xy + u_grid_transform.zw * c0.w;
    c1.xy = c1.xy * u_grid_transform.xy + u_grid_transform.zw * c1.w;

    vec2 hv = u_viewport * 0.5;
    vec2 s0 = c0.xy / c0.w * hv;
    vec2 s1 = c1.xy / c1.w * hv;

    bool outlined = a_outline.a > 0.0;
    bool isDashed = a_width < 0.0;
    float rawWidth = abs(a_width);

    float w = rawWidth;
    vec4 col = a_color;
    if (u_pass > 0.5) {
        if (!outlined) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_color = vec4(0.0); return; }
        w = rawWidth * u_scale + u_glow;
        col = a_outline;
    } else {
        w = rawWidth * u_scale;
    }
    w *= u_dpr;

    vec2 d = s1 - s0;
    float len = length(d);
    vec2 dir = len > 0.0001 ? d / len : vec2(1.0, 0.0);
    vec2 nrm = vec2(-dir.y, dir.x);
    vec2 pos = mix(s0, s1, a_corner.x) + dir * (a_corner.x - 0.5) * w + nrm * a_corner.y * w * 0.5;
    float wv = mix(c0.w, c1.w, a_corner.x);
    float zv = USE_PROJ_Z == 1 ? mix(c0.z, c1.z, a_corner.x) : 0.0;
    gl_Position = vec4(pos / hv * wv, zv, wv);

    v_color = vec4(col.rgb, col.a * u_alpha);
    v_dashed = isDashed ? 1.0 : 0.0;

    // Pass cumulative Mercator distance along the line segment
    float segMercLen = length(a_p1 - a_p0);
    v_dist = a_dist + (a_corner.x * segMercLen);
}`;

const MERCATOR_VERT = `#version 300 es
uniform mat4 u_matrix;
#define PROJECT(p) (u_matrix * vec4((p), 0.0, 1.0))
#define USE_PROJ_Z 0
` + VERT_BODY;

function makeGlobeVert(sd, preludeFirst) {
    const inject = preludeFirst
        ? `${sd.vertexShaderPrelude}\n${sd.define}`
        : `${sd.define}\n${sd.vertexShaderPrelude}`;
    return `#version 300 es\n${inject}\n#define PROJECT(p) projectTile(p)\n#define USE_PROJ_Z 1\n` + VERT_BODY;
}

// 🌟 GPU Fragment Dashing: Gaps are discarded instantly in hardware (0.00ms CPU time)
const FRAG_SRC = `#version 300 es
precision mediump float;

in vec4 v_color;
in float v_dist;
in float v_dashed;
out vec4 outColor;

void main() {
    if (v_dashed > 0.5) {
        // Exact 0.0030 dash / 0.0020 gap ratio matching meteorological thickness standard
        if (fract(v_dist / 0.0050) > 0.60) {
            discard;
        }
    }
    outColor = vec4(v_color.rgb * v_color.a, v_color.a);
}`;

const _logged = new Set();
function logOnce(key, ...args) {
    if (_logged.has(key)) return;
    _logged.add(key);
    console.log('[contours]', key, ...args);
}

const gpu = {
    map: null, gl: null, ready: false,
    program: null, vao: null, cornerBuf: null, instBuf: null, u: {},
    pending: null, pendingCount: 0, dirty: false, count: 0,
    memberSlots: [],
    isGridMode: false, gridRects: null, gridSourceRect: null,
    globePrograms: new Map(), dbg: {}
};

function createInstancedVao(gl, cornerBuf, instBuf) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    const S = INSTANCE_STRIDE;
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, S, 0);  gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, S, 8);  gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, S, 16); gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, S, 20); gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, S, 24); gl.vertexAttribDivisor(5, 1);
    gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 1, gl.FLOAT, false, S, 28); gl.vertexAttribDivisor(6, 1);

    gl.bindVertexArray(null);
    return vao;
}

function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('Contour shader error:', gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
    }
    return sh;
}

function buildProgram(gl, vertSrc = MERCATOR_VERT) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error('Contour program link error:', gl.getProgramInfoLog(prog));
        gl.deleteProgram(prog);
        return null;
    }
    return prog;
}

function getGlobeProgram(gl, sd) {
    const key = sd.variantName || 'default';
    if (gpu.globePrograms.has(key)) return gpu.globePrograms.get(key);

    let prog = buildProgram(gl, makeGlobeVert(sd, true));
    if (!prog) prog = buildProgram(gl, makeGlobeVert(sd, false));

    let entry = null;
    if (prog) {
        const L = (n) => gl.getUniformLocation(prog, n);
        entry = {
            program: prog,
            u: {
                viewport: L('u_viewport'), offsetX: L('u_offsetX'), pass: L('u_pass'),
                scale: L('u_scale'), glow: L('u_glow'), alpha: L('u_alpha'), dpr: L('u_dpr'),
                gridTransform: L('u_grid_transform'),
                pMatrix: L('u_projection_matrix'),
                pTile: L('u_projection_tile_mercator_coords'),
                pClip: L('u_projection_clipping_plane'),
                pTrans: L('u_projection_transition'),
                pFallback: L('u_projection_fallback_matrix')
            }
        };
        logOnce('globe-program', 'compiled globe shader variant:', key);
    } else {
        logOnce('globe-program-failed', 'could not compile the globe shader variant:', key);
    }
    gpu.globePrograms.set(key, entry);
    return entry;
}

function zoomStops(zoom) {
    const first = WIDTH_STOPS[0];
    const last = WIDTH_STOPS[WIDTH_STOPS.length - 1];
    if (zoom <= first[0]) return { scale: first[1], glow: first[2], alpha: first[3] };
    if (zoom >= last[0]) return { scale: last[1], glow: last[2], alpha: last[3] };
    for (let i = 1; i < WIDTH_STOPS.length; i++) {
        const a = WIDTH_STOPS[i - 1];
        const b = WIDTH_STOPS[i];
        if (zoom <= b[0]) {
            const t = (zoom - a[0]) / (b[0] - a[0]);
            return {
                scale: a[1] + (b[1] - a[1]) * t,
                glow: a[2] + (b[2] - a[2]) * t,
                alpha: a[3] + (b[3] - a[3]) * t
            };
        }
    }
    return { scale: last[1], glow: last[2], alpha: last[3] };
}

const gpuLayer = {
    id: GPU_LAYER_ID,
    type: 'custom',
    renderingMode: '2d',

    onAdd(map, gl) {
        gpu.map = map;
        gpu.gl = gl;
        gpu.ready = false;
        if (typeof gl.createVertexArray !== 'function') {
            console.error('Contours need WebGL2 (this map is using WebGL1).');
            return;
        }
        const prog = buildProgram(gl);
        if (!prog) return;
        gpu.program = prog;
        gpu.u = {
            matrix: gl.getUniformLocation(prog, 'u_matrix'),
            viewport: gl.getUniformLocation(prog, 'u_viewport'),
            offsetX: gl.getUniformLocation(prog, 'u_offsetX'),
            pass: gl.getUniformLocation(prog, 'u_pass'),
            scale: gl.getUniformLocation(prog, 'u_scale'),
            glow: gl.getUniformLocation(prog, 'u_glow'),
            alpha: gl.getUniformLocation(prog, 'u_alpha'),
            dpr: gl.getUniformLocation(prog, 'u_dpr'),
            gridTransform: gl.getUniformLocation(prog, 'u_grid_transform')
        };

        gpu.cornerBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.cornerBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

        gpu.instBuf = gl.createBuffer();
        gpu.vao = createInstancedVao(gl, gpu.cornerBuf, gpu.instBuf);

        gpu.memberSlots = Array.from({ length: 10 }, () => {
            const instBuf = gl.createBuffer();
            const vao = createInstancedVao(gl, gpu.cornerBuf, instBuf);
            return { instBuf, vao, key: null, count: 0 };
        });

        gpu.ready = true;
        window.__contourGPU = gpu;
        logOnce('ready', 'GPU layer initialised, WebGL2 OK');
    },

    render(gl, arg) {
        if (!gpu.ready) { logOnce('render-before-ready'); return; }

        const isGrid = Boolean(gpu.isGridMode && gpu.gridRects && gpu.gridRects.length > 0);

        if (isGrid) {
            if (!activeMasterContours?.steps || currentVisibleStep === null) return;
        } else {
            if (gpu.dirty) {
                gl.bindBuffer(gl.ARRAY_BUFFER, gpu.instBuf);
                gl.bufferData(gl.ARRAY_BUFFER, gpu.pending || new Uint8Array(0), gl.DYNAMIC_DRAW);
                gpu.count = gpu.pending ? gpu.pendingCount : 0;
                gpu.dirty = false;
                logOnce('first-upload', 'segments:', gpu.count);
            }
            if (!gpu.count) { logOnce('no-segments', 'render ran but there is nothing to draw'); return; }
        }

        const map = gpu.map;
        const pd = arg && arg.defaultProjectionData;
        const sd = arg && arg.shaderData;
        const foldTrans = (stateManager.globeFoldTransition !== null && stateManager.globeFoldTransition !== undefined)
            ? stateManager.globeFoldTransition
            : (pd ? pd.projectionTransition : 0);
        const globe = !!(pd && sd && (foldTrans > 0 || pd.projectionTransition > 0));

        const zs = zoomStops(map.getZoom());
        const canvas = gl.canvas;
        const dpr = canvas && canvas.clientWidth ? canvas.width / canvas.clientWidth : (window.devicePixelRatio || 1);
        const wc = Math.floor((map.getCenter().lng + 180) / 360);

        const activeP = (stateManager.activeParam || stateManager.paramConfig?.id || '').toLowerCase();
        const isWind = activeP.startsWith('w') || activeP.match(/^z\d{3}$/);
        const scaleVal = isWind ? Math.max(0.72, zs.scale) : zs.scale;
        const glowWidth = isWind ? (0.75 * scaleVal) : zs.glow;

        let program, U, offsets, m = null, matrixName = null, probe = null;

        if (globe) {
            const gp = getGlobeProgram(gl, sd);
            if (!gp) return;
            program = gp.program;
            U = gp.u;
            offsets = [wc];
        } else {
            const candidates = [];
            if (pd && pd.fallbackMatrix) candidates.push(['fallbackMatrix', pd.fallbackMatrix]);
            if (pd && pd.mainMatrix) candidates.push(['mainMatrix', pd.mainMatrix]);
            if (arg && arg.modelViewProjectionMatrix) candidates.push(['modelViewProjectionMatrix', arg.modelViewProjectionMatrix]);
            if (arg && arg.length === 16) candidates.push(['matrix arg', arg]);

            const cc = map.getCenter();
            const cm = lonLatToMerc(cc.lng, cc.lat);
            probe = [];
            let bestDist = Infinity;
            for (const [name, mat] of candidates) {
                const wv = mat[3] * cm[0] + mat[7] * cm[1] + mat[15];
                const px = (mat[0] * cm[0] + mat[4] * cm[1] + mat[12]) / wv;
                const py = (mat[1] * cm[0] + mat[5] * cm[1] + mat[13]) / wv;
                probe.push({ name, centerNDC: [+px.toFixed(3), +py.toFixed(3)] });
                const dist = Math.hypot(px, py);
                if (isFinite(dist) && dist < bestDist) {
                    bestDist = dist;
                    m = mat;
                    matrixName = name;
                }
            }
            if (!m) { logOnce('no-matrix', 'render args keys:', arg ? Object.keys(arg) : arg); return; }
            program = gpu.program;
            U = gpu.u;
            offsets = [wc - 1, wc, wc + 1];
        }

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.CULL_FACE);
        gl.colorMask(true, true, true, true);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

        gl.useProgram(program);
        if (globe) {
            gl.uniformMatrix4fv(U.pMatrix, false, new Float32Array(pd.mainMatrix));
            gl.uniform4f(U.pTile, ...pd.tileMercatorCoords);
            gl.uniform4f(U.pClip, ...pd.clippingPlane);
            gl.uniform1f(U.pTrans, foldTrans);
            gl.uniformMatrix4fv(U.pFallback, false, new Float32Array(pd.fallbackMatrix));
        } else {
            gl.uniformMatrix4fv(U.matrix, false, new Float32Array(m));
        }
        gl.uniform1f(U.scale, scaleVal);
        gl.uniform1f(U.glow, glowWidth);
        gl.uniform1f(U.alpha, zs.alpha);
        gl.uniform1f(U.dpr, dpr);

        if (isGrid) {
            const sr = gpu.gridSourceRect;
            const sourceW = sr?.w || gl.drawingBufferWidth;
            const sourceH = sr?.h || gl.drawingBufferHeight;
            const canvasW = sr?.canvasW || gl.drawingBufferWidth;
            const canvasH = sr?.canvasH || gl.drawingBufferHeight;
            const sourceX = sr?.x || 0;
            const sourceY = sr?.y || 0;

            gl.uniform4f(
                U.gridTransform,
                canvasW / sourceW,
                canvasH / sourceH,
                canvasW / sourceW - (2.0 * sourceX / sourceW) - 1.0,
                1.0 - canvasH / sourceH + (2.0 * sourceY / sourceH)
            );
            gl.enable(gl.SCISSOR_TEST);

            const theme = stateManager.currentTheme || 'light';
            for (let memberIndex = 0; memberIndex < gpu.gridRects.length; memberIndex++) {
                const rect = gpu.gridRects[memberIndex];
                if (!rect || rect.w <= 0 || rect.h <= 0) continue;

                const slot = gpu.memberSlots[memberIndex];
                if (!slot) continue;

                const slotKey = `${currentVisibleStep}_m${memberIndex}_${theme}`;
                if (slot.key !== slotKey) {
                    const data = getStepData(currentVisibleStep, activeMasterContours, currentVisibleStep, memberIndex);
                    slot.key = slotKey;
                    slot.count = data ? data.count : 0;
                    if (slot.count > 0) {
                        gl.bindBuffer(gl.ARRAY_BUFFER, slot.instBuf);
                        gl.bufferData(gl.ARRAY_BUFFER, data.bytes, gl.DYNAMIC_DRAW);
                    }
                }
                if (!slot.count) continue;

                gl.viewport(rect.x, rect.y, rect.w, rect.h);
                gl.scissor(rect.x, rect.y, rect.w, rect.h);
                gl.uniform2f(U.viewport, rect.w, rect.h);

                gl.bindVertexArray(slot.vao);
                for (let pass = 1; pass >= 0; pass--) {
                    gl.uniform1f(U.pass, pass);
                    for (const w of offsets) {
                        gl.uniform1f(U.offsetX, w);
                        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, slot.count);
                    }
                }
            }

            gl.bindVertexArray(null);
            gl.disable(gl.SCISSOR_TEST);
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            return;
        }

        gl.disable(gl.SCISSOR_TEST);
        gl.uniform4f(U.gridTransform, 1.0, 1.0, 0.0, 0.0);
        gl.uniform2f(U.viewport, gl.drawingBufferWidth, gl.drawingBufferHeight);

        gl.bindVertexArray(gpu.vao);
        for (let pass = 1; pass >= 0; pass--) {
            gl.uniform1f(U.pass, pass);
            for (const w of offsets) {
                gl.uniform1f(U.offsetX, w);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, gpu.count);
            }
        }
        gl.bindVertexArray(null);

        const dk = globe ? 'globe' : 'flat';
        gpu.dbg[dk] = (gpu.dbg[dk] || 0) + 1;
        if (gpu.dbg[dk] <= 5) {
            const err = gl.getError();
            logOnce('draw-info-' + dk, {
                mode: dk,
                matrixUsed: matrixName, matrixProbe: probe,
                variant: sd && sd.variantName,
                projectionTransition: pd && pd.projectionTransition,
                zoom: map.getZoom(), dpr, worldIndex: wc,
                viewport: [gl.drawingBufferWidth, gl.drawingBufferHeight],
                segments: gpu.count, glError: err
            });
            if (err) logOnce('gl-error-' + dk + '-' + err, 'WebGL error code', err);
        }
    },

    onRemove(map, gl) {
        try {
            if (gpu.program) gl.deleteProgram(gpu.program);
            for (const e of gpu.globePrograms.values()) if (e && e.program) gl.deleteProgram(e.program);
            gpu.globePrograms.clear();
            if (gpu.cornerBuf) gl.deleteBuffer(gpu.cornerBuf);
            if (gpu.instBuf) gl.deleteBuffer(gpu.instBuf);
            if (gpu.vao) gl.deleteVertexArray(gpu.vao);
            for (const slot of gpu.memberSlots) {
                if (slot.instBuf) gl.deleteBuffer(slot.instBuf);
                if (slot.vao) gl.deleteVertexArray(slot.vao);
            }
            gpu.memberSlots = [];
        } catch (e) {}
        gpu.program = gpu.cornerBuf = gpu.instBuf = gpu.vao = null;
        gpu.ready = false;
        gpu.count = 0;
        gpu.dirty = false;
        gpu.pending = null;
    }
};

function setActiveData(prepared) {
    gpu.pending = prepared && prepared.count ? prepared.bytes : null;
    gpu.pendingCount = prepared ? prepared.count : 0;
    gpu.dirty = true;
    if (mapInstance) mapInstance.triggerRepaint();
}

// ───────────────────────── Data prep (JS side, cached) ─────────────────────────

function lonLatToMerc(lon, lat) {
    const l = Math.max(-85.0511, Math.min(85.0511, lat));
    return [
        (lon + 180) / 360,
        0.5 - Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI)
    ];
}

function mercToLonLat(x, y) {
    let lon = x * 360 - 180;
    if (lon > 180) lon -= 360;
    else if (lon < -180) lon += 360;
    const latRad = 2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2;
    const lat = (latRad * 180) / Math.PI;
    return [lon, lat];
}

function smoothMercatorLine(rawCoords, subdivisions = 3, tension = 0.32) {
    if (!rawCoords || rawCoords.length < 3) {
        return rawCoords.map(c => lonLatToMerc(c[0], c[1]));
    }

    const pts = new Array(rawCoords.length);
    for (let i = 0; i < rawCoords.length; i++) {
        pts[i] = lonLatToMerc(rawCoords[i][0], rawCoords[i][1]);
    }

    const n = pts.length;
    const isClosed = Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 1e-6;

    const ring = isClosed ? pts.slice(0, -1) : pts;
    const count = ring.length;
    if (count < 3) return pts;

    const smoothed = [];
    const numSegments = isClosed ? count : count - 1;

    for (let i = 0; i < numSegments; i++) {
        const p1 = ring[i];
        const p2 = ring[(i + 1) % count];

        if (Math.abs(p2[0] - p1[0]) > 0.4) {
            smoothed.push(p1);
            continue;
        }

        let p0, p3;
        if (isClosed) {
            p0 = ring[(i - 1 + count) % count];
            p3 = ring[(i + 2) % count];
        } else {
            p0 = i > 0 ? ring[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
            p3 = (i + 2 < count) ? ring[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
        }

        if (Math.abs(p1[0] - p0[0]) > 0.4) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
        if (Math.abs(p3[0] - p2[0]) > 0.4) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];

        const t1x = tension * (p2[0] - p0[0]);
        const t1y = tension * (p2[1] - p0[1]);
        const t2x = tension * (p3[0] - p1[0]);
        const t2y = tension * (p3[1] - p1[1]);

        for (let s = 0; s < subdivisions; s++) {
            const t = s / subdivisions;
            const t2 = t * t;
            const t3 = t2 * t;

            const h00 = 2 * t3 - 3 * t2 + 1;
            const h10 = t3 - 2 * t2 + t;
            const h01 = -2 * t3 + 3 * t2;
            const h11 = t3 - t2;

            const x = h00 * p1[0] + h10 * t1x + h01 * p2[0] + h11 * t2x;
            const y = h00 * p1[1] + h10 * t1y + h01 * p2[1] + h11 * t2y;
            smoothed.push([x, y]);
        }
    }

    if (isClosed) {
        smoothed.push([smoothed[0][0], smoothed[0][1]]);
    } else {
        smoothed.push(pts[n - 1]);
    }

    return smoothed;
}

function packColor(str, alpha, fallback = '#ffffff') {
    const s = String(str || fallback).trim();
    let r = 255, g = 255, b = 255;
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (hex) {
        let h = hex[1];
        if (h.length === 3) h = h.split('').map(c => c + c).join('');
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
    } else {
        const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
        if (rgb) { r = +rgb[1]; g = +rgb[2]; b = +rgb[3]; }
    }
    const a = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function prepareStep(featureCollection) {
    const feats = featureCollection?.features || [];
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const isEnsemble = isEnsembleModel();

    // 🌟 Force 1 subdivision in ensemble mode (cards are too small to need high-res splines)
    const SUBDIVISIONS = (isMobile || isEnsemble) ? 1 : 3;
    const zoom = mapInstance ? mapInstance.getZoom() : 0;

    let cullCenter = null;
    let cullRadiusSq = 0;

    // 🌟 Spatial Culling: Pre-calculate screen boundaries to skip storms in other continents
    if (mapInstance && zoom > 2.5) {
        cullCenter = mapInstance.getCenter();
        const b = mapInstance.getBounds();
        const maxSpan = Math.max(b.getNorth() - b.getSouth(), b.getEast() - b.getWest()) + 40; // 40 degree overscan buffer
        cullRadiusSq = (maxSpan / 2) * (maxSpan / 2);
        lastCullCenter = { lng: cullCenter.lng, lat: cullCenter.lat, zoom: zoom };
    } else {
        lastCullCenter = null;
    }

    let maxSegs = 0;
    const items = [];
    for (const f of feats) {
        const g = f?.geometry;
        if (!g) continue;
        const lines = g.type === 'MultiLineString' ? g.coordinates : (g.type === 'LineString' ? [g.coordinates] : null);
        if (!lines) continue;
        for (const l of lines) {
            if (l.length > 1) {
                maxSegs += (l.length >= 3) ? (l.length - 1) * (SUBDIVISIONS + 2) + 8 : (l.length - 1);
            }
        }
        items.push({ props: f.properties || {}, lines });
    }

    const buf = new ArrayBuffer(Math.max(1, maxSegs) * INSTANCE_STRIDE);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    const labelFeatures = [];
    let n = 0;

    for (const { props, lines } of items) {
        const hasOutline = props.outlineColor !== undefined && props.outlineColor !== null;
        const rawWidth = Number(props.width) > 0 ? Number(props.width) : 2.0;

        // 🌟 Negative width flags dashed lines for the GPU fragment shader (0 memory cost)
        const isDashed = Boolean(props.dotted);
        const width = isDashed ? -rawWidth : rawWidth;

        const color = packColor(props.color || props.stroke, props.opacity ?? 0.95, '#4169E1');
        const outline = hasOutline ? packColor(props.outlineColor, props.outlineOpacity ?? 0.8) : 0;
        const name = props.name;

        for (const rawLine of lines) {
            if (rawLine.length < 2) continue;

            // 🌟 SPATIAL CULLING: Drop lines completely outside the screen buffer
            if (cullCenter) {
                let inBounds = false;
                for (let i = 0; i < rawLine.length; i++) {
                    let dx = Math.abs(rawLine[i][0] - cullCenter.lng);
                    while (dx > 180) dx = Math.abs(dx - 360);
                    let dy = rawLine[i][1] - cullCenter.lat;
                    if ((dx * dx + dy * dy) <= cullRadiusSq) {
                        inBounds = true;
                        break;
                    }
                }
                if (!inBounds) continue;
            }

            const line = smoothMercatorLine(rawLine, SUBDIVISIONS, 0.32);
            const len = line.length;
            if (len < 2) continue;

            let prev = line[0];
            let cumDist = 0.0;

            // 🌟 Single fast loop: emitDashedSegments CPU chopping deleted!
            for (let i = 1; i < len; i++) {
                const cur = line[i];
                const dx = cur[0] - prev[0];
                const dy = cur[1] - prev[1];

                if (Math.abs(dx) < 0.5) {
                    if (n * 8 + 7 >= f32.length) break;
                    const o = n * 8;
                    f32[o]     = prev[0];
                    f32[o + 1] = prev[1];
                    f32[o + 2] = cur[0];
                    f32[o + 3] = cur[1];
                    f32[o + 4] = width;
                    u32[o + 5] = color;
                    u32[o + 6] = outline;
                    f32[o + 7] = cumDist;
                    n++;
                    cumDist += Math.hypot(dx, dy);
                } else {
                    cumDist = 0.0; // Seam crossing reset
                }
                prev = cur;
            }

            // 🌟 Skip constructing text label points in ensemble mode
            if (!isMobile && !isEnsemble && name !== undefined && name !== null && len >= (6 * SUBDIVISIONS)) {
                const mid = len >> 1;
                const a = line[mid];
                const b = line[mid + 1];
                if (b && Math.abs(b[0] - a[0]) < 0.5) {
                    let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
                    if (angle > 90) angle -= 180;
                    else if (angle < -90) angle += 180;
                    const [lon, lat] = mercToLonLat(a[0], a[1]);
                    labelFeatures.push({
                        type: 'Feature',
                        geometry: { type: 'Point', coordinates: [lon, lat] },
                        properties: {
                            name: String(name),
                            angle,
                            color: props.color,
                            labelColor: props.labelColor,
                            labelHaloColor: props.labelHaloColor
                        }
                    });
                }
            }
        }
    }

    const bytes = n === maxSegs ? new Uint8Array(buf) : new Uint8Array(buf.slice(0, n * INSTANCE_STRIDE));
    return { bytes, count: n, labels: { type: 'FeatureCollection', features: labelFeatures } };
}

function getStepData(stepNum, masterData, rawStep = stepNum, memberIndex = currentMember) {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const cacheKey = `${stepNum}_m${memberIndex}_${stateManager.currentTheme || 'light'}`;
    if (stepCache.has(cacheKey)) return stepCache.get(cacheKey);

    const stepData = masterData.steps[`${stepNum}_m${memberIndex}`] ||
                     masterData.steps[String(stepNum)] ||
                     masterData.steps[String(stepNum).padStart(3, '0')] ||
                     masterData.steps[`F${String(stepNum).padStart(3, '0')}`] ||
                     masterData.steps[stepNum] ||
                     masterData.steps[rawStep];
    if (!stepData) return null;

    const decoded = binaryStepToGeoJson(stepNum, masterData, memberIndex) ||
                    { ...stepData, features: (stepData.features || []).slice() };
    const themed = themeContourFeatures(decoded, masterData);
    const prepared = prepareStep(themed);
    prepared.features = themed.features || [];

    if (prepared.count > 0 || !masterData.binary) {
        const maxCacheSize = isEnsembleModel() ? (isMobile ? 60 : 150) : (isMobile ? 8 : 40);
        if (stepCache.size > maxCacheSize) {
            const oldestKey = stepCache.keys().next().value;
            stepCache.delete(oldestKey);
        }
        stepCache.set(cacheKey, prepared);
    }
    return prepared;
}

// ───────────────────────── Layer plumbing ─────────────────────────

function ensureLayers() {
    if (!mapInstance) return false;
    try {
        if (!mapInstance.getLayer(GPU_LAYER_ID)) {
            mapInstance.addLayer(gpuLayer);
            logOnce('layer-added', 'custom layer added to map');
        } else if (isEnsembleModel() && mapInstance.getLayer('weather-gpu-shader')) {
            const layers = mapInstance.getStyle()?.layers || [];
            const wIdx = layers.findIndex(l => l.id === 'weather-gpu-shader');
            const cIdx = layers.findIndex(l => l.id === GPU_LAYER_ID);
            if (wIdx !== -1 && cIdx !== -1 && cIdx < wIdx) {
                mapInstance.moveLayer(GPU_LAYER_ID);
            }
        }

        if (isEnsembleModel()) return true;

        if (!mapInstance.getSource(LABEL_SOURCE_ID)) {
            mapInstance.addSource(LABEL_SOURCE_ID, { type: 'geojson', data: EMPTY_GEOJSON });
        }
        if (!mapInstance.getLayer(LABEL_LAYER_ID)) {
            mapInstance.addLayer({
                id: LABEL_LAYER_ID,
                type: 'symbol',
                source: LABEL_SOURCE_ID,
                layout: {
                    'symbol-placement': 'point',
                    'text-field': ['get', 'name'],
                    'text-size': ['case', ['has', 'labelColor'], 14, 11],
                    'text-font': ['Noto Sans Bold'],
                    'text-rotate': ['get', 'angle'],
                    'text-rotation-alignment': 'map',
                    'text-pitch-alignment': 'map',
                    'text-padding': 12
                },
                paint: {
                    'text-color': ['coalesce', ['get', 'labelColor'], ['get', 'color'], '#FFFFFF'],
                    'text-halo-color': ['coalesce', ['get', 'labelHaloColor'], '#0b0f19'],
                    'text-halo-width': ['case', ['has', 'labelColor'], 2.5, 2.0],
                    'text-opacity': 1.0
                }
            });
        }
        return true;
    } catch (e) {
        console.warn('Contour layers not ready yet:', e);
        return false;
    }
}

function setLabels(fc) {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;

    // 🌟 Disable slow GeoJSON worker loop in ensemble mode
    if (isEnsembleModel()) return;

    const src = mapInstance && mapInstance.getSource(LABEL_SOURCE_ID);
    if (src) src.setData(fc || EMPTY_GEOJSON);
}

function applyStep(stepNum, masterData, rawStep, force) {
    if (!mapInstance) return;
    if (!ensureLayers()) return;

    const data = getStepData(stepNum, masterData, rawStep);

    if (!data || data.count === 0) {
        activeContourFeatures = [];
        setActiveData(null);
        setLabels(EMPTY_GEOJSON);
        displayedStep = null;
        return;
    }

    const stepMemberKey = `${stepNum}_m${currentMember}`;
    if (displayedStep !== stepMemberKey || force) {
        activeContourFeatures = data.features || [];
        setActiveData(data);
        setLabels(data.labels);
    }
    displayedStep = stepMemberKey;
}

function scheduleApply(stepNum, rawStep, force) {
    pendingApply = { stepNum, rawStep, force: !!(force || pendingApply?.force) };
    if (applyQueued) return;
    applyQueued = true;
    requestAnimationFrame(() => {
        applyQueued = false;
        const p = pendingApply;
        pendingApply = null;
        if (p && activeMasterContours?.steps) applyStep(p.stepNum, activeMasterContours, p.rawStep, p.force);
    });
}

function startPreload(masterData, aroundStep) {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobile) return;

    const run = ++preloadRun;
    preloadStartedFor = masterData;
    const nums = [...new Set(
        Object.keys(masterData?.steps || {})
            .map(k => parseInt(String(k).split('_')[0].replace(/\D/g, ''), 10))
            .filter(n => !isNaN(n))
    )].sort((a, b) => Math.abs(a - aroundStep) - Math.abs(b - aroundStep));
    let idx = 0;

    const next = () => {
        if (run !== preloadRun || !mapInstance || activeMasterContours !== masterData) return;
        const currentTheme = stateManager.currentTheme || 'light';
        const ensembleMode = isEnsembleModel();
        const memberCount = ensembleMode ? 10 : 1;

        while (idx < nums.length) {
            const s = nums[idx];
            let allCached = true;
            for (let m = 0; m < memberCount; m++) {
                const mem = ensembleMode ? m : currentMember;
                if (!stepCache.has(`${s}_m${mem}_${currentTheme}`)) {
                    allCached = false;
                    break;
                }
            }
            if (!allCached) break;
            idx++;
        }
        if (idx >= nums.length) return;

        const stepToPrep = nums[idx++];
        for (let m = 0; m < memberCount; m++) {
            const mem = ensembleMode ? m : currentMember;
            getStepData(stepToPrep, masterData, stepToPrep, mem);
        }
        setTimeout(next, PRELOAD_INTERVAL_MS);
    };
    setTimeout(next, 0);
}

// 🌟 Switches the active member buffer synchronously during multi-member rendering
export function setContourActiveMember(memberIndex) {
    currentMember = Math.max(0, Math.min(9, memberIndex));
    if (activeMasterContours && currentVisibleStep !== null) {
        applyStep(currentVisibleStep, activeMasterContours, currentVisibleStep, true);
    }
}

export function setContourGridMode(enabled, rects = null, sourceRect = null) {
    gpu.isGridMode = enabled;
    gpu.gridRects = rects;
    gpu.gridSourceRect = sourceRect;
}

export function ensureEnsembleContourLayer() {
    ensureLayers();
}

export function getActiveContourFeatures() {
    return activeContourFeatures;
}

export function initVectorContours(map, onContoursReady = null) {
    if (onContoursReady) onContoursReadyCallback = onContoursReady;

    if (mapInstance && mapInstance !== map) {
        try {
            if (mapInstance.getLayer(GPU_LAYER_ID)) mapInstance.removeLayer(GPU_LAYER_ID);
            if (mapInstance.getLayer(LABEL_LAYER_ID)) mapInstance.removeLayer(LABEL_LAYER_ID);
            if (mapInstance.getSource(LABEL_SOURCE_ID)) mapInstance.removeSource(LABEL_SOURCE_ID);
        } catch (e) {}
        gpu.ready = false;
    }

    mapInstance = map;
    if (!map) return;

    // 🌟 Panning Culling Tracker: If user pans a lot, rebuild the culled contours
    if (!map._contoursMoveBound) {
        map._contoursMoveBound = true;
        map.on('moveend', async () => {
            if (!activeMasterContours?.steps) { lastCullCenter = null; return; }
            if (lastCullCenter) {
                const currentCenter = map.getCenter();
                let dx = Math.abs(currentCenter.lng - lastCullCenter.lng);
                while (dx > 180) dx = Math.abs(dx - 360);
                let dy = currentCenter.lat - lastCullCenter.lat;
                const dist = Math.hypot(dx, dy);

                // If panned 20+ degrees or zoomed significantly, invalidate cache & rerender
                if (dist > 20 || Math.abs(map.getZoom() - lastCullCenter.zoom) > 0.5) {
                    lastCullCenter = { lng: currentCenter.lng, lat: currentCenter.lat, zoom: map.getZoom() };
                    if (stateManager.currentStepIndex !== undefined) {
                        const step = stateManager.globalSteps?.[stateManager.currentStepIndex]?.step;
                        if (step !== undefined) {
                            await updateVectorContours(step, true);
                            if (isEnsembleModel() && onContoursReadyCallback) onContoursReadyCallback();
                        }
                    }
                }
            }
        });
    }

    if (!map._contoursZoomBound) {
        map._contoursZoomBound = true;
        map._contoursLowZoom = map.getZoom() < 5.0;
        map.on('zoomend', async () => {
            const lowZoom = map.getZoom() < 5.0;
            if (lowZoom === map._contoursLowZoom) return;
            map._contoursLowZoom = lowZoom;

            const activeParam = (stateManager.paramConfig?.id || stateManager.activeParam || '').toLowerCase();
            if (activeParam === 'prate' && stateManager.currentStepIndex !== undefined) {
                const step = stateManager.globalSteps?.[stateManager.currentStepIndex]?.step;
                if (step !== undefined) {
                    await updateVectorContours(step, true);
                    if (isEnsembleModel() && onContoursReadyCallback) onContoursReadyCallback();
                }
            }
        });
    }
}

export function clearVectorContours() {
    activeMasterContours = null;
    activeContourBinary = null;
    activeContourFeatures = [];
    activeMasterKey = null;
    fetchPromise = null;
    currentMember = 0;

    preloadRun++;
    preloadStartedFor = null;
    pendingApply = null;
    stepCache.clear();

    gpu.isGridMode = false;
    gpu.gridRects = null;
    gpu.gridSourceRect = null;
    for (const slot of gpu.memberSlots) {
        slot.key = null;
        slot.count = 0;
    }

    if (mapInstance) {
        try {
            if (mapInstance.getLayer(GPU_LAYER_ID)) mapInstance.removeLayer(GPU_LAYER_ID);
            if (mapInstance.getLayer(LABEL_LAYER_ID)) mapInstance.removeLayer(LABEL_LAYER_ID);
            if (mapInstance.getSource(LABEL_SOURCE_ID)) mapInstance.removeSource(LABEL_SOURCE_ID);
        } catch (e) {}
    }

    displayedStep = null;
    currentVisibleStep = 0;
}

function getMasterKeyComponents() {
    const model = (stateManager.manifest?.model || stateManager.activeModel || 'ecmwf').toLowerCase();
    const param = (stateManager.paramConfig?.id || stateManager.activeParam || stateManager.manifest?.parameter || '2t').toLowerCase();
    const targetDate = stateManager.manifest?.date || stateManager.currentDate;
    const runCycle = (stateManager.manifest?.run || stateManager.currentCycle || '').toLowerCase();
    const memberRange = stateManager.manifest?.member_range || '';
    return { model, param, targetDate, runCycle, memberRange, key: `${model}_${param}_${targetDate}_${runCycle}_${memberRange}` };
}

async function loadMasterContourFile() {
    const { model, param, targetDate, runCycle, memberRange, key } = getMasterKeyComponents();

    if (activeMasterKey === key && activeMasterContours) {
        return activeMasterContours;
    }

    if (fetchPromise && activeMasterKey === key) {
        return await fetchPromise;
    }

    activeMasterKey = key;

    const urlsToTry = [];
    const cycleWithZ = runCycle ? (runCycle.endsWith('z') ? runCycle : `${runCycle}z`) : '';
    const cycleNoZ = runCycle ? runCycle.replace(/z$/, '') : '';
    const contourParam = (param === 'pva' || param === 'z500_anom')
        ? 'z500'
        : (param.startsWith('w') ? param.replace('w', 'z') : param);

    const vQuery = (targetDate && runCycle) ? `?v=${targetDate}_${runCycle}` : '';

    if (memberRange && memberRange !== 'm01-m10') {
        if (targetDate && runCycle) {
            if (cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${contourParam}_${targetDate}_${cycleWithZ}_contours_${memberRange}.json${vQuery}`);
            if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${contourParam}_${targetDate}_${cycleNoZ}_contours_${memberRange}.json${vQuery}`);
        }
        urlsToTry.push(`${stateManager.BASE_URL}${model}_${contourParam}_contours_${memberRange}.json${vQuery}`);
    }

    if (param === 'pva' || param === 'z500_anom') {
        if (targetDate && runCycle) {
            if (cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_z500_${targetDate}_${cycleWithZ}_contours.json${vQuery}`);
            if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_z500_${targetDate}_${cycleNoZ}_contours.json${vQuery}`);
        }
        urlsToTry.push(`${stateManager.BASE_URL}${model}_z500_contours.json${vQuery}`);
    } else if (param.startsWith('w')) {
        const zParam = param.replace('w', 'z');
        if (targetDate && runCycle) {
            if (cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${zParam}_${targetDate}_${cycleWithZ}_contours.json${vQuery}`);
            if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${zParam}_${targetDate}_${cycleNoZ}_contours.json${vQuery}`);
        }
        urlsToTry.push(`${stateManager.BASE_URL}${model}_${zParam}_contours.json${vQuery}`);
    }
    if (targetDate && runCycle) {
        if (cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${param}_${targetDate}_${cycleWithZ}_contours.json${vQuery}`);
        if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${stateManager.BASE_URL}${model}_${param}_${targetDate}_${cycleNoZ}_contours.json${vQuery}`);
    }
    urlsToTry.push(`${stateManager.BASE_URL}${model}_${param}_contours.json${vQuery}`);
    if (param === '2t' || param.includes('temp')) {
        urlsToTry.push(`${stateManager.BASE_URL}${model}_tmp2m_contours.json${vQuery}`);
    }

    fetchPromise = (async () => {
        for (const contourUrl of urlsToTry) {
            try {
                const resp = await fetch(contourUrl).catch(() => null);
                if (resp && resp.ok) {
                    const data = await resp.json().catch(() => null);
                    if (data && data.steps) {
                        activeMasterContours = data;
                        if (data.binary?.file && typeof DecompressionStream !== 'undefined') {
                            const binaryResp = await fetch(`${stateManager.BASE_URL}${data.binary.file}${vQuery}`).catch(() => null);
                            if (binaryResp?.ok) {
                                activeContourBinary = await decodeContourBinary(
                                    await binaryResp.arrayBuffer(),
                                    data.binary.scale || 1000
                                );
                            }
                        }
                        console.log(`✅ Loaded Master Contours from: ${contourUrl}`);
                        return activeMasterContours;
                    }
                }
            } catch (err) {}
        }
        activeMasterContours = null;
        return null;
    })();

    return await fetchPromise;
}

async function decodeContourBinary(buffer, coordinateScale = 1000) {
    let bytes = new Uint8Array(buffer);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const format = String.fromCharCode(...bytes.subarray(0, 4));
    if (format === 'CTV2') return decodeContourV2(view, coordinateScale);
    if (format !== 'CTV1') return null;
    let offset = 4;
    const stepCount = view.getUint32(offset, true);
    offset += 4;
    const steps = new Map();

    for (let stepIndex = 0; stepIndex < stepCount; stepIndex++) {
        const step = view.getUint32(offset, true);
        const featureCount = view.getUint32(offset + 4, true);
        offset += 8;
        const features = [];
        for (let featureIndex = 0; featureIndex < featureCount; featureIndex++) {
            const lineCount = view.getUint32(offset, true);
            offset += 4;
            const lines = [];
            for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
                const pointCount = view.getUint32(offset, true);
                offset += 4;
                const line = [];
                let x = 0;
                let y = 0;
                for (let pointIndex = 0; pointIndex < pointCount; pointIndex++) {
                    x += view.getInt32(offset, true);
                    y += view.getInt32(offset + 4, true);
                    offset += 8;
                    line.push([x / 1000, y / 1000]);
                }
                lines.push(line);
            }
            features.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: lines } });
        }
        steps.set(String(step), features);
    }
    return steps;
}

function decodeContourV2(view, coordinateScale) {
    let offset = 4;
    const stepCount = view.getUint32(offset, true);
    offset += 4;
    const steps = new Map();

    for (let stepIndex = 0; stepIndex < stepCount; stepIndex++) {
        const step = view.getUint32(offset, true);
        const featureCount = view.getUint32(offset + 4, true);
        const payloadLength = view.getUint32(offset + 8, true);
        offset += 12;
        const payloadEnd = offset + payloadLength;
        const features = [];

        for (let featureIndex = 0; featureIndex < featureCount; featureIndex++) {
            const lineCount = view.getUint32(offset, true);
            offset += 4;
            const lengths = [];
            let pointCount = 0;
            for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
                const length = view.getUint32(offset, true);
                offset += 4;
                lengths.push(length);
                pointCount += length;
            }

            const starts = [];
            for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
                starts.push([
                    view.getInt32(offset, true) / coordinateScale,
                    view.getInt32(offset + lineCount * 4, true) / coordinateScale
                ]);
                offset += 4;
            }
            offset += lineCount * 4;

            const deltaCount = pointCount - lineCount;
            const deltaX = [];
            const deltaY = [];
            for (let deltaIndex = 0; deltaIndex < deltaCount; deltaIndex++) {
                deltaX.push(view.getInt16(offset, true));
                offset += 2;
            }
            for (let deltaIndex = 0; deltaIndex < deltaCount; deltaIndex++) {
                deltaY.push(view.getInt16(offset, true));
                offset += 2;
            }

            const lines = [];
            let deltaIndex = 0;
            for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
                let x = starts[lineIndex][0];
                let y = starts[lineIndex][1];
                const line = [[x, y]];
                for (let pointIndex = 1; pointIndex < lengths[lineIndex]; pointIndex++) {
                    x += deltaX[deltaIndex] / coordinateScale;
                    y += deltaY[deltaIndex] / coordinateScale;
                    deltaIndex++;
                    line.push([x, y]);
                }
                lines.push(line);
            }
            features.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: lines } });
        }

        if (offset !== payloadEnd) return null;
        steps.set(String(step), features);

        if (step >= 1000) {
            const sNum = Math.floor(step / 1000);
            const mNum = step % 1000;
            steps.set(`${sNum}_m${mNum}`, features);
            steps.set(`${sNum}_${mNum}`, features);
        } else if (step < 10) {
            steps.set(`0_m${step}`, features);
            steps.set(`0_${step}`, features);
        }
    }
    return steps;
}

function binaryStepToGeoJson(step, masterData, memberIndex = currentMember) {
    if (!masterData?.steps) return null;
    const stepNum = typeof step === 'number' ? step : parseInt(String(step).replace(/\D/g, ''), 10) || 0;
    const stepKey = String(stepNum);

    const features = activeContourBinary?.get(`${stepKey}_m${memberIndex}`) ||
                     activeContourBinary?.get(stepKey) ||
                     activeContourBinary?.get(String(step)) ||
                     activeContourBinary?.get(stepKey.padStart(3, '0'));

    const stepObj = masterData.steps[`${stepKey}_m${memberIndex}`] ||
                    masterData.steps[stepKey] ||
                    masterData.steps[stepKey.padStart(3, '0')] ||
                    masterData.steps[`F${stepKey.padStart(3, '0')}`] ||
                    masterData.steps[step] ||
                    masterData.steps[String(step)];

    const metadata = stepObj?.features?.map(feature => feature.properties) || [];
    if (!features) return null;
    return {
        type: 'FeatureCollection',
        features: features.map((feature, index) => ({
            ...feature,
            properties: metadata[index] || {}
        }))
    };
}

export async function updateVectorContours(step, forceUpdate = false) {
    if (!mapInstance) return;

    let stepNum = typeof step === 'number' ? step : parseInt(String(step).replace(/\D/g, ''), 10) || 0;
    currentVisibleStep = stepNum;

    const masterData = await loadMasterContourFile();
    if (!masterData?.steps || currentVisibleStep !== stepNum) return;

    if (forceUpdate) {
        stepCache.clear();
        for (const slot of gpu.memberSlots) {
            slot.key = null;
            slot.count = 0;
        }
        preloadStartedFor = null;
    }

    if (isEnsembleModel()) {
        ensureLayers();
    } else {
        scheduleApply(stepNum, step, forceUpdate);
    }

    if (preloadStartedFor !== masterData) startPreload(masterData, stepNum);
}

export function flushVectorContours() {
    if (pendingApply && activeMasterContours?.steps) {
        const p = pendingApply;
        pendingApply = null;
        applyQueued = false;
        applyStep(p.stepNum, activeMasterContours, p.rawStep, p.force);
    }
}

export async function preloadAllContours() {
    const masterData = await loadMasterContourFile();
    if (masterData?.steps && preloadStartedFor !== masterData) startPreload(masterData, currentVisibleStep);
}

/**
 * 🌟 Quietly fetches & decodes a future scene's contours into memory without touching the active map.
 */
export async function stageContourAsset(manifest, model, param, runObj = null, signal = null) {
    if (!manifest) return null;
    const m = (manifest.model || model || 'ecmwf').toLowerCase();
    const p = (param || manifest.parameter || '2t').toLowerCase();
    const targetDate = manifest.date || (runObj ? `${runObj.year}${runObj.month}${runObj.day}` : '');
    const runCycle = (manifest.run || runObj?.cycle || '').toLowerCase();
    const memberRange = manifest.member_range || '';
    const key = `${m}_${p}_${targetDate}_${runCycle}_${memberRange}`;

    const baseUrl = stateManager.DEFAULT_BASE_URL || stateManager.BASE_URL;
    const cycleWithZ = runCycle ? (runCycle.endsWith('z') ? runCycle : `${runCycle}z`) : '';
    const cycleNoZ = runCycle ? runCycle.replace(/z$/, '') : '';
    const contourParam = (p === 'pva' || p === 'z500_anom') ? 'z500' : (p.startsWith('w') ? p.replace('w', 'z') : p);

    const urlsToTry = [];
    if (memberRange && memberRange !== 'm01-m10') {
        if (targetDate && runCycle) {
            if (cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${contourParam}_${targetDate}_${cycleWithZ}_contours_${memberRange}.json`);
            if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${contourParam}_${targetDate}_${cycleNoZ}_contours_${memberRange}.json`);
        }
        urlsToTry.push(`${baseUrl}${m}_${contourParam}_contours_${memberRange}.json`);
    }
    if (p === 'pva' || p === 'z500_anom' || p.startsWith('w')) {
        if (targetDate && runCycle) {
            if (cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${contourParam}_${targetDate}_${cycleWithZ}_contours.json`);
            if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${contourParam}_${targetDate}_${cycleNoZ}_contours.json`);
        }
        urlsToTry.push(`${baseUrl}${m}_${contourParam}_contours.json`);
    }
    if (targetDate && runCycle) {
        if (cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${p}_${targetDate}_${cycleWithZ}_contours.json`);
        if (cycleNoZ && cycleNoZ !== cycleWithZ) urlsToTry.push(`${baseUrl}${m}_${p}_${targetDate}_${cycleNoZ}_contours.json`);
    }
    urlsToTry.push(`${baseUrl}${m}_${p}_contours.json`);
    if (p === '2t' || p.includes('temp')) urlsToTry.push(`${baseUrl}${m}_tmp2m_contours.json`);

    for (const url of urlsToTry) {
        if (signal?.aborted) return null;
        try {
            const resp = await fetch(url, { signal, cache: 'default' });
            if (!resp.ok) continue;
            const data = await resp.json();
            if (!data || !data.steps) continue;

            let contourBinary = null;
            if (data.binary?.file && typeof DecompressionStream !== 'undefined') {
                const binResp = await fetch(`${baseUrl}${data.binary.file}`, { signal, cache: 'default' });
                if (binResp.ok) {
                    contourBinary = await decodeContourBinary(await binResp.arrayBuffer(), data.binary.scale || 1000);
                }
            }
            return { key, masterData: data, contourBinary };
        } catch ( e) {
            if (e.name === 'AbortError') return null;
        }
    }
    return null;
}

export function injectStagedContourAsset(staged) {
    if (!staged || !staged.masterData) return;
    activeMasterKey = staged.key;
    activeMasterContours = staged.masterData;
    activeContourBinary = staged.contourBinary || null;
    fetchPromise = Promise.resolve(activeMasterContours);
    preloadStartedFor = activeMasterContours;
}
