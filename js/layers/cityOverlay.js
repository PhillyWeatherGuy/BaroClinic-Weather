// js/layers/cityOverlay.js
import { stateManager } from '../core/stateManager.js';

const GLOBAL_CITIES_URL = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_populated_places_simple.geojson';

let allGlobalCities = [];
let activeCities = [];
let cityMarkers = {};
let isLoaded = false;
let mapInstance = null;
let listenersAttached = false;
let isUpdating = false;

// 🌟 Dynamic style element so fonts, colors, sizes, and visibility update instantly without rebuilding markers
let dynamicStyleEl = document.getElementById('city-overlay-dynamic-style');
if (!dynamicStyleEl) {
    dynamicStyleEl = document.createElement('style');
    dynamicStyleEl.id = 'city-overlay-dynamic-style';
    document.head.appendChild(dynamicStyleEl);
}

/**
 * 🌟 Parameter-aware suppression detection
 */
export function isCurrentParamSuppressed() {
    const paramConfig = stateManager.paramConfig;
    const manifest = stateManager.manifest;

    if (paramConfig?.suppress_city_overlay || manifest?.suppress_city_overlay) {
        return true;
    }

    const paramId = (paramConfig?.id || stateManager.activeParam || '').toLowerCase();
    return paramId === 'prate' ||
           paramId === 'precip' ||
           paramId === 'preciptype' ||
           paramId === 'refc' ||
           paramId === 'tcc' ||
           paramId === 'lcc' ||
           paramId === 'mcc' ||
           paramId === 'hcc' ||
           paramId.startsWith('omega');
}

/**
 * 🌟 Contextual Defaults: Resolves whether labels and which colors/sizes should be default for active parameter
 */
export function getContextualLabelDefaults() {
    const isSuppressed = isCurrentParamSuppressed();
    const paramConfig = stateManager.paramConfig;
    const manifest = stateManager.manifest;

    const activeUnit = (manifest?.unit || paramConfig?.unit || '').trim().toLowerCase();
    const paramId = (paramConfig?.id || stateManager.activeParam || '').toLowerCase();
    const isPrecipType = activeUnit === 'in' || activeUnit.includes('inch') || activeUnit === 'mm' || activeUnit.includes('millimeter');
    const isPrecipColor = isPrecipType || paramId === 'prate' || paramId.startsWith('tp') || paramId.startsWith('asnow');

    // 🌟 Precipitation parameters default to light blue (#60a5fa), others default to crisp white (#ffffff)
    const defaultCalloutColor = paramConfig?.callout_color ||
                                manifest?.callout_color ||
                                (isPrecipColor ? '#60a5fa' : '#ffffff');

    const defaultCityColor = paramConfig?.city_color ||
                             manifest?.city_color ||
                             '#f1f5f9';

    return {
        showCities: !isSuppressed,
        showCallouts: !isSuppressed,
        density: 1.0,
        cityColor: defaultCityColor,
        calloutColor: defaultCalloutColor,
        cityFont: "'Roboto', -apple-system, sans-serif",
        calloutFont: "'Roboto', -apple-system, sans-serif",
        cityFontSize: 11,
        calloutFontSize: 15
    };
}

export function refreshCityOverlayStyles() {
    const defaults = getContextualLabelDefaults();
    const labels = stateManager.basemapOverrides?.labels || {};

    const showCities = labels.showCities !== null && labels.showCities !== undefined ? labels.showCities : defaults.showCities;
    const showCallouts = labels.showCallouts !== null && labels.showCallouts !== undefined ? labels.showCallouts : defaults.showCallouts;

    const cityColor = labels.cityColor || defaults.cityColor;
    const calloutColor = labels.calloutColor || defaults.calloutColor;
    const cityFont = labels.cityFont || defaults.cityFont;
    const calloutFont = labels.calloutFont || defaults.calloutFont;

    const cityFontSize = Number.isFinite(labels.cityFontSize) ? labels.cityFontSize : defaults.cityFontSize;
    const calloutFontSize = Number.isFinite(labels.calloutFontSize) ? labels.calloutFontSize : defaults.calloutFontSize;
    const cityStrokeWidth = Math.max(0.8, +(cityFontSize * 0.09).toFixed(1));
    const calloutStrokeWidth = Math.max(1, +(calloutFontSize * 0.1).toFixed(1));

    dynamicStyleEl.textContent = `
        .city-callout-node {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            pointer-events: none;
            user-select: none;
            white-space: nowrap;
        }
        .city-callout-val {
            display: ${showCallouts ? 'block' : 'none'};
            font-family: ${calloutFont};
            font-size: ${calloutFontSize}px;
            font-weight: 800;
            line-height: 1.1;
            letter-spacing: -0.2px;
            color: ${calloutColor};
            -webkit-text-stroke: ${calloutStrokeWidth}px #000000;
            paint-order: stroke fill;
            text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
        }
        .city-callout-val.precip-val {
            color: ${calloutColor};
        }
        .city-callout-name {
            display: ${showCities ? 'block' : 'none'};
            font-family: ${cityFont};
            font-size: ${cityFontSize}px;
            font-weight: 700;
            line-height: 1.1;
            letter-spacing: 0.3px;
            text-transform: uppercase;
            color: ${cityColor};
            -webkit-text-stroke: ${cityStrokeWidth}px #000000;
            paint-order: stroke fill;
            text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
            margin-top: 1px;
        }
    `;
}

