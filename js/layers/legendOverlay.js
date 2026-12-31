// js/layers/legendOverlay.js
import { stateManager } from '../core/stateManager.js';
import {
    getPaletteForParameter as getLightPalette,
    PRATE_PALETTE,
    SNOW_PALETTE,
    FRZR_PALETTE,
    SLEET_PALETTE,
    CLOUD_COVER_OVERLAY_PALETTE,
    CLOUD_COVER_LIGHT_DEFAULT_PALETTE
} from '../config/palettes.js';
import { getPaletteForParameter as getDarkPalette } from '../config/darkPalettes.js';
import { getRadarPalette, WXTOOLS_PALETTE_256 } from '../config/radarPalettes.js';

const DEFAULT_ELEMENT_ORDER = ['bg', 'header', 'init', 'fhr', 'valid', 'colorbar'];

const ELEMENT_LABELS = {
    bg: 'Background',
    header: 'Header',
    init: 'Init Time',
    fhr: 'Forecast Hour',
    valid: 'Valid Time',
    colorbar: 'Color Key'
};

export const DEFAULT_EFFECT_PRESETS = {
    none: {},
    drop: { direction: -45, offset: 20, blur: 10, transparency: 50, color: '#000000' },
    glow: { intensity: 40, color: '#3b82f6' },
    echo: { direction: -52, offset: 13, color: '#3b82f6' },
    outline: { thickness: 50, color: '#000000' },
    background: { roundness: 50, spread: 50, transparency: 100, color: '#facc15' },
    splice: { thickness: 50, offset: 50, direction: -45, color: '#6b7280' },
    hollow: { thickness: 50 },
    neon: { intensity: 50 },
    glitch: { direction: -55, offset: 9, color: '#ff00ff', color2: '#00ffff' }
};

const DESKTOP_RAIL_W = 48;
const DESKTOP_EDITOR_W = 420;
const MAX_HISTORY = 50;

let mapRef = null;
let canvasRoot = null;
let dockWrap = null;
let snapGuideLayer = null;
let editMode = false;
let marqueeToolActive = false;
let selectedId = null;
let selectedIds = new Set();
let marqueeEl = null;
let groupBoxEl = null;
let freeLayoutActive = false;
let lastFreeWorkspace = null;

let elementsMap = createDefaultElementsMap();
let customOrder = [];
let layerOrder = [...DEFAULT_ELEMENT_ORDER];
let customCounter = 0;

let historyStack = [];
let historyIndex = -1;
let debouncedHistoryTimer = null;
let editSessionStartSnapshot = null;
let clipboardItem = null;
let pasteCascade = 0;

let editToggleCallback = null;
let selectionChangeCallback = null;

function createDefaultEffectState(isBoxOrShape = false) {
    return {
        type: 'none',
        direction: -45,
        offset: 20,
        blur: 10,
        transparency: 50,
        intensity: 40,
        thickness: 50,
        roundness: 50,
        spread: 50,
        color: isBoxOrShape ? '#3b82f6' : '#000000',
        color2: '#00ffff',
        curveEnabled: false,
        curveAmount: 19
    };
}

function getCssZoomFactor() {
    if (canvasRoot && typeof canvasRoot.currentCSSZoom === 'number' && canvasRoot.currentCSSZoom > 0) {
        return canvasRoot.currentCSSZoom;
    }
    const htmlZoom = parseFloat(getComputedStyle(document.documentElement).zoom);
    const bodyZoom = parseFloat(getComputedStyle(document.body).zoom);
    const z = (Number.isFinite(htmlZoom) && htmlZoom > 0 ? htmlZoom : 1) *
              (Number.isFinite(bodyZoom) && bodyZoom > 0 ? bodyZoom : 1);
    return z > 0 ? z : 1;
}

function getWorkspaceBounds() {
    const z = getCssZoomFactor();
    const isDesktop = window.innerWidth >= 1024;
    const left = isDesktop ? DESKTOP_RAIL_W : 0;
    const right = window.innerWidth / z;
    return { left, right, span: Math.max(160, right - left) };
}

function createDefaultElementStyle(id) {
    if (id === 'bg') {
        return {
            bgColor: null,
            bgOpacity: 0.92,
            borderColor: null,
            borderWidth: 1,
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(true)
        };
    }
    if (id === 'header') {
        return {
            fontFamily: "'Roboto', -apple-system, sans-serif",
            fontSize: 13,
            color: null,
            bold: true,
            italic: false,
            underline: false,
            align: 'left',
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(false)
        };
    }
    if (id === 'fhr') {
        return {
            fontFamily: "SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            fontSize: 11,
            color: null,
            bold: true,
            italic: false,
            underline: false,
            align: 'center',
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(false)
        };
    }
    if (id === 'init' || id === 'valid') {
        return {
            fontFamily: "'Roboto', -apple-system, sans-serif",
            fontSize: 11,
            color: null,
            bold: false,
            italic: false,
            underline: false,
            align: 'left',
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(false)
        };
    }
    if (id === 'colorbar') {
        return {
            barHeight: 13,
            tickFontFamily: "SFMono-Regular, Menlo, Monaco, Consolas, monospace",
            tickFontSize: 10,
            tickColor: null,
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(true)
        };
    }
    return {};
}

function createDefaultElementsMap() {
    const out = {};
    DEFAULT_ELEMENT_ORDER.forEach((id) => {
        out[id] = {
            id,
            kind: id === 'bg' ? 'box' : (id === 'colorbar' ? 'colorbar' : 'text'),
            isDefault: true,
            label: ELEMENT_LABELS[id],
            deleted: false,
            x: null,
            y: null,
            w: null,
            h: null,
            style: createDefaultElementStyle(id)
        };
    });
    return out;
}

/* =========================================================================
   UNDO / REDO HISTORY STACK
   ========================================================================= */

function cloneSnapshot() {
    return JSON.stringify({
        freeLayoutActive,
        lastFreeWorkspace,
        selectedId,
        customOrder,
        layerOrder,
        customCounter,
        elementsMap
    });
}

function initHistoryIfEmpty() {
    if (historyStack.length === 0) {
        historyStack = [cloneSnapshot()];
        historyIndex = 0;
    }
}

function commitHistorySnapshot() {
    clearTimeout(debouncedHistoryTimer);
    initHistoryIfEmpty();
    const snap = cloneSnapshot();
    if (historyStack[historyIndex] === snap) return;

    historyStack = historyStack.slice(0, historyIndex + 1);
    historyStack.push(snap);
    if (historyStack.length > MAX_HISTORY) {
        historyStack.shift();
    }
    historyIndex = historyStack.length - 1;
    notifySelectionChange();
}

function scheduleHistorySnapshot() {
    clearTimeout(debouncedHistoryTimer);
    debouncedHistoryTimer = setTimeout(() => {
        commitHistorySnapshot();
    }, 320);
}

export function canUndoLegend() {
    return historyIndex > 0;
}

export function canRedoLegend() {
    return historyIndex >= 0 && historyIndex < historyStack.length - 1;
}

function applySnapshot(snapJson) {
    if (!snapJson || !canvasRoot || !dockWrap) return;
    const snap = JSON.parse(snapJson);

    freeLayoutActive = Boolean(snap.freeLayoutActive);
    lastFreeWorkspace = snap.lastFreeWorkspace || null;
    customOrder = Array.isArray(snap.customOrder) ? snap.customOrder : [];
    layerOrder = Array.isArray(snap.layerOrder) ? snap.layerOrder : [...DEFAULT_ELEMENT_ORDER, ...customOrder];
    customCounter = Number.isFinite(snap.customCounter) ? snap.customCounter : customCounter;
    elementsMap = snap.elementsMap || createDefaultElementsMap();
    selectedId = snap.selectedId || null;

    // Remove all existing custom elements so DOM matches snapshot cleanly
    canvasRoot.querySelectorAll('.legend-item.is-custom-element').forEach((el) => el.remove());

    if (!freeLayoutActive) {
        canvasRoot.classList.remove('is-free-layout');

        const bgEl = getElementDom('bg');
        const headerEl = getElementDom('header');
        const initEl = getElementDom('init');
        const fhrEl = getElementDom('fhr');
        const validEl = getElementDom('valid');
        const cbEl = getElementDom('colorbar');

        const metaCol = dockWrap.querySelector('.legend-meta-col');
        const timesRow = dockWrap.querySelector('.legend-times-row');

        if (bgEl) dockWrap.insertBefore(bgEl, dockWrap.firstChild);
        if (metaCol && headerEl) metaCol.insertBefore(headerEl, timesRow);
        if (timesRow) {
            if (initEl) timesRow.appendChild(initEl);
            if (fhrEl) timesRow.appendChild(fhrEl);
            if (validEl) timesRow.appendChild(validEl);
        }
        if (cbEl) dockWrap.appendChild(cbEl);

        DEFAULT_ELEMENT_ORDER.forEach((id) => {
            const el = getElementDom(id);
            const item = elementsMap[id];
            if (!el || !item) return;
            el.style.display = item.deleted ? 'none' : '';
            el.style.left = '';
            el.style.top = '';
            el.style.width = '';
            el.style.height = '';
            applyElementVisualStyles(id);
        });
    } else {
        canvasRoot.classList.add('is-free-layout');

        DEFAULT_ELEMENT_ORDER.forEach((id) => {
            const el = getElementDom(id);
            const item = elementsMap[id];
            if (!el || !item) return;
            canvasRoot.appendChild(el);
            el.style.display = item.deleted ? 'none' : '';
            if (Number.isFinite(item.x)) {
                el.style.left = `${item.x}px`;
                el.style.top = `${item.y}px`;
                el.style.width = `${item.w}px`;
                el.style.height = `${item.h}px`;
            }
            applyElementVisualStyles(id);
        });

        customOrder.forEach((cid) => {
            const item = elementsMap[cid];
            if (!item || item.deleted) return;
            mountCustomElementDom(item);
            applyElementVisualStyles(cid);
        });

        rescaleFreeLayoutToCurrentWorkspace();
        applyLayerZIndices();
    }

    updateLegendOverlay();
    updateSelectionClasses();
    requestAnimationFrame(() => renderColorKeyCanvas());
    notifySelectionChange();
}

export function undoLegend() {
    clearTimeout(debouncedHistoryTimer);
    if (!canUndoLegend()) return;
    historyIndex--;
    applySnapshot(historyStack[historyIndex]);
}

export function redoLegend() {
    clearTimeout(debouncedHistoryTimer);
    if (!canRedoLegend()) return;
    historyIndex++;
    applySnapshot(historyStack[historyIndex]);
}

/* =========================================================================
   PUBLIC STATE & CALLBACKS
   ========================================================================= */

export function setLegendCallbacks({ onEditToggle = null, onSelectionChange = null } = {}) {
    if (onEditToggle) editToggleCallback = onEditToggle;
    if (onSelectionChange) selectionChangeCallback = onSelectionChange;
}

export function isLegendEditMode() {
    return editMode;
}

export function isMarqueeToolActive() {
    return marqueeToolActive;
}

export function setMarqueeToolActive(active) {
    marqueeToolActive = Boolean(active) && editMode;
    if (canvasRoot) {
        canvasRoot.classList.toggle('is-marquee-tool', marqueeToolActive);
    }
    notifySelectionChange();
}

export function getSelectedLegendElement() {
    if (selectedIds.size > 1) {
        return {
            id: '__group__',
            kind: 'group',
            label: `${selectedIds.size} Elements`,
            count: selectedIds.size,
            ids: Array.from(selectedIds)
        };
    }
    if (!selectedId) return null;
    const el = elementsMap[selectedId];
    if (!el || el.deleted) return null;
    return {
        ...el,
        style: {
            ...el.style,
            effect: el.style?.effect ? { ...el.style.effect } : undefined
        }
    };
}

export function getDeletedDefaultSections() {
    return DEFAULT_ELEMENT_ORDER
        .filter((id) => elementsMap[id]?.deleted)
        .map((id) => ({ id, label: ELEMENT_LABELS[id] }));
}

function notifySelectionChange() {
    if (typeof selectionChangeCallback === 'function') {
        selectionChangeCallback(getSelectedLegendElement());
    }
}

function getElementDom(id) {
    return canvasRoot?.querySelector(`.legend-item[data-element-id="${id}"]`) || null;
}

function rescaleFreeLayoutToCurrentWorkspace() {
    if (!freeLayoutActive || !canvasRoot) return;
    const nextBounds = getWorkspaceBounds(editMode);
    if (!lastFreeWorkspace) {
        lastFreeWorkspace = nextBounds;
        return;
    }

    // Keep untouched full-width Background spanning the workspace edge-to-edge,
    // while keeping EVERY manually positioned/resized element 100% 1:1 WYSIWYG!
    const bg = elementsMap.bg;
    const bgEl = getElementDom('bg');
    if (bg && !bg.deleted && bgEl && !bg.userTouched) {
        bg.x = Math.round(nextBounds.left);
        bg.w = Math.round(nextBounds.span);
        bgEl.style.left = `${bg.x}px`;
        bgEl.style.width = `${bg.w}px`;
    }

    const cb = elementsMap.colorbar;
    const cbEl = getElementDom('colorbar');
    if (cb && !cb.deleted && cbEl && !cb.userTouched && Number.isFinite(cb.x)) {
        const cbRightPad = 14;
        const availLeft = (elementsMap.header?.x || nextBounds.left) + (elementsMap.header?.w || 220) + 24;
        const targetX = Math.max(availLeft, cb.x);
        const targetW = Math.max(140, Math.round(nextBounds.right - cbRightPad - targetX));
        cb.x = Math.round(targetX);
        cb.w = targetW;
        cbEl.style.left = `${cb.x}px`;
        cbEl.style.width = `${cb.w}px`;
    }

    lastFreeWorkspace = nextBounds;
}

export function getLegendElementsList() {
    const allIds = [...DEFAULT_ELEMENT_ORDER, ...customOrder];
    return allIds
        .map((id) => elementsMap[id])
        .filter((item) => item && !item.deleted)
        .map((item) => {
            const rawText = item.kind === 'text'
                ? (item.text || getElementDom(item.id)?.querySelector('.legend-section-content')?.textContent || '').trim()
                : '';
            const shortText = rawText.length > 26 ? `${rawText.slice(0, 26)}…` : rawText;
            return {
                id: item.id,
                label: item.label,
                displayLabel: shortText ? `${item.label} — “${shortText}”` : item.label
            };
        });
}

export function cancelLegendEditMode() {
    clearTimeout(debouncedHistoryTimer);
    if (editSessionStartSnapshot) {
        applySnapshot(editSessionStartSnapshot);
        editSessionStartSnapshot = null;
    }
    setLegendEditMode(false);
}

export function setLegendEditMode(active) {
    editMode = Boolean(active);
    if (!canvasRoot) return;

    initHistoryIfEmpty();
    if (editMode) {
        editSessionStartSnapshot = cloneSnapshot();
    } else {
        editSessionStartSnapshot = null;
    }

    canvasRoot.classList.toggle('is-editing', editMode);
    document.body.classList.toggle('legend-editor-open', editMode);

    rescaleFreeLayoutToCurrentWorkspace();

    if (!editMode) {
        marqueeToolActive = false;
        canvasRoot.classList.remove('is-marquee-tool');
        selectedId = null;
        hideLayerContextMenu();
        clearSnapGuides();
        updateSelectionClasses();
    } else if (!selectedId) {
        const firstVisible = ['header', 'init', 'fhr', 'valid', 'colorbar', 'bg']
            .find((id) => !elementsMap[id].deleted) || customOrder[0] || null;
        selectedId = firstVisible;
        updateSelectionClasses();
    }

    if (typeof editToggleCallback === 'function') {
        editToggleCallback(editMode);
    }
    notifySelectionChange();

    requestAnimationFrame(() => {
        renderColorKeyCanvas();
    });
}

