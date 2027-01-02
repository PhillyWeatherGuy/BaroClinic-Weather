// js/core/cubeWorker.js (PART 1 OF 2 — paste Part 2 directly below this)
const manifestCache = new Map();
const tileCache = new Map();

function toRad(deg) { return (deg * Math.PI) / 180; }
function toDeg(rad) { return (rad * 180) / Math.PI; }

function haversineKm(lon1, lat1, lon2, lat2) {
    const R = 6371.0088;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function greatCirclePoints(a, b, n) {
    const lat1 = toRad(a.lat), lon1 = toRad(a.lng);
    const lat2 = toRad(b.lat), lon2 = toRad(b.lng);
    const d = 2 * Math.asin(Math.min(1, Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2
    )));
    const pts = [];
    const totalKm = haversineKm(a.lng, a.lat, b.lng, b.lat);
    if (d < 1e-7) {
        for (let i = 0; i < n; i++) pts.push({ lng: a.lng, lat: a.lat, distKm: 0, azimuth: 90 });
        return { pts, totalKm: 0 };
    }
    const sinD = Math.sin(d);
    for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : i / (n - 1);
        const A = Math.sin((1 - f) * d) / sinD;
        const B = Math.sin(f * d) / sinD;
        const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
        const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
        const z = A * Math.sin(lat1) + B * Math.sin(lat2);
        const lat = toDeg(Math.atan2(z, Math.sqrt(x * x + y * y)));
        const lng = toDeg(Math.atan2(y, x));
        pts.push({ lng, lat, distKm: f * totalKm, azimuth: 90 });
    }
    for (let i = 0; i < n; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[Math.min(n - 1, i + 1)];
        const y = Math.sin(toRad(p1.lng - p0.lng)) * Math.cos(toRad(p1.lat));
        const x = Math.cos(toRad(p0.lat)) * Math.sin(toRad(p1.lat)) -
            Math.sin(toRad(p0.lat)) * Math.cos(toRad(p1.lat)) * Math.cos(toRad(p1.lng - p0.lng));
        pts[i].azimuth = (toDeg(Math.atan2(y, x)) + 360) % 360;
    }
    return { pts, totalKm };
}

async function gunzipBuffer(buf) {
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Response(buf).body.pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).arrayBuffer();
    }
    return buf;
}

async function loadCubeManifest(baseUrl, model, date, cycle) {
    const cleanModel = (model || 'gfs').toLowerCase();
    const urls = [];
    if (date && cycle) {
        urls.push(`${baseUrl}${cleanModel}_cube_${date}_${cycle.toLowerCase()}_manifest.json`);
    }
    urls.push(`${baseUrl}${cleanModel}_cube_manifest.json`);

    for (const url of urls) {
        if (manifestCache.has(url)) return manifestCache.get(url);
        try {
            const resp = await fetch(url);
            if (resp.ok) {
                const json = await resp.json();
                manifestCache.set(url, json);
                return json;
            }
        } catch (e) {}
    }
    throw new Error(`No vertical cube manifest found for ${cleanModel.toUpperCase()} yet.`);
}

