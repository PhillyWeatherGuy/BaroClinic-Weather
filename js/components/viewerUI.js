// js/components/viewerUI.js
import { stateManager } from '../core/stateManager.js';
import { getViewerPreferences, saveViewerPreferences } from '../core/viewerPreferences.js';
import { fetchManifest, loadChunkBitmap, purgeAllAppMemory } from '../core/dataLoader.js';
import { preloadRemainingChunks, updateBasemapStyle, initLayer } from '../app.js';
import { updatePolarPalette } from '../layers/polarMap.js';
import { initBasemapEditor } from './basemapEditor.js';

// 🛰️ Radar Imports
import { radarState } from '../core/radarLoader.js';
import { 
    setRadarFrame, 
    toggleRadarPlayback, 
    pauseRadarPlayback 
} from './radarUI.js';
import { RADAR_STATIONS } from '../config/radarStations.js';
import { updateStormVolume } from '../layers/stormVolume3D.js';

let onStepChangeCallback = null;
let onThemeChangeCallback = null;
let onViewChangeCallback = null;
let onZoomKeyCallback = null;
let isPlaying = false;
let playInterval = null;
const PLAYBACK_SPEED_MS = 200;
let shaderLayerRef = null;
let highestPreloadedChunk = 0;
let level2Worker = null;

// 🌟 In-Memory RAM Cache for Level 2 3D Voxel Volumes
const level2VolumeCache = new Map();
let syncDebounceTimer = null;

let cursorX = window.innerWidth / 2;
let cursorY = window.innerHeight / 2;
window.addEventListener('mousemove', (e) => {
    cursorX = e.clientX;
    cursorY = e.clientY;
}, { passive: true });

export function setShaderLayerReference(layer) {
    shaderLayerRef = layer;
}

/**
 * 🌟 Extracts UTC Date (YYYYMMDD) and Time (HHMM) from the active timeline frame
 */
function getActiveFrameDateTime(frameIndex = null) {
    const idx = frameIndex !== null ? frameIndex : (radarState.activeFrameIndex || 0);
    const frame = radarState.frames && radarState.frames[idx];
    if (frame && frame.date) {
        const d = new Date(frame.date);
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mi = String(d.getUTCMinutes()).padStart(2, '0');
        return {
            date: `${yyyy}${mm}${dd}`,
            time: `${hh}${mi}`
        };
    }
    return { date: null, time: null };
}

/**
 * 🌟 Lazy-instantiates the background Level 2 Web Worker
 */
function getLevel2Worker() {
    if (!level2Worker) {
        level2Worker = new Worker('./js/core/level2Worker.js', { type: 'module' });
        level2Worker.onmessage = (e) => {
            const { success, voxelBuffer, tilts, bounds, cacheKey, error } = e.data;
            hideToast();

            if (!success) {
                showToast(`❌ ${error || 'Failed to process 3D volume'}`);
                return;
            }

            if (tilts && tilts.length > 0) {
                stateManager.availableTilts = tilts;
                updateTiltDropdownUI(tilts);
            }

            // Cache voxel buffer in RAM for instant 0ms scrubbing
            if (cacheKey && voxelBuffer) {
                level2VolumeCache.set(cacheKey, voxelBuffer);
            }

            updateStormVolume(voxelBuffer, bounds);
        };
    }
    return level2Worker;
}

/**
 * 🌟 Synchronizes the 3D Storm Volume with the active timeline frame/timestamp
 */
export async function sync3DVolumeWithCurrentFrame(frameIndex = null) {
    if (!stateManager.selectedStormBounds) return;

    const bounds = stateManager.selectedStormBounds;
    const station = stateManager.activeRadarStation || 'KDMX';
    const stMeta = RADAR_STATIONS.find(s => s.id === station || s.id === 'K' + station) || { lat: 39.9469, lon: -74.4111 };

    const { date, time } = getActiveFrameDateTime(frameIndex);
    const cacheKey = `${station}_${date || 'live'}_${time || 'live'}`;

    // 🌟 Instant RAM cache return (0ms latency during scrubbing)
    if (level2VolumeCache.has(cacheKey)) {
        const cachedBuffer = level2VolumeCache.get(cacheKey);
        updateStormVolume(cachedBuffer, bounds);
        return;
    }

    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(async () => {
        let url = `${stateManager.BASE_URL}radar-l2?station=${station}`;
        if (date && time) {
            url += `&date=${date}&time=${time}`;
        }

        showToast(`Fetching Level 2 scan (${station})...`);
        try {
            const resp = await fetch(url);
            if (!resp.ok) throw new Error(`Level 2 scan not found (${resp.status})`);
            const rawBuffer = await resp.arrayBuffer();

            showToast(`Voxelizing 3D storm cell (${station})...`);
            const worker = getLevel2Worker();

            worker.postMessage({
                id: Date.now(),
                cacheKey,
                rawBuffer,
                radarLat: stMeta.lat,
                radarLon: stMeta.lon,
                bounds,
                targetTiltIndex: stateManager.activeTiltIndex || 0,
                station: station
            }, [rawBuffer]);
        } catch (err) {
            console.error("3D storm fetch failed:", err);
            showToast(`❌ ${err.message}`);
        }
    }, 80);
}

/**
 * 🌟 Initializes the Drag-Box Selection Tool for 3D Storm Cells
 */
export function initRadarBoxTool(map) {
    const boxBtn = document.getElementById('btn-box-select');
    const dragBoxEl = document.getElementById('radar-drag-box');
    if (!boxBtn || !map) return;

    let isDrawing = false;
    let startX = 0, startY = 0;

    boxBtn.onclick = (e) => {
        e.stopPropagation();
        stateManager.boxSelectActive = !stateManager.boxSelectActive;

        if (stateManager.boxSelectActive) {
            boxBtn.classList.add('active');
            document.body.classList.add('radar-box-armed');
            map.dragPan.disable();
        } else {
            boxBtn.classList.remove('active');
            document.body.classList.remove('radar-box-armed');
            map.dragPan.enable();
            if (dragBoxEl) dragBoxEl.style.display = 'none';
        }
    };

    const mapContainer = map.getContainer();

    mapContainer.addEventListener('mousedown', (e) => {
        if (!stateManager.boxSelectActive || e.button !== 0) return;
        isDrawing = true;
        const _z = parseFloat(document.documentElement.style.zoom) || 1;
        startX = e.clientX / _z;
        startY = e.clientY / _z;

        if (dragBoxEl) {
            dragBoxEl.style.left = `${startX}px`;
            dragBoxEl.style.top = `${startY}px`;
            dragBoxEl.style.width = '0px';
            dragBoxEl.style.height = '0px';
            dragBoxEl.style.display = 'block';
        }
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDrawing || !dragBoxEl) return;

        const _z = parseFloat(document.documentElement.style.zoom) || 1;
        const currentX = e.clientX / _z;
        const currentY = e.clientY / _z;

        const minX = Math.min(startX, currentX);
        const maxX = Math.max(startX, currentX);
        const minY = Math.min(startY, currentY);
        const maxY = Math.max(startY, currentY);

        dragBoxEl.style.left = `${minX}px`;
        dragBoxEl.style.top = `${minY}px`;
        dragBoxEl.style.width = `${maxX - minX}px`;
        dragBoxEl.style.height = `${maxY - minY}px`;
    });

    window.addEventListener('mouseup', async (e) => {
        if (!isDrawing) return;
        isDrawing = false;

        const _z = parseFloat(document.documentElement.style.zoom) || 1;
        const endX = e.clientX / _z;
        const endY = e.clientY / _z;

        if (dragBoxEl) dragBoxEl.style.display = 'none';

        stateManager.boxSelectActive = false;
        boxBtn.classList.remove('active');
        document.body.classList.remove('radar-box-armed');
        map.dragPan.enable();

        const minX = Math.min(startX, endX);
        const maxX = Math.max(startX, endX);
        const minY = Math.min(startY, endY);
        const maxY = Math.max(startY, endY);

        if (maxX - minX < 15 || maxY - minY < 15) return;

        const rect = mapContainer.getBoundingClientRect();
        const swPoint = [(minX - rect.left / _z), (maxY - rect.top / _z)];
        const nePoint = [(maxX - rect.left / _z), (minY - rect.top / _z)];

        const sw = map.unproject(swPoint);
        const ne = map.unproject(nePoint);

        const bounds = [sw.lng, sw.lat, ne.lng, ne.lat];
        stateManager.selectedStormBounds = bounds;

        const centerLng = (sw.lng + ne.lng) * 0.5;
        const centerLat = (sw.lat + ne.lat) * 0.5;

        let stMeta = RADAR_STATIONS[0];
        let minDist = Infinity;
        for (const st of RADAR_STATIONS) {
            const dist = Math.hypot(st.lon - centerLng, st.lat - centerLat);
            if (dist < minDist) {
                minDist = dist;
                stMeta = st;
            }
        }

        const station = stMeta.id;
        stateManager.activeRadarStation = station;
        saveViewerPreferences({ radarStation: station });

        sync3DVolumeWithCurrentFrame(radarState.activeFrameIndex);
    });
}