export function selectLegendElement(id, multi = false) {
    if (id && elementsMap[id]?.deleted) return;

    if (multi && id) {
        if (selectedIds.has(id)) {
            selectedIds.delete(id);
        } else {
            selectedIds.add(id);
        }
        selectedId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : (selectedIds.size > 1 ? '__group__' : null);
    } else {
        selectedIds.clear();
        if (id) selectedIds.add(id);
        selectedId = id || null;
    }

    updateSelectionClasses();
    notifySelectionChange();
}

export function deleteSelectedLegendElement() {
    const toDelete = selectedIds.size > 0 ? Array.from(selectedIds) : (selectedId ? [selectedId] : []);
    if (toDelete.length === 0) return;

    toDelete.forEach((id) => {
        const item = elementsMap[id];
        if (!item) return;
        const domEl = getElementDom(id);
        if (item.isDefault) {
            item.deleted = true;
            if (domEl) domEl.style.display = 'none';
        } else {
            delete elementsMap[id];
            customOrder = customOrder.filter((cid) => cid !== id);
            layerOrder = layerOrder.filter((lid) => lid !== id);
            if (domEl) domEl.remove();
        }
    });

    selectedIds.clear();
    const nextVisible = ['header', 'init', 'fhr', 'valid', 'colorbar', 'bg']
        .find((id) => !elementsMap[id].deleted) || customOrder[0] || null;
    selectedId = nextVisible;
    if (selectedId) selectedIds.add(selectedId);

    updateSelectionClasses();
    commitHistorySnapshot();
}

function getGroupBoundingBox(idsSet) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    idsSet.forEach((id) => {
        const item = elementsMap[id];
        if (!item || item.deleted || !Number.isFinite(item.x)) return;
        if (item.x < minX) minX = item.x;
        if (item.y < minY) minY = item.y;
        if (item.x + item.w > maxX) maxX = item.x + item.w;
        if (item.y + item.h > maxY) maxY = item.y + item.h;
    });
    if (!isFinite(minX)) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function restoreLegendSection(id) {
    const item = elementsMap[id];
    if (!item) return;
    item.deleted = false;
    const domEl = getElementDom(id);
    if (domEl) {
        domEl.style.display = '';
    }
    selectedId = id;
    updateSelectionClasses();
    requestAnimationFrame(() => renderColorKeyCanvas());
    commitHistorySnapshot();
}

export function resetLegendToDefault() {
    freeLayoutActive = false;
    lastFreeWorkspace = null;
    elementsMap = createDefaultElementsMap();
    customOrder = [];
    layerOrder = [...DEFAULT_ELEMENT_ORDER];

    if (canvasRoot && dockWrap) {
        canvasRoot.classList.remove('is-free-layout');
        canvasRoot.querySelectorAll('.legend-item.is-custom-element').forEach((el) => el.remove());

        const bgEl = getElementDom('bg');
        const headerEl = getElementDom('header');
        const initEl = getElementDom('init');
        const fhrEl = getElementDom('fhr');
        const validEl = getElementDom('valid');
        const cbEl = getElementDom('colorbar');

        const metaCol = dockWrap.querySelector('.legend-meta-col');
        const timesRow = dockWrap.querySelector('.legend-times-row');

        if (bgEl) dockWrap.insertBefore(bgEl, dockWrap.firstChild);
        if (metaCol && headerEl) metaCol.insertBefore(headerEl, timesRow);
        if (timesRow) {
            if (initEl) timesRow.appendChild(initEl);
            if (fhrEl) timesRow.appendChild(fhrEl);
            if (validEl) timesRow.appendChild(validEl);
        }
        if (cbEl) dockWrap.appendChild(cbEl);

        DEFAULT_ELEMENT_ORDER.forEach((id) => {
            const el = getElementDom(id);
            if (!el) return;
            el.style.display = '';
            el.style.left = '';
            el.style.top = '';
            el.style.width = '';
            el.style.height = '';
            applyElementVisualStyles(id);
        });
    }

    updateLegendOverlay();
    selectedId = editMode ? 'header' : null;
    updateSelectionClasses();
    requestAnimationFrame(() => renderColorKeyCanvas());
    commitHistorySnapshot();
}

function updateSelectionClasses() {
    if (!canvasRoot) return;
    canvasRoot.querySelectorAll('.legend-item').forEach((el) => {
        const isSel = editMode && selectedIds.has(el.dataset.elementId);
        el.classList.toggle('is-selected', isSel);
    });

    // Render Canva-style group bounding box when multiple items are highlighted
    if (!groupBoxEl) {
        groupBoxEl = document.createElement('div');
        groupBoxEl.id = 'legend-group-box';
        groupBoxEl.className = 'legend-group-box';
        groupBoxEl.innerHTML = buildCanvaHandlesHTML('group');
        canvasRoot.appendChild(groupBoxEl);
    }

    if (editMode && selectedIds.size > 1) {
        if (!freeLayoutActive) activateFreeLayoutIfNeeded();
        const gBox = getGroupBoundingBox(selectedIds);
        if (gBox) {
            groupBoxEl.style.display = 'block';
            groupBoxEl.style.left = `${gBox.x}px`;
            groupBoxEl.style.top = `${gBox.y}px`;
            groupBoxEl.style.width = `${gBox.w}px`;
            groupBoxEl.style.height = `${gBox.h}px`;
            return;
        }
    }
    groupBoxEl.style.display = 'none';
}

/* =========================================================================
   TEXT + BOX / SHAPE / IMAGE EFFECTS ENGINE
   ========================================================================= */

function hexToRgba(hex, alpha = 1) {
    if (!hex || typeof hex !== 'string') return `rgba(19, 23, 34, ${alpha})`;
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return `rgba(19, 23, 34, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixWithWhite(hex, whiteRatio = 0.72) {
    if (!hex || typeof hex !== 'string') return '#ffffff';
    const clean = hex.replace('#', '').trim();
    if (clean.length !== 6) return '#ffffff';
    const r = Math.round(parseInt(clean.slice(0, 2), 16) * (1 - whiteRatio) + 255 * whiteRatio);
    const g = Math.round(parseInt(clean.slice(2, 4), 16) * (1 - whiteRatio) + 255 * whiteRatio);
    const b = Math.round(parseInt(clean.slice(4, 6), 16) * (1 - whiteRatio) + 255 * whiteRatio);
    return `rgb(${r}, ${g}, ${b})`;
}

function getEffectiveTextColor(id, style) {
    if (style?.color) return style.color;
    const isLight = document.body.classList.contains('light-mode');
    if (id === 'fhr') return isLight ? '#1d4ed8' : '#93c5fd';
    if (id === 'init' || id === 'valid') return isLight ? '#334155' : '#cbd5e1';
    return isLight ? '#0f172a' : '#f8fafc';
}

function escapeXml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function setElementContentText(id, text) {
    const item = elementsMap[id];
    const el = getElementDom(id);
    if (!item || !el) return;
    item.text = text;
    const contentEl = el.querySelector('.legend-section-content');
    if (!contentEl) return;

    contentEl.dataset.text = text;
    const eff = item.style?.effect;
    if (eff?.curveEnabled && Math.abs(eff.curveAmount || 0) > 0) {
        applyTextEffectsAndCurve(id, item, contentEl);
    } else if (contentEl.contentEditable !== 'true') {
        contentEl.textContent = text;
    }
}

function getDirectionOffset(directionDeg, offsetVal, baseSize = 20) {
    const rad = (directionDeg || 0) * (Math.PI / 180);
    const dist = (offsetVal / 100) * Math.max(8, baseSize * 0.65);
    return {
        dx: +(Math.cos(rad) * dist).toFixed(2),
        dy: +(-Math.sin(rad) * dist).toFixed(2)
    };
}

function applyBoxOrObjectEffect(targetEl, eff, fallbackColor = '#3b82f6') {
    if (!targetEl) return;
    const type = eff?.type || 'none';
    targetEl.style.filter = '';

    if (type === 'none') return;

    const { dx, dy } = getDirectionOffset(eff.direction ?? -45, eff.offset ?? 20, 26);

    if (type === 'drop') {
        const blurPx = ((eff.blur ?? 10) / 100) * 18;
        const alpha = Math.max(0, Math.min(1, (eff.transparency ?? 50) / 100));
        targetEl.style.filter = `drop-shadow(${dx}px ${dy}px ${blurPx.toFixed(1)}px ${hexToRgba(eff.color || '#000000', alpha)})`;
    } else if (type === 'glow') {
        const t = Math.max(0, Math.min(1, (eff.intensity ?? 40) / 100));
        const glowCol = eff.color || fallbackColor;
        const r1 = (4 + t * 14).toFixed(1);
        const r2 = (10 + t * 24).toFixed(1);
        targetEl.style.filter = `drop-shadow(0 0 ${r1}px ${hexToRgba(glowCol, 0.4 + t * 0.55)}) drop-shadow(0 0 ${r2}px ${hexToRgba(glowCol, 0.25 + t * 0.45)})`;
    } else if (type === 'echo') {
        const echoCol = eff.color || fallbackColor;
        const c1 = hexToRgba(echoCol, 0.55);
        const c2 = hexToRgba(echoCol, 0.28);
        targetEl.style.filter = `drop-shadow(${dx}px ${dy}px 0 ${c1}) drop-shadow(${(dx * 2).toFixed(2)}px ${(dy * 2).toFixed(2)}px 0 ${c2})`;
    }
}

function applyTextEffectsAndCurve(id, item, contentEl) {
    const s = item.style || {};
    const eff = s.effect || createDefaultEffectState(false);
    const fontSize = Number.isFinite(s.fontSize) ? s.fontSize : 13;
    const resolvedColor = getEffectiveTextColor(id, s);
    const textVal = item.text ?? contentEl.dataset.text ?? contentEl.textContent ?? '';

    contentEl.dataset.text = textVal;
    contentEl.dataset.effectType = eff.type || 'none';

    contentEl.style.textShadow = '';
    contentEl.style.webkitTextStroke = '';
    contentEl.style.webkitTextFillColor = '';
    contentEl.style.paintOrder = '';
    contentEl.style.filter = '';
    contentEl.style.background = '';
    contentEl.style.padding = '';
    contentEl.style.borderRadius = '';
    contentEl.style.removeProperty('--le-dx');
    contentEl.style.removeProperty('--le-dy');
    contentEl.style.removeProperty('--le-dx2');
    contentEl.style.removeProperty('--le-dy2');
    contentEl.style.removeProperty('--le-eff-color');
    contentEl.style.removeProperty('--le-eff-color2');

    const { dx, dy } = getDirectionOffset(eff.direction ?? -45, eff.offset ?? 20, fontSize);
    const strokePx = Math.max(0.5, ((eff.thickness ?? 50) / 100) * Math.max(3, fontSize * 0.22));
    const isCurved = Boolean(eff.curveEnabled && Math.abs(eff.curveAmount || 0) > 0 && contentEl.contentEditable !== 'true');

    if (eff.type === 'drop') {
        const blurPx = ((eff.blur ?? 10) / 100) * Math.max(8, fontSize * 0.6);
        const alpha = Math.max(0, Math.min(1, (eff.transparency ?? 50) / 100));
        const shadowCss = `${dx}px ${dy}px ${blurPx.toFixed(1)}px ${hexToRgba(eff.color || '#000000', alpha)}`;
        if (isCurved) contentEl.style.filter = `drop-shadow(${shadowCss})`;
        else contentEl.style.textShadow = shadowCss;

    } else if (eff.type === 'glow') {
        const t = Math.max(0, Math.min(1, (eff.intensity ?? 40) / 100));
        const r1 = (3 + t * 14).toFixed(1);
        const r2 = (8 + t * 24).toFixed(1);
        const glow1 = hexToRgba(resolvedColor, 0.35 + t * 0.6);
        const glow2 = hexToRgba(resolvedColor, 0.2 + t * 0.5);
        if (isCurved) {
            contentEl.style.filter = `drop-shadow(0 0 ${r1}px ${glow1}) drop-shadow(0 0 ${r2}px ${glow2})`;
        } else {
            contentEl.style.textShadow = `0 0 ${r1}px ${glow1}, 0 0 ${r2}px ${glow2}`;
        }

    } else if (eff.type === 'echo') {
        const echoColor = eff.color || resolvedColor;
        const c1 = hexToRgba(echoColor, 0.55);
        const c2 = hexToRgba(echoColor, 0.28);
        if (isCurved) {
            contentEl.style.filter = `drop-shadow(${dx}px ${dy}px 0 ${c1}) drop-shadow(${(dx * 2).toFixed(2)}px ${(dy * 2).toFixed(2)}px 0 ${c2})`;
        } else {
            contentEl.style.textShadow = `${dx}px ${dy}px 0 ${c1}, ${(dx * 2).toFixed(2)}px ${(dy * 2).toFixed(2)}px 0 ${c2}`;
        }

    } else if (eff.type === 'outline') {
        contentEl.style.webkitTextStroke = `${strokePx.toFixed(2)}px ${eff.color || '#000000'}`;
        contentEl.style.paintOrder = 'stroke fill';

    } else if (eff.type === 'background') {
        const bgAlpha = Math.max(0, Math.min(1, (eff.transparency ?? 100) / 100));
        const padY = Math.round(((eff.spread ?? 50) / 100) * 7 + 2);
        const padX = Math.round(((eff.spread ?? 50) / 100) * 14 + 4);
        const radius = Math.round(((eff.roundness ?? 50) / 100) * 20);
        contentEl.style.background = hexToRgba(eff.color || '#facc15', bgAlpha);
        contentEl.style.padding = `${padY}px ${padX}px`;
        contentEl.style.borderRadius = `${radius}px`;

    } else if (eff.type === 'splice') {
        contentEl.style.webkitTextStroke = `${strokePx.toFixed(2)}px ${resolvedColor}`;
        contentEl.style.webkitTextFillColor = 'transparent';
        contentEl.style.paintOrder = 'stroke fill';
        contentEl.style.setProperty('--le-dx', `${dx}px`);
        contentEl.style.setProperty('--le-dy', `${dy}px`);
        contentEl.style.setProperty('--le-eff-color', eff.color || '#6b7280');

    } else if (eff.type === 'hollow') {
        contentEl.style.webkitTextStroke = `${strokePx.toFixed(2)}px ${resolvedColor}`;
        contentEl.style.webkitTextFillColor = 'transparent';
        contentEl.style.paintOrder = 'stroke fill';

    } else if (eff.type === 'neon') {
        const t = Math.max(0, Math.min(1, (eff.intensity ?? 50) / 100));
        const coreColor = mixWithWhite(resolvedColor, 0.72);
        contentEl.style.color = coreColor;
        const g1 = (2 + t * 8).toFixed(1);
        const g2 = (6 + t * 18).toFixed(1);
        const g3 = (12 + t * 30).toFixed(1);
        const c1 = hexToRgba(resolvedColor, 0.9);
        const c2 = hexToRgba(resolvedColor, 0.7);
        const c3 = hexToRgba(resolvedColor, 0.45);
        if (isCurved) {
            contentEl.style.filter = `drop-shadow(0 0 ${g1}px ${c1}) drop-shadow(0 0 ${g2}px ${c2})`;
        } else {
            contentEl.style.textShadow = `0 0 ${g1}px ${c1}, 0 0 ${g2}px ${c2}, 0 0 ${g3}px ${c3}`;
        }

    } else if (eff.type === 'glitch') {
        contentEl.style.setProperty('--le-dx', `${dx}px`);
        contentEl.style.setProperty('--le-dy', `${dy}px`);
        contentEl.style.setProperty('--le-dx2', `${-dx}px`);
        contentEl.style.setProperty('--le-dy2', `${-dy}px`);
        contentEl.style.setProperty('--le-eff-color', eff.color || '#ff00ff');
        contentEl.style.setProperty('--le-eff-color2', eff.color2 || '#00ffff');
    }

    if (isCurved) {
        const curvePct = Math.max(-100, Math.min(100, Number(eff.curveAmount) || 0));
        const charCount = Math.max(4, textVal.length);
        const svgW = Math.max(120, Math.round(charCount * fontSize * 0.68 + 36));
        const sag = Math.round((curvePct / 100) * (svgW * 0.32));
        const svgH = Math.max(fontSize + 18, Math.round(Math.abs(sag) + fontSize * 1.9));

        const baseY = sag >= 0 ? svgH - Math.round(fontSize * 0.55) : Math.round(fontSize * 1.15);
        const ctrlY = baseY - sag * 1.35;
        const padX = 16;
        const pathId = `le_curve_${id}`;

        const fillVal = (eff.type === 'hollow' || eff.type === 'splice')
            ? 'transparent'
            : (eff.type === 'neon' ? mixWithWhite(resolvedColor, 0.72) : resolvedColor);

        let strokeAttr = '';
        if (eff.type === 'outline') {
            strokeAttr = `stroke="${eff.color || '#000000'}" stroke-width="${strokePx.toFixed(2)}" style="paint-order: stroke fill;"`;
        } else if (eff.type === 'hollow' || eff.type === 'splice') {
            strokeAttr = `stroke="${resolvedColor}" stroke-width="${strokePx.toFixed(2)}" style="paint-order: stroke fill;"`;
        }

        const fontWeight = s.bold ? '700' : '400';
        const fontStyle = s.italic ? 'italic' : 'normal';
        const textDec = s.underline ? 'underline' : 'none';
        const fontFam = escapeXml(s.fontFamily || "'Roboto', sans-serif");

        let backSvgText = '';
        if (eff.type === 'splice') {
            backSvgText = `<text fill="${eff.color || '#6b7280'}" transform="translate(${dx}, ${dy})" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" text-decoration="${textDec}"><textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeXml(textVal)}</textPath></text>`;
        } else if (eff.type === 'glitch') {
            backSvgText = `
                <text fill="${eff.color || '#ff00ff'}" transform="translate(${dx}, ${dy})" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}"><textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeXml(textVal)}</textPath></text>
                <text fill="${eff.color2 || '#00ffff'}" transform="translate(${-dx}, ${-dy})" font-family="${fontFam}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}"><textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeXml(textVal)}</textPath></text>
            `;
        }

        contentEl.innerHTML = `
            <svg class="legend-curve-svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" overflow="visible">
                <defs>
                    <path id="${pathId}" d="M ${padX} ${baseY} Q ${svgW / 2} ${ctrlY} ${svgW - padX} ${baseY}" />
                </defs>
                ${backSvgText}
                <text fill="${fillVal}" ${strokeAttr} font-family="${fontFam}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" text-decoration="${textDec}">
                    <textPath href="#${pathId}" startOffset="50%" text-anchor="middle">${escapeXml(textVal)}</textPath>
                </text>
            </svg>
        `;
    } else if (contentEl.querySelector('.legend-curve-svg')) {
        contentEl.textContent = textVal;
    }
}

