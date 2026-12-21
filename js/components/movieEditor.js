// js/components/movieEditor.js
import { stateManager } from '../core/stateManager.js';
import {
    setMovieMapRef,
    setMovieChangeCallback,
    getScenes,
    getSelectedMovieItem,
    getSelectedScene,
    getPlayheadSec,
    setPlayheadSec,
    selectMovieItem,
    saveCurrentViewAsNewScene,
    updateSceneFromCurrentMap,
    duplicateScene,
    deleteScene,
    reorderScenes,
    updateSceneProp,
    updateSceneTransition,
    getMovieTimelineSegments,
    getMovieTotalDuration,
    restoreSceneToMap,
    formatStepLabel,
    isScenePreviewing,
    startScenePreview,
    stopMoviePlayback,
    startFullMoviePlayback,
    advanceMovieIfWaiting,
    isWaitingForSpaceToContinue,
    getDefaultFlyMidpoint,
    buildCameraPathSampler,
    getSceneCameraAnim,
    startPresentation,
    stopPresentation,
    isPresenting,
    jumpToPrevScene,
    jumpToNextScene,
    togglePresentLiveDrawing,
    getCurrentPresentSceneIndex,
    exportMovieToMp4,
    cancelMovieExport,
    isExportingMovie
} from '../core/movieEngine.js';
import {
    getDrawObjectDisplayName,
    getDefaultAnimForDrawObj,
    setDrawChangeCallback,
    getDrawingsSnapshot
} from '../layers/drawOverlay.js';

const TRANSITION_OPTIONS = [
    {
        id: 'panplay',
        label: 'Pan & Play',
        desc: 'Glide camera & play hours',
        hero: true,
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>`
    },
    { id: 'cut', label: 'Cut', icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>` },
    { id: 'fade', label: 'Fade', icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="3" x2="12" y2="21"/></svg>` },
    { id: 'fly', label: 'Fly to', icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 17c3-7 9-10 16-10"/><polyline points="15 3 20 7 15 11"/></svg>` },
    { id: 'slide', label: 'Slide', icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="7" height="14" rx="1"/><line x1="13" y1="12" x2="21" y2="12"/><polyline points="18 9 21 12 18 15"/></svg>` },
    { id: 'wipe', label: 'Wipe', icon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="1.5"/><line x1="12" y1="4" x2="12" y2="20"/></svg>` }
];

const ANIM_OPTIONS = [
    { id: 'draw', label: 'Draw on' },
    { id: 'type', label: 'Type on' },
    { id: 'pop', label: 'Pop' },
    { id: 'fade', label: 'Fade in' },
    { id: 'wipe', label: 'Wipe' },
    { id: 'none', label: 'None' }
];

let mapRef = null;
let panelEl = null;
let cardCtxMenu = null;
let isOpen = false;
let activeTab = 'scene'; // 'scene' | 'drawings' | 'transition'
let expandedDrawingIdx = null;
let dragCardFromIdx = null;
let dragDrawRowFromIdx = null;
let flyRouteMarker = null;
let flyRouteCanvas = null;

// Camera Motion Editor state
let camEditorOpen = false;
let camEditorSceneId = null;
let camDraftAnim = null;
let camOrigSnapshot = null;
let camSelectedWpIdx = 0;
let camClickToAdd = false;
let driftPathCanvas = null;
let driftMarkers = [];
let camZoomListener = null;
let camMapClickListener = null;
let camMapMoveListener = null;

function clearDriftPathVisualization() {
    driftMarkers.forEach((m) => m.remove());
    driftMarkers = [];
    if (driftPathCanvas) {
        driftPathCanvas.style.display = 'none';
        const c = driftPathCanvas.getContext('2d');
        c?.clearRect(0, 0, driftPathCanvas.width, driftPathCanvas.height);
    }
    if (mapRef) {
        if (camZoomListener) { mapRef.off('zoom', camZoomListener); camZoomListener = null; }
        if (camMapClickListener) { mapRef.off('click', camMapClickListener); camMapClickListener = null; }
        if (camMapMoveListener) { mapRef.off('move', camMapMoveListener); camMapMoveListener = null; }
        mapRef.getCanvas().style.cursor = '';
    }
}

function drawDriftPathCanvasOnly() {
    if (!camEditorOpen || !camDraftAnim?.driftEnabled || !mapRef) return;
    if (!driftPathCanvas) {
        driftPathCanvas = document.createElement('canvas');
        driftPathCanvas.id = 'movie-drift-path-canvas';
        driftPathCanvas.className = 'movie-fly-route-canvas';
        document.body.appendChild(driftPathCanvas);
    }

    const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const w = Math.round(window.innerWidth / z);
    const h = Math.round(window.innerHeight / z);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (driftPathCanvas.width !== w * dpr || driftPathCanvas.height !== h * dpr) {
        driftPathCanvas.width = w * dpr;
        driftPathCanvas.height = h * dpr;
    }

    const rc = driftPathCanvas.getContext('2d');
    rc.setTransform(dpr, 0, 0, dpr, 0, 0);
    rc.clearRect(0, 0, w, h);

    const wps = camDraftAnim.waypoints || [];
    if (wps.length < 2) {
        driftPathCanvas.style.display = 'none';
        return;
    }

    const sampler = buildCameraPathSampler(wps, camDraftAnim.driftPath !== 'rigid');
    const pts = sampler ? sampler.lngLatSamples : wps.map((p) => [p.lng, p.lat]);
    if (pts.length < 2) return;

    driftPathCanvas.style.display = 'block';
    rc.save();
    rc.strokeStyle = '#38bdf8';
    rc.lineWidth = 2.5;
    rc.setLineDash([7, 6]);
    rc.beginPath();
    pts.forEach((ll, idx) => {
        const px = mapRef.project(ll);
        if (idx === 0) rc.moveTo(px.x, px.y);
        else rc.lineTo(px.x, px.y);
    });
    rc.stroke();

    // End arrowhead
    const pPrev = mapRef.project(pts[Math.max(0, pts.length - 2)]);
    const pEnd = mapRef.project(pts[pts.length - 1]);
    const ang = Math.atan2(pEnd.y - pPrev.y, pEnd.x - pPrev.x);
    rc.setLineDash([]);
    rc.fillStyle = '#38bdf8';
    rc.beginPath();
    rc.moveTo(pEnd.x, pEnd.y);
    rc.lineTo(pEnd.x - 11 * Math.cos(ang - Math.PI / 6), pEnd.y - 11 * Math.sin(ang - Math.PI / 6));
    rc.lineTo(pEnd.x - 11 * Math.cos(ang + Math.PI / 6), pEnd.y - 11 * Math.sin(ang + Math.PI / 6));
    rc.closePath();
    rc.fill();
    rc.restore();
}

function syncDriftMarkersAndPath() {
    driftMarkers.forEach((m) => m.remove());
    driftMarkers = [];
    if (!camEditorOpen || !camDraftAnim?.driftEnabled || !mapRef) {
        if (driftPathCanvas) driftPathCanvas.style.display = 'none';
        return;
    }

    const wps = camDraftAnim.waypoints || [];
    wps.forEach((wp, idx) => {
        const el = document.createElement('div');
        el.className = `mv-drift-pt-handle ${idx === camSelectedWpIdx ? 'is-active' : ''}`;
        el.textContent = String(idx + 1);
        el.title = `Point ${idx + 1} (Drag to move)`;

        el.addEventListener('click', (e) => {
            e.stopPropagation();
            camSelectedWpIdx = idx;
            if (camDraftAnim.pushEnabled) {
                mapRef.jumpTo({ center: [wp.lng, wp.lat], zoom: wp.zoom });
            }
            syncDriftMarkersAndPath();
            renderCameraMotionEditor();
        });

        const marker = new maplibregl.Marker({ element: el, draggable: true })
            .setLngLat([wp.lng, wp.lat])
            .addTo(mapRef);

        marker.on('dragstart', () => {
            camSelectedWpIdx = idx;
        });
        marker.on('drag', () => {
            const ll = marker.getLngLat();
            wp.lng = ll.lng;
            wp.lat = ll.lat;
            drawDriftPathCanvasOnly();
        });
        marker.on('dragend', () => {
            const ll = marker.getLngLat();
            wp.lng = ll.lng;
            wp.lat = ll.lat;
            syncDriftMarkersAndPath();
            renderCameraMotionEditor();
        });

        driftMarkers.push(marker);
    });

    drawDriftPathCanvasOnly();
}