refreshCityOverlayStyles();

/**
 * 🌟 Forward-projects (lon, lat) to native HRRR Lambert Conformal Conic grid cell index
 */
function projectHRRRLCC(lon, lat, grid) {
    const DEG = Math.PI / 180;
    const R = grid.earth_radius || 6371229.0;
    const lat1Std = grid.lat_1 ?? grid.latin1 ?? 38.5;
    const lat0Std = grid.lat_0 ?? lat1Std;
    const lon0Std = grid.lon_0 ?? grid.lov ?? -97.5;
    const p1 = lat1Std * DEG;
    const p0 = lat0Std * DEG;
    const lon0 = lon0Std * DEG;

    const n = Math.sin(p1);
    const F = (Math.cos(p1) * Math.pow(Math.tan(Math.PI / 4 + p1 / 2), n)) / n;
    const RF = R * F;
    const rho0 = RF / Math.pow(Math.tan(Math.PI / 4 + p0 / 2), n);

    let x0 = grid.x0, y0 = grid.y0, dy = grid.dy;
    if (x0 === undefined || y0 === undefined) {
        const latSw = (grid.lat1 ?? lat0Std) * DEG;
        const lonSw = (grid.lon1 ?? lon0Std) * DEG;
        const rhoSw = RF / Math.pow(Math.tan(Math.PI / 4 + latSw / 2), n);
        let dLonSw = (lonSw - lon0 + Math.PI) % (2 * Math.PI);
        if (dLonSw < 0) dLonSw += 2 * Math.PI;
        dLonSw -= Math.PI;
        const thetaSw = n * dLonSw;
        x0 = rhoSw * Math.sin(thetaSw);
        const ySw = rho0 - rhoSw * Math.cos(thetaSw);
        if (grid.row_order === 'south_to_north') {
            y0 = ySw;
        } else {
            y0 = ySw + (grid.ny - 1) * Math.abs(dy);
            dy = -Math.abs(dy);
        }
    }

    const lonRad = lon * DEG;
    const latRad = lat * DEG;
    const rho = RF / Math.pow(Math.tan(Math.PI / 4 + latRad / 2), n);

    let dLon = (lonRad - lon0 + Math.PI) % (2 * Math.PI);
    if (dLon < 0) dLon += 2 * Math.PI;
    dLon -= Math.PI;

    const theta = n * dLon;
    const x = rho * Math.sin(theta);
    const y = rho0 - rho * Math.cos(theta);

    const gridX = (x - x0) / grid.dx;
    const gridY = (y - y0) / dy;

    return { x: gridX, y: gridY };
}

/**
 * 🌟 DYNAMIC PIXEL DECODER
 */
export function decodePixelValue(rawVal, manifest) {
    if (rawVal === undefined) return 0.0;
    const val = Number(rawVal);
    if (isNaN(val)) return 0.0;

    const scaling = manifest?.scaling || stateManager.paramConfig?.scaling || stateManager.manifest?.scaling;

    if (scaling && scaling.mode === 'piecewise' && scaling.val_points && scaling.byte_points) {
        const vp = scaling.val_points.map(Number);
        const bp = scaling.byte_points.map(Number);

        for (let i = 0; i < bp.length - 1; i++) {
            if (val >= bp[i] && val <= bp[i + 1]) {
                const span = bp[i + 1] - bp[i];
                const t = span > 0 ? (val - bp[i]) / span : 0;
                return vp[i] + t * (vp[i + 1] - vp[i]);
            }
        }
        return vp[vp.length - 1];
    }

    const minVal = Number(scaling?.min_val ?? manifest?.min_val ?? manifest?.temp_min_k ?? 0.0);
    const maxVal = Number(scaling?.max_val ?? manifest?.max_val ?? manifest?.temp_max_k ?? 255.0);
    return minVal + (val / 255.0) * (maxVal - minVal);
}

