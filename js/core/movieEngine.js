// js/core/movieEngine.js
import { stateManager } from './stateManager.js';
import {
    fetchManifest,
    loadChunkBitmap,
    purgeAllAppMemory,
    evictUnusedChunks,
    stageManifestAndChunks,
    disposeStagedAssets
} from './dataLoader.js';
import {
    getDrawingsSnapshot,
    loadDrawingsSnapshot,
    getDrawCanvasElement,
    setDrawPlaybackState,
    redrawDrawOverlay,
    toggleDrawMode,
    isDrawModeActive
} from '../layers/drawOverlay.js';
import {
    getLegendSnapshot,
    loadLegendSnapshot,
    updateLegendOverlay,
    renderLegendToExportCanvas
} from '../layers/legendOverlay.js';
import {
    getHighlightSnapshot,
    loadHighlightSnapshot,
    precomputeHighlightSnapshot,
    getHighlightShadowCanvasElement,
    redrawHighlightShadow
} from '../layers/highlightOverlay.js';
import { setBasemapLabelsVisibility, updateCityPositions, initCityOverlay } from '../layers/cityOverlay.js';
import { stageContourAsset, injectStagedContourAsset, flushVectorContours } from '../layers/vectorContours.js';
import {
    syncTimelineWithManifest,
    syncModelRunDropdown,
    setStepIndex,
    updateSliderTrackAndBounds
} from '../components/viewerUI.js';
import { syncBasemapColorInputs, syncBasemapEditorTheme } from '../components/basemapEditor.js';
import {
    applyTheme,
    applyView,
    initLayer,
    renderFrame,
    getShaderLayer,
    applyBasemapOverrides,
    updateBasemapStyle,
    switchAppMode
} from '../app.js';
import {
    getRadarSnapshot,
    loadRadarSnapshot,
    setRadarFrame,
    destroyRadarMode
} from '../components/radarUI.js';
import { radarState } from './radarLoader.js';

let mapRef = null;
let scenes = [];
let selectedItem = { kind: 'scene', sceneId: null }; // { kind: 'scene' | 'transition', sceneId }
let playheadSec = 0;
let sceneCounter = 0;
let onChangeCallback = null;
let thumbCanvas = null;
let isRestoring = false;
let previewState = {
    active: false,
    rafId: null,
    mode: 'scene', // 'scene' | 'full' | 'present'
    sceneId: null,
    sceneIndex: 0,
    matteEl: null,
    isWaitingForSpace: false,
    spaceResumeFn: null,
    abortFn: null
};

let transCanvas = null;
let transCtx = null;
let stagedNext = null;
let stagingAbortCtrl = null;
let isExporting = false;
let exportCancelled = false;

export function setMovieMapRef(map) {
    mapRef = map;
}

export function setMovieChangeCallback(cb) {
    onChangeCallback = cb;
}

function notifyChange() {
    if (typeof onChangeCallback === 'function') {
        try { onChangeCallback(); } catch (e) {}
    }
}

export function getScenes() {
    return scenes;
}

export function getSelectedMovieItem() {
    return selectedItem;
}

export function getSelectedScene() {
    if (!selectedItem?.sceneId) return scenes[0] || null;
    return scenes.find((s) => s.id === selectedItem.sceneId) || scenes[0] || null;
}

export function getPlayheadSec() {
    return playheadSec;
}

export function setPlayheadSec(sec) {
    const total = getMovieTotalDuration();
    playheadSec = Math.max(0, Math.min(total, Number(sec) || 0));
    updateLivePlayheadUI();
}

export function selectMovieItem(kind, sceneId) {
    selectedItem = { kind: kind === 'transition' ? 'transition' : 'scene', sceneId };
    const segs = getMovieTimelineSegments();
    const match = segs.find((s) => s.kind === selectedItem.kind && s.sceneId === sceneId);
    if (match) playheadSec = match.start;
    notifyChange();
}

export function formatStepLabel(stepVal) {
    if (stepVal === undefined || stepVal === null) return 'F000';
    if (typeof stepVal === 'number') return `F${String(stepVal).padStart(3, '0')}`;
    const str = String(stepVal);
    return str.startsWith('F') ? str : `F${str.padStart(3, '0')}`;
}
export function captureCurrentThumbnail() {
    if (!mapRef) return '';
    try {
        if (!thumbCanvas) {
            thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = 192;
            thumbCanvas.height = 108;
        }
        const tCtx = thumbCanvas.getContext('2d');
        const isSpace = stateManager.activeView === '3d' || stateManager.activeView === 'polar';
        tCtx.fillStyle = isSpace ? '#02040a' : (stateManager.currentTheme === 'light' ? '#f1f5f9' : '#0f172a');
        tCtx.fillRect(0, 0, 192, 108);

        let srcCvs = null;
        if (stateManager.activeView === 'polar') {
            srcCvs = document.querySelector('#globe-container canvas');
        } else {
            if (typeof mapRef._render === 'function') {
                try { mapRef._render(); } catch (e) {}
            }
            srcCvs = mapRef.getCanvas();
        }

        if (srcCvs && srcCvs.width > 0 && srcCvs.height > 0) {
            const srcAspect = srcCvs.width / srcCvs.height;
            const dstAspect = 192 / 108;
            let sx = 0, sy = 0, sw = srcCvs.width, sh = srcCvs.height;
            if (srcAspect > dstAspect) {
                sw = srcCvs.height * dstAspect;
                sx = (srcCvs.width - sw) / 2;
            } else {
                sh = srcCvs.width / dstAspect;
                sy = (srcCvs.height - sh) / 2;
            }
            tCtx.drawImage(srcCvs, sx, sy, sw, sh, 0, 0, 192, 108);

            const drawCvs = getDrawCanvasElement();
            if (drawCvs && drawCvs.width > 0 && drawCvs.height > 0) {
                const dsx = (sx / srcCvs.width) * drawCvs.width;
                const dsy = (sy / srcCvs.height) * drawCvs.height;
                const dsw = (sw / srcCvs.width) * drawCvs.width;
                const dsh = (sh / srcCvs.height) * drawCvs.height;
                tCtx.drawImage(drawCvs, dsx, dsy, dsw, dsh, 0, 0, 192, 108);
            }
        }
        return thumbCanvas.toDataURL('image/jpeg', 0.72);
    } catch (e) {
        return '';
    }
}

export function captureSceneSnapshot(existingScene = null) {
    const c = mapRef ? mapRef.getCenter() : { lng: -96.5, lat: 38.5 };
    const isRadar = stateManager.activeMode === 'radar';
    const radarSnap = isRadar ? getRadarSnapshot() : null;
    const steps = stateManager.globalSteps || [];
    const curIdx = isRadar
        ? (radarSnap?.activeFrameIndex ?? 0)
        : Math.max(0, Math.min(steps.length - 1, stateManager.currentStepIndex || 0));
    const curStepVal = steps[curIdx]?.step ?? 0;
    const defaultToIdx = isRadar
        ? Math.max(0, (radarSnap?.totalFrames || 12) - 1)
        : Math.min(Math.max(0, steps.length - 1), curIdx + 8);

    const base = {
        id: existingScene?.id || `scene_${++sceneCounter}`,
        name: existingScene?.name || `Scene ${scenes.length + 1}`,
        duration: existingScene?.duration ?? 6.0,

        mode: stateManager.activeMode || 'modelViewer',
        model: stateManager.activeModel || 'ecmwf',
        param: stateManager.activeParam || '2t',
        paramConfig: stateManager.paramConfig ? JSON.parse(JSON.stringify(stateManager.paramConfig)) : null,
        shader: stateManager.activeShader || 'scalar',
        runObj: stateManager.activeRunObj ? JSON.parse(JSON.stringify(stateManager.activeRunObj)) : null,
        activeModelRun: stateManager.activeModelRun || null,
        currentDate: stateManager.currentDate || null,
        currentCycle: stateManager.currentCycle || null,

        radarSnapshot: radarSnap,
        stepIndex: curIdx,
        stepLabel: isRadar ? (radarState.frames?.[curIdx]?.label || `Frame ${curIdx + 1}`) : formatStepLabel(curStepVal),
        availableSteps: isRadar
            ? (radarState.frames || []).map((f, i) => ({ index: i, label: f.label || `Frame ${i + 1}` }))
            : steps.map((s, i) => ({ index: i, label: formatStepLabel(s.step), chunkIndex: s.chunkIndex })),
        forecastPlay: existingScene?.forecastPlay ?? false,
        fromStepIndex: existingScene ? existingScene.fromStepIndex : curIdx,
        toStepIndex: existingScene ? existingScene.toStepIndex : defaultToIdx,
        forecastFps: existingScene?.forecastFps ?? 4,
        forecastLoop: existingScene?.forecastLoop ?? true,

        view: stateManager.activeView || '2d',
        camera: {
            center: [c.lng, c.lat],
            zoom: mapRef ? mapRef.getZoom() : 3.8,
            bearing: mapRef ? mapRef.getBearing() : 0,
            pitch: mapRef ? mapRef.getPitch() : 0
        },
        cameraMotion: existingScene?.cameraMotion || 'still',
        cameraAnim: existingScene?.cameraAnim
            ? JSON.parse(JSON.stringify(existingScene.cameraAnim))
            : {
                pushEnabled: false,
                driftEnabled: false,
                endZoom: null,
                pushCurve: 'variable',
                pushExp: 2.2,
                driftPath: 'smooth',
                driftCurve: 'dynamic',
                driftExp: 2.2,
                waypoints: []
            },
        whenDone: existingScene?.whenDone || 'keep',

        theme: stateManager.currentTheme || 'dark',
        units: stateManager.currentUnits || 'imperial',
        basemapPreset: stateManager.activeBasemapPreset || 'default',
        basemapOverrides: stateManager.basemapOverrides ? JSON.parse(JSON.stringify(stateManager.basemapOverrides)) : null,

        highlightSnapshot: getHighlightSnapshot(),
        legendSnapshot: getLegendSnapshot(),
        drawings: getDrawingsSnapshot(),
        thumbnail: captureCurrentThumbnail(),

        transitionIn: existingScene?.transitionIn
            ? JSON.parse(JSON.stringify(existingScene.transitionIn))
            : {
                type: scenes.length === 0 ? 'cut' : 'panplay',
                duration: 2.0,
                pullBack: 2.0,
                midpoint: null
            }
    };

    return base;
}

export function saveCurrentViewAsNewScene() {
    const newScene = captureSceneSnapshot(null);
    scenes.push(newScene);
    selectedItem = { kind: 'scene', sceneId: newScene.id };
    const segs = getMovieTimelineSegments();
    const match = segs.find((s) => s.kind === 'scene' && s.sceneId === newScene.id);
    if (match) playheadSec = match.start;
    notifyChange();
    return newScene;
}

export function updateSceneFromCurrentMap(sceneId) {
    const idx = scenes.findIndex((s) => s.id === sceneId);
    if (idx === -1) return null;
    scenes[idx] = captureSceneSnapshot(scenes[idx]);
    notifyChange();
    return scenes[idx];
}

export function duplicateScene(sceneId) {
    const idx = scenes.findIndex((s) => s.id === sceneId);
    if (idx === -1) return null;
    const copy = JSON.parse(JSON.stringify(scenes[idx]));
    copy.id = `scene_${++sceneCounter}`;
    copy.name = `${copy.name} (Copy)`;
    scenes.splice(idx + 1, 0, copy);
    selectedItem = { kind: 'scene', sceneId: copy.id };
    notifyChange();
    return copy;
}