function ensureDefaultWaypointsForDraft(scene) {
    if (!camDraftAnim.waypoints) camDraftAnim.waypoints = [];
    const base = scene.camera || { center: [-96.5, 38.5], zoom: 3.8 };
    if (camDraftAnim.waypoints.length === 0) {
        const spanDeg = 45 / Math.pow(2, Math.max(0, base.zoom - 2));
        camDraftAnim.waypoints.push(
            { lng: base.center[0], lat: base.center[1], zoom: base.zoom },
            { lng: base.center[0] + spanDeg * 0.18, lat: base.center[1], zoom: base.zoom }
        );
    } else if (camDraftAnim.waypoints.length === 1) {
        const p0 = camDraftAnim.waypoints[0];
        const spanDeg = 45 / Math.pow(2, Math.max(0, (p0.zoom || base.zoom) - 2));
        camDraftAnim.waypoints.push({ lng: p0.lng + spanDeg * 0.18, lat: p0.lat, zoom: p0.zoom || base.zoom });
    }
    camDraftAnim.waypoints.forEach((w) => {
        if (!Number.isFinite(w.zoom)) w.zoom = base.zoom;
    });
}

function openCameraMotionEditor(scene, toggleKind = null) {
    if (!scene || !mapRef) return;
    clearFlyRouteVisualization();

    camEditorOpen = true;
    camEditorSceneId = scene.id;
    camOrigSnapshot = {
        camera: JSON.parse(JSON.stringify(scene.camera)),
        cameraMotion: scene.cameraMotion,
        cameraAnim: JSON.parse(JSON.stringify(getSceneCameraAnim(scene)))
    };
    camDraftAnim = JSON.parse(JSON.stringify(getSceneCameraAnim(scene)));

    if (toggleKind === 'push') {
        camDraftAnim.pushEnabled = true;
        if (!Number.isFinite(camDraftAnim.endZoom) || camDraftAnim.endZoom === scene.camera.zoom) {
            camDraftAnim.endZoom = scene.camera.zoom + 0.8;
        }
    } else if (toggleKind === 'drift') {
        camDraftAnim.driftEnabled = true;
        ensureDefaultWaypointsForDraft(scene);
    }

    camSelectedWpIdx = 0;
    camClickToAdd = false;

    const wsGrid = panelEl?.querySelector('.mv-workspace-grid');
    const camHost = panelEl?.querySelector('#mv-cam-editor-host');
    if (wsGrid) wsGrid.style.display = 'none';
    if (camHost) camHost.style.display = 'flex';

    bindCameraEditorMapListeners(scene);
    renderCameraMotionEditor();
}

function bindCameraEditorMapListeners(scene) {
    clearDriftPathVisualization();
    if (!mapRef || !camEditorOpen) return;

    if (camDraftAnim.driftEnabled) {
        syncDriftMarkersAndPath();
        camMapMoveListener = () => drawDriftPathCanvasOnly();
        mapRef.on('move', camMapMoveListener);

        camMapClickListener = (e) => {
            if (!camEditorOpen || !camClickToAdd || !camDraftAnim?.driftEnabled) return;
            const wp = {
                lng: e.lngLat.lng,
                lat: e.lngLat.lat,
                zoom: mapRef.getZoom()
            };
            camDraftAnim.waypoints.push(wp);
            camSelectedWpIdx = camDraftAnim.waypoints.length - 1;
            syncDriftMarkersAndPath();
            renderCameraMotionEditor();
        };
        mapRef.on('click', camMapClickListener);
        mapRef.getCanvas().style.cursor = camClickToAdd ? 'crosshair' : '';
    } else if (camDraftAnim.pushEnabled) {
        mapRef.jumpTo({
            center: scene.camera.center,
            zoom: Number.isFinite(camDraftAnim.endZoom) ? camDraftAnim.endZoom : scene.camera.zoom,
            bearing: scene.camera.bearing,
            pitch: scene.camera.pitch
        });
        camZoomListener = () => {
            if (!camEditorOpen || !camDraftAnim.pushEnabled || camDraftAnim.driftEnabled) return;
            camDraftAnim.endZoom = mapRef.getZoom();
            const readout = panelEl?.querySelector('#mv-cam-zoom-readout');
            if (readout) {
                readout.textContent = `${scene.camera.zoom.toFixed(2)}x → ${camDraftAnim.endZoom.toFixed(2)}x`;
            }
        };
        mapRef.on('zoom', camZoomListener);
    }
}

function closeCameraMotionEditor(commit = false) {
    if (!camEditorOpen) return;
    const scene = getScenes().find((s) => s.id === camEditorSceneId);

    clearDriftPathVisualization();
    camEditorOpen = false;

    if (scene && commit && camDraftAnim) {
        scene.cameraAnim = JSON.parse(JSON.stringify(camDraftAnim));
        if (camDraftAnim.pushEnabled && camDraftAnim.driftEnabled) scene.cameraMotion = 'both';
        else if (camDraftAnim.pushEnabled) scene.cameraMotion = 'push';
        else if (camDraftAnim.driftEnabled) scene.cameraMotion = 'drift';
        else scene.cameraMotion = 'still';

        if (camDraftAnim.driftEnabled && camDraftAnim.waypoints?.length >= 1) {
            scene.camera.center = [camDraftAnim.waypoints[0].lng, camDraftAnim.waypoints[0].lat];
            if (camDraftAnim.pushEnabled && Number.isFinite(camDraftAnim.waypoints[0].zoom)) {
                scene.camera.zoom = camDraftAnim.waypoints[0].zoom;
            }
        }
    } else if (scene && !commit && camOrigSnapshot) {
        scene.camera = camOrigSnapshot.camera;
        scene.cameraMotion = camOrigSnapshot.cameraMotion;
        scene.cameraAnim = camOrigSnapshot.cameraAnim;
    }

    if (scene && mapRef && scene.camera) {
        mapRef.jumpTo(scene.camera);
    }

    camDraftAnim = null;
    camOrigSnapshot = null;
    camEditorSceneId = null;
    camClickToAdd = false;

    const wsGrid = panelEl?.querySelector('.mv-workspace-grid');
    const camHost = panelEl?.querySelector('#mv-cam-editor-host');
    if (camHost) { camHost.style.display = 'none'; camHost.innerHTML = ''; }
    if (wsGrid) wsGrid.style.display = 'grid';

    renderAll();
}

