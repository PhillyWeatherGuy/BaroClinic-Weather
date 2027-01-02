// js/layers/crossSectionOverlay.js (PART 1 OF 2)
import { stateManager } from '../core/stateManager.js';
import {
    openCrossSectionPanel,
    closeCrossSectionPanel,
    setCrossSectionLoading,
    setCrossSectionError,
    renderCrossSectionData,
    setCrossSectionModeChangeCallback,
    setCrossSectionCloseCallback
} from '../components/crossSectionPanel.js';

const SRC_ID = 'xsect-transect-src';
const LAYER_HALO_ID = 'xsect-transect-halo';
const LAYER_LINE_ID = 'xsect-transect-line';

let mapRef = null;
let workerRef = null;
let reqCounter = 0;

let isPicking = false;
let isDraggingLine = false;
let pointA = null;
let pointB = null;
let activeMode = 'pv';

let markerA = null;
let markerB = null;
let bannerEl = null;

function ensureWorker() {
    if (!workerRef) {
        workerRef = new Worker('./js/core/cubeWorker.js');
        workerRef.onmessage = (ev) => {
            const { reqId, ok, payload, error } = ev.data || {};
            if (reqId !== reqCounter) return;
            if (!ok) {
                setCrossSectionError(error || 'Could not compute cross section.');
                return;
            }
            renderCrossSectionData(payload, mapRef);
        };
    }
    return workerRef;
}

function buildGreatCircleCoords(a, b, steps = 64) {
    if (!a || !b) return [];
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;
    const lat1 = toRad(a.lat), lon1 = toRad(a.lng);
    const lat2 = toRad(b.lat), lon2 = toRad(b.lng);
    const d = 2 * Math.asin(Math.min(1, Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2
    )));
    if (d < 1e-6) return [[a.lng, a.lat], [b.lng, b.lat]];
    const sinD = Math.sin(d);
    const coords = [];
    for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const A = Math.sin((1 - f) * d) / sinD;
        const B = Math.sin(f * d) / sinD;
        const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
        const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
        const z = A * Math.sin(lat1) + B * Math.sin(lat2);
        coords.push([toDeg(Math.atan2(y, x)), toDeg(Math.atan2(z, Math.sqrt(x * x + y * y)))]);
    }
    return coords;
}

function ensureMapLayers() {
    if (!mapRef || !mapRef.isStyleLoaded()) return;
    if (!mapRef.getSource(SRC_ID)) {
        mapRef.addSource(SRC_ID, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] }
        });
    }
    if (!mapRef.getLayer(LAYER_HALO_ID)) {
        mapRef.addLayer({
            id: LAYER_HALO_ID,
            type: 'line',
            source: SRC_ID,
            paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.9 }
        });
    }
    if (!mapRef.getLayer(LAYER_LINE_ID)) {
        mapRef.addLayer({
            id: LAYER_LINE_ID,
            type: 'line',
            source: SRC_ID,
            paint: { 'line-color': '#0f172a', 'line-width': 2.5 }
        });
    }
}

// js/layers/crossSectionOverlay.js (PART 2 OF 2)
function updateTransectGeometry() {
    ensureMapLayers();
    const src = mapRef?.getSource(SRC_ID);
    if (!src) return;
    if (!pointA || !pointB) {
        src.setData({ type: 'FeatureCollection', features: [] });
        return;
    }
    src.setData({
        type: 'FeatureCollection',
        features: [{
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: buildGreatCircleCoords(pointA, pointB, 64) }
        }]
    });
}

function syncEndpointMarkers() {
    if (!mapRef) return;
    if (pointA) {
        if (!markerA) {
            const el = document.createElement('div');
            el.className = 'xsect-endpoint-pin';
            el.textContent = 'A';
            markerA = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([pointA.lng, pointA.lat]).addTo(mapRef);
            markerA.on('drag', () => {
                const ll = markerA.getLngLat();
                pointA = { lng: ll.lng, lat: ll.lat };
                updateTransectGeometry();
            });
            markerA.on('dragend', () => refreshCrossSection());
        } else {
            markerA.setLngLat([pointA.lng, pointA.lat]);
        }
    } else if (markerA) {
        markerA.remove();
        markerA = null;
    }

    if (pointB) {
        if (!markerB) {
            const el = document.createElement('div');
            el.className = 'xsect-endpoint-pin';
            el.textContent = 'B';
            markerB = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([pointB.lng, pointB.lat]).addTo(mapRef);
            markerB.on('drag', () => {
                const ll = markerB.getLngLat();
                pointB = { lng: ll.lng, lat: ll.lat };
                updateTransectGeometry();
            });
            markerB.on('dragend', () => refreshCrossSection());
        } else {
            markerB.setLngLat([pointB.lng, pointB.lat]);
        }
    } else if (markerB) {
        markerB.remove();
        markerB = null;
    }
}