export function deleteScene(sceneId) {
    const idx = scenes.findIndex((s) => s.id === sceneId);
    if (idx === -1) return;
    scenes.splice(idx, 1);
    if (scenes.length === 0) {
        selectedItem = { kind: 'scene', sceneId: null };
        playheadSec = 0;
    } else {
        const nextIdx = Math.min(idx, scenes.length - 1);
        selectedItem = { kind: 'scene', sceneId: scenes[nextIdx].id };
    }
    notifyChange();
}

export function reorderScenes(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= scenes.length || toIdx >= scenes.length) return;
    const [moved] = scenes.splice(fromIdx, 1);
    scenes.splice(toIdx, 0, moved);
    notifyChange();
}

export function updateSceneProp(sceneId, patch = {}) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    Object.assign(scene, patch);
    notifyChange();
}

export function updateSceneTransition(sceneId, patch = {}) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    scene.transitionIn = { ...(scene.transitionIn || {}), ...patch };
    notifyChange();
}

/* =========================================================================
   TIME BAR SEGMENTS & DURATION MATH
   ========================================================================= */

export function getMovieTimelineSegments() {
    const segs = [];
    let cursor = 0;
    scenes.forEach((scene, idx) => {
        if (idx > 0 && scene.transitionIn && scene.transitionIn.type !== 'cut' && (scene.transitionIn.duration || 0) > 0) {
            const td = Math.max(0.2, Number(scene.transitionIn.duration) || 0);
            segs.push({
                kind: 'transition',
                sceneIndex: idx,
                sceneId: scene.id,
                start: cursor,
                end: cursor + td,
                duration: td,
                transition: scene.transitionIn
            });
            cursor += td;
        }
        const sd = Math.max(0.1, Number(scene.duration) || 6);
        segs.push({
            kind: 'scene',
            sceneIndex: idx,
            sceneId: scene.id,
            start: cursor,
            end: cursor + sd,
            duration: sd,
            scene
        });
        cursor += sd;
    });
    return segs;
}

export function getMovieTotalDuration() {
    const segs = getMovieTimelineSegments();
    return segs.length > 0 ? segs[segs.length - 1].end : 0;
}

/* =========================================================================
   ROLLING CHUNK MEMORY RESTORE (Current + Next Scene Only)
   ========================================================================= */

function getChunkIndicesForScene(scene, steps) {
    if (!scene || !steps || steps.length === 0) return [];
    const set = new Set();
    if (scene.forecastPlay) {
        const a = Math.max(0, Math.min(steps.length - 1, scene.fromStepIndex ?? 0));
        const b = Math.max(a, Math.min(steps.length - 1, scene.toStepIndex ?? a));
        for (let i = a; i <= b; i++) {
            if (steps[i]?.chunkIndex !== undefined) set.add(steps[i].chunkIndex);
        }
    } else {
        const idx = Math.max(0, Math.min(steps.length - 1, scene.stepIndex ?? 0));
        if (steps[idx]?.chunkIndex !== undefined) set.add(steps[idx].chunkIndex);
    }
    return Array.from(set);
}

function clearStagedNext() {
    if (stagingAbortCtrl) {
        try { stagingAbortCtrl.abort(); } catch (e) {}
        stagingAbortCtrl = null;
    }
    if (stagedNext) {
        disposeStagedAssets(stagedNext);
        stagedNext = null;
    }
}

function getNeededStepIndices(scene) {
    if (!scene) return [0];
    if (!scene.forecastPlay) return [scene.stepIndex ?? 0];
    const from = scene.fromStepIndex ?? 0;
    const to = scene.toStepIndex ?? from;
    const out = [];
    for (let i = from; i <= to; i++) out.push(i);
    return out.length > 0 ? out : [0];
}

function stageNextSceneInBackground(nextScene) {
    if (!nextScene || nextScene.mode === 'radar') {
        clearStagedNext();
        return;
    }

    // Pre-compute Highlight turf.union in background (0ms swap later!)
    if (nextScene.highlightSnapshot?.keys?.length > 0) {
        precomputeHighlightSnapshot(nextScene.highlightSnapshot).catch(() => {});
    }

    const sameAsCurrent =
        stateManager.activeModel === nextScene.model &&
        stateManager.activeParam === nextScene.param &&
        (stateManager.activeModelRun || null) === (nextScene.activeModelRun || null) &&
        stateManager.manifest;

    if (sameAsCurrent) {
        const steps = stateManager.globalSteps || [];
        const chunks = getChunkIndicesForScene(nextScene, steps);
        const gen = stateManager.loadGeneration;
        chunks.forEach((cIdx) => {
            if (!stateManager.loadedChunkBitmaps[cIdx]) {
                loadChunkBitmap(cIdx, gen).then((bmp) => {
                    if (gen === stateManager.loadGeneration) {
                        getShaderLayer()?.preloadChunkTexture?.(cIdx, bmp);
                    }
                }).catch(() => {});
            }
        });
        return;
    }

    if (stagedNext && stagedNext.sceneId === nextScene.id) return;

    clearStagedNext();
    stagingAbortCtrl = new AbortController();
    const signal = stagingAbortCtrl.signal;
    const needed = getNeededStepIndices(nextScene);

    stageManifestAndChunks(nextScene.runObj, nextScene.model, nextScene.param, needed, signal)
        .then(async (res) => {
            if (!res || signal.aborted) {
                disposeStagedAssets(res);
                return;
            }
            const contourAsset = await stageContourAsset(res.manifest, nextScene.model, nextScene.param, nextScene.runObj, signal).catch(() => null);
            if (signal.aborted) {
                disposeStagedAssets(res);
                return;
            }
            stagedNext = { ...res, contourAsset, sceneId: nextScene.id };
        })
        .catch(() => {});
}

function scenesDifferVisually(a, b) {
    if (!a || !b) return false;
    if (a.mode !== b.mode) return true;
    if (a.mode === 'radar') {
        const ra = a.radarSnapshot || {};
        const rb = b.radarSnapshot || {};
        if (ra.viewType !== rb.viewType || ra.stationId !== rb.stationId || ra.product !== rb.product) return true;
    }
    if (a.view !== b.view) return true;
    if (a.model !== b.model || a.param !== b.param || (a.activeModelRun || null) !== (b.activeModelRun || null)) return true;
    if (a.basemapPreset !== b.basemapPreset || a.theme !== b.theme) return true;
    if (JSON.stringify(a.basemapOverrides || null) !== JSON.stringify(b.basemapOverrides || null)) return true;
    if (JSON.stringify(a.highlightSnapshot || null) !== JSON.stringify(b.highlightSnapshot || null)) return true;
    return false;
}

export async function restoreSceneToMap(scene, nextScene = null, opts = {}) {
    if (!scene || isRestoring) return;
    isRestoring = true;

    try {
        // 1. Theme, Basemap Preset & Units
        const targetPreset = scene.basemapPreset || 'default';
        stateManager.activeBasemapPreset = targetPreset;
        stateManager.basemapOverrides = scene.basemapOverrides
            ? JSON.parse(JSON.stringify(scene.basemapOverrides))
            : null;

        if (stateManager.currentTheme !== scene.theme) {
            stateManager.currentTheme = scene.theme;
            const themeBtn = document.getElementById('btn-theme-toggle');
            if (themeBtn) themeBtn.classList.toggle('light-mode', scene.theme === 'light');
            await applyTheme(scene.theme);
            if (mapRef && !mapRef.isStyleLoaded()) {
                await new Promise((res) => {
                    let done = false;
                    const finish = () => { if (!done) { done = true; res(); } };
                    mapRef.once('style.load', finish);
                    setTimeout(finish, 1400);
                });
            }
        }
        if (stateManager.currentUnits !== scene.units) {
            stateManager.currentUnits = scene.units;
            const unitBtn = document.getElementById('btn-unit-toggle');
            if (unitBtn) {
                unitBtn.classList.toggle('metric-mode', scene.units === 'metric');
                unitBtn.setAttribute('aria-checked', String(scene.units === 'metric'));
            }
        }

        // 2. Basemap Style, Overrides & City Labels (await style load if style URL changed)
        let targetStyleUrl;
        if (targetPreset === 'satellite') {
            targetStyleUrl = './config/map_style_satellite.json';
        } else if (targetPreset === 'street') {
            targetStyleUrl = './config/map_style_street.json';
        } else if (scene.mode === 'radar') {
            targetStyleUrl = './config/style_radar.json';
        } else {
            targetStyleUrl = scene.theme === 'dark'
                ? (scene.paramConfig?.map_style_dark || './config/style_dark.json')
                : (scene.paramConfig?.map_style_light || scene.paramConfig?.map_style || './config/map_style_light.json');
        }

        if (stateManager.currentMapStyle !== targetStyleUrl) {
            const styleDone = new Promise((res) => {
                let done = false;
                const finish = () => { if (!done) { done = true; res(); } };
                mapRef?.once?.('style.load', finish);
                setTimeout(finish, 1400);
            });
            updateBasemapStyle(targetStyleUrl, true);
            await styleDone;
        }
        try {
            if (mapRef) setBasemapLabelsVisibility(mapRef, scene.mode === 'radar');
            applyBasemapOverrides();
            syncBasemapEditorTheme(stateManager.currentTheme || 'dark');
            syncBasemapColorInputs();
        } catch (e) {}
        
        // 3. View (2D / 3D / Polar) & Camera
        if (stateManager.activeView !== scene.view) {
            applyView(scene.view);
            document.querySelectorAll('.view-option-btn').forEach((b) => {
                b.classList.toggle('active', b.getAttribute('data-view') === scene.view);
            });
        }
        if (!opts.skipCamera && mapRef && scene.camera) {
            mapRef.jumpTo(scene.camera);
        }

        // 4. Mode & Data Restore (Supports Model <-> Radar Composite / Local transitions!)
        const targetMode = scene.mode || 'modelViewer';
        if (stateManager.activeMode !== targetMode) {
            if (targetMode === 'radar') {
                await switchAppMode('radar');
                if (!opts.skipCamera && mapRef && scene.camera) {
                    mapRef.jumpTo(scene.camera);
                }
            } else {
                destroyRadarMode(mapRef);
                stateManager.activeMode = 'modelViewer';
                document.querySelectorAll('.mode-nav-btn').forEach((b) => {
                    b.classList.toggle('active', b.dataset.mode === 'modelViewer');
                });
                const radarTools = document.getElementById('radar-tools-container');
                if (radarTools) radarTools.style.display = 'none';
                const desktopCats = document.getElementById('desktop-param-categories');
                if (desktopCats) desktopCats.style.display = 'flex';
                const paramBtn = document.getElementById('btn-param-menu');
                if (paramBtn) paramBtn.style.display = 'none';
                try { initCityOverlay(mapRef); } catch (e) {}
            }
        }

        if (targetMode === 'radar') {
            if (scene.radarSnapshot) {
                const startFrame = scene.forecastPlay ? (scene.fromStepIndex ?? scene.stepIndex ?? 0) : (scene.stepIndex ?? 0);
                await loadRadarSnapshot({ ...scene.radarSnapshot, activeFrameIndex: startFrame });
            }
        } else {
            const sameManifest =
                stateManager.activeModel === scene.model &&
                stateManager.activeParam === scene.param &&
                (stateManager.activeModelRun || null) === (scene.activeModelRun || null) &&
                stateManager.manifest;

            if (!sameManifest) {
            const useStaged = stagedNext &&
                stagedNext.model === scene.model &&
                stagedNext.param === scene.param &&
                (stagedNext.activeModelRun || null) === (scene.activeModelRun || null);

            const stagedSnapshot = useStaged ? stagedNext : null;
            if (useStaged) stagedNext = null; // Prevent purge/dispose from touching transferred bitmaps

            purgeAllAppMemory(getShaderLayer());
            const thisGen = stateManager.loadGeneration;

            stateManager.activeModel = scene.model;
            stateManager.activeParam = scene.param;
            stateManager.paramConfig = scene.paramConfig ? JSON.parse(JSON.stringify(scene.paramConfig)) : stateManager.paramConfig;
            stateManager.activeShader = scene.shader;
            stateManager.activeRunObj = scene.runObj ? JSON.parse(JSON.stringify(scene.runObj)) : null;
            stateManager.activeModelRun = scene.activeModelRun || null;
            stateManager.currentDate = scene.currentDate || null;
            stateManager.currentCycle = scene.currentCycle || null;

            if (stagedSnapshot) {
                stateManager.manifest = stagedSnapshot.manifest;
                stateManager.globalSteps = stagedSnapshot.globalSteps;
                stateManager.initTime = stagedSnapshot.manifest.init_time || stagedSnapshot.manifest.run_time || stagedSnapshot.manifest.time;
                for (const cKey of Object.keys(stagedSnapshot.bitmaps || {})) {
                    stateManager.loadedChunkBitmaps[cKey] = stagedSnapshot.bitmaps[cKey];
                    if (stagedSnapshot.rawBytes?.[cKey]) stateManager.chunkPixelData[cKey] = stagedSnapshot.rawBytes[cKey];
                }
            } else {
                await fetchManifest(stateManager.activeRunObj, stateManager.activeModel, stateManager.activeParam);
                if (thisGen !== stateManager.loadGeneration) return;
            }

            initLayer(scene.shader);
            if (stagedSnapshot?.contourAsset) {
                injectStagedContourAsset(stagedSnapshot.contourAsset);
            }
            syncModelRunDropdown();
            syncTimelineWithManifest();
        }

        // Rolling chunk eviction (only keep chunks for THIS scene + next scene if same manifest)
        const steps = stateManager.globalSteps || [];
        const neededNow = getChunkIndicesForScene(scene, steps);
        const sameNextManifest = nextScene &&
            nextScene.model === scene.model &&
            nextScene.param === scene.param &&
            (nextScene.activeModelRun || null) === (scene.activeModelRun || null);
        const neededNext = sameNextManifest ? getChunkIndicesForScene(nextScene, steps) : [];

        const keepSet = Array.from(new Set([...neededNow, ...neededNext]));
        evictUnusedChunks(keepSet, getShaderLayer());

        const gen = stateManager.loadGeneration;
        const targetStep = scene.forecastPlay ? (scene.fromStepIndex ?? scene.stepIndex) : scene.stepIndex;
        const clampedStep = Math.max(0, Math.min(steps.length - 1, targetStep || 0));
        const targetChunk = steps[clampedStep]?.chunkIndex ?? 0;

        if (!stateManager.loadedChunkBitmaps[targetChunk]) {
            const bmp = await loadChunkBitmap(targetChunk, gen);
            const layer = getShaderLayer();
            if (layer && gen === stateManager.loadGeneration) {
                layer.preloadChunkTexture(targetChunk, bmp);
            }
        }

        setStepIndex(clampedStep);
            await renderFrame(clampedStep);
            updateSliderTrackAndBounds();
        }

        // 5. Highlight, Legend & Drawings (forPlayback keeps future drawings hidden until t=0!)
        if (scene.highlightSnapshot) {
            await loadHighlightSnapshot(scene.highlightSnapshot);
        }
        if (scene.legendSnapshot && scene.legendSnapshot !== getLegendSnapshot()) {
            loadLegendSnapshot(scene.legendSnapshot);
        }
        updateLegendOverlay();

        if (opts.forPlayback) {
            setDrawPlaybackState(true, 0, scene.drawings || []);
            // Quietly pre-stage the NEXT scene in the background while THIS scene plays
            stageNextSceneInBackground(nextScene);
        } else {
            loadDrawingsSnapshot(scene.drawings || []);
        }
    } finally {
        isRestoring = false;
    }
}