function renderCameraMotionEditor() {
    const camHost = panelEl?.querySelector('#mv-cam-editor-host');
    const scene = getScenes().find((s) => s.id === camEditorSceneId);
    if (!camHost || !scene || !camDraftAnim) return;

    const pushOn = camDraftAnim.pushEnabled;
    const driftOn = camDraftAnim.driftEnabled;
    const bothOn = pushOn && driftOn;

    const modeTitle = bothOn
        ? 'Camera Path & Zoom'
        : (driftOn ? 'Camera Drift Path' : (pushOn ? 'Camera Zoom (Push-in / Out)' : 'Camera Still'));

    const speedMode = driftOn ? camDraftAnim.driftCurve : camDraftAnim.pushCurve;
    const speedExp = driftOn ? camDraftAnim.driftExp : camDraftAnim.pushExp;

    let bodyHtml = '';
    if (!pushOn && !driftOn) {
        bodyHtml = `<div class="mv-cam-empty">Select <b>Push-in</b>, <b>Drift</b>, or <b>both</b> above to animate the camera for this scene.</div>`;
    } else if (pushOn && !driftOn) {
        const endZ = Number.isFinite(camDraftAnim.endZoom) ? camDraftAnim.endZoom : scene.camera.zoom;
        bodyHtml = `
            <div class="mv-cam-cols">
                <div class="mv-cam-col">
                    <div class="mv-cam-prompt">Zoom the map to your desired end point (zoom in or out).</div>
                    <div class="mv-cam-zoom-box">
                        <span class="mv-form-label">Range</span>
                        <span id="mv-cam-zoom-readout" class="mv-cam-zoom-readout">${scene.camera.zoom.toFixed(2)}x → ${endZ.toFixed(2)}x</span>
                        <button type="button" id="btn-cam-reset-zoom" class="mv-secondary-btn" style="padding:0 10px;">Reset to Start</button>
                    </div>
                </div>
                <div class="mv-cam-col">
                    <div class="mv-form-row">
                        <span class="mv-form-label">Speed</span>
                        <div class="mv-seg-group">
                            ${[
                                { id: 'linear', label: 'Linear' },
                                { id: 'exponential', label: 'Exponential' },
                                { id: 'variable', label: 'Variable' }
                            ].map((c) => `<button type="button" class="mv-seg-btn ${speedMode === c.id ? 'active' : ''}" data-cam-speed="${c.id}">${c.label}</button>`).join('')}
                        </div>
                    </div>
                    ${speedMode === 'exponential' ? `
                        <div class="mv-form-row">
                            <span class="mv-form-label">Exponent</span>
                            <input id="mv-cam-exp-slider" class="basemap-range-slider" type="range" min="0.2" max="5.0" step="0.1" value="${speedExp}" />
                            <span id="mv-cam-exp-val" class="mv-val-readout">${Number(speedExp).toFixed(1)}</span>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    } else {
        const wps = camDraftAnim.waypoints || [];
        const selWp = wps[camSelectedWpIdx] || wps[0];
        bodyHtml = `
            <div class="mv-cam-cols">
                <div class="mv-cam-col">
                    <div class="mv-cam-prompt">
                        ${bothOn
                            ? 'Pan & zoom the map, then click <b>+ Add Point</b> (or click a point to set its zoom).'
                            : 'Drag the numbered points on the map or click <b>+ Add Point</b> to build your path.'}
                    </div>
                    <div class="mv-cam-wp-toolbar">
                        <button type="button" id="btn-cam-add-wp" class="mv-top-btn">+ Add Point</button>
                        <button type="button" id="btn-cam-click-add" class="mv-top-btn ${camClickToAdd ? 'is-active-pill' : ''}">Click Map: ${camClickToAdd ? 'ON' : 'OFF'}</button>
                        ${bothOn && selWp ? `<button type="button" id="btn-cam-update-wp" class="mv-top-btn">Set #${camSelectedWpIdx + 1} to Map</button>` : ''}
                    </div>
                    <div class="mv-cam-wp-list">
                        ${wps.map((wp, idx) => `
                            <div class="mv-cam-wp-chip ${idx === camSelectedWpIdx ? 'active' : ''}" data-wp-idx="${idx}">
                                <span>#${idx + 1}${bothOn ? ` · z${wp.zoom.toFixed(1)}` : ''}</span>
                                ${wps.length > 2 ? `<button type="button" class="mv-cam-wp-del" data-wp-del="${idx}" title="Remove point">×</button>` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div class="mv-cam-col">
                    <div class="mv-form-row">
                        <span class="mv-form-label">Path</span>
                        <div class="mv-seg-group">
                            <button type="button" class="mv-seg-btn ${camDraftAnim.driftPath !== 'rigid' ? 'active' : ''}" data-cam-path="smooth">Smooth</button>
                            <button type="button" class="mv-seg-btn ${camDraftAnim.driftPath === 'rigid' ? 'active' : ''}" data-cam-path="rigid">Rigid</button>
                        </div>
                    </div>
                    <div class="mv-form-row">
                        <span class="mv-form-label">Speed</span>
                        <div class="mv-seg-group">
                            ${[
                                { id: 'linear', label: 'Linear' },
                                { id: 'exponential', label: 'Exponential' },
                                { id: 'dynamic', label: 'Dynamic' }
                            ].map((c) => `<button type="button" class="mv-seg-btn ${speedMode === c.id ? 'active' : ''}" data-cam-speed="${c.id}">${c.label}</button>`).join('')}
                        </div>
                    </div>
                    ${speedMode === 'exponential' ? `
                        <div class="mv-form-row">
                            <span class="mv-form-label">Exponent</span>
                            <input id="mv-cam-exp-slider" class="basemap-range-slider" type="range" min="0.2" max="5.0" step="0.1" value="${speedExp}" />
                            <span id="mv-cam-exp-val" class="mv-val-readout">${Number(speedExp).toFixed(1)}</span>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    camHost.innerHTML = `
        <div class="mv-cam-header">
            <div class="mv-cam-header-left">
                <span class="mv-cam-title">${modeTitle}</span>
                <div class="mv-cam-mode-pills">
                    <button type="button" class="mv-cam-toggle-pill ${pushOn ? 'active' : ''}" data-cam-toggle="push">Push-in</button>
                    <button type="button" class="mv-cam-toggle-pill ${driftOn ? 'active' : ''}" data-cam-toggle="drift">Drift</button>
                </div>
            </div>
            <div class="mv-cam-header-actions">
                <button type="button" id="btn-cam-cancel" class="le-cancel-btn">Cancel</button>
                <button type="button" id="btn-cam-done" class="mv-present-btn">Done</button>
            </div>
        </div>
        <div class="mv-cam-body">${bodyHtml}</div>
    `;

    camHost.querySelector('#btn-cam-cancel')?.addEventListener('click', () => closeCameraMotionEditor(false));
    camHost.querySelector('#btn-cam-done')?.addEventListener('click', () => closeCameraMotionEditor(true));

    camHost.querySelectorAll('[data-cam-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const kind = btn.dataset.camToggle;
            if (kind === 'push') {
                camDraftAnim.pushEnabled = !camDraftAnim.pushEnabled;
                if (camDraftAnim.pushEnabled && !Number.isFinite(camDraftAnim.endZoom)) {
                    camDraftAnim.endZoom = scene.camera.zoom + 0.8;
                }
            } else {
                camDraftAnim.driftEnabled = !camDraftAnim.driftEnabled;
                if (camDraftAnim.driftEnabled) ensureDefaultWaypointsForDraft(scene);
            }
            bindCameraEditorMapListeners(scene);
            renderCameraMotionEditor();
        });
    });

    camHost.querySelector('#btn-cam-reset-zoom')?.addEventListener('click', () => {
        camDraftAnim.endZoom = scene.camera.zoom;
        mapRef?.jumpTo(scene.camera);
        renderCameraMotionEditor();
    });

    camHost.querySelector('#btn-cam-add-wp')?.addEventListener('click', () => {
        if (!mapRef) return;
        const c = mapRef.getCenter();
        camDraftAnim.waypoints.push({ lng: c.lng, lat: c.lat, zoom: mapRef.getZoom() });
        camSelectedWpIdx = camDraftAnim.waypoints.length - 1;
        syncDriftMarkersAndPath();
        renderCameraMotionEditor();
    });

    camHost.querySelector('#btn-cam-click-add')?.addEventListener('click', () => {
        camClickToAdd = !camClickToAdd;
        if (mapRef) mapRef.getCanvas().style.cursor = camClickToAdd ? 'crosshair' : '';
        renderCameraMotionEditor();
    });

    camHost.querySelector('#btn-cam-update-wp')?.addEventListener('click', () => {
        if (!mapRef || !camDraftAnim.waypoints[camSelectedWpIdx]) return;
        const c = mapRef.getCenter();
        camDraftAnim.waypoints[camSelectedWpIdx] = { lng: c.lng, lat: c.lat, zoom: mapRef.getZoom() };
        syncDriftMarkersAndPath();
        renderCameraMotionEditor();
    });

    camHost.querySelectorAll('[data-wp-idx]').forEach((chip) => {
        chip.addEventListener('click', (e) => {
            if (e.target.closest('[data-wp-del]')) return;
            const idx = parseInt(chip.dataset.wpIdx, 10);
            camSelectedWpIdx = idx;
            const wp = camDraftAnim.waypoints[idx];
            if (wp && mapRef) {
                mapRef.jumpTo({ center: [wp.lng, wp.lat], zoom: bothOn ? wp.zoom : mapRef.getZoom() });
            }
            syncDriftMarkersAndPath();
            renderCameraMotionEditor();
        });
    });

    camHost.querySelectorAll('[data-wp-del]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.dataset.wpDel, 10);
            if (camDraftAnim.waypoints.length <= 2) return;
            camDraftAnim.waypoints.splice(idx, 1);
            camSelectedWpIdx = Math.max(0, Math.min(camDraftAnim.waypoints.length - 1, camSelectedWpIdx));
            syncDriftMarkersAndPath();
            renderCameraMotionEditor();
        });
    });

    camHost.querySelectorAll('[data-cam-path]').forEach((btn) => {
        btn.addEventListener('click', () => {
            camDraftAnim.driftPath = btn.dataset.camPath;
            drawDriftPathCanvasOnly();
            renderCameraMotionEditor();
        });
    });

    camHost.querySelectorAll('[data-cam-speed]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (driftOn) camDraftAnim.driftCurve = btn.dataset.camSpeed;
            else camDraftAnim.pushCurve = btn.dataset.camSpeed;
            renderCameraMotionEditor();
        });
    });

    camHost.querySelector('#mv-cam-exp-slider')?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        if (driftOn) camDraftAnim.driftExp = val;
        else camDraftAnim.pushExp = val;
        const vEl = camHost.querySelector('#mv-cam-exp-val');
        if (vEl) vEl.textContent = val.toFixed(1);
    });
}

function clearFlyRouteVisualization() {
    if (flyRouteMarker) {
        flyRouteMarker.remove();
        flyRouteMarker = null;
    }
    if (flyRouteCanvas) {
        flyRouteCanvas.style.display = 'none';
        const c = flyRouteCanvas.getContext('2d');
        c?.clearRect(0, 0, flyRouteCanvas.width, flyRouteCanvas.height);
    }
}

