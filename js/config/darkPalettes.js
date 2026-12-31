// js/config/darkPalettes.js
import { 
    PRATE_PALETTE as LIGHT_PRATE_PALETTE, 
    TEMP_PALETTE as LIGHT_TEMP_PALETTE, 
    TEMP_2M_PALETTE as LIGHT_TEMP_2M_PALETTE,
    createDivergingPalette,
    createSmoothLinearPalette,
    createStoppedPalette,
    createTemperaturePalette,
    TEMP_COLORS,
    TEMP_STOPS_F,
    getPaletteForParameter as getLightPalette
} from './palettes.js';
import { DYNAMIC_TROPOPAUSE_DARK_PALETTE } from './dynamicTropopausePalettes.js';

export const TEMP_PALETTE = LIGHT_TEMP_PALETTE;
export const TEMP_2M_PALETTE = LIGHT_TEMP_2M_PALETTE;


// 🌧️ Dark Mode Precip Levels (Inches)
const DARK_PRECIP_LEVELS = [
    0.01, 0.02, 0.05, 0.08, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50,
    0.60, 0.70, 0.80, 0.90, 1.00, 1.20, 1.40, 1.60, 1.80, 2.00, 2.50, 3.00,
    3.50, 4.00, 4.50, 5.00, 5.50, 6.00, 6.50, 7.00, 7.50, 8.00, 8.50, 9.00,
    9.50, 10.00, 12.00, 14.00, 16.00, 20.00, 24.00, 30.00, 100.00
];

// 🌧️ Dark Mode Precip Hex Colors
const DARK_PRECIP_HEX = [
    '#1A1A1A', '#2D3139', '#474F5D', '#646F81', '#808CA1', '#9BA8BC', '#194734', '#125C3F',
    '#0C6945', '#008855', '#009A69', '#00B087', '#00B59C', '#00BAB0', '#00CDD4', '#00B8DE',
    '#0094F0', '#0070FA', '#1C6CF8', '#3764F9', '#5752FA', '#7949FA', '#A241FA', '#C238FA',
    '#E52DFA', '#FA2AE3', '#FF3C00', '#FF6A00', '#FF9100', '#FFB300', '#FFCC11', '#FFE522',
    '#FFEE55', '#FFFBBA', '#FFFFFF', '#E6FAFF', '#CDf5FF', '#B3F0FF', '#99EAFF', '#80E5FF',
    '#66E0FF', '#4DDBFF', '#33D6FF', '#1AD1FF'
];

// ❄️ Dark Mode Total Snowfall (10:1) Levels (Inches)
const DARK_ASNOW_LEVELS = [
    0.1, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0,
    6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    31, 32, 35, 38, 41, 44, 47, 48
];

// ❄️ Dark Mode 1h / 3h Snowfall Levels (Inches)
const DARK_ASNOW1HR3_LEVELS = [
    0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.09, 0.11, 0.14, 0.17, 0.2, 0.24, 0.27, 0.31, 0.35, 0.4, 0.44, 0.49, 0.54, 0.59, 0.71, 0.82, 0.95, 1.09, 1.23, 1.38, 1.54, 1.71, 1.89, 2.07, 2.26, 2.46, 2.66, 2.87, 3.09, 3.32, 3.55, 3.79, 4.55, 4.82, 5.66, 6.57, 7.53, 8.55, 9.63, 10
];

// ❄️ Dark Mode Total Snowfall (10:1) Radar Glow Colors
const SNOW_RADAR_GLOW = [
  "#596571", "#64707d", "#6f7c89", "#7b8895",
  // blues: 2 - 6 (0.5 steps)
  "#add7f9", "#90bff7", "#70acf1", "#5f9fed", "#4b8bec", "#3d79e3", "#336ed0", "#2c62c3",
  // purples to magenta: 6 - 10 (0.5 steps)
  "#3f0792", "#4d0a94", "#5c0e90", "#691290", "#82188c", "#9d208b", "#be2888", "#df3185",
  // magenta to pink to lavender to cyan: 10 - 28 (1 inch steps)
  "#e0358d", "#e654a3", "#e972b3", "#ee80bd", "#ed94c8", "#e89cca", "#e3a3cf", "#e0a9d1",
  "#d5b7d7", "#d2bddb", "#cbcce2", "#c2dbe9", "#bfe4ef", "#b8eef3", "#b3f8f9", "#b2f3f3",
  "#a1dfe0", "#92c3c8",
  // teal-gray to lavender: 28 - 48 (wider bins)
  "#97bed3",  // 28 - 31
  "#94b4d6",  // 31 - 32
  "#a2b3d9",  // 32 - 35
  "#a9addc",  // 35 - 38
  "#afa9e0",  // 38 - 41
  "#b9a0e7",  // 41 - 44
  "#c49bed",  // 44 - 47
  "#cb95f2"   // 47 - 48
];

// 💧 Dark Mode PWAT Levels (Inches)
const DARK_PWAT_LEVELS = [
    0.00, 0.05, 0.11, 0.16, 0.21, 0.26, 0.31, 0.37, 0.42, 0.47,
    0.55, 0.59, 0.63, 0.66, 0.70, 0.74, 0.78, 0.81, 0.85, 0.89,
    0.93, 0.96, 1.00, 1.04, 1.08, 1.11, 1.15, 1.19, 1.23, 1.26,
    1.30, 1.34, 1.38, 1.41, 1.45, 1.49, 1.53, 1.56, 1.60, 1.64,
    1.68, 1.71, 1.75, 1.79, 1.83, 1.86, 1.90, 1.94, 1.98, 2.01,
    2.05, 2.10, 2.15, 2.20, 2.25, 2.30, 2.35, 2.40, 2.45, 2.50,
    2.56, 2.62, 2.68, 2.75, 2.88, 3.00, 3.12, 3.25, 3.38, 3.50,
    6.00
];

