// js/app.js
import { stateManager } from './core/stateManager.js';
import { fetchManifest, loadChunkBitmap, purgeAllAppMemory } from './core/dataLoader.js';
import { getViewerPreferences } from './core/viewerPreferences.js';
import { createScalarShaderLayer } from './shaders/scalarShader.js';
import { createPrecipShaderLayer } from './shaders/precipShader.js';
import { createPrecipTypeShaderLayer } from './shaders/precipTypeShader.js';
import { initHubTransition } from './components/homeScreen.js';
import { initQuickSearch } from './components/quickSearch.js';
import { createHrrrShaderLayer } from './shaders/hrrrShader.js';
import { createEnsembleShaderLayer } from './shaders/ensembleShader.js';
import { 
    initViewerUI, 
    syncTimelineWithManifest, 
    syncModelRunDropdown,
    setShaderLayerReference,
    updateSliderTrackAndBounds,
    setStepIndex,
    showToast, 
    hideToast 
} from './components/viewerUI.js';
import { 
    syncBasemapEditorTheme, 
    setBasemapPresetCallback,
    setBasemapEditorChangeCallback,
    syncBasemapColorInputs,
    updateBasemapZoomReadout
} from './components/basemapEditor.js';

// 🌟 Universal overlays
import { 
    initCityOverlay, 
    updateCityCallouts, 
    sampleBilinearValue, 
    formatParameterValue,
    destroyCityOverlay,
    setBasemapLabelsVisibility,
    refreshCityOverlayStyles,
    updateCityPositions 
} from './layers/cityOverlay.js';
import { initVectorContours, updateVectorContours, flushVectorContours, preloadAllContours, setContourActiveMember, getActiveContourFeatures, setContourGridMode, ensureEnsembleContourLayer } from './layers/vectorContours.js';
import { initPolarMap, updatePolarFrame, updatePolarPalette, showPolarMap, hidePolarMap, clearPolarTextures, zoomPolarAtPoint, setPolarContourFeatures } from './layers/polarMap.js';
import {
    initHighlightOverlay,
    applyHighlightLayers,
    isHighlightPickingActive
} from './layers/highlightOverlay.js';
import { initLegendOverlay, updateLegendOverlay } from './layers/legendOverlay.js';
import { initDrawOverlay } from './layers/drawOverlay.js';
import { initLegendEditor } from './components/legendEditor.js';
import { initMovieEditor } from './components/movieEditor.js';
import { initCrossSectionOverlay, refreshCrossSection, isCrossSectionPickingActive } from './layers/crossSectionOverlay.js';

// 🛰️ Real-Time Radar Engine
import { initRadarMode, destroyRadarMode, updateRadarUnitLabels } from './components/radarUI.js';
import { hideStormVolume } from './layers/stormVolume3D.js';

import { getPaletteForParameter as getLightPalette } from './config/palettes.js';
import { getPaletteForParameter as getDarkPalette } from './config/darkPalettes.js';

let customShaderLayer = null;
let renderDebounceId = null;
let activeRenderId = 0;
let polarMapLoaded = false;
let isFirstLoad = true; // 🌟 Forces default model/param on initial site load

// 🌟 Dedicated Atmosphere Canvas (Placed BEHIND MapLibre canvas for draw-order occlusion)
let haloCanvas = null;
let haloCtx = null;
let lastGlobeMatrix = null;

// =========================================================================
// 🌟 ENSEMBLE VIEWER INTERNAL MAPS & STATE (START)
// =========================================================================

let staticBasemapCanvas = null;
let staticOverlayCanvas = null;
let isBasemapCaptured = false;
let basemapLayerIds = [];
let basemapMap = null;
let basemapMapReady = false;

// 🌟 Hidden map that renders ONLY the ensemble weather (empty style, camera synced to the live map)
let weatherMap = null;
let weatherMapReady = false;
let weatherMapContainer = null;

let linesMap = null;
let linesMapReady = false;
let linesContainer = null;

const popup = new maplibregl.Popup({ closeButton: false });
const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;

const map = new maplibregl.Map({
    container: 'map',
    preserveDrawingBuffer: true,
    canvasContextAttributes: { preserveDrawingBuffer: true },
    style: './config/map_style_light.json',
    center: [-96.5, 38.5], 
    zoom: isMobileViewport ? 3.2 : 3.8,
    pixelRatio: isMobileViewport ? Math.min(window.devicePixelRatio || 1, 1.75) : (window.devicePixelRatio || 1),
    maxTileCacheSize: isMobileViewport ? 24 : null,
    keyboard: false,
    preserveDrawingBuffer: true
});

function syncBasemapMapCamera() {
    if (!basemapMap || !basemapMapReady) return;
    const proj = map.getProjection ? map.getProjection() : null;
    if (proj && basemapMap.setProjection && basemapMap.getProjection()?.type !== proj.type) basemapMap.setProjection(proj);
    basemapMap.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch()
    });
}

function buildLinesStyle() {
    const st = basemapMap.getStyle();
    return { ...st, layers: (st.layers || []).filter(l => l.type === 'line' && /boundary|coast|outline/i.test(l.id)) };
}

function initLinesMap() {
    if (linesMap || !basemapMap || !basemapMapReady) return;
    linesContainer = document.createElement('div');
    linesContainer.style.cssText = 'position:fixed;left:-10000px;top:0;width:100px;height:100px;pointer-events:none';
    document.body.appendChild(linesContainer);
    linesMap = new maplibregl.Map({
        container: linesContainer, 
        style: buildLinesStyle(),
        center: map.getCenter(), 
        zoom: map.getZoom(),
        interactive: false, 
        attributionControl: false, 
        preserveDrawingBuffer: true
    });
    linesMap.once('load', () => { 
        linesMapReady = true; 
        if (isDrawingEnsemble) queueEnsembleRender();
    });
}

function renderLinesMap() {
    if (!linesMap || !linesMapReady) return null;
    const c = map.getCanvas();
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return null;

    const wPx = `${w}px`;
    const hPx = `${h}px`;
    if (linesContainer.style.width !== wPx || linesContainer.style.height !== hPx) {
        linesContainer.style.width = wPx;
        linesContainer.style.height = hPx;
        linesMap.resize();
    }

    const proj = map.getProjection ? map.getProjection() : null;
    if (proj && linesMap.getProjection()?.type !== proj.type) linesMap.setProjection(proj);
    linesMap.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
    linesMap._render();
    const lc = linesMap.getCanvas();
    return (lc.width === c.width && lc.height === c.height) ? lc : null;
}

function syncBasemapMapSize() {
    if (!basemapMap) return false;
    const c = map.getCanvas();
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return false;
    const el = basemapMap.getContainer();
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    basemapMap.resize();
    return true;
}

function initBasemapMap() {
    if (basemapMap) return;

    const container = document.createElement('div');
    container.id = 'basemap-render-map';
    container.style.position = 'fixed';
    container.style.left = '-10000px';
    container.style.top = '0';
    container.style.width = '100vw';
    container.style.height = '100vh';
    container.style.pointerEvents = 'none';
    document.body.appendChild(container);

    basemapMap = new maplibregl.Map({
        container,
        style: stateManager.currentMapStyle || './config/map_style_light.json',
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        interactive: false,
        attributionControl: false,
        preserveDrawingBuffer: true
    });

    basemapMap.once('load', () => {
        basemapMapReady = true;
        setBasemapLabelsVisibility(basemapMap, false);
        syncBasemapMapCamera();
        isBasemapCaptured = false;
        initLinesMap();
        if (isDrawingEnsemble) queueEnsembleRender();
    });
}

function updateBasemapMapStyle(styleUrl) {
    if (!basemapMap || !styleUrl) return;
    basemapMapReady = false;
    basemapMap.once('style.load', () => {
        basemapMapReady = true;
        setBasemapLabelsVisibility(basemapMap, false);
        syncBasemapMapCamera();
        isBasemapCaptured = false;
        if (linesMap) {
            linesMapReady = false;
            linesMap.once('style.load', () => {
                linesMapReady = true;
                if (isDrawingEnsemble) queueEnsembleRender();
            });
            linesMap.setStyle(buildLinesStyle());
        }
    });
    basemapMap.setStyle(styleUrl);
}

function syncWeatherMapSize() {
    if (!weatherMapContainer) return false;
    const c = map.getCanvas();
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return false;
    if (weatherMapContainer.style.width !== `${w}px` || weatherMapContainer.style.height !== `${h}px`) {
        weatherMapContainer.style.width = `${w}px`;
        weatherMapContainer.style.height = `${h}px`;
        if (weatherMap) weatherMap.resize();
    }
    return true;
}

function syncWeatherMapCamera() {
    if (!weatherMap || !weatherMapReady) return;
    const proj = map.getProjection ? map.getProjection() : null;
    if (proj && weatherMap.setProjection && weatherMap.getProjection()?.type !== proj.type) weatherMap.setProjection(proj);
    weatherMap.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch()
    });
}