function syncFlyRouteVisualization() {
    const scene = getSelectedScene();
    const scenesList = getScenes();
    const sceneIdx = scene ? scenesList.findIndex((s) => s.id === scene.id) : -1;

    if (!isOpen || isScenePreviewing() || activeTab !== 'transition' || sceneIdx <= 0 || scene?.transitionIn?.type !== 'fly') {
        clearFlyRouteVisualization();
        return;
    }

    const prevScene = scenesList[sceneIdx - 1];
    const c0 = prevScene?.camera?.center;
    const c1 = scene?.camera?.center;
    if (!c0 || !c1 || !mapRef) {
        clearFlyRouteVisualization();
        return;
    }

    const mid = scene.transitionIn.midpoint || getDefaultFlyMidpoint(prevScene.camera, scene.camera);

    if (!flyRouteCanvas) {
        flyRouteCanvas = document.createElement('canvas');
        flyRouteCanvas.id = 'movie-fly-route-canvas';
        flyRouteCanvas.className = 'movie-fly-route-canvas';
        document.body.appendChild(flyRouteCanvas);
    }

    const drawRouteCurve = () => {
        if (!flyRouteCanvas || !mapRef) return;
        const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
        const w = Math.round(window.innerWidth / z);
        const h = Math.round(window.innerHeight / z);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        if (flyRouteCanvas.width !== w * dpr || flyRouteCanvas.height !== h * dpr) {
            flyRouteCanvas.width = w * dpr;
            flyRouteCanvas.height = h * dpr;
        }

        const rc = flyRouteCanvas.getContext('2d');
        rc.setTransform(dpr, 0, 0, dpr, 0, 0);
        rc.clearRect(0, 0, w, h);

        const p0 = mapRef.project(c0);
        const p1 = mapRef.project(c1);
        const pm = mapRef.project(mid);

        // Draw curved route line on map
        rc.save();
        rc.strokeStyle = '#2563eb';
        rc.lineWidth = 2.5;
        rc.setLineDash([6, 5]);
        rc.beginPath();
        rc.moveTo(p0.x, p0.y);
        rc.quadraticCurveTo(2 * pm.x - 0.5 * (p0.x + p1.x), 2 * pm.y - 0.5 * (p0.y + p1.y), p1.x, p1.y);
        rc.stroke();

        // Endpoints
        [p0, p1].forEach((p) => {
            rc.fillStyle = '#2563eb';
            rc.beginPath();
            rc.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
            rc.fill();
        });
        rc.restore();
    };

    flyRouteCanvas.style.display = 'block';
    drawRouteCurve();

    if (!flyRouteMarker) {
        const el = document.createElement('div');
        el.className = 'mv-fly-midpoint-handle';
        el.title = 'Drag to curve flight route';
        flyRouteMarker = new maplibregl.Marker({ element: el, draggable: true })
            .setLngLat(mid)
            .addTo(mapRef);

        flyRouteMarker.on('drag', () => {
            const ll = flyRouteMarker.getLngLat();
            scene.transitionIn.midpoint = [ll.lng, ll.lat];
            drawRouteCurve();
        });
        flyRouteMarker.on('dragend', () => {
            const ll = flyRouteMarker.getLngLat();
            updateSceneTransition(scene.id, { midpoint: [ll.lng, ll.lat] });
        });
    } else {
        flyRouteMarker.setLngLat(mid);
    }
}

function formatTimer(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(s / 60);
    const rem = (s % 60).toFixed(1).padStart(4, '0');
    return `${mins}:${rem}`;
}

export function isMovieModeOpen() {
    return isOpen;
}

export function toggleMovieMode(force = null) {
    const next = force !== null ? Boolean(force) : !isOpen;
    if (next === isOpen) return;
    isOpen = next;

    document.body.classList.toggle('movie-mode-open', isOpen);
    const railBtn = document.getElementById('btn-movie-mode');
    if (railBtn) {
        railBtn.classList.toggle('active', isOpen);
        railBtn.setAttribute('aria-expanded', String(isOpen));
    }
    if (panelEl) {
        panelEl.style.display = isOpen ? 'flex' : 'none';
    }

    if (isOpen) {
        renderAll();
    } else {
        closeCameraMotionEditor(false);
        stopMoviePlayback();
        clearFlyRouteVisualization();
        hideCardContextMenu();
    }

    requestAnimationFrame(() => {
        if (mapRef && typeof mapRef.resize === 'function') mapRef.resize();
    });
}

function hideCardContextMenu() {
    if (cardCtxMenu) cardCtxMenu.style.display = 'none';
}

function showCardContextMenu(clientX, clientY, sceneId) {
    if (!cardCtxMenu) {
        cardCtxMenu = document.createElement('div');
        cardCtxMenu.id = 'movie-card-ctx-menu';
        cardCtxMenu.className = 'legend-context-menu';
        document.body.appendChild(cardCtxMenu);
        cardCtxMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

    cardCtxMenu.innerHTML = `
        <button type="button" class="legend-ctx-item" data-act="update">Update from current map</button>
        <button type="button" class="legend-ctx-item" data-act="duplicate">Duplicate scene</button>
        <button type="button" class="legend-ctx-item is-danger-item" data-act="delete">Delete scene</button>
    `;

    cardCtxMenu.querySelector('[data-act="update"]')?.addEventListener('click', () => {
        hideCardContextMenu();
        updateSceneFromCurrentMap(sceneId);
    });
    cardCtxMenu.querySelector('[data-act="duplicate"]')?.addEventListener('click', () => {
        hideCardContextMenu();
        duplicateScene(sceneId);
    });
    cardCtxMenu.querySelector('[data-act="delete"]')?.addEventListener('click', () => {
        hideCardContextMenu();
        deleteScene(sceneId);
    });

    cardCtxMenu.style.display = 'flex';
    const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const x = Math.max(8, Math.min((window.innerWidth / z) - 190, clientX / z));
    const y = Math.max(8, Math.min((window.innerHeight / z) - 130, clientY / z));
    cardCtxMenu.style.left = `${Math.round(x)}px`;
    cardCtxMenu.style.top = `${Math.round(y)}px`;
}

/* =========================================================================
   RENDERING: TOP BAR, TIME BAR, SCENE CARDS, & 3-TAB INSPECTOR
   ========================================================================= */

function renderTopRow() {
    const timerEl = panelEl?.querySelector('#movie-timer-readout');
    if (timerEl) {
        timerEl.textContent = `${formatTimer(getPlayheadSec())} / ${formatTimer(getMovieTotalDuration())}`;
    }

    const updateBtn = panelEl?.querySelector('#btn-mv-update-scene');
    if (updateBtn) {
        updateBtn.disabled = !getSelectedScene();
    }

    const prevBtn = panelEl?.querySelector('#btn-mv-preview');
    if (prevBtn) {
        const active = isScenePreviewing();
        prevBtn.classList.toggle('is-previewing', active);
        prevBtn.disabled = !active && getScenes().length === 0;
        prevBtn.innerHTML = active
            ? `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg><span>Stop preview</span>`
            : `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg><span>Preview scene</span>`;
    }
}

function renderTimeBar() {
    const host = panelEl?.querySelector('#movie-timebar-host');
    if (!host) return;

    const segs = getMovieTimelineSegments();
    const total = Math.max(1, getMovieTotalDuration());
    const sel = getSelectedMovieItem();
    const scenesList = getScenes();

    // Build ruler ticks
    const stepSec = total <= 15 ? 5 : (total <= 45 ? 5 : 10);
    let ticksHtml = '';
    for (let t = 0; t <= Math.floor(total); t += stepSec) {
        const pct = (t / total) * 100;
        const m = Math.floor(t / 60);
        const s = String(t % 60).padStart(2, '0');
        ticksHtml += `<span class="mv-ruler-tick" style="left: ${pct.toFixed(2)}%;">${m}:${s}</span>`;
    }

    const blocksHtml = segs.map((seg) => {
        const wPct = (seg.duration / total) * 100;
        const isSel = sel.kind === seg.kind && sel.sceneId === seg.sceneId;

        if (seg.kind === 'transition') {
            const tInfo = TRANSITION_OPTIONS.find((o) => o.id === seg.transition.type);
            return `
                <div
                    class="mv-tb-trans ${isSel ? 'is-selected' : ''}"
                    style="width: ${wPct.toFixed(3)}%;"
                    data-tb-kind="transition"
                    data-tb-id="${seg.sceneId}"
                    title="${tInfo?.label || 'Transition'} (${seg.duration.toFixed(1)}s)"
                ></div>
            `;
        }

        const label = wPct > 12 ? `${seg.sceneIndex + 1} · ${seg.scene.name}` : `${seg.sceneIndex + 1}`;
        const hasWait = seg.scene.whenDone === 'wait';

        return `
            <div
                class="mv-tb-scene ${isSel ? 'is-selected' : ''}"
                style="width: ${wPct.toFixed(3)}%;"
                data-tb-kind="scene"
                data-tb-id="${seg.sceneId}"
                title="${seg.scene.name} (${seg.duration.toFixed(1)}s)"
            >
                <span class="mv-tb-scene-label">${label}</span>
                ${hasWait ? `<span class="mv-tb-wait-badge" title="Waits for Space">⏸</span>` : ''}
                <span class="mv-tb-resize-edge" data-resize-scene="${seg.sceneId}" title="Drag to adjust length"></span>
            </div>
        `;
    }).join('');

    const headPct = scenesList.length > 0 ? Math.max(0, Math.min(100, (getPlayheadSec() / total) * 100)) : 0;

    host.innerHTML = `
        <div class="mv-ruler">${ticksHtml}</div>
        <div id="mv-tb-track" class="mv-tb-track">
            ${scenesList.length === 0
                ? `<div class="mv-tb-empty">Click <b>Save view as new scene</b> to start building your movie</div>`
                : blocksHtml
            }
            ${scenesList.length > 0 ? `
                <div id="mv-playhead" class="mv-playhead" style="left: ${headPct.toFixed(3)}%;">
                    <span class="mv-playhead-cap"></span>
                </div>
            ` : ''}
        </div>
    `;

    // Click block -> select scene/transition & restore scene
    host.querySelectorAll('[data-tb-id]').forEach((el) => {
        el.addEventListener('click', (e) => {
            if (e.target.closest('.mv-tb-resize-edge')) return;
            const kind = el.dataset.tbKind;
            const id = el.dataset.tbId;
            selectMovieItem(kind, id);
            activeTab = kind === 'transition' ? 'transition' : 'scene';
            if (kind === 'scene') {
                const idx = scenesList.findIndex((s) => s.id === id);
                if (idx !== -1) restoreSceneToMap(scenesList[idx], scenesList[idx + 1] || null);
            }
            renderAll();
        });
    });

    // Edge drag resize scene duration
    host.querySelectorAll('.mv-tb-resize-edge').forEach((edge) => {
        edge.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const sceneId = edge.dataset.resizeScene;
            const scene = scenesList.find((s) => s.id === sceneId);
            const track = host.querySelector('#mv-tb-track');
            if (!scene || !track) return;

            const startX = e.clientX;
            const origDur = scene.duration;
            const trackRect = track.getBoundingClientRect();
            const pxPerSec = Math.max(10, trackRect.width / total);

            const onMove = (me) => {
                const dx = me.clientX - startX;
                const nextDur = Math.max(0.1, Math.min(60, Math.round((origDur + dx / pxPerSec) * 10) / 10));
                scene.duration = nextDur;
                syncDurationLive(scene);
            };
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                renderTimeBar();
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        });
    });

    // Playhead scrub drag
    const trackEl = host.querySelector('#mv-tb-track');
    const playheadEl = host.querySelector('#mv-playhead');
    if (trackEl && playheadEl && scenesList.length > 0) {
        const scrubFromEvent = (ev) => {
            const r = trackEl.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
            setPlayheadSec(pct * total);
        };

        playheadEl.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const onMove = (me) => scrubFromEvent(me);
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        });
    }
}