/**
 * 🌟 GENERIC POINT SAMPLER
 */
export function sampleBilinearValue(lng, lat, activeFrameState, manifest) {
    const frameState = activeFrameState || stateManager.activeFrameState;
    if (!frameState) return 0.0;

    const chunkIdx = frameState.chunkIndex ?? 0;
    const pixelData = stateManager.chunkPixelData[chunkIdx];
    if (!pixelData) return 0.0;

    const activeManifest = manifest || stateManager.manifest;
    const grid = activeManifest?.grid;

    const paramId = (activeManifest?.id || activeManifest?.parameter || stateManager.paramConfig?.id || stateManager.activeParam || '').toLowerCase();
    const isPrecipOrAccum = paramId.startsWith('asnow') ||
                            paramId.startsWith('tp') ||
                            paramId === 'prate' ||
                            paramId === 'refc';

    // PATH A: HRRR Lambert Conformal
    if (grid && (grid.projection === 'lambert_conformal' || grid.nx)) {
        const pt = projectHRRRLCC(lng, lat, grid);
        if (pt.x < 0 || pt.x > grid.nx - 1 || pt.y < 0 || pt.y > grid.ny - 1) {
            return NaN;
        }

        const frameW = grid.nx;
        const frameH = grid.ny;
        const frameSize = frameW * frameH;
        const frameIdx = frameState.frameIndex ?? frameState.col ?? 0;
        const frameOffset = frameIdx * frameSize;

        if (isPrecipOrAccum) {
            const nearX = Math.min(Math.max(Math.round(pt.x), 0), grid.nx - 1);
            const nearY = Math.min(Math.max(Math.round(pt.y), 0), grid.ny - 1);
            const v = pixelData[frameOffset + nearY * frameW + nearX];
            return v !== undefined ? decodePixelValue(v, activeManifest) : NaN;
        }

        const x0 = Math.floor(pt.x);
        const x1 = Math.min(x0 + 1, grid.nx - 1);
        const y0 = Math.floor(pt.y);
        const y1 = Math.min(y0 + 1, grid.ny - 1);

        const fracX = pt.x - x0;
        const fracY = pt.y - y0;

        const idx00 = frameOffset + y0 * frameW + x0;
        const idx10 = frameOffset + y0 * frameW + x1;
        const idx01 = frameOffset + y1 * frameW + x0;
        const idx11 = frameOffset + y1 * frameW + x1;

        const v00 = pixelData[idx00];
        const v10 = pixelData[idx10];
        const v01 = pixelData[idx01];
        const v11 = pixelData[idx11];

        if (v00 === undefined) return NaN;

        const d00 = decodePixelValue(v00, activeManifest);
        const d10 = decodePixelValue(v10 ?? v00, activeManifest);
        const d01 = decodePixelValue(v01 ?? v00, activeManifest);
        const d11 = decodePixelValue(v11 ?? v00, activeManifest);

        const bottom = d00 * (1.0 - fracX) + d10 * fracX;
        const top = d01 * (1.0 - fracX) + d11 * fracX;
        return bottom * (1.0 - fracY) + top * fracY;
    }

    // PATH B: Global Equirectangular Grid
    let normLng = ((lng % 360) + 360) % 360;
    if (normLng > 180) normLng -= 360;

    const normX = (normLng + 180.0) / 360.0;
    const normY = (90.0 - lat) / 180.0;

    if (normY < 0 || normY > 1) return 0.0;

    const frameW = activeManifest?.frame_width || 1440;
    const frameH = activeManifest?.frame_height || 721;
    const frameSize = frameW * frameH;
    const frameIdx = frameState.frameIndex ?? frameState.col ?? 0;

    let frameOffset = frameIdx * frameSize;
    if (activeManifest?.type === 'ensemble_chunked') {
        const activeMember = stateManager.activeMember || 0;
        const numFrames = (activeManifest.chunks?.[chunkIdx]?.forecast_steps || []).length || 10;
        const memberSizeBytes = activeManifest.chunks?.[chunkIdx]?.member_size_bytes || (numFrames * frameSize);
        frameOffset = (activeMember * memberSizeBytes) + (frameIdx * frameSize);
    }

    const contX = (((normX % 1) + 1) % 1) * frameW;
    const contY = Math.min(Math.max(normY * (frameH - 1), 0), frameH - 1);

    if (isPrecipOrAccum) {
        const nearX = Math.round(contX) % frameW;
        const nearY = Math.min(Math.max(Math.round(contY), 0), frameH - 1);
        const v = pixelData[frameOffset + nearY * frameW + nearX];
        return v !== undefined ? decodePixelValue(v, activeManifest) : 0.0;
    }

    const x0 = Math.floor(contX) % frameW;
    const x1 = (x0 + 1) % frameW;
    const y0 = Math.floor(contY);
    const y1 = Math.min(y0 + 1, frameH - 1);

    const fracX = contX - Math.floor(contX);
    const fracY = contY - y0;

    const idx00 = frameOffset + y0 * frameW + x0;
    const idx10 = frameOffset + y0 * frameW + x1;
    const idx01 = frameOffset + y1 * frameW + x0;
    const idx11 = frameOffset + y1 * frameW + x1;

    const v00 = pixelData[idx00];
    const v10 = pixelData[idx10];
    const v01 = pixelData[idx01];
    const v11 = pixelData[idx11];

    if (v00 === undefined) return 0.0;

    const d00 = decodePixelValue(v00, activeManifest);
    const d10 = decodePixelValue(v10 ?? v00, activeManifest);
    const d01 = decodePixelValue(v01 ?? v00, activeManifest);
    const d11 = decodePixelValue(v11 ?? v00, activeManifest);

    const top = d00 * (1.0 - fracX) + d10 * fracX;
    const bottom = d01 * (1.0 - fracX) + d11 * fracX;
    return top * (1.0 - fracY) + bottom * fracY;
}