// 💧 Dark Mode PWAT Hex Colors
const DARK_PWAT_HEX = [
    "#1c1a18", "#1e1b19", "#211d1a", "#24201c", "#26221d", "#29241f", "#2c2620", "#2f2a23", "#342e25", "#393328",
    "#194734", "#174b36", "#154e38", "#13533b", "#125c3f", "#0f6242", "#0c6945", "#097249", "#008855", "#008e5c",
    "#009462", "#009a69", "#00b087", "#00b59c", "#00bab0", "#00bfc3", "#00cdd4", "#00c2d9", "#00b8de", "#00ade2",
    "#0094f0", "#008ef3", "#0085f6", "#007cf8", "#0070fa", "#1c6cf8", "#3764f9", "#525df9", "#5752fa", "#684efa",
    "#7949fa", "#8a44fa", "#9246fa", "#a241fa", "#b23dfa", "#c238fa", "#cc33fa", "#d830fa", "#e52dfa", "#f129f1",
    "#fa2ae3", "#ff3c00", "#ff5500", "#ff6a00", "#ff7d00", "#ff9100", "#ffb300", "#ffcc11", "#ffe522", "#ffee55",
    "#fff377", "#fff799", "#fffbba", "#ffffff", "#eaccff", "#cb94ff", "#ab5cff", "#8624ff", "#5e00e0", "#3c00aa"
];

// 📊 Dark Mode 500mb Height Anomaly Levels (Meters)
const DARK_ANOM_LEVELS = [
  -450, -441, -432, -423, -414, -405, -378, -333, -306, -288, -279, -270,
  -261, -243, -234, -225, -207, -198, -189, -180, -171, -162, -153, -144,
  -135, -126, -117, -108, -99, -90, -81, -72, -63, -54, -45, -36, -27, -18,
  18, 27, 36, 54, 63, 72, 81, 90, 99, 108, 126, 135, 144, 153, 162, 171,
  180, 189, 198, 207, 216, 225, 234, 252, 261, 270, 279, 288, 297, 306,
  315, 324, 333, 342, 351, 378, 414, 423, 432, 441, 450
];

// 📊 Dark Mode 500mb Height Anomaly Colors
const DARK_ANOM_COLORS = [
  "#E8FDFF", "#E0FCFF", "#D8FBFF", "#D0FAFF", "#C8F9FF", "#C0F8FF",
  "#B8F7FF", "#B1F5FD", "#AAF3FD", "#A3F2FC", "#9BF1FB", "#94F0FA",
  "#89EBF7", "#7AE3F1", "#6BDCEB", "#5AD4E5", "#47CDDF", "#35C4D9",
  "#31B9D0", "#36AEC6", "#3AA4BC", "#3D99B1", "#3E8FA9", "#3E89A5",
  "#3E86A3", "#3E82A0", "#3F7D9C", "#407998", "#417695", "#427292",
  "#456F8E", "#476B8B", "#486588", "#4B5F85", "#4E5B81", "#53567F",
  "#57517C",
  "transparent", // center bin (-18 to 18)
  "#5F4977", "#634674", "#664372", "#694070", "#6C3D6E", "#703B6B",
  "#753968", "#793766", "#7D3463", "#803260", "#84315E", "#892F5B",
  "#8D2C58", "#922955", "#972852", "#9E264F", "#BB2555", "#CD245D",
  "#D92462", "#E02466", "#E62669", "#EB3571", "#EF4C7E", "#F35F8B",
  "#F67098", "#F980A6", "#FC8FB4", "#FD99BC", "#FE9EC0", "#FEA3C5",
  "#FEA7C9", "#FFACCC", "#FFB1D0", "#FFB6D4", "#FFBCD9", "#FFC4DD",
  "#FFCCE1", "#FFD3E6", "#FFDBEA", "#FFE2EF"
];

const DARK_ANOM_BELOW = "#FD97BB";
const DARK_ANOM_ABOVE = "#90EFFA";

// 💨 Dark Mode 250mb Wind Speed Levels (kts)
const DARK_W250_LEVELS = [
    20.0, 23.5, 27.0, 30.5, 34.0, 37.5, 41.0, 44.5,
    48.0, 51.5, 55.0, 58.5, 62.0, 65.5, 69.0, 72.5,
    76.0, 79.5, 83.0, 86.5, 90.0, 93.5, 97.0, 100.5,
    104.0, 107.5, 111.0, 114.5, 118.0, 121.5, 125.0, 128.5,
    132.0, 135.5, 139.0, 142.5, 146.0, 150.0, 154.0, 158.0,
    162.0, 166.0, 170.0, 174.0, 178.0, 182.0, 186.0, 190.0,
    194.0, 198.0, 202.0, 206.0, 210.0, 214.0, 218.0, 222.0,
    226.0, 230.0, 234.0, 238.0, 242.0, 246.0, 250.0, 254.0
];

// 💨 Dark Mode 250mb Wind Speed Hex Colors
const DARK_W250_COLORS = [
    "#0d0d0d", "#111928", "#162543", "#1a315e",
    "#1f3d79", "#234994", "#2755af", "#2c62ca",
    "#4074d1", "#5486d8", "#6999de", "#7dace5",
    "#91beeb", "#a6d1f2", "#bae4f8", "#bdd1f5",
    "#bebcf2", "#c0a6ee", "#c191ea", "#c27be6",
    "#c366e2", "#c450de", "#c442d4", "#c13dc3",
    "#be38b1", "#bb33a0", "#b82e8e", "#bc297f",
    "#c0246f", "#c41f5f", "#c81a50", "#cd1d49",
    "#d42449", "#da2c48", "#e13347", "#e73d42",
    "#eb4d32", "#ef5d22", "#f36d12", "#f67c03",
    "#f88d0f", "#f99d22", "#fbad34", "#fcbd47",
    "#fcc344", "#fcc83f", "#fdcc39", "#fdd134",
    "#fdd52e", "#feda29", "#fede23", "#fee31e",
    "#fee718", "#ffec13", "#fff00d", "#fff312",
    "#fff425", "#fff537", "#fff64a", "#fff75c",
    "#fff86f", "#fff982", "#fffa94", "#fffba7"
];