/* =========================================================================
   PHASE 2: SCENE PREVIEW (16:9 Matte + Red PREVIEW Tag + Camera/Forecast/Draw)
   ========================================================================= */

export function isScenePreviewing() {
    return previewState.active;
}

function ensurePreviewMatte() {
    if (previewState.matteEl) return previewState.matteEl;
    const el = document.createElement('div');
    el.id = 'movie-preview-matte';
    el.className = 'movie-preview-matte';
    el.style.display = 'none';
    el.innerHTML = `
        <div class="mv-matte-shade is-top"></div>
        <div class="mv-matte-shade is-bottom"></div>
        <div class="mv-matte-shade is-left"></div>
        <div class="mv-matte-shade is-right"></div>
        <div id="mv-matte-frame" class="mv-matte-frame">
            <div class="mv-preview-hud">
                <span class="mv-preview-badge">● PREVIEW</span>
                <span id="mv-preview-timer" class="mv-preview-timer">0:00.0 / 0:06.0</span>
                <span id="mv-preview-hint" class="mv-preview-hint" style="display: none;">Waiting · Click Stop preview</span>
            </div>
        </div>
    `;
    document.body.appendChild(el);
    previewState.matteEl = el;
    return el;
}

function ensureTransitionCanvas() {
    if (transCanvas) return transCanvas;
    transCanvas = document.createElement('canvas');
    transCanvas.id = 'movie-transition-canvas';
    transCanvas.className = 'movie-transition-canvas';
    transCanvas.style.display = 'none';
    document.body.appendChild(transCanvas);
    transCtx = transCanvas.getContext('2d');
    return transCanvas;
}

function captureTransitionSnapshot() {
    if (!mapRef) return null;
    try {
        const cvs = ensureTransitionCanvas();
        const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
        const w = Math.round(window.innerWidth / z);
        const h = Math.round(window.innerHeight / z);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (cvs.width !== w * dpr || cvs.height !== h * dpr) {
            cvs.width = w * dpr;
            cvs.height = h * dpr;
        }

        transCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        transCtx.clearRect(0, 0, w, h);

        if (typeof mapRef._render === 'function') {
            try { mapRef._render(); } catch (e) {}
        }
        if (stateManager.activeView === '3d') {
            transCtx.drawImage(getGlobeStarCanvas(w, h), 0, 0, w, h);
            const haloCvs = document.getElementById('globe-atmosphere-halo');
            if (haloCvs && haloCvs.style.display !== 'none' && haloCvs.width > 0 && haloCvs.height > 0) {
                transCtx.drawImage(haloCvs, 0, 0, w, h);
            }
        }
        const mapCvs = mapRef.getCanvas();
        if (mapCvs && mapCvs.width > 0 && mapCvs.height > 0) {
            transCtx.drawImage(mapCvs, 0, 0, w, h);
        }
        const drawCvs = getDrawCanvasElement();
        if (drawCvs && drawCvs.width > 0 && drawCvs.height > 0) {
            transCtx.drawImage(drawCvs, 0, 0, w, h);
        }
        return cvs;
    } catch (e) {
        return null;
    }
}

export function hideTransitionCanvas() {
    if (transCanvas) transCanvas.style.display = 'none';
}

function renderTransitionVisual(type, progress) {
    if (!transCanvas || !transCtx || progress >= 1) {
        hideTransitionCanvas();
        return;
    }
    const t = Math.max(0, Math.min(1, progress));
    transCanvas.style.display = 'block';

    if (type === 'fade') {
        transCanvas.style.opacity = String(1 - t);
        transCanvas.style.transform = 'none';
        transCanvas.style.clipPath = 'none';
    } else if (type === 'slide') {
        transCanvas.style.opacity = '1';
        transCanvas.style.transform = `translateX(${-t * 100}%)`;
        transCanvas.style.clipPath = 'none';
    } else if (type === 'wipe') {
        transCanvas.style.opacity = '1';
        transCanvas.style.transform = 'none';
        transCanvas.style.clipPath = `polygon(${t * 100}% 0, 100% 0, 100% 100%, ${t * 100}% 100%)`;
    } else {
        hideTransitionCanvas();
    }
}

function layoutPreviewMatte() {
    const matte = ensurePreviewMatte();
    const isDesktop = window.innerWidth >= 1024;
    const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;

    const areaLeft = isDesktop ? 48 : 0;
    const areaTop = isDesktop ? 134 : 68;
    const areaBottom = document.body.classList.contains('movie-mode-open') ? (isDesktop ? 293 : 285) : 48;
    const areaW = Math.max(160, vw - areaLeft);
    const areaH = Math.max(90, vh - areaTop - areaBottom);

    const isPortraitMobile = !isDesktop && vh > vw;
    let frameW, frameH;
    if (isPortraitMobile) {
        // 🌟 9:16 Vertical Matte for mobile portrait preview
        frameH = areaH;
        frameW = frameH * (9 / 16);
        if (frameW > areaW) {
            frameW = areaW;
            frameH = frameW * (16 / 9);
        }
    } else {
        frameW = areaW;
        frameH = frameW * (9 / 16);
        if (frameH > areaH) {
            frameH = areaH;
            frameW = frameH * (16 / 9);
        }
    }

    const fx = areaLeft + (areaW - frameW) / 2;
    const fy = areaTop + (areaH - frameH) / 2;

    const topShade = matte.querySelector('.is-top');
    const botShade = matte.querySelector('.is-bottom');
    const leftShade = matte.querySelector('.is-left');
    const rightShade = matte.querySelector('.is-right');
    const frameEl = matte.querySelector('#mv-matte-frame');

    if (topShade) topShade.style.cssText = `left:${areaLeft}px;top:${areaTop}px;width:${areaW}px;height:${Math.max(0, fy - areaTop)}px;`;
    if (botShade) botShade.style.cssText = `left:${areaLeft}px;top:${fy + frameH}px;width:${areaW}px;height:${Math.max(0, areaTop + areaH - (fy + frameH))}px;`;
    if (leftShade) leftShade.style.cssText = `left:${areaLeft}px;top:${fy}px;width:${Math.max(0, fx - areaLeft)}px;height:${frameH}px;`;
    if (rightShade) rightShade.style.cssText = `left:${fx + frameW}px;top:${fy}px;width:${Math.max(0, areaLeft + areaW - (fx + frameW))}px;height:${frameH}px;`;
    if (frameEl) frameEl.style.cssText = `left:${fx}px;top:${fy}px;width:${frameW}px;height:${frameH}px;`;
}

export function getDefaultFlyMidpoint(prevCam, nextCam) {
    const c0 = prevCam.center || [-96.5, 38.5];
    const c1 = nextCam.center || [-96.5, 38.5];
    const midLng = (c0[0] + c1[0]) / 2;
    const midLat = (c0[1] + c1[1]) / 2 + Math.max(2, Math.abs(c1[0] - c0[0]) * 0.12);
    return [midLng, midLat];
}