async function loadDecodedTile(baseUrl, block, ty, tx, numChannels, tileH, tileW) {
    const tyStr = String(ty).padStart(2, '0');
    const txStr = String(tx).padStart(2, '0');
    const fname = `${block.prefix}_y${tyStr}_x${txStr}.bin.gz`;
    const cacheKey = `${baseUrl}${fname}`;
    if (tileCache.has(cacheKey)) return tileCache.get(cacheKey);

    const resp = await fetch(cacheKey);
    if (!resp.ok) throw new Error(`Missing cube tile ${fname} (${resp.status})`);
    const rawBuf = await gunzipBuffer(await resp.arrayBuffer());
    const delta = new Int16Array(rawBuf);

    const T = block.frame_count || (block.forecast_steps || []).length || 1;
    const stepStride = numChannels * tileH * tileW;
    const decoded = new Int16Array(delta.length);

    if (delta.length >= stepStride) {
        decoded.set(delta.subarray(0, stepStride), 0);
        for (let t = 1; t < T; t++) {
            const prevOff = (t - 1) * stepStride;
            const curOff = t * stepStride;
            for (let i = 0; i < stepStride; i++) {
                decoded[curOff + i] = decoded[prevOff + i] + delta[curOff + i];
            }
        }
    }

    const tileObj = { data: decoded, T, C: numChannels, H: tileH, W: tileW };
    tileCache.set(cacheKey, tileObj);
    if (tileCache.size > 240) {
        const firstKey = tileCache.keys().next().value;
        tileCache.delete(firstKey);
    }
    return tileObj;
}
// js/core/cubeWorker.js (PART 2 OF 2)
function latLonToGrid(lat, lon, manifest) {
    const H = manifest.grid_shape[0];
    const W = manifest.grid_shape[1];

    if (manifest.grid && manifest.grid.projection === 'lambert_conformal') {
        const g = manifest.grid;
        const R = g.earth_radius || 6371229.0;
        const phi1 = toRad(g.lat_1 || 38.5);
        const phi2 = toRad(g.lat_2 || 38.5);
        const phi0 = toRad(g.lat_0 || 38.5);
        const lam0 = toRad(g.lon_0 || -97.5);
        const phi = toRad(lat);
        const lam = toRad(lon);

        const n = Math.abs(phi1 - phi2) < 1e-7
            ? Math.sin(phi1)
            : Math.log(Math.cos(phi1) / Math.cos(phi2)) /
              Math.log(Math.tan(Math.PI / 4 + phi2 / 2) / Math.tan(Math.PI / 4 + phi1 / 2));
        const F = (Math.cos(phi1) * Math.pow(Math.tan(Math.PI / 4 + phi1 / 2), n)) / n;
        const rho0 = R * F / Math.pow(Math.tan(Math.PI / 4 + phi0 / 2), n);
        const rho = R * F / Math.pow(Math.tan(Math.PI / 4 + phi / 2), n);
        const theta = n * (lam - lam0);

        const x = rho * Math.sin(theta);
        const y = rho0 - rho * Math.cos(theta);
        const gx = Math.max(0, Math.min(W - 1, (x - g.x0) / (g.dx || 3000.0)));
        let gy = (y - g.y0) / (g.dy || 3000.0);
        if (g.row_order === 'south_to_north') {
            gy = Math.max(0, Math.min(H - 1, gy));
        } else {
            gy = Math.max(0, Math.min(H - 1, (H - 1) - gy));
        }
        return { gx, gy };
    }

    const latRange = manifest.lat_range || new Array(90, -90);
    const lonRange = manifest.lon_range || new Array(-180, 179.75);
    const latMax = latRange[0], latMin = latRange[1];
    const lonMin = lonRange[0];

    let normLon = lon;
    while (normLon < lonMin) normLon += 360;
    while (normLon >= lonMin + 360) normLon -= 360;

    const dLat = (latMax - latMin) / (H - 1);
    const dLon = 360 / W;

    const gy = Math.max(0, Math.min(H - 1, (latMax - lat) / dLat));
    const gx = Math.max(0, Math.min(W - 1, (normLon - lonMin) / dLon));
    return { gx, gy };
}

function sampleTileGrid(tilesMap, manifest, frameIdx, chIdx, chScale, gy, gx) {
    const H = manifest.grid_shape[0];
    const W = manifest.grid_shape[1];
    const tShape = manifest.tile_shape || new Array(16, 16);
    const tileH = tShape[0], tileW = tShape[1];

    const y0 = Math.max(0, Math.min(H - 1, Math.floor(gy)));
    const y1 = Math.max(0, Math.min(H - 1, y0 + 1));
    const fy = gy - y0;

    const x0 = ((Math.floor(gx) % W) + W) % W;
    const x1 = (x0 + 1) % W;
    const fx = gx - Math.floor(gx);

    const getVal = (yy, xx) => {
        const ty = Math.floor(yy / tileH);
        const tx = Math.floor(xx / tileW);
        const tile = tilesMap.get(`${ty}_${tx}`);
        if (!tile) return NaN;
        const ly = yy - ty * tileH;
        const lx = xx - tx * tileW;
        const idx = ((frameIdx * tile.C + chIdx) * tile.H + ly) * tile.W + lx;
        return tile.data[idx] / chScale;
    };

    const v00 = getVal(y0, x0);
    const v10 = getVal(y0, x1);
    const v01 = getVal(y1, x0);
    const v11 = getVal(y1, x1);

    const top = v00 * (1 - fx) + v10 * fx;
    const bot = v01 * (1 - fx) + v11 * fx;
    return top * (1 - fy) + bot * fy;
}