// ⚡ Dark Mode Surface-Based CAPE Levels (J/kg)
const DARK_CAPE_LEVELS = [
    0, 25, 65, 120, 180, 245, 315, 390, 470, 555, 645, 740, 800, 935, 1035, 1140, 1245, 1355, 1475, 1590, 1705, 1825, 1950, 2115, 2200, 2335, 2465, 2595, 2730, 2870, 3005, 3145, 3295, 3440, 3585, 3735, 3880, 4030, 4185, 4345, 4505, 4660, 4820, 4980, 5140, 5305, 5475, 5585, 5645, 5810, 5980, 6080, 6150, 6320, 6495, 6680, 6855, 7030, 7210, 7385, 7570, 7750, 7945, 8130, 8315, 8500
];

// ⚡ Dark Mode Surface-Based CAPE Hex Colors
const DARK_CAPE_COLORS = [
    "#0a0b10", "#101424", "#141d3a", "#162752", "#17326b", "#153e85", "#114ba0", "#0759bc", "#0069d9", "#267eed", "#4fa2fa", "#73beff", "#99d5ff", "#89b3f7", "#7b92f0", "#7270ea", "#704ee3", "#7126dc", "#7c00d6", "#8f00cf", "#a300c7", "#b800be", "#cd00b2", "#e100a4", "#eb1297", "#f3288a", "#f93d7c", "#fd516f", "#ff6561", "#ff7854", "#ff8b46", "#ff9d37", "#ffa32d", "#ffa922", "#ffae14", "#ffb400", "#ffbe00", "#ffc700", "#ffd100", "#ffda00", "#ffe400", "#ffed00", "#fff600", "#ffff26", "#ffff54", "#ffff7a", "#ffff9e", "#ffffc2", "#ffffe0", "#f3fff0", "#e1ffe6", "#ccffdd", "#b3ffd5", "#99ffce", "#7fffca", "#5cffc9", "#2effcb", "#00ffd1", "#00f5cb", "#00ecc6", "#00e2bf", "#00d9b9", "#00cfb2", "#00c6ac", "#00bda6", "#00b39f"
];

// 💨 Dark Mode 500mb Wind Speed Levels (kts)
const DARK_W500_LEVELS = [
    16.0, 17.5, 19.0, 20.5, 22.0, 23.5, 25.0, 26.5, 28.0, 29.5, 31.0, 32.5, 34.0, 35.5, 37.0, 38.5, 40.0, 41.5, 43.0, 44.5, 46.0, 47.5, 49.0, 50.5, 52.0, 53.5, 55.0, 56.5, 58.0, 59.5, 61.0, 62.5, 64.0, 65.5, 67.0, 68.5, 70.0, 72.0, 74.0, 76.0, 78.0, 80.0, 82.0, 84.0, 86.0, 88.0, 90.0, 92.0, 94.0, 96.0, 98.0, 100.0, 102.0, 104.0, 106.0, 108.0, 110.0, 113.0, 116.0, 119.0, 122.0, 125.0, 128.0, 131.0, 134.0, 137.0, 140.0, 143.0, 146.0, 149.0, 152.0, 155.0, 158.0, 161.0, 164.0, 167.0, 170.0, 173.0, 176.0, 180.0
];

// 💨 Dark Mode 500mb Wind Speed Colors
const DARK_W500_COLORS = [
    "#0d0d0d", "#111928", "#162543", "#1a315e", "#1f3d79", "#234994", "#2755af", "#2c62ca", "#4074d1", "#5486d8", "#6999de", "#7dace5", "#91beeb", "#a6d1f2", "#bae4f8", "#bdd1f5", "#bebcf2", "#c0a6ee", "#c191ea", "#c27be6", "#c366e2", "#c450de", "#c442d4", "#c13dc3", "#be38b1", "#bb33a0", "#b82e8e", "#bc297f", "#c0246f", "#c41f5f", "#c81a50", "#cd1d49", "#d42449", "#da2c48", "#e13347", "#e73d42", "#eb4d32", "#ef5d22", "#f36d12", "#f67c03", "#f88d0f", "#f99d22", "#fbad34", "#fcbd47", "#fcc344", "#fcc83f", "#fdcc39", "#fdd134", "#fdd52e", "#feda29", "#fede23", "#fee31e", "#fee718", "#ffec13", "#fff00d", "#fff312", "#fff425", "#fff537", "#fff64a", "#fff75c", "#fff86f", "#fff982", "#fffa94", "#fffba7", "#fffcb9", "#fffccc", "#fffdde", "#fffef1", "#fefafa", "#fae3e3", "#f6cdcd", "#f1b7b7", "#eda1a1", "#e98b8b", "#e57474", "#e05e5e", "#dc4848", "#d83232", "#d12626", "#c82222"
];

// 💨 Dark Mode 700mb / 850mb Wind Speed Levels (kts)
const DARK_W700_850_LEVELS = [
    5.0, 7.5, 10.0, 12.5, 15.0, 17.5, 20.0, 23.0, 26.0, 29.0, 32.0, 35.0, 38.0, 41.0, 44.0, 47.0, 50.0, 53.0, 56.0, 59.0, 62.0, 65.0, 68.0, 71.0, 74.0, 77.0, 80.0, 83.0, 86.0, 89.0, 92.0, 95.0, 98.0, 101.0, 104.0, 107.0, 110.0, 113.0, 116.0, 119.0, 122.0, 125.0
];