/**
 * 🌟 DYNAMIC UNIT FORMATTER
 */
export function formatParameterValue(decodedVal, manifest) {
    if (decodedVal === undefined || isNaN(decodedVal)) return "--";

    const unit = (manifest?.unit || stateManager.paramConfig?.unit || '').trim();
    const normalizedUnit = unit.toLowerCase();
    const paramId = (manifest?.id || manifest?.parameter || stateManager.paramConfig?.id || stateManager.activeParam || '').toLowerCase();
    const isMetric = stateManager.currentUnits === 'metric';

    if (['tcc', 'lcc', 'mcc', 'hcc'].includes(paramId)) {
        return `${Math.round(decodedVal)}%`;
    }

    if (paramId === 'refc' || normalizedUnit.includes('dbz')) {
        if (decodedVal < 9.0) return "--";
        return `${Math.round(decodedVal)} dBZ`;
    }

    if (paramId === 'prate' || normalizedUnit.includes('in/hr') || normalizedUnit.includes('mm/hr')) {
        if (isMetric) {
            const mmhr = normalizedUnit.includes('in') ? decodedVal * 25.4 : decodedVal;
            return `${mmhr.toFixed(1)} mm/hr`;
        }
        const inhr = normalizedUnit.includes('mm') ? decodedVal / 25.4 : decodedVal;
        return `${inhr.toFixed(2)} in/hr`;
    }

    if (paramId === 'theta_2pvu') return `${decodedVal.toFixed(1)} K`;

    const isTempParam = paramId !== 'lr700_500_anom' && !paramId.startsWith('tadv') && (
        unit.includes('°') ||
        normalizedUnit.includes('fahrenheit') ||
        normalizedUnit.includes('celsius') ||
        normalizedUnit.includes('kelvin') ||
        normalizedUnit === 'k' ||
        normalizedUnit === 'c' ||
        normalizedUnit === 'f' ||
        (paramId.startsWith('t') && !paramId.startsWith('tp')) ||
        paramId === '2t' ||
        paramId === 'd2m'
    );

    if (paramId === 'lr700_500_anom') {
        const value = isMetric ? decodedVal : decodedVal * 0.5486;
        return `${value.toFixed(1)}°${isMetric ? 'C/km' : 'F/kft'}`;
    }

    if (paramId.startsWith('tadv')) {
        const value = isMetric ? decodedVal : decodedVal * (9 / 5);
        return `${value.toFixed(1)}°${isMetric ? 'C/hr' : 'F/hr'}`;
    }

    if (isTempParam) {
        const isAnomaly = paramId.includes('anom');
        let celsius = decodedVal;

        if (isAnomaly) {
            if (decodedVal > 150) {
                celsius = decodedVal - 273.15;
            } else if (normalizedUnit.includes('f')) {
                celsius = decodedVal * (5 / 9);
            }
        } else if (decodedVal > 150) {
            celsius = decodedVal - 273.15;
        } else if (normalizedUnit.includes('f')) {
            celsius = (decodedVal - 32) * (5 / 9);
        }

        const temperature = isMetric
            ? celsius
            : (isAnomaly && normalizedUnit.includes('f') ? decodedVal : (celsius * (9 / 5)) + 32);

        return `${Math.round(temperature)}°${isMetric ? 'C' : 'F'}`;
    }

    if (normalizedUnit === 'in' || normalizedUnit.includes('inch')) {
        return isMetric ? `${(decodedVal * 25.4).toFixed(1)} mm` : `${decodedVal.toFixed(2)} in`;
    }

    if (normalizedUnit === 'mm' || normalizedUnit.includes('millimeter')) {
        return isMetric ? `${decodedVal.toFixed(1)} mm` : `${(decodedVal / 25.4).toFixed(2)} in`;
    }

    if (unit === '%') return `${Math.round(decodedVal)}%`;
    if (unit.length > 0) return `${Math.round(decodedVal)} ${unit}`;
    return `${Math.round(decodedVal)}`;
}