function initWeatherMap() {
    if (weatherMap) return;

    weatherMapContainer = document.createElement('div');
    weatherMapContainer.id = 'weather-render-map';
    weatherMapContainer.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none;';
    document.body.appendChild(weatherMapContainer);
    syncWeatherMapSize();

    weatherMap = new maplibregl.Map({
        container: weatherMapContainer,
        style: { version: 8, sources: {}, layers: [] },
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        interactive: false,
        attributionControl: false,
        preserveDrawingBuffer: true
    });

    weatherMap.once('load', () => {
        weatherMapReady = true;
        syncWeatherMapCamera();
    });
}

function destroyEnsembleMaps() {
    if (linesMap) {
        try { linesMap.remove(); } catch (e) {}
        linesMap = null;
        linesMapReady = false;
    }
    if (linesContainer) {
        linesContainer.remove();
        linesContainer = null;
    }
    if (basemapMap) {
        try { basemapMap.remove(); } catch (e) {}
        basemapMap = null;
        basemapMapReady = false;
    }
    const bmEl = document.getElementById('basemap-render-map');
    if (bmEl) bmEl.remove();
    if (weatherMap) {
        try { weatherMap.remove(); } catch (e) {}
        weatherMap = null;
        weatherMapReady = false;
    }
    if (weatherMapContainer) {
        weatherMapContainer.remove();
        weatherMapContainer = null;
    }
    isBasemapCaptured = false;
    staticBasemapCanvas = null;
    staticOverlayCanvas = null;
}

function addEnsembleLayerToWeatherMap(layer) {
    const add = () => {
        if (customShaderLayer !== layer) return;
        if (weatherMap.getLayer('weather-gpu-shader')) weatherMap.removeLayer('weather-gpu-shader');
        weatherMap.addLayer(layer);
        initVectorContours(weatherMap, () => queueEnsembleRender());
        ensureEnsembleContourLayer();

        for (const chunkIdx in stateManager.loadedChunkBitmaps) {
            const volume = stateManager.loadedChunkBitmaps[chunkIdx];
            if (volume) layer.preloadChunkTexture(Number(chunkIdx), volume);
        }
        if (stateManager.activeFrameState) layer.updateFrame(stateManager.activeFrameState);
        queueEnsembleRender();
    };
    if (weatherMapReady) add();
    else weatherMap.once('load', add);
}

// 🌟 ULTRA-FAST 60 FPS 10-MEMBER SYNCHRONIZED RENDER ENGINE
let isDrawingEnsemble = false;
let isRenderingEnsemble = false;
let ensembleRenderRequested = false;
let cachedCardCanvases = null;
let cachedTargetSize = null;
let expandedEnsembleMember = null;
const ENSEMBLE_RANGE_MODELS = new Set([
    'aifs_ens',
    'aifs_ens_11_20',
    'aifs_ens_21_30',
    'aifs_ens_31_40',
    'aifs_ens_41_50'
]);

function isEnsembleRangeModel(modelId = stateManager.activeModel) {
    return ENSEMBLE_RANGE_MODELS.has(modelId);
}

function getContourTargetMap() {
    return isEnsembleRangeModel() ? (weatherMap || map) : map;
}

function setExpandedEnsembleMember(memberIndex = null) {
    if (!isDrawingEnsemble) return;

    expandedEnsembleMember = expandedEnsembleMember === memberIndex ? null : memberIndex;
    const grid = document.getElementById('ensemble-grid');
    if (!grid) return;

    grid.classList.toggle('is-expanded', expandedEnsembleMember !== null);
    grid.style.display = expandedEnsembleMember === null ? 'grid' : 'block';
    grid.querySelectorAll('.map-card').forEach((card, index) => {
        const isExpanded = expandedEnsembleMember === index;
        card.classList.toggle('is-expanded', isExpanded);
        card.classList.toggle('is-collapsed', expandedEnsembleMember !== null && !isExpanded);
        const button = card.querySelector('.ensemble-expand-btn');
        if (button) {
            const action = isExpanded ? 'Collapse' : 'Expand';
            button.setAttribute('aria-label', `${action} ${card.dataset.member}`);
            button.title = `${action} ${card.dataset.member}`;
            button.textContent = isExpanded ? '🗗' : '⛶';
        }
    });

    cachedTargetSize = null;
    const cards = getCardCanvases();
    cards.forEach(item => item.ctx.clearRect(0, 0, item.canvas.width, item.canvas.height));
    queueEnsembleRender();
}

window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && expandedEnsembleMember !== null) {
        event.preventDefault();
        setExpandedEnsembleMember(null);
    }
});

function getCardCanvases() {
    if (cachedCardCanvases && cachedCardCanvases.length === 10) {
        return cachedCardCanvases;
    }
    const cards = document.querySelectorAll('.map-card');
    cachedCardCanvases = Array.from(cards).map((card, index) => {
        const expandButton = card.querySelector('.ensemble-expand-btn');
        if (expandButton && !expandButton.dataset.bound) {
            expandButton.dataset.bound = 'true';
            expandButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                setExpandedEnsembleMember(index);
            });
        }
        let canvas = card.querySelector('canvas');
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.style.width = '100%';
            canvas.style.height = '100%';
            canvas.style.display = 'block';
            canvas.style.borderRadius = '6px';
            card.appendChild(canvas);
        }
        return { card, canvas, ctx: canvas.getContext('2d') };
    });
    return cachedCardCanvases;
}

function updateCachedDimensions() {
    const cardList = getCardCanvases();
    if (!cardList || cardList.length === 0) return null;
    const visibleCard = cardList.find(item => {
        const rect = item.card.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });
    if (!visibleCard) return null;
    const rect = visibleCard.card.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    const dpr = window.devicePixelRatio || 1;
    cachedTargetSize = {
        w: Math.floor(rect.width * dpr),
        h: Math.floor(rect.height * dpr)
    };
    return cachedTargetSize;
}

// 🌟 Border/coast lines only, on a transparent canvas, drawn ABOVE the weather in each card
function captureBasemapOverlay() {
    const mapCanvas = map.getCanvas();
    if (!staticOverlayCanvas) staticOverlayCanvas = document.createElement('canvas');
    staticOverlayCanvas.width = mapCanvas.width;
    staticOverlayCanvas.height = mapCanvas.height;

    const hidden = [];
    for (const layer of (basemapMap.getStyle().layers || [])) {
        const keep = layer.type === 'line' && /boundary|coast|outline/i.test(layer.id);
        if (keep || basemapMap.getLayoutProperty(layer.id, 'visibility') === 'none') continue;
        basemapMap.setLayoutProperty(layer.id, 'visibility', 'none');
        hidden.push(layer.id);
    }

    basemapMap._render();
    staticOverlayCanvas.getContext('2d').drawImage(basemapMap.getCanvas(), 0, 0);

    hidden.forEach(id => basemapMap.setLayoutProperty(id, 'visibility', 'visible'));
}

function captureBasemap() {
    if (!map) return;
    const mapCanvas = map.getCanvas();
    if (!staticBasemapCanvas) {
        staticBasemapCanvas = document.createElement('canvas');
    }
    staticBasemapCanvas.width = mapCanvas.width;
    staticBasemapCanvas.height = mapCanvas.height;

    if (basemapMap && basemapMapReady) {
        if (!syncBasemapMapSize()) return;
        const bc = basemapMap.getCanvas();
        if (bc.width !== mapCanvas.width || bc.height !== mapCanvas.height) return;
        syncBasemapMapCamera();
        basemapMap._render();
        if (!map.isMoving() && !basemapMap.areTilesLoaded()) return;
        staticBasemapCanvas.getContext('2d').drawImage(basemapMap.getCanvas(), 0, 0);
        if (!map.isMoving()) captureBasemapOverlay();
        isBasemapCaptured = true;
        return;
    }
    if (!map.isStyleLoaded()) return;

    const toggleWeather = (show) => {
        const vis = show ? 'visible' : 'none';
        if (map.style._layers['weather-gpu-shader']) map.style._layers['weather-gpu-shader'].visibility = vis;
        if (map.style._layers['contour-gpu-layer']) map.style._layers['contour-gpu-layer'].visibility = vis;
        if (map.style._layers['contour-master-label-layer']) map.style._layers['contour-master-label-layer'].visibility = vis;
    };

    toggleWeather(false);
    map._render(); 
    
    const ctx = staticBasemapCanvas.getContext('2d');
    ctx.drawImage(mapCanvas, 0, 0);
    
    toggleWeather(true);
    isBasemapCaptured = true;
}

function toggleBasemapLayers(show) {
    if (!map || !map.isStyleLoaded() || basemapLayerIds.length === 0) return;
    const vis = show ? 'visible' : 'none';
    basemapLayerIds.forEach(id => {
        const layer = map.style._layers[id];
        if (layer) layer.visibility = vis;
    });
}

function toggleEnsembleContours(show) {
    if (!map || !map.isStyleLoaded()) return;
    const vis = show ? 'visible' : 'none';
    ['contour-gpu-layer', 'contour-master-label-layer'].forEach(id => {
        const layer = map.style._layers[id];
        if (layer) layer.visibility = vis;
    });
}