const DARK_W700_850_COLORS = [
    "#0d0d0d", "#111928", "#162543", "#1a315e", "#1f3d79", "#234994", "#2755af", "#2c62ca", "#4074d1", "#6999de", "#bebcf2", "#c0a6ee", "#c191ea", "#c27be6", "#c366e2", "#c450de", "#c442d4", "#c13dc3", "#be38b1", "#bb33a0", "#b82e8e", "#bc297f", "#c0246f", "#c41f5f", "#c81a50", "#cd1d49", "#e13347", "#e73d42", "#eb4d32", "#ef5d22", "#f36d12", "#f67c03", "#f88d0f", "#f99d22", "#fbad34", "#fcbd47", "#fdcc39", "#fdd134", "#fdd52e", "#feda29", "#fede23", "#fee31e"
];

// 💨 Dark Mode 925mb Wind Speed Levels (kts)
const DARK_W925_LEVELS = [
    1.0, 3.0, 5.0, 7.5, 10.0, 12.5, 15.0, 17.5, 18.5, 19.5, 20.0, 23.0, 26.0, 29.0, 32.0, 35.0, 38.0, 41.0, 44.0, 47.0, 50.0, 53.0, 56.0, 59.0, 62.0, 65.0, 68.0, 71.0, 74.0, 77.0, 80.0, 83.0, 86.0, 89.0, 92.0, 95.0, 98.0, 101.0, 104.0, 107.0, 110.0, 115.0
];

const DARK_W925_COLORS = [
    "#0d0d0d", "#111928", "#162543", "#1a315e", "#1f3d79", "#234994", "#2755af", "#2c62ca", "#4074d1", "#6999de", "#bebcf2", "#c0a6ee", "#c191ea", "#c27be6", "#c366e2", "#c450de", "#c442d4", "#c13dc3", "#be38b1", "#bb33a0", "#b82e8e", "#bc297f", "#c0246f", "#c41f5f", "#c81a50", "#cd1d49", "#e13347", "#e73d42", "#eb4d32", "#ef5d22", "#f36d12", "#f67c03", "#f88d0f", "#f99d22", "#fbad34", "#fcbd47", "#fdcc39", "#fdd134", "#fdd52e", "#feda29", "#fede23", "#fee31e"
];

/**
 * 🌟 WebGL Dynamic Breakpoint Step Interpolator
 * Replicates arbitrary breakpoint curves into a 256-color GPU lookup texture
 */
function createNonLinearPrecipPalette(levels, colors, valPoints = [0.0, 1.0, 30.0], bytePoints = [0, 100, 255], numEntries = 256) {
    const palette = [];
    for (let i = 0; i < numEntries; i++) {
        // 🌟 Piecewise segment interpolation matching parameters.json
        let physicalVal = valPoints[0];
        for (let j = 0; j < bytePoints.length - 1; j++) {
            if (i >= bytePoints[j] && i <= bytePoints[j + 1]) {
                const t = (i - bytePoints[j]) / (bytePoints[j + 1] - bytePoints[j]);
                physicalVal = valPoints[j] + t * (valPoints[j + 1] - valPoints[j]);
                break;
            }
        }
        
        let colorIdx = -1;
        for (let k = 0; k < levels.length - 1; k++) {
            if (physicalVal >= levels[k] && physicalVal < levels[k + 1]) {
                colorIdx = k;
                break;
            }
            if (physicalVal >= levels[levels.length - 1]) {
                colorIdx = colors.length - 1;
            }
        }
        if (colorIdx === -1) {
            palette.push("transparent");
        } else {
            palette.push(colors[colorIdx] || colors[colors.length - 1]);
        }
    }
    return palette;
}

/**
 * 🌟 Linear Diverging Palette Interpolator for Height Anomalies (-350m to +350m)
 */
function createAnomalyPalette(levels, colors, belowColor, aboveColor, minVal = -450.0, maxVal = 450.0, numEntries = 256) {
    const palette = [];
    for (let i = 0; i < numEntries; i++) {
        const physicalVal = minVal + (i / (numEntries - 1)) * (maxVal - minVal);

        if (physicalVal < levels[0]) {
            palette.push(belowColor);
            continue;
        }
        if (physicalVal >= levels[levels.length - 1]) {
            palette.push(aboveColor);
            continue;
        }

        let colorIdx = 0;
        for (let k = 0; k < levels.length - 1; k++) {
            if (physicalVal >= levels[k] && physicalVal < levels[k + 1]) {
                colorIdx = k;
                break;
            }
        }
        palette.push(colors[colorIdx] || colors[colors.length - 1]);
    }
    return palette;
}

export const PRECIP_PALETTE = createNonLinearPrecipPalette(
    DARK_PRECIP_LEVELS, 
    DARK_PRECIP_HEX, 
    [0.0, 1.0, 10.0, 30.0],
    [0, 100, 200, 255], 
    256
);

export const ASNOW1HR3_PALETTE = createNonLinearPrecipPalette(
    DARK_ASNOW1HR3_LEVELS,
    SNOW_RADAR_GLOW,
    [0.0, 0.1, 0.5, 1.0, 3.0, 10.0],
    [0, 50, 110, 160, 210, 255],
    256
);

export const ASNOW_PALETTE = createNonLinearPrecipPalette(
    DARK_ASNOW_LEVELS,
    SNOW_RADAR_GLOW,
    [0.0, 1.0, 10.0, 50.0],
    [0, 100, 200, 255], 
    256
);

export const CAPE_PALETTE = createNonLinearPrecipPalette(
    DARK_CAPE_LEVELS,
    DARK_CAPE_COLORS,
    [0.0, 10000.0],
    [0, 255],
    256
);

export const Z500_ANOM_PALETTE = createAnomalyPalette(
    DARK_ANOM_LEVELS,
    DARK_ANOM_COLORS,
    DARK_ANOM_BELOW,
    DARK_ANOM_ABOVE,
    -450.0,
    450.0,
    256
);