/**
 * 🌟 Initializes the Multi-Tilt Dropdown Selector
 */
export function initTiltSelector() {
    const toggleBtn = document.getElementById('btn-tilt-toggle');
    const menu = document.getElementById('tilt-dropdown-menu');
    const label = document.getElementById('current-tilt-label');
    if (!toggleBtn || !menu) return;

    toggleBtn.onclick = (e) => {
        e.stopPropagation();
        const isOpen = menu.style.display === 'flex' || menu.style.display === 'block';
        menu.style.display = isOpen ? 'none' : 'flex';
    };

    document.addEventListener('click', (e) => {
        if (!menu.contains(e.target) && !toggleBtn.contains(e.target)) {
            menu.style.display = 'none';
        }
    });
}

function updateTiltDropdownUI(tilts) {
    const menu = document.getElementById('tilt-dropdown-menu');
    const label = document.getElementById('current-tilt-label');
    if (!menu || !tilts) return;

    menu.innerHTML = '';
    tilts.forEach((t) => {
        const item = document.createElement('button');
        item.className = `run-dropdown-item ${t.index === stateManager.activeTiltIndex ? 'active' : ''}`;
        item.innerHTML = `<span>Tilt ${t.index + 1}: ${t.elevation}°</span><span class="check-icon">✓</span>`;

        item.onclick = (e) => {
            e.stopPropagation();
            menu.querySelectorAll('.run-dropdown-item').forEach(el => el.classList.remove('active'));
            item.classList.add('active');
            if (label) label.textContent = `${t.elevation}°`;
            menu.style.display = 'none';

            stateManager.activeTiltIndex = t.index;
            console.log(`📡 Switched to radar tilt ${t.index + 1} (${t.elevation}°)`);
        };

        menu.appendChild(item);
    });
}

function initKeyboardControls(zoomCallback = null) {
    onZoomKeyCallback = zoomCallback;

    let keyHoldTimeout = null;
    let keyHoldInterval = null;
    let activeKey = null;

    const FAST_SCRUB_INTERVAL_MS = 40;
    const HOLD_DELAY_MS = 250;

    function handleStep(delta) {
        if (stateManager.activeMode === 'radar') {
            pauseRadarPlayback();
            let nextIdx = radarState.activeFrameIndex + delta;
            if (nextIdx < 0) nextIdx = radarState.frames.length - 1;
            if (nextIdx >= radarState.frames.length) nextIdx = 0;
            setRadarFrame(nextIdx);
            if (stateManager.is3DVolumeActive && stateManager.selectedStormBounds) {
                sync3DVolumeWithCurrentFrame(nextIdx);
            }
            return;
        }

        if (isPlaying) pausePlayback();
        stepRelative(delta);
    }

    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
        if (e.target.tagName === 'TEXTAREA') return;

        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
        }

        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            if (activeKey === e.key) return;

            if (keyHoldTimeout) clearTimeout(keyHoldTimeout);
            if (keyHoldInterval) clearInterval(keyHoldInterval);

            activeKey = e.key;
            const delta = (e.key === 'ArrowRight') ? 1 : -1;

            handleStep(delta);

            keyHoldTimeout = setTimeout(() => {
                keyHoldInterval = setInterval(() => {
                    handleStep(delta);
                }, FAST_SCRUB_INTERVAL_MS);
            }, HOLD_DELAY_MS);
        } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
            e.preventDefault();
            if (typeof onZoomKeyCallback === 'function') {
                onZoomKeyCallback(1, cursorX, cursorY);
            }
        } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
            e.preventDefault();
            if (typeof onZoomKeyCallback === 'function') {
                onZoomKeyCallback(-1, cursorX, cursorY);
            }
        } else if (e.key === ' ' || e.code === 'Space') {
            e.preventDefault();
            if (stateManager.activeMode === 'radar') {
                toggleRadarPlayback();
            } else {
                togglePlayback();
            }
        }
    });

    window.addEventListener('keyup', (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            if (activeKey === e.key) {
                activeKey = null;
                if (keyHoldTimeout) clearTimeout(keyHoldTimeout);
                if (keyHoldInterval) clearInterval(keyHoldInterval);
                keyHoldTimeout = null;
                keyHoldInterval = null;
            }
        }
    });

    window.addEventListener('blur', () => {
        activeKey = null;
        if (keyHoldTimeout) clearTimeout(keyHoldTimeout);
        if (keyHoldInterval) clearInterval(keyHoldInterval);
        keyHoldTimeout = null;
        keyHoldInterval = null;
    });
}

export function initViewSelector(viewCallback = null) {
    onViewChangeCallback = viewCallback;

    const toggleBtn = document.getElementById('btn-view-toggle');
    const menu = document.getElementById('view-dropdown-menu');
    const optionBtns = document.querySelectorAll('.view-option-btn');

    if (!menu) return;

    const currentView = stateManager.activeView || '2d';
    optionBtns.forEach(btn => {
        if (btn.getAttribute('data-view') === currentView) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    if (toggleBtn) {
        toggleBtn.onclick = (e) => {
            e.stopPropagation();
            const isVisible = menu.style.display === 'flex' || menu.style.display === 'block';
            menu.style.display = isVisible ? 'none' : 'flex';
        };
    }

    optionBtns.forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            const targetView = btn.getAttribute('data-view');
            if (!targetView) return;

            optionBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            stateManager.activeView = targetView;

            if (window.innerWidth < 1024) {
                menu.style.display = 'none';
            }

            console.log(`🌐 [UI] View changed to: ${targetView}`);

            if (typeof onViewChangeCallback === 'function') {
                onViewChangeCallback(targetView);
            }
        };
    });

    document.addEventListener('click', (e) => {
        if (window.innerWidth < 1024 && menu && toggleBtn) {
            if (!menu.contains(e.target) && !toggleBtn.contains(e.target)) {
                menu.style.display = 'none';
            }
        }
    });
}

export function initThemeToggle() {
    const themeBtn = document.getElementById('btn-theme-toggle');
    if (!themeBtn) return;

    document.body.classList.toggle('light-mode', stateManager.currentTheme === 'light');
    if (stateManager.currentTheme === 'light') {
        themeBtn.classList.add('light-mode');
    } else {
        themeBtn.classList.remove('light-mode');
    }

    themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const newTheme = stateManager.currentTheme === 'light' ? 'dark' : 'light';
        stateManager.currentTheme = newTheme;

        document.body.classList.toggle('light-mode', newTheme === 'light');
        if (newTheme === 'light') {
            themeBtn.classList.add('light-mode');
        } else {
            themeBtn.classList.remove('light-mode');
        }

        console.log(`[UI] Theme switched to: ${newTheme}`);

        if (typeof onThemeChangeCallback === 'function') {
            onThemeChangeCallback(newTheme);
        }
    });
}