// 🌟 Single-flight throttle: prevents any exponential queue accumulation during rapid pan/zoom
function queueEnsembleRender() {
    if (!isDrawingEnsemble) return;
    if (isRenderingEnsemble) {
        ensembleRenderRequested = true;
        return;
    }
    ensembleRenderRequested = false;
    requestAnimationFrame(renderAllEnsembleMembers);
}

// 🌟 POLARWEATHER-STYLE SINGLE-PASS VIEWPORT RENDERER
export async function renderAllEnsembleMembers() {
    if (!isDrawingEnsemble || !customShaderLayer || typeof customShaderLayer.setGridMode !== 'function' || !weatherMapReady) return;
    if (isRenderingEnsemble) {
        ensembleRenderRequested = true;
        return;
    }

    isRenderingEnsemble = true;

    try {
        const cardList = getCardCanvases();
        const mapCanvas = map.getCanvas();
        if (!mapCanvas || cardList.length === 0) return;

        let size = cachedTargetSize || updateCachedDimensions();
        if (!size) return;

        const targetW = size.w;
        const targetH = size.h;

        const srcAspect = mapCanvas.width / mapCanvas.height;
        const dstAspect = targetW / targetH;
        let sx = 0, sy = 0, sWidth = mapCanvas.width, sHeight = mapCanvas.height;

        if (srcAspect > dstAspect) {
            sWidth = mapCanvas.height * dstAspect;
            sx = (mapCanvas.width - sWidth) / 2;
        } else {
            sHeight = mapCanvas.width / dstAspect;
            sy = (mapCanvas.height - sHeight) / 2;
        }

        // 🌟 1. Capture basemap overlay lines once when map settles
        if (!isBasemapCaptured) {
            captureBasemap();
        }

        // 🌟 2. Sync hidden weather-only map camera to live viewport
        if (!syncWeatherMapSize()) return;
        syncWeatherMapCamera();
        const weatherCanvas = weatherMap.getCanvas();

        const mapRect = mapCanvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const boxRects = cardList.map(item => {
            const rect = item.canvas.getBoundingClientRect();
            return {
                x: Math.floor((rect.left - mapRect.left) * dpr),
                y: Math.floor((mapRect.bottom - rect.bottom) * dpr),
                w: Math.floor(rect.width * dpr),
                h: Math.floor(rect.height * dpr)
            };
        });

        // 🌟 3. Render all 10 members + vector contours onto weatherMap
        const gridSourceRect = {
            x: sx,
            y: sy,
            w: sWidth,
            h: sHeight,
            canvasW: weatherCanvas.width,
            canvasH: weatherCanvas.height
        };
        ensureEnsembleContourLayer();
        customShaderLayer.setGridMode(true, boxRects, gridSourceRect);
        setContourGridMode(true, boxRects, gridSourceRect);

        if (typeof weatherMap.redraw === 'function') weatherMap.redraw();
        else weatherMap._render();

        customShaderLayer.setGridMode(false, null);
        setContourGridMode(false, null);

        // 🌟 4. Render state/country/coastline borders directly via linesMap
        const linesCanvas = renderLinesMap() || staticOverlayCanvas;

        // 🌟 5. Composite onto each card: neutral base + weather/contours + borders
        cardList.forEach((item, memberIndex) => {
            const cvs = item.canvas;
            if (cvs.width !== targetW || cvs.height !== targetH) {
                cvs.width = targetW;
                cvs.height = targetH;
            }

            const box = boxRects[memberIndex];
            const weatherX = box?.x || 0;
            const weatherY = box ? weatherCanvas.height - box.y - box.h : 0;
            const weatherW = box?.w || weatherCanvas.width;
            const weatherH = box?.h || weatherCanvas.height;

            item.ctx.fillStyle = stateManager.currentTheme === 'dark' ? '#3b4148' : '#d9dde1';
            item.ctx.fillRect(0, 0, targetW, targetH);

            item.ctx.drawImage(
                weatherCanvas,
                weatherX, weatherY, weatherW, weatherH,
                0, 0, targetW, targetH
            );

            if (linesCanvas) {
                item.ctx.drawImage(linesCanvas, sx, sy, sWidth, sHeight, 0, 0, targetW, targetH);
            }
        });

    } finally {
        isRenderingEnsemble = false;
        if (ensembleRenderRequested && isDrawingEnsemble) {
            ensembleRenderRequested = false;
            requestAnimationFrame(renderAllEnsembleMembers);
        }
    }
}

function syncEnsembleGrid() {
    const grid = document.getElementById('ensemble-grid');
    if (!grid) return;
    
    const shouldShow = stateManager.activeMode === 'modelViewer' && isEnsembleRangeModel();
    if (!shouldShow && expandedEnsembleMember !== null) {
        expandedEnsembleMember = null;
        grid.classList.remove('is-expanded');
    }
    grid.style.display = shouldShow ? (expandedEnsembleMember === null ? 'grid' : 'block') : 'none';
    
    isDrawingEnsemble = shouldShow;
    cachedCardCanvases = null;
    cachedTargetSize = null;
    
    if (shouldShow) {
        updateCachedDimensions();
        setTimeout(queueEnsembleRender, 80);
    }
}

function drawEnsembleBoxes(targetMemberIndex = null) {
    if (!isDrawingEnsemble) return;

    const mapCanvas = map.getCanvas();
    if (!mapCanvas) return;

    const cardList = getCardCanvases();
    if (cardList.length === 0) return;

    let size = cachedTargetSize || updateCachedDimensions();
    if (!size) return;

    const targetW = size.w;
    const targetH = size.h;

    const srcAspect = mapCanvas.width / mapCanvas.height;
    const dstAspect = targetW / targetH;
    let sx = 0, sy = 0, sWidth = mapCanvas.width, sHeight = mapCanvas.height;

    if (srcAspect > dstAspect) {
        sWidth = mapCanvas.height * dstAspect;
        sx = (mapCanvas.width - sWidth) / 2;
    } else {
        sHeight = mapCanvas.width / dstAspect;
        sy = (mapCanvas.height - sHeight) / 2;
    }

    cardList.forEach((item, idx) => {
        if (targetMemberIndex !== null && idx !== targetMemberIndex) return;

        const cvs = item.canvas;
        if (cvs.width !== targetW || cvs.height !== targetH) {
            cvs.width = targetW;
            cvs.height = targetH;
        }

        try {
            item.ctx.drawImage(mapCanvas, sx, sy, sWidth, sHeight, 0, 0, targetW, targetH);
        } catch (err) {}
    });
}

// =========================================================================
// 🌟 ENSEMBLE VIEWER INTERNAL MAPS & STATE (END)
// =========================================================================

function getGlobeScreenCircle(matrix, w, h) {
    if (!matrix) return null;

    // 1. Globe Center (0, 0, 0, 1) in screen pixels
    const cx_clip = matrix[12];
    const cy_clip = matrix[13];
    const cw_clip = matrix[15] || 1.0;
    const cx = (cx_clip / cw_clip * 0.5 + 0.5) * w;
    const cy = (0.5 - cy_clip / cw_clip * 0.5) * h;

    // 2. Camera direction vector from matrix
    let vx = matrix[2], vy = matrix[6], vz = matrix[10];
    const vLen = Math.hypot(vx, vy, vz) || 1.0;
    vx /= vLen; vy /= vLen; vz /= vLen;

    // 3. Up vector orthogonal to camera line of sight
    let ux = 0.0, uy = 1.0, uz = 0.0;
    if (Math.abs(vy) > 0.9) {
        ux = 1.0; uy = 0.0; uz = 0.0;
    }
    const dotUV = ux * vx + uy * vy + uz * vz;
    ux -= dotUV * vx; uy -= dotUV * vy; uz -= dotUV * vz;
    const uLen = Math.hypot(ux, uy, uz) || 1.0;
    ux /= uLen; uy /= uLen; uz /= uLen;

    // 4. Project unit sphere horizon point (ux, uy, uz) to screen pixels
    const hx_clip = matrix[0] * ux + matrix[4] * uy + matrix[8] * uz + matrix[12];
    const hy_clip = matrix[1] * ux + matrix[5] * uy + matrix[9] * uz + matrix[13];
    const hw_clip = matrix[3] * ux + matrix[7] * uy + matrix[11] * uz + matrix[15];

    const hx = (hx_clip / hw_clip * 0.5 + 0.5) * w;
    const hy = (0.5 - hy_clip / hw_clip * 0.5) * h;

    const r = Math.hypot(hx - cx, hy - cy);
    return { cx, cy, r };
}

