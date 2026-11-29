// js/core/movieEngine.js
import { stateManager } from './stateManager.js';
import {
    fetchManifest,
    loadChunkBitmap,
    purgeAllAppMemory,
    evictUnusedChunks
} from './dataLoader.js';
import {
    getDrawingsSnapshot,
    loadDrawingsSnapshot,
    getDrawCanvasElement,
    setDrawPlaybackState
} from '../layers/drawOverlay.js';
import {
    getLegendSnapshot,
    loadLegendSnapshot,
    updateLegendOverlay
} from '../layers/legendOverlay.js';
import {
    syncTimelineWithManifest,
    syncModelRunDropdown,
    setStepIndex,
    updateSliderTrackAndBounds
} from '../components/viewerUI.js';
import { syncBasemapColorInputs } from '../components/basemapEditor.js';
import {
    applyTheme,
    applyView,
    initLayer,
    renderFrame,
    getShaderLayer,
    applyBasemapOverrides
} from '../app.js';

let mapRef = null;
let scenes = [];
let selectedItem = { kind: 'scene', sceneId: null }; // { kind: 'scene' | 'transition', sceneId }
let playheadSec = 0;
let sceneCounter = 0;
let onChangeCallback = null;
let thumbCanvas = null;
let isRestoring = false;
let previewState = { active: false, rafId: null, sceneId: null, matteEl: null };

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
    notifyChange();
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
    const steps = stateManager.globalSteps || [];
    const curIdx = Math.max(0, Math.min(steps.length - 1, stateManager.currentStepIndex || 0));
    const curStepVal = steps[curIdx]?.step ?? 0;
    const defaultToIdx = Math.min(Math.max(0, steps.length - 1), curIdx + 8);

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

        stepIndex: curIdx,
        stepLabel: formatStepLabel(curStepVal),
        availableSteps: steps.map((s, i) => ({ index: i, label: formatStepLabel(s.step), chunkIndex: s.chunkIndex })),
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
        whenDone: existingScene?.whenDone || 'keep',

        theme: stateManager.currentTheme || 'dark',
        units: stateManager.currentUnits || 'imperial',
        basemapPreset: stateManager.activeBasemapPreset || 'default',
        basemapOverrides: stateManager.basemapOverrides ? JSON.parse(JSON.stringify(stateManager.basemapOverrides)) : null,

        legendSnapshot: getLegendSnapshot(),
        drawings: getDrawingsSnapshot(),
        thumbnail: captureCurrentThumbnail(),

        transitionIn: existingScene?.transitionIn
            ? JSON.parse(JSON.stringify(existingScene.transitionIn))
            : {
                type: scenes.length === 0 ? 'cut' : 'fly',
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
        const sd = Math.max(1, Number(scene.duration) || 6);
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

export async function restoreSceneToMap(scene, nextScene = null) {
    if (!scene || isRestoring) return;
    isRestoring = true;

    try {
        // 1. Theme & Units
        if (stateManager.currentTheme !== scene.theme) {
            stateManager.currentTheme = scene.theme;
            const themeBtn = document.getElementById('btn-theme-toggle');
            if (themeBtn) themeBtn.classList.toggle('light-mode', scene.theme === 'light');
            await applyTheme(scene.theme);
        }
        if (stateManager.currentUnits !== scene.units) {
            stateManager.currentUnits = scene.units;
            const unitBtn = document.getElementById('btn-unit-toggle');
            if (unitBtn) {
                unitBtn.classList.toggle('metric-mode', scene.units === 'metric');
                unitBtn.setAttribute('aria-checked', String(scene.units === 'metric'));
            }
        }

        // 2. Basemap Preset & Overrides
        if (scene.basemapOverrides) {
            stateManager.basemapOverrides = JSON.parse(JSON.stringify(scene.basemapOverrides));
        }
        if (scene.basemapPreset && stateManager.activeBasemapPreset !== scene.basemapPreset) {
            stateManager.activeBasemapPreset = scene.basemapPreset;
            if (scene.basemapPreset === 'satellite') updateBasemapStyle('./config/map_style_satellite.json', true);
            else if (scene.basemapPreset === 'street') updateBasemapStyle('./config/map_style_street.json', true);
        }
        try {
            applyBasemapOverrides();
            syncBasemapColorInputs();
        } catch (e) {}

        // 3. View (2D / 3D / Polar) & Camera
        if (stateManager.activeView !== scene.view) {
            applyView(scene.view);
            document.querySelectorAll('.view-option-btn').forEach((b) => {
                b.classList.toggle('active', b.getAttribute('data-view') === scene.view);
            });
        }
        if (mapRef && scene.camera) {
            mapRef.jumpTo(scene.camera);
        }

        // 4. Model / Run / Parameter with Rolling Chunk Eviction!
        const sameManifest =
            stateManager.activeModel === scene.model &&
            stateManager.activeParam === scene.param &&
            (stateManager.activeModelRun || null) === (scene.activeModelRun || null) &&
            stateManager.manifest;

        if (!sameManifest) {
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

            await fetchManifest(stateManager.activeRunObj, stateManager.activeModel, stateManager.activeParam);
            if (thisGen !== stateManager.loadGeneration) return;

            initLayer(scene.shader);
            syncModelRunDropdown();
            syncTimelineWithManifest();
        }

        // Compute chunks strictly needed for THIS scene (+ next scene if same manifest)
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

        // Silently pre-fetch remaining chunks in current scene + next scene's first chunk (capped!)
        for (const cIdx of keepSet) {
            if (gen !== stateManager.loadGeneration) break;
            if (!stateManager.loadedChunkBitmaps[cIdx]) {
                loadChunkBitmap(cIdx, gen).then((b) => {
                    const layer = getShaderLayer();
                    if (layer && gen === stateManager.loadGeneration) layer.preloadChunkTexture(cIdx, b);
                }).catch(() => {});
            }
        }

        // 5. Legend & Drawings
        if (scene.legendSnapshot) {
            loadLegendSnapshot(scene.legendSnapshot);
        }
        updateLegendOverlay();
        loadDrawingsSnapshot(scene.drawings || []);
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

function layoutPreviewMatte() {
    const matte = ensurePreviewMatte();
    const isDesktop = window.innerWidth >= 1024;
    const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;

    const areaLeft = isDesktop ? 48 : 0;
    const areaTop = isDesktop ? 134 : 92;
    const areaBottom = document.body.classList.contains('movie-mode-open') ? 293 : 48;
    const areaW = Math.max(160, vw - areaLeft);
    const areaH = Math.max(90, vh - areaTop - areaBottom);

    let frameW = areaW;
    let frameH = frameW * (9 / 16);
    if (frameH > areaH) {
        frameH = areaH;
        frameW = frameH * (16 / 9);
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

export function applyCameraAtProgress(scene, progress) {
    if (!mapRef || !scene?.camera || scene.cameraMotion === 'still') return;
    const t = Math.max(0, Math.min(1, progress));
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const base = scene.camera;

    if (scene.cameraMotion === 'push') {
        mapRef.jumpTo({
            center: base.center,
            zoom: base.zoom + 0.55 * ease,
            bearing: base.bearing,
            pitch: base.pitch
        });
    } else if (scene.cameraMotion === 'drift') {
        const spanDeg = 45 / Math.pow(2, Math.max(0, base.zoom - 2));
        mapRef.jumpTo({
            center: [base.center[0] + spanDeg * 0.16 * ease, base.center[1]],
            zoom: base.zoom,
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
    previewState.sceneId = null;

    if (previewState.matteEl) {
        previewState.matteEl.style.display = 'none';
    }
    setDrawPlaybackState(false, 0, null);

    if (wasActive && restoreCurrent && prevSceneId) {
        const sc = scenes.find((s) => s.id === prevSceneId);
        if (sc) {
            if (mapRef && sc.camera) mapRef.jumpTo(sc.camera);
            setStepIndex(sc.stepIndex || 0);
            renderFrame(sc.stepIndex || 0);
        }
    }
    notifyChange();
}

export async function startScenePreview(scene) {
    if (!scene) return;
    stopMoviePlayback(false);

    const idx = scenes.findIndex((s) => s.id === scene.id);
    await restoreSceneToMap(scene, scenes[idx + 1] || null);

    previewState.active = true;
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

    const dur = Math.max(0.5, Number(scene.duration) || 6);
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

        // 1. Camera Motion
        applyCameraAtProgress(scene, p);

        // 2. Forecast Hours Playback
        if (scene.forecastPlay && stateManager.globalSteps?.length > 0) {
            const fromIdx = Math.max(0, Math.min(stateManager.globalSteps.length - 1, scene.fromStepIndex ?? 0));
            const toIdx = Math.max(fromIdx, Math.min(stateManager.globalSteps.length - 1, scene.toStepIndex ?? fromIdx));
            const count = toIdx - fromIdx + 1;
            const fps = Math.max(1, Number(scene.forecastFps) || 4);

            // Keep looping forecast on Wait-for-Space scenes when Loop is enabled
            const effElapsed = (rawElapsed >= dur && scene.whenDone === 'wait' && scene.forecastLoop)
                ? rawElapsed
                : clampedElapsed;

            const rawStepOffset = Math.floor(effElapsed * fps);
            const stepOffset = scene.forecastLoop ? (rawStepOffset % count) : Math.min(count - 1, rawStepOffset);
            const targetIdx = fromIdx + stepOffset;

            if (targetIdx !== lastShownStep) {
                lastShownStep = targetIdx;
                setStepIndex(targetIdx);
                renderFrame(targetIdx);
            }
        }

        // 3. Drawing Animations
        setDrawPlaybackState(true, clampedElapsed, scene.drawings || []);

        previewState.rafId = requestAnimationFrame(tick);
    };

    previewState.rafId = requestAnimationFrame(tick);
}