function initUnitToggle(onChange) {
    const unitsBtn = document.getElementById('btn-unit-toggle');
    if (!unitsBtn) return;

    const savedUnits = getViewerPreferences().units;
    stateManager.currentUnits = savedUnits === 'metric' ? 'metric' : 'imperial';

    const updateControl = () => {
        const isMetric = stateManager.currentUnits === 'metric';
        const label = `Units: ${isMetric ? 'Metric' : 'Imperial'}`;
        unitsBtn.classList.toggle('metric-mode', isMetric);
        unitsBtn.setAttribute('aria-checked', String(isMetric));
        unitsBtn.setAttribute('aria-label', label);
        unitsBtn.title = label;
    };

    updateControl();
    unitsBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        stateManager.currentUnits = stateManager.currentUnits === 'imperial' ? 'metric' : 'imperial';
        saveViewerPreferences({ units: stateManager.currentUnits });
        updateControl();
        if (typeof onChange === 'function') onChange(stateManager.currentUnits);
    });
}

export function getMaxLoadedStepIndex() {
    if (!stateManager.globalSteps || stateManager.globalSteps.length === 0) {
        highestPreloadedChunk = 0;
        return 0;
    }

    for (const key of Object.keys(stateManager.loadedChunkBitmaps)) {
        const num = Number(key);
        if (!isNaN(num) && num > highestPreloadedChunk) {
            highestPreloadedChunk = num;
        }
    }
    for (const key of Object.keys(stateManager.chunkPixelData)) {
        const num = Number(key);
        if (!isNaN(num) && num > highestPreloadedChunk) {
            highestPreloadedChunk = num;
        }
    }

    let maxIdx = 0;
    for (let i = 0; i < stateManager.globalSteps.length; i++) {
        if (stateManager.globalSteps[i].chunkIndex <= highestPreloadedChunk) {
            maxIdx = i;
        } else {
            break;
        }
    }
    return maxIdx;
}

export function updateSliderTrackAndBounds() {
    const slider = document.getElementById('timeline-slider');
    if (!slider || !stateManager.globalSteps || stateManager.globalSteps.length === 0) return;

    const totalSteps = stateManager.globalSteps.length - 1;
    if (totalSteps <= 0) return;

    const maxLoadedIdx = getMaxLoadedStepIndex();
    const loadedPercent = (maxLoadedIdx / totalSteps) * 100;

    const isLight = document.body.classList.contains('light-mode') || stateManager.currentTheme === 'light';
    const loadedColor = isLight ? 'rgba(15, 23, 42, 0.2)' : 'rgba(255, 255, 255, 0.15)';

    slider.style.background = `linear-gradient(to right, 
        ${loadedColor} 0%, 
        ${loadedColor} ${loadedPercent}%, 
        rgba(239, 68, 68, 0.6) ${loadedPercent}%, 
        rgba(239, 68, 68, 0.6) 100%)`;
}

// Module-level cache for models configuration and parameter category syncing
let sharedModelsConfig = null;
let currentParamCategory = 'Thermodynamics';
let refreshParamCategoryUI = null;

async function getSharedModelsConfig() {
    if (sharedModelsConfig) return sharedModelsConfig;
    try {
        const resp = await fetch('./config/models.json');
        if (resp.ok) {
            sharedModelsConfig = await resp.json();
            Object.values(sharedModelsConfig.models || {}).forEach(model => {
                if (!Array.isArray(model.variants)) return;
                model.variants.forEach(variant => {
                    if (variant.id === model.id) return;
                    sharedModelsConfig.models[variant.id] = {
                        ...variant,
                        category: model.category,
                        resolution: model.resolution,
                        hidden: true
                    };
                });
            });
            return sharedModelsConfig;
        }
    } catch (err) {
        console.warn("Could not load config/models.json:", err);
    }
    return null;
}