export function applyElementVisualStyles(id) {
    if (!canvasRoot) return;
    const item = elementsMap[id];
    const el = getElementDom(id);
    if (!item || !el) return;

    const s = item.style || {};
    const rot = Number.isFinite(s.rotation) ? s.rotation : 0;
    el.style.transform = rot !== 0 ? `rotate(${rot}deg)` : '';

    if (item.kind === 'box') {
        el.style.opacity = Number.isFinite(s.opacity) ? String(s.opacity) : '1';
        if (s.bgColor) {
            el.style.background = hexToRgba(s.bgColor, s.bgOpacity ?? 0.92);
        } else if (s.bgOpacity !== 0.92) {
            const isLight = document.body.classList.contains('light-mode');
            el.style.background = isLight
                ? `rgba(255, 255, 255, ${s.bgOpacity})`
                : `rgba(19, 23, 34, ${s.bgOpacity})`;
        } else {
            el.style.background = '';
        }

        el.style.borderColor = s.borderColor || '';
        if (Number.isFinite(s.borderWidth) && s.borderWidth !== 1) {
            el.style.borderWidth = `${s.borderWidth}px`;
            el.style.borderStyle = s.borderWidth <= 0 ? 'none' : 'solid';
        } else {
            el.style.borderWidth = '';
            el.style.borderStyle = '';
        }

        applyBoxOrObjectEffect(el, s.effect, '#3b82f6');
        return;
    }

    el.style.opacity = Number.isFinite(s.opacity) ? String(s.opacity) : '1';

    if (item.kind === 'text') {
        const contentEl = el.querySelector('.legend-section-content');
        if (!contentEl) return;

        contentEl.style.fontFamily = s.fontFamily || '';
        contentEl.style.fontSize = Number.isFinite(s.fontSize) ? `${s.fontSize}px` : '';
        contentEl.style.color = s.color || '';
        contentEl.style.fontWeight = s.bold ? '700' : '400';
        contentEl.style.fontStyle = s.italic ? 'italic' : 'normal';
        contentEl.style.textDecoration = s.underline ? 'underline' : 'none';
        contentEl.style.textAlign = s.align || 'left';

        if (!item.isDefault && item.text !== undefined) {
            contentEl.dataset.text = item.text;
            if (!s.effect?.curveEnabled && contentEl.contentEditable !== 'true') {
                contentEl.textContent = item.text;
            }
        }

        applyTextEffectsAndCurve(id, item, contentEl);
    } else if (item.kind === 'colorbar') {
        const canvas = el.querySelector('#legend-colorbar-canvas');
        if (canvas && Number.isFinite(s.barHeight)) {
            canvas.style.height = `${s.barHeight}px`;
        }
        el.querySelectorAll('.legend-tick-label').forEach((lbl) => {
            lbl.style.fontFamily = s.tickFontFamily || '';
            lbl.style.fontSize = Number.isFinite(s.tickFontSize) ? `${s.tickFontSize}px` : '';
            lbl.style.color = s.tickColor || '';
        });
        applyBoxOrObjectEffect(el.querySelector('#legend-gradient-wrap') || el, s.effect, '#3b82f6');
        renderColorKeyCanvas();
    } else if (item.kind === 'shape') {
        const shapeBox = el.querySelector('.legend-shape-node');
        if (!shapeBox) return;
        if (item.shapeType === 'line') {
            shapeBox.style.background = s.borderColor || s.fillColor || '#ffffff';
            shapeBox.style.height = `${Math.max(1, s.borderWidth || 3)}px`;
            shapeBox.style.border = 'none';
            shapeBox.style.borderRadius = '0';
        } else {
            shapeBox.style.height = '100%';
            shapeBox.style.background = s.fillColor || 'rgba(59, 130, 246, 0.25)';
            shapeBox.style.border = `${s.borderWidth ?? 1.5}px solid ${s.borderColor || '#ffffff'}`;
            shapeBox.style.borderRadius = item.shapeType === 'circle'
                ? '50%'
                : `${s.borderRadius ?? 0}px`;
        }
        applyBoxOrObjectEffect(shapeBox, s.effect, s.fillColor || '#3b82f6');
    } else if (item.kind === 'image') {
        const imgEl = el.querySelector('.legend-custom-img');
        applyBoxOrObjectEffect(imgEl || el, s.effect, '#3b82f6');
    }
}

export function updateSelectedLegendStyle(patch = {}) {
    if (!selectedId) return;
    const item = elementsMap[selectedId];
    if (!item) return;

    item.style = { ...item.style, ...patch };
    applyElementVisualStyles(selectedId);
    scheduleHistorySnapshot();
    notifySelectionChange();
}

export function updateSelectedLegendEffect(effectPatch = {}) {
    if (!selectedId) return;
    const item = elementsMap[selectedId];
    if (!item) return;

    const currentEff = item.style?.effect || createDefaultEffectState(item.kind !== 'text');
    item.style = {
        ...item.style,
        effect: {
            ...currentEff,
            ...effectPatch
        }
    };
    applyElementVisualStyles(selectedId);
    scheduleHistorySnapshot();
    notifySelectionChange();
}

export function updateSelectedLegendText(newText) {
    if (!selectedId) return;
    const item = elementsMap[selectedId];
    if (!item || item.kind !== 'text' || item.isDefault) return;
    setElementContentText(selectedId, String(newText ?? ''));
    applyElementVisualStyles(selectedId);
    scheduleHistorySnapshot();
}

/* =========================================================================
   ADD & MOUNT CUSTOM ELEMENTS: TEXT, SHAPES, UPLOAD IMAGE
   ========================================================================= */

function mountCustomElementDom(item) {
    if (!canvasRoot || !item) return null;
    const existing = getElementDom(item.id);
    if (existing) existing.remove();

    const node = document.createElement('div');
    node.dataset.elementId = item.id;
    node.style.left = `${item.x}px`;
    node.style.top = `${item.y}px`;
    node.style.width = `${item.w}px`;
    node.style.height = `${item.h}px`;

    if (item.kind === 'text') {
        node.className = 'legend-item is-custom-element legend-sec-custom-text';
        const txt = item.text || 'Text';
        node.innerHTML = `
            <div class="legend-section-content" data-text="${escapeXml(txt)}">${escapeXml(txt)}</div>
            ${buildCanvaHandlesHTML('text')}
        `;
        bindInlineTextEdit(node, item.id);
    } else if (item.kind === 'shape') {
        node.className = 'legend-item is-custom-element legend-sec-custom-shape';
        node.innerHTML = `
            <div class="legend-shape-node"></div>
            ${buildCanvaHandlesHTML('shape')}
        `;
    } else if (item.kind === 'image') {
        node.className = 'legend-item is-custom-element legend-sec-custom-image';
        node.innerHTML = `
            <img class="legend-custom-img" src="${item.src}" alt="Custom legend graphic" draggable="false" />
            ${buildCanvaHandlesHTML('image')}
        `;
    }

    canvasRoot.appendChild(node);
    return node;
}

function getWorkspaceCenter() {
    const z = getCssZoomFactor();
    const bounds = getWorkspaceBounds(editMode);
    return {
        cx: Math.round((bounds.left + bounds.right) / 2),
        cy: Math.round(160 / z)
    };
}

export function addLegendText(initialText = 'Custom Text') {
    if (!canvasRoot) return;
    activateFreeLayoutIfNeeded();

    const id = `custom_text_${++customCounter}`;
    const { cx, cy } = getWorkspaceCenter();
    const elW = 160;
    const elH = 30;
    const x = Math.max(8, cx - Math.round(elW / 2));
    const y = cy;

    elementsMap[id] = {
        id,
        kind: 'text',
        isDefault: false,
        label: 'Text',
        text: initialText,
        deleted: false,
        x, y, w: elW, h: elH,
        style: {
            fontFamily: "'Roboto', -apple-system, sans-serif",
            fontSize: 16,
            color: '#ffffff',
            bold: true,
            italic: false,
            underline: false,
            align: 'center',
            opacity: 1,
            rotation: 0,
            effect: createDefaultEffectState(false)
        }
    };
    customOrder.push(id);
    layerOrder.push(id);

    mountCustomElementDom(elementsMap[id]);
    applyLayerZIndices();
    applyElementVisualStyles(id);
    selectLegendElement(id);
    commitHistorySnapshot();
}

export function addLegendShape(shapeType = 'rect') {
    if (!canvasRoot) return;
    activateFreeLayoutIfNeeded();

    const id = `custom_shape_${++customCounter}`;
    const { cx, cy } = getWorkspaceCenter();
    const elW = shapeType === 'line' ? 160 : (shapeType === 'circle' ? 56 : 130);
    const elH = shapeType === 'line' ? 14 : (shapeType === 'circle' ? 56 : 44);
    const x = Math.max(8, cx - Math.round(elW / 2));
    const y = cy;

    const shapeNames = { rect: 'Rectangle', circle: 'Circle', line: 'Line' };

    elementsMap[id] = {
        id,
        kind: 'shape',
        shapeType,
        isDefault: false,
        label: shapeNames[shapeType] || 'Shape',
        deleted: false,
        x, y, w: elW, h: elH,
        style: {
            fillColor: '#2563eb',
            borderColor: '#ffffff',
            borderWidth: shapeType === 'line' ? 3 : 1.5,
            borderRadius: 0,
            opacity: 0.9,
            rotation: 0,
            effect: createDefaultEffectState(true)
        }
    };
    customOrder.push(id);
    layerOrder.push(id);

    mountCustomElementDom(elementsMap[id]);
    applyLayerZIndices();
    applyElementVisualStyles(id);
    selectLegendElement(id);
    commitHistorySnapshot();
}

export function addLegendImage(dataUrl) {
    if (!canvasRoot || !dataUrl) return;
    activateFreeLayoutIfNeeded();

    const img = new Image();
    img.onload = () => {
        const id = `custom_img_${++customCounter}`;
        const { cx, cy } = getWorkspaceCenter();
        const elH = 72;
        const ratio = img.naturalWidth && img.naturalHeight ? (img.naturalWidth / img.naturalHeight) : 1;
        const elW = Math.max(36, Math.round(elH * ratio));
        const x = Math.max(8, cx - Math.round(elW / 2));
        const y = cy;

        elementsMap[id] = {
            id,
            kind: 'image',
            isDefault: false,
            label: 'Image',
            src: dataUrl,
            deleted: false,
            x, y, w: elW, h: elH,
            style: {
                opacity: 1,
                rotation: 0,
                effect: createDefaultEffectState(true)
            }
        };
        customOrder.push(id);
        layerOrder.push(id);

        mountCustomElementDom(elementsMap[id]);
        applyLayerZIndices();
        applyElementVisualStyles(id);
        selectLegendElement(id);
        commitHistorySnapshot();
    };
    img.src = dataUrl;
}

export function replaceSelectedLegendImage(dataUrl) {
    if (!selectedId || !dataUrl) return;
    const item = elementsMap[selectedId];
    if (!item || item.kind !== 'image') return;
    item.src = dataUrl;
    const imgEl = getElementDom(selectedId)?.querySelector('.legend-custom-img');
    if (imgEl) imgEl.src = dataUrl;
    commitHistorySnapshot();
}

/* =========================================================================
   DETACH TO INDEPENDENT FREE-FLOATING ELEMENTS
   ========================================================================= */

function activateFreeLayoutIfNeeded() {
    if (freeLayoutActive || !canvasRoot) return;

    const z = getCssZoomFactor();
    lastFreeWorkspace = getWorkspaceBounds(editMode);

    const rects = {};
    DEFAULT_ELEMENT_ORDER.forEach((id) => {
        const el = getElementDom(id);
        if (!el || elementsMap[id].deleted) return;
        const r = el.getBoundingClientRect();
        const extraW = elementsMap[id].kind === 'text' ? 6 : 0;
        rects[id] = {
            x: Math.round(r.left / z),
            y: Math.round(r.top / z),
            w: Math.round((r.width / z) + extraW),
            h: Math.round(r.height / z)
        };
    });

    freeLayoutActive = true;
    canvasRoot.classList.add('is-free-layout');

    DEFAULT_ELEMENT_ORDER.forEach((id) => {
        const el = getElementDom(id);
        const r = rects[id];
        if (!el) return;

        canvasRoot.appendChild(el);
        if (r) {
            elementsMap[id].x = r.x;
            elementsMap[id].y = r.y;
            elementsMap[id].w = r.w;
            elementsMap[id].h = r.h;

            el.style.left = `${r.x}px`;
            el.style.top = `${r.y}px`;
            el.style.width = `${r.w}px`;
            el.style.height = `${r.h}px`;
        }
    });

    applyLayerZIndices();
    requestAnimationFrame(() => renderColorKeyCanvas());
}

/* =========================================================================
   COLOR KEY & UNIT RESOLUTION
   ========================================================================= */

function byteForPhysicalValue(targetVal, scaling, minDefault = 0, maxDefault = 255) {
    if (scaling && scaling.mode === 'piecewise' && Array.isArray(scaling.val_points) && Array.isArray(scaling.byte_points)) {
        const vp = scaling.val_points.map(Number);
        const bp = scaling.byte_points.map(Number);
        if (targetVal <= vp[0]) return bp[0];
        if (targetVal >= vp[vp.length - 1]) return bp[bp.length - 1];
        for (let i = 0; i < vp.length - 1; i++) {
            if (targetVal >= vp[i] && targetVal <= vp[i + 1]) {
                const span = vp[i + 1] - vp[i];
                const t = span > 0 ? (targetVal - vp[i]) / span : 0;
                return bp[i] + t * (bp[i + 1] - bp[i]);
            }
        }
    }

    const minV = Number(scaling?.min_val ?? minDefault);
    const maxV = Number(scaling?.max_val ?? maxDefault);
    if (maxV === minV) return 0;
    return ((targetVal - minV) / (maxV - minV)) * 255.0;
}