function thetaK(tempK, pHpa) {
    return tempK * Math.pow(1000.0 / pHpa, 0.2854);
}

function thetaEK(tempK, rhPct, pHpa) {
    const tc = tempK - 273.15;
    const rh = Math.max(1, Math.min(100, rhPct));
    const es = 6.112 * Math.exp((17.67 * tc) / (tc + 243.5));
    const e = (rh / 100) * es;
    const r = (0.622 * e) / Math.max(10, pHpa - e);
    const td = (243.5 * Math.log(e / 6.112)) / (17.67 - Math.log(e / 6.112));
    const tl = 1 / (1 / (td + 273.15 - 56) + Math.log(tempK / (td + 273.15)) / 800) + 56;
    const thDL = tempK * Math.pow(1000 / (pHpa - e), 0.2854) * Math.pow(tempK / tl, 0.28 * r);
    return thDL * Math.exp((3036 / tl - 1.78) * r * (1 + 0.448 * r));
}

function mixingRatioGKg(tempK, rhPct, pHpa) {
    const tc = tempK - 273.15;
    const rh = Math.max(0.5, Math.min(100, rhPct));
    const es = 6.112 * Math.exp((17.67 * tc) / (tc + 243.5));
    const e = (rh / 100) * es;
    return ((0.622 * e) / Math.max(10, pHpa - e)) * 1000.0;
}

function wetBulbC(tempK, rhPct) {
    const tc = tempK - 273.15;
    const rh = Math.max(1, Math.min(100, rhPct));
    return (
        tc * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
        Math.atan(tc + rh) -
        Math.atan(rh - 1.676331) +
        0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
        4.686035
    );
}

function dewpointAndVpd(tempK, rhPct) {
    const tc = tempK - 273.15;
    const rh = Math.max(0.5, Math.min(100, rhPct));
    const es = 6.112 * Math.exp((17.67 * tc) / (tc + 243.5)); // hPa
    const e = (rh / 100.0) * es;
    const lnRatio = Math.log(Math.max(1e-4, e) / 6.112);
    const tdC = (243.5 * lnRatio) / (17.67 - lnRatio);
    const vpdHpa = Math.max(0, es - e);
    return { tdC, vpdHpa };
}