/**
 * 🌟 Toggle Basemap Native City Labels
 */
export function setBasemapLabelsVisibility(map, isVisible) {
    if (!map) return;
    const style = map.getStyle();
    if (!style || !style.layers) return;

    const visibilityVal = isVisible ? 'visible' : 'none';

    style.layers.forEach(layer => {
        const id = layer.id.toLowerCase();
        const sourceLayer = (layer['source-layer'] || '').toLowerCase();
        if (layer.type === 'symbol' && (
            id.includes('place_label_city') ||
            id.includes('place_label_town') ||
            id.includes('place_label_village') ||
            id.includes('settlement') ||
            sourceLayer.includes('place')
        )) {
            try {
                map.setLayoutProperty(layer.id, 'visibility', visibilityVal);
            } catch (e) {}
        }
    });
}

/**
 * 🌟 Shut down and completely remove all city callouts
 */
export function destroyCityOverlay() {
    for (const name in cityMarkers) {
        if (cityMarkers[name]) {
            cityMarkers[name].remove();
        }
    }
    cityMarkers = {};
    activeCities = [];
    isUpdating = false;
}

export async function initCityOverlay(map) {
    mapInstance = map;

    if (stateManager.activeMode !== 'modelViewer') {
        destroyCityOverlay();
        setBasemapLabelsVisibility(map, true);
        return;
    }

    destroyCityOverlay();
    setBasemapLabelsVisibility(map, false);

    if (!listenersAttached) {
        let timer = null;
        const throttledUpdate = () => {
            if (stateManager.activeMode !== 'modelViewer') return;
            if (timer) cancelAnimationFrame(timer);
            timer = requestAnimationFrame(() => {
                updateCityPositions();
            });
        };
        map.on('move', throttledUpdate);
        map.on('zoom', throttledUpdate);
        map.on('moveend', throttledUpdate);
        listenersAttached = true;
    }

    if (allGlobalCities.length > 0) {
        isLoaded = true;
        updateCityPositions();
        return;
    }

    try {
        const resp = await fetch(GLOBAL_CITIES_URL);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();

        allGlobalCities = data.features.map((f, i) => {
            const pop = f.properties.POP_MAX || f.properties.pop_max || 0;
            let minZoom = 6;
            if (pop >= 2000000) minZoom = 2;
            else if (pop >= 500000) minZoom = 3.5;
            else if (pop >= 100000) minZoom = 4.5;
            else if (pop >= 50000) minZoom = 5.5;
            else minZoom = 6.2;

            return {
                id: i,
                name: f.properties.NAME || f.properties.name || f.properties.NAMEASCII,
                lng: f.geometry.coordinates[0],
                lat: f.geometry.coordinates[1],
                pop: pop,
                minZoom: minZoom
            };
        });

        isLoaded = true;
        updateCityPositions();
    } catch (err) {
        console.error("Failed to load global cities dataset:", err);
    }
}