function paletteEntryToCss(entry) {
    if (!entry) return 'rgba(0,0,0,0)';
    if (typeof entry === 'string') return entry === 'transparent' ? 'rgba(0,0,0,0)' : entry;
    return `rgba(${entry.r}, ${entry.g}, ${entry.b}, ${(entry.a ?? 255) / 255})`;
}

function getActiveColorKeySpec() {
    const isDark = (stateManager.currentTheme || 'dark') === 'dark';
    const isMetric = stateManager.currentUnits === 'metric';

    if (stateManager.activeMode === 'radar') {
        const productCode = (stateManager.activeRadarProduct || 'N0B').toUpperCase();
        const pal256 = getRadarPalette(productCode) || WXTOOLS_PALETTE_256;

        if (productCode === 'N0U' || productCode === 'N0G' || productCode === 'VEL' || productCode.includes('VEL')) {
            const ticks = isMetric
                ? [-180, -120, -60, 0, 60, 120, 180].map(v => ({ pos: ((v / 1.60934) + 142) / 283, label: `${v}` }))
                : [-120, -90, -60, -30, 0, 30, 60, 90, 120].map(v => ({ pos: (v + 142) / 283, label: `${v}` }));
            return { type: 'gradient', palette: pal256.slice(2), ticks };
        }
        if (productCode === 'N0C' || productCode === 'CC' || productCode === 'RHO') {
            const ticks = [0.2, 0.5, 0.7, 0.8, 0.9, 0.95, 1.0, 1.05].map(v => ({ pos: v / 1.05, label: v.toFixed(2) }));
            return { type: 'gradient', palette: pal256.slice(2), ticks };
        }
        if (productCode === 'DAA' || productCode === 'N1P' || productCode === 'OHA' || productCode === '1HR' || productCode === 'N3P' || productCode === 'DU3' || productCode === '3HR') {
            const maxIn = 10.0;
            const vals = [0.1, 0.5, 1, 2, 3, 4, 6, 8, 10];
            const ticks = vals.map(v => ({
                pos: v / maxIn,
                label: isMetric ? `${Math.round(v * 25.4)}` : `${v}`
            }));
            return { type: 'gradient', palette: pal256.slice(1), ticks };
        }
        if (productCode === 'DTA' || productCode === 'DSP' || productCode === 'NTP' || productCode === 'STA' || productCode === 'TOTAL') {
            const maxIn = 18.0;
            const vals = [0.1, 1, 2, 4, 6, 8, 12, 15, 18];
            const ticks = vals.map(v => ({
                pos: v / maxIn,
                label: isMetric ? `${Math.round(v * 25.4)}` : `${v}`
            }));
            return { type: 'gradient', palette: pal256.slice(1), ticks };
        }

        const minDbz = -10;
        const maxDbz = 80;
        const dbzTicks = [5, 15, 25, 35, 45, 55, 65, 75].map(dbz => ({
            pos: (dbz - minDbz) / (maxDbz - minDbz),
            label: `${dbz}`
        }));
        const startByte = Math.round(((minDbz + 30) / 125) * 254) + 1;
        const endByte = Math.round(((maxDbz + 30) / 125) * 254) + 1;
        return { type: 'gradient', palette: pal256.slice(startByte, endByte + 1), ticks: dbzTicks };
    }

    const paramConfig = stateManager.paramConfig || {};
    const manifest = stateManager.manifest || {};
    const paramId = (paramConfig.id || stateManager.activeParam || '2t').toLowerCase();
    const shaderType = (paramConfig.shader || stateManager.activeShader || '').toLowerCase();

    if (shaderType === 'preciptype' || paramId.includes('ptype')) {
        return {
            type: 'ptype',
            bands: [
                { label: 'Rain', palette: PRATE_PALETTE.slice(11, 220) },
                { label: 'Snow', palette: SNOW_PALETTE.slice(11, 220) },
                { label: 'Ice', palette: FRZR_PALETTE.slice(11, 220) },
                { label: 'Sleet', palette: SLEET_PALETTE.slice(11, 220) }
            ]
        };
    }

    if (['tcc', 'lcc', 'mcc', 'hcc'].includes(paramId)) {
        const isLightDefaultBasemap = !isDark &&
            (stateManager.activeBasemapPreset || 'default') === 'default';
        return {
            type: 'gradient',
            palette: isLightDefaultBasemap
                ? CLOUD_COVER_LIGHT_DEFAULT_PALETTE
                : CLOUD_COVER_OVERLAY_PALETTE,
            background: '#1b2a32',
            ticks: [0, 20, 40, 60, 80, 100].map((value) => ({
                pos: value / 100,
                label: `${value}%`
            }))
        };
    }

    const paletteFunc = isDark ? getDarkPalette : getLightPalette;
    const palette256 = paletteFunc(paramId, manifest);
    const scaling = manifest.scaling || paramConfig.scaling;
    const rawUnit = (manifest.unit || paramConfig.unit || '').trim();
    const normUnit = rawUnit.toLowerCase();

    if (paramId === 'theta_2pvu') {
        const minVal = Number(scaling?.min_val ?? 170);
        const maxVal = Number(scaling?.max_val ?? 550);
        const span = Math.max(1e-6, maxVal - minVal);
        const startByte = Math.max(0, Math.round(((270 - minVal) / span) * 255));
        const endByte = Math.min(255, Math.round(((390.6 - minVal) / span) * 255));
        const values = [270, 285, 300, 315, 330, 345, 360, 375, 390.6];
        return {
            type: 'gradient',
            palette: palette256.slice(startByte, endByte + 1),
            ticks: values.map((value) => ({
                pos: (value - 270) / 120.6,
                label: `${value}`
            }))
        };
    }

    const isTemp = !paramId.includes('anom') && !paramId.startsWith('tadv') && (rawUnit.includes('°') || normUnit === 'k' || normUnit === 'c' || normUnit === 'f' ||
        normUnit.includes('kelvin') || normUnit.includes('celsius') || normUnit.includes('fahrenheit') ||
        (paramId.startsWith('t') && !paramId.startsWith('tp')) || paramId === '2t' || paramId === 'd2m');

    if (isTemp) {
        const minK = Number(scaling?.min_val ?? manifest.min_val ?? manifest.temp_min_k ?? 216.4833);
        const maxK = Number(scaling?.max_val ?? manifest.max_val ?? manifest.temp_max_k ?? 327.5944);
        const toF = (v) => (v > 150 ? (v - 273.15) * 9 / 5 + 32 : (normUnit.includes('c') ? v * 9 / 5 + 32 : v));
        const minF = toF(minK);
        const maxF = toF(maxK);

        const dispMinF = Math.max(minF, -50);
        const dispMaxF = Math.min(maxF, 115);
        const startByte = Math.max(0, Math.round(((dispMinF - minF) / (maxF - minF)) * 255));
        const endByte = Math.min(255, Math.round(((dispMaxF - minF) / (maxF - minF)) * 255));

        const tickValsF = [-40, -20, 0, 20, 32, 50, 70, 90, 110].filter(v => v >= dispMinF && v <= dispMaxF);
        const ticks = tickValsF.map(f => {
            const pos = (f - dispMinF) / (dispMaxF - dispMinF);
            const val = isMetric ? Math.round((f - 32) * 5 / 9) : Math.round(f);
            return { pos, label: `${val}` };
        });

        return {
            type: 'gradient',
            palette: palette256.slice(startByte, endByte + 1),
            ticks
        };
    }

    let tickValues = [];
    if (paramId === 'prate') {
        tickValues = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0, 4.0];
    } else if (paramId === 'asnow_1h' || paramId === 'asnow_3h' || paramId === 'asnow1hr3') {
        tickValues = [0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8];
    } else if (paramId.startsWith('asnow') || paramId.includes('snow') || paramId.startsWith('kuchera') || paramId.startsWith('sdepth') || paramId === 'sf') {
        tickValues = [0.5, 2, 4, 6, 10, 15, 20, 30, 48];
    } else if (paramId.startsWith('fzra')) {
        tickValues = [0.1, 0.5, 1, 2, 4];
    } else if (paramId.startsWith('tp') || paramId.includes('precip')) {
        tickValues = [0.05, 0.25, 0.5, 1, 2, 4, 8, 12, 20];
    } else if (paramId === 'pwat' || paramId === 'tcwv') {
        tickValues = [0.25, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0];
    } else if (paramId === 'ivt') {
        tickValues = [20, 100, 200, 400, 600, 800, 1000, 1500, 2000, 2500];
    } else if (paramId === 'mt_1000_700' || paramId === 'mt_850_500') {
        tickValues = [100, 250, 500, 750, 1000, 1250, 1500, 1750];
    } else if (paramId === 'mt_850_700' || paramId === 'mt_700_500') {
        tickValues = [50, 150, 300, 450, 600, 750, 900, 1050];
    } else if (paramId === 'pva' || paramId.includes('vort') || paramId === 'vo' || paramId.startsWith('vo')) {
        tickValues = [2, 5, 10, 15, 20, 30, 45, 60];
    } else if (paramId.startsWith('tadv')) {
        tickValues = [-12, -8, -4, 0, 4, 8, 12];
    } else if (paramId.startsWith('qdiv')) {
        tickValues = [-12, -8, -4, 0, 4, 8, 12];
    } else if (paramId.startsWith('sepv')) {
        tickValues = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
    } else if (paramId.startsWith('omega') && !isDark) {
        tickValues = [-50, -30, -10, 0, 10, 30, 50];
    } else if (paramId === 'cape') {
        tickValues = [250, 500, 1000, 2000, 3000, 4500, 6000, 8000];
    } else if (paramId.includes('anom')) {
        if (paramId === 'z500_anom' || paramId === 'z700_anom' || paramId === 'z850_anom') {
            tickValues = [-360, -240, -120, 0, 120, 240, 360];
        } else if (paramId === 'z50_anom' || paramId === 'z100_anom') {
            tickValues = [-800, -600, -400, -200, 0, 200, 400, 600, 800];
        } else if (paramId === 'lr700_500_anom') {
            tickValues = [-8, -6, -4, -2, 0, 2, 4, 6, 8];
        } else {
            const minV = Number(scaling?.min_val ?? -100);
            const maxV = Number(scaling?.max_val ?? 100);
            const absMax = Math.max(Math.abs(minV), Math.abs(maxV));
            const rawStep = absMax / 4;
            const mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
            const norm = rawStep / mag;
            const niceStep = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
            const ticksOut = [];
            for (let v = niceStep; v < absMax * 0.98; v += niceStep) {
                const rounded = Math.round(v * 100) / 100;
                ticksOut.push(rounded);
            }
            tickValues = [
                ...ticksOut.slice().reverse().map(v => -v),
                0,
                ...ticksOut
            ].filter(v => v >= minV && v <= maxV);
        }
    } else if (paramId.startsWith('w') || paramId.includes('wind') || paramId.includes('gust')) {
        tickValues = paramId === 'w250' || paramId === 'w300'
            ? [25, 50, 75, 100, 125, 150, 175, 200]
            : [15, 30, 45, 60, 80, 100, 120];
    } else {
        const minV = Number(scaling?.min_val ?? 0);
        const maxV = Number(scaling?.max_val ?? 100);
        const step = (maxV - minV) / 5;
        tickValues = Array.from({ length: 6 }, (_, i) => Math.round((minV + i * step) * 10) / 10);
    }

    let startByte = 0;
    for (let i = 0; i < palette256.length; i++) {
        if (palette256[i] && palette256[i] !== 'transparent') {
            startByte = Math.max(0, i - 1);
            break;
        }
    }
    const endByte = 255;

    const formatTick = (v) => {
        if (isMetric && (normUnit === 'in' || normUnit.includes('inch'))) {
            return `${Math.round(v * 25.4)}`;
        }
        if (isMetric && normUnit === 'in/hr') {
            return `${(v * 25.4).toFixed(0)}`;
        }
        if (paramId.includes('anom') && (paramId.startsWith('t') || paramId === '2t_anom')) {
            return `${isMetric ? Math.round(v * (5 / 9)) : Math.round(v)}`;
        }
        if (paramId.startsWith('tadv')) {
            return `${isMetric ? Math.round(v) : Math.round(v * (9 / 5))}`;
        }
        if (paramId === 'lr700_500_anom') {
            return `${isMetric
                ? v.toFixed(1).replace(/\.0$/, '')
                : (v * 0.5486).toFixed(1).replace(/\.0$/, '')}`;
        }
        if (paramId.includes('z') && paramId.includes('anom')) {
            return `${isMetric ? Math.round(v) : Math.round(v * 3.28084)}`;
        }
        if (paramId.includes('w') && paramId.includes('anom')) {
            return `${isMetric ? Math.round(v * 1.852) : Math.round(v)}`;
        }
        return `${v}`;
    };

    const ticks = tickValues
        .map((val) => {
            const b = byteForPhysicalValue(val, scaling, 0, tickValues[tickValues.length - 1]);
            const pos = (b - startByte) / Math.max(1, endByte - startByte);
            return { pos, label: formatTick(val) };
        })
        .filter((t) => t.pos >= 0.02 && t.pos <= 0.98);

    return {
        type: 'gradient',
        palette: palette256.slice(startByte, endByte + 1),
        ticks
    };
}

function getColorRuns(palette) {
    const runs = [];
    for (let i = 0; i < palette.length; i++) {
        const c = palette[i];
        if (!c || c === 'transparent') continue;
        const css = paletteEntryToCss(c);
        if (runs.length > 0 && runs[runs.length - 1].css === css) {
            runs[runs.length - 1].count++;
        } else {
            runs.push({ css, count: 1 });
        }
    }
    return runs;
}

function renderColorKeyCanvas() {
    if (!canvasRoot || elementsMap.colorbar?.deleted) return;
    const cbEl = getElementDom('colorbar');
    if (!cbEl) return;

    const canvas = cbEl.querySelector('#legend-colorbar-canvas');
    const labelsRow = cbEl.querySelector('#legend-colorbar-labels');
    const ptypeWrap = cbEl.querySelector('#legend-ptype-wrap');
    const gradWrap = cbEl.querySelector('#legend-gradient-wrap');
    if (!canvas || !labelsRow || !ptypeWrap || !gradWrap) return;

    const cbStyle = elementsMap.colorbar?.style || {};
    const spec = getActiveColorKeySpec();

    if (spec.type === 'ptype') {
        gradWrap.style.display = 'none';
        ptypeWrap.style.display = 'flex';
        const barH = Number.isFinite(cbStyle.barHeight) ? cbStyle.barHeight : 10;
        ptypeWrap.innerHTML = spec.bands.map((band) => {
            const runs = getColorRuns(band.palette);
            const segs = runs.map((r) =>
                `<span style="flex: ${r.count} 1 0; height: 100%; background: ${r.css};"></span>`
            ).join('');
            return `
                <div class="legend-ptype-item">
                    <span class="legend-ptype-label">${band.label}</span>
                    <div class="legend-ptype-bar" style="display: flex; overflow: hidden; height: ${barH}px;">${segs}</div>
                </div>
            `;
        }).join('');
        return;
    }

    ptypeWrap.style.display = 'none';
    gradWrap.style.display = 'flex';

    const z = getCssZoomFactor();
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(canvas.clientWidth || (rect.width / z) || 300));
    const h = Math.max(6, Math.round(canvas.clientHeight || (rect.height / z) || cbStyle.barHeight || 13));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (spec.background) {
        ctx.fillStyle = spec.background;
        ctx.fillRect(0, 0, w, h);
    } else {
        ctx.clearRect(0, 0, w, h);
    }

    const runs = getColorRuns(spec.palette);
    const len = Math.max(1, runs.length);

    for (let i = 0; i < len; i++) {
        const x0 = Math.floor((i / len) * w);
        const x1 = Math.floor(((i + 1) / len) * w);
        ctx.fillStyle = runs[i].css;
        ctx.fillRect(x0, 0, x1 - x0, h);
    }

    const tickFont = cbStyle.tickFontFamily || "SFMono-Regular, Menlo, Monaco, Consolas, monospace";
    const tickSize = Number.isFinite(cbStyle.tickFontSize) ? cbStyle.tickFontSize : 10;
    const tickColorStyle = cbStyle.tickColor ? `color: ${cbStyle.tickColor};` : '';

    labelsRow.innerHTML = spec.ticks.map((t, i) => {
        const pct = ((i + 0.5) / spec.ticks.length) * 100;
        return `<span class="legend-tick-label" style="left: ${pct.toFixed(1)}%; font-family: ${tickFont}; font-size: ${tickSize}px; ${tickColorStyle}">${t.label}</span>`;
    }).join('');
}