function applyFlyCamera(prevCam, nextCam, midpoint, pullBack, t) {
    if (!mapRef) return;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const c0 = prevCam.center || [-96.5, 38.5];
    const c1 = nextCam.center || [-96.5, 38.5];
    const mp = midpoint || getDefaultFlyMidpoint(prevCam, nextCam);

    // Quadratic Bezier arc in Geo space
    const u = 1 - ease;
    const lng = u * u * c0[0] + 2 * u * ease * mp[0] + ease * ease * c1[0];
    const lat = u * u * c0[1] + 2 * u * ease * mp[1] + ease * ease * c1[1];

    // Parabolic Zoom Pull-Back: zooms out at peak (t=0.5) for sweeping regional context
    const zBase = (1 - ease) * prevCam.zoom + ease * nextCam.zoom;
    const pb = Math.max(0.5, Number(pullBack) || 2.0);
    const zPeak = 4 * ease * (1 - ease) * pb;
    const zoom = Math.max(1.2, zBase - zPeak);

    const bearing = (1 - ease) * (prevCam.bearing || 0) + ease * (nextCam.bearing || 0);
    const pitch = (1 - ease) * (prevCam.pitch || 0) + ease * (nextCam.pitch || 0);

    mapRef.jumpTo({ center: [lng, lat], zoom, bearing, pitch });
}

export function evalSpeedCurve(t, mode = 'dynamic', exp = 2.2) {
    const c = Math.max(0, Math.min(1, Number(t) || 0));
    if (mode === 'linear') return c;
    if (mode === 'exponential') {
        const p = Math.max(0.2, Math.min(6.0, Number(exp) || 2.2));
        return Math.pow(c, p);
    }
    return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function lngLatToMercPt(lng, lat) {
    const cLat = Math.max(-85, Math.min(85, lat));
    return {
        x: (lng + 180) / 360,
        y: 0.5 - Math.log(Math.tan(Math.PI / 4 + (cLat * Math.PI) / 360)) / (2 * Math.PI)
    };
}

function mercPtToLngLat(x, y) {
    const lng = x * 360 - 180;
    const lat = (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) * (180 / Math.PI);
    return [lng, lat];
}

function catmullRom1D(v0, v1, v2, v3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
        (2 * v1) +
        (-v0 + v2) * t +
        (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
        (-v0 + 3 * v1 - 3 * v2 + v3) * t3
    );
}

export function buildCameraPathSampler(waypoints = [], smooth = true) {
    if (!Array.isArray(waypoints) || waypoints.length < 2) return null;

    const mPts = waypoints.map((wp) => {
        const m = lngLatToMercPt(wp.lng, wp.lat);
        return { x: m.x, y: m.y, zoom: Number(wp.zoom) };
    });

    const samples = [];
    const n = mPts.length;
    const stepsPerSeg = smooth ? 28 : 1;

    for (let i = 0; i < n - 1; i++) {
        const p0 = mPts[Math.max(0, i - 1)];
        const p1 = mPts[i];
        const p2 = mPts[i + 1];
        const p3 = mPts[Math.min(n - 1, i + 2)];

        for (let s = 0; s < stepsPerSeg; s++) {
            const st = s / stepsPerSeg;
            let x, y, z;
            if (smooth) {
                x = catmullRom1D(p0.x, p1.x, p2.x, p3.x, st);
                y = catmullRom1D(p0.y, p1.y, p2.y, p3.y, st);
                const zRaw = catmullRom1D(p0.zoom, p1.zoom, p2.zoom, p3.zoom, st);
                const zMin = Math.min(p1.zoom, p2.zoom);
                const zMax = Math.max(p1.zoom, p2.zoom);
                z = Math.max(zMin, Math.min(zMax, zRaw));
            } else {
                x = p1.x + (p2.x - p1.x) * st;
                y = p1.y + (p2.y - p1.y) * st;
                z = p1.zoom + (p2.zoom - p1.zoom) * st;
            }
            samples.push({ x, y, zoom: z, dist: 0 });
        }
    }
    samples.push({ x: mPts[n - 1].x, y: mPts[n - 1].y, zoom: mPts[n - 1].zoom, dist: 0 });

    let totalLen = 0;
    for (let i = 1; i < samples.length; i++) {
        totalLen += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
        samples[i].dist = totalLen;
    }

    const sampleAt = (u) => {
        const cu = Math.max(0, Math.min(1, u));
        if (totalLen <= 1e-9) {
            const last = samples[0];
            return { center: mercPtToLngLat(last.x, last.y), zoom: last.zoom };
        }
        const targetDist = cu * totalLen;
        let lo = 0;
        let hi = samples.length - 1;
        while (lo < hi - 1) {
            const mid = (lo + hi) >> 1;
            if (samples[mid].dist <= targetDist) lo = mid;
            else hi = mid;
        }
        const a = samples[lo];
        const b = samples[hi];
        const segD = b.dist - a.dist;
        const frac = segD > 1e-9 ? (targetDist - a.dist) / segD : 0;
        const x = a.x + (b.x - a.x) * frac;
        const y = a.y + (b.y - a.y) * frac;
        const z = a.zoom + (b.zoom - a.zoom) * frac;
        return { center: mercPtToLngLat(x, y), zoom: z };
    };

    return {
        lngLatSamples: samples.map((s) => mercPtToLngLat(s.x, s.y)),
        totalLen,
        sampleAt
    };
}

export function getSceneCameraAnim(scene) {
    if (!scene) return null;
    const base = scene.camera || { center: [-96.5, 38.5], zoom: 3.8 };
    const ca = scene.cameraAnim || {};
    const pushEnabled = ca.pushEnabled !== undefined ? Boolean(ca.pushEnabled) : (scene.cameraMotion === 'push' || scene.cameraMotion === 'both');
    const driftEnabled = ca.driftEnabled !== undefined ? Boolean(ca.driftEnabled) : (scene.cameraMotion === 'drift' || scene.cameraMotion === 'both');
    return {
        pushEnabled,
        driftEnabled,
        endZoom: Number.isFinite(ca.endZoom) ? ca.endZoom : (base.zoom + 0.55),
        pushCurve: ca.pushCurve || 'variable',
        pushExp: Number.isFinite(ca.pushExp) ? ca.pushExp : 2.2,
        driftPath: ca.driftPath || 'smooth',
        driftCurve: ca.driftCurve || 'dynamic',
        driftExp: Number.isFinite(ca.driftExp) ? ca.driftExp : 2.2,
        waypoints: Array.isArray(ca.waypoints) ? ca.waypoints : []
    };
}

export function applyCameraAtProgress(scene, progress) {
    if (!mapRef || !scene?.camera) return;
    const anim = getSceneCameraAnim(scene);
    if (!anim.pushEnabled && !anim.driftEnabled) return;

    const t = Math.max(0, Math.min(1, progress));
    const base = scene.camera;

    if (anim.driftEnabled) {
        const u = evalSpeedCurve(t, anim.driftCurve, anim.driftExp);
        if (anim.waypoints && anim.waypoints.length >= 2) {
            const sampler = buildCameraPathSampler(anim.waypoints, anim.driftPath !== 'rigid');
            if (sampler) {
                const pt = sampler.sampleAt(u);
                const z = anim.pushEnabled ? pt.zoom : base.zoom;
                mapRef.jumpTo({
                    center: pt.center,
                    zoom: z,
                    bearing: base.bearing,
                    pitch: base.pitch
                });
                return;
            }
        }
        // Fallback if Drift has < 2 waypoints configured
        const spanDeg = 45 / Math.pow(2, Math.max(0, base.zoom - 2));
        const z = anim.pushEnabled
            ? base.zoom + (anim.endZoom - base.zoom) * evalSpeedCurve(t, anim.pushCurve, anim.pushExp)
            : base.zoom;
        mapRef.jumpTo({
            center: [base.center[0] + spanDeg * 0.16 * u, base.center[1]],
            zoom: z,
            bearing: base.bearing,
            pitch: base.pitch
        });
        return;
    }

    if (anim.pushEnabled) {
        const u = evalSpeedCurve(t, anim.pushCurve, anim.pushExp);
        const z = base.zoom + (anim.endZoom - base.zoom) * u;
        mapRef.jumpTo({
            center: base.center,
            zoom: z,
            bearing: base.bearing,
            pitch: base.pitch
        });
    }
}

export function stopMoviePlayback(restoreCurrent = true) {
    if (previewState.rafId) {
        cancelAnimationFrame(previewState.rafId);
        previewState.rafId = null;
    }
    const wasActive = previewState.active;
    const prevSceneId = previewState.sceneId;

    previewState.active = false;
    previewState.mode = 'scene';
    previewState.sceneId = null;
    previewState.isWaitingForSpace = false;
    previewState.spaceResumeFn = null;

    if (previewState.matteEl) previewState.matteEl.style.display = 'none';
    hideTransitionCanvas();
    setDrawPlaybackState(false, 0, null);
    stateManager.globeFoldRange = null;
    stateManager.globeFoldTransition = null;

    if (wasActive && restoreCurrent && prevSceneId) {
        const sc = scenes.find((s) => s.id === prevSceneId);
        if (sc) {
            applyView(sc.view);
            if (mapRef && sc.camera) mapRef.jumpTo(sc.camera);
            setStepIndex(sc.stepIndex || 0);
            renderFrame(sc.stepIndex || 0);
        }
    }
    notifyChange();
}

export function isWaitingForSpaceToContinue() {
    return Boolean(previewState.active && previewState.isWaitingForSpace);
}

export function advanceMovieIfWaiting() {
    if (previewState.active && previewState.isWaitingForSpace && typeof previewState.spaceResumeFn === 'function') {
        previewState.isWaitingForSpace = false;
        const resume = previewState.spaceResumeFn;
        previewState.spaceResumeFn = null;
        resume();
        return true;
    }
    return false;
}

export async function startScenePreview(scene) {
    if (!scene) return;
    stopMoviePlayback(false);

    const idx = scenes.findIndex((s) => s.id === scene.id);
    await restoreSceneToMap(scene, scenes[idx + 1] || null, { forPlayback: true });
    await new Promise((r) => requestAnimationFrame(r));

    previewState.active = true;
    previewState.mode = 'scene';
    previewState.sceneId = scene.id;

    const matte = ensurePreviewMatte();
    layoutPreviewMatte();
    matte.style.display = 'block';

    const timerEl = matte.querySelector('#mv-preview-timer');
    const hintEl = matte.querySelector('#mv-preview-hint');
    if (hintEl) hintEl.style.display = 'none';

    const segs = getMovieTimelineSegments();
    const sceneSeg = segs.find((s) => s.kind === 'scene' && s.sceneId === scene.id);
    const sceneStartOnTimeline = sceneSeg ? sceneSeg.start : 0;
    const dur = Math.max(0.1, Number(scene.duration) || 6);
    const startMs = performance.now();
    let lastShownStep = -1;

    notifyChange();

    const tick = (now) => {
        if (!previewState.active) return;
        const rawElapsed = (now - startMs) / 1000;
        const clampedElapsed = Math.min(dur, rawElapsed);
        const p = clampedElapsed / dur;

        if (timerEl) {
            const m = Math.floor(clampedElapsed / 60);
            const s = (clampedElapsed % 60).toFixed(1).padStart(4, '0');
            const tm = Math.floor(dur / 60);
            const ts = (dur % 60).toFixed(1).padStart(4, '0');
            timerEl.textContent = `${m}:${s} / ${tm}:${ts}`;
        }
        if (hintEl) {
            hintEl.style.display = rawElapsed >= dur ? 'inline-block' : 'none';
        }

        playheadSec = sceneStartOnTimeline + clampedElapsed;
        updateLivePlayheadUI();

        applyCameraAtProgress(scene, p);

        if (scene.forecastPlay) {
            const maxSteps = scene.mode === 'radar'
                ? (radarState.frames?.length || 12)
                : (stateManager.globalSteps?.length || 1);
            const fromIdx = Math.max(0, Math.min(maxSteps - 1, scene.fromStepIndex ?? 0));
            const toIdx = Math.max(fromIdx, Math.min(maxSteps - 1, scene.toStepIndex ?? fromIdx));
            const count = Math.max(1, toIdx - fromIdx + 1);
            const fps = Math.max(1, Number(scene.forecastFps) || 4);
            const effElapsed = (rawElapsed >= dur && scene.whenDone === 'wait' && scene.forecastLoop) ? rawElapsed : clampedElapsed;
            const stepOffset = scene.forecastLoop ? (Math.floor(effElapsed * fps) % count) : Math.min(count - 1, Math.floor(effElapsed * fps));
            const targetIdx = fromIdx + stepOffset;

            if (targetIdx !== lastShownStep) {
                lastShownStep = targetIdx;
                if (scene.mode === 'radar') {
                    setRadarFrame(targetIdx, false);
                } else {
                    setStepIndex(targetIdx);
                    renderFrame(targetIdx);
                }
            }
        }

        setDrawPlaybackState(true, clampedElapsed, scene.drawings || []);
        previewState.rafId = requestAnimationFrame(tick);
    };

    previewState.rafId = requestAnimationFrame(tick);
}

function updateLivePlayheadUI() {
    const playheadEl = document.getElementById('mv-playhead');
    const total = Math.max(1, getMovieTotalDuration());
    if (playheadEl) {
        playheadEl.style.left = `${Math.min(100, (playheadSec / total) * 100).toFixed(3)}%`;
    }
    const topTimer = document.getElementById('movie-timer-readout');
    if (topTimer) {
        const pm = Math.floor(playheadSec / 60);
        const ps = (playheadSec % 60).toFixed(1).padStart(4, '0');
        const gm = Math.floor(total / 60);
        const gs = (total % 60).toFixed(1).padStart(4, '0');
        topTimer.textContent = `${pm}:${ps} / ${gm}:${gs}`;
    }
}

export async function startFullMoviePlayback(fromZero = true) {
    if (scenes.length === 0) return;
    stopMoviePlayback(false);

    previewState.active = true;
    previewState.mode = 'full';
    if (fromZero) playheadSec = 0;
    notifyChange();

    await runFullMovieLoop(0, false);
}

/* =========================================================================
   PHASE 4: FULLSCREEN PRESENTATION MODE
   ========================================================================= */

export function isPresenting() {
    return Boolean(previewState.active && previewState.mode === 'present');
}

export function getCurrentPresentSceneIndex() {
    return previewState.sceneIndex || 0;
}

let blackCurtainEl = null;

function setBlackCurtain(visible, fadeOutMs = 0) {
    if (!blackCurtainEl) {
        blackCurtainEl = document.createElement('div');
        blackCurtainEl.id = 'movie-black-curtain';
        blackCurtainEl.style.cssText = 'position:fixed;inset:0;background:#02040a;z-index:9998;pointer-events:none;opacity:0;transition:opacity 0.35s ease;';
        document.body.appendChild(blackCurtainEl);
    }
    if (visible) {
        blackCurtainEl.style.transition = 'none';
        blackCurtainEl.style.opacity = '1';
        blackCurtainEl.style.display = 'block';
    } else if (fadeOutMs > 0) {
        blackCurtainEl.style.transition = `opacity ${fadeOutMs}ms ease`;
        requestAnimationFrame(() => {
            if (blackCurtainEl) blackCurtainEl.style.opacity = '0';
        });
        setTimeout(() => {
            if (blackCurtainEl && blackCurtainEl.style.opacity === '0') {
                blackCurtainEl.style.display = 'none';
            }
        }, fadeOutMs + 40);
    } else {
        blackCurtainEl.style.display = 'none';
        blackCurtainEl.style.opacity = '0';
    }
}

export async function startPresentation() {
    if (scenes.length === 0) return;
    setBlackCurtain(true);

    try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
        }
    } catch (e) {}

    document.body.classList.add('movie-presenting');
    stopMoviePlayback(false);

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
        mapRef?.resize?.();
        updateLegendOverlay();
    } catch (e) {}

    previewState.active = true;
    previewState.mode = 'present';
    notifyChange();

    await runFullMovieLoop(0, true);
}