function generateGrLevelxPalette(rawText, minVal, maxVal, numEntries = 256) {
    const lines = rawText.trim().split('\n');
    const stops = [];
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('Color:')) continue;
        const parts = trimmed.replace('Color:', '').trim().split(/\s+/).map(Number);
        if (parts.length >= 4) {
            stops.push({
                val: parts[0],
                color: `#${toHex(parts[1])}${toHex(parts[2])}${toHex(parts[3])}`
            });
        }
    }
    stops.sort((a, b) => a.val - b.val);
    if (stops.length === 0) return Array(numEntries).fill('#ffffff');

    const palette = [];
    for (let i = 0; i < numEntries; i++) {
        const v = minVal + (i / (numEntries - 1)) * (maxVal - minVal);
        if (v <= stops[0].val) {
            palette.push(stops[0].color);
            continue;
        }
        if (v >= stops[stops.length - 1].val) {
            palette.push(stops[stops.length - 1].color);
            continue;
        }
        let c = stops[0].color;
        for (let j = 0; j < stops.length - 1; j++) {
            if (v >= stops[j].val && v < stops[j + 1].val) {
                c = stops[j].color;
                break;
            }
        }
        palette.push(c);
    }
    return palette;
}

const RAW_IVT_DARK = `
Color: 20 22 22 34
Color: 30 25 27 48
Color: 40 27 33 66
Color: 50 29 43 92
Color: 60 31 58 138
Color: 80 26 79 165
Color: 100 21 101 192
Color: 125 16 124 201
Color: 150 10 148 209
Color: 175 36 176 213
Color: 200 63 203 216
Color: 225 123 227 222
Color: 250 85 23 127
Color: 300 120 24 154
Color: 350 156 23 158
Color: 400 177 45 147
Color: 450 196 66 138
Color: 500 216 87 107
Color: 550 227 103 89
Color: 600 238 123 73
Color: 700 248 149 64
Color: 800 247 174 56
Color: 900 245 200 48
Color: 1000 242 225 40
Color: 1250 240 249 33
Color: 1500 245 251 99
Color: 1750 249 252 160
Color: 2000 252 253 208
Color: 2500 255 255 255
`;

export const IVT_DARK_PALETTE = generateGrLevelxPalette(RAW_IVT_DARK, 20, 2700, 256);
IVT_DARK_PALETTE[0] = 'transparent';

const TEMP_ADV_DARK_STOPS = [
    [-999, "#dcf0ff"], [-5, "#a6d4ff"], [-4.5, "#74b8ff"], [-4, "#4b9bf7"],
    [-3.5, "#2f7fe8"], [-3, "#2067cf"], [-2.5, "#1a53b0"], [-2, "#17428f"],
    [-1.5, "#14336f"], [-1, "#122650"], [-0.5, "#12131c"], [0.5, "#3a0f16"],
    [1, "#560f18"], [1.5, "#75101b"], [2, "#95121e"], [2.5, "#b51622"],
    [3, "#d11f29"], [3.5, "#e83a3a"], [4, "#f76058"], [4.5, "#ff8c80"],
    [5, "#ffc4bc"]
];

export const TEMP_ADV_DARK_PALETTE = createStoppedPalette(TEMP_ADV_DARK_STOPS, -15, 15, 256);

function scaleRawPalette(rawText, factor) {
    return rawText.replace(/(Color:\s*)([\d.-]+)/g, (_, prefix, num) => `${prefix}${(Number(num) * factor).toFixed(2)}`);
}

export const MT_DEEP_DARK_PALETTE = generateGrLevelxPalette(scaleRawPalette(RAW_IVT_DARK, 2000 / 2700), 0, 2000, 256);
MT_DEEP_DARK_PALETTE[0] = 'transparent';

export const MT_MID_DARK_PALETTE = generateGrLevelxPalette(scaleRawPalette(RAW_IVT_DARK, 1200 / 2700), 0, 1200, 256);
MT_MID_DARK_PALETTE[0] = 'transparent';

// 📈 Dark Mode Q-Vector Palette (uses all dark-mode IVT colors scaled to 0-600, transparent < 25)
export const QVEC_DARK_PALETTE = generateGrLevelxPalette(scaleRawPalette(RAW_IVT_DARK, 600 / 2700), 0, 600, 256).map(
    (c, i) => ((i / 255) * 600 < 25 ? 'transparent' : c)
);

// 📈 Dark Mode Q-Vector Divergence Palette (-16..16, transparent ±1.5; negative=ascent/warm, positive=subsidence/cool)
const QDIV_SCALE_DARK = [
    [-16, "#fce7f3"], [-12, "#f472b6"], [-9, "#f43f5e"], [-6.5, "#ef4444"],
    [-4.5, "#f97316"], [-3.0, "#fbbf24"], [-1.5, "#713f12"],
    [-1.2, "transparent"],
    [1.5, "#172554"], [3.0, "#1e3a8a"], [4.5, "#1d4ed8"], [6.5, "#0284c7"],
    [9, "#06b6d4"], [12, "#67e8f9"], [16, "#cffafe"]
];
export const QDIV_DARK_PALETTE = createStoppedPalette(QDIV_SCALE_DARK, -16, 16, 256);

// ☁️ Dark Mode Cloud Cover Palette (0-100%: deep sky blue -> soft white -> dark grey)
const CLOUD_COVER_DARK_COLORS = [
    "#1D5A9E", //   0% clear sky blue (dark mode tuned)
    "#2F7EC4", // ~14%
    "#6EB0E6", // ~29%
    "#E2E8F0", // ~43% soft cloud white
    "#CBD5E1", // ~57%
    "#94A3B8", // ~71%
    "#475569", // ~86%
    "#1E293B"  // 100% dark overcast grey
];
export const CLOUD_COVER_DARK_PALETTE = createSmoothLinearPalette(CLOUD_COVER_DARK_COLORS, 256);

// 🌌 Dark Mode Vertical Velocity & EPV Palette (Black Carbon purple <-> Organic Carbon orange/cream)
const OMEGA_SEPV_DARK_COLORS = [
    "#ffffff", "#f5c2ff", "#d97ef2", "#a841d6", "#6e22a3", "#3c146d", "#1d0a40",
    "#0b041e",
    "#2c0d2e", "#5c1934", "#942b2d", "#cb4c2a", "#ee7f3c", "#fdbb68", "#fff2bf"
];