/* =========================================================================
   TEXT / DATA SYNC
   ========================================================================= */

const RADAR_PRODUCT_TITLES = {
    N0B: 'Base Reflectivity',
    BR: 'Base Reflectivity',
    N0U: 'Base Velocity',
    N0G: 'Base Velocity',
    N0C: 'Correlation Coefficient',
    DAA: '1-Hour Precip',
    N3P: '3-Hour Precip',
    DTA: 'Storm Total Precip'
};

function getResolvedUnitLabel() {
    const isMetric = stateManager.currentUnits === 'metric';
    if (stateManager.activeMode === 'radar') {
        const prod = (stateManager.activeRadarProduct || 'N0B').toUpperCase();
        if (prod.includes('VEL') || prod === 'N0U' || prod === 'N0G') return isMetric ? 'km/h' : 'mph';
        if (prod === 'N0C' || prod === 'CC') return 'ρHV';
        if (['DAA', 'N1P', 'OHA', 'N3P', 'DU3', 'DTA', 'DSP', 'NTP', 'STA'].includes(prod)) return isMetric ? 'mm' : 'in';
        return 'dBZ';
    }

    const rawUnit = (stateManager.manifest?.unit || stateManager.paramConfig?.unit || '').trim();
    const norm = rawUnit.toLowerCase();
    const paramId = (stateManager.paramConfig?.id || stateManager.activeParam || '').toLowerCase();

    if (paramId === 'theta_2pvu') return 'K';
    if (paramId === 'lr700_500_anom') {
        return isMetric ? '°C/km' : '°F/kft';
    }
    if (paramId.startsWith('tadv')) {
        return isMetric ? '°C/hr' : '°F/hr';
    }
    if (paramId.includes('z') && paramId.includes('anom')) {
        return isMetric ? 'm' : 'ft';
    }
    if (paramId.includes('w') && paramId.includes('anom')) {
        return isMetric ? 'km/h' : 'kts';
    }
    if (rawUnit.includes('°') || norm === 'k' || norm === 'c' || norm === 'f' ||
        norm.includes('kelvin') || norm.includes('celsius') || norm.includes('fahrenheit') ||
        paramId === '2t' || paramId === 'd2m') {
        return isMetric ? '°C' : '°F';
    }
    if (norm === 'in' || norm.includes('inch')) return isMetric ? 'mm' : 'in';
    if (norm === 'in/hr') return isMetric ? 'mm/hr' : 'in/hr';
}

export function updateLegendOverlay() {
    if (!canvasRoot) return;

    const hideModes = stateManager.activeMode === 'satellite' || stateManager.activeMode === 'tropics';
    canvasRoot.style.display = hideModes ? 'none' : '';
    if (hideModes) return;

    const isRadar = stateManager.activeMode === 'radar';
    const modelText = document.querySelector('#btn-model-menu span')?.textContent?.trim() || (isRadar ? 'NEXRAD Composite' : 'ECMWF-IFS');
    const radarCode = (stateManager.activeRadarProduct || 'N0B').toUpperCase();
    const paramName = isRadar
        ? (RADAR_PRODUCT_TITLES[radarCode] || 'Base Reflectivity')
        : (stateManager.manifest?.name || stateManager.paramConfig?.name || document.querySelector('#btn-param-menu span')?.textContent?.trim() || '2m Temperature');
    const unitLabel = getResolvedUnitLabel();

    setElementContentText('header', unitLabel ? `${modelText} • ${paramName} (${unitLabel})` : `${modelText} • ${paramName}`);

    if (isRadar) {
        const radarRun = document.getElementById('current-run-label')?.textContent?.trim() || 'Live NEXRAD';
        setElementContentText('init', radarRun);
    } else {
        const runText = document.querySelector('#current-run-label')?.textContent?.trim() ||
                        document.querySelector('#btn-model-run span')?.textContent?.trim() || '--';
        setElementContentText('init', `Init: ${runText}`);
    }

    const stepText = document.getElementById('time-label')?.textContent?.trim() ||
                     document.getElementById('step-readout')?.textContent?.trim() || (isRadar ? 'LIVE' : 'F000');
    setElementContentText('fhr', stepText);

    const validText = document.getElementById('app-clock')?.textContent?.trim() ||
                      document.getElementById('header-valid-time')?.textContent?.trim() || '--';
    setElementContentText('valid', `Valid: ${validText}`);

    ['bg', 'header', 'init', 'fhr', 'valid', ...customOrder].forEach((id) => {
        applyElementVisualStyles(id);
    });
    requestAnimationFrame(() => renderColorKeyCanvas());
}

/* =========================================================================
   LAYER ORDERING (Bring to front / forward / backward / back) & MENU
   ========================================================================= */

function syncLayerOrderIntegrity() {
    const allValid = [...DEFAULT_ELEMENT_ORDER, ...customOrder].filter((id) => elementsMap[id]);
    const validSet = new Set(allValid);
    layerOrder = layerOrder.filter((id) => validSet.has(id));
    allValid.forEach((id) => {
        if (!layerOrder.includes(id)) layerOrder.push(id);
    });
}

function applyLayerZIndices() {
    if (!freeLayoutActive || !canvasRoot) return;
    syncLayerOrderIntegrity();
    layerOrder.forEach((id, idx) => {
        const el = getElementDom(id);
        if (el) el.style.zIndex = String(idx + 1);
    });
}

function getVisibleLayerOrder() {
    syncLayerOrderIntegrity();
    return layerOrder.filter((id) => elementsMap[id] && !elementsMap[id].deleted);
}

function reorderLegendElement(id, action) {
    if (!id || !elementsMap[id] || elementsMap[id].deleted) return;
    activateFreeLayoutIfNeeded();
    syncLayerOrderIntegrity();

    const visible = getVisibleLayerOrder();
    const visIdx = visible.indexOf(id);
    if (visIdx === -1) return;

    if (action === 'front') {
        if (visIdx === visible.length - 1) return;
        layerOrder = layerOrder.filter((lid) => lid !== id);
        layerOrder.push(id);
    } else if (action === 'back') {
        if (visIdx === 0) return;
        layerOrder = layerOrder.filter((lid) => lid !== id);
        layerOrder.unshift(id);
    } else if (action === 'forward') {
        if (visIdx >= visible.length - 1) return;
        const swapId = visible[visIdx + 1];
        const a = layerOrder.indexOf(id);
        const b = layerOrder.indexOf(swapId);
        layerOrder[a] = swapId;
        layerOrder[b] = id;
    } else if (action === 'backward') {
        if (visIdx <= 0) return;
        const swapId = visible[visIdx - 1];
        const a = layerOrder.indexOf(id);
        const b = layerOrder.indexOf(swapId);
        layerOrder[a] = swapId;
        layerOrder[b] = id;
    }

    applyLayerZIndices();
    commitHistorySnapshot();
}

function hideLayerContextMenu() {
    const menu = document.getElementById('legend-context-menu');
    if (menu) menu.style.display = 'none';
}

function showLayerContextMenu(clientX, clientY, targetId) {
    if (!editMode || !targetId) return;
    selectLegendElement(targetId);

    let menu = document.getElementById('legend-context-menu');
    if (!menu) {
        menu = document.createElement('div');
        menu.id = 'legend-context-menu';
        menu.className = 'legend-context-menu';
        menu.innerHTML = `
            <button type="button" class="legend-ctx-item" data-layer-action="front">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 10V3m0 0l-3 3m3-3l3 3"/>
                    <path d="M3 13l9 4 9-4-9-4-9 4z"/>
                    <path d="M3 17l9 4 9-4"/>
                </svg>
                <span>Bring to front</span>
            </button>
            <button type="button" class="legend-ctx-item" data-layer-action="forward">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 12V4m0 0l-3 3m3-3l3 3"/>
                    <path d="M3 15l9 4 9-4-9-4-9 4z"/>
                </svg>
                <span>Bring forward</span>
            </button>
            <button type="button" class="legend-ctx-item" data-layer-action="backward">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 12v8m0 0l-3-3m3 3l3-3"/>
                    <path d="M3 9l9-4 9 4-9 4-9-4z"/>
                </svg>
                <span>Send backward</span>
            </button>
            <button type="button" class="legend-ctx-item" data-layer-action="back">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 14v7m0 0l-3-3m3 3l3-3"/>
                    <path d="M3 7l9-4 9 4-9 4-9-4z"/>
                    <path d="M3 11l9 4 9-4"/>
                </svg>
                <span>Send to back</span>
            </button>
        `;
        document.body.appendChild(menu);

        menu.addEventListener('pointerdown', (e) => e.stopPropagation());
        menu.querySelectorAll('.legend-ctx-item').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = btn.dataset.layerAction;
                const activeTarget = menu.dataset.targetId || selectedId;
                hideLayerContextMenu();
                if (activeTarget && action) {
                    reorderLegendElement(activeTarget, action);
                }
            });
        });
    }

    menu.dataset.targetId = targetId;

    const visible = getVisibleLayerOrder();
    const idx = visible.indexOf(targetId);
    const isTop = idx === visible.length - 1;
    const isBottom = idx === 0;

    menu.querySelector('[data-layer-action="front"]').disabled = isTop;
    menu.querySelector('[data-layer-action="forward"]').disabled = isTop;
    menu.querySelector('[data-layer-action="backward"]').disabled = isBottom;
    menu.querySelector('[data-layer-action="back"]').disabled = isBottom;

    menu.style.display = 'flex';
    const z = getCssZoomFactor();
    const cssX = clientX / z;
    const cssY = clientY / z;
    const menuW = menu.offsetWidth || 185;
    const menuH = menu.offsetHeight || 165;
    const clampedX = Math.max(8, Math.min((window.innerWidth / z) - menuW - 8, cssX));
    const clampedY = Math.max(8, Math.min((window.innerHeight / z) - menuH - 8, cssY));

    menu.style.left = `${Math.round(clampedX)}px`;
    menu.style.top = `${Math.round(clampedY)}px`;
}

/* =========================================================================
   SMART ALIGNMENT & SNAPPING GUIDES (Dotted lines + 6px magnetic snap)
   ========================================================================= */

function clearSnapGuides() {
    if (snapGuideLayer) snapGuideLayer.innerHTML = '';
}

function renderSnapGuides(vLines = [], hLines = []) {
    if (!snapGuideLayer) return;
    let html = '';
    vLines.forEach((line) => {
        html += `<div class="legend-snap-line is-v" style="left: ${line.pos}px; top: ${line.start}px; height: ${Math.max(10, line.end - line.start)}px;"></div>`;
    });
    hLines.forEach((line) => {
        html += `<div class="legend-snap-line is-h" style="top: ${line.pos}px; left: ${line.start}px; width: ${Math.max(10, line.end - line.start)}px;"></div>`;
    });
    snapGuideLayer.innerHTML = html;
}

function collectSnapTargets(excludeIds = new Set()) {
    const z = getCssZoomFactor();
    const bounds = getWorkspaceBounds(editMode);
    const topLimit = window.innerWidth >= 1024 ? 50 : 96;
    const bottomLimit = (window.innerHeight / z) - 46;

    const xTargets = [
        { val: bounds.left, start: topLimit, end: bottomLimit },
        { val: (bounds.left + bounds.right) / 2, start: topLimit, end: bottomLimit },
        { val: bounds.right, start: topLimit, end: bottomLimit }
    ];
    const yTargets = [
        { val: topLimit, start: bounds.left, end: bounds.right },
        { val: (topLimit + bottomLimit) / 2, start: bounds.left, end: bounds.right },
        { val: bottomLimit, start: bounds.left, end: bounds.right }
    ];

    const allIds = [...DEFAULT_ELEMENT_ORDER, ...customOrder];
    allIds.forEach((oid) => {
        if (excludeIds.has(oid)) return;
        const o = elementsMap[oid];
        if (!o || o.deleted || !Number.isFinite(o.x)) return;

        xTargets.push(
            { val: o.x, top: o.y, bottom: o.y + o.h },
            { val: o.x + o.w / 2, top: o.y, bottom: o.y + o.h },
            { val: o.x + o.w, top: o.y, bottom: o.y + o.h }
        );
        yTargets.push(
            { val: o.y, left: o.x, right: o.x + o.w },
            { val: o.y + o.h / 2, left: o.x, right: o.x + o.w },
            { val: o.y + o.h, left: o.x, right: o.x + o.w }
        );
    });

    return { xTargets, yTargets };
}

function applySmartMoveSnap(id, candX, candY, w, h, excludeIds) {
    const SNAP_TOL = 6;
    const { xTargets, yTargets } = collectSnapTargets(excludeIds);

    const candXs = [
        { pos: candX, offset: 0 },
        { pos: candX + w / 2, offset: w / 2 },
        { pos: candX + w, offset: w }
    ];
    const candYs = [
        { pos: candY, offset: 0 },
        { pos: candY + h / 2, offset: h / 2 },
        { pos: candY + h, offset: h }
    ];

    let bestX = null;
    let bestDx = SNAP_TOL + 1;
    candXs.forEach((cx) => {
        xTargets.forEach((t) => {
            const d = Math.abs(cx.pos - t.val);
            if (d < bestDx) {
                bestDx = d;
                bestX = { snappedLeft: t.val - cx.offset, target: t };
            }
        });
    });

    let bestY = null;
    let bestDy = SNAP_TOL + 1;
    candYs.forEach((cy) => {
        yTargets.forEach((t) => {
            const d = Math.abs(cy.pos - t.val);
            if (d < bestDy) {
                bestDy = d;
                bestY = { snappedTop: t.val - cy.offset, target: t };
            }
        });
    });

    const finalX = bestX ? Math.round(bestX.snappedLeft) : Math.round(candX);
    const finalY = bestY ? Math.round(bestY.snappedTop) : Math.round(candY);

    const vLines = [];
    const hLines = [];
    if (bestX) {
        const t = bestX.target;
        const start = t.start !== undefined ? t.start : Math.min(finalY, t.top) - 10;
        const end = t.end !== undefined ? t.end : Math.max(finalY + h, t.bottom) + 10;
        vLines.push({ pos: Math.round(t.val), start: Math.round(start), end: Math.round(end) });
    }
    if (bestY) {
        const t = bestY.target;
        const start = t.start !== undefined ? t.start : Math.min(finalX, t.left) - 10;
        const end = t.end !== undefined ? t.end : Math.max(finalX + w, t.right) + 10;
        hLines.push({ pos: Math.round(t.val), start: Math.round(start), end: Math.round(end) });
    }

    renderSnapGuides(vLines, hLines);
    return { x: finalX, y: finalY };
}

/* =========================================================================
   SELECTION, RESIZE, ROTATE, BADGE & KEYBOARD ISOLATION
   ========================================================================= */

function updateCanvaBadge(text, targetEl) {
    let badge = document.getElementById('legend-canva-badge');
    if (!badge) {
        badge = document.createElement('div');
        badge.id = 'legend-canva-badge';
        badge.className = 'legend-canva-badge';
        document.body.appendChild(badge);
    }

    if (!text || !targetEl) {
        badge.style.display = 'none';
        return;
    }

    const r = targetEl.getBoundingClientRect();
    const z = getCssZoomFactor();
    badge.textContent = text;
    badge.style.display = 'block';
    badge.style.left = `${Math.round((r.left + r.width / 2) / z)}px`;
    badge.style.top = `${Math.round((r.bottom / z) + 16)}px`;
}