export async function stopPresentation() {
    if (document.body.classList.contains('movie-presenting')) {
        document.body.classList.remove('movie-presenting');
    }
    if (isDrawModeActive()) {
        toggleDrawMode(false);
    }
    try {
        if (document.fullscreenElement && document.exitFullscreen) {
            await document.exitFullscreen();
        }
    } catch (e) {}

    setBlackCurtain(false);
    stopMoviePlayback(true);
    requestAnimationFrame(() => {
        try {
            mapRef?.resize?.();
            updateLegendOverlay();
        } catch (e) {}
    });
}

export function jumpToPrevScene() {
    if (!previewState.active || scenes.length === 0) return;
    const targetIdx = Math.max(0, (previewState.sceneIndex || 0) - 1);
    restartMovieAtSceneIndex(targetIdx);
}

export function jumpToNextScene() {
    if (!previewState.active || scenes.length === 0) return;
    if (advanceMovieIfWaiting()) return;
    const targetIdx = Math.min(scenes.length - 1, (previewState.sceneIndex || 0) + 1);
    restartMovieAtSceneIndex(targetIdx);
}

export function togglePresentLiveDrawing() {
    if (!isPresenting()) return;
    toggleDrawMode();
}

async function restartMovieAtSceneIndex(targetIdx) {
    if (typeof previewState.abortFn === 'function') {
        previewState.abortFn();
    }
    stopMoviePlayback(false);
    previewState.active = true;
    previewState.mode = document.body.classList.contains('movie-presenting') ? 'present' : 'full';
    notifyChange();
    await runFullMovieLoop(targetIdx, false);
}

function getFoldProgress(fromView, toView, p) {
    if (fromView === '2d' && toView === '3d') return p;
    if (fromView === '3d' && toView === '2d') return 1 - p;
    return toView === '3d' ? 1 : 0;
}

function buildTransitionDrawings(prevScene, nextScene, p) {
    const prevList = prevScene?.drawings || [];
    const nextIds = new Set((nextScene?.drawings || []).map((d) => d.id));
    const outAlpha = Math.max(0, 1 - p * 2.5);
    const result = [];
    for (const d of prevList) {
        const persists = Boolean(d.id && nextIds.has(d.id));
        if (!persists && outAlpha <= 0.001) continue;
        const baseOp = Number.isFinite(d.opacity) ? d.opacity : (d.type === 'highlighter' ? 0.45 : 1);
        result.push({
            ...d,
            opacity: persists ? baseOp : baseOp * outAlpha
        });
    }
    return result;
}