function updateAtmosphereHalo(matrix) {
    if (stateManager.activeView !== '3d' || !haloCanvas || !haloCtx || !matrix) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round((haloCanvas.clientWidth || window.innerWidth) * dpr);
    const h = Math.round((haloCanvas.clientHeight || window.innerHeight) * dpr);

    if (haloCanvas.width !== w || haloCanvas.height !== h) {
        haloCanvas.width = w;
        haloCanvas.height = h;
    }

    const circle = getGlobeScreenCircle(matrix, w, h);
    if (!circle || isNaN(circle.r) || circle.r < 10) {
        haloCtx.clearRect(0, 0, w, h);
        return;
    }

    haloCtx.clearRect(0, 0, w, h);

    const cx = circle.cx;
    const cy = circle.cy;
    const r = circle.r;

    // 🌟 Thicker, multi-layered atmospheric rim glow drawn BEHIND the planet
    const outerR = r * 1.22;
    const grad = haloCtx.createRadialGradient(cx, cy, r * 0.96, cx, cy, outerR);
    grad.addColorStop(0.00, 'rgba(56, 189, 248, 0.0)');
    grad.addColorStop(0.18, 'rgba(224, 242, 254, 0.98)');
    grad.addColorStop(0.35, 'rgba(56, 189, 248, 0.85)');
    grad.addColorStop(0.60, 'rgba(14, 165, 233, 0.45)');
    grad.addColorStop(0.85, 'rgba(2, 132, 199, 0.15)');
    grad.addColorStop(1.00, 'rgba(2, 6, 23, 0.0)');

    haloCtx.fillStyle = grad;
    haloCtx.beginPath();
    haloCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    haloCtx.fill();
}

function initAtmosphereHaloCanvas() {
    if (haloCanvas) return;
    haloCanvas = document.createElement('canvas');
    haloCanvas.id = 'globe-atmosphere-halo';
    haloCanvas.style.position = 'absolute';
    haloCanvas.style.top = '0';
    haloCanvas.style.left = '0';
    haloCanvas.style.width = '100%';
    haloCanvas.style.height = '100%';
    haloCanvas.style.pointerEvents = 'none';
    haloCanvas.style.zIndex = '0';
    haloCanvas.style.display = 'none';

    const mapContainer = map.getContainer();
    if (mapContainer) {
        mapContainer.insertBefore(haloCanvas, mapContainer.firstChild);
    }
    haloCtx = haloCanvas.getContext('2d');
}

function updateModeNavigation(activeMode) {
    const modeLabels = {
        modelViewer: 'Models',
        radar: 'Radar',
        satellite: 'Satellite',
        tropics: 'Tropics'
    };
    const mobileModeSpan = document.querySelector('#btn-mobile-mode-toggle span');
    if (mobileModeSpan) {
        mobileModeSpan.textContent = modeLabels[activeMode] || 'Models';
    }
    document.querySelectorAll('.mode-nav-btn').forEach((button) => {
        button.classList.toggle('active', button.dataset.mode === activeMode);
    });
}

function unloadActiveViewer() {
    destroyRadarMode(map);
    hideStormVolume();
    destroyCityOverlay();
    hidePolarMap();
    clearPolarTextures();
    purgeAllAppMemory(customShaderLayer);

    if (map.getLayer('weather-gpu-shader')) {
        map.removeLayer('weather-gpu-shader');
    }
    if (weatherMap && weatherMapReady && weatherMap.getLayer('weather-gpu-shader')) {
        weatherMap.removeLayer('weather-gpu-shader');
    }
    if (!isEnsembleRangeModel()) {
        destroyEnsembleMaps();
    }
    if (map.getLayer('radar-gpu-shader')) {
        map.removeLayer('radar-gpu-shader');
    }
}

function showComingSoonScreen(targetMode) {
    const comingSoonScreen = document.getElementById('coming-soon-screen');
    const comingSoonTitle = document.getElementById('coming-soon-title');
    const mapContainer = document.getElementById('map');
    const globeContainer = document.getElementById('globe-container');

    if (comingSoonTitle) {
        comingSoonTitle.textContent = targetMode === 'satellite' ? 'Satellite' : 'Tropics';
    }
    if (mapContainer) mapContainer.style.display = 'none';
    if (globeContainer) globeContainer.style.display = 'none';
    if (comingSoonScreen) comingSoonScreen.style.display = 'flex';
}

function hideComingSoonScreen() {
    const comingSoonScreen = document.getElementById('coming-soon-screen');
    const mapContainer = document.getElementById('map');
    if (comingSoonScreen) comingSoonScreen.style.display = 'none';
    if (mapContainer) mapContainer.style.display = 'block';
}

let currentStyleBaseColors = { land: '#ededed', water: '#f5fdff', borders: {}, borderMinZooms: {} };
let currentStyleLineDefaults = {};

function cloneStyleValue(val) {
    if (val === undefined || val === null || typeof val !== 'object') return val;
    return JSON.parse(JSON.stringify(val));
}

function cssColorToHex(colorStr, fallback = '#000000') {
    if (!colorStr || typeof colorStr !== 'string') return fallback;
    const trimmed = colorStr.trim();
    if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
        return '#' + trimmed.slice(1).split('').map(c => c + c).join('').toLowerCase();
    }
    const match = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (match) {
        const toHex = (n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
        return `#${toHex(match[1])}${toHex(match[2])}${toHex(match[3])}`;
    }
    return fallback;
}

function isTransparentCssColor(val) {
    return typeof val === 'string' && /rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)/i.test(val.trim());
}