export function initModelCategoryBar() {
    const modelBtn = document.getElementById('btn-model-menu');
    const categoryBar = document.getElementById('model-category-bar');
    const scrollContainer = categoryBar ? categoryBar.querySelector('.category-scroll-container') : null;
    const modelListContainer = document.getElementById('model-list-container');
    const catPills = categoryBar ? categoryBar.querySelectorAll('.model-cat-pill') : [];

    if (!modelBtn || !categoryBar) return;

    getSharedModelsConfig().then(data => {
        if (data) {
            const labelSpan = modelBtn.querySelector('span');
            if (labelSpan && data.models?.[stateManager.activeModel]) {
                labelSpan.textContent = data.models[stateManager.activeModel].name;
            }
            // Auto-select initial category tab matching active model
            const activeModelCat = data.models?.[stateManager.activeModel]?.category || 'Global';
            catPills.forEach(p => {
                const cat = p.getAttribute('data-category');
                p.classList.toggle('active', cat && cat.toLowerCase() === activeModelCat.toLowerCase());
            });
            renderCategoryModels(activeModelCat);
        }
    });

    function renderCategoryModels(categoryName) {
        if (!modelListContainer) return;
        modelListContainer.innerHTML = '';

        if (!sharedModelsConfig || !sharedModelsConfig.models) return;

        const matchingModels = Object.values(sharedModelsConfig.models).filter(
            m => !m.hidden && m.category && m.category.toLowerCase() === categoryName.toLowerCase()
        );

        if (matchingModels.length === 0) {
            modelListContainer.innerHTML = `<span class="no-models-msg">No ${categoryName} models available</span>`;
            return;
        }

        async function handleModelSelection(model, btn) {
                if (stateManager.activeModel === model.id) return;

                document.querySelectorAll('#model-list-container .model-select-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const labelSpan = modelBtn.querySelector('span');
                if (labelSpan) labelSpan.textContent = model.displayName || model.name;

                if (isPlaying) pausePlayback();

                showToast(`Loading model ${model.name}...`);

                // 🌟 Capture current forecast hour so we can seek to it (or closest) in the new model
                const currentStepObj = stateManager.globalSteps ? stateManager.globalSteps[stateManager.currentStepIndex] : null;
                const targetForecastHour = currentStepObj ? currentStepObj.step : 0;
                const targetStepNum = typeof targetForecastHour === 'number' 
                    ? targetForecastHour 
                    : parseInt(String(targetForecastHour).replace(/\D/g, ''), 10) || 0;

                stateManager.activeModel = model.id;

                // 🌟 Auto-map parameters between models (e.g. ECMWF prate <-> HRRR refc) or fallback to 2t
                const supported = model.supported_params || [];
                let nextParam = stateManager.activeParam;
                
                // 🌟 Handle RRFS specific parameter mapping
                if (model.id === 'rrfs' && !supported.includes(nextParam) && supported.includes(`${nextParam}_rrfs`)) {
                    nextParam = `${nextParam}_rrfs`;
                } else if (model.id !== 'rrfs' && nextParam.endsWith('_rrfs')) {
                    const baseParam = nextParam.replace('_rrfs', '');
                    if (supported.includes(baseParam)) {
                        nextParam = baseParam;
                    }
                }

                if (!supported.includes(nextParam)) {
                    if (nextParam === 'prate' && supported.includes('refc')) {
                        nextParam = 'refc';
                    } else if (nextParam === 'refc' && supported.includes('prate')) {
                        nextParam = 'prate';
                    } else if (supported.includes('2t')) {
                        nextParam = '2t';
                    } else if (supported.length > 0) {
                        nextParam = supported[0];
                    }
                }

                stateManager.activeParam = nextParam;
                const activeCfg = sharedModelsConfig?.parameters?.[nextParam];
                if (activeCfg) {
                    stateManager.paramConfig = activeCfg;
                    stateManager.activeShader = activeCfg.shader || 'scalar';
                }

                const paramBtn = document.getElementById('btn-param-menu');
                if (paramBtn && activeCfg) {
                    const pSpan = paramBtn.querySelector('span');
                    if (pSpan) pSpan.textContent = activeCfg.name;
                }

                saveViewerPreferences({ model: model.id, param: nextParam });

                // Update basemap style if specified for the parameter
                const targetStyle = (stateManager.currentTheme === 'dark' && activeCfg?.map_style_dark)
                    ? activeCfg.map_style_dark
                    : (activeCfg?.map_style_light || activeCfg?.map_style);
                if (targetStyle && typeof updateBasemapStyle === 'function') {
                    updateBasemapStyle(targetStyle);
                }

                // Clear previous run cycle/date so we fetch the latest run of the newly selected model
                stateManager.currentDate = null;
                stateManager.currentCycle = null;
                stateManager.activeModelRun = null;
                stateManager.activeRunObj = null;
                stateManager.latestInitTime = null;

                // Purge previous model textures & state
                purgeAllAppMemory(shaderLayerRef);
                highestPreloadedChunk = 0;
                const thisGen = stateManager.loadGeneration;

                // 🌟 IMMEDIATELY REINITIALIZE LAYER WITH THE TARGET MODEL & PARAMETER SHADER
                if (typeof initLayer === 'function') {
                    initLayer(stateManager.activeShader || 'scalar');
                }

                if (shaderLayerRef && typeof shaderLayerRef.updatePalette === 'function') {
                    shaderLayerRef.updatePalette(activeCfg?.id || nextParam);
                }
                try { updatePolarPalette(activeCfg?.id || nextParam); } catch (e) {}

                // Sync parameter category buttons so only parameters valid for this model are visible
                if (typeof refreshParamCategoryUI === 'function') {
                    refreshParamCategoryUI();
                }

                try {
                    await fetchManifest(null, stateManager.activeModel, stateManager.activeParam);
                    if (!stateManager.activeRunObj && stateManager.initTime) {
                        stateManager.latestInitTime = stateManager.initTime;
                    }
                    syncModelRunDropdown();

                    // 🌟 Find the closest available forecast hour in the newly selected model
                    let targetIndex = 0;
                    if (stateManager.globalSteps && stateManager.globalSteps.length > 0) {
                        let minDiff = Infinity;
                        for (let i = 0; i < stateManager.globalSteps.length; i++) {
                            const sVal = stateManager.globalSteps[i].step;
                            const num = typeof sVal === 'number' ? sVal : parseInt(String(sVal).replace(/\D/g, ''), 10) || 0;
                            const diff = Math.abs(num - targetStepNum);
                            if (diff < minDiff) {
                                minDiff = diff;
                                targetIndex = i;
                            }
                        }
                    }

                    const targetChunkIdx = stateManager.globalSteps[targetIndex]?.chunkIndex ?? 0;

                    const targetBitmap = await loadChunkBitmap(targetChunkIdx, thisGen);
                    if (shaderLayerRef && thisGen === stateManager.loadGeneration) {
                        shaderLayerRef.preloadChunkTexture(targetChunkIdx, targetBitmap);
                    }

                    if (targetChunkIdx !== 0) {
                        loadChunkBitmap(0, thisGen).then(b0 => {
                            if (shaderLayerRef && thisGen === stateManager.loadGeneration) {
                                shaderLayerRef.preloadChunkTexture(0, b0);
                            }
                        }).catch(() => {});
                    }

                    if (thisGen !== stateManager.loadGeneration) return;

                    syncTimelineWithManifest();
                    setStepIndex(targetIndex);

                    if (typeof onStepChangeCallback === 'function') {
                        onStepChangeCallback(targetIndex, stateManager.globalSteps[targetIndex]);
                    }

                    hideToast();
                    preloadRemainingChunks(thisGen);
                } catch (err) {
                    if (err.message !== "Load cancelled") {
                        console.error(err);
                        showToast(`❌ Failed to load model ${model.name}`);
                    }
                }
        }

        function createModelButton(model) {
            const btn = document.createElement('button');
            btn.className = `model-select-btn ${model.id === stateManager.activeModel ? 'active' : ''}`;
            btn.setAttribute('data-model-id', model.id);
            btn.textContent = model.name;
            btn.addEventListener('click', () => handleModelSelection(model, btn));
            return btn;
        }

        const configuredSubcats = sharedModelsConfig.model_subcategories?.[categoryName]
            || Object.entries(sharedModelsConfig.model_subcategories || {})
                .find(([cat]) => cat.toLowerCase() === categoryName.toLowerCase())?.[1]
            || [];
        const hasSubcategories = configuredSubcats.length > 0 || matchingModels.some(m => m.subcategory);

        modelListContainer.classList.toggle('has-subcategories', hasSubcategories);

        if (hasSubcategories) {
            const getEventSortKey = (m) => {
                if (m.date) {
                    const parts = String(m.date).split(/[-/]/).map(Number);
                    const y = parts[0] || 0;
                    const mo = parts[1] || 0;
                    const d = parts[2] || 0;
                    return y * 10000 + mo * 100 + d;
                }
                const str = `${m.name || ''} ${m.id || ''}`;
                const y4 = str.match(/\b(19|20)\d{2}\b/);
                if (y4) return parseInt(y4[0], 10) * 10000;
                const y2 = str.match(/'(\d{2})\b/);
                if (y2) {
                    const n = parseInt(y2[1], 10);
                    return (n >= 50 ? 1900 + n : 2000 + n) * 10000;
                }
                return Number.MAX_SAFE_INTEGER;
            };

            const groups = new Map();
            configuredSubcats.forEach((sc) => groups.set(sc, []));
            matchingModels.forEach((m) => {
                const sc = m.subcategory || 'Other';
                if (!groups.has(sc)) groups.set(sc, []);
                groups.get(sc).push(m);
            });

            groups.forEach((modelsInGroup, subcatName) => {
                if (!modelsInGroup || modelsInGroup.length === 0) return;
                modelsInGroup.sort((a, b) => getEventSortKey(a) - getEventSortKey(b));

                const row = document.createElement('div');
                row.className = 'param-subcat-row';

                const label = document.createElement('span');
                label.className = 'param-subcat-label';
                label.textContent = subcatName;
                row.appendChild(label);

                const pillsWrap = document.createElement('div');
                pillsWrap.className = 'param-subcat-pills';
                modelsInGroup.forEach((model) => {
                    pillsWrap.appendChild(createModelButton(model));
                });

                row.appendChild(pillsWrap);
                modelListContainer.appendChild(row);
            });
            return;
        }

        matchingModels.forEach((model) => {
            if (model.id !== 'aifs_ens' || !Array.isArray(model.variants)) {
                modelListContainer.appendChild(createModelButton(model));
                return;
            }

            const wrapper = document.createElement('div');
            wrapper.className = 'model-variant-dropdown';

            const toggle = document.createElement('button');
            toggle.className = 'model-select-btn model-variant-toggle';
            toggle.type = 'button';
            toggle.textContent = 'AIFS-ENS';

            const menu = document.createElement('div');
            menu.className = 'model-variant-menu';
            menu.style.display = 'none';

            model.variants.forEach(variant => {
                const variantBtn = createModelButton(variant);
                variantBtn.classList.toggle('active', variant.id === stateManager.activeModel);
                variantBtn.addEventListener('click', () => {
                    menu.style.display = 'none';
                    wrapper.classList.remove('open');
                });
                menu.appendChild(variantBtn);
            });

            toggle.addEventListener('click', event => {
                event.stopPropagation();
                const isOpen = menu.style.display === 'block';
                menu.style.display = isOpen ? 'none' : 'block';
                wrapper.classList.toggle('open', !isOpen);
            });

            wrapper.append(toggle, menu);
            modelListContainer.appendChild(wrapper);
        });
    }

    modelBtn.addEventListener('click', (e) => {
        e.stopPropagation();

        if (stateManager.activeMode === 'radar') {
            categoryBar.style.display = 'none';
            modelBtn.classList.remove('active', 'open');
            return;
        }

        const paramBar = document.getElementById('param-category-bar');
        const paramBtn = document.getElementById('btn-param-menu');
        if (paramBar) paramBar.style.display = 'none';
        if (paramBtn) paramBtn.classList.remove('active', 'open');

        const isOpen = categoryBar.style.display === 'block';

        if (isOpen) {
            categoryBar.style.display = 'none';
            modelBtn.classList.remove('active', 'open');
        } else {
            categoryBar.style.display = 'block';
            modelBtn.classList.add('active', 'open');
        }
    });

    catPills.forEach(pill => {
        pill.addEventListener('click', (e) => {
            catPills.forEach(p => p.classList.remove('active'));
            e.currentTarget.classList.add('active');
            
            const category = e.currentTarget.getAttribute('data-category');
            renderCategoryModels(category);
        });
    });

    if (scrollContainer) {
        let isDown = false;
        let startX;
        let scrollLeft;

        scrollContainer.addEventListener('mousedown', (e) => {
            isDown = true;
            startX = e.pageX - scrollContainer.offsetLeft;
            scrollLeft = scrollContainer.scrollLeft;
        });

        scrollContainer.addEventListener('mouseleave', () => { isDown = false; });
        scrollContainer.addEventListener('mouseup', () => { isDown = false; });

        scrollContainer.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            e.preventDefault();
            const x = e.pageX - scrollContainer.offsetLeft;
            const walk = (x - startX) * 1.8;
            scrollContainer.scrollLeft = scrollLeft - walk;
        });
    }

    document.addEventListener('click', (e) => {
        if (!categoryBar.contains(e.target) && !modelBtn.contains(e.target)) {
            categoryBar.style.display = 'none';
            modelBtn.classList.remove('active', 'open');
        }
    });
}