// Full movie sequence runner shared by Play From Start and Present Mode
async function runFullMovieLoop(startIndex = 0, hideMatteInPresent = false) {
    const isPresent = previewState.mode === 'present';
    const matte = ensurePreviewMatte();

    if (!isPresent) {
        layoutPreviewMatte();
        matte.style.display = 'block';
    } else {
        matte.style.display = 'none';
    }

    const timerEl = matte.querySelector('#mv-preview-timer');
    const hintEl = matte.querySelector('#mv-preview-hint');
    if (hintEl) hintEl.style.display = 'none';

    const totalDur = getMovieTotalDuration();
    let aborted = false;
    previewState.abortFn = () => { aborted = true; };

    for (let i = startIndex; i < scenes.length; i++) {
        if (!previewState.active || aborted) break;

        previewState.sceneIndex = i;
        const scene = scenes[i];
        const nextScene = scenes[i + 1] || null;

        // 1. Transition into scene (if i > 0 and not cut)
        if (i > 0 && scene.transitionIn && scene.transitionIn.type !== 'cut' && (scene.transitionIn.duration || 0) > 0) {
            const tr = scene.transitionIn;
            const trDur = Math.max(0.2, Number(tr.duration) || 1.6);
            const prevScene = scenes[i - 1];

            if (['fade', 'slide', 'wipe'].includes(tr.type)) {
                captureTransitionSnapshot();
            }

            const sameData =
                prevScene.mode === scene.mode &&
                (scene.mode === 'radar'
                    ? (prevScene.radarSnapshot?.viewType === scene.radarSnapshot?.viewType &&
                       prevScene.radarSnapshot?.stationId === scene.radarSnapshot?.stationId &&
                       prevScene.radarSnapshot?.product === scene.radarSnapshot?.product)
                    : (prevScene.model === scene.model &&
                       prevScene.param === scene.param &&
                       (prevScene.activeModelRun || null) === (scene.activeModelRun || null)));
            const needsVisualCrossfade = scenesDifferVisually(prevScene, scene);

            const prevEndStep = prevScene.forecastPlay ? (prevScene.toStepIndex ?? prevScene.stepIndex ?? 0) : (prevScene.stepIndex ?? 0);
            const nextStartStep = scene.forecastPlay ? (scene.fromStepIndex ?? scene.stepIndex ?? 0) : (scene.stepIndex ?? 0);
            let lastTrStep = -1;

            const prevDrawings = prevScene.drawings || [];
            const prevDur = Math.max(0.1, Number(prevScene.duration) || 6);

            // Preload intermediate chunks for Pan & Play when both scenes share the same model/param
            if (tr.type === 'panplay' && sameData && scene.mode !== 'radar' && stateManager.globalSteps?.length > 0) {
                const steps = stateManager.globalSteps;
                const lo = Math.max(0, Math.min(prevEndStep, nextStartStep));
                const hi = Math.min(steps.length - 1, Math.max(prevEndStep, nextStartStep));
                const spanChunks = new Set();
                for (let sIdx = lo; sIdx <= hi; sIdx++) {
                    if (steps[sIdx]?.chunkIndex !== undefined) spanChunks.add(steps[sIdx].chunkIndex);
                }
                for (const cIdx of spanChunks) {
                    if (!stateManager.loadedChunkBitmaps[cIdx]) {
                        try {
                            const bmp = await loadChunkBitmap(cIdx, stateManager.loadGeneration);
                            getShaderLayer()?.preloadChunkTexture?.(cIdx, bmp);
                        } catch (e) {}
                    }
                }
            }

            let dataSwitched = false;
            if (tr.type !== 'fly' && tr.type !== 'panplay') {
                await restoreSceneToMap(scene, nextScene, { forPlayback: true });
            } else if (tr.type === 'panplay' && !needsVisualCrossfade) {
                setDrawPlaybackState(true, prevDur, buildTransitionDrawings(prevScene, scene, 0), 1);
            }

            let switchPromise = null;
            let switchReady = false;
            let fadeCrossStart = 0;

            const trStartMs = performance.now();
            await new Promise((resolve) => {
                const trTick = (now) => {
                    if (!previewState.active || aborted) { resolve(); return; }
                    const trElapsed = (now - trStartMs) / 1000;
                    const p = Math.min(1, trElapsed / trDur);
                    const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

                    if (!isPresent && timerEl) {
                        const m = Math.floor(playheadSec / 60);
                        const s = (playheadSec % 60).toFixed(1).padStart(4, '0');
                        const tm = Math.floor(totalDur / 60);
                        const ts = (totalDur % 60).toFixed(1).padStart(4, '0');
                        timerEl.textContent = `${m}:${s} / ${tm}:${ts}`;
                    }
                    updateLivePlayheadUI();

                    if (tr.type === 'panplay' || tr.type === 'fly') {
                        // Fade out drawings removed in the next scene, while keeping persisting ones at full opacity
                        if (prevDrawings.length > 0 && !switchPromise) {
                            setDrawPlaybackState(true, prevDur, buildTransitionDrawings(prevScene, scene, p), 1);
                        } else if (switchReady) {
                            setDrawPlaybackState(true, prevDur, buildTransitionDrawings(prevScene, scene, 1), 1);
                        }

                        if (tr.type === 'panplay') {
                            const c0 = prevScene.camera;
                            const c1 = scene.camera;
                            mapRef?.jumpTo({
                                center: [(1 - ease) * c0.center[0] + ease * c1.center[0], (1 - ease) * c0.center[1] + ease * c1.center[1]],
                                zoom: (1 - ease) * c0.zoom + ease * c1.zoom,
                                bearing: (1 - ease) * (c0.bearing || 0) + ease * (c1.bearing || 0),
                                pitch: (1 - ease) * (c0.pitch || 0) + ease * (c1.pitch || 0)
                            });

                            if (sameData && (scene.mode === 'radar' ? radarState.frames?.length > 0 : stateManager.globalSteps?.length > 0)) {
                                const targetStep = Math.round(prevEndStep + (nextStartStep - prevEndStep) * p);
                                if (targetStep !== lastTrStep) {
                                    lastTrStep = targetStep;
                                    if (scene.mode === 'radar') {
                                        setRadarFrame(targetStep, false);
                                    } else {
                                        setStepIndex(targetStep);
                                        renderFrame(targetStep);
                                    }
                                }
                            }
                        } else {
                            applyFlyCamera(prevScene.camera, scene.camera, tr.midpoint, tr.pullBack, p);
                        }

                        // Mid-flight visual switch (handles view, model/param, basemap, borders, city labels, callouts & highlight!)
                        if ((needsVisualCrossfade || tr.type === 'fly') && p >= 0.45 && !dataSwitched) {
                            dataSwitched = true;
                            captureTransitionSnapshot();
                            renderTransitionVisual('fade', 0);
                            const persistSnap = buildTransitionDrawings(prevScene, scene, 1);
                            setDrawPlaybackState(true, prevDur, persistSnap, 1);
                            switchPromise = restoreSceneToMap(scene, nextScene, { skipCamera: true, forPlayback: true }).then(() => {
                                setDrawPlaybackState(true, prevDur, persistSnap, 1);
                                switchReady = true;
                                fadeCrossStart = performance.now();
                            }).catch(() => {
                                setDrawPlaybackState(true, prevDur, persistSnap, 1);
                                switchReady = true;
                                fadeCrossStart = performance.now();
                            });
                        }

                        if (switchReady && fadeCrossStart > 0) {
                            const cf = Math.min(1, (now - fadeCrossStart) / 420);
                            renderTransitionVisual('fade', cf);
                        }
                    } else {
                        renderTransitionVisual(tr.type, p);
                    }

                    const waitSwitchDone = switchPromise ? switchReady : true;
                    const crossDone = (!switchReady || fadeCrossStart === 0) ? true : ((now - fadeCrossStart) >= 420);

                    if (p < 1 || !waitSwitchDone || !crossDone) {
                        previewState.rafId = requestAnimationFrame(trTick);
                    } else {
                        hideTransitionCanvas();
                        resolve();
                    }
                };
                previewState.rafId = requestAnimationFrame(trTick);
            });

            if (tr.type === 'panplay' && !needsVisualCrossfade) {
                await restoreSceneToMap(scene, nextScene, { skipCamera: true, forPlayback: true });
            }
        } else {
            await restoreSceneToMap(scene, nextScene, { forPlayback: true });
        }

        // Wait one painted frame so Scene weather + contours are 100% visible before fading curtain / starting animations
        await new Promise((r) => requestAnimationFrame(r));
        if (i === startIndex) {
            setBlackCurtain(false, 350);
        }

        if (!previewState.active || aborted) break;
        previewState.sceneId = scene.id;
        selectMovieItem('scene', scene.id);

        // 2. Play through Scene Duration
        const scDur = Math.max(0.1, Number(scene.duration) || 6);
        const scStartMs = performance.now();
        let lastStep = -1;

        await new Promise((resolve) => {
            const scTick = (now) => {
                if (!previewState.active || aborted) { resolve(); return; }
                const elapsed = (now - scStartMs) / 1000;
                const p = Math.min(1, elapsed / scDur);

                if (!isPresent && timerEl) {
                    const m = Math.floor(playheadSec / 60);
                    const s = (playheadSec % 60).toFixed(1).padStart(4, '0');
                    const tm = Math.floor(totalDur / 60);
                    const ts = (totalDur % 60).toFixed(1).padStart(4, '0');
                    timerEl.textContent = `${m}:${s} / ${tm}:${ts}`;
                }
                updateLivePlayheadUI();

                applyCameraAtProgress(scene, p);

                if (scene.forecastPlay) {
                    const maxSteps = scene.mode === 'radar'
                        ? (radarState.frames?.length || 12)
                        : (stateManager.globalSteps?.length || 1);
                    const fromIdx = Math.max(0, Math.min(maxSteps - 1, scene.fromStepIndex ?? 0));
                    const toIdx = Math.max(fromIdx, Math.min(maxSteps - 1, scene.toStepIndex ?? fromIdx));
                    const count = Math.max(1, toIdx - fromIdx + 1);
                    const fps = Math.max(1, Number(scene.forecastFps) || 4);
                    const stepOffset = scene.forecastLoop ? (Math.floor(elapsed * fps) % count) : Math.min(count - 1, Math.floor(elapsed * fps));
                    const targetIdx = fromIdx + stepOffset;
                    if (targetIdx !== lastStep) {
                        lastStep = targetIdx;
                        if (scene.mode === 'radar') {
                            setRadarFrame(targetIdx, false);
                        } else {
                            setStepIndex(targetIdx);
                            renderFrame(targetIdx);
                        }
                    }
                }

                setDrawPlaybackState(true, elapsed, scene.drawings || []);

                if (elapsed < scDur) {
                    previewState.rafId = requestAnimationFrame(scTick);
                } else {
                    resolve();
                }
            };
            previewState.rafId = requestAnimationFrame(scTick);
        });

        if (!previewState.active || aborted) break;

        // 3. Handle "Wait for Space" Pauses
        if (scene.whenDone === 'wait' && i < scenes.length - 1) {
            previewState.isWaitingForSpace = true;
            if (!isPresent && hintEl) {
                hintEl.textContent = '⏸ Waiting for Space · Press Space to continue';
                hintEl.style.display = 'inline-block';
            }

            const presentBadge = document.getElementById('movie-present-hud-badge');
            if (presentBadge) {
                presentBadge.textContent = '⏸ Press Space';
                presentBadge.style.display = 'inline-flex';
            }

            await new Promise((res) => {
                previewState.spaceResumeFn = res;
                const waitTick = (now) => {
                    if (!previewState.active || !previewState.isWaitingForSpace || aborted) return;
                    if (scene.forecastPlay && scene.forecastLoop) {
                        const maxSteps = scene.mode === 'radar'
                            ? (radarState.frames?.length || 12)
                            : (stateManager.globalSteps?.length || 1);
                        const fromIdx = Math.max(0, Math.min(maxSteps - 1, scene.fromStepIndex ?? 0));
                        const toIdx = Math.max(fromIdx, Math.min(maxSteps - 1, scene.toStepIndex ?? fromIdx));
                        const count = Math.max(1, toIdx - fromIdx + 1);
                        const fps = Math.max(1, Number(scene.forecastFps) || 4);
                        const rawElapsed = (now - scStartMs) / 1000;
                        const targetIdx = fromIdx + (Math.floor(rawElapsed * fps) % count);
                        if (targetIdx !== lastStep) {
                            lastStep = targetIdx;
                            if (scene.mode === 'radar') {
                                setRadarFrame(targetIdx, false);
                            } else {
                                setStepIndex(targetIdx);
                                renderFrame(targetIdx);
                            }
                        }
                    }
                    previewState.rafId = requestAnimationFrame(waitTick);
                };
                previewState.rafId = requestAnimationFrame(waitTick);
            });

            if (hintEl) hintEl.style.display = 'none';
            if (presentBadge) presentBadge.style.display = 'none';
        }
    }

    if (previewState.active && !aborted) {
        if (isPresent) {
            stopPresentation();
        } else {
            stopMoviePlayback(false);
        }
    }
}

/* =========================================================================
   DETERMINISTIC 1080p MP4 EXPORT (WebCodecs + mp4-muxer)
   ========================================================================= */

export function isExportingMovie() {
    return isExporting;
}

export function cancelMovieExport() {
    exportCancelled = true;
}

async function waitForMapReadyForExport(timeoutMs = 1500) {
    if (!mapRef) return;
    flushVectorContours();

    // Yield one animation frame so MapLibre registers any newly added GeoJSON/tile tasks
    await new Promise((r) => requestAnimationFrame(r));

    if (!(mapRef.areTilesLoaded() && mapRef.isStyleLoaded())) {
        await new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                mapRef.off('idle', onIdle);
                mapRef.off('sourcedata', onSourceData);
                clearTimeout(timer);
                resolve();
            };
            const onIdle = () => finish();
            const onSourceData = () => {
                if (mapRef.areTilesLoaded() && mapRef.isStyleLoaded()) {
                    finish();
                }
            };
            const timer = setTimeout(finish, timeoutMs);
            mapRef.on('idle', onIdle);
            mapRef.on('sourcedata', onSourceData);
            try { mapRef._render(); } catch (e) {}
        });
    }

    flushVectorContours();
    try { mapRef._render(); } catch (e) {}
    redrawHighlightShadow();
    try { updateCityPositions(); } catch (e) {}
    redrawDrawOverlay();
}

let globeStarCanvas = null;