function extractColorFromStyleValue(val, fallback = null) {
    if (typeof val === 'string') {
        if (isTransparentCssColor(val)) return fallback;
        return cssColorToHex(val, fallback || '#000000');
    }
    if (val && typeof val === 'object') {
        if (Array.isArray(val.stops) && val.stops.length > 0) {
            const lastStop = val.stops[val.stops.length - 1];
            if (lastStop && typeof lastStop[1] === 'string' && !isTransparentCssColor(lastStop[1])) {
                return cssColorToHex(lastStop[1], fallback || '#000000');
            }
        }
        if (Array.isArray(val)) {
            for (let i = val.length - 1; i >= 0; i--) {
                if (typeof val[i] === 'string' && /^(#|rgb)/i.test(val[i].trim()) && !isTransparentCssColor(val[i])) {
                    return cssColorToHex(val[i], fallback || '#000000');
                }
            }
        }
    }
    return fallback;
}

function scaleLineWidth(widthDef, multiplier) {
    if (Math.abs(multiplier - 1) < 0.001) {
        return widthDef === undefined ? 1 : cloneStyleValue(widthDef);
    }
    if (widthDef === undefined || widthDef === null) {
        return 1 * multiplier;
    }
    if (typeof widthDef === 'number') {
        return widthDef * multiplier;
    }
    if (Array.isArray(widthDef) && widthDef[0] === 'interpolate') {
        return widthDef.map((item, idx) => (idx >= 4 && idx % 2 === 0 && typeof item === 'number')
            ? item * multiplier
            : cloneStyleValue(item));
    }
    if (widthDef && typeof widthDef === 'object' && Array.isArray(widthDef.stops)) {
        return {
            ...widthDef,
            stops: widthDef.stops.map(([z, w]) => [z, typeof w === 'number' ? w * multiplier : w])
        };
    }
    return widthDef;
}

function getBorderCategoryForLayer(layer) {
    if (!layer || layer.type !== 'line' || !layer.id) return null;
    const id = layer.id;

    if (/rail|transit/i.test(id)) return null;
    if (/county/i.test(id)) return 'county';
    if (/boundary_state|boundary_3/i.test(id)) return 'state';
    if (/country|boundary_2/i.test(id)) return 'national';
    if (/coastline|water_outline/i.test(id)) return 'oceanLand';
    if (/^(road|highway|tunnel|bridge)_/i.test(id)) return 'roads';

    return null;
}

function readMapBaseColors(keepLineGeometry = false) {
    if (!map || !map.getStyle()) return currentStyleBaseColors;

    const style = map.getStyle();
    let land = currentStyleBaseColors.land;
    let water = currentStyleBaseColors.water;

    if (map.getLayer('background')) {
        const bg = map.getPaintProperty('background', 'background-color');
        if (typeof bg === 'string' && !isTransparentCssColor(bg)) land = cssColorToHex(bg, land);
    }
    for (const id of ['water', 'WaterColor', 'ocean_far']) {
        if (map.getLayer(id)) {
            const wc = map.getPaintProperty(id, 'fill-color');
            if (typeof wc === 'string' && !isTransparentCssColor(wc)) {
                water = cssColorToHex(wc, water);
                break;
            }
        }
    }

    if (!keepLineGeometry) {
        currentStyleLineDefaults = {};
    }

    const borderColors = {};
    const borderMinZooms = {};

    for (const layer of (style.layers || [])) {
        const category = getBorderCategoryForLayer(layer);
        if (!category) continue;

        const paintColor = map.getPaintProperty(layer.id, 'line-color');
        const currentColorDef = paintColor !== undefined ? paintColor : layer.paint?.['line-color'];

        if (!keepLineGeometry || !currentStyleLineDefaults[layer.id]) {
            const paintWidth = map.getPaintProperty(layer.id, 'line-width');
            const currentWidthDef = paintWidth !== undefined ? paintWidth : layer.paint?.['line-width'];
            const layoutVis = map.getLayoutProperty(layer.id, 'visibility') || layer.layout?.visibility || 'visible';
            const minzoom = Number.isFinite(layer.minzoom) ? layer.minzoom : 0;
            const maxzoom = Number.isFinite(layer.maxzoom) ? layer.maxzoom : 24;

            currentStyleLineDefaults[layer.id] = {
                category,
                color: cloneStyleValue(currentColorDef),
                isTransparentDefault: isTransparentCssColor(currentColorDef),
                width: currentWidthDef === undefined ? 1 : cloneStyleValue(currentWidthDef),
                visibility: layoutVis,
                minzoom,
                maxzoom
            };
        } else {
            currentStyleLineDefaults[layer.id].color = cloneStyleValue(currentColorDef);
            currentStyleLineDefaults[layer.id].isTransparentDefault = isTransparentCssColor(currentColorDef);
        }

        const defaults = currentStyleLineDefaults[layer.id];
        if (!borderColors[category]) {
            const hex = extractColorFromStyleValue(defaults.color, null);
            if (hex) borderColors[category] = hex;
        }

        if (!defaults.isTransparentDefault) {
            if (category === 'roads') {
                if (!/pier/i.test(layer.id) && defaults.minzoom > 0) {
                    borderMinZooms[category] = borderMinZooms[category] === undefined
                        ? defaults.minzoom
                        : Math.min(borderMinZooms[category], defaults.minzoom);
                }
            } else {
                borderMinZooms[category] = borderMinZooms[category] === undefined
                    ? defaults.minzoom
                    : Math.min(borderMinZooms[category], defaults.minzoom);
            }
        }
    }

    borderColors.all = borderColors.national || borderColors.state || borderColors.oceanLand || '#000000';
    return { land, water, borders: borderColors, borderMinZooms };
}

export function applyBasemapOverrides() {
    if (!map || !map.getStyle()) return;

    const overrides = stateManager.basemapOverrides || {};

    if (stateManager.activeBasemapPreset !== 'satellite') {
        const targetLand = overrides.landColor || currentStyleBaseColors.land;
        const targetWater = overrides.waterColor || currentStyleBaseColors.water;

        if (map.getLayer('background')) {
            map.setPaintProperty('background', 'background-color', targetLand);
        }
        ['water', 'WaterColor', 'ocean_far'].forEach((id) => {
            if (map.getLayer(id)) {
                map.setPaintProperty(id, 'fill-color', targetWater);
            }
        });
    }

    const borders = overrides.borders;
    if (borders) {
        const allOverride = borders.all || { visible: true, thickness: 1, color: null };
        const allThickness = Number.isFinite(allOverride.thickness) ? allOverride.thickness : 1;
        const baseMinZooms = currentStyleBaseColors.borderMinZooms || {};

        for (const [layerId, defaults] of Object.entries(currentStyleLineDefaults)) {
            if (!map.getLayer(layerId)) continue;

            const catOverride = borders[defaults.category] || { visible: true, thickness: 1, color: null, minZoom: null };
            const shouldShow = catOverride.visible !== false;
            map.setLayoutProperty(layerId, 'visibility', shouldShow ? defaults.visibility : 'none');

            const catThickness = Number.isFinite(catOverride.thickness) ? catOverride.thickness : 1;
            map.setPaintProperty(layerId, 'line-width', scaleLineWidth(defaults.width, allThickness * catThickness));

            if (catOverride.minZoom !== null && catOverride.minZoom !== undefined && Number.isFinite(catOverride.minZoom)) {
                let targetMin;
                if (defaults.category === 'roads') {
                    const baseMin = Number.isFinite(baseMinZooms.roads) ? baseMinZooms.roads : 0;
                    const delta = catOverride.minZoom - baseMin;
                    const shifted = (defaults.minzoom === 0 && delta > 0) ? catOverride.minZoom : (defaults.minzoom + delta);
                    targetMin = Math.max(0, Math.min(defaults.maxzoom, shifted));
                } else {
                    targetMin = Math.max(0, Math.min(defaults.maxzoom, catOverride.minZoom));
                }
                map.setLayerZoomRange(layerId, targetMin, defaults.maxzoom);
            } else {
                map.setLayerZoomRange(layerId, defaults.minzoom, defaults.maxzoom);
            }

            if (!defaults.isTransparentDefault) {
                const targetColor = catOverride.color || allOverride.color || cloneStyleValue(defaults.color);
                if (targetColor !== undefined) {
                    map.setPaintProperty(layerId, 'line-color', targetColor);
                }
            }
        }
    }
    try {
            refreshCityOverlayStyles();
            updateCityPositions();
        } catch (e) {}
    syncBasemapColorInputs(currentStyleBaseColors);
}

/**
 * 🌟 DYNAMIC BASEMAP STYLE SWITCHER
 */
export function updateBasemapStyle(styleUrl, force = false) {
    if (!force && stateManager.activeBasemapPreset && stateManager.activeBasemapPreset !== 'default') return;
    if (!map || !styleUrl || stateManager.currentMapStyle === styleUrl) return;

    console.log(`[Map] Switching basemap style to: ${styleUrl}`);
    stateManager.currentMapStyle = styleUrl;

    let loaded = false;
    const onStyleReady = () => {
        if (loaded) return;
        loaded = true;
        console.log("✅ New basemap style loaded. Re-attaching weather layers...");

        if (typeof map.setProjection === 'function') {
            map.setProjection({ type: stateManager.activeView === '3d' ? 'globe' : 'mercator' });
        }

        if (stateManager.activeMode === 'radar') {
            if (!stateManager.activeBasemapPreset || stateManager.activeBasemapPreset === 'default') {
                applyRadarTheme(stateManager.currentTheme);
            }
            setBasemapLabelsVisibility(map, true);
            initRadarMode(map);
        } else {
            setBasemapLabelsVisibility(map, false);
            try { initLayer(); } catch (e) {}
            try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
            try { initCityOverlay(map); } catch (e) {}

            if (stateManager.currentStepIndex !== undefined) {
                renderFrame(stateManager.currentStepIndex);
            }
        }
    };

    map.once('style.load', onStyleReady);
    setTimeout(onStyleReady, 2000); // Fail-safe
    map.setStyle(styleUrl);
}

/**
 * 🌟 ZERO-RELOAD RADAR THEME SWITCHER
 */
function applyRadarTheme(theme) {
    if (!map || !map.isStyleLoaded()) return;
    const isDark = (theme === 'dark');

    if (map.getLayer('background')) {
        map.setPaintProperty('background', 'background-color', isDark ? 'rgb(59, 51, 59)' : '#EDEDED');
    }

    const waterColor = isDark ? 'rgba(2, 20, 37, 1)' : '#F5FDFF';
    if (map.getLayer('ocean_far')) {
        map.setPaintProperty('ocean_far', 'fill-color', waterColor);
    }
    if (map.getLayer('water')) {
        map.setPaintProperty('water', 'fill-color', waterColor);
    }

    const outlineColor = isDark ? '#ffffff' : '#000000';
    const outlineLayers = [
        'coastline_far',
        'water_outline',
        'boundary_county',
        'boundary_state',
        'boundary_country_z0-4',
        'boundary_country_z5-'
    ];
    outlineLayers.forEach(id => {
        if (map.getLayer(id)) {
            map.setPaintProperty(id, 'line-color', outlineColor);
        }
    });

    const fillLayers = ['landuse_residential', 'landcover_wood', 'landcover_ice_shelf', 'landcover_glacier', 'building', 'aeroway-area', 'road_area_pier'];
    fillLayers.forEach(id => {
        if (map.getLayer(id)) {
            map.setPaintProperty(id, 'fill-opacity', isDark ? 0.4 : 0);
        }
    });
    if (map.getLayer('landuse_park')) {
        map.setPaintProperty('landuse_park', 'fill-color', isDark ? 'rgb(32,32,32)' : '#EDEDED');
    }

    const streetColor = isDark ? '#181818' : '#ffffff';
    const streetCasing = isDark ? 'rgba(60, 60, 60, 0.8)' : 'rgba(0, 0, 0, 0.25)';

    ['highway_motorway_inner', 'highway_major_inner', 'highway_major_subtle', 'highway_motorway_subtle'].forEach(id => {
        if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', streetColor);
    });
    ['highway_motorway_casing', 'highway_major_casing'].forEach(id => {
        if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', streetCasing);
    });
    if (map.getLayer('highway_minor')) {
        map.setPaintProperty('highway_minor', 'line-color', isDark ? '#181818' : 'rgba(255, 255, 255, 0.8)');
    }

    const labelColor = isDark ? '#ffffff' : '#000000';
    const haloColor = isDark ? '#000000' : '#ffffff';
    const labelLayers = [
        'place_other', 'place_suburb', 'place_village', 'place_town',
        'place_city', 'place_city_large', 'place_state', 'place_country_other',
        'place_country_minor', 'place_country_major'
    ];
    labelLayers.forEach(id => {
        if (map.getLayer(id)) {
            map.setPaintProperty(id, 'text-color', labelColor);
            map.setPaintProperty(id, 'text-halo-color', haloColor);
        }
    });

    currentStyleBaseColors = readMapBaseColors(true);
    applyBasemapOverrides();
}

/**
 * 🌟 NATIVE PROJECTION / VIEW SWITCHER
 */
export function applyView(targetView) {
    stateManager.activeView = targetView;
    stateManager.globeFoldRange = null;
    stateManager.globeFoldTransition = null;

    document.body.classList.toggle('globe-view', targetView === '3d');
    if (!haloCanvas) initAtmosphereHaloCanvas();
    if (haloCanvas) {
        haloCanvas.style.display = targetView === '3d' ? 'block' : 'none';
        haloCanvas.style.opacity = '1';
        if (targetView !== '3d' && haloCtx) {
            haloCtx.clearRect(0, 0, haloCanvas.width, haloCanvas.height);
        }
    }

    if (targetView === '2d' || targetView === '3d') {
        hidePolarMap();
        clearPolarTextures();

        const globeDiv = document.getElementById('globe-container');
        if (globeDiv) globeDiv.style.display = 'none';

        const mapDiv = document.getElementById('map');
        if (mapDiv) mapDiv.style.display = 'block';

        if (map) {
            if (typeof map.setProjection === 'function') {
                map.setProjection({ type: targetView === '3d' ? 'globe' : 'mercator' });
            }
            map.resize();
            if (basemapMap) basemapMap.resize();
        }

        if (stateManager.activeFrameState && customShaderLayer) {
            customShaderLayer.updateFrame(stateManager.activeFrameState);
            try { updateCityCallouts(map, stateManager.activeFrameState, stateManager.manifest); } catch (e) {}
            if (stateManager.globalSteps && stateManager.globalSteps[stateManager.currentStepIndex]) {
                try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
                updateVectorContours(stateManager.globalSteps[stateManager.currentStepIndex].step);
            }
        }
    } else if (targetView === 'polar') {
        const mapDiv = document.getElementById('map');
        if (mapDiv) mapDiv.style.display = 'none';

        const globeDiv = document.getElementById('globe-container');
        if (globeDiv) globeDiv.style.display = 'none';

        if (!polarMapLoaded) {
            try {
                initPolarMap();
                polarMapLoaded = true;
            } catch (err) {}
        }

        showPolarMap();
        flushVectorContours();
        setPolarContourFeatures(getActiveContourFeatures());

        if (stateManager.activeFrameState) {
            updatePolarFrame(stateManager.activeFrameState);
        }
    }
}

/**
 * 🌟 CURSOR-CENTERED KEYBOARD ZOOM HANDLER
 */
export function handleKeyboardZoom(direction, x, y) {
    const activeView = stateManager.activeView || '2d';

    if ((activeView === '2d' || activeView === '3d') && map) {
        const targetLngLat = map.unproject([x, y]);
        const deltaZoom = direction > 0 ? 0.65 : -0.65;
        map.easeTo({
            zoom: map.getZoom() + deltaZoom,
            around: targetLngLat,
            duration: 150
        });
    } else if (activeView === 'polar' && polarMapLoaded) {
        if (typeof zoomPolarAtPoint === 'function') {
            zoomPolarAtPoint(direction, x, y);
        }
    }
}

/**
 * 🌟 DYNAMIC THEME APPLIER
 */
export async function applyTheme(theme) {
    document.body.classList.toggle('light-mode', theme === 'light');
    updateSliderTrackAndBounds();
    syncBasemapEditorTheme(theme);

    if (stateManager.activeMode === 'radar') {
        applyRadarTheme(theme);
        updateLegendOverlay();
        return;
    }

    try {
        let paramConfig = stateManager.paramConfig;

        if (!paramConfig) {
            const resp = await fetch('./config/models.json');
            if (resp.ok) {
                const data = await resp.json();
                const params = data?.parameters || {};
                paramConfig = params[stateManager.activeParam] ||
                    Object.values(params).find(p => p.id === stateManager.activeParam || p.name === stateManager.activeParam) ||
                    params['2t'];
            }
        }

        if (paramConfig) {
            const targetStyle = theme === 'dark'
                ? (paramConfig.map_style_dark || './config/style_dark.json')
                : (paramConfig.map_style_light || './config/map_style_light.json');

            if (targetStyle) {
                updateBasemapStyle(targetStyle);
            }
        }
    } catch (err) {
        console.warn("Could not resolve theme basemap URL:", err);
    }

    const paramId = stateManager.paramConfig?.id || stateManager.activeParam;
    const paletteFunc = (theme === 'dark') ? getDarkPalette : getLightPalette;
    const newPalette = paletteFunc(paramId, stateManager.manifest);

    if (customShaderLayer && typeof customShaderLayer.updatePalette === 'function') {
        customShaderLayer.updatePalette(newPalette);
    }
    if (polarMapLoaded) {
        try { updatePolarPalette(newPalette); } catch (e) {}
    }
    updateLegendOverlay();
}

export function initLayer(shaderType = null) {
    if (map.getLayer('weather-gpu-shader')) {
        map.removeLayer('weather-gpu-shader');
    }
    if (weatherMap && weatherMapReady && weatherMap.getLayer('weather-gpu-shader')) {
        weatherMap.removeLayer('weather-gpu-shader');
    }
    if (customShaderLayer) {
        customShaderLayer.clearTextures();
        customShaderLayer = null;
    }

    const chosenShader = shaderType || stateManager.activeShader || 'scalar';

    if (isEnsembleRangeModel()) {
        initAtmosphereHaloCanvas();
        customShaderLayer = createEnsembleShaderLayer(weatherMap);
        customShaderLayer.gridOnly = true; // never draw a full-screen copy on the hidden map
    } else {
        destroyEnsembleMaps();
    }
    if (isEnsembleRangeModel()) {
        // Handled above
    } else if (stateManager.manifest?.grid || ['hrrr', 'rrfs', 'rrfs_na', 'rgem', 'hrdps'].includes(stateManager.activeModel)) {
        customShaderLayer = createHrrrShaderLayer(map);
    } else if (chosenShader === 'precipType') {
        customShaderLayer = createPrecipTypeShaderLayer(map);
    } else if (chosenShader === 'precip') {
        customShaderLayer = createPrecipShaderLayer(map);
    } else {
        customShaderLayer = createScalarShaderLayer(map);
    }
    setShaderLayerReference(customShaderLayer);
    
    const paletteFunc = (stateManager.currentTheme === 'dark') ? getDarkPalette : getLightPalette;
    if (customShaderLayer && typeof customShaderLayer.updatePalette === 'function') {
        customShaderLayer.updatePalette(paletteFunc(stateManager.activeParam, stateManager.manifest));
    }

    for (const chunkIdx in stateManager.loadedChunkBitmaps) {
        const bitmap = stateManager.loadedChunkBitmaps[chunkIdx];
        if (bitmap && customShaderLayer) {
            customShaderLayer.preloadChunkTexture(chunkIdx, bitmap);
        }
    }

    let firstContentLayerId = null;
    const layers = map.getStyle().layers || [];
    const satIndex = layers.findIndex(layer => layer.id === 'satellite');
    if (satIndex !== -1) {
        firstContentLayerId = layers[satIndex + 1]?.id || null;
    } else if (stateManager.activeBasemapPreset === 'street') {
        const runwayIdx = layers.findIndex(layer => layer.id === 'aeroway_runway');
        firstContentLayerId = runwayIdx !== -1 ? layers[runwayIdx].id : null;
    } else {
        for (const layer of layers) {
            if (layer.id !== 'background') {
                firstContentLayerId = layer.id;
                break;
            }
        }
    }

    const originalRender = customShaderLayer.render.bind(customShaderLayer);
    customShaderLayer.render = (gl, matrixOrArgs) => {
        originalRender(gl, matrixOrArgs);
        if (stateManager.activeView === '3d') {
            const isV5 = Boolean(matrixOrArgs && (matrixOrArgs.defaultProjectionData || matrixOrArgs.shaderData));
            const projData = isV5 ? matrixOrArgs.defaultProjectionData : null;
            const matrix = isV5 
                ? (matrixOrArgs.modelViewProjectionMatrix || projData?.mainMatrix) 
                : matrixOrArgs;
            lastGlobeMatrix = matrix;
            updateAtmosphereHalo(matrix);
        }
    };

    if (isEnsembleRangeModel()) {
        // Weather lives on its own hidden map; the live map stays a clean basemap
        addEnsembleLayerToWeatherMap(customShaderLayer);
    } else if (!map.getLayer('weather-gpu-shader')) {
        map.addLayer(customShaderLayer, firstContentLayerId);
    }

    applyBasemapOverrides();
    // 🌟 Sync Basemap Editor label checkboxes & color pickers for the new parameter
    syncBasemapColorInputs(currentStyleBaseColors);
    applyHighlightLayers(map);
    updateLegendOverlay();
}

export function getShaderLayer() {
    return customShaderLayer;
}

export async function renderFrame(globalIdx) {
    syncEnsembleGrid();
    if (!stateManager.manifest || !stateManager.globalSteps || stateManager.globalSteps.length === 0) return;
    
    const renderId = ++activeRenderId;
    const frameInfo = stateManager.globalSteps[globalIdx];
    if (!frameInfo) return;

    const chunkIdx = frameInfo.chunkIndex;
    const frameIdx = frameInfo.frameIndex !== undefined ? frameInfo.frameIndex : (frameInfo.col || 0);

    if (!stateManager.loadedChunkBitmaps[chunkIdx]) {
        try {
            const bitmap = await loadChunkBitmap(chunkIdx, stateManager.loadGeneration);
            if (renderId !== activeRenderId) return;

            if (customShaderLayer) {
                customShaderLayer.preloadChunkTexture(chunkIdx, bitmap);
            }
            updateSliderTrackAndBounds();
        } catch (err) {
            return;
        }
    } else if (customShaderLayer && !customShaderLayer.chunkTextures[`${chunkIdx}_${frameIdx}`]) {
        customShaderLayer.preloadChunkTexture(chunkIdx, stateManager.loadedChunkBitmaps[chunkIdx]);
    }

    if (renderId !== activeRenderId) return;

    const chunkVolume = stateManager.loadedChunkBitmaps[chunkIdx];
    const currentFrameImg = (chunkVolume && chunkVolume.frames && chunkVolume.frames[frameIdx])
        ? chunkVolume.frames[frameIdx]
        : chunkVolume;

    stateManager.activeFrameState = {
        chunkIndex: chunkIdx,
        frameIndex: frameIdx,
        col: 0,
        row: 0,
        chunkImg: currentFrameImg,
        uvOffset: [0.0, 0.0],
        uvScale: [1.0, 1.0]
    };
    
    const activeView = stateManager.activeView || '2d';

    if (activeView === '2d' || activeView === '3d' || activeView === 'polar') {
        // 🌟 Load and update vector contours for ALL models (including AIFS-ENS)
        try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
        await updateVectorContours(frameInfo.step);

        if (renderId !== activeRenderId) return;

        if (activeView === 'polar') {
            flushVectorContours();
            setPolarContourFeatures(getActiveContourFeatures());
        // Skip heavy city text overlay in ensemble mode for speed
        } else if (!isEnsembleRangeModel()) {
            try {
                updateCityCallouts(map, stateManager.activeFrameState, stateManager.manifest);
            } catch (e) {}
        }

        if (customShaderLayer) {
            customShaderLayer.updateFrame(stateManager.activeFrameState);
        }
        if (activeView === 'polar' && polarMapLoaded) {
            updatePolarFrame(stateManager.activeFrameState);
        }
    }

    // 🌟 ANIMATE ALL 10 MEMBERS SIMULTANEOUSLY DURING SCRUBBING
    if (isDrawingEnsemble) {
        renderAllEnsembleMembers();
    }
    updateLegendOverlay();
    try { refreshCrossSection(); } catch (e) {}
}

export async function preloadRemainingChunks(currentGen) {
    if (!stateManager.manifest || !stateManager.manifest.chunks) return;
    const totalChunks = stateManager.manifest.chunks.length;

    for (let i = 1; i < totalChunks; i++) {
        if (currentGen !== stateManager.loadGeneration) break;

        if (!stateManager.loadedChunkBitmaps[i] && !stateManager.chunkPixelData[i]) {
            try {
                await new Promise(r => setTimeout(r, 50));
                if (currentGen !== stateManager.loadGeneration) break;

                const bitmap = await loadChunkBitmap(i, currentGen);
                if (currentGen === stateManager.loadGeneration) {
                    if (customShaderLayer) {
                        customShaderLayer.preloadChunkTexture(i, bitmap);
                    }
                }
                updateSliderTrackAndBounds();
            } catch (err) {
                if (err.name === 'AbortError') break;
                if (err.message !== "Load cancelled") {
                    console.warn(`Preload chunk ${i} skipped:`, err);
                }
                continue;
            }
        }
    }
}

async function loadInitialModelData() {
    const thisGen = stateManager.loadGeneration;
    try {
        const preferences = getViewerPreferences();

        if (isFirstLoad) {
            stateManager.activeModel = 'ecmwf';
            stateManager.activeParam = '2t';
            isFirstLoad = false;

            try {
                const resp = await fetch('./config/models.json');
                if (resp.ok) {
                    const data = await resp.json();
                    stateManager.paramConfig = data.parameters['2t'];
                    stateManager.activeShader = stateManager.paramConfig.shader || 'precip';
                }
            } catch(e) {}

            const paramBtn = document.getElementById('btn-param-menu');
            if (paramBtn) {
                const pSpan = paramBtn.querySelector('span');
                if (pSpan) pSpan.textContent = '2m Temperature';
            }
            const modelBtn = document.getElementById('btn-model-menu');
            if (modelBtn) {
                const mSpan = modelBtn.querySelector('span');
                if (mSpan) mSpan.textContent = 'ECMWF-IFS';
            }
        } else {
            if (preferences.model) stateManager.activeModel = preferences.model;
            if (preferences.param) stateManager.activeParam = preferences.param;
        }

        await fetchManifest(null, stateManager.activeModel, stateManager.activeParam);
        initLayer();
        try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
        syncModelRunDropdown();

        if (stateManager.manifest && stateManager.manifest.chunks) {
            const bitmap0 = await loadChunkBitmap(0, thisGen);
            if (customShaderLayer && thisGen === stateManager.loadGeneration) {
                customShaderLayer.preloadChunkTexture(0, bitmap0);
            }

            syncTimelineWithManifest();
            const savedStep = Number.isInteger(preferences?.modelStep)
                ? Math.min(preferences.modelStep, stateManager.globalSteps.length - 1)
                : 0;
            setStepIndex(Math.max(0, savedStep));
            await renderFrame(Math.max(0, savedStep));
            hideToast();

            preloadRemainingChunks(thisGen).then(() => {
                if (thisGen === stateManager.loadGeneration) {
                    preloadAllContours(thisGen);
                }
            });
        }
    } catch (err) {
        if (err.message !== "Load cancelled") {
            showToast('❌ ' + err.message);
        }
    }
}

export async function switchAppMode(targetMode) {
    stateManager.activeMode = targetMode;
    console.log(`[App] Switching app mode to: ${targetMode}`);
    document.body.classList.toggle('radar-mode', targetMode === 'radar');

    syncEnsembleGrid();

    updateModeNavigation(targetMode);
    unloadActiveViewer();

    const radarTools = document.getElementById('radar-tools-container');
    const timeline = document.getElementById('timeline-container');
    if (radarTools) {
        radarTools.style.display = (targetMode === 'radar') ? 'flex' : 'none';
    }
    if (timeline) timeline.style.display = 'flex';

    const modelBtn = document.getElementById('btn-model-menu');
    const paramBtn = document.getElementById('btn-param-menu');
    const modelBar = document.getElementById('model-category-bar');
    const paramBar = document.getElementById('param-category-bar');

    if (modelBar) modelBar.style.display = 'none';
    if (paramBar) paramBar.style.display = 'none';
    if (modelBtn) modelBtn.classList.remove('active', 'open');
    if (paramBtn) paramBtn.classList.remove('active', 'open');

    const desktopCats = document.getElementById('desktop-param-categories');
    if (desktopCats) {
        desktopCats.style.display = (targetMode === 'modelViewer') ? 'flex' : 'none';
    }

    if (targetMode === 'satellite' || targetMode === 'tropics') {
        if (timeline) timeline.style.display = 'none';
        if (radarTools) radarTools.style.display = 'none';
        if (modelBtn) modelBtn.style.display = 'none';
        if (paramBtn) paramBtn.style.display = 'none';
        showComingSoonScreen(targetMode);
        updateLegendOverlay();
        return;
    }

    if (modelBtn) modelBtn.style.display = '';
    if (paramBtn) {
        paramBtn.style.display = (targetMode === 'modelViewer') ? 'none' : '';
    }
    hideComingSoonScreen();

    if (targetMode === 'radar') {
        showToast("Loading Real-Time Radar...");
        if (modelBtn) modelBtn.querySelector('span').textContent = 'NEXRAD Composite';
        if (paramBtn) paramBtn.querySelector('span').textContent = 'Base Reflectivity (dBZ)';
        
        destroyCityOverlay();

        if (stateManager.currentMapStyle !== './config/style_radar.json') {
            stateManager.currentMapStyle = './config/style_radar.json';
            
            let loaded = false;
            const onReady = async () => {
                if (loaded) return;
                loaded = true;
                applyRadarTheme(stateManager.currentTheme);
                setBasemapLabelsVisibility(map, true);
                await initRadarMode(map);
                hideToast();
                updateLegendOverlay();
            };

            map.once('style.load', onReady);
            setTimeout(onReady, 2000);
            map.setStyle('./config/style_radar.json');
        } else {
            applyRadarTheme(stateManager.currentTheme);
            setBasemapLabelsVisibility(map, true);
            await initRadarMode(map);
            hideToast();
            updateLegendOverlay();
        }

    } else if (targetMode === 'modelViewer') {
        showToast("Loading Global Models...");
        
        if (modelBtn) {
            const mSpan = modelBtn.querySelector('span');
            if (mSpan) {
                if (stateManager.activeModel === 'hrrr') mSpan.textContent = 'HRRR';
                else if (stateManager.activeModel === 'rrfs') mSpan.textContent = 'RRFS';
                else if (stateManager.activeModel === 'aifs') mSpan.textContent = 'EC-AIFS';
                else if (isEnsembleRangeModel()) mSpan.textContent = 'AIFS-ENS';
                else mSpan.textContent = 'ECMWF-IFS';
            }
        }
        if (paramBtn) paramBtn.querySelector('span').textContent = stateManager.paramConfig?.name || '2m Temperature';

        setBasemapLabelsVisibility(map, false);
        if (map && map.getZoom() > 6) {
            map.easeTo({
                center: [-96.5, 38.5],
                zoom: (typeof window !== 'undefined' && window.innerWidth < 768) ? 3.2 : 3.8,
                duration: 600
            });
        }

        const targetStyle = stateManager.activeBasemapPreset === 'satellite'
            ? './config/map_style_satellite.json'
            : stateManager.activeBasemapPreset === 'street'
                ? './config/map_style_street.json'
                : (stateManager.currentTheme === 'dark'
                    ? (stateManager.paramConfig?.map_style_dark || './config/style_dark.json')
                    : (stateManager.paramConfig?.map_style_light || './config/map_style_light.json'));

        if (stateManager.currentMapStyle !== targetStyle) {
            stateManager.currentMapStyle = targetStyle;
            
            let loaded = false;
            const onReady = async () => {
                if (loaded) return;
                loaded = true;

                if (typeof map.setProjection === 'function') {
                    map.setProjection({ type: stateManager.activeView === '3d' ? 'globe' : 'mercator' });
                }

                try { initCityOverlay(map); } catch (e) {}
                try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
                await loadInitialModelData();
                hideToast();
            };

            map.once('style.load', onReady);
            setTimeout(onReady, 2000);
            map.setStyle(targetStyle);
        } else {
            if (typeof map.setProjection === 'function') {
                map.setProjection({ type: stateManager.activeView === '3d' ? 'globe' : 'mercator' });
            }

            try { initCityOverlay(map); } catch (e) {}
            try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (e) {}
            await loadInitialModelData();
            currentStyleBaseColors = readMapBaseColors(true);
            applyBasemapOverrides();
            hideToast();
        }
    }
}

initHubTransition((selectedMode) => {
    switchAppMode(selectedMode);
});

const mobileModeBtn = document.getElementById('btn-mobile-mode-toggle');
const modeNavEl = document.querySelector('.mode-nav');

if (mobileModeBtn && modeNavEl) {
    mobileModeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = modeNavEl.classList.toggle('mobile-open');
        mobileModeBtn.classList.toggle('open', isOpen);
        mobileModeBtn.setAttribute('aria-expanded', String(isOpen));
    });

    document.addEventListener('click', (e) => {
        if (!modeNavEl.contains(e.target) && !mobileModeBtn.contains(e.target)) {
            modeNavEl.classList.remove('mobile-open');
            mobileModeBtn.classList.remove('open');
            mobileModeBtn.setAttribute('aria-expanded', 'false');
        }
    });
}