export function initParameterCategoryBar() {
    const paramBtn = document.getElementById('btn-param-menu');
    const paramBar = document.getElementById('param-category-bar');
    const scrollContainer = paramBar ? paramBar.querySelector('.category-scroll-container') : null;
    const paramListContainer = document.getElementById('param-list-container');
    const catPills = document.querySelectorAll('.param-cat-pill');

    if (!paramBar) return;

    getSharedModelsConfig().then(data => {
        if (data) {
            const activeCfg = data.parameters?.[stateManager.activeParam];
            stateManager.paramConfig = activeCfg;

            const labelSpan = paramBtn?.querySelector('span');
            if (labelSpan && activeCfg) {
                labelSpan.textContent = activeCfg.name;
            }

            const initialCategory = activeCfg?.category || 'Thermodynamics';
            currentParamCategory = initialCategory;
            document.querySelectorAll('.param-cat-pill').forEach(p => {
                const cat = p.getAttribute('data-category');
                p.classList.toggle('active', cat && cat.toLowerCase() === initialCategory.toLowerCase());
            });

            renderCategoryParameters(initialCategory);
        }
    });

    refreshParamCategoryUI = () => {
        renderCategoryParameters(currentParamCategory);
        document.querySelectorAll('.param-cat-pill').forEach(p => {
            const cat = p.getAttribute('data-category');
            p.classList.toggle('active', cat && cat.toLowerCase() === currentParamCategory.toLowerCase());
        });
    };

    function getParamAtmosphereOrder(param) {
        const name = (param?.name || '').trim();
        if (/^(2m|10m|surface)\b/i.test(name)) return 2000;
        const mbMatch = name.match(/^(\d+)mb\b/i);
        if (mbMatch) return parseInt(mbMatch[1], 10);
        return null;
    }

    function formatParamCardParts(param) {
        const name = (param?.name || '').trim();
        const mbMatch = name.match(/^(\d+(?:-\d+)?)mb\s+(.+)$/i);
        if (mbMatch) {
            return { primary: mbMatch[1], unit: 'mb', secondary: mbMatch[2] };
        }
        const pvuMatch = name.match(/^(\d+)\s*PVU\s+(.+)$/i);
        if (pvuMatch) {
            return { primary: pvuMatch[1], unit: 'PVU', secondary: pvuMatch[2] };
        }
        const prefixMatch = name.match(/^(\d+m|\d+-(?:Hour|Day)|Total|Low|Mid|High|Max)\s+(.+)$/i);
        if (prefixMatch) {
            return { primary: prefixMatch[1], unit: '', secondary: prefixMatch[2] };
        }
        if (/^Accum\.\s*Max\s+10m\s+(.+)$/i.test(name)) {
            return { primary: '10m', unit: '', secondary: `Max ${name.replace(/^Accum\.\s*Max\s+10m\s+/i, '')}` };
        }
        if (/^Integrated Vapor Transport$/i.test(name)) {
            return { primary: 'IVT', unit: '', secondary: 'Vapor Transport' };
        }
        if (/^MSLP\s+(.+)$/i.test(name)) {
            return { primary: 'MSLP', unit: '', secondary: name.replace(/^MSLP\s+/i, '') };
        }
        if (/^PWAT\s+(.+)$/i.test(name)) {
            return { primary: 'PWAT', unit: '', secondary: name.replace(/^PWAT\s+/i, '') };
        }
        if (/^Precipitable Water$/i.test(name)) {
            return { primary: 'PWAT', unit: '', secondary: 'Precipitable Water' };
        }
        if (/^Precip Type\/Rate$/i.test(name)) {
            return { primary: 'Precip', unit: '', secondary: 'Type / Rate' };
        }
        if (/^Simulated Radar$/i.test(name)) {
            return { primary: 'Radar', unit: '', secondary: 'Simulated' };
        }
        if (/^Surface-Based CAPE$/i.test(name)) {
            return { primary: 'CAPE', unit: '', secondary: 'Surface-Based' };
        }
        return { primary: name, unit: '', secondary: '' };
    }

    function renderCategoryParameters(categoryName) {
        currentParamCategory = categoryName;
        if (!paramListContainer) return;
        paramListContainer.innerHTML = '';

        if (!sharedModelsConfig || !sharedModelsConfig.parameters) return;

        const targetCatLower = categoryName.toLowerCase();

        const matchingParams = Object.values(sharedModelsConfig.parameters).filter(p => {
            if (!p.category) return false;
            
            // Only show parameters that the active model supports
            const activeModelParams = sharedModelsConfig.models?.[stateManager.activeModel]?.supported_params || [];
            if (activeModelParams.length > 0 && !activeModelParams.includes(p.id)) return false;

            const pCatLower = p.category.toLowerCase();
            if (pCatLower === targetCatLower) return true;
            if (targetCatLower.includes('surface') && targetCatLower.includes('precipitation')) {
                return pCatLower.includes('surface') || pCatLower.includes('precipitation');
            }
            return false;
        });

        if (matchingParams.length === 0) {
            paramListContainer.innerHTML = `<span class="no-models-msg">No ${categoryName} parameters available</span>`;
            return;
        }

        const groups = new Map();
        const configuredOrder = sharedModelsConfig.subcategories?.[categoryName]
            || Object.entries(sharedModelsConfig.subcategories || {})
                .find(([cat]) => cat.toLowerCase() === targetCatLower)?.[1]
            || [];

        configuredOrder.forEach((subcat) => {
            groups.set(subcat, []);
        });

        matchingParams.forEach((param) => {
            const subcat = param.subcategory || 'Other';
            if (!groups.has(subcat)) {
                groups.set(subcat, []);
            }
            groups.get(subcat).push(param);
        });

        const createParamButton = (param) => {
            const btn = document.createElement('button');
            btn.className = `model-select-btn param-card-btn ${stateManager.activeParam === param.id ? 'active' : ''}`;
            btn.setAttribute('data-param-id', param.id);
            btn.setAttribute('title', param.name);

            const { primary, unit, secondary } = formatParamCardParts(param);
            const top = document.createElement('span');
            top.className = 'param-card-top';

            const primaryEl = document.createElement('span');
            primaryEl.className = 'param-card-primary';
            primaryEl.textContent = primary;
            top.appendChild(primaryEl);

            if (unit) {
                const unitEl = document.createElement('span');
                unitEl.className = 'param-card-unit';
                unitEl.textContent = unit;
                top.appendChild(unitEl);
            }

            btn.appendChild(top);

            if (secondary) {
                const subEl = document.createElement('span');
                subEl.className = 'param-card-sub';
                subEl.textContent = secondary;
                btn.appendChild(subEl);
            }

            btn.addEventListener('click', async () => {
                document.querySelectorAll('#param-list-container .model-select-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const labelSpan = paramBtn?.querySelector('span');
                if (labelSpan) labelSpan.textContent = param.name;

                // On desktop, auto-close the parameter list once a selection is made
                if (window.innerWidth >= 1024) {
                    paramBar.style.display = 'none';
                    document.querySelectorAll('.param-cat-pill').forEach(p => p.classList.remove('open'));
                }

                if (stateManager.activeParam === param.id) return;

                if (isPlaying) pausePlayback();

                showToast(`Loading ${param.name}...`);
                
                // 🌟 1. Capture current forecast hour before clearing so we can seek back to it
                const currentStepObj = stateManager.globalSteps ? stateManager.globalSteps[stateManager.currentStepIndex] : null;
                const targetForecastHour = currentStepObj ? currentStepObj.step : 0;
                const targetStepNum = typeof targetForecastHour === 'number' 
                    ? targetForecastHour 
                    : parseInt(String(targetForecastHour).replace(/\D/g, ''), 10) || 0;

                stateManager.paramConfig = param;
                stateManager.activeParam = param.id;
                stateManager.activeShader = param.shader || 'scalar';
                saveViewerPreferences({ param: param.id });

                const targetStyle = (stateManager.currentTheme === 'dark' && param.map_style_dark)
                    ? param.map_style_dark
                    : (param.map_style_light || param.map_style);

                if (targetStyle && typeof updateBasemapStyle === 'function') {
                    updateBasemapStyle(targetStyle);
                }

                purgeAllAppMemory(shaderLayerRef);
                highestPreloadedChunk = 0;
                const thisGen = stateManager.loadGeneration;

                if (typeof initLayer === 'function') {
                    initLayer(param.shader || 'scalar');
                }

                const targetPaletteParam = param.id === '2t' ? '2t' : (param.palette || param.id);
                if (shaderLayerRef && typeof shaderLayerRef.updatePalette === 'function') {
                    shaderLayerRef.updatePalette(targetPaletteParam);
                }
                try { updatePolarPalette(targetPaletteParam); } catch (e) {}

                try {
                    // 🌟 2. Pass activeRunObj so the same forecast run (e.g. 00Z) loads for the new parameter
                    await fetchManifest(stateManager.activeRunObj || null, stateManager.activeModel, stateManager.activeParam);
                    syncModelRunDropdown();

                    // 🌟 3. Find the closest available forecast hour in the new parameter
                    let targetIndex = 0;
                    if (stateManager.globalSteps && stateManager.globalSteps.length > 0) {
                        let minDiff = Infinity;
                        for (let i = 0; i < stateManager.globalSteps.length; i++) {
                            const sVal = stateManager.globalSteps[i].step;
                            const num = typeof sVal === 'number' ? sVal : parseInt(String(sVal).replace(/\D/g, ''), 10) || 0;
                            const diff = Math.abs(num - targetStepNum);
                            if (diff < minDiff) {
                                minDiff = diff;
                                targetIndex = i;
                            }
                        }
                    }

                    const targetChunkIdx = stateManager.globalSteps[targetIndex]?.chunkIndex ?? 0;

                    // 🌟 4. Load the target chunk first so the map immediately renders that hour
                    const targetBitmap = await loadChunkBitmap(targetChunkIdx, thisGen);
                    if (shaderLayerRef && thisGen === stateManager.loadGeneration) {
                        shaderLayerRef.preloadChunkTexture(targetChunkIdx, targetBitmap);
                    }

                    // Also load chunk 0 in background if target is different so scrubbing back to F000 works
                    if (targetChunkIdx !== 0) {
                        loadChunkBitmap(0, thisGen).then(b0 => {
                            if (shaderLayerRef && thisGen === stateManager.loadGeneration) {
                                shaderLayerRef.preloadChunkTexture(0, b0);
                            }
                        }).catch(() => {});
                    }

                    if (thisGen !== stateManager.loadGeneration) return;

                    syncTimelineWithManifest();
                    setStepIndex(targetIndex);

                    if (typeof onStepChangeCallback === 'function') {
                        onStepChangeCallback(targetIndex, stateManager.globalSteps[targetIndex]);
                    }

                    hideToast();
                    preloadRemainingChunks(thisGen);

                } catch (err) {
                    if (err.message !== "Load cancelled") {
                        console.error(err);
                        showToast(`❌ Failed to load parameter ${param.name}`);
                    }
                }
            });

            return btn;
        };

        groups.forEach((paramsInGroup, subcatName) => {
            if (!paramsInGroup || paramsInGroup.length === 0) return;

            const row = document.createElement('div');
            row.className = 'param-subcat-row';

            const label = document.createElement('span');
            label.className = 'param-subcat-label';
            label.textContent = subcatName;
            row.appendChild(label);

            const sortedParams = [...paramsInGroup].sort((a, b) => {
                const oa = getParamAtmosphereOrder(a);
                const ob = getParamAtmosphereOrder(b);
                if (oa !== null && ob !== null) return ob - oa;
                if (oa !== null) return -1;
                if (ob !== null) return 1;
                return 0;
            });

            const pillsWrap = document.createElement('div');
            pillsWrap.className = 'param-subcat-pills';
            sortedParams.forEach((param) => {
                pillsWrap.appendChild(createParamButton(param));
            });

            row.appendChild(pillsWrap);
            paramListContainer.appendChild(row);
        });
    }

    if (paramBtn) {
        paramBtn.addEventListener('click', (e) => {
            e.stopPropagation();

            if (stateManager.activeMode === 'radar') {
                paramBar.style.display = 'none';
                paramBtn.classList.remove('active', 'open');
                return;
            }

            const modelBar = document.getElementById('model-category-bar');
            const modelBtn = document.getElementById('btn-model-menu');
            if (modelBar) modelBar.style.display = 'none';
            if (modelBtn) modelBtn.classList.remove('active', 'open');

            const isOpen = paramBar.style.display === 'block';

            if (isOpen) {
                paramBar.style.display = 'none';
                paramBtn.classList.remove('active', 'open');
            } else {
                paramBar.style.display = 'block';
                paramBtn.classList.add('active', 'open');
            }
        });
    }

    document.querySelectorAll('.param-cat-pill').forEach(pill => {
        pill.addEventListener('click', (e) => {
            e.stopPropagation();

            if (stateManager.activeMode === 'radar') return;

            const category = e.currentTarget.getAttribute('data-category');
            const isDesktop = window.innerWidth >= 1024;
            const isOpen = paramBar.style.display === 'block';

            // On desktop, clicking the same category that is currently open toggles it closed
            if (isDesktop && isOpen && currentParamCategory === category) {
                paramBar.style.display = 'none';
                document.querySelectorAll('.param-cat-pill').forEach(p => p.classList.remove('open'));
                return;
            }

            document.querySelectorAll('.param-cat-pill').forEach(p => {
                const cat = p.getAttribute('data-category');
                p.classList.toggle('active', cat === category);
                p.classList.remove('open');
            });
            e.currentTarget.classList.add('open');

            renderCategoryParameters(category);
            paramBar.style.display = 'block';

            const modelBar = document.getElementById('model-category-bar');
            const modelBtn = document.getElementById('btn-model-menu');
            if (modelBar) modelBar.style.display = 'none';
            if (modelBtn) modelBtn.classList.remove('active', 'open');
        });
    });

    if (scrollContainer) {
        let isDown = false;
        let startX;
        let scrollLeft;

        scrollContainer.addEventListener('mousedown', (e) => {
            isDown = true;
            startX = e.pageX - scrollContainer.offsetLeft;
            scrollLeft = scrollContainer.scrollLeft;
        });

        scrollContainer.addEventListener('mouseleave', () => { isDown = false; });
        scrollContainer.addEventListener('mouseup', () => { isDown = false; });

        scrollContainer.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            e.preventDefault();
            const x = e.pageX - scrollContainer.offsetLeft;
            const walk = (x - startX) * 1.8;
            scrollContainer.scrollLeft = scrollLeft - walk;
        });
    }

    document.addEventListener('click', (e) => {
        const desktopCats = document.getElementById('desktop-param-categories');
        const isClickInside = paramBar.contains(e.target) || 
                              (paramBtn && paramBtn.contains(e.target)) ||
                              (desktopCats && desktopCats.contains(e.target));
        if (!isClickInside) {
            paramBar.style.display = 'none';
            if (paramBtn) paramBtn.classList.remove('active', 'open');
            document.querySelectorAll('.param-cat-pill').forEach(p => p.classList.remove('open'));
        }
    });
}