function getGlobeStarCanvas(w, h) {
    if (globeStarCanvas && globeStarCanvas.width === w && globeStarCanvas.height === h) {
        return globeStarCanvas;
    }
    globeStarCanvas = document.createElement('canvas');
    globeStarCanvas.width = w;
    globeStarCanvas.height = h;
    const sCtx = globeStarCanvas.getContext('2d');

    sCtx.fillStyle = '#02040a';
    sCtx.fillRect(0, 0, w, h);

    const stars = [
        [0.12, 0.18, 1.2, '#ffffff'], [0.78, 0.12, 1.2, '#ffffff'], [0.88, 0.72, 1.2, '#ffffff'], [0.24, 0.82, 1.2, '#bae6fd'],
        [0.45, 0.25, 1.0, '#ffffff'], [0.68, 0.40, 1.0, '#ffffff'], [0.15, 0.55, 1.0, '#bae6fd'], [0.82, 0.90, 1.0, '#ffffff'],
        [0.08, 0.08, 0.8, 'rgba(255,255,255,0.7)'], [0.32, 0.14, 0.8, 'rgba(255,255,255,0.65)'], [0.58, 0.08, 0.8, 'rgba(255,255,255,0.75)'],
        [0.92, 0.28, 0.8, 'rgba(255,255,255,0.7)'], [0.05, 0.35, 0.8, 'rgba(255,255,255,0.6)'], [0.28, 0.48, 0.8, 'rgba(255,255,255,0.65)'],
        [0.75, 0.58, 0.8, 'rgba(255,255,255,0.7)'], [0.95, 0.65, 0.8, 'rgba(255,255,255,0.65)'], [0.18, 0.70, 0.8, 'rgba(255,255,255,0.6)'],
        [0.38, 0.88, 0.8, 'rgba(255,255,255,0.7)'], [0.62, 0.82, 0.8, 'rgba(255,255,255,0.65)'],
        [0.14, 0.30, 0.5, 'rgba(255,255,255,0.4)'], [0.22, 0.22, 0.5, 'rgba(255,255,255,0.35)'], [0.40, 0.10, 0.5, 'rgba(255,255,255,0.45)'],
        [0.52, 0.18, 0.5, 'rgba(255,255,255,0.4)'], [0.65, 0.22, 0.5, 'rgba(255,255,255,0.35)'], [0.85, 0.15, 0.5, 'rgba(255,255,255,0.45)'],
        [0.90, 0.45, 0.5, 'rgba(255,255,255,0.4)'], [0.80, 0.68, 0.5, 'rgba(255,255,255,0.35)'], [0.70, 0.92, 0.5, 'rgba(255,255,255,0.45)'],
        [0.48, 0.95, 0.5, 'rgba(255,255,255,0.4)'], [0.30, 0.75, 0.5, 'rgba(255,255,255,0.35)'], [0.10, 0.85, 0.5, 'rgba(255,255,255,0.45)'],
        [0.03, 0.62, 0.5, 'rgba(255,255,255,0.4)']
    ];

    const scaleR = Math.max(1, w / 1440);
    for (const [fx, fy, r, col] of stars) {
        sCtx.fillStyle = col;
        sCtx.beginPath();
        sCtx.arc(fx * w, fy * h, r * scaleR, 0, Math.PI * 2);
        sCtx.fill();
    }
    return globeStarCanvas;
}

function compositeSceneToExportCanvas(expCanvas, expCtx, targetW, targetH, trSnapshot = null, trProgress = 0, trType = 'cut', skipLegend = false) {
    if (!mapRef) return;
    const isLight = document.body.classList.contains('light-mode');
    const isGlobe = stateManager.activeView === '3d';
    const isSpace = isGlobe || stateManager.activeView === 'polar';

    if (isGlobe) {
        expCtx.drawImage(getGlobeStarCanvas(targetW, targetH), 0, 0);
    } else {
        expCtx.fillStyle = isSpace ? '#02040a' : (isLight ? '#f1f5f9' : '#02040a');
        expCtx.fillRect(0, 0, targetW, targetH);
    }
    
    // 1. Map Canvas (native 1920x1080 in movie-exporting)
    flushVectorContours();
    if (typeof mapRef._render === 'function') {
        try { mapRef._render(); } catch (e) {}
    }
    const mapCvs = mapRef.getCanvas();
    if (mapCvs && mapCvs.width > 0 && mapCvs.height > 0) {
        const srcAspect = mapCvs.width / mapCvs.height;
        const dstAspect = targetW / targetH;
        let sx = 0, sy = 0, sw = mapCvs.width, sh = mapCvs.height;
        if (Math.abs(srcAspect - dstAspect) > 0.005) {
            if (srcAspect > dstAspect) {
                sw = mapCvs.height * dstAspect;
                sx = (mapCvs.width - sw) / 2;
            } else {
                sh = mapCvs.width / dstAspect;
                sy = (mapCvs.height - sh) / 2;
            }
        }

        // 0.5. 3D Globe Atmosphere Halo (drawn behind the globe canvas for proper occlusion)
        if (isGlobe) {
            const haloCvs = document.getElementById('globe-atmosphere-halo');
            if (haloCvs && haloCvs.style.display !== 'none' && haloCvs.width > 0 && haloCvs.height > 0) {
                const hsx = (sx / mapCvs.width) * haloCvs.width;
                const hsy = (sy / mapCvs.height) * haloCvs.height;
                const hsw = (sw / mapCvs.width) * haloCvs.width;
                const hsh = (sh / mapCvs.height) * haloCvs.height;
                expCtx.drawImage(haloCvs, hsx, hsy, hsw, hsh, 0, 0, targetW, targetH);
            }
        }

        expCtx.drawImage(mapCvs, sx, sy, sw, sh, 0, 0, targetW, targetH);

        // 1.5. Highlight Drop Shadow & Crisp Perimeter Border
        redrawHighlightShadow();
        const shadowCvs = getHighlightShadowCanvasElement();
        if (shadowCvs && shadowCvs.style.display !== 'none' && shadowCvs.width > 0 && shadowCvs.height > 0) {
            const ssx = (sx / mapCvs.width) * shadowCvs.width;
            const ssy = (sy / mapCvs.height) * shadowCvs.height;
            const ssw = (sw / mapCvs.width) * shadowCvs.width;
            const ssh = (sh / mapCvs.height) * shadowCvs.height;
            expCtx.drawImage(shadowCvs, ssx, ssy, ssw, ssh, 0, 0, targetW, targetH);
        }

        // 2. City Labels & Weather Callouts DOM Markers (below draw-canvas, matching Present mode)
        try { updateCityPositions(); } catch (e) {}
        const mapCvsRect = mapRef.getContainer().getBoundingClientRect();
        const cropLeft = mapCvsRect.left + (sx / mapCvs.width) * mapCvsRect.width;
        const cropTop = mapCvsRect.top + (sy / mapCvs.height) * mapCvsRect.height;
        const cropW = (sw / mapCvs.width) * mapCvsRect.width;
        const cropH = (sh / mapCvs.height) * mapCvsRect.height;
        const scaleX = targetW / Math.max(1, cropW);
        const scaleY = targetH / Math.max(1, cropH);

        document.querySelectorAll('.city-callout-node').forEach((node) => {
            if (node.style.display === 'none') return;
            const rect = node.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            if (rect.right < cropLeft || rect.left > cropLeft + cropW || rect.bottom < cropTop || rect.top > cropTop + cropH) return;

            const valEl = node.querySelector('.city-callout-val');
            const nameEl = node.querySelector('.city-callout-name');

            const drawMarkerText = (el) => {
                if (!el || !el.textContent) return;
                const cs = getComputedStyle(el);
                if (cs.display === 'none') return;
                const er = el.getBoundingClientRect();
                const cx = (er.left - cropLeft + er.width / 2) * scaleX;
                const cy = (er.top - cropTop + er.height / 2) * scaleY;
                const fSize = Math.max(8, (parseFloat(cs.fontSize) || 12) * scaleY);
                const strokeW = Math.max(1.5, ((parseFloat(cs.webkitTextStrokeWidth) || (fSize * 0.09)) * 2) * scaleY);

                expCtx.save();
                expCtx.font = `${cs.fontWeight || '700'} ${fSize}px ${cs.fontFamily || "'Roboto', sans-serif"}`;
                expCtx.textAlign = 'center';
                expCtx.textBaseline = 'middle';
                expCtx.lineJoin = 'round';
                expCtx.shadowColor = 'rgba(0, 0, 0, 0.9)';
                expCtx.shadowBlur = 3 * scaleY;
                expCtx.shadowOffsetY = 1 * scaleY;
                expCtx.strokeStyle = '#000000';
                expCtx.lineWidth = strokeW;
                const txt = el.textContent.toUpperCase();
                expCtx.strokeText(txt, cx, cy);
                expCtx.shadowColor = 'transparent';
                expCtx.fillStyle = cs.color || '#ffffff';
                expCtx.fillText(txt, cx, cy);
                expCtx.restore();
            };

            drawMarkerText(valEl);
            drawMarkerText(nameEl);
        });

        // 2.5. Vector Drawings Overlay Canvas
        redrawDrawOverlay();
        const drawCvs = getDrawCanvasElement();
        if (drawCvs && drawCvs.width > 0 && drawCvs.height > 0) {
            const drawRect = drawCvs.getBoundingClientRect();
            const dRelLeft = (cropLeft - drawRect.left) / Math.max(1, drawRect.width);
            const dRelTop = (cropTop - drawRect.top) / Math.max(1, drawRect.height);
            const dRelW = cropW / Math.max(1, drawRect.width);
            const dRelH = cropH / Math.max(1, drawRect.height);
            expCtx.drawImage(
                drawCvs,
                dRelLeft * drawCvs.width,
                dRelTop * drawCvs.height,
                dRelW * drawCvs.width,
                dRelH * drawCvs.height,
                0, 0, targetW, targetH
            );
        }

        // 3. Visual Transition Overlays (Fade / Slide / Wipe)
        if (trSnapshot && trProgress < 1 && ['fade', 'slide', 'wipe'].includes(trType)) {
            expCtx.save();
            if (trType === 'fade') {
                expCtx.globalAlpha = 1 - trProgress;
                expCtx.drawImage(trSnapshot, 0, 0, targetW, targetH);
            } else if (trType === 'slide') {
                expCtx.drawImage(trSnapshot, -trProgress * targetW, 0, targetW, targetH);
            } else if (trType === 'wipe') {
                expCtx.beginPath();
                expCtx.rect(trProgress * targetW, 0, (1 - trProgress) * targetW, targetH);
                expCtx.clip();
                expCtx.drawImage(trSnapshot, 0, 0, targetW, targetH);
            }
            expCtx.restore();
        }
    }

    // 4. Real Broadcast Legend Overlay (supports default bar, ptype multi-bars, and custom Legend Editor layouts)
    if (!skipLegend) {
        renderLegendToExportCanvas(expCtx, targetW, targetH);
    }
}