document.querySelectorAll('.mode-nav-btn').forEach((button) => {
    button.addEventListener('click', () => {
        if (modeNavEl && mobileModeBtn) {
            modeNavEl.classList.remove('mobile-open');
            mobileModeBtn.classList.remove('open');
            mobileModeBtn.setAttribute('aria-expanded', 'false');
        }
        switchAppMode(button.dataset.mode);
    });
});

initQuickSearch();

initViewerUI(
    (stepIndex) => {
        if (renderDebounceId) cancelAnimationFrame(renderDebounceId);
        renderDebounceId = requestAnimationFrame(() => renderFrame(stepIndex));
    },
    (newTheme) => { applyTheme(newTheme); },
    (newView) => { applyView(newView); },
    (direction, x, y) => { handleKeyboardZoom(direction, x, y); },
    map,
    () => {
        if (!isEnsembleRangeModel()) {
            updateCityCallouts(map, stateManager.activeFrameState, stateManager.manifest);
        }
        updateRadarUnitLabels();
        updateLegendOverlay();
        const currentStep = stateManager.globalSteps[stateManager.currentStepIndex]?.step;
        if (currentStep !== undefined) updateVectorContours(currentStep);
        const location = popup.getLngLat();
        if (popup.isOpen() && location && stateManager.activeFrameState && stateManager.activeMode !== 'radar') {
            const value = sampleBilinearValue(location.lng, location.lat, stateManager.activeFrameState, stateManager.manifest);
            const formattedText = formatParameterValue(value, stateManager.manifest);
            const paramName = stateManager.manifest?.name || stateManager.manifest?.parameter || 'Value';
            popup.setHTML(`<div class="temp-f">${formattedText}</div><div class="temp-c">${paramName}</div>`);
        }
    }
);