function captureBgChildrenSnapshot() {
    const bg = elementsMap.bg;
    if (!bg || bg.deleted) return [];

    const children = [];
    const allIds = [...DEFAULT_ELEMENT_ORDER, ...customOrder];
    allIds.forEach((cid) => {
        if (cid === 'bg') return;
        const c = elementsMap[cid];
        const cEl = getElementDom(cid);
        if (!c || c.deleted || !cEl || !Number.isFinite(c.x)) return;

        const cx = c.x + c.w / 2;
        const cy = c.y + c.h / 2;
        if (cx >= bg.x - 4 && cx <= bg.x + bg.w + 4 && cy >= bg.y - 4 && cy <= bg.y + bg.h + 4) {
            children.push({
                id: cid,
                el: cEl,
                kind: c.kind,
                origX: c.x,
                origY: c.y,
                origW: c.w,
                origH: c.h
            });
        }
    });
    return children;
}

function bindInlineTextEdit(node, id) {
    node.addEventListener('dblclick', (e) => {
        if (!editMode) return;
        e.stopPropagation();
        const contentEl = node.querySelector('.legend-section-content');
        if (!contentEl) return;

        const currentText = elementsMap[id]?.text || contentEl.dataset.text || contentEl.textContent || '';
        contentEl.textContent = currentText;
        contentEl.contentEditable = 'true';
        contentEl.focus();

        const range = document.createRange();
        range.selectNodeContents(contentEl);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);

        const finishEdit = () => {
            contentEl.contentEditable = 'false';
            elementsMap[id].text = contentEl.textContent || '';
            applyElementVisualStyles(id);
            commitHistorySnapshot();
        };

        contentEl.addEventListener('blur', finishEdit, { once: true });
        contentEl.addEventListener('keydown', (ke) => {
            ke.stopPropagation();
            if (ke.key === 'Enter') {
                ke.preventDefault();
                contentEl.blur();
            }
        });
    });
}

function pasteClipboardItem() {
    if (!canvasRoot || !clipboardItem) return;
    activateFreeLayoutIfNeeded();

    const src = JSON.parse(JSON.stringify(clipboardItem));
    if (src.kind === 'colorbar') return; // Colorbar uses unique canvas ID

    pasteCascade++;
    const shift = 14 * pasteCascade;
    const z = getCssZoomFactor();
    const maxX = Math.max(0, (window.innerWidth / z) - (src.w || 100));
    const maxY = Math.max(0, (window.innerHeight / z) - (src.h || 30));

    const newX = Math.round(Math.max(0, Math.min(maxX, (src.x ?? 80) + shift)));
    const newY = Math.round(Math.max(0, Math.min(maxY, (src.y ?? 80) + shift)));

    let newKind = src.kind;
    let newShapeType = src.shapeType;
    let newStyle = src.style || {};

    // Pasting Background clones it as an independent Rectangle shape with exact fill/border/effects
    if (src.kind === 'box') {
        newKind = 'shape';
        newShapeType = 'rect';
        const isLight = document.body.classList.contains('light-mode');
        newStyle = {
            fillColor: newStyle.bgColor || (isLight ? '#ffffff' : '#131722'),
            borderColor: newStyle.borderColor || (isLight ? '#cbd5e1' : '#334155'),
            borderWidth: newStyle.borderWidth ?? 1,
            borderRadius: 0,
            opacity: newStyle.bgOpacity ?? 0.92,
            rotation: newStyle.rotation || 0,
            effect: newStyle.effect || createDefaultEffectState(true)
        };
    } else if (src.kind === 'text') {
        newStyle = {
            ...newStyle,
            color: newStyle.color || getEffectiveTextColor(src.id, newStyle)
        };
    }

    const prefix = newKind === 'text' ? 'custom_text' : (newKind === 'image' ? 'custom_img' : 'custom_shape');
    const newId = `${prefix}_${++customCounter}`;

    const newItem = {
        id: newId,
        kind: newKind,
        shapeType: newShapeType,
        isDefault: false,
        userTouched: true,
        label: newKind === 'text' ? 'Text' : (newKind === 'image' ? 'Image' : (src.label || 'Rectangle')),
        text: src.text,
        src: src.src,
        deleted: false,
        x: newX,
        y: newY,
        w: src.w || 140,
        h: src.h || 34,
        style: newStyle
    };

    elementsMap[newId] = newItem;
    customOrder.push(newId);
    layerOrder.push(newId);

    mountCustomElementDom(newItem);
    applyLayerZIndices();
    applyElementVisualStyles(newId);
    selectLegendElement(newId);
    commitHistorySnapshot();
}