function createSmoothDivergingPalette(hexColors, numEntries = 256, gamma = 1.0, saturateFrac = 1.0) {
    const rgb = hexColors.map((h) => {
        const clean = h.replace('#', '');
        return [
            parseInt(clean.slice(0, 2), 16),
            parseInt(clean.slice(2, 4), 16),
            parseInt(clean.slice(4, 6), 16)
        ];
    });
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    const center = (numEntries - 1) / 2;
    const maxStop = rgb.length - 1;
    return Array.from({ length: numEntries }, (_, i) => {
        const rawT = (i - center) / center;
        const t = Math.max(-1, Math.min(1, rawT / saturateFrac));
        const u = Math.sign(t) * Math.pow(Math.abs(t), gamma);
        const pos = ((u + 1) / 2) * maxStop;
        const lo = Math.floor(pos);
        const hi = Math.min(maxStop, lo + 1);
        const f = pos - lo;
        const r = rgb[lo][0] + (rgb[hi][0] - rgb[lo][0]) * f;
        const g = rgb[lo][1] + (rgb[hi][1] - rgb[lo][1]) * f;
        const b = rgb[lo][2] + (rgb[hi][2] - rgb[lo][2]) * f;
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    });
}

// Vertical velocity (±50 inside ±70 encoding, smooth quick ramp)
export const OMEGA_DARK_PALETTE = createSmoothDivergingPalette(OMEGA_SEPV_DARK_COLORS, 256, 0.7, 50.0 / 70.0);
// Saturated EPV (±4 inside ±8 encoding, smooth quick ramp)
export const SEPV_DARK_PALETTE = createSmoothDivergingPalette(OMEGA_SEPV_DARK_COLORS, 256, 0.6, 4.0 / 8.0);
// Height Anomalies (same Black Carbon purple <-> Organic Carbon orange/cream scale)
export const Z500_ANOM_GLOW_DARK_PALETTE = createSmoothDivergingPalette(OMEGA_SEPV_DARK_COLORS, 256, 0.85, 450.0 / 500.0);
export const Z100_ANOM_GLOW_DARK_PALETTE = createSmoothDivergingPalette(OMEGA_SEPV_DARK_COLORS, 256, 0.85, 900.0 / 1000.0);

const RH_SCALE_DARK = [
    [0, "#5d626b"], [2, "#4f535c"], [4, "#45464a"], [6, "#3f3a37"],
    [8, "#554235"], [10, "#6b4a33"], [12, "#785336"], [14, "#865c3a"],
    [16, "#93653d"], [18, "#976940"], [20, "#906640"], [22, "#8a6342"],
    [24, "#846042"], [26, "#7d5d44"], [28, "#755942"], [30, "#6c533f"],
    [32, "#634d3c"], [34, "#594638"], [36, "#504035"], [38, "#463a31"],
    [40, "#3d342e"], [42, "#39322e"], [44, "#35312d"], [46, "#322f2d"],
    [48, "#2e2d2d"], [50, "#2a2c2c"], [52, "#262a2c"], [54, "#2a3230"],
    [56, "#2d3a34"], [58, "#304139"], [60, "#34493d"], [62, "#3c5847"],
    [64, "#446652"], [66, "#4c755c"], [68, "#548466"], [70, "#4e8977"],
    [72, "#488e87"], [74, "#429398"], [76, "#3f93a4"], [78, "#3f8cae"],
    [80, "#3f86b6"], [82, "#3f7fc0"], [84, "#4279c5"], [86, "#4872c7"],
    [88, "#4f6cc9"], [90, "#5565cb"], [92, "#615fcb"], [94, "#725aca"],
    [96, "#8455c8"], [98, "#a268d7"], [100, "#c07ae6"]
];

export const RH_DARK_PALETTE = createStoppedPalette(RH_SCALE_DARK, 0, 100, 256);