setBasemapPresetCallback(async (presetId) => {
    if (customShaderLayer && typeof customShaderLayer.updatePalette === 'function') {
        customShaderLayer.updatePalette(stateManager.paramConfig?.id || stateManager.activeParam);
    }

    if (presetId === 'satellite') {
        updateBasemapStyle('./config/map_style_satellite.json', true);
    } else if (presetId === 'street') {
        updateBasemapStyle('./config/map_style_street.json', true);
    } else if (presetId === 'default') {
        if (stateManager.activeMode === 'radar') {
            if (stateManager.currentMapStyle !== './config/style_radar.json') {
                updateBasemapStyle('./config/style_radar.json', true);
            } else {
                applyRadarTheme(stateManager.currentTheme);
            }
        } else {
            await applyTheme(stateManager.currentTheme || 'dark');
            applyBasemapOverrides();
        }
    }
});

setBasemapEditorChangeCallback(() => {
    applyBasemapOverrides();
});

map.on('error', (e) => {
    console.warn("MapLibre Basemap load warning:", e);
});

map.on('load', async () => {
    stateManager.currentMapStyle = './config/map_style_light.json';
    setBasemapLabelsVisibility(map, false);
    currentStyleBaseColors = readMapBaseColors();
    applyBasemapOverrides();
    updateBasemapZoomReadout(map.getZoom());
    initHighlightOverlay(map);
    applyHighlightLayers(map);
    initLegendOverlay(map);
    initDrawOverlay(map);
    initLegendEditor();
    initMovieEditor(map);
    initCrossSectionOverlay(map);

    // Keep Legend synced in Radar mode (Composite/Local, product changes, archive runs & frame scrubbing)
    let radarLegendRaf = null;
    const legendDomObserver = new MutationObserver(() => {
        if (stateManager.activeMode !== 'radar' || radarLegendRaf) return;
        radarLegendRaf = requestAnimationFrame(() => {
            radarLegendRaf = null;
            updateLegendOverlay();
        });
    });
    ['app-clock', 'time-label', 'current-run-label', 'btn-model-menu', 'btn-param-menu'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) legendDomObserver.observe(el, { childList: true, characterData: true, subtree: true });
    });

    initBasemapMap();
    initWeatherMap();
    initAtmosphereHaloCanvas();
    try { initVectorContours(getContourTargetMap(), () => renderAllEnsembleMembers()); } catch (err) {}
    
    // 🌟 Cache basemap layer IDs for single-pass viewport mode
    basemapLayerIds = (map.getStyle().layers || [])
        .map(l => l.id)
        .filter(id => id !== 'weather-gpu-shader' && id !== 'contour-gpu-layer' && id !== 'contour-master-label-layer');
});