function attachDragAndResizeHandlers() {
    let interaction = null;

    const onPointerMove = (e) => {
        if (!interaction) return;
        e.preventDefault();

        const z = getCssZoomFactor();

        if (interaction.kind === 'move' && !interaction.detached) {
            if (Math.hypot(e.clientX - interaction.startX, e.clientY - interaction.startY) < 3) {
                return;
            }
            activateFreeLayoutIfNeeded();
            const item = elementsMap[interaction.id];
            interaction.origX = item.x;
            interaction.origY = item.y;
            interaction.origW = item.w;
            interaction.origH = item.h;
            interaction.origFontSize = item.style?.fontSize || 13;
            if (interaction.id === 'bg') {
                interaction.bgChildren = captureBgChildrenSnapshot();
            }
            interaction.detached = true;
        }

        const currentCssX = e.clientX / z;
        const currentCssY = e.clientY / z;
        const dx = (e.clientX - interaction.startX) / z;
        const dy = (e.clientY - interaction.startY) / z;

        // 🌟 1. MARQUEE SELECTION DRAG
        if (interaction.kind === 'marquee') {
            const x1 = Math.min(interaction.startCssX, currentCssX);
            const y1 = Math.min(interaction.startCssY, currentCssY);
            const x2 = Math.max(interaction.startCssX, currentCssX);
            const y2 = Math.max(interaction.startCssY, currentCssY);

            if (marqueeEl) {
                marqueeEl.style.display = 'block';
                marqueeEl.style.left = `${Math.round(x1)}px`;
                marqueeEl.style.top = `${Math.round(y1)}px`;
                marqueeEl.style.width = `${Math.round(x2 - x1)}px`;
                marqueeEl.style.height = `${Math.round(y2 - y1)}px`;
            }

            // Detect all items intersecting the marquee box
            const activeIds = [...DEFAULT_ELEMENT_ORDER, ...customOrder];
            activeIds.forEach((id) => {
                const el = getElementDom(id);
                const item = elementsMap[id];
                if (!el || !item || item.deleted) return;

                let ix, iy, iw, ih;
                if (freeLayoutActive && Number.isFinite(item.x)) {
                    ix = item.x; iy = item.y; iw = item.w; ih = item.h;
                } else {
                    const r = el.getBoundingClientRect();
                    ix = r.left / z; iy = r.top / z; iw = r.width / z; ih = r.height / z;
                }

                const overlapX = Math.max(0, Math.min(ix + iw, x2) - Math.max(ix, x1));
                const overlapY = Math.max(0, Math.min(iy + ih, y2) - Math.max(iy, y1));
                let hit = overlapX > 0 && overlapY > 0;

                // Don't accidentally include the full-width Background Bar unless dragging across most of it
                if (hit && id === 'bg') {
                    hit = overlapX >= iw * 0.65;
                }

                if (hit) {
                    selectedIds.add(id);
                } else if (!interaction.initialSelectedIds?.has(id)) {
                    selectedIds.delete(id);
                }
            });

            selectedId = selectedIds.size === 1 ? Array.from(selectedIds)[0] : (selectedIds.size > 1 ? '__group__' : null);
            updateSelectionClasses();
            return;
        }

        // 🌟 2. MULTI-SELECTION GROUP RESIZE / SCALE
        if (interaction.kind === 'group-resize') {
            interaction.didMutate = true;
            const { origGBox, itemsSnap, dir } = interaction;
            let gw = origGBox.w, gh = origGBox.h;
            let gx = origGBox.x, gy = origGBox.y;

            if (dir.includes('e')) gw = Math.max(40, origGBox.w + dx);
            if (dir.includes('s')) gh = Math.max(30, origGBox.h + dy);
            if (dir.includes('w')) {
                const nextW = Math.max(40, origGBox.w - dx);
                gx += (origGBox.w - nextW);
                gw = nextW;
            }
            if (dir.includes('n')) {
                const nextH = Math.max(30, origGBox.h - dy);
                gy += (origGBox.h - nextH);
                gh = nextH;
            }

            const scaleX = gw / Math.max(1, origGBox.w);
            const scaleY = gh / Math.max(1, origGBox.h);

            itemsSnap.forEach((snap) => {
                const item = elementsMap[snap.id];
                const el = getElementDom(snap.id);
                if (!item || !el) return;

                item.userTouched = true;
                item.x = Math.round(gx + (snap.x - origGBox.x) * scaleX);
                item.y = Math.round(gy + (snap.y - origGBox.y) * scaleY);
                item.w = Math.max(20, Math.round(snap.w * scaleX));
                item.h = Math.max(12, Math.round(snap.h * scaleY));

                if (item.kind === 'text') {
                    item.style.fontSize = Math.max(8, Math.min(96, Math.round((snap.fontSize || 13) * scaleX)));
                    applyElementVisualStyles(snap.id);
                }

                el.style.left = `${item.x}px`;
                el.style.top = `${item.y}px`;
                el.style.width = `${item.w}px`;
                el.style.height = `${item.h}px`;

                if (snap.id === 'colorbar') renderColorKeyCanvas();
            });

            updateSelectionClasses();
            updateCanvaBadge(`W: ${Math.round(gw)}  H: ${Math.round(gh)}`, groupBoxEl);
            return;
        }

        const id = interaction.id;
        const el = interaction.el;
        const item = elementsMap[id];

        if (interaction.kind === 'move') {
            interaction.didMutate = true;
            const viewW = window.innerWidth / z;
            const viewH = window.innerHeight / z;
            const maxX = Math.max(0, viewW - interaction.origW);
            const maxY = Math.max(0, viewH - interaction.origH);

            let candX = Math.max(0, Math.min(maxX, interaction.origX + dx));
            let candY = Math.max(0, Math.min(maxY, interaction.origY + dy));

            if (!e.altKey) {
                const exclude = new Set([id]);
                (interaction.bgChildren || []).forEach((ch) => exclude.add(ch.id));
                const snapped = applySmartMoveSnap(id, candX, candY, interaction.origW, interaction.origH, exclude);
                candX = Math.max(0, Math.min(maxX, snapped.x));
                candY = Math.max(0, Math.min(maxY, snapped.y));
            } else {
                clearSnapGuides();
            }

            item.userTouched = true;
            item.x = Math.round(candX);
            item.y = Math.round(candY);
            el.style.left = `${item.x}px`;
            el.style.top = `${item.y}px`;

            const actualDx = item.x - interaction.origX;
            const actualDy = item.y - interaction.origY;

            // Move all highlighted elements together!
            if (interaction.groupItems?.length > 1) {
                interaction.groupItems.forEach((snap) => {
                    if (snap.id === id) return;
                    const c = elementsMap[snap.id];
                    const cEl = getElementDom(snap.id);
                    if (!c || !cEl) return;
                    c.userTouched = true;
                    c.x = Math.round(snap.origX + actualDx);
                    c.y = Math.round(snap.origY + actualDy);
                    cEl.style.left = `${c.x}px`;
                    cEl.style.top = `${c.y}px`;
                });
            } else if (id === 'bg' && interaction.bgChildren?.length) {
                interaction.bgChildren.forEach((child) => {
                    const c = elementsMap[child.id];
                    c.userTouched = true;
                    c.x = Math.round(child.origX + actualDx);
                    c.y = Math.round(child.origY + actualDy);
                    child.el.style.left = `${c.x}px`;
                    child.el.style.top = `${c.y}px`;
                });
            }

            updateSelectionClasses();
            updateCanvaBadge(`X: ${item.x}  Y: ${item.y}`, el);

        } else if (interaction.kind === 'rotate') {
            interaction.didMutate = true;
            const r = el.getBoundingClientRect();
            const centerX = r.left + r.width / 2;
            const centerY = r.top + r.height / 2;
            const angleRad = Math.atan2(e.clientY - centerY, e.clientX - centerX);
            let angleDeg = Math.round((angleRad * (180 / Math.PI)) - 90);

            angleDeg = ((angleDeg % 360) + 360) % 360;
            if (angleDeg > 180) angleDeg -= 360;

            if (e.shiftKey) {
                angleDeg = Math.round(angleDeg / 22.5) * 22.5;
                if (angleDeg > 180) angleDeg -= 360;
                if (angleDeg <= -180) angleDeg = 180;
            } else {
                if (Math.abs(angleDeg) <= 3) angleDeg = 0;
                else if (Math.abs(angleDeg - 90) <= 3) angleDeg = 90;
                else if (Math.abs(angleDeg + 90) <= 3) angleDeg = -90;
                else if (Math.abs(Math.abs(angleDeg) - 180) <= 3) angleDeg = 180;
            }

            item.style.rotation = angleDeg;
            el.style.transform = angleDeg !== 0 ? `rotate(${angleDeg}deg)` : '';
            updateCanvaBadge(`${angleDeg}°`, el);
            notifySelectionChange();

        } else if (interaction.kind === 'resize') {
            interaction.didMutate = true;
            const isText = item.kind === 'text';
            const isCorner = ['nw', 'ne', 'se', 'sw'].includes(interaction.dir);

            let { origX: x, origY: y, origW: w, origH: h, origFontSize } = interaction;
            const dir = interaction.dir;

            if (isText && isCorner) {
                let scale = 1;
                if (dir === 'se') {
                    scale = Math.max(0.3, Math.max((w + dx) / w, (h + dy) / h));
                } else if (dir === 'sw') {
                    scale = Math.max(0.3, Math.max((w - dx) / w, (h + dy) / h));
                    x += (w - w * scale);
                } else if (dir === 'ne') {
                    scale = Math.max(0.3, Math.max((w + dx) / w, (h - dy) / h));
                    y += (h - h * scale);
                } else if (dir === 'nw') {
                    scale = Math.max(0.3, Math.max((w - dx) / w, (h - dy) / h));
                    x += (w - w * scale);
                    y += (h - h * scale);
                }

                w = Math.round(w * scale);
                h = Math.round(h * scale);
                const nextFontSize = Math.max(8, Math.min(96, Math.round(origFontSize * scale)));
                item.style.fontSize = nextFontSize;
                applyElementVisualStyles(id);
                updateCanvaBadge(`${nextFontSize} px`, el);

            } else {
                const minW = id === 'colorbar' ? 120 : (id === 'bg' ? 160 : 20);
                const minH = id === 'colorbar' ? 24 : (id === 'bg' ? 32 : 12);

                if (e.shiftKey && item.shapeType !== 'line') {
                    const isSquareOrCircle = item.shapeType === 'circle' || Math.abs(origW - origH) <= 2;
                    const aspect = isSquareOrCircle ? 1 : (origW / Math.max(1, origH));
                    const minDimW = Math.max(minW, minH * aspect);
                    const minDimH = minDimW / aspect;

                    if (dir === 'e' || dir === 'w') {
                        const candW = dir === 'e' ? origW + dx : origW - dx;
                        w = Math.max(minDimW, candW);
                        h = w / aspect;
                        if (dir === 'w') x = origX + (origW - w);
                        y = origY + (origH - h) / 2;
                    } else if (dir === 'n' || dir === 's') {
                        const candH = dir === 's' ? origH + dy : origH - dy;
                        h = Math.max(minDimH, candH);
                        w = h * aspect;
                        if (dir === 'n') y = origY + (origH - h);
                        x = origX + (origW - w) / 2;
                    } else {
                        const candW = dir.includes('e') ? origW + dx : origW - dx;
                        const candH = dir.includes('s') ? origH + dy : origH - dy;
                        const scale = Math.max(minDimW / origW, minDimH / origH, Math.max(candW / origW, candH / (origW / aspect)));
                        w = origW * scale;
                        h = w / aspect;
                        if (dir.includes('w')) x = origX + (origW - w);
                        if (dir.includes('n')) y = origY + (origH - h);
                    }
                } else {
                    if (dir.includes('e')) w = Math.max(minW, w + dx);
                    if (dir.includes('s')) h = Math.max(minH, h + dy);
                    if (dir.includes('w')) {
                        const nextW = Math.max(minW, w - dx);
                        x += (w - nextW);
                        w = nextW;
                    }
                    if (dir.includes('n')) {
                        const nextH = Math.max(minH, h - dy);
                        y += (h - nextH);
                        h = nextH;
                    }
                }

                // Smart-snap resized edge to other elements
                if (!e.altKey) {
                    const exclude = new Set([id]);
                    (interaction.bgChildren || []).forEach((ch) => exclude.add(ch.id));
                    const { xTargets, yTargets } = collectSnapTargets(exclude);
                    const vLines = [];
                    const hLines = [];
                    if (dir.includes('e')) {
                        const hit = xTargets.find(t => Math.abs((x + w) - t.val) <= 6);
                        if (hit) { w = Math.max(minW, hit.val - x); vLines.push({ pos: Math.round(hit.val), start: Math.round(y - 8), end: Math.round(y + h + 8) }); }
                    }
                    if (dir.includes('s')) {
                        const hit = yTargets.find(t => Math.abs((y + h) - t.val) <= 6);
                        if (hit) { h = Math.max(minH, hit.val - y); hLines.push({ pos: Math.round(hit.val), start: Math.round(x - 8), end: Math.round(x + w + 8) }); }
                    }
                    renderSnapGuides(vLines, hLines);
                }

                updateCanvaBadge(`W: ${Math.round(w)}  H: ${Math.round(h)}`, el);
            }

            item.userTouched = true;
            item.x = Math.round(x);
            item.y = Math.round(y);
            item.w = Math.round(w);
            item.h = Math.round(h);

            el.style.left = `${item.x}px`;
            el.style.top = `${item.y}px`;
            el.style.width = `${item.w}px`;
            el.style.height = `${item.h}px`;

            if (id === 'bg' && interaction.bgChildren?.length) {
                const sx = item.w / Math.max(1, interaction.origW);
                const sy = item.h / Math.max(1, interaction.origH);
                let touchesColorbar = false;

                interaction.bgChildren.forEach((child) => {
                    const c = elementsMap[child.id];
                    c.userTouched = true;
                    const relX = child.origX - interaction.origX;
                    const relY = child.origY - interaction.origY;

                    c.x = Math.round(item.x + relX * sx);
                    c.y = Math.round(item.y + relY * sy);

                    const minCW = child.id === 'colorbar' ? 90 : 20;
                    const minCH = child.id === 'colorbar' ? 20 : 12;
                    c.w = Math.max(minCW, Math.round(child.origW * sx));
                    c.h = Math.max(minCH, Math.round(child.origH * sy));

                    child.el.style.left = `${c.x}px`;
                    child.el.style.top = `${c.y}px`;
                    child.el.style.width = `${c.w}px`;
                    child.el.style.height = `${c.h}px`;

                    if (child.id === 'colorbar') touchesColorbar = true;
                });

                if (touchesColorbar) renderColorKeyCanvas();
            } else if (id === 'colorbar') {
                renderColorKeyCanvas();
            }

            notifySelectionChange();
        }
    };

    const onPointerUp = () => {
        if (!interaction) return;
        const didMutate = interaction.didMutate;
        const wasMarquee = interaction.kind === 'marquee';
        interaction = null;

        if (marqueeEl) marqueeEl.style.display = 'none';
        clearSnapGuides();
        updateCanvaBadge(null);
        document.body.style.userSelect = '';

        if (wasMarquee) {
            notifySelectionChange();
        } else if (didMutate) {
            commitHistorySnapshot();
        }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    let longPressTimer = null;
    let lpStartX = 0;
    let lpStartY = 0;

    const cancelLongPress = () => {
        if (longPressTimer) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
    };

    window.addEventListener('pointerdown', (e) => {
        if (!e.target?.closest?.('#legend-context-menu')) {
            hideLayerContextMenu();
        }
    });

    canvasRoot.addEventListener('contextmenu', (e) => {
        if (!editMode) return;
        const itemEl = e.target.closest('.legend-item');
        if (!itemEl) return;
        e.preventDefault();
        e.stopPropagation();
        showLayerContextMenu(e.clientX, e.clientY, itemEl.dataset.elementId);
    });

    canvasRoot.addEventListener('pointerdown', (e) => {
        cancelLongPress();
        if (!editMode || e.pointerType !== 'touch') return;
        const itemEl = e.target.closest('.legend-item');
        if (!itemEl) return;
        lpStartX = e.clientX;
        lpStartY = e.clientY;
        const targetId = itemEl.dataset.elementId;
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            interaction = null;
            showLayerContextMenu(lpStartX, lpStartY, targetId);
        }, 450);
    });

    window.addEventListener('pointermove', (e) => {
        if (longPressTimer && Math.hypot(e.clientX - lpStartX, e.clientY - lpStartY) > 6) {
            cancelLongPress();
        }
    });
    window.addEventListener('pointerup', cancelLongPress);
    window.addEventListener('pointercancel', cancelLongPress);

    window.addEventListener('pointermove', (e) => {
        if (!canvasRoot) return;
        if (e.target?.closest?.('#basemap-editor-panel, #legend-editor-panel')) {
            canvasRoot.classList.remove('is-pencil-visible');
            return;
        }
        const z = getCssZoomFactor();
        const cssX = e.clientX / z;
        const cssY = e.clientY / z;
        const bounds = getWorkspaceBounds(editMode);
        const topLimit = window.innerWidth >= 1024 ? 50 : 96;
        const nearTopOfMap = cssY >= topLimit && cssY <= topLimit + 95 && cssX >= bounds.left && cssX <= bounds.right;
        const overLegendItem = Boolean(e.target?.closest?.('.legend-item, #btn-legend-edit-pencil'));
        canvasRoot.classList.toggle('is-pencil-visible', nearTopOfMap || overLegendItem);
    });

    document.addEventListener('mouseleave', () => {
        canvasRoot?.classList.remove('is-pencil-visible');
    });

    canvasRoot.addEventListener('pointerdown', (e) => {
        if (!editMode) return;
        if (e.target.closest('#btn-legend-edit-pencil, #legend-context-menu')) return;
        if (e.target.isContentEditable) return;

        // Group handle resize
        const groupHandle = e.target.closest('.legend-group-box .legend-canva-handle');
        if (groupHandle && selectedIds.size > 1) {
            e.stopPropagation();
            const gBox = getGroupBoundingBox(selectedIds);
            const itemsSnap = Array.from(selectedIds).map((id) => {
                const item = elementsMap[id];
                return {
                    id,
                    x: item.x,
                    y: item.y,
                    w: item.w,
                    h: item.h,
                    fontSize: item.style?.fontSize || 13
                };
            });
            document.body.style.userSelect = 'none';
            interaction = {
                kind: 'group-resize',
                dir: groupHandle.dataset.dir,
                origGBox: gBox,
                itemsSnap,
                startX: e.clientX,
                startY: e.clientY,
                didMutate: false
            };
            return;
        }

        // Drag anywhere inside the multi-selection group box -> moves all selected items
        const groupEl = e.target.closest('#legend-group-box');
        if (groupEl && selectedIds.size > 1) {
            e.stopPropagation();
            const anchorId = Array.from(selectedIds)[0];
            const anchorItem = elementsMap[anchorId];
            const groupSnaps = Array.from(selectedIds).map((sid) => ({
                id: sid,
                origX: elementsMap[sid].x,
                origY: elementsMap[sid].y
            }));
            document.body.style.userSelect = 'none';
            interaction = {
                kind: 'move',
                detached: freeLayoutActive,
                didMutate: false,
                id: anchorId,
                el: getElementDom(anchorId),
                groupItems: groupSnaps,
                startX: e.clientX,
                startY: e.clientY,
                origX: anchorItem.x,
                origY: anchorItem.y,
                origW: anchorItem.w,
                origH: anchorItem.h,
                bgChildren: null
            };
            return;
        }

        const rotHandle = e.target.closest('.legend-canva-rot-handle');
        if (rotHandle) {
            const itemEl = rotHandle.closest('.legend-item');
            if (!itemEl) return;
            e.stopPropagation();
            const id = itemEl.dataset.elementId;
            activateFreeLayoutIfNeeded();
            selectLegendElement(id);
            document.body.style.userSelect = 'none';
            interaction = {
                kind: 'rotate',
                detached: true,
                didMutate: false,
                id,
                el: itemEl,
                startX: e.clientX,
                startY: e.clientY
            };
            return;
        }

        const handleEl = e.target.closest('.legend-canva-handle');
        if (handleEl) {
            const itemEl = handleEl.closest('.legend-item');
            if (!itemEl) return;
            e.stopPropagation();
            const id = itemEl.dataset.elementId;
            activateFreeLayoutIfNeeded();
            selectLegendElement(id);
            document.body.style.userSelect = 'none';
            interaction = {
                kind: 'resize',
                detached: true,
                didMutate: false,
                id,
                el: itemEl,
                dir: handleEl.dataset.dir,
                startX: e.clientX,
                startY: e.clientY,
                origX: elementsMap[id].x,
                origY: elementsMap[id].y,
                origW: elementsMap[id].w,
                origH: elementsMap[id].h,
                origFontSize: elementsMap[id].style?.fontSize || 13,
                bgChildren: id === 'bg' ? captureBgChildrenSnapshot() : null
            };
            return;
        }

        const itemEl = e.target.closest('.legend-item');
        const clickedId = itemEl?.dataset?.elementId;
        const skipItemForMarquee = marqueeToolActive && (!clickedId || !selectedIds.has(clickedId));

        if (itemEl && !skipItemForMarquee) {
            e.stopPropagation();
            const id = clickedId;

            if (e.shiftKey) {
                selectLegendElement(id, true);
            } else if (!selectedIds.has(id)) {
                selectLegendElement(id, false);
            }

            document.body.style.userSelect = 'none';
            const groupSnaps = Array.from(selectedIds).map((sid) => ({
                id: sid,
                origX: elementsMap[sid].x,
                origY: elementsMap[sid].y
            }));

            interaction = {
                kind: 'move',
                detached: freeLayoutActive,
                didMutate: false,
                id,
                el: itemEl,
                groupItems: groupSnaps,
                startX: e.clientX,
                startY: e.clientY,
                origX: elementsMap[id].x,
                origY: elementsMap[id].y,
                origW: elementsMap[id].w,
                origH: elementsMap[id].h,
                bgChildren: (freeLayoutActive && id === 'bg') ? captureBgChildrenSnapshot() : null
            };
            return;
        }

        // 🌟 Clicked on empty space -> Start Marquee Drag Box!
        e.stopPropagation();
        const z = getCssZoomFactor();
        if (!e.shiftKey) {
            selectedIds.clear();
            selectedId = null;
            updateSelectionClasses();
            notifySelectionChange();
        }

        if (!marqueeEl) {
            marqueeEl = document.createElement('div');
            marqueeEl.id = 'legend-marquee-box';
            marqueeEl.className = 'legend-marquee-box';
            canvasRoot.appendChild(marqueeEl);
        }

        interaction = {
            kind: 'marquee',
            detached: true,
            startX: e.clientX,
            startY: e.clientY,
            startCssX: e.clientX / z,
            startCssY: e.clientY / z,
            initialSelectedIds: new Set(selectedIds)
        };
        document.body.style.userSelect = 'none';
    });

    // 🌟 CAPTURE-PHASE KEYBOARD GUARD & SHORTCUTS
    // Blocks map/timeline shortcuts whenever typing inside text boxes OR editor inputs!
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const ctxMenu = document.getElementById('legend-context-menu');
            if (ctxMenu && ctxMenu.style.display !== 'none') {
                hideLayerContextMenu();
                e.stopPropagation();
                return;
            }
        }
        const active = document.activeElement;
        const isInlineEditing = Boolean(active?.isContentEditable);
        const isEditorInput = Boolean(
            active &&
            active.closest('#legend-editor-panel, #basemap-editor-panel') &&
            ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)
        );

        if (isInlineEditing || isEditorInput) {
            if (e.key === 'Escape') {
                active.blur();
            }
            e.stopPropagation();
            return;
        }

        if (!editMode) return;

        const isMod = e.metaKey || e.ctrlKey;

        // Undo / Redo shortcuts
        if (isMod && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) redoLegend();
            else undoLegend();
            return;
        }
        if (isMod && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            e.stopPropagation();
            redoLegend();
            return;
        }

        // Copy (Cmd/Ctrl + C)
        if (isMod && e.key.toLowerCase() === 'c') {
            // Let user copy highlighted text normally if they selected text
            const selText = window.getSelection()?.toString();
            if (selText) return;
            if (!selectedId || !elementsMap[selectedId]) return;
            e.preventDefault();
            e.stopPropagation();
            clipboardItem = JSON.parse(JSON.stringify(elementsMap[selectedId]));
            pasteCascade = 0;
            return;
        }

        // Paste (Cmd/Ctrl + V)
        if (isMod && e.key.toLowerCase() === 'v') {
            if (!clipboardItem) return;
            e.preventDefault();
            e.stopPropagation();
            pasteClipboardItem();
            return;
        }

        // Duplicate (Cmd/Ctrl + D)
        if (isMod && e.key.toLowerCase() === 'd') {
            if (!selectedId || !elementsMap[selectedId]) return;
            e.preventDefault();
            e.stopPropagation();
            clipboardItem = JSON.parse(JSON.stringify(elementsMap[selectedId]));
            pasteCascade = 0;
            pasteClipboardItem();
            return;
        }

        if (!selectedId) return;

        // Delete selected element
        if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            e.stopPropagation();
            deleteSelectedLegendElement();
            return;
        }

        // Arrow-key nudge (1px, or 10px with Shift) without moving map/timeline
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            activateFreeLayoutIfNeeded();

            const item = elementsMap[selectedId];
            const el = getElementDom(selectedId);
            if (!item || !el) return;

            const step = e.shiftKey ? 10 : 1;
            const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
            const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);

            const bgChildren = selectedId === 'bg' ? captureBgChildrenSnapshot() : [];
            item.x = Math.round(item.x + dx);
            item.y = Math.round(item.y + dy);
            el.style.left = `${item.x}px`;
            el.style.top = `${item.y}px`;

            bgChildren.forEach((child) => {
                const c = elementsMap[child.id];
                c.x = Math.round(child.origX + dx);
                c.y = Math.round(child.origY + dy);
                child.el.style.left = `${c.x}px`;
                child.el.style.top = `${c.y}px`;
            });

            scheduleHistorySnapshot();
        }
    }, true);
}

/* =========================================================================
   CANVA-RULE HANDLES BUILDER (Workstation look)
   ========================================================================= */

function buildCanvaHandlesHTML(kind = 'text') {
    const isText = kind === 'text';
    const sidePills = isText ? ['w', 'e'] : ['n', 'e', 's', 'w'];

    return `
        <span class="legend-canva-handle handle-corner dir-nw" data-dir="nw"></span>
        <span class="legend-canva-handle handle-corner dir-ne" data-dir="ne"></span>
        <span class="legend-canva-handle handle-corner dir-se" data-dir="se"></span>
        <span class="legend-canva-handle handle-corner dir-sw" data-dir="sw"></span>

        ${sidePills.map((d) => `<span class="legend-canva-handle handle-pill dir-${d}" data-dir="${d}"></span>`).join('')}

        <div class="legend-canva-rot-stalk">
            <button type="button" class="legend-canva-rot-handle" title="Rotate" aria-label="Rotate">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M21.5 2v6h-6"></path>
                    <path d="M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path>
                </svg>
            </button>
        </div>
    `;
}