const RAW_T850_ANOM_DARK = `
Color: -35.694 230 254 246
Color: -34.11018 230 254 246
Color: -34.092 214 253 240
Color: -32.36418 214 253 240
Color: -32.346 198 252 233
Color: -30.60018 198 252 233
Color: -30.582 167 244 226
Color: -27.72018 167 244 226
Color: -27.702 103 219 220
Color: -24.28218 103 219 220
Color: -24.264 57 197 215
Color: -22.44618 57 197 215
Color: -22.428 45 185 214
Color: -21.56418 45 185 214
Color: -21.546 34 173 212
Color: -19.81818 34 173 212
Color: -19.8 18 156 210
Color: -17.98218 18 156 210
Color: -17.964 11 144 208
Color: -17.10018 11 144 208
Color: -17.082 13 137 205
Color: -16.14618 13 137 205
Color: -16.128 14 130 202
Color: -15.26418 14 130 202
Color: -15.246 16 123 200
Color: -14.38218 16 123 200
Color: -14.364 17 116 197
Color: -13.51818 17 116 197
Color: -13.5 19 109 195
Color: -12.54618 19 109 195
Color: -12.528 21 102 192
Color: -11.68218 21 102 192
Color: -11.664 22 95 185
Color: -10.80018 22 95 185
Color: -10.782 24 89 177
Color: -9.91818 24 89 177
Color: -9.9 25 83 169
Color: -8.96418 25 83 169
Color: -8.946 27 76 161
Color: -8.08218 27 76 161
Color: -8.064 28 70 153
Color: -7.20018 28 70 153
Color: -7.182 30 63 145
Color: -6.33618 30 63 145
Color: -6.318 31 57 135
Color: -5.36418 31 57 135
Color: -5.346 29 51 119
Color: -4.48218 29 51 119
Color: -4.464 28 46 104
Color: -3.61818 28 46 104
Color: -3.6 27 41 88
Color: -2.64618 27 41 88
Color: -2.628 25 35 72
Color: -1.78218 25 35 72
Color: -1.764 24 30 57
Color: -0.90018 24 30 57
Color: -0.882 22 22 34
Color: 0.93582 22 22 34
Color: 0.954 37 22 55
Color: 1.81782 37 22 55
Color: 1.836 46 22 69
Color: 2.69982 46 22 69
Color: 2.718 55 23 83
Color: 3.56382 55 23 83
Color: 3.582 65 23 97
Color: 4.53582 65 23 97
Color: 4.554 74 23 111
Color: 5.41782 74 23 111
Color: 5.436 84 23 125
Color: 6.28182 84 23 125
Color: 6.3 94 23 131
Color: 7.16382 94 23 131
Color: 7.182 105 23 136
Color: 8.11782 105 23 136
Color: 8.136 115 23 140
Color: 8.99982 115 23 140
Color: 9.018 126 23 145
Color: 9.88182 126 23 145
Color: 9.9 142 23 152
Color: 11.71782 142 23 152
Color: 11.736 158 25 157
Color: 12.59982 158 25 157
Color: 12.618 166 34 149
Color: 13.46382 166 34 149
Color: 13.482 180 49 138
Color: 15.29982 180 49 138
Color: 15.318 193 63 126
Color: 16.18182 193 63 126
Color: 16.2 202 72 119
Color: 17.06382 202 72 119
Color: 17.082 211 82 111
Color: 18.01782 211 82 111
Color: 18.036 218 92 104
Color: 18.89982 218 92 104
Color: 18.918 223 101 97
Color: 19.78182 223 101 97
Color: 19.8 228 110 91
Color: 20.64582 228 110 91
Color: 20.664 233 119 84
Color: 21.61782 233 119 84
Color: 21.636 238 129 78
Color: 22.49982 238 129 78
Color: 22.518 242 138 72
Color: 23.36382 242 138 72
Color: 23.382 248 154 62
Color: 25.21782 248 154 62
Color: 25.236 245 184 53
Color: 26.96382 245 184 53
Color: 26.982 243 213 44
Color: 28.72782 243 213 44
Color: 28.746 240 244 35
Color: 30.65382 240 244 35
Color: 30.672 244 250 82
Color: 32.39982 244 250 82
Color: 32.418 248 251 137
Color: 34.14582 248 251 137
`;

export const T850_ANOM_DARK_PALETTE = generateGrLevelxPalette(RAW_T850_ANOM_DARK, -36.0, 36.0, 256);

const DARK_PWAT_ANOM_COLORS = [
    "#FFF3DC", "#FDEED2", "#FBE8C8", "#F9E3BE", "#F7DEB4", "#F5D9AA",
    "#F2D3A0", "#F0CE96", "#EDC88E", "#EAC286", "#E7BC7E", "#E4B576",
    "#E1AF6E", "#DDA966", "#DAA25E", "#D59C58", "#CF9653", "#C9904E",
    "#C38A49", "#BD8344", "#B77D3F", "#B1773A", "#A87036", "#9D6832",
    "#92602F", "#87582B", "#7C5028", "#704824", "#654021", "#5A391E",
    "#4D311B", "#412A19", "#352216", "#291B14", "#1C1411", "#100C0F",
    "#04050C", "transparent",
    "#04050C", "#060D21", "#091635", "#0B1E4A", "#0E265F", "#102F73",
    "#133788", "#153F9C", "#1747AE", "#1A4DB6", "#1C53BD", "#1F59C4",
    "#215FCC", "#2465D3", "#266BDA", "#2970E2", "#2C77E7", "#327DEA",
    "#3783EE", "#3D8AF1", "#4290F4", "#4897F7", "#4D9DFB", "#53A3FE",
    "#5BAAFF", "#66B0FF", "#70B6FF", "#7ABCFF", "#85C2FF", "#8FC8FF",
    "#9ACFFF", "#A4D5FF", "#AEDAFF", "#B8DFFF", "#C3E3FF", "#CDE8FF",
    "#D7EDFF", "#E1F2FF", "#ECF6FF", "#F6FBFF"
];

// Scale DARK_ANOM_LEVELS to match PWAT Anomaly (-2.0 .. +2.0 inches)
const DARK_PWAT_ANOM_LEVELS = DARK_ANOM_LEVELS.map(v => (v / 450.0) * 2.0);
export const DARK_PWAT_ANOM_PALETTE = createAnomalyPalette(
    DARK_PWAT_ANOM_LEVELS,
    DARK_PWAT_ANOM_COLORS,
    "#FFF3DC",
    "#F6FBFF",
    -2.0,
    2.0,
    256
);

// Scale DARK_ANOM_LEVELS to match Multi-day Precip Anomaly (-4.0 .. +4.0 inches)
const DARK_PRECIP_ANOM_LEVELS = DARK_ANOM_LEVELS.map(v => (v / 450.0) * 4.0);
export const DARK_PRECIP_ANOM_PALETTE = createAnomalyPalette(
    DARK_PRECIP_ANOM_LEVELS,
    DARK_PWAT_ANOM_COLORS,
    "#FFF3DC",
    "#F6FBFF",
    -4.0,
    4.0,
    256
);

// Height Anomaly stretched to +/- 1000m for 100mb and 50mb
const DARK_Z100_ANOM_LEVELS = DARK_ANOM_LEVELS.map(v => (v / 450.0) * 1000.0);
export const Z100_ANOM_DARK_PALETTE = createAnomalyPalette(
    DARK_Z100_ANOM_LEVELS,
    DARK_ANOM_COLORS,
    DARK_ANOM_BELOW,
    DARK_ANOM_ABOVE,
    -1000.0,
    1000.0,
    256
);

export const PRATE_PALETTE = LIGHT_PRATE_PALETTE;

// 💧 Dark Mode PWAT Palette (0.0" -> 4.0" piecewise mapped matching parameters.json)
export const PWAT_PALETTE = createNonLinearPrecipPalette(
    DARK_PWAT_LEVELS,
    DARK_PWAT_HEX,
    [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0],
    [0, 32, 64, 96, 128, 160, 192, 255],
    256
);