self.onmessage = async (ev) => {
    const { reqId, baseUrl, model, date, cycle, step, pointA, pointB, mode } = ev.data;
    try {
        const manifest = await loadCubeManifest(baseUrl, model, date, cycle);
        const blocks = manifest.blocks || [];
        let targetBlock = blocks[0];
        let frameIdx = 0;

        for (const blk of blocks) {
            const idx = (blk.forecast_steps || []).indexOf(Number(step));
            if (idx !== -1) {
                targetBlock = blk;
                frameIdx = idx;
                break;
            }
        }
        if (!targetBlock) throw new Error(`Forecast step F${String(step).padStart(3, '0')} not in cube manifest.`);

        const N = 160;
        const { pts, totalKm } = greatCirclePoints(pointA, pointB, N);

        const H = manifest.grid_shape[0];
        const W = manifest.grid_shape[1];
        const tShape = manifest.tile_shape || new Array(16, 16);
        const tileH = tShape[0], tileW = tShape[1];
        const neededTiles = new Set();

        const isLcc = Boolean(manifest.grid && manifest.grid.projection === 'lambert_conformal');
        const padY = isLcc ? Math.ceil(120000 / (manifest.grid.dy || 3000)) : Math.ceil(1.0 / (180 / (H - 1)));
        const padX = isLcc ? Math.ceil(120000 / (manifest.grid.dx || 3000)) : Math.ceil(1.0 / (360 / W));

        for (const p of pts) {
            const { gx, gy } = latLonToGrid(p.lat, p.lng, manifest);
            const yMin = Math.max(0, Math.floor(gy) - padY);
            const yMax = Math.min(H - 1, Math.ceil(gy) + padY);
            for (let yy = yMin; yy <= yMax; yy += Math.max(1, Math.floor(tileH / 2))) {
                const ty = Math.floor(yy / tileH);
                for (let dx = -padX; dx <= padX; dx += Math.max(1, Math.floor(tileW / 2))) {
                    const xx = (((Math.floor(gx) + dx) % W) + W) % W;
                    const tx = Math.floor(xx / tileW);
                    neededTiles.add(`${ty}_${tx}`);
                }
            }
            const ty0 = Math.floor(Math.floor(gy) / tileH);
            const tx0 = Math.floor((((Math.floor(gx) % W) + W) % W) / tileW);
            neededTiles.add(`${ty0}_${tx0}`);
        }

        const chMap = new Map();
        (manifest.channels || []).forEach((c, idx) => chMap.set(c.name, { idx, scale: c.scale }));

        const tilesMap = new Map();
        await Promise.all(Array.from(neededTiles).map(async (key) => {
            const parts = key.split('_').map(Number);
            const ty = parts[0], tx = parts[1];
            const actualH = Math.min(tileH, H - ty * tileH);
            const actualW = Math.min(tileW, W - tx * tileW);
            const tObj = await loadDecodedTile(baseUrl, targetBlock, ty, tx, manifest.channels.length, actualH, actualW);
            tilesMap.set(key, tObj);
        }));

        const levels = manifest.levels || new Array(1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100);
        const L = levels.length;

        const T_grid = Array.from({ length: L }, () => new Float32Array(N));
        const RH_grid = Array.from({ length: L }, () => new Float32Array(N));
        const U_grid = Array.from({ length: L }, () => new Float32Array(N));
        const V_grid = Array.from({ length: L }, () => new Float32Array(N));
        const W_grid = Array.from({ length: L }, () => new Float32Array(N));
        const TH_grid = Array.from({ length: L }, () => new Float32Array(N));
        const THE_grid = Array.from({ length: L }, () => new Float32Array(N));
        const THES_grid = Array.from({ length: L }, () => new Float32Array(N));
        const SPD_grid = Array.from({ length: L }, () => new Float32Array(N));
        const NORM_grid = Array.from({ length: L }, () => new Float32Array(N));
        const ALONG_grid = Array.from({ length: L }, () => new Float32Array(N));
        const Z_grid = Array.from({ length: L }, () => new Float32Array(N));
        const PV_grid = Array.from({ length: L }, () => new Float32Array(N));
        const EPV_grid = Array.from({ length: L }, () => new Float32Array(N));
        const SEPV_grid = Array.from({ length: L }, () => new Float32Array(N));
        const FRONTO_grid = Array.from({ length: L }, () => new Float32Array(N));
        const TADV_grid = Array.from({ length: L }, () => new Float32Array(N));
        const VORT_grid = Array.from({ length: L }, () => new Float32Array(N));
        const DIV_grid = Array.from({ length: L }, () => new Float32Array(N));
        const TD_grid = Array.from({ length: L }, () => new Float32Array(N));
        const TDD_grid = Array.from({ length: L }, () => new Float32Array(N));
        const VPD_grid = Array.from({ length: L }, () => new Float32Array(N));
        const TW_grid = Array.from({ length: L }, () => new Float32Array(N));
        const Q_grid = Array.from({ length: L }, () => new Float32Array(N));
        const MFLUX_grid = Array.from({ length: L }, () => new Float32Array(N));
        const LAPSE_grid = Array.from({ length: L }, () => new Float32Array(N));
        const SHEAR_grid = Array.from({ length: L }, () => new Float32Array(N));
        const sfcP = new Float32Array(N);

        const spInfo = chMap.get('sp');
        for (let i = 0; i < N; i++) {
            const { gx, gy } = latLonToGrid(pts[i].lat, pts[i].lng, manifest);
            const spPa = spInfo ? sampleTileGrid(tilesMap, manifest, frameIdx, spInfo.idx, spInfo.scale, gy, gx) : 101325;
            sfcP[i] = spPa > 20000 ? spPa / 100.0 : 1013.25;
        }

        // Helper: evaluates a channel at integer grid node (yy, xx)
        const isLccGrid = Boolean(manifest.grid && manifest.grid.projection === 'lambert_conformal');
        const rowNorthToSouth = !isLccGrid || manifest.grid.row_order !== 'south_to_north';
        const sampleNode = (chObj, yy, xx) => {
            if (!chObj) return NaN;
            const cy = Math.max(0, Math.min(H - 1, yy));
            const cx = isLccGrid ? Math.max(0, Math.min(W - 1, xx)) : ((xx % W) + W) % W;
            const ty = Math.floor(cy / tileH);
            const tx = Math.floor(cx / tileW);
            const tile = tilesMap.get(`${ty}_${tx}`);
            if (!tile) return NaN;
            const ly = cy - ty * tileH;
            const lx = cx - tx * tileW;
            const idx = ((frameIdx * tile.C + chObj.idx) * tile.H + ly) * tile.W + lx;
            return tile.data[idx] / chObj.scale;
        };

        // Helper: computes smooth native-grid central-difference horizontal gradients
        // at integer node (yy, xx), then bilinearly interpolates to (gy, gx)

        const derivCache = new Map();

        // Exact match to diagnostics.py smooth_2d(sigma=1.1) -> 7x7 Gaussian kernel (radius 3)
        const g1d = new Array(-3, -2, -1, 0, 1, 2, 3).map((d) => Math.exp(-(d * d) / (2.0 * 1.1 * 1.1)));
        const sampleSmooth = (chObj, yy, xx) => {
            let sum = 0.0;
            let wt = 0.0;
            for (let dy = -3; dy <= 3; dy++) {
                const wy = g1d[dy + 3];
                for (let dx = -3; dx <= 3; dx++) {
                    const v = sampleNode(chObj, yy + dy, xx + dx);
                    if (Number.isFinite(v)) {
                        const w2 = wy * g1d[dx + 3];
                        sum += v * w2;
                        wt += w2;
                    }
                }
            }
            return wt > 0 ? sum / wt : NaN;
        };

        // Exact match to diagnostics.py compute_temp_advection_and_frontogenesis
        const nodeDerivs = (kIdx, yy, xx, latDeg, pHpa, tCh, uCh, vCh) => {
            const cKey = (kIdx * 65536 + yy) * 65536 + xx;
            const hit = derivCache.get(cKey);
            if (hit) return hit;

            const cosLat = Math.max(0.08, Math.cos(toRad(latDeg)));
            const stepCells = isLccGrid ? 2 : 1;
            const dxM = isLccGrid
                ? 2.0 * stepCells * (manifest.grid.dx || 3000.0)
                : 2.0 * stepCells * (360.0 / W) * 6371229.0 * (Math.PI / 180.0) * cosLat;
            const dyM = isLccGrid
                ? 2.0 * stepCells * (manifest.grid.dy || 3000.0)
                : 2.0 * stepCells * (180.0 / (H - 1)) * 6371229.0 * (Math.PI / 180.0);
            const yNorth = rowNorthToSouth ? yy - stepCells : yy + stepCells;
            const ySouth = rowNorthToSouth ? yy + stepCells : yy - stepCells;

            const uC = sampleSmooth(uCh, yy, xx);
            const vC = sampleSmooth(vCh, yy, xx);
            const uE = sampleSmooth(uCh, yy, xx + stepCells), uW = sampleSmooth(uCh, yy, xx - stepCells);
            const uN = sampleSmooth(uCh, yNorth, xx), uS = sampleSmooth(uCh, ySouth, xx);
            const vE = sampleSmooth(vCh, yy, xx + stepCells), vW = sampleSmooth(vCh, yy, xx - stepCells);
            const vN = sampleSmooth(vCh, yNorth, xx), vS = sampleSmooth(vCh, ySouth, xx);
            const tE = sampleSmooth(tCh, yy, xx + stepCells), tW = sampleSmooth(tCh, yy, xx - stepCells);
            const tN = sampleSmooth(tCh, yNorth, xx), tS = sampleSmooth(tCh, ySouth, xx);

            const dudx = (uE - uW) / dxM;
            const dudy = (uN - uS) / dyM;
            const dvdx = (vE - vW) / dxM;
            const dvdy = (vN - vS) / dyM;
            const dTdx = (tE - tW) / dxM;
            const dTdy = (tN - tS) / dyM;

            const advChr = -(uC * dTdx + vC * dTdy) * 3600.0;
            const relVort = dvdx - dudy;
            const div = dudx + dvdy;
            const gradMag = Math.hypot(dTdx, dTdy);
            const fronto = gradMag > 1e-6
                ? -(1.0 / Math.max(1e-7, gradMag)) * (dTdx * (dudx * dTdx + dvdx * dTdy) + dTdy * (dudy * dTdx + dvdy * dTdy)) * 1e5 * 10800.0
                : 0.0;
            const res = { relVort, div, advChr, fronto };
            derivCache.set(cKey, res);
            return res;
        };

        for (let k = 0; k < L; k++) {
            const pHpa = levels[k];
            const tCh = chMap.get(`t_${pHpa}`);
            const rhCh = chMap.get(`rh_${pHpa}`);
            const uCh = chMap.get(`u_${pHpa}`);
            const vCh = chMap.get(`v_${pHpa}`);
            const zCh = chMap.get(`z_${pHpa}`);
            const wCh = chMap.get(`w_${pHpa}`);

            for (let i = 0; i < N; i++) {
                const { lat, lng, azimuth } = pts[i];
                const { gx, gy } = latLonToGrid(lat, lng, manifest);
                const tk = tCh ? sampleTileGrid(tilesMap, manifest, frameIdx, tCh.idx, tCh.scale, gy, gx) : 273.15;
                const rh = rhCh ? sampleTileGrid(tilesMap, manifest, frameIdx, rhCh.idx, rhCh.scale, gy, gx) : 50;
                const u = uCh ? sampleTileGrid(tilesMap, manifest, frameIdx, uCh.idx, uCh.scale, gy, gx) : 0;
                const v = vCh ? sampleTileGrid(tilesMap, manifest, frameIdx, vCh.idx, vCh.scale, gy, gx) : 0;
                const z = zCh ? sampleTileGrid(tilesMap, manifest, frameIdx, zCh.idx, zCh.scale, gy, gx) : 0;
                const w = wCh ? sampleTileGrid(tilesMap, manifest, frameIdx, wCh.idx, wCh.scale, gy, gx) : 0;

                const spdMs = Math.hypot(u, v);
                const qVal = mixingRatioGKg(tk, rh, pHpa);
                const tc = tk - 273.15;
                const { tdC, vpdHpa } = dewpointAndVpd(tk, rh);

                T_grid[k][i] = tc;
                TD_grid[k][i] = tdC;
                TDD_grid[k][i] = Math.max(0, tc - tdC);
                VPD_grid[k][i] = vpdHpa;
                RH_grid[k][i] = Math.max(0, Math.min(100, rh));
                U_grid[k][i] = u;
                V_grid[k][i] = v;
                Z_grid[k][i] = z;
                W_grid[k][i] = w * 10.0;
                TH_grid[k][i] = thetaK(tk, pHpa);
                THE_grid[k][i] = thetaEK(tk, rh, pHpa);
                THES_grid[k][i] = thetaEK(tk, 100.0, pHpa);
                TW_grid[k][i] = wetBulbC(tk, rh);
                Q_grid[k][i] = qVal;
                MFLUX_grid[k][i] = qVal * spdMs;
                SPD_grid[k][i] = spdMs * 1.94384;

                const azRad = toRad(azimuth);
                const sx = Math.sin(azRad), sy = Math.cos(azRad);
                const nx = -sy, ny = sx;
                ALONG_grid[k][i] = (u * sx + v * sy) * 1.94384;
                NORM_grid[k][i] = (u * nx + v * ny) * 1.94384;

                const y0 = Math.max(0, Math.min(H - 1, Math.floor(gy)));
                const y1 = Math.max(0, Math.min(H - 1, y0 + 1));
                const fy = gy - y0;
                const x0 = ((Math.floor(gx) % W) + W) % W;
                const x1 = isLccGrid ? Math.min(W - 1, x0 + 1) : (x0 + 1) % W;
                const fx = gx - Math.floor(gx);

                const d00 = nodeDerivs(k, y0, x0, lat, pHpa, tCh, uCh, vCh);
                const d10 = nodeDerivs(k, y0, x1, lat, pHpa, tCh, uCh, vCh);
                const d01 = nodeDerivs(k, y1, x0, lat, pHpa, tCh, uCh, vCh);
                const d11 = nodeDerivs(k, y1, x1, lat, pHpa, tCh, uCh, vCh);

                const bilerp = (key) => {
                    const top = d00[key] * (1 - fx) + d10[key] * fx;
                    const bot = d01[key] * (1 - fx) + d11[key] * fx;
                    return top * (1 - fy) + bot * fy;
                };

                const relVort = bilerp('relVort');
                const divVal = bilerp('div');
                const advChrVal = bilerp('advChr');
                const frontoVal = bilerp('fronto');

                const fCor = 2 * 7.2921e-5 * Math.sin(toRad(lat));
                const absVortHemi = (fCor + relVort) * (lat >= 0 ? 1 : -1);
                VORT_grid[k][i] = relVort * 1e5;
                DIV_grid[k][i] = divVal * 1e5;
                PV_grid[k][i] = absVortHemi;
                EPV_grid[k][i] = absVortHemi;
                SEPV_grid[k][i] = absVortHemi;
                TADV_grid[k][i] = advChrVal;
                FRONTO_grid[k][i] = frontoVal;
            }
        }

        for (let k = 0; k < L; k++) {
            const k0 = Math.max(0, k - 1);
            const k1 = Math.min(L - 1, k + 1);
            const dpPa = (levels[k1] - levels[k0]) * 100.0;
            for (let i = 0; i < N; i++) {
                const absV = PV_grid[k][i];
                const dthdp = (TH_grid[k1][i] - TH_grid[k0][i]) / dpPa;
                const dthedp = (THE_grid[k1][i] - THE_grid[k0][i]) / dpPa;
                const dthesdp = (THES_grid[k1][i] - THES_grid[k0][i]) / dpPa;

                const i0 = Math.max(0, i - 1);
                const i1 = Math.min(N - 1, i + 1);
                const dsM = Math.max(5000.0, ((i1 - i0) / Math.max(1, N - 1)) * totalKm * 1000.0);
                const dthe_ds = (THE_grid[k][i1] - THE_grid[k][i0]) / dsM;
                const dthes_ds = (THES_grid[k][i1] - THES_grid[k][i0]) / dsM;
                const dnorm_dp = ((NORM_grid[k1][i] - NORM_grid[k0][i]) / 1.94384) / dpPa;
                const hemi = pts[i].lat >= 0 ? 1 : -1;

                PV_grid[k][i] = -9.80665 * absV * dthdp * 1e6;
                EPV_grid[k][i] = -9.80665 * (absV * dthedp + hemi * dnorm_dp * dthe_ds) * 1e6;
                SEPV_grid[k][i] = -9.80665 * (absV * dthesdp + hemi * dnorm_dp * dthes_ds) * 1e6;

                const dzKm = Math.max(0.2, (Z_grid[k1][i] - Z_grid[k0][i]) / 1000.0);
                LAPSE_grid[k][i] = -(T_grid[k1][i] - T_grid[k0][i]) / dzKm;
                const du = U_grid[k1][i] - U_grid[k0][i];
                const dv = V_grid[k1][i] - V_grid[k0][i];
                SHEAR_grid[k][i] = (Math.hypot(du, dv) * 1.94384) / dzKm;
            }
        }

        self.postMessage({
            reqId,
            ok: true,
            payload: {
                model,
                initTime: manifest.init_time,
                step: Number(step),
                mode,
                pts,
                totalKm,
                levels,
                sfcP,
                fields: {
                    T: T_grid, RH: RH_grid, U: U_grid, V: V_grid, W: W_grid,
                    TH: TH_grid, THE: THE_grid, SPD: SPD_grid, NORM: NORM_grid,
                    ALONG: ALONG_grid, PV: PV_grid, EPV: EPV_grid, SEPV: SEPV_grid,
                    FRONTO: FRONTO_grid, TADV: TADV_grid, VORT: VORT_grid, DIV: DIV_grid,
                    TD: TD_grid, TDD: TDD_grid, VPD: VPD_grid, TW: TW_grid,
                    Q: Q_grid, MFLUX: MFLUX_grid, LAPSE: LAPSE_grid, SHEAR: SHEAR_grid
                }
            }
        });
    } catch (err) {
        self.postMessage({ reqId, ok: false, error: err?.message || String(err) });
    }
};