export async function exportMovieToMp4({
    fps = 30,
    width = 1920,
    height = 1080,
    onProgress = null
} = {}) {
    if (scenes.length === 0) throw new Error('No scenes in movie');
    if (typeof window.VideoEncoder === 'undefined') {
        throw new Error('WebCodecs VideoEncoder is not supported in this browser.');
    }
    if (typeof window.Mp4Muxer === 'undefined') {
        throw new Error('Mp4Muxer library is not loaded.');
    }

    isExporting = true;
    exportCancelled = false;
    stopMoviePlayback(false);

    const savedScene = getSelectedScene();
    const savedZoomStyle = document.documentElement.style.zoom;
    const wasDrawMode = isDrawModeActive();
    if (wasDrawMode) toggleDrawMode(false);

    const totalDuration = getMovieTotalDuration();
    const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));
    const dt = 1 / fps;

    // 🌟 Detect mobile portrait: 1080×1920 (9:16 vertical) vs desktop: 1920×1080 (16:9 widescreen)
    const isMobilePortrait = (typeof window !== 'undefined') && (
        window.innerWidth < 768 || (window.innerWidth < 1024 && window.innerHeight > window.innerWidth)
    );
    const targetW = isMobilePortrait ? Math.min(width, height) : Math.max(width, height);
    const targetH = isMobilePortrait ? Math.max(width, height) : Math.min(width, height);

    // Offscreen render & composite canvas
    const expCanvas = document.createElement('canvas');
    expCanvas.width = targetW;
    expCanvas.height = targetH;
    const expCtx = expCanvas.getContext('2d', { willReadFrequently: true });

    // Transition snapshot canvas
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = targetW;
    snapCanvas.height = targetH;
    const snapCtx = snapCanvas.getContext('2d');

    const muxer = new window.Mp4Muxer.Muxer({
        target: new window.Mp4Muxer.ArrayBufferTarget(),
        video: {
            codec: 'avc',
            width: targetW,
            height: targetH
        },
        fastStart: 'in-memory'
    });

    let codec = 'avc1.4d002a';
    try {
        if (typeof VideoEncoder.isConfigSupported === 'function') {
            const check = await VideoEncoder.isConfigSupported({ codec, width: targetW, height: targetH });
            if (!check?.supported) codec = 'avc1.42001f';
        }
    } catch (e) {
        codec = 'avc1.42001f';
    }

    const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => console.error('VideoEncoder error:', err)
    });

    encoder.configure({
        codec,
        width: targetW,
        height: targetH,
        bitrate: 12_000_000,
        framerate: fps
    });

    try {
        // Switch map, draw canvas, and legend into clean export layout matching Present mode
        document.documentElement.style.zoom = '1';
        document.body.classList.add('movie-exporting');
        if (isMobilePortrait) document.body.classList.add('is-mobile-export');
        setDrawPlaybackState(true, 0, []);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        try {
            mapRef?.resize?.();
            updateLegendOverlay();
            redrawDrawOverlay();
        } catch (e) {}

        const segs = getMovieTimelineSegments();
        let currentSceneId = null;
        let lastShownStep = -1;
        let activeTransId = null;
        let trSwitched = false;
        let trCrossStartSec = null;
        let prevSnapCaptured = false;

        for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
            if (exportCancelled) throw new Error('Export cancelled');

            const t = frameIdx * dt;
            const seg = segs.find((s) => t >= s.start && t < s.end) || segs[segs.length - 1];

            if (seg.kind === 'scene') {
                activeTransId = null;
                trSwitched = false;
                trCrossStartSec = null;
                prevSnapCaptured = false;

                const sc = seg.scene;
                const scIdx = scenes.findIndex((s) => s.id === sc.id);

                if (currentSceneId !== sc.id) {
                    currentSceneId = sc.id;
                    lastShownStep = -1;
                    if (onProgress) {
                        onProgress({
                            progress: frameIdx / totalFrames,
                            currentFrame: frameIdx + 1,
                            totalFrames,
                            statusText: `Preparing ${sc.name}...`
                        });
                    }
                    await restoreSceneToMap(sc, scenes[scIdx + 1] || null, { skipCamera: false, forPlayback: true });
                    await waitForMapReadyForExport();
                }

                const elapsed = t - seg.start;
                const p = Math.min(1, elapsed / seg.duration);

                applyCameraAtProgress(sc, p);

                if (sc.forecastPlay) {
                    const maxSteps = sc.mode === 'radar'
                        ? (radarState.frames?.length || 12)
                        : (stateManager.globalSteps?.length || 1);
                    const fromIdx = Math.max(0, Math.min(maxSteps - 1, sc.fromStepIndex ?? 0));
                    const toIdx = Math.max(fromIdx, Math.min(maxSteps - 1, sc.toStepIndex ?? fromIdx));
                    const count = Math.max(1, toIdx - fromIdx + 1);
                    const fpsVal = Math.max(1, Number(sc.forecastFps) || 4);
                    const stepOffset = sc.forecastLoop ? (Math.floor(elapsed * fpsVal) % count) : Math.min(count - 1, Math.floor(elapsed * fpsVal));
                    const targetIdx = fromIdx + stepOffset;

                    if (targetIdx !== lastShownStep) {
                        lastShownStep = targetIdx;
                        if (sc.mode === 'radar') {
                            setRadarFrame(targetIdx, false);
                        } else {
                            setStepIndex(targetIdx);
                            await renderFrame(targetIdx);
                        }
                    }
                }

                setDrawPlaybackState(true, elapsed, sc.drawings || [], 1);
                await waitForMapReadyForExport(800);
                compositeSceneToExportCanvas(expCanvas, expCtx, targetW, targetH, null, 1, 'none');

            } else if (seg.kind === 'transition') {
                const tr = seg.transition;
                const p = Math.min(1, (t - seg.start) / seg.duration);
                const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
                const nextScene = scenes[seg.sceneIndex];
                const prevScene = scenes[seg.sceneIndex - 1];
                const sameData =
                    prevScene.mode === nextScene.mode &&
                    (nextScene.mode === 'radar'
                        ? (prevScene.radarSnapshot?.viewType === nextScene.radarSnapshot?.viewType &&
                           prevScene.radarSnapshot?.stationId === nextScene.radarSnapshot?.stationId &&
                           prevScene.radarSnapshot?.product === nextScene.radarSnapshot?.product)
                        : (prevScene.model === nextScene.model &&
                           prevScene.param === nextScene.param &&
                           (prevScene.activeModelRun || null) === (nextScene.activeModelRun || null)));
                const needsVisualCrossfade = scenesDifferVisually(prevScene, nextScene);

                if (activeTransId !== seg.sceneId) {
                    activeTransId = seg.sceneId;
                    trSwitched = false;
                    trCrossStartSec = null;
                    prevSnapCaptured = false;
                }

                // Capture snapshot of outgoing scene once for overlay transitions
                if (!prevSnapCaptured && ['fade', 'slide', 'wipe'].includes(tr.type)) {
                    compositeSceneToExportCanvas(snapCanvas, snapCtx, targetW, targetH, null, 1, 'none', true);
                    prevSnapCaptured = true;
                    currentSceneId = nextScene.id;
                    lastShownStep = -1;
                    setDrawPlaybackState(true, 0, []);
                    await restoreSceneToMap(nextScene, scenes[seg.sceneIndex + 1] || null, { skipCamera: false, forPlayback: true });
                    await waitForMapReadyForExport();
                }

                if (tr.type === 'panplay' || tr.type === 'fly') {
                    const prevDrawings = prevScene.drawings || [];
                    const prevDur = Math.max(0.1, Number(prevScene.duration) || 6);

                    if (prevDrawings.length > 0) {
                        setDrawPlaybackState(true, prevDur, buildTransitionDrawings(prevScene, nextScene, trSwitched ? 1 : p), 1);
                    } else {
                        setDrawPlaybackState(true, 0, []);
                    }

                    if (tr.type === 'panplay') {
                        const c0 = prevScene.camera;
                        const c1 = nextScene.camera;
                        mapRef?.jumpTo({
                            center: [(1 - ease) * c0.center[0] + ease * c1.center[0], (1 - ease) * c0.center[1] + ease * c1.center[1]],
                            zoom: (1 - ease) * c0.zoom + ease * c1.zoom,
                            bearing: (1 - ease) * (c0.bearing || 0) + ease * (c1.bearing || 0),
                            pitch: (1 - ease) * (c0.pitch || 0) + ease * (c1.pitch || 0)
                        });

                        if (sameData && (nextScene.mode === 'radar' ? radarState.frames?.length > 0 : stateManager.globalSteps?.length > 0)) {
                            const pEnd = prevScene.forecastPlay ? (prevScene.toStepIndex ?? prevScene.stepIndex ?? 0) : (prevScene.stepIndex ?? 0);
                            const nStart = nextScene.forecastPlay ? (nextScene.fromStepIndex ?? nextScene.stepIndex ?? 0) : (nextScene.stepIndex ?? 0);
                            const targetStep = Math.round(pEnd + (nStart - pEnd) * p);
                            if (targetStep !== lastShownStep) {
                                lastShownStep = targetStep;
                                if (nextScene.mode === 'radar') {
                                    setRadarFrame(targetStep, false);
                                } else {
                                    setStepIndex(targetStep);
                                    await renderFrame(targetStep);
                                }
                            }
                        }
                    } else {
                        applyFlyCamera(prevScene.camera, nextScene.camera, tr.midpoint, tr.pullBack, p);
                    }

                    if ((needsVisualCrossfade || tr.type === 'fly') && p >= 0.45 && !trSwitched) {
                        trSwitched = true;
                        trCrossStartSec = t;
                        compositeSceneToExportCanvas(snapCanvas, snapCtx, targetW, targetH, null, 1, 'none', true);
                        const persistSnap = buildTransitionDrawings(prevScene, nextScene, 1);
                        setDrawPlaybackState(true, prevDur, persistSnap, 1);
                        currentSceneId = nextScene.id;
                        lastShownStep = -1;
                        await restoreSceneToMap(nextScene, scenes[seg.sceneIndex + 1] || null, { skipCamera: true, forPlayback: true });
                        setDrawPlaybackState(true, prevDur, persistSnap, 1);
                        await waitForMapReadyForExport();
                    } else {
                        await waitForMapReadyForExport(800);
                    }

                    if (trSwitched && trCrossStartSec !== null) {
                        const crossDur = Math.min(0.42, Math.max(0.15, seg.duration * 0.55));
                        const cf = Math.min(1, (t - trCrossStartSec) / crossDur);
                        compositeSceneToExportCanvas(expCanvas, expCtx, targetW, targetH, snapCanvas, cf, 'fade');
                    } else {
                        compositeSceneToExportCanvas(expCanvas, expCtx, targetW, targetH, null, 1, 'none');
                    }
                } else {
                    setDrawPlaybackState(true, 0, nextScene.drawings || [], 1);
                    await waitForMapReadyForExport(800);
                    compositeSceneToExportCanvas(expCanvas, expCtx, targetW, targetH, snapCanvas, p, tr.type);
                }
            }

            // Encode frame into H.264
            const timestampUs = Math.round((frameIdx / fps) * 1_000_000);
            const vFrame = new VideoFrame(expCanvas, {
                timestamp: timestampUs,
                duration: Math.round((1 / fps) * 1_000_000)
            });
            const isKeyFrame = frameIdx % (fps * 2) === 0;
            encoder.encode(vFrame, { keyFrame: isKeyFrame });
            vFrame.close();

            if (onProgress && frameIdx % 3 === 0) {
                onProgress({
                    progress: frameIdx / totalFrames,
                    currentFrame: frameIdx + 1,
                    totalFrames,
                    statusText: `Encoding frame ${frameIdx + 1} / ${totalFrames}...`
                });
            }

            // Yield every 6 frames so progress modal renders smoothly
            if (frameIdx % 6 === 0) {
                await new Promise((r) => setTimeout(r, 0));
            }
        }

        if (onProgress) {
            onProgress({ progress: 1, currentFrame: totalFrames, totalFrames, statusText: 'Muxing MP4 file...' });
        }

        await encoder.flush();
        muxer.finalize();

        const buffer = muxer.target.buffer;
        const blob = new Blob([buffer], { type: 'video/mp4' });

        // Trigger automatic MP4 download
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `baroclinic_${Date.now()}.mp4`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);

    } finally {
        isExporting = false;
        exportCancelled = false;
        stateManager.globeFoldRange = null;
        stateManager.globeFoldTransition = null;
        document.body.classList.remove('movie-exporting', 'is-mobile-export');
        document.documentElement.style.zoom = savedZoomStyle;
        setDrawPlaybackState(false, 0, null);
        if (wasDrawMode && !isDrawModeActive()) {
            toggleDrawMode(true);
        }
        try { mapRef?.resize?.(); } catch (e) {}
        if (savedScene) {
            await restoreSceneToMap(savedScene, null, { skipCamera: false, forPlayback: false });
        }
        try { updateLegendOverlay(); } catch (e) {}
    }
}