// 💨 Dark Mode 250mb & 300mb Wind Speed Palette
export const W250_PALETTE = createNonLinearPrecipPalette(
    DARK_W250_LEVELS,
    DARK_W250_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 💨 Dark Mode 500mb Wind Speed Palette
export const W500_PALETTE = createNonLinearPrecipPalette(
    DARK_W500_LEVELS,
    DARK_W500_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 💨 Dark Mode 700mb & 850mb Wind Speed Palette
export const W700_850_PALETTE = createNonLinearPrecipPalette(
    DARK_W700_850_LEVELS,
    DARK_W700_850_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 💨 Dark Mode 925mb Wind Speed Palette
export const W925_PALETTE = createNonLinearPrecipPalette(
    DARK_W925_LEVELS,
    DARK_W925_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 📈 Dark Mode 700-500mb Lapse Rate Anomaly Colors (±8 scale within ±10 range, discrete no-blend)
const DARK_LR_ANOM_COLORS = [
    "#C4B5FD", "#7C5CE6", "#4856D6", "#246EB9", "#19829C", "#1B6E73",
    "#1D524E", "#1B3B38", "#172826", "#14171D", "#2B2118", "#422F1B",
    "#5E3F1D", "#854D1E", "#AD531C", "#C44225", "#D1344A", "#E05A7A",
    "#FBCFE8"
];

export const DARK_LR_ANOM_PALETTE = createDivergingPalette(DARK_LR_ANOM_COLORS, 256, 0.65, 8.0 / 10.0);

/**
 * 🌟 Dynamic Palette Selector
 */
export function getPaletteForParameter(paramId, manifest = null) {
    const id = (paramId || '').toLowerCase();
    if (id === 'ivt') {
        return IVT_DARK_PALETTE;
    }
    if (id === 'mt_1000_700' || id === 'mt_850_500') {
        return MT_DEEP_DARK_PALETTE;
    }
    if (id === 'mt_850_700' || id === 'mt_700_500') {
        return MT_MID_DARK_PALETTE;
    }
    if (id === 'rh' || /^rh\d+$/.test(id) || id.includes('rh_') || id.includes('humidity')) {
        return RH_DARK_PALETTE;
    }
    if (id === 'qvec' || id.startsWith('qvec_')) {
        return QVEC_DARK_PALETTE;
    }
    if (id === 'qdiv' || id.startsWith('qdiv_')) {
        return QDIV_DARK_PALETTE;
    }
    if (id === 'tcc' || id === 'lcc' || id === 'mcc' || id === 'hcc' || id.includes('cloud')) {
        return CLOUD_COVER_DARK_PALETTE;
    }
    if (id === 'theta_2pvu') {
        return DYNAMIC_TROPOPAUSE_DARK_PALETTE;
    }
    if (id.startsWith('omega')) {
        return OMEGA_DARK_PALETTE;
    }
    if (id.startsWith('sepv')) {
        return SEPV_DARK_PALETTE;
    }
    if (id.startsWith('tadv_')) {
        return TEMP_ADV_DARK_PALETTE;
    }
    if (id === '2t' || id === '2d' || id === 'feels_like') {
        return TEMP_2M_PALETTE;
    }
    if (id === 'prate') {
        return PRATE_PALETTE;
    }
    if (id === 'asnow_1h' || id === 'asnow_3h' || id === 'asnow1hr3') {
        return ASNOW1HR3_PALETTE;
    }
    if (id === 'asnow' || id.startsWith('asnow') || id.includes('snow') || id.startsWith('kuchera') || id.startsWith('sdepth') || id === 'sf') {
        return ASNOW_PALETTE;
    }
    if (id === 't850_anom' || id === 't700_anom' || id === 't500_anom' || id === 't100_anom' || id === 't50_anom' || id === 't10_anom') {
        return T850_ANOM_DARK_PALETTE;
    }
    if (id === 'w100_anom' || id === 'w50_anom' || (id.startsWith('w') && id.endsWith('_anom'))) {
        return T850_ANOM_DARK_PALETTE;
    }
    if (id.includes('pwat_anom')) {
        return DARK_PWAT_ANOM_PALETTE;
    }
    if (id.startsWith('tp_') && id.endsWith('_anom')) {
        return DARK_PRECIP_ANOM_PALETTE;
    }
    if (id === 'lr700_500_anom') {
        return DARK_LR_ANOM_PALETTE;
    }
    if (id === 'z100_anom' || id === 'z50_anom') {
        return Z100_ANOM_GLOW_DARK_PALETTE;
    }
    if (id === 'z500_anom' || id === 'z850_anom' || id === 'z700_anom') {
        return Z500_ANOM_GLOW_DARK_PALETTE;
    }
    if (id.includes('anom')) {
        return Z500_ANOM_PALETTE;
    }
    if (id === 'tp' || id.startsWith('tp_') || id === 'precip' || id.includes('precip')) {
        return PRECIP_PALETTE;
    }
    if (id === 'pwat' || id.includes('pwat') || id === 'tcwv') {
        return PWAT_PALETTE;
    }
    if (id === 'pva' || id.includes('pva') || id === 'vo' || id.startsWith('vo') || id.includes('vort')) {
        return getLightPalette(id, manifest);
    }
    if (id === 'w250' || id === 'w300') {
        return W250_PALETTE;
    }
    if (id === 'w500' || id === 'w100' || id === 'w50' || id === 'w10_mb' || id === 'z500') {
        return W500_PALETTE;
    }
    if (id === 'w700' || id === 'w850') {
        return W700_850_PALETTE;
    }
    if (id === 'cape') {
        return CAPE_PALETTE;
    }
    if (id === 'w925' || id === 'gust10' || id === 'max_gust10') {
        return W925_PALETTE;
    }
    if (id.includes('wind')) {
        return W850_PALETTE;
    }
    return getLightPalette(paramId, manifest);
}