export function updateCityPositions() {
    if (stateManager.activeMode !== 'modelViewer') {
        destroyCityOverlay();
        return;
    }

    if (!mapInstance || !isLoaded || isUpdating) return;
    isUpdating = true;

    const defaults = getContextualLabelDefaults();
    const labels = stateManager.basemapOverrides?.labels || {};

    const showCities = labels.showCities !== null && labels.showCities !== undefined ? labels.showCities : defaults.showCities;
    const showCallouts = labels.showCallouts !== null && labels.showCallouts !== undefined ? labels.showCallouts : defaults.showCallouts;

    // 🌟 If both are off (by parameter default or by user choice), remove all markers
    if (!showCities && !showCallouts) {
        destroyCityOverlay();
        return;
    }

    refreshCityOverlayStyles();

    const bounds = mapInstance.getBounds();
    const zoom = mapInstance.getZoom();

    const west = bounds.getWest();
    const east = bounds.getEast();
    const south = Math.max(-85.0, bounds.getSouth());
    const north = Math.min(85.0, bounds.getNorth());

    const density = Number.isFinite(labels.density) ? labels.density : defaults.density;
    const zoomOffset = (density - 1.0) * 1.5;

    const cityFontSize = Number.isFinite(labels.cityFontSize) ? labels.cityFontSize : defaults.cityFontSize;
    const calloutFontSize = Number.isFinite(labels.calloutFontSize) ? labels.calloutFontSize : defaults.calloutFontSize;
    const nameScale = cityFontSize / 11;
    const valScale = calloutFontSize / 15;

    // 1. Start with global Natural Earth places
    let candidateCities = [...allGlobalCities];

    // 🌟 2. When zoomed in (zoom >= 5.8), dynamically pull local towns & villages from vector tiles in memory!
    if (mapInstance && zoom >= 5.8 && mapInstance.getSource('openmaptiles')) {
        try {
            const tilePlaces = mapInstance.querySourceFeatures('openmaptiles', {
                sourceLayer: 'place'
            });

            if (tilePlaces && tilePlaces.length > 0) {
                const seenNames = new Set(candidateCities.map(c => (c.name || '').toLowerCase()));
                for (let i = 0; i < tilePlaces.length; i++) {
                    const f = tilePlaces[i];
                    if (!f.geometry || f.geometry.type !== 'Point') continue;
                    const p = f.properties || {};
                    const name = p.name || p.name_en || p['name:latin'];
                    if (!name) continue;

                    const lowerName = name.toLowerCase();
                    if (seenNames.has(lowerName)) continue;

                    const pClass = p.class;
                    if (!['city', 'town', 'village', 'hamlet', 'suburb'].includes(pClass)) continue;

                    seenNames.add(lowerName);

                    let minZ = 6.5;
                    let popEst = 15000;
                    if (pClass === 'city') { minZ = 5.0; popEst = 100000; }
                    else if (pClass === 'town') { minZ = 6.2; popEst = 35000; }
                    else if (pClass === 'village') { minZ = 7.5; popEst = 8000; }
                    else { minZ = 8.8; popEst = 2000; }

                    candidateCities.push({
                        id: `tile_${lowerName}_${i}`,
                        name: name,
                        lng: f.geometry.coordinates[0],
                        lat: f.geometry.coordinates[1],
                        pop: p.population || popEst,
                        minZoom: minZ
                    });
                }
            }
        } catch (err) {}
    }

    let visible = candidateCities.filter(c => {
        const thresholdZoom = Math.max(1, c.minZoom - zoomOffset);
        if (zoom < thresholdZoom) return false;
        if (c.lat < south || c.lat > north) return false;
        if (west <= east) return c.lng >= west && c.lng <= east;
        return c.lng >= west || c.lng <= east;
    });

    visible.sort((a, b) => b.pop - a.pop);

    const placedBoxes = [];
    activeCities = [];

    const padX = Math.max(3, Math.round(10 / density));
    const padY = Math.max(2, Math.round(6 / density));
    const maxActiveCap = Math.round(75 * density);

    for (let i = 0; i < visible.length; i++) {
        const city = visible[i];
        const pos = mapInstance.project([city.lng, city.lat]);

        const nameLen = (city.name || '').length;
        const boxW = Math.max(52 * Math.max(nameScale, valScale), nameLen * (6.8 * nameScale)) + 12;
        const boxH = (showCallouts && showCities)
            ? Math.round(calloutFontSize + cityFontSize + 2)
            : Math.round((showCallouts ? calloutFontSize : cityFontSize) + 2);

        const candidateBox = {
            left: pos.x - (boxW / 2) - padX,
            right: pos.x + (boxW / 2) + padX,
            top: pos.y - (boxH / 2) - padY,
            bottom: pos.y + (boxH / 2) + padY
        };

        const collides = placedBoxes.some(b => !(
            candidateBox.left >= b.right ||
            candidateBox.right <= b.left ||
            candidateBox.top >= b.bottom ||
            candidateBox.bottom <= b.top
        ));

        if (!collides) {
            placedBoxes.push(candidateBox);
            activeCities.push(city);
            if (activeCities.length >= maxActiveCap) break;
        }
    }

    const activeSet = new Set(activeCities.map(c => c.name));

    activeCities.forEach(city => {
        let marker = cityMarkers[city.name];
        if (!marker) {
            const node = document.createElement('div');
            node.className = 'city-callout-node';
            node.innerHTML = `
                <div class="city-callout-val">--</div>
                <div class="city-callout-name">${city.name}</div>
            `;

            marker = new maplibregl.Marker({
                element: node,
                anchor: 'center'
            }).setLngLat([city.lng, city.lat]).addTo(mapInstance);

            cityMarkers[city.name] = marker;
        }

        marker.getElement().style.display = 'flex';
    });

    for (const name in cityMarkers) {
        if (!activeSet.has(name)) {
            cityMarkers[name].getElement().style.display = 'none';
        }
    }

    if (window.lastActiveFrameState && window.lastManifest) {
        renderCityValues(window.lastActiveFrameState, window.lastManifest);
    }

    isUpdating = false;
}