function getSceneRangeLabel(scene) {
    if (!scene) return '';
    if (scene.mode === 'radar') {
        const snap = scene.radarSnapshot || {};
        const tag = (snap.viewType === 'local' && snap.stationId) ? snap.stationId : 'Composite';
        const steps = scene.availableSteps || [];
        if (scene.forecastPlay) {
            const fLbl = steps[scene.fromStepIndex]?.label || `Fr ${Number(scene.fromStepIndex ?? 0) + 1}`;
            const tLbl = steps[scene.toStepIndex]?.label || `Fr ${Number(scene.toStepIndex ?? 0) + 1}`;
            return `${tag} · ${fLbl}→${tLbl}`;
        }
        return `${tag} · ${scene.stepLabel || 'LIVE'}`;
    }
    return scene.forecastPlay
        ? `${formatStepLabel(scene.fromStepIndex)}→${formatStepLabel(scene.toStepIndex)}`
        : scene.stepLabel;
}

function syncDurationLive(scene) {
    renderTopRow();
    const segs = getMovieTimelineSegments();
    const nextTotal = Math.max(0.1, getMovieTotalDuration());
    const track = panelEl?.querySelector('#mv-tb-track');
    if (track) {
        const blocks = track.querySelectorAll('[data-tb-id]');
        segs.forEach((seg, idx) => {
            const el = blocks[idx];
            if (el) el.style.width = `${((seg.duration / nextTotal) * 100).toFixed(3)}%`;
        });
        const ph = track.querySelector('#mv-playhead');
        if (ph) ph.style.left = `${Math.max(0, Math.min(100, (getPlayheadSec() / nextTotal) * 100)).toFixed(3)}%`;
    }
    const durInput = panelEl?.querySelector('#mv-scene-dur');
    if (durInput && document.activeElement !== durInput) {
        durInput.value = String(scene.duration);
    }
    const durValEl = panelEl?.querySelector('#mv-scene-dur-val');
    if (durValEl) durValEl.textContent = `${scene.duration}s`;
    const cardSub = panelEl?.querySelector(`.mv-scene-card[data-scene-id="${scene.id}"] .mv-card-sub`);
    if (cardSub) {
        cardSub.textContent = `${scene.duration}s · ${getSceneRangeLabel(scene)} · ${(scene.drawings || []).length} drawn`;
    }
}

function renderSceneCards() {
    const strip = panelEl?.querySelector('#movie-cards-strip');
    if (!strip) return;

    const scenesList = getScenes();
    const sel = getSelectedMovieItem();
    const cardsKey = scenesList.map((s) => s.id).join('|');

    // Fast in-place update when scene list order hasn't changed (avoids re-decoding all thumbnails)
    if (strip.dataset.cardsKey === cardsKey) {
        scenesList.forEach((scene, idx) => {
            if (idx > 0) {
                const tr = scene.transitionIn || { type: 'cut', duration: 0 };
                const tInfo = TRANSITION_OPTIONS.find((o) => o.id === tr.type);
                const trSelected = sel.kind === 'transition' && sel.sceneId === scene.id;
                const trText = tr.type === 'cut' ? 'Cut' : `${tInfo?.label || tr.type} · ${(tr.duration || 0).toFixed(1)}s`;
                const trBtn = strip.querySelector(`[data-card-trans-id="${scene.id}"]`);
                if (trBtn) {
                    trBtn.classList.toggle('is-selected', trSelected);
                    trBtn.innerHTML = `<span class="mv-card-trans-icon">${tInfo?.icon || ''}</span><span>${trText}</span>`;
                }
            }

            const card = strip.querySelector(`.mv-scene-card[data-scene-id="${scene.id}"]`);
            if (!card) return;
            const isCardSel = sel.kind === 'scene' && sel.sceneId === scene.id;
            card.classList.toggle('is-selected', isCardSel);

            const titleEl = card.querySelector('.mv-card-title');
            if (titleEl && titleEl.textContent !== scene.name) titleEl.textContent = scene.name;

            const subText = `${scene.duration}s · ${getSceneRangeLabel(scene)} · ${(scene.drawings || []).length} drawn`;
            const subEl = card.querySelector('.mv-card-sub');
            if (subEl && subEl.textContent !== subText) subEl.textContent = subText;

            const thumbWrap = card.querySelector('.mv-card-thumb');
            if (thumbWrap && scene.thumbnail) {
                const img = thumbWrap.querySelector('img');
                const sig = `${scene.thumbnail.length}:${scene.thumbnail.slice(-24)}`;
                if (img && img.dataset.thumbSig !== sig) {
                    img.src = scene.thumbnail;
                    img.dataset.thumbSig = sig;
                }
            }
            const spaceTag = card.querySelector('.mv-card-space-tag');
            if (scene.whenDone === 'wait' && !spaceTag && thumbWrap) {
                const tag = document.createElement('span');
                tag.className = 'mv-card-space-tag';
                tag.textContent = '⏸ Space';
                thumbWrap.appendChild(tag);
            } else if (scene.whenDone !== 'wait' && spaceTag) {
                spaceTag.remove();
            }
        });
        return;
    }

    strip.dataset.cardsKey = cardsKey;
    let html = '';

    scenesList.forEach((scene, idx) => {
        if (idx > 0) {
            const tr = scene.transitionIn || { type: 'cut', duration: 0 };
            const tInfo = TRANSITION_OPTIONS.find((o) => o.id === tr.type);
            const trSelected = sel.kind === 'transition' && sel.sceneId === scene.id;
            const trText = tr.type === 'cut' ? 'Cut' : `${tInfo?.label || tr.type} · ${(tr.duration || 0).toFixed(1)}s`;
            html += `
                <button
                    type="button"
                    class="mv-card-trans-pill ${trSelected ? 'is-selected' : ''}"
                    data-card-trans-id="${scene.id}"
                    title="Edit transition into scene ${idx + 1}"
                >
                    <span class="mv-card-trans-icon">${tInfo?.icon || ''}</span>
                    <span>${trText}</span>
                </button>
            `;
        }

        const isCardSel = sel.kind === 'scene' && sel.sceneId === scene.id;
        const rangeStr = getSceneRangeLabel(scene);
        const drawCount = (scene.drawings || []).length;

        html += `
            <div
                class="mv-scene-card ${isCardSel ? 'is-selected' : ''}"
                draggable="true"
                data-scene-id="${scene.id}"
                data-scene-idx="${idx}"
            >
                <div class="mv-card-thumb">
                    ${scene.thumbnail ? `<img src="${scene.thumbnail}" data-thumb-sig="${scene.thumbnail.length}:${scene.thumbnail.slice(-24)}" alt="${scene.name}" draggable="false" />` : ''}
                    <span class="mv-card-num">${idx + 1}</span>
                    ${scene.whenDone === 'wait' ? `<span class="mv-card-space-tag">⏸ Space</span>` : ''}
                </div>
                <div class="mv-card-meta">
                    <div class="mv-card-title">${scene.name}</div>
                    <div class="mv-card-sub">${scene.duration}s · ${rangeStr} · ${drawCount} drawn</div>
                </div>
            </div>
        `;
    });

    html += `
        <button type="button" id="btn-mv-add-card" class="mv-add-scene-card">
            <span class="mv-add-plus">+</span>
            <span>Add scene</span>
        </button>
    `;

    strip.innerHTML = html;

    strip.querySelector('#btn-mv-add-card')?.addEventListener('click', () => {
        saveCurrentViewAsNewScene();
    });

    strip.querySelectorAll('[data-card-trans-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
            selectMovieItem('transition', btn.dataset.cardTransId);
            activeTab = 'transition';
            renderAll();
        });
    });

    strip.querySelectorAll('.mv-scene-card').forEach((card) => {
        const sceneId = card.dataset.sceneId;
        const idx = parseInt(card.dataset.sceneIdx, 10);

        card.addEventListener('click', () => {
            const liveScenes = getScenes();
            const liveIdx = liveScenes.findIndex((s) => s.id === sceneId);
            selectMovieItem('scene', sceneId);
            if (activeTab === 'transition') activeTab = 'scene';
            if (liveIdx !== -1) restoreSceneToMap(liveScenes[liveIdx], liveScenes[liveIdx + 1] || null);
            renderAll();
        });

        card.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showCardContextMenu(e.clientX, e.clientY, sceneId);
        });

        card.addEventListener('dragstart', () => {
            dragCardFromIdx = idx;
            card.classList.add('is-dragging');
        });
        card.addEventListener('dragend', () => {
            dragCardFromIdx = null;
            card.classList.remove('is-dragging');
        });
        card.addEventListener('dragover', (e) => e.preventDefault());
        card.addEventListener('drop', (e) => {
            e.preventDefault();
            if (dragCardFromIdx !== null && dragCardFromIdx !== idx) {
                reorderScenes(dragCardFromIdx, idx);
            }
            dragCardFromIdx = null;
        });
    });
}