export function initViewerUI(stepCallback, themeCallback = null, viewCallback = null, zoomCallback = null, mapInstance = null, unitsCallback = null) {
    onStepChangeCallback = stepCallback;
    onThemeChangeCallback = themeCallback;

    const slider = document.getElementById('timeline-slider');
    const playBtn = document.getElementById('btn-play');
    const prevBtn = document.getElementById('btn-prev');
    const nextBtn = document.getElementById('btn-next');
    const navButtons = document.querySelectorAll('#top-nav .nav-tabs button');

    initModelRunDropdown();
    initModelCategoryBar();
    initParameterCategoryBar();
    initThemeToggle();
    initUnitToggle(unitsCallback);
    initBasemapEditor();
    initViewSelector(viewCallback);
    initKeyboardControls(zoomCallback);
    initTiltSelector();

    if (mapInstance) {
        initRadarBoxTool(mapInstance);
    }

    if (slider) {
        slider.addEventListener('input', (e) => {
            const targetVal = parseInt(e.target.value, 10);

            if (stateManager.activeMode === 'radar') {
                pauseRadarPlayback();
                setRadarFrame(targetVal);
                if (stateManager.is3DVolumeActive && stateManager.selectedStormBounds) {
                    sync3DVolumeWithCurrentFrame(targetVal);
                }
                return;
            }

            if (isPlaying) pausePlayback();

            const maxLoadedIdx = getMaxLoadedStepIndex();
            let targetIndex = targetVal;

            if (targetIndex > maxLoadedIdx) {
                targetIndex = maxLoadedIdx;
                slider.value = maxLoadedIdx.toString();
            }

            setStepIndex(targetIndex);
            updateSliderTrackAndBounds();
        });
    }

    if (playBtn) {
        playBtn.addEventListener('click', () => {
            if (stateManager.activeMode === 'radar') {
                toggleRadarPlayback();
            } else {
                togglePlayback();
            }
        });
    }

    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (stateManager.activeMode === 'radar') {
                pauseRadarPlayback();
                let prevIdx = radarState.activeFrameIndex - 1;
                if (prevIdx < 0) prevIdx = radarState.frames.length - 1;
                setRadarFrame(prevIdx);
                if (stateManager.is3DVolumeActive && stateManager.selectedStormBounds) {
                    sync3DVolumeWithCurrentFrame(prevIdx);
                }
            } else {
                if (isPlaying) pausePlayback();
                stepRelative(-1);
            }
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            if (stateManager.activeMode === 'radar') {
                pauseRadarPlayback();
                let nextIdx = radarState.activeFrameIndex + 1;
                if (nextIdx >= radarState.frames.length) nextIdx = 0;
                setRadarFrame(nextIdx);
                if (stateManager.is3DVolumeActive && stateManager.selectedStormBounds) {
                    sync3DVolumeWithCurrentFrame(nextIdx);
                }
            } else {
                if (isPlaying) pausePlayback();
                stepRelative(1);
            }
        });
    }

    navButtons.forEach((btn) => {
        btn.addEventListener('click', (e) => {
            navButtons.forEach((b) => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            
            const targetMode = e.currentTarget.getAttribute('data-target');
            console.log(`[UI] Active view switched to: ${targetMode}`);

            if (targetMode !== 'modelViewer') {
                if (isPlaying) pausePlayback();
                showToast(`Switching view...`);
                purgeAllAppMemory(shaderLayerRef);
                highestPreloadedChunk = 0;
            }
        });
    });
}