export function initLegendOverlay(map = null) {
    if (map) mapRef = map;
    if (canvasRoot) return;

    canvasRoot = document.createElement('div');
    canvasRoot.id = 'legend-canvas-root';
    canvasRoot.className = 'legend-canvas-root';
    canvasRoot.innerHTML = `
        <div id="legend-snap-guides" class="legend-snap-guides"></div>
        <div id="legend-dock-wrap" class="legend-dock-wrap">
            <div class="legend-item legend-bg-bar" data-element-id="bg">
                ${buildCanvaHandlesHTML('box')}
            </div>

            <div class="legend-meta-col">
                <div class="legend-item legend-sec-header" data-element-id="header">
                    <div class="legend-section-content" data-text="ECMWF-IFS • 2m Temperature (°F)">ECMWF-IFS • 2m Temperature (°F)</div>
                    ${buildCanvaHandlesHTML('text')}
                </div>
                <div class="legend-times-row">
                    <div class="legend-item legend-sec-time" data-element-id="init">
                        <div class="legend-section-content" data-text="Init: --">Init: --</div>
                        ${buildCanvaHandlesHTML('text')}
                    </div>
                    <div class="legend-item legend-sec-time legend-sec-fhr" data-element-id="fhr">
                        <div class="legend-section-content" data-text="F000">F000</div>
                        ${buildCanvaHandlesHTML('text')}
                    </div>
                    <div class="legend-item legend-sec-time" data-element-id="valid">
                        <div class="legend-section-content" data-text="Valid: --">Valid: --</div>
                        ${buildCanvaHandlesHTML('text')}
                    </div>
                </div>
            </div>

            <div class="legend-item legend-sec-colorbar" data-element-id="colorbar">
                <div id="legend-gradient-wrap" class="legend-gradient-wrap">
                    <canvas id="legend-colorbar-canvas" class="legend-colorbar-canvas"></canvas>
                    <div id="legend-colorbar-labels" class="legend-colorbar-labels"></div>
                </div>
                <div id="legend-ptype-wrap" class="legend-ptype-wrap" style="display: none;"></div>
                ${buildCanvaHandlesHTML('colorbar')}
            </div>

            <button
                id="btn-legend-edit-pencil"
                class="legend-edit-pencil-btn"
                type="button"
                title="Edit Legend"
                aria-label="Open Legend Editor"
            >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                </svg>
            </button>
        </div>
    `;

    document.body.appendChild(canvasRoot);
    dockWrap = document.getElementById('legend-dock-wrap');
    snapGuideLayer = document.getElementById('legend-snap-guides');

    ['header', 'init', 'fhr', 'valid'].forEach((id) => {
        const dom = getElementDom(id);
        if (dom) bindInlineTextEdit(dom, id);
    });

    const pencilBtn = document.getElementById('btn-legend-edit-pencil');
    if (pencilBtn) {
        pencilBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setLegendEditMode(!editMode);
        });
    }

    attachDragAndResizeHandlers();
    window.addEventListener('resize', () => {
        rescaleFreeLayoutToCurrentWorkspace();
        renderColorKeyCanvas();
    });
    updateLegendOverlay();
    initHistoryIfEmpty();
}

export function getLegendSnapshot() {
    if (!canvasRoot) return null;
    return cloneSnapshot();
}

export function loadLegendSnapshot(snapJson) {
    if (!snapJson || !canvasRoot || !dockWrap) return;
    applySnapshot(snapJson);
    if (!editMode) {
        selectedId = null;
        if (typeof selectedIds !== 'undefined' && selectedIds?.clear) {
            selectedIds.clear();
        }
        updateSelectionClasses();
    }
    historyStack = [cloneSnapshot()];
    historyIndex = 0;
    notifySelectionChange();
}

export function renderLegendToExportCanvas(expCtx, targetW, targetH) {
    if (!canvasRoot || canvasRoot.style.display === 'none') return;

    renderColorKeyCanvas();
    syncLayerOrderIntegrity();

    const rootRect = canvasRoot.getBoundingClientRect();
    const baseW = rootRect.width || targetW;
    const baseH = rootRect.height || targetH;
    const sx = targetW / baseW;
    const sy = targetH / baseH;

    const toExpRect = (r) => ({
        x: (r.left - rootRect.left) * sx,
        y: (r.top - rootRect.top) * sy,
        w: r.width * sx,
        h: r.height * sy
    });

    const applyShadowEff = (eff, fallbackCol) => {
        if (!eff || eff.type === 'none') return;
        const rad = ((eff.direction ?? -45) * Math.PI) / 180;
        const dist = ((eff.offset ?? 20) / 100) * 20 * sx;
        if (eff.type === 'drop') {
            expCtx.shadowColor = hexToRgba(eff.color || '#000000', (eff.transparency ?? 50) / 100);
            expCtx.shadowBlur = ((eff.blur ?? 10) / 100) * 18 * sx;
            expCtx.shadowOffsetX = Math.cos(rad) * dist;
            expCtx.shadowOffsetY = -Math.sin(rad) * dist;
        } else if (eff.type === 'glow' || eff.type === 'neon') {
            const t = Math.max(0, Math.min(1, (eff.intensity ?? 40) / 100));
            expCtx.shadowColor = hexToRgba(eff.color || fallbackCol, 0.45 + t * 0.5);
            expCtx.shadowBlur = (6 + t * 18) * sx;
            expCtx.shadowOffsetX = 0;
            expCtx.shadowOffsetY = 0;
        }
    };

    for (const id of layerOrder) {
        const item = elementsMap[id];
        const el = getElementDom(id);
        if (!item || item.deleted || !el || el.style.display === 'none') continue;

        const elRect = el.getBoundingClientRect();
        if (elRect.width <= 0 || elRect.height <= 0) continue;

        const s = item.style || {};
        const opacity = Number.isFinite(s.opacity) ? s.opacity : 1;
        if (opacity <= 0.001) continue;

        const rotDeg = Number.isFinite(s.rotation) ? s.rotation : 0;
        const box = (freeLayoutActive && Number.isFinite(item.x))
            ? { x: item.x * sx, y: item.y * sy, w: item.w * sx, h: item.h * sy }
            : toExpRect(elRect);

        expCtx.save();
        expCtx.globalAlpha = opacity;

        if (rotDeg !== 0) {
            const cx = box.x + box.w / 2;
            const cy = box.y + box.h / 2;
            expCtx.translate(cx, cy);
            expCtx.rotate((rotDeg * Math.PI) / 180);
            expCtx.translate(-cx, -cy);
        }

        if (item.kind === 'box') {
            const cs = getComputedStyle(el);
            applyShadowEff(s.effect, '#3b82f6');
            expCtx.fillStyle = cs.backgroundColor || 'rgba(19, 23, 34, 0.92)';
            expCtx.fillRect(box.x, box.y, box.w, box.h);
            expCtx.shadowColor = 'transparent';
            expCtx.shadowBlur = 0;

            const topW = parseFloat(cs.borderTopWidth) || 0;
            const botW = parseFloat(cs.borderBottomWidth) || 0;
            const leftW = parseFloat(cs.borderLeftWidth) || 0;
            const rightW = parseFloat(cs.borderRightWidth) || 0;
            if (topW > 0) {
                expCtx.fillStyle = cs.borderTopColor;
                expCtx.fillRect(box.x, box.y, box.w, topW * sy);
            }
            if (botW > 0) {
                expCtx.fillStyle = cs.borderBottomColor;
                expCtx.fillRect(box.x, box.y + box.h - botW * sy, box.w, botW * sy);
            }
            if (leftW > 0) {
                expCtx.fillStyle = cs.borderLeftColor;
                expCtx.fillRect(box.x, box.y, leftW * sx, box.h);
            }
            if (rightW > 0) {
                expCtx.fillStyle = cs.borderRightColor;
                expCtx.fillRect(box.x + box.w - rightW * sx, box.y, rightW * sx, box.h);
            }
        } else if (item.kind === 'text') {
            const contentEl = el.querySelector('.legend-section-content');
            if (contentEl) {
                const cs = getComputedStyle(contentEl);
                const cBox = toExpRect(contentEl.getBoundingClientRect());
                const eff = s.effect || {};
                const bgCol = cs.backgroundColor;
                if (bgCol && bgCol !== 'rgba(0, 0, 0, 0)' && bgCol !== 'transparent') {
                    const rad = (parseFloat(cs.borderTopLeftRadius) || 0) * sx;
                    expCtx.fillStyle = bgCol;
                    expCtx.beginPath();
                    expCtx.roundRect(cBox.x, cBox.y, cBox.w, cBox.h, rad);
                    expCtx.fill();
                }

                const textStr = item.text || contentEl.dataset.text || contentEl.textContent || '';
                const fSize = Math.max(8, (parseFloat(cs.fontSize) || 13) * sy);
                const padL = (parseFloat(cs.paddingLeft) || 0) * sx;
                const padR = (parseFloat(cs.paddingRight) || 0) * sx;
                const align = cs.textAlign === 'center' ? 'center' : (cs.textAlign === 'right' ? 'right' : 'left');
                const tx = align === 'center'
                    ? cBox.x + cBox.w / 2
                    : (align === 'right' ? cBox.x + cBox.w - padR : cBox.x + padL);
                const ty = cBox.y + cBox.h / 2;

                expCtx.font = `${cs.fontStyle || 'normal'} ${cs.fontWeight || '700'} ${fSize}px ${cs.fontFamily || "'Roboto', sans-serif"}`;
                expCtx.textAlign = align;
                expCtx.textBaseline = 'middle';

                applyShadowEff(eff, getEffectiveTextColor(id, s));

                if (eff.type === 'outline') {
                    expCtx.strokeStyle = eff.color || '#000000';
                    expCtx.lineWidth = Math.max(1, ((eff.thickness ?? 50) / 100) * fSize * 0.22);
                    expCtx.lineJoin = 'round';
                    expCtx.strokeText(textStr, tx, ty);
                }

                if (eff.type === 'hollow' || eff.type === 'splice') {
                    if (eff.type === 'splice') {
                        const d = getDirectionOffset(eff.direction ?? -45, eff.offset ?? 20, fSize);
                        expCtx.fillStyle = eff.color || '#6b7280';
                        expCtx.fillText(textStr, tx + d.dx * sx, ty + d.dy * sy);
                    }
                    expCtx.strokeStyle = getEffectiveTextColor(id, s);
                    expCtx.lineWidth = Math.max(1, ((eff.thickness ?? 50) / 100) * fSize * 0.22);
                    expCtx.lineJoin = 'round';
                    expCtx.strokeText(textStr, tx, ty);
                } else {
                    expCtx.fillStyle = cs.color || getEffectiveTextColor(id, s);
                    expCtx.fillText(textStr, tx, ty);
                }
            }
        } else if (item.kind === 'colorbar') {
            applyShadowEff(s.effect, '#3b82f6');
            const ptypeWrap = el.querySelector('#legend-ptype-wrap');
            if (ptypeWrap && ptypeWrap.style.display !== 'none') {
                el.querySelectorAll('.legend-ptype-item').forEach((pItem) => {
                    const lbl = pItem.querySelector('.legend-ptype-label');
                    if (lbl) {
                        const lBox = toExpRect(lbl.getBoundingClientRect());
                        const lcs = getComputedStyle(lbl);
                        const fSize = Math.max(7, (parseFloat(lcs.fontSize) || 10) * sy);
                        expCtx.font = `${lcs.fontWeight || '700'} ${fSize}px ${lcs.fontFamily || "'Roboto', sans-serif"}`;
                        expCtx.fillStyle = lcs.color || '#f8fafc';
                        expCtx.textAlign = 'center';
                        expCtx.textBaseline = 'middle';
                        expCtx.fillText(lbl.textContent || '', lBox.x + lBox.w / 2, lBox.y + lBox.h / 2);
                    }
                    const bar = pItem.querySelector('.legend-ptype-bar');
                    if (bar) {
                        const bBox = toExpRect(bar.getBoundingClientRect());
                        const bcs = getComputedStyle(bar);
                        bar.querySelectorAll('span').forEach((seg) => {
                            const segBox = toExpRect(seg.getBoundingClientRect());
                            if (segBox.w > 0 && segBox.h > 0) {
                                expCtx.fillStyle = getComputedStyle(seg).backgroundColor;
                                expCtx.fillRect(segBox.x, segBox.y, Math.max(1, segBox.w + 0.5), segBox.h);
                            }
                        });
                        const bw = parseFloat(bcs.borderTopWidth) || 0;
                        if (bw > 0) {
                            expCtx.strokeStyle = bcs.borderTopColor;
                            expCtx.lineWidth = bw * sx;
                            expCtx.strokeRect(bBox.x, bBox.y, bBox.w, bBox.h);
                        }
                    }
                });
            } else {
                const cbCanvas = el.querySelector('#legend-colorbar-canvas');
                if (cbCanvas && cbCanvas.width > 0) {
                    const cBox = toExpRect(cbCanvas.getBoundingClientRect());
                    const ccs = getComputedStyle(cbCanvas);
                    expCtx.drawImage(cbCanvas, cBox.x, cBox.y, cBox.w, cBox.h);
                    const bw = parseFloat(ccs.borderTopWidth) || 0;
                    if (bw > 0) {
                        expCtx.strokeStyle = ccs.borderTopColor;
                        expCtx.lineWidth = bw * sx;
                        expCtx.strokeRect(cBox.x, cBox.y, cBox.w, cBox.h);
                    }
                }
                expCtx.shadowColor = 'transparent';
                expCtx.shadowBlur = 0;
                el.querySelectorAll('.legend-tick-label').forEach((lbl) => {
                    const lBox = toExpRect(lbl.getBoundingClientRect());
                    const lcs = getComputedStyle(lbl);
                    const fSize = Math.max(7, (parseFloat(lcs.fontSize) || 10) * sy);
                    expCtx.font = `${lcs.fontWeight || '600'} ${fSize}px ${lcs.fontFamily || 'monospace'}`;
                    expCtx.fillStyle = lcs.color || '#e2e8f0';
                    expCtx.textAlign = 'center';
                    expCtx.textBaseline = 'top';
                    expCtx.fillText(lbl.textContent || '', lBox.x + lBox.w / 2, lBox.y);
                });
            }
        } else if (item.kind === 'shape') {
            const shapeEl = el.querySelector('.legend-shape-node');
            if (shapeEl) {
                const sBox = toExpRect(shapeEl.getBoundingClientRect());
                const scs = getComputedStyle(shapeEl);
                applyShadowEff(s.effect, s.fillColor || '#3b82f6');
                expCtx.fillStyle = scs.backgroundColor || s.fillColor || '#2563eb';
                if (item.shapeType === 'circle') {
                    expCtx.beginPath();
                    expCtx.ellipse(sBox.x + sBox.w / 2, sBox.y + sBox.h / 2, sBox.w / 2, sBox.h / 2, 0, 0, Math.PI * 2);
                    expCtx.fill();
                    if ((s.borderWidth ?? 1.5) > 0) {
                        expCtx.strokeStyle = scs.borderTopColor || '#ffffff';
                        expCtx.lineWidth = (s.borderWidth ?? 1.5) * sx;
                        expCtx.stroke();
                    }
                } else {
                    const rad = item.shapeType === 'line' ? 0 : (s.borderRadius ?? 0) * sx;
                    expCtx.beginPath();
                    expCtx.roundRect(sBox.x, sBox.y, sBox.w, sBox.h, rad);
                    expCtx.fill();
                    if (item.shapeType !== 'line' && (s.borderWidth ?? 1.5) > 0) {
                        expCtx.strokeStyle = scs.borderTopColor || '#ffffff';
                        expCtx.lineWidth = (s.borderWidth ?? 1.5) * sx;
                        expCtx.stroke();
                    }
                }
            }
        } else if (item.kind === 'image') {
            const imgEl = el.querySelector('.legend-custom-img');
            if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
                const iBox = toExpRect(imgEl.getBoundingClientRect());
                applyShadowEff(s.effect, '#3b82f6');
                expCtx.drawImage(imgEl, iBox.x, iBox.y, iBox.w, iBox.h);
            }
        }

        expCtx.restore();
    }
}