function showBanner(text) {
    if (!bannerEl) {
        bannerEl = document.createElement('div');
        bannerEl.className = 'xsect-banner';
        bannerEl.innerHTML = `<span id="xsect-banner-text"></span><button type="button" class="xsect-banner-cancel">Cancel</button>`;
        bannerEl.querySelector('.xsect-banner-cancel').addEventListener('click', () => cancelCrossSectionPicking());
        document.body.appendChild(bannerEl);
    }
    bannerEl.querySelector('#xsect-banner-text').textContent = text;
    bannerEl.style.display = 'flex';
}

function hideBanner() {
    if (bannerEl) bannerEl.style.display = 'none';
}

function setPickingState(active) {
    isPicking = active;
    document.body.classList.toggle('xsect-picking', active);
    const railBtn = document.getElementById('btn-xsect-mode');
    if (railBtn) {
        railBtn.classList.toggle('active', active || Boolean(pointA && pointB));
        railBtn.setAttribute('aria-expanded', String(active || Boolean(pointA && pointB)));
    }
    if (active) {
        showBanner('Drag a line across the map from A to B (or click A then B)');
    } else {
        hideBanner();
    }
}

export function cancelCrossSectionPicking() {
    isDraggingLine = false;
    setPickingState(false);
    if (!pointB) {
        pointA = null;
        syncEndpointMarkers();
        updateTransectGeometry();
    }
}

export function clearCrossSection() {
    pointA = null;
    pointB = null;
    isDraggingLine = false;
    setPickingState(false);
    syncEndpointMarkers();
    updateTransectGeometry();
    closeCrossSectionPanel();
}

export function isCrossSectionPickingActive() {
    return isPicking;
}

export function refreshCrossSection() {
    if (!pointA || !pointB) return;
    const wasAlreadyOpen = Boolean(document.querySelector('.xsect-panel')?.style.display === 'flex');
    openCrossSectionPanel(activeMode);
    if (!wasAlreadyOpen) {
        setCrossSectionLoading();
    }

    const stepObj = stateManager.globalSteps?.[stateManager.currentStepIndex];
    const step = stepObj ? stepObj.step : 0;
    const baseUrl = stateManager.DEFAULT_BASE_URL || stateManager.BASE_URL;
    const worker = ensureWorker();
    const reqId = ++reqCounter;

    worker.postMessage({
        reqId,
        baseUrl,
        model: stateManager.activeModel || 'gfs',
        date: stateManager.currentDate || null,
        cycle: stateManager.currentCycle || null,
        step,
        pointA,
        pointB,
        mode: activeMode
    });
}

export function initCrossSectionOverlay(map) {
    mapRef = map;

    setCrossSectionModeChangeCallback((newMode) => {
        activeMode = newMode;
        refreshCrossSection();
    });

    setCrossSectionCloseCallback(() => {
        clearCrossSection();
    });

    document.getElementById('btn-xsect-mode')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isPicking) {
            cancelCrossSectionPicking();
        } else {
            pointA = null;
            pointB = null;
            syncEndpointMarkers();
            updateTransectGeometry();
            setPickingState(true);
        }
    });

    map.on('mousedown', (e) => {
        if (!isPicking || e.originalEvent.button !== 0) return;
        e.preventDefault();
        pointA = { lng: e.lngLat.lng, lat: e.lngLat.lat };
        pointB = { lng: e.lngLat.lng, lat: e.lngLat.lat };
        isDraggingLine = true;
        syncEndpointMarkers();
        updateTransectGeometry();
    });

    map.on('mousemove', (e) => {
        if (!isPicking || !pointA) return;
        pointB = { lng: e.lngLat.lng, lat: e.lngLat.lat };
        syncEndpointMarkers();
        updateTransectGeometry();
    });

    map.on('mouseup', (e) => {
        if (!isPicking || !isDraggingLine || !pointA) return;
        isDraggingLine = false;
        const distPx = Math.hypot(
            e.point.x - map.project([pointA.lng, pointA.lat]).x,
            e.point.y - map.project([pointA.lng, pointA.lat]).y
        );
        if (distPx < 8) return; // Allow two-click mode if user just clicked A
        pointB = { lng: e.lngLat.lng, lat: e.lngLat.lat };
        setPickingState(false);
        syncEndpointMarkers();
        updateTransectGeometry();
        refreshCrossSection();
    });

    map.on('click', (e) => {
        if (!isPicking || isDraggingLine) return;
        if (!pointA) {
            pointA = { lng: e.lngLat.lng, lat: e.lngLat.lat };
            syncEndpointMarkers();
        } else {
            pointB = { lng: e.lngLat.lng, lat: e.lngLat.lat };
            setPickingState(false);
            syncEndpointMarkers();
            updateTransectGeometry();
            refreshCrossSection();
        }
    });

    map.on('style.load', () => {
        updateTransectGeometry();
    });
}