map.on('style.load', () => {
    if (stateManager.activeMode !== 'radar') {
        currentStyleBaseColors = readMapBaseColors();
        applyBasemapOverrides();
    }
    applyHighlightLayers(map);
    updateLegendOverlay();
    if (basemapMap && stateManager.currentMapStyle) {
        updateBasemapMapStyle(stateManager.currentMapStyle);
    }
});

map.on('move', () => {
    if (!isDrawingEnsemble) return;
    isBasemapCaptured = false;
    queueEnsembleRender();
});

map.on('zoom', () => {
    updateBasemapZoomReadout(map.getZoom());
});

map.on('render', () => {
    if (!isDrawingEnsemble || isRenderingEnsemble) return;

    if (map.isMoving()) {
        isBasemapCaptured = false;
    }
});

map.on('moveend', () => {
    if (isDrawingEnsemble) {
        updateCachedDimensions();
        queueEnsembleRender();
    }
});

map.on('click', (e) => {
    if (isHighlightPickingActive() || isCrossSectionPickingActive()) return;
    if (stateManager.activeMode === 'radar') return;
    if (!stateManager.manifest || !stateManager.activeFrameState) return;

    const decodedVal = sampleBilinearValue(e.lngLat.lng, e.lngLat.lat, stateManager.activeFrameState, stateManager.manifest);
    const formattedText = formatParameterValue(decodedVal, stateManager.manifest);
    const paramName = stateManager.manifest.name || stateManager.manifest.parameter || 'Value';

    popup.setLngLat(e.lngLat)
         .setHTML(`<div class="temp-f">${formattedText}</div><div class="temp-c">${paramName}</div>`)
         .addTo(map);
});