function renderCityValues(activeFrameState, manifest) {
    if (!activeFrameState || stateManager.activeMode !== 'modelViewer') return;

    const defaults = getContextualLabelDefaults();
    const labels = stateManager.basemapOverrides?.labels || {};

    const showCities = labels.showCities !== null && labels.showCities !== undefined ? labels.showCities : defaults.showCities;
    const showCallouts = labels.showCallouts !== null && labels.showCallouts !== undefined ? labels.showCallouts : defaults.showCallouts;

    if (!showCities && !showCallouts) return;

    const activeUnit = (manifest?.unit || stateManager.paramConfig?.unit || '').trim().toLowerCase();
    const isPrecipType = activeUnit === 'in' || activeUnit.includes('inch') || activeUnit === 'mm' || activeUnit.includes('millimeter');

    for (let i = 0; i < activeCities.length; i++) {
        const city = activeCities[i];
        const marker = cityMarkers[city.name];
        if (!marker) continue;

        let formattedText = "--";
        if (showCallouts) {
            const decodedVal = sampleBilinearValue(city.lng, city.lat, activeFrameState, manifest);
            formattedText = formatParameterValue(decodedVal, manifest);
        }

        const el = marker.getElement();

        if (!showCities && (!showCallouts || formattedText === "--")) {
            el.style.display = 'none';
            continue;
        } else {
            el.style.display = 'flex';
        }

        const valEl = el.querySelector('.city-callout-val');
        if (valEl) {
            valEl.className = isPrecipType ? 'city-callout-val precip-val' : 'city-callout-val';
            const hasValidValue = showCallouts && formattedText !== "--";
            valEl.textContent = hasValidValue ? formattedText : "";
            valEl.style.display = hasValidValue ? 'block' : 'none';
        }
    }
}

export function updateCityCallouts(map, activeFrameState, manifest) {
    if (!isLoaded || stateManager.activeMode !== 'modelViewer') return;

    window.lastActiveFrameState = activeFrameState;
    window.lastManifest = manifest || stateManager.manifest;

    const defaults = getContextualLabelDefaults();
    const labels = stateManager.basemapOverrides?.labels || {};
    const showCities = labels.showCities !== null && labels.showCities !== undefined ? labels.showCities : defaults.showCities;
    const showCallouts = labels.showCallouts !== null && labels.showCallouts !== undefined ? labels.showCallouts : defaults.showCallouts;

    if (!showCities && !showCallouts) {
        destroyCityOverlay();
        return;
    }

    updateCityPositions();
}