function renderInspector() {
    const tabsHost = panelEl?.querySelector('#mv-inspector-tabs');
    const bodyHost = panelEl?.querySelector('#mv-inspector-body');
    if (!tabsHost || !bodyHost) return;

    const scene = getSelectedScene();
    const scenesList = getScenes();
    const sceneIdx = scene ? scenesList.findIndex((s) => s.id === scene.id) : -1;
    const drawCount = scene ? (scene.drawings || []).length : 0;

    tabsHost.innerHTML = `
        <button type="button" class="mv-tab-btn ${activeTab === 'scene' ? 'active' : ''}" data-mv-tab="scene">Scene</button>
        <button type="button" class="mv-tab-btn ${activeTab === 'drawings' ? 'active' : ''}" data-mv-tab="drawings">Drawings · ${drawCount}</button>
        <button type="button" class="mv-tab-btn ${activeTab === 'transition' ? 'active' : ''}" data-mv-tab="transition">Transition in</button>
    `;

    tabsHost.querySelectorAll('[data-mv-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            activeTab = btn.dataset.mvTab;
            renderInspector();
        });
    });

    if (!scene) {
        bodyHost.innerHTML = `<div class="mv-empty-inspector">Save a scene to configure its forecast playback, drawing animations, and transitions.</div>`;
        return;
    }

    if (activeTab === 'scene') {
        const steps = scene.availableSteps || stateManager.globalSteps.map((s, i) => ({ index: i, label: formatStepLabel(s.step) }));

        bodyHost.innerHTML = `
            <div class="mv-form-row">
                <span class="mv-form-label">Name</span>
                <input id="mv-scene-name" class="mv-text-input" type="text" value="${scene.name.replace(/"/g, '&quot;')}" />
            </div>

            <div class="mv-form-row">
                <span class="mv-form-label">Length</span>
                <input id="mv-scene-dur" class="basemap-range-slider" type="range" min="0.1" max="30" step="0.1" value="${scene.duration}" />
                <span id="mv-scene-dur-val" class="mv-val-readout">${scene.duration}s</span>
            </div>

            <div class="mv-form-box">
                <div class="mv-form-row mv-space-between">
                    <label class="mv-check-label">
                        <input id="mv-fc-play" type="checkbox" ${scene.forecastPlay ? 'checked' : ''} />
                        <span>${scene.mode === 'radar'
                            ? `Radar Loop (${scene.radarSnapshot?.viewType === 'local' && scene.radarSnapshot?.stationId ? scene.radarSnapshot.stationId : 'Composite'}): Play`
                            : 'Forecast: Play'}</span>
                    </label>
                    ${scene.forecastPlay ? `
                        <label class="mv-check-label">
                            <input id="mv-fc-loop" type="checkbox" ${scene.forecastLoop ? 'checked' : ''} />
                            <span>Loop</span>
                        </label>
                    ` : ''}
                </div>
                ${scene.forecastPlay ? `
                    <div class="mv-form-row">
                        <select id="mv-fc-from" class="mv-select">${steps.map((s) => `<option value="${s.index}" ${s.index === scene.fromStepIndex ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
                        <span class="mv-arrow-sep">→</span>
                        <select id="mv-fc-to" class="mv-select">${steps.map((s) => `<option value="${s.index}" ${s.index === scene.toStepIndex ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
                        <input id="mv-fc-fps" class="mv-num-input" type="number" min="1" max="120" value="${scene.forecastFps || 4}" title="Frames per second" />
                        <span class="mv-unit-mini">fps</span>
                    </div>
                ` : ''}
            </div>

            <div class="mv-form-row">
                <span class="mv-form-label">Camera</span>
                <div class="mv-seg-group">
                    ${(() => {
                        const ca = getSceneCameraAnim(scene);
                        const isStill = !ca.pushEnabled && !ca.driftEnabled;
                        return `
                            <button type="button" class="mv-seg-btn ${isStill ? 'active' : ''}" data-cam="still">Still</button>
                            <button type="button" class="mv-seg-btn ${ca.pushEnabled ? 'active' : ''}" data-cam="push">Push-in</button>
                            <button type="button" class="mv-seg-btn ${ca.driftEnabled ? 'active' : ''}" data-cam="drift">Drift</button>
                        `;
                    })()}
                </div>
            </div>

            <div class="mv-form-row">
                <span class="mv-form-label">When done</span>
                <div class="mv-seg-group">
                    <button type="button" class="mv-seg-btn ${scene.whenDone === 'keep' ? 'active' : ''}" data-done="keep">Keep playing</button>
                    <button type="button" class="mv-seg-btn ${scene.whenDone === 'wait' ? 'active' : ''}" data-done="wait">Wait for Space</button>
                </div>
            </div>
        `;

        bodyHost.querySelector('#mv-scene-name')?.addEventListener('input', (e) => {
            scene.name = e.target.value || `Scene ${sceneIdx + 1}`;
            renderTimeBar();
            renderSceneCards();
        });
        const durEl = bodyHost.querySelector('#mv-scene-dur');
        durEl?.addEventListener('input', (e) => {
            scene.duration = parseFloat(e.target.value);
            syncDurationLive(scene);
        });
        durEl?.addEventListener('change', () => {
            renderTimeBar();
        });
        bodyHost.querySelector('#mv-fc-play')?.addEventListener('change', (e) => {
            updateSceneProp(scene.id, { forecastPlay: e.target.checked });
        });
        bodyHost.querySelector('#mv-fc-loop')?.addEventListener('change', (e) => {
            updateSceneProp(scene.id, { forecastLoop: e.target.checked });
        });
        bodyHost.querySelector('#mv-fc-from')?.addEventListener('change', (e) => {
            updateSceneProp(scene.id, { fromStepIndex: parseInt(e.target.value, 10) });
        });
        bodyHost.querySelector('#mv-fc-to')?.addEventListener('change', (e) => {
            updateSceneProp(scene.id, { toStepIndex: parseInt(e.target.value, 10) });
        });
        bodyHost.querySelector('#mv-fc-fps')?.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10);
            if (v >= 1 && v <= 120) scene.forecastFps = v;
        });
        bodyHost.querySelectorAll('[data-cam]').forEach((b) => {
            b.addEventListener('click', () => {
                const mode = b.dataset.cam;
                if (mode === 'still') {
                    const ca = getSceneCameraAnim(scene);
                    ca.pushEnabled = false;
                    ca.driftEnabled = false;
                    updateSceneProp(scene.id, { cameraMotion: 'still', cameraAnim: ca });
                } else {
                    openCameraMotionEditor(scene, mode);
                }
            });
        });
        bodyHost.querySelectorAll('[data-done]').forEach((b) => {
            b.addEventListener('click', () => updateSceneProp(scene.id, { whenDone: b.dataset.done }));
        });

    } else if (activeTab === 'drawings') {
        const items = scene.drawings || [];
        if (items.length === 0) {
            bodyHost.innerHTML = `<div class="mv-empty-inspector">No drawings in this scene yet. Use the pencil tool on the left rail to draw, then click <b>Update from current map</b>.</div>`;
            return;
        }

        bodyHost.innerHTML = `
            <div class="mv-drawings-list">
                ${items.map((obj, idx) => {
                    const anim = obj.anim || { type: getDefaultAnimForDrawObj(obj), timing: 'after', startAt: 0, duration: 1.5 };
                    const isExp = expandedDrawingIdx === idx;
                    return `
                        <div class="mv-draw-item-wrap ${isExp ? 'is-expanded' : ''}" draggable="true" data-d-idx="${idx}">
                            <div class="mv-draw-row">
                                <span class="mv-draw-order">${idx + 1}</span>
                                <button type="button" class="mv-draw-name-btn" data-d-expand="${idx}">${getDrawObjectDisplayName(obj)}</button>
                                <select class="mv-draw-anim-sel" data-d-anim="${idx}">
                                    ${ANIM_OPTIONS.map((a) => `<option value="${a.id}" ${anim.type === a.id ? 'selected' : ''}>${a.label}</option>`).join('')}
                                </select>
                            </div>
                            ${isExp ? `
                                <div class="mv-draw-timing-box">
                                    <div class="mv-form-row">
                                        <select class="mv-select" data-d-timing="${idx}">
                                            <option value="after" ${anim.timing === 'after' ? 'selected' : ''}>After previous</option>
                                            <option value="with" ${anim.timing === 'with' ? 'selected' : ''}>With previous</option>
                                            <option value="at" ${anim.timing === 'at' ? 'selected' : ''}>At a time…</option>
                                        </select>
                                        ${anim.timing === 'at' ? `
                                            <input class="mv-num-input" type="number" min="0" max="60" step="0.2" value="${anim.startAt ?? 0}" data-d-start="${idx}" />
                                            <span class="mv-unit-mini">s</span>
                                        ` : ''}
                                        <span class="mv-unit-mini">over</span>
                                        <input class="basemap-range-slider" type="range" min="0.2" max="5" step="0.2" value="${anim.duration ?? 1.5}" data-d-dur="${idx}" />
                                        <span class="mv-val-readout">${(anim.duration ?? 1.5).toFixed(1)}s</span>
                                    </div>
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        `;

        bodyHost.querySelectorAll('[data-d-expand]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.dExpand, 10);
                expandedDrawingIdx = expandedDrawingIdx === idx ? null : idx;
                renderInspector();
            });
        });

        bodyHost.querySelectorAll('[data-d-anim]').forEach((sel) => {
            sel.addEventListener('change', (e) => {
                const idx = parseInt(sel.dataset.dAnim, 10);
                if (!items[idx].anim) items[idx].anim = { timing: 'after', startAt: 0, duration: 1.5 };
                items[idx].anim.type = e.target.value;
            });
        });

        bodyHost.querySelectorAll('[data-d-timing]').forEach((sel) => {
            sel.addEventListener('change', (e) => {
                const idx = parseInt(sel.dataset.dTiming, 10);
                items[idx].anim.timing = e.target.value;
                renderInspector();
            });
        });

        bodyHost.querySelectorAll('[data-d-start]').forEach((inp) => {
            inp.addEventListener('input', (e) => {
                const idx = parseInt(inp.dataset.dStart, 10);
                items[idx].anim.startAt = Math.max(0, parseFloat(e.target.value) || 0);
            });
        });

        bodyHost.querySelectorAll('[data-d-dur]').forEach((inp) => {
            inp.addEventListener('input', (e) => {
                const idx = parseInt(inp.dataset.dDur, 10);
                items[idx].anim.duration = parseFloat(e.target.value);
                const valEl = inp.parentElement.querySelector('.mv-val-readout');
                if (valEl) valEl.textContent = `${items[idx].anim.duration.toFixed(1)}s`;
            });
        });

        bodyHost.querySelectorAll('.mv-draw-item-wrap').forEach((row) => {
            const toIdx = parseInt(row.dataset.dIdx, 10);
            row.addEventListener('dragstart', () => { dragDrawRowFromIdx = toIdx; });
            row.addEventListener('dragover', (e) => e.preventDefault());
            row.addEventListener('drop', (e) => {
                e.preventDefault();
                if (dragDrawRowFromIdx !== null && dragDrawRowFromIdx !== toIdx) {
                    const [moved] = items.splice(dragDrawRowFromIdx, 1);
                    items.splice(toIdx, 0, moved);
                    renderInspector();
                }
                dragDrawRowFromIdx = null;
            });
        });

    } else if (activeTab === 'transition') {
        if (sceneIdx <= 0) {
            bodyHost.innerHTML = `<div class="mv-empty-inspector">The first scene fades in from black when the movie starts. Select scene 2 or later to configure transitions.</div>`;
            return;
        }

        const tr = scene.transitionIn || { type: 'panplay', duration: 2.0, pullBack: 2.0 };
        const heroOpt = TRANSITION_OPTIONS[0];
        const otherOpts = TRANSITION_OPTIONS.slice(1);
        bodyHost.innerHTML = `
            <div class="mv-trans-header">Transition from scene ${sceneIdx} into this scene</div>
            <button type="button" class="mv-trans-tile is-hero ${tr.type === heroOpt.id ? 'active' : ''}" data-tr-type="${heroOpt.id}">
                ${heroOpt.icon}
                <div class="mv-trans-hero-text">
                    <span class="mv-trans-hero-title">${heroOpt.label}</span>
                    <span class="mv-trans-hero-desc">${heroOpt.desc}</span>
                </div>
            </button>

            <div class="mv-trans-grid is-five-col">
                ${otherOpts.map((opt) => `
                    <button type="button" class="mv-trans-tile ${tr.type === opt.id ? 'active' : ''}" data-tr-type="${opt.id}">
                        ${opt.icon}
                        <span>${opt.label}</span>
                    </button>
                `).join('')}
            </div>

            ${tr.type !== 'cut' ? `
                <div class="mv-form-row" style="margin-top: 8px;">
                    <span class="mv-form-label">Duration</span>
                    <input id="mv-tr-dur" class="basemap-range-slider" type="range" min="0.4" max="8" step="0.2" value="${tr.duration ?? 2.0}" />
                    <span id="mv-tr-dur-val" class="mv-val-readout">${(tr.duration ?? 2.0).toFixed(1)}s</span>
                </div>
            ` : ''}

            ${tr.type === 'fly' ? `
                <div class="mv-form-row">
                    <span class="mv-form-label">Pull back</span>
                    <input id="mv-tr-pull" class="basemap-range-slider" type="range" min="1.1" max="3.5" step="0.1" value="${tr.pullBack ?? 2.0}" />
                    <span id="mv-tr-pull-val" class="mv-val-readout">${(tr.pullBack ?? 2.0).toFixed(1)}×</span>
                </div>
            ` : ''}
        `;

        bodyHost.querySelectorAll('[data-tr-type]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const nextType = btn.dataset.trType;
                updateSceneTransition(scene.id, {
                    type: nextType,
                    duration: nextType === 'cut' ? 0 : (tr.duration || 1.6)
                });
            });
        });

        bodyHost.querySelector('#mv-tr-dur')?.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            tr.duration = v;
            const vEl = bodyHost.querySelector('#mv-tr-dur-val');
            if (vEl) vEl.textContent = `${v.toFixed(1)}s`;
            renderTopRow();
            renderTimeBar();
            renderSceneCards();
        });

        bodyHost.querySelector('#mv-tr-pull')?.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            tr.pullBack = v;
            const vEl = bodyHost.querySelector('#mv-tr-pull-val');
            if (vEl) vEl.textContent = `${v.toFixed(1)}×`;
        });
    }
}