export function syncModelRunDropdown() {
    initModelRunDropdown();
}

function initModelRunDropdown() {
    const toggleBtn = document.getElementById('model-run-toggle');
    const menu = document.getElementById('model-run-menu');
    const labelSpan = document.getElementById('current-run-label');

    if (!toggleBtn || !menu) return;

    // 🌟 Always anchor the dropdown to the true latest run, not a viewed past run
    if (!stateManager.activeRunObj && stateManager.initTime) {
        stateManager.latestInitTime = stateManager.initTime;
    }

    let anchorDate = null;
    const anchorTimeStr = stateManager.latestInitTime || stateManager.initTime;
    if (anchorTimeStr) {
        let baseStr = anchorTimeStr;
        if (!baseStr.endsWith('Z') && !baseStr.includes('+') && !baseStr.includes('-')) {
            baseStr = baseStr.replace(' ', 'T') + 'Z';
        }
        anchorDate = new Date(baseStr);
    }

    // 🌟 DYNAMIC INTERVALS: 1h for HRRR, 3h for RRFS (covers both 18h and 84h runs), 6h for GFS/ECMWF
    const isHRRR = stateManager.activeModel === 'hrrr';
    const isRRFS = stateManager.activeModel === 'rrfs';
    const intervalHours = isHRRR ? 1 : (isRRFS ? 3 : 6);
    const totalRuns = isHRRR ? 48 : (isRRFS ? 40 : 28);

    if (!anchorDate || isNaN(anchorDate.getTime())) {
        const delayHours = isHRRR ? 1.5 : (isRRFS ? 2.5 : 7.5);
        const delayedNow = new Date(Date.now() - delayHours * 3600 * 1000);
        const currentHour = delayedNow.getUTCHours();
        const latestRunHour = Math.floor(currentHour / intervalHours) * intervalHours;
        anchorDate = new Date(Date.UTC(delayedNow.getUTCFullYear(), delayedNow.getUTCMonth(), delayedNow.getUTCDate(), latestRunHour, 0));
    }

    const runs = [];
    let currentDate = new Date(anchorDate.getTime());

    for (let i = 0; i < totalRuns; i++) {
        const runHour = String(currentDate.getUTCHours()).padStart(2, '0') + 'Z';
        const options = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' };
        const dateStr = currentDate.toLocaleDateString('en-US', options);
        
        const runId = `${runHour} ${dateStr}`;
        runs.push({ 
            id: runId, 
            year: currentDate.getUTCFullYear(),
            month: String(currentDate.getUTCMonth() + 1).padStart(2, '0'),
            day: String(currentDate.getUTCDate()).padStart(2, '0'),
            cycle: runHour,
            rawDate: new Date(currentDate.getTime())
        });

        currentDate.setUTCHours(currentDate.getUTCHours() - intervalHours);
    }

    // 🌟 Preserve active run label or default to newest
    const activeLabel = stateManager.activeModelRun || (runs.length > 0 ? runs[0].id : '');
    if (runs.length > 0 && labelSpan && activeLabel) {
        labelSpan.textContent = activeLabel;
    }

    menu.innerHTML = '';
    runs.forEach((run, index) => {
        // 🌟 Keep matching run active in the dropdown list
        const isRunActive = stateManager.activeModelRun ? (run.id === stateManager.activeModelRun) : (index === 0);
        const item = document.createElement('button');
        item.className = `run-dropdown-item ${isRunActive ? 'active' : ''}`;
        item.setAttribute('data-run', run.id);
        item.innerHTML = `<span>Run Time: ${run.id}</span><span class="check-icon">✓</span>`;

        item.addEventListener('click', async () => {
            document.querySelectorAll('.run-dropdown-item').forEach(el => el.classList.remove('active'));
            item.classList.add('active');
            if (labelSpan) labelSpan.textContent = run.id;
            menu.style.display = 'none';

            if (isPlaying) pausePlayback();

            showToast(`Unloading previous run data...`);
            
            purgeAllAppMemory(shaderLayerRef);
            highestPreloadedChunk = 0;
            const thisGen = stateManager.loadGeneration;

            showToast(`Loading model run ${run.id}...`);
            try {
                // 🌟 If top run selected (index === 0), it's the live latest run (activeRunObj = null)
                const isLatest = (index === 0);
                stateManager.activeModelRun = isLatest ? null : run.id;
                stateManager.activeRunObj = isLatest ? null : run;
                
                if (isLatest) {
                    stateManager.currentDate = null;
                    stateManager.currentCycle = null;
                }
                
                await fetchManifest(isLatest ? null : run);

                const targetPaletteParam = stateManager.activeParam === '2t'
                    ? '2t'
                    : (stateManager.paramConfig?.palette || stateManager.activeParam);
                if (shaderLayerRef && typeof shaderLayerRef.updatePalette === 'function') {
                    shaderLayerRef.updatePalette(targetPaletteParam);
                }
                try { updatePolarPalette(targetPaletteParam); } catch (e) {}

                const bitmap0 = await loadChunkBitmap(0, thisGen);
                if (shaderLayerRef && thisGen === stateManager.loadGeneration) {
                    shaderLayerRef.preloadChunkTexture(0, bitmap0);
                }

                
                if (thisGen !== stateManager.loadGeneration) return;

                syncTimelineWithManifest();
                setStepIndex(0);

                if (typeof onStepChangeCallback === 'function') {
                    onStepChangeCallback(0, stateManager.globalSteps[0]);
                }

                hideToast();
                preloadRemainingChunks(thisGen);

            } catch (err) {
                if (err.message !== "Load cancelled") {
                    console.error(err);
                    showToast(`❌ Failed to load run ${run.id}`);
                }
            }
        });

        menu.appendChild(item);
    });

    toggleBtn.onclick = (e) => {
        e.stopPropagation();

        if (stateManager.activeMode === 'radar') {
            menu.style.display = 'none';
            return;
        }

        const isVisible = menu.style.display === 'block';
        menu.style.display = isVisible ? 'none' : 'block';
    };
    
    document.onclick = () => {
        menu.style.display = 'none';
    };
}