function renderAll() {
    if (!panelEl || !isOpen) return;

    if (isPresenting()) {
        const hudBadge = document.getElementById('movie-present-hud-badge');
        if (hudBadge && !isWaitingForSpaceToContinue()) {
            const scenesList = getScenes();
            hudBadge.textContent = `Scene ${getCurrentPresentSceneIndex() + 1} / ${scenesList.length}`;
            hudBadge.style.display = 'inline-flex';
        }
        return;
    }

    renderTopRow();
    renderTimeBar();
    renderSceneCards();
    renderInspector();
    syncFlyRouteVisualization();
}

export function initMovieEditor(map) {
    if (map) {
        mapRef = map;
        setMovieMapRef(map);
    }
    if (panelEl) return;

    panelEl = document.createElement('section');
    panelEl.id = 'movie-editor-panel';
    panelEl.className = 'movie-editor-panel';
    panelEl.style.display = 'none';
    panelEl.innerHTML = `
        <div class="mv-top-row">
            <div class="mv-top-left">
                <span class="mv-brand">Movie</span>
                <button type="button" id="btn-mv-preview" class="mv-top-btn">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    <span>Preview scene</span>
                </button>
                <button type="button" id="btn-mv-play-all" class="mv-top-btn" title="Play from start">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="11 19 2 12 11 5 11 19"/><polygon points="22 19 13 12 22 5 22 19"/></svg>
                </button>
                <span id="movie-timer-readout" class="mv-timer-readout">0:00.0 / 0:00.0</span>
            </div>
            <div class="mv-top-right">
                <button type="button" id="btn-mv-update-scene" class="mv-top-btn mv-update-top-btn" title="Update selected scene to match current map view">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                    </svg>
                    <span>Update from current map</span>
                </button>
                <button type="button" id="btn-mv-save-scene" class="mv-top-btn">+ Save view as new scene</button>
                <button type="button" id="btn-mv-export-mp4" class="mv-top-btn" title="Export as 1080p MP4 Video">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    <span>Export MP4</span>
                </button>
                <button type="button" id="btn-mv-present" class="mv-present-btn">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    <span>Present</span>
                </button>
            </div>
        </div>

        <div class="mv-workspace-grid">
            <div class="mv-timeline-col">
                <div id="movie-timebar-host" class="mv-timebar-host"></div>
                <div id="movie-cards-strip" class="mv-cards-strip"></div>
            </div>
            <div class="mv-inspector-col">
                <div id="mv-inspector-tabs" class="mv-inspector-tabs"></div>
                <div id="mv-inspector-body" class="mv-inspector-body"></div>
            </div>
        </div>

        <div id="mv-cam-editor-host" class="mv-cam-editor-host" style="display: none;"></div>
    `;
    document.body.appendChild(panelEl);

    panelEl.querySelector('#btn-mv-update-scene')?.addEventListener('click', () => {
        const scene = getSelectedScene();
        if (scene) updateSceneFromCurrentMap(scene.id);
    });

    panelEl.querySelector('#btn-mv-save-scene')?.addEventListener('click', () => {
        saveCurrentViewAsNewScene();
    });
    // 🌟 Export MP4 Button & Modal
    let exportModal = document.getElementById('movie-export-modal');
    if (!exportModal) {
        exportModal = document.createElement('div');
        exportModal.id = 'movie-export-modal';
        exportModal.className = 'movie-export-modal';
        exportModal.style.display = 'none';
        exportModal.innerHTML = `
            <div class="mv-export-card">
                <div class="mv-export-header">
                    <span class="mv-export-title">Exporting 1080p MP4 Video</span>
                    <button id="btn-mv-cancel-export" class="mv-export-cancel-btn" type="button">Cancel</button>
                </div>
                <div class="mv-export-progress-track">
                    <div id="mv-export-progress-bar" class="mv-export-progress-fill" style="width: 0%;"></div>
                </div>
                <div class="mv-export-status-row">
                    <span id="mv-export-status-text" class="mv-export-status">Preparing frames...</span>
                    <span id="mv-export-pct-text" class="mv-export-pct">0%</span>
                </div>
            </div>
        `;
        document.body.appendChild(exportModal);

        exportModal.querySelector('#btn-mv-cancel-export')?.addEventListener('click', () => {
            cancelMovieExport();
            exportModal.style.display = 'none';
        });
    }

    panelEl.querySelector('#btn-mv-export-mp4')?.addEventListener('click', async () => {
        const scenesList = getScenes();
        if (scenesList.length === 0 || isExportingMovie()) return;

        const pBar = exportModal.querySelector('#mv-export-progress-bar');
        const pStatus = exportModal.querySelector('#mv-export-status-text');
        const pPct = exportModal.querySelector('#mv-export-pct-text');

        if (pBar) pBar.style.width = '0%';
        if (pStatus) pStatus.textContent = 'Rendering 1080p frames...';
        if (pPct) pPct.textContent = '0%';
        exportModal.style.display = 'flex';

        try {
            await exportMovieToMp4({
                fps: 30,
                width: 1920,
                height: 1080,
                onProgress: ({ progress, currentFrame, totalFrames, statusText }) => {
                    const pct = Math.round(progress * 100);
                    if (pBar) pBar.style.width = `${pct}%`;
                    if (pPct) pPct.textContent = `${pct}%`;
                    if (pStatus) pStatus.textContent = statusText || `Rendering frame ${currentFrame} / ${totalFrames}...`;
                }
            });
        } catch (err) {
            if (err?.message !== 'Export cancelled') {
                console.error('MP4 Export Error:', err);
            }
        } finally {
            exportModal.style.display = 'none';
        }
    });
    panelEl.querySelector('#btn-mv-play-all')?.addEventListener('click', () => {
        if (isScenePreviewing()) {
            stopMoviePlayback();
        } else {
            clearFlyRouteVisualization();
            startFullMoviePlayback(true);
        }
    });

    panelEl.querySelector('#btn-mv-present')?.addEventListener('click', () => {
        clearFlyRouteVisualization();
        startPresentation();
    });

    // 🌟 Discreet On-Hover Presentation HUD
    let presentHud = document.getElementById('movie-present-hud');
    if (!presentHud) {
        presentHud = document.createElement('div');
        presentHud.id = 'movie-present-hud';
        presentHud.className = 'movie-present-hud';
        presentHud.innerHTML = `
            <button id="btn-present-prev" class="mv-hud-btn" type="button" title="Previous scene (←)">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <span id="movie-present-hud-badge" class="mv-hud-badge">Scene 1 / 1</span>
            <button id="btn-present-next" class="mv-hud-btn" type="button" title="Next scene / Continue (Space / →)">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
            <span class="mv-hud-sep"></span>
            <button id="btn-present-draw" class="mv-hud-btn" type="button" title="Live pencil drawing (D)">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
            </button>
            <button id="btn-present-exit" class="mv-hud-btn is-exit" type="button" title="Exit presentation (Esc)">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
        `;
        document.body.appendChild(presentHud);

        presentHud.querySelector('#btn-present-prev')?.addEventListener('click', () => jumpToPrevScene());
        presentHud.querySelector('#btn-present-next')?.addEventListener('click', () => jumpToNextScene());
        presentHud.querySelector('#btn-present-draw')?.addEventListener('click', () => togglePresentLiveDrawing());
        presentHud.querySelector('#btn-present-exit')?.addEventListener('click', () => stopPresentation());

        let hudFadeTimer = null;
        window.addEventListener('mousemove', () => {
            if (!isPresenting()) return;
            presentHud.classList.add('is-active');
            clearTimeout(hudFadeTimer);
            hudFadeTimer = setTimeout(() => {
                if (isPresenting()) presentHud.classList.remove('is-active');
            }, 2600);
        });
    }

    document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement && isPresenting()) {
            stopPresentation();
        }
    });

    window.addEventListener('keydown', (e) => {
        if (
            e.target?.tagName === 'INPUT' ||
            e.target?.tagName === 'TEXTAREA' ||
            e.target?.tagName === 'SELECT' ||
            e.target?.isContentEditable
        ) return;

        // Presentation Mode shortcuts
        if (isPresenting()) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                stopPresentation();
                return;
            }
            if (e.key === 'd' || e.key === 'D') {
                e.preventDefault();
                e.stopPropagation();
                togglePresentLiveDrawing();
                return;
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                jumpToPrevScene();
                return;
            }
            if (e.key === 'ArrowRight' || e.code === 'Space' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                jumpToNextScene();
                return;
            }
        }

        // Standard Preview Mode Spacebar continue
        if (e.code === 'Space' || e.key === ' ') {
            if (isWaitingForSpaceToContinue()) {
                e.preventDefault();
                e.stopPropagation();
                advanceMovieIfWaiting();
            }
        }

        // Delete / Backspace removes the currently selected scene
        if ((e.key === 'Delete' || e.key === 'Backspace') && isOpen && !isPresenting() && !camEditorOpen && !e.defaultPrevented) {
            if (document.body.classList.contains('legend-editor-open')) return;
            const selItem = getSelectedMovieItem();
            const selScene = getSelectedScene();
            if (selItem?.kind === 'scene' && selScene) {
                e.preventDefault();
                deleteScene(selScene.id);
            }
        }
    });
    panelEl.querySelector('#btn-mv-preview')?.addEventListener('click', () => {
        if (isScenePreviewing()) {
            stopMoviePlayback();
        } else {
            const scene = getSelectedScene();
            if (scene) startScenePreview(scene);
        }
    });

    // Live-sync active scene's drawings list when user draws while Movie Studio is open
    setDrawChangeCallback(() => {
        if (!isOpen) return;
        const sel = getSelectedScene();
        if (sel) {
            sel.drawings = getDrawingsSnapshot();
            renderSceneCards();
            if (activeTab === 'drawings') renderInspector();
        }
    });

    setMovieChangeCallback(() => {
        renderAll();
    });

    document.getElementById('btn-movie-mode')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleMovieMode();
    });

    window.addEventListener('pointerdown', (e) => {
        if (cardCtxMenu && !e.target?.closest?.('#movie-card-ctx-menu')) {
            hideCardContextMenu();
        }
    });
}