export function togglePlayback() {
    if (isPlaying) pausePlayback();
    else startPlayback();
}

export function startPlayback() {
    if (!stateManager.globalSteps || stateManager.globalSteps.length <= 1) return;
    
    isPlaying = true;
    updatePlayPauseUI();

    playInterval = setInterval(() => {
        const maxLoadedIdx = getMaxLoadedStepIndex();
        let nextIndex = stateManager.currentStepIndex + 1;

        if (nextIndex > maxLoadedIdx) {
            if (maxLoadedIdx === stateManager.globalSteps.length - 1) {
                nextIndex = 0;
            } else {
                nextIndex = maxLoadedIdx;
            }
        }

        setStepIndex(nextIndex);
        updateSliderTrackAndBounds();
    }, PLAYBACK_SPEED_MS);
}

export function pausePlayback() {
    isPlaying = false;
    if (playInterval) {
        clearInterval(playInterval);
        playInterval = null;
    }
    updatePlayPauseUI();
}

function stepRelative(delta) {
    if (!stateManager.globalSteps) return;
    const maxLoadedIdx = getMaxLoadedStepIndex();
    let targetIndex = stateManager.currentStepIndex + delta;

    if (targetIndex < 0) targetIndex = maxLoadedIdx;
    if (targetIndex > maxLoadedIdx) targetIndex = 0;

    setStepIndex(targetIndex);
    updateSliderTrackAndBounds();
}

function updatePlayPauseUI() {
    const playIcon = document.getElementById('play-icon');
    const pauseIcon = document.getElementById('pause-icon');
    
    if (playIcon && pauseIcon) {
        playIcon.style.display = isPlaying ? 'none' : 'block';
        pauseIcon.style.display = isPlaying ? 'block' : 'none';
    }
}

export function syncTimelineWithManifest() {
    const slider = document.getElementById('timeline-slider');
    const stepsCount = stateManager.globalSteps ? stateManager.globalSteps.length : 0;

    if (!slider || stepsCount === 0) return;

    slider.min = '0';
    slider.max = (stepsCount - 1).toString();
    slider.value = stateManager.currentStepIndex.toString();

    updateTimeLabel(stateManager.currentStepIndex);
    updateSliderTrackAndBounds();
}

export function setStepIndex(index) {
    if (!stateManager.globalSteps || index < 0 || index >= stateManager.globalSteps.length) return;

    stateManager.currentStepIndex = index;
    saveViewerPreferences({ modelStep: index });

    const slider = document.getElementById('timeline-slider');
    if (slider) slider.value = index.toString();

    updateTimeLabel(index);
    updateSliderTrackAndBounds();

    if (typeof onStepChangeCallback === 'function') {
        onStepChangeCallback(index, stateManager.globalSteps[index]);
    }
}

function updateTimeLabel(index) {
    const label = document.getElementById('time-label');
    const stepData = stateManager.globalSteps ? stateManager.globalSteps[index] : null;

    if (!stepData) return;

    const rawStep = stepData.step;
    let formattedStep = rawStep;

    if (typeof rawStep === 'number') {
        formattedStep = `F${String(rawStep).padStart(3, '0')}`;
    } else if (typeof rawStep === 'string' && !rawStep.startsWith('F')) {
        formattedStep = `F${rawStep.padStart(3, '0')}`;
    }

    if (label) label.textContent = `${formattedStep}`;
    updateForecastClock(stepData);
}

function updateForecastClock(stepData) {
    const appClock = document.getElementById('app-clock');

    if (!appClock) return;

    let stepHours = 0;
    const rawStep = stepData?.step ?? stepData?.forecast_hour ?? 0;
    
    if (typeof rawStep === 'number') {
        stepHours = rawStep;
    } else if (typeof rawStep === 'string') {
        stepHours = parseInt(rawStep.replace(/\D/g, ''), 10) || 0;
    }

    let baseTimeString = stateManager.initTime || stateManager.runTime;
    let validDate = null;

    if (baseTimeString) {
        if (!baseTimeString.endsWith('Z') && !baseTimeString.includes('+') && !baseTimeString.includes('-')) {
            baseTimeString = baseTimeString.replace(' ', 'T') + 'Z';
        }
        
        const baseTime = new Date(baseTimeString);
        validDate = new Date(baseTime.getTime() + (stepHours * 3600 * 1000));
    }

    if (!validDate || isNaN(validDate.getTime())) {
        appClock.textContent = "--:--";
        return;
    }

    const timeString = validDate.toLocaleTimeString([], { 
        weekday: 'short',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric', 
        minute: '2-digit', 
        timeZoneName: 'short' 
    });

    appClock.textContent = timeString;
}

export function showToast(message) {
    const toast = document.getElementById('status-toast');
    if (toast) {
        toast.textContent = message;
        toast.style.display = 'block';
    }
}

export function hideToast() {
    const toast = document.getElementById('status-toast');
    if (toast) {
        toast.style.display = 'none';
    }
}
