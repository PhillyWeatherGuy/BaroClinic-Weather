import { stateManager } from '../core/stateManager.js';
import { DYNAMIC_TROPOPAUSE_PALETTE } from './dynamicTropopausePalettes.js';

export function valueToFahrenheit(val, unit = '') {
    if (val === undefined || isNaN(val)) return 0;
    const u = (unit || '').toLowerCase();
    if (val > 150) {
        // Kelvin (e.g. 216.4833 K = -70°F, 273.15 K = 32°F)
        return (val - 273.15) * (9 / 5) + 32;
    }
    if (u.includes('c') || u.includes('celsius')) {
        return (val * 9 / 5) + 32;
    }
    return val;
}

/**
 * 🌡️ Exact Temperature Palette (-58°F to 104°F)
 */
export const TEMP_COLORS = [
    "#2F1E68", "#3B2184", "#461D87", "#5A1087", "#5B1086", "#5A0F85", "#5A0F85", "#5A0F85",
    "#5C0F88", "#752180", "#822972", "#85296C", "#842970", "#812A6F", "#942674", "#AD267C",
    "#BA277E", "#B6277C", "#B4267E", "#B6277C", "#BB2777", "#DD3D8F", "#DF3C88", "#E03C8A",
    "#E03C8A", "#E03C8A", "#E03C8A", "#E03C8A", "#E03D88", "#E661AA", "#E066AA", "#EB69AF",
    "#EA6AAF", "#E869AD", "#E87DBA", "#E78FC4", "#E392C3", "#E491C1", "#E491C2", "#DD96C3",
    "#DCA5CD", "#D7A6CC", "#D7A6CC", "#D7A6CE", "#DAA5CE", "#D4A7CD", "#D0BAD7", "#C6C3DA",
    "#C7C2DD", "#C7C2DE", "#C5C6DF", "#C2CFE4", "#BDD1E4", "#BDD3E7", "#BDDAEB", "#B9DEEB",
    "#B6E1EC", "#B6E5EE", "#B3E8F1", "#B5EFF5", "#B1F1F6", "#AFF6F6", "#AAF2F2", "#A0E5E6",
    "#95D9DA", "#8BCCCE", "#80C0C1", "#77B4B6", "#6DA8A8", "#5B9493", "#518787", "#457877",
    "#3B6C6B", "#32605F", "#285452", "#1F4747", "#173D3D", "#264E4E", "#335A5B", "#456A6A",
    "#527373", "#5D7B7B", "#6C8789", "#768F91", "#84999B", "#94A4A4", "#A0ADAD", "#AEB6BA",
    "#B9C1BB", "#D2D0E6", "#332378", "#39208D", "#47227E", "#54216B", "#60235F", "#6B2553",
    "#7D283F", "#872B35", "#983533", "#A2423C", "#AD5956", "#BD706E", "#C68887", "#D59F9E",
    "#E1B4B2", "#EAC9C8", "#F3DCDB", "#F3E8E8", "#E6EAEA", "#D9EBEF", "#CFEDEC", "#B3DEEA",
    "#9ACAE8", "#73A2CE", "#6D92C1", "#6177AA", "#526096", "#51558F", "#6969A6", "#8989B7",
    "#A5A4A8", "#C0C19E", "#DFDF9C", "#FEFD92", "#FBEB76", "#F3D561", "#F1BE4D", "#EEAE40",
    "#F09D39", "#ED8B34", "#E97B30", "#E66A2C", "#E4632B", "#D15326", "#B9401E", "#9A2916",
    "#751913", "#671815", "#54211E", "#523528", "#594642", "#705E5D", "#836866", "#968278",
    "#B1857E", "#B2847F", "#B07F7C", "#AA7272", "#8D6262", "#8C6361", "#945F62", "#8A3D46",
    "#722746", "#70264E", "#584640", "#514745", "#404547", "#445354", "#36684C", "#357544",
    "#357643", "#418D4D", "#377347"
];

export const TEMP_STOPS_F = Array.from({ length: 163 }, (_, i) => -58 + i);

export const TEMP_MIN_F = -58.0;
export const TEMP_MAX_F = 104.0;
export const TEMP_TICKS_F = [-58.0, -40.0, -20.0, 0.0, 20.0, 32.0, 40.0, 60.0, 80.0, 100.0, 104.0];

export function tempToColorF(f) {
    if (f <= TEMP_STOPS_F[0]) return TEMP_COLORS[0];
    if (f >= TEMP_STOPS_F[TEMP_STOPS_F.length - 1]) return TEMP_COLORS[TEMP_COLORS.length - 1];

    const idx = Math.round(f) - TEMP_STOPS_F[0];
    return TEMP_COLORS[Math.max(0, Math.min(TEMP_COLORS.length - 1, idx))];
}

export function createTemperaturePalette(colors = TEMP_COLORS, stops = TEMP_STOPS_F, numEntries = 256, customManifest = null, customMinF = null, customMaxF = null) {
    let minF = customMinF;
    let maxF = customMaxF;

    if (minF === null || maxF === null) {
        const activeManifest = customManifest || stateManager.manifest;
        const activeConfig = stateManager.paramConfig;
        const scaling = activeManifest?.scaling || activeConfig?.scaling;
        const unit = (activeManifest?.unit || activeConfig?.unit || '').trim();

        if (scaling && scaling.min_val !== undefined && scaling.max_val !== undefined) {
            minF = valueToFahrenheit(Number(scaling.min_val), unit);
            maxF = valueToFahrenheit(Number(scaling.max_val), unit);
        } else {
            // Default backend range in parameters.json is 216.4833K (-70°F) to 327.5944K (130°F)
            minF = -70.0;
            maxF = 130.0;
        }
    }

    const minStop = stops[0];
    const maxStop = stops[stops.length - 1];

    return Array.from({ length: numEntries }, (_, index) => {
        const f = minF + (index / (numEntries - 1)) * (maxF - minF);
        if (f <= minStop) return colors[0];
        if (f >= maxStop) return colors[colors.length - 1];
        const idx = Math.round(f) - minStop;
        return colors[Math.max(0, Math.min(colors.length - 1, idx))];
    });
}

const TEMP_2M_COLORS = [
    "#E4E3E7", "#B3B1B7", "#ADACB5", "#A8A6B2", "#9E9DAC", "#9D9CAF", "#9897AE", "#9693AF",
    "#908BAB", "#8E89AC", "#8E85AC", "#887BA6", "#806D9E", "#8169A0", "#8367A2", "#8467A3",
    "#81659F", "#8164A0", "#795B9D", "#72539A", "#73539E", "#664393", "#5E378C", "#5B308B",
    "#5D3090", "#5C288E", "#5E2891", "#5E2690", "#5A1E8B", "#5C1C8B", "#591587", "#5A1286",
    "#570D81", "#570D81", "#570D81", "#570D81", "#5E0C7F", "#6D1485", "#701280", "#761581",
    "#78157F", "#821A81", "#85177B", "#921E80", "#941C7D", "#991F7E", "#9B1F7C", "#9C1E7C",
    "#9E1D7B", "#A3217D", "#A4217B", "#AE247B", "#B2247A", "#B6267B", "#B82579", "#BF287A",
    "#C22778", "#C7297A", "#CA2B79", "#D12D7A", "#D22C7A", "#D12B79", "#D5307E", "#D53280",
    "#D1317E", "#DF418E", "#E54B97", "#E44D98", "#E34F99", "#E859A1", "#E75FA5", "#EA68AC",
    "#E669AC", "#EA71B2", "#DE77B1", "#EB8FC5", "#E58EC2", "#E48FC3", "#E391C4", "#E193C4",
    "#DF97C6", "#DA98C5", "#D59AC4", "#D6A3C9", "#CDA6C6", "#C8AEC9", "#C2B2CA", "#BEB5CC",
    "#BDB8CF", "#C3BFD6", "#C3C0D8", "#C7C7DE", "#BEC3D9", "#C6D1E5", "#C1D2E5", "#BBD4E4",
    "#B9D9E8", "#B5DBE6", "#B8DFE9", "#B9E1EA", "#BCE4ED", "#BCE5EC", "#BDE7ED", "#BEE8EE",
    "#BCE5EB", "#B9E5EE", "#ABD9E4", "#A9D8E7", "#9DCDE0", "#94C3DA", "#8AB8D1", "#89B6CF",
    "#7DAAC1", "#699DAC", "#60939B", "#629392", "#608A85", "#648882", "#668683", "#678686",
    "#678686", "#678584", "#678685", "#688586", "#6D8789", "#6F868A", "#678584", "#678685",
    "#9EA1A8", "#A2A1A7", "#AFAFB4", "#AFAEB2", "#B3B1B4", "#551F80", "#552283", "#542182",
    "#572280", "#57237B", "#511C72", "#5B2374", "#622671", "#642668", "#662560", "#67255A",
    "#672558", "#672557", "#672557", "#672557", "#682555", "#6A254E", "#6B2544", "#6D253D",
    "#752635", "#782531", "#7A252C", "#802728", "#852822", "#89271B", "#8E2919", "#9A3520",
    "#9A381E", "#A1442A", "#A0482F", "#A04D38", "#9D513D", "#9E5745", "#9E5C4C", "#A56753",
    "#A76951", "#B5765D", "#B77760", "#B97A67", "#B47767", "#C58D80", "#B88477", "#C79591",
    "#D19F9E", "#D19F9D", "#D2A19D", "#D6A9A3", "#D6AFA6", "#DDBCB0", "#DCBFB1", "#DBBFB4",
    "#E1C9BE", "#E5D1C7", "#ECDAD2", "#E9DAD3", "#ECDEDA", "#F6E7E5", "#F7E7E6", "#F5E6E7",
    "#F3E7E7", "#EFE7E7", "#EBE8E8", "#E7E9E9", "#E3E9E9", "#E1EAEA", "#DDEBEC", "#D9EAEC",
    "#D6EAEC", "#D3EBEE", "#D0ECEE", "#CCEDEE", "#C8ECEE", "#C4EAEC", "#B2DDE7", "#AFDCEA",
    "#A4D2E4", "#9CCCE3", "#8EBEDD", "#8CBCE1", "#81B1DA", "#7BAAD6", "#719FCD", "#739FCD",
    "#6A94C2", "#6D92C2", "#6889B9", "#6684B6", "#607CAD", "#6079AB", "#5A71A2", "#586D9F",
    "#526395", "#535F93", "#4F578C", "#50548B", "#53558C", "#54558D", "#61619A", "#60619B",
    "#6C6CA8", "#7271AE", "#7E7DB7", "#7F7FB4", "#8988B8", "#8F8DB0", "#9D9AB3", "#A1A0AC",
    "#AEADAD", "#AFAFA4", "#BDBDA8", "#BEBF9F", "#CDCDA4", "#CFCE9A", "#DADA9E", "#E1E097",
    "#EFEF97", "#F5F490", "#FEFD91", "#FFFE8C", "#FAF27E", "#FCF07C", "#F8E874", "#FCE774",
    "#F7DD6A", "#F9DA68", "#F4D05E", "#F3CD5B", "#F0C654", "#F2C352", "#EFBB4B", "#EFB748",
    "#EBAF42", "#EFAF43", "#ECA63D", "#EDA13C", "#F19C3B", "#EF9838", "#EE9336", "#F09137",
    "#EC8A33", "#EC8632", "#EC8431", "#EC8232", "#E87B2F", "#E8772E", "#E8722E", "#E66C2C",
    "#E76B2C", "#E5682C", "#E4672B", "#E5652A", "#E5642C", "#E1612C", "#D45725", "#CD5124",
    "#C64B22", "#C44A24", "#B8401B", "#B13A1C", "#AA3319", "#A02A14", "#9C2816", "#962717",
    "#8A1F12", "#7E190F", "#73140B", "#6A160F", "#671A11", "#651B10", "#652011", "#622210",
    "#602515", "#5C2B1A", "#572E1D", "#523020", "#4F3526", "#4F3A2A", "#52412F", "#52452F",
    "#595039", "#5D5142", "#65574A", "#6A594D", "#736156", "#766359", "#7C675E", "#836E65",
    "#8D7771", "#8E7674", "#947E79", "#907C75", "#9D8980", "#A18D82", "#A68F85", "#AD8780",
    "#AB847E", "#A87F7A", "#A47976", "#A27574", "#A17272", "#9F6E6F", "#9F6C6E", "#9E6A6C",
    "#9B6569", "#996166", "#985E63", "#975B61", "#95575E", "#93545C", "#92515B", "#914E59",
    "#8F4A57", "#8D4755", "#8C4555", "#8C4356", "#873F52", "#833C50", "#803A4E", "#7E394D",
    "#7A374B", "#763449", "#733348", "#713246", "#6E3145", "#6B3144", "#663344", "#633644",
    "#5F3844", "#583D44", "#614C4E", "#5C5150", "#53504D", "#52544E", "#53544C", "#58594E",
    "#565B4E", "#5C6555", "#5A6452", "#5D6854", "#5F6D57", "#63755D", "#60765F", "#607B64",
    "#5F7C65", "#64856D", "#64856D", "#64856D", "#64856F", "#648572", "#668576", "#69867C",
    "#728982", "#7A8A86", "#909896"
];

export function createLinearPalette(colors, numEntries = 256) {
    return Array.from({ length: numEntries }, (_, index) => {
        const colorIndex = Math.round((index / (numEntries - 1)) * (colors.length - 1));
        return colors[colorIndex];
    });
}

export const TEMP_PALETTE = createTemperaturePalette(TEMP_COLORS, TEMP_STOPS_F);
export const TEMP_2M_PALETTE = createLinearPalette(TEMP_2M_COLORS);

// 🌧️ Matplotlib Light Mode Precip Levels (Inches)
const LIGHT_PRECIP_LEVELS = [
    0.01, 0.02, 0.05, 0.08, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 12, 14, 16, 20, 24, 50
];

// 🌧️ Matplotlib Light Mode Precip Hex Colors
const LIGHT_PRECIP_HEX = [
    "#d7d7d7", "#bebebe", "#a5a5a5", "#828282", "#c8ffbe", "#b4faaa", "#78f573", "#37d23c", "#1eb41e", "#0fa00f", "#1464d2", "#2882f0", "#50a5f5", "#96d2fa", "#e1ffff", "#fffcd2", "#fffaaa", "#ffe878", "#ffc03c", "#ffa000", "#ff6000", "#ff3200", "#e11400", "#c00000", "#a50000", "#870000", "#643c32", "#8c645a", "#b48c82", "#c8a096", "#f0dcd2", "#cfc8df", "#c0b6d6", "#9a89bc", "#8672af", "#685393", "#770077", "#8e008e", "#de00de", "#fb00fb", "#ff53ff", "#ff74ff", "#ff95ff"
];

const PRATE_LEVELS = [0.004, 0.015, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0, 10.0, 200.0];
const PRATE_COLORS = [
    "#b4e6a3", "#86d17f", "#5fc267", "#43ae5b", "#2f9a4e", "#25863f", "#1c7436", "#166030", "#104d28", "#0b3a1a",
    "#ffe103", "#ffbc03", "#ff8502", "#ff0000", "#c60000", "#960100", "#ff00ff", "#ac00ff", "#7c00ea", "#311b92", "#1a237e", "#01030a"
];

const FRZR_COLORS = [
    "#d9b4ce", "#dba8cb", "#dd9dc7", "#de92c2", "#de86bc", "#dd7bb5",
    "#dc71ad", "#da66a5", "#d75c9d", "#d45294", "#d0488a", "#cc3f80",
    "#c63676", "#c12d6d", "#ba2563", "#b31e59", "#ab184f", "#a31446",
    "#9a123e", "#911236", "#87142e", "#7c1628"
];

const SLEET_COLORS = [
    "#efb87c", "#e9ab6a", "#e39d59", "#dd9047", "#d88334", "#d17827",
    "#c96d19", "#c26207", "#ba5900", "#b15100", "#a84a00", "#a14300",
    "#993d00", "#923600", "#8c3000", "#862b00", "#812600", "#7d2000",
    "#791c00", "#731d06", "#6f1e0d", "#6b2013"
];

const SNOW_COLORS = [
    "#9cc2ea", "#7ea4e1", "#7396de", "#6c77d8",
    "#6d67d5", "#7447c9", "#7738bf", "#7a28b4",
    "#7f009c", "#7e008c", "#7e007e", "#7e0071", "#7f0066", "#81005c",
    "#c32777", "#e573a3", "#f5b0d0", "#fce3f3", "#fce3f3", 
    "#fce3f3", "#fce3f3", "#fce3f3"
];

// ❄️ Total Snowfall (10:1) Levels (Inches)
const ASNOW_LEVELS = [
    0.1, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0,
    6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10,
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
    31, 32, 35, 38, 41, 44, 47, 48
];

// ❄️ Total Snowfall (10:1) Hex Colors
const ASNOW_COLORS = [
    // grays: 0.1 - 2
    "#e2e2e2", "#a3a3a3", "#797979", "#595959",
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

// ❄️ 1h / 3h Snowfall Levels (Inches)
const ASNOW1HR3_LEVELS = [
    0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.09, 0.11, 0.14, 0.17, 0.2, 0.24, 0.27, 0.31, 0.35, 0.4, 0.44, 0.49, 0.54, 0.59, 0.71, 0.82, 0.95, 1.09, 1.23, 1.38, 1.54, 1.71, 1.89, 2.07, 2.26, 2.46, 2.66, 2.87, 3.09, 3.32, 3.55, 3.79, 4.55, 4.82, 5.66, 6.57, 7.53, 8.55, 9.63, 10
];

// ⚡ Surface-Based CAPE Levels (J/kg)
const CAPE_LEVELS = [
    0, 25, 65, 120, 180, 245, 315, 390, 470, 555, 645, 740, 800, 935, 1035, 1140, 1245, 1355, 1475, 1590, 1705, 1825, 1950, 2115, 2200, 2335, 2465, 2595, 2730, 2870, 3005, 3145, 3295, 3440, 3585, 3735, 3880, 4030, 4185, 4345, 4505, 4660, 4820, 4980, 5140, 5305, 5475, 5585, 5645, 5810, 5980, 6080, 6150, 6320, 6495, 6680, 6855, 7030, 7210, 7385, 7570, 7750, 7945, 8130, 8315, 8500
];

// ⚡ Surface-Based CAPE Hex Colors
const CAPE_COLORS = [
    "#ffffff", "#f0f4f8", "#e1e9f0", "#cddbe8", "#b4cbe0", "#98b9d8", "#7aa5cf", "#598fc5", "#3b79ba", "#2364b0", "#1653a4", "#104496", "#0a3787", "#253593", "#3c329d", "#532ca4", "#6a22aa", "#8112af", "#9900b3", "#ad00b0", "#c000ab", "#d200a4", "#e2009a", "#f0008e", "#f71081", "#fc2973", "#ff4065", "#ff5657", "#ff6c4a", "#ff803d", "#ff9431", "#ffa724", "#ffb816", "#ffc700", "#ffd500", "#ffe300", "#fff000", "#fffc00", "#f5ff1a", "#e6ff33", "#d4ff4d", "#c0ff66", "#a8ff80", "#8eff99", "#73ffb3", "#57ffcc", "#38ffe6", "#00ffff", "#00f0f5", "#00e0ea", "#00d1df", "#00c2d4", "#00b3c8", "#00a5bd", "#0097b1", "#0089a4", "#007c98", "#00708b", "#00647f", "#005972", "#004f66", "#00455a", "#003c4f", "#003344", "#002b39", "#00232e"
];

// 📊 500mb Height Anomaly Levels (Meters)
const ANOM_LEVELS = [
    -456.1, -454.6, -449.2, -439.7, -431.6, -422.1,
    -412.7, -404.5, -385.6, -377.4, -358.5, -350.4,
    -340.9, -323.3, -313.8, -296.2, -286.7, -278.6,
    -269.1, -259.6, -251.5, -242.0, -224.4, -214.9,
    -205.4, -197.3, -187.8, -179.7, -160.7, -152.6,
    -143.1, -125.5, -106.6, -98.4, -89.0, -79.5,
    -61.9, -53.7, -44.3, -34.8, -26.6, -17.2,
    19.4, 37.0, 46.5, 54.6, 64.1, 72.2,
    81.7, 91.2, 99.3, 108.8, 118.3, 126.4,
    145.4, 153.5, 172.4, 190.1, 217.1, 234.8,
    252.4, 279.4, 306.5, 324.1, 333.6, 351.2,
    370.2, 378.3, 397.3, 424.4, 442.0, 450.1,
    458.2, 459.5
];

// 📊 500mb Height Anomaly Colors (Diverging Blue-White-Red)
const ANOM_COLORS = [
    "#aaacab", "#b3b0b0", "#aaacab", "#99a49f", "#8b9a91", "#769a88",
    "#67927b", "#51876b", "#3f7a5c", "#1f6e42", "#0e6238", "#1f6e42",
    "#308144", "#499450", "#62a55e", "#79b66b", "#8ec374", "#9ecf7c",
    "#afdb87", "#bfe78f", "#d2f399", "#c3d69b", "#b3c39d", "#b2b8a5",
    "#a9a8a2", "#a2a3a0", "#9a999c", "#8b81a3", "#7e719e", "#6452ad",
    "#4743ad", "#3048ac", "#1e54aa", "#1860ab", "#1c6ec5", "#2d86e0",
    "#519ce5", "#6eaae8", "#88bbec", "#93c1ef", "#a1c9f1", "#ffffff",
    "#fdfcb0", "#fff7a1", "#fff195", "#ffed8b", "#ffe783", "#ffdf78",
    "#ffd770", "#ffcf66", "#ffc55c", "#ffbb52", "#feb14a", "#ff9d3a",
    "#ff892c", "#fe6614", "#fa4303", "#e82400", "#d00f00", "#c10106",
    "#cd0a23", "#d51745", "#d82662", "#d53776", "#d34081", "#cf5494",
    "#cb66a3", "#c977ae", "#c789b7", "#c598bf", "#c7a7c3", "#c7b7c6",
    "#c7a7c3"
];

const ANOM_BELOW = "#aaacab";
const ANOM_ABOVE = "#c7a7c3";

// 💧 Light Mode PWAT Levels (Inches)
const LIGHT_PWAT_LEVELS = [
    0.00, 0.02, 0.04, 0.06, 0.08, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45,
    0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95, 1.00, 1.05, 1.10,
    1.15, 1.20, 1.30, 1.40, 1.50, 1.60, 1.70, 1.80, 1.90, 2.00, 2.10, 2.15, 2.20,
    2.25, 2.30, 2.40, 2.45, 2.50, 2.60, 2.70, 2.75, 2.80, 2.90, 3.00, 3.10, 3.20,
    3.30, 3.50, 6.00
];

// 💧 Light Mode PWAT Hex Colors
const LIGHT_PWAT_HEX = [
    "#d3d3d3", "#c3c3c5", "#b0b0b0", "#a0a19a", "#78797b", "#656567", "#515151", "#3b3e3d",
    "#574222", "#725633", "#856741", "#9a7c4a", "#b1895b", "#c99e6c", "#d7a977", "#b5b6fe",
    "#a7a7ec", "#8788c5", "#8688c8", "#6d6eab", "#575b94", "#4a4683", "#006668", "#166e5c",
    "#277a4f", "#3c8645", "#589835", "#70a624", "#70a624", "#9f9d51", "#adac46", "#c5c431",
    "#d8d81b", "#eeee0c", "#e5705a", "#c85343", "#af3d37", "#95282a", "#87111b", "#77000e",
    "#760177", "#880588", "#b200b1", "#d807db", "#a301da", "#7b00d8", "#6401da", "#3c00db",
    "#2600dc", "#0027da", "#004ddb", "#0673de", "#009bd5"
];

// 🌀 500mb PVA / Vorticity Levels (10⁻⁵ s⁻¹)
const LIGHT_PVA_LEVELS = [
    0.4, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 6.0, 8.0,
    10.0, 12.0, 14.0, 16.0, 18.0, 20.0, 25.0, 30.0, 35.0,
    40.0, 45.0, 50.0, 55.0, 60.0, 80.0
];

// 🌀 500mb PVA / Vorticity Hex Colors
const LIGHT_PVA_HEX = [
    "transparent", "#bebebe", "#959595", "#828282", "#636363", "#0afeff",
    "#01e6cb", "#11cc7c", "#02b302", "#7ecb05", "#cde60a", "#fdff00",
    "#fccc00", "#fe9a00", "#fd6600", "#ff0000", "#a10202", "#8b0000",
    "#770201", "#7b0066", "#92009d", "#a201bc", "#fe01e6", "#ffc8ef"
];

// 💨 250mb / 300mb Wind Speed Levels (kts)
const W250_LEVELS = [
    16, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 82,
    86, 90, 94, 100, 106, 114, 120, 126, 132, 138, 144, 152,
    160, 168, 176, 184, 192, 200, 208, 216, 224, 232, 240
];

// 💨 250mb / 300mb Wind Speed Hex Colors
const W250_COLORS = [
    "#aeaeae", "#9e9e9e", "#7e7e7e", "#1957af", "#2a6ec6", "#478bcb",
    "#7faece", "#97c6ce", "#37ae39", "#49c749", "#68ca63", "#7ecb76",
    "#a6d29e", "#d3ce8f", "#d2c066", "#d2a038", "#d38716", "#d35412",
    "#d33111", "#bb1b0f", "#a0100e", "#8b0f0c", "#57372e", "#67473e",
    "#77574e", "#97776f", "#bb9e97", "#c7b6ae", "#d2a6a6", "#cb8786",
    "#bf6e6f", "#bb5657", "#b34746", "#b0362b", "#872221"
];

// 💨 500mb / 700mb Wind Speed Levels (kts)
const W500_LEVELS = [
    12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68,
    72, 76, 80, 84, 88, 92, 96, 100, 106, 112, 120, 130, 140, 150
];

const W500_COLORS = [
    "#aeaeae", "#9e9e9e", "#7e7e7e", "#1957af", "#2a6ec6",
    "#478bcb", "#7faece", "#97c6ce", "#37ae39", "#49c749", "#68ca63", "#7ecb76",
    "#a6d29e", "#d3ce8f", "#d2c066", "#d2a038", "#d38716", "#d35412", "#d33111",
    "#bb1b0f", "#a0100e", "#8b0f0c", "#57372e", "#67473e", "#77574e", "#97776f",
    "#bb9e97", "#c7b6ae", "#d2a6a6"
];

// 💨 850mb / 925mb Wind Speed Levels (kts)
const W850_LEVELS = [
    4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 34, 38, 42, 46,
    50, 54, 58, 60, 62, 64, 68, 72, 76, 80, 85, 90, 100, 110, 120, 135
];

const W850_COLORS = [
    "#aeaeae", "#9e9e9e", "#7e7e7e", "#1957af", "#2a6ec6",
    "#478bcb", "#7faece", "#97c6ce", "#37ae39", "#49c749", "#68ca63", "#7ecb76",
    "#a6d29e", "#d3ce8f", "#d2c066", "#d2a038", "#d38716", "#d35412", "#d33111",
    "#bb1b0f", "#a0100e", "#8b0f0c", "#57372e", "#67473e", "#77574e", "#97776f",
    "#bb9e97", "#c7b6ae", "#d2a6a6", "#cb8786", "#bf6e6f", "#bb5657", "#b34746"
];

// 💨 10m Wind Speed Levels (kts)
const W10_LEVELS = [
    0, 6, 7, 8, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 34, 38, 
    42, 46, 50, 54, 58, 60, 62, 64, 68, 72, 76, 80, 85, 90, 100, 110, 120, 135
];

// 💨 10m Wind Speed Hex Colors
const W10_COLORS = [
    "transparent", "#d2d2d2", "#bcbcbc", "#969696", "#1464d2", "#2882f0", 
    "#50a5f5", "#96d2fa", "#b4f0fa", "#37d23c", "#50f050", "#78f573", 
    "#96f58c", "#c8ffbe", "#fffaaa", "#ffe878", "#ffc03c", "#ffa000", 
    "#ff6000", "#ff3200", "#e11400", "#c00000", "#a50000", "#643c32", 
    "#785046", "#8c645a", "#b48c82", "#e1beb4", "#f0dcd2", "#ffc8c8", 
    "#f5a0a0", "#e68282", "#e16464", "#d75050"
];

/**
 * 🌟 WebGL Dynamic Breakpoint Step Interpolator
 * Replicates arbitrary breakpoint curves into a 256-color GPU lookup texture
 */
function createNonLinearPrecipPalette(levels, colors, valPoints = [0.0, 1.0, 30.0], bytePoints = [0, 100, 255], numEntries = 256) {
    const palette = [];
    for (let i = 0; i < numEntries; i++) {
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

export const CAPE_PALETTE = createNonLinearPrecipPalette(
    CAPE_LEVELS,
    CAPE_COLORS,
    [0.0, 10000.0],
    [0, 255],
    256
);

export const PRECIP_PALETTE = createNonLinearPrecipPalette(
    LIGHT_PRECIP_LEVELS,
    LIGHT_PRECIP_HEX,
    [0.0, 1.0, 10.0, 30.0],
    [0, 100, 200, 255],
    256
);

export const ASNOW_PALETTE = createNonLinearPrecipPalette(
    ASNOW_LEVELS,
    ASNOW_COLORS,
    [0.0, 1.0, 10.0, 50.0],
    [0, 100, 200, 255],
    256
);

export const ASNOW1HR3_PALETTE = createNonLinearPrecipPalette(
    ASNOW1HR3_LEVELS,
    ASNOW_COLORS,
    [0.0, 0.1, 0.5, 1.0, 3.0, 10.0],
    [0, 50, 110, 160, 210, 255],
    256
);

export const Z500_ANOM_PALETTE = createAnomalyPalette(
    ANOM_LEVELS,
    ANOM_COLORS,
    ANOM_BELOW,
    ANOM_ABOVE,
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

const RAW_T2M_ANOM = `
Color: -29.214 234 142 225
Color: -29.12418 234 142 225
Color: -29.106 249 151 239
Color: -28.47618 249 151 239
Color: -28.458 247 120 235
Color: -27.57618 247 120 235
Color: -27.558 245 84 229
Color: -26.65818 245 84 229
Color: -26.64 241 20 219
Color: -25.75818 241 20 219
Color: -25.74 199 12 181
Color: -24.84018 199 12 181
Color: -24.822 171 10 155
Color: -24.03018 171 10 155
Color: -24.012 133 8 118
Color: -23.11218 133 8 118
Color: -23.094 100 5 91
Color: -21.29418 100 5 91
Color: -21.276 52 35 173
Color: -19.47618 52 35 173
Color: -19.458 71 59 199
Color: -18.64818 71 59 199
Color: -18.63 113 97 222
Color: -17.74818 113 97 222
Color: -17.73 129 112 235
Color: -16.83018 129 112 235
Color: -16.812 161 141 255
Color: -15.93018 161 141 255
Color: -15.912 193 181 255
Color: -15.01218 193 181 255
Color: -14.994 221 224 240
Color: -14.20218 221 224 240
Color: -14.184 234 251 233
Color: -13.28418 234 251 233
Color: -13.266 181 251 171
Color: -12.36618 181 251 171
Color: -12.348 151 245 141
Color: -11.46618 151 245 141
Color: -11.448 120 245 114
Color: -10.54818 120 245 114
Color: -10.53 80 241 80
Color: -9.64818 80 241 80
Color: -9.63 54 211 60
Color: -8.82018 54 211 60
Color: -8.802 30 181 30
Color: -7.92018 30 181 30
Color: -7.902 14 161 14
Color: -7.00218 14 161 14
Color: -6.984 20 100 211
Color: -6.10218 20 100 211
Color: -6.084 30 110 235
Color: -5.18418 30 110 235
Color: -5.166 60 151 245
Color: -4.37418 60 151 245
Color: -4.356 80 165 245
Color: -3.45618 80 165 245
Color: -3.438 120 185 251
Color: -2.53818 120 185 251
Color: -2.52 151 211 251
Color: -1.63818 151 211 251
Color: -1.62 181 241 251
Color: -0.72018 181 241 251
Color: -0.702 255 255 255
Color: 1.00782 255 255 255
Color: 1.026 255 255 169
Color: 1.90782 255 255 169
Color: 1.926 255 227 145
Color: 2.82582 255 227 145
Color: 2.844 255 197 120
Color: 3.72582 255 197 120
Color: 3.744 255 183 108
Color: 4.64382 255 183 108
Color: 4.662 255 167 96
Color: 5.56182 255 167 96
Color: 5.58 255 153 84
Color: 6.37182 255 153 84
Color: 6.39 255 139 72
Color: 7.28982 255 139 72
Color: 7.308 255 108 48
Color: 8.18982 255 108 48
Color: 8.208 255 78 24
Color: 9.10782 255 78 24
Color: 9.126 233 42 0
Color: 10.00782 233 42 0
Color: 10.026 212 36 0
Color: 10.83582 212 36 0
Color: 10.854 190 28 0
Color: 11.73582 190 28 0
Color: 11.754 167 25 14
Color: 12.65382 167 25 14
Color: 12.672 144 14 0
Color: 13.55382 144 14 0
Color: 13.572 117 14 5
Color: 14.47182 117 14 5
Color: 14.49 101 1 0
Color: 15.38982 101 1 0
Color: 15.408 75 4 14
Color: 16.19982 75 4 14
Color: 16.218 97 61 50
Color: 17.11782 97 61 50
Color: 17.136 122 83 61
Color: 18.01782 122 83 61
Color: 18.036 145 109 86
Color: 18.93582 145 109 86
Color: 18.954 161 120 106
Color: 19.83582 161 120 106
Color: 19.854 179 147 135
Color: 20.66382 179 147 135
Color: 20.682 198 161 142
Color: 21.56382 198 161 142
Color: 21.582 225 191 181
Color: 22.48182 225 191 181
Color: 22.5 243 222 211
Color: 23.38182 243 222 211
Color: 23.4 254 238 233
Color: 25.21782 254 238 233
Color: 25.236 252 204 201
Color: 26.02782 252 204 201
Color: 26.046 243 160 160
Color: 26.94582 243 160 160
Color: 26.964 229 130 129
Color: 27.84582 229 130 129
Color: 27.864 226 100 100
Color: 28.76382 226 100 100
Color: 28.782 219 87 72
Color: 29.66382 219 87 72
Color: 29.682 199 60 59
Color: 30.49182 199 60 59
Color: 30.51 176 53 42
Color: 31.39182 176 53 42
Color: 31.41 167 25 14
Color: 32.21982 167 25 14
Color: 32.238 145 47 28
Color: 32.30982 145 47 28
`;

const RAW_T850_ANOM = `
Color: -35.694 249 151 239
Color: -34.11018 249 151 239
Color: -34.092 247 120 235
Color: -32.36418 247 120 235
Color: -32.346 245 84 229
Color: -30.60018 245 84 229
Color: -30.582 241 20 219
Color: -27.72018 241 20 219
Color: -27.702 184 11 167
Color: -24.28218 184 11 167
Color: -24.264 120 7 108
Color: -22.44618 120 7 108
Color: -22.428 82 15 65
Color: -21.56418 82 15 65
Color: -21.546 51 42 168
Color: -19.81818 51 42 168
Color: -19.8 94 80 211
Color: -17.98218 94 80 211
Color: -17.964 117 129 219
Color: -17.10018 117 129 219
Color: -17.082 160 140 253
Color: -16.14618 160 140 253
Color: -16.128 191 180 253
Color: -15.26418 191 180 253
Color: -15.246 221 225 239
Color: -14.38218 221 225 239
Color: -14.364 217 241 213
Color: -13.51818 217 241 213
Color: -13.5 181 251 171
Color: -12.54618 181 251 171
Color: -12.528 135 245 127
Color: -11.68218 135 245 127
Color: -11.664 126 231 120
Color: -10.80018 126 231 120
Color: -10.782 80 241 80
Color: -9.91818 80 241 80
Color: -9.9 54 211 60
Color: -8.96418 54 211 60
Color: -8.946 30 181 30
Color: -8.08218 30 181 30
Color: -8.064 14 161 14
Color: -7.20018 14 161 14
Color: -7.182 26 102 217
Color: -6.33618 26 102 217
Color: -6.318 30 110 235
Color: -5.36418 30 110 235
Color: -5.346 60 151 245
Color: -4.48218 60 151 245
Color: -4.464 80 165 245
Color: -3.61818 80 165 245
Color: -3.6 120 185 251
Color: -2.64618 120 185 251
Color: -2.628 151 211 251
Color: -1.78218 151 211 251
Color: -1.764 181 241 251
Color: -0.90018 181 241 251
Color: -0.882 255 255 255
Color: 0.93582 255 255 255
Color: 0.954 255 255 169
Color: 1.81782 255 255 169
Color: 1.836 255 225 143
Color: 2.69982 255 225 143
Color: 2.718 255 197 120
Color: 3.56382 255 197 120
Color: 3.582 255 183 108
Color: 4.53582 255 183 108
Color: 4.554 255 167 96
Color: 5.41782 255 167 96
Color: 5.436 255 153 84
Color: 6.28182 255 153 84
Color: 6.3 255 139 72
Color: 7.16382 255 139 72
Color: 7.182 255 108 48
Color: 8.11782 255 108 48
Color: 8.136 255 78 24
Color: 8.99982 255 78 24
Color: 9.018 231 45 3
Color: 9.88182 231 45 3
Color: 9.9 201 35 3
Color: 11.71782 201 35 3
Color: 11.736 170 40 15
Color: 12.59982 170 40 15
Color: 12.618 144 13 0
Color: 13.46382 144 13 0
Color: 13.482 112 3 0
Color: 15.29982 112 3 0
Color: 15.318 77 17 9
Color: 16.18182 77 17 9
Color: 16.2 106 55 50
Color: 17.06382 106 55 50
Color: 17.082 114 84 63
Color: 18.01782 114 84 63
Color: 18.036 144 108 74
Color: 18.89982 144 108 74
Color: 18.918 169 120 88
Color: 19.78182 169 120 88
Color: 19.8 180 145 123
Color: 20.64582 180 145 123
Color: 20.664 194 160 151
Color: 21.61782 194 160 151
Color: 21.636 219 193 184
Color: 22.49982 219 193 184
Color: 22.518 241 217 210
Color: 23.36382 241 217 210
Color: 23.382 244 240 236
Color: 25.21782 244 240 236
Color: 25.236 241 217 210
Color: 26.96382 241 217 210
Color: 26.982 245 161 161
Color: 28.72782 245 161 161
Color: 28.746 230 132 150
Color: 30.65382 230 132 150
Color: 30.672 222 109 85
Color: 32.39982 222 109 85
Color: 32.418 204 70 88
Color: 34.14582 204 70 88
`;

const RAW_MSLP_ANOM = `
Color: -50.7 170 177 172
Color: -50.5001 170 177 172
Color: -50.4 178 181 184
Color: -49.9001 178 181 184
Color: -49.8 170 177 172
Color: -48.9001 170 177 172
Color: -48.8 155 162 162
Color: -48.0001 155 162 162
Color: -47.9 137 162 148
Color: -46.9001 137 162 148
Color: -46.8 118 155 137
Color: -45.9001 118 155 137
Color: -45.8 104 147 124
Color: -45.0001 104 147 124
Color: -44.9 89 139 112
Color: -43.9001 89 139 112
Color: -43.8 75 131 103
Color: -42.9001 75 131 103
Color: -42.8 52 118 84
Color: -40.9001 52 118 84
Color: -40.8 28 106 66
Color: -39.9001 28 106 66
Color: -39.8 16 98 55
Color: -39.0001 16 98 55
Color: -38.9 30 115 60
Color: -36.9001 30 115 60
Color: -36.8 55 134 72
Color: -36.0001 55 134 72
Color: -35.9 80 153 84
Color: -34.0001 80 153 84
Color: -33.9 105 170 97
Color: -32.9001 105 170 97
Color: -32.8 122 183 108
Color: -31.9001 122 183 108
Color: -31.8 141 195 116
Color: -31.0001 141 195 116
Color: -30.9 156 205 123
Color: -29.9001 156 205 123
Color: -29.8 175 219 135
Color: -28.9001 175 219 135
Color: -28.8 191 231 143
Color: -28.0001 191 231 143
Color: -27.9 209 243 153
Color: -26.9001 209 243 153
Color: -26.8 204 219 154
Color: -25.9001 204 219 154
Color: -25.8 190 207 165
Color: -25.0001 190 207 165
Color: -24.9 176 189 158
Color: -22.9001 176 189 158
Color: -22.8 165 168 158
Color: -22.0001 165 168 158
Color: -21.9 155 162 162
Color: -20.9001 155 162 162
Color: -20.8 146 142 163
Color: -19.0001 146 142 163
Color: -18.9 135 122 165
Color: -17.9001 135 122 165
Color: -17.8 126 110 167
Color: -17.0001 126 110 167
Color: -16.9 100 82 173
Color: -16.0001 100 82 173
Color: -15.9 72 68 177
Color: -14.9001 72 68 177
Color: -14.8 50 68 175
Color: -13.0001 50 68 175
Color: -12.9 40 76 173
Color: -11.9001 40 76 173
Color: -11.8 27 92 173
Color: -10.0001 27 92 173
Color: -9.9 31 119 209
Color: -8.0001 31 119 209
Color: -7.9 69 148 228
Color: -6.0001 69 148 228
Color: -5.9 108 171 235
Color: -5.0001 108 171 235
Color: -4.9 135 187 237
Color: -3.9001 135 187 237
Color: -3.8 148 193 237
Color: -3.0001 148 193 237
Color: -2.9 161 201 241
Color: -2.0001 161 201 241
Color: -1.9 255 255 255
Color: 2.0999 255 255 255
Color: 2.2 255 255 179
Color: 2.9999 255 255 179
Color: 3.1 255 251 169
Color: 3.9999 255 251 169
Color: 4.1 255 245 155
Color: 5.9999 255 245 155
Color: 6.1 255 237 139
Color: 6.9999 255 237 139
Color: 7.1 254 229 129
Color: 8.9999 254 229 129
Color: 9.1 255 212 107
Color: 10.8999 255 212 107
Color: 11 255 192 87
Color: 12.9999 255 192 87
Color: 13.1 255 175 72
Color: 13.8999 255 175 72
Color: 14 255 163 62
Color: 14.9999 255 163 62
Color: 15.1 253 143 49
Color: 16.8999 253 143 49
Color: 17 255 108 24
Color: 17.9999 255 108 24
Color: 18.1 253 85 11
Color: 19.8999 253 85 11
Color: 20 244 55 0
Color: 21.8999 244 55 0
Color: 22 219 22 0
Color: 24.8999 219 22 0
Color: 25 204 11 0
Color: 25.9999 204 11 0
Color: 26.1 194 3 11
Color: 27.8999 194 3 11
Color: 28 203 9 30
Color: 30.8999 203 9 30
Color: 31 212 24 70
Color: 33.8999 212 24 70
Color: 34 217 38 98
Color: 35.8999 217 38 98
Color: 36 213 53 117
Color: 36.8999 213 53 117
Color: 37 209 68 132
Color: 38.8999 209 68 132
Color: 39 205 92 155
Color: 41.8999 205 92 155
Color: 42 199 116 172
Color: 43.9999 199 116 172
Color: 44.1 199 129 179
Color: 45.8999 199 129 179
Color: 46 197 145 187
Color: 47.8999 197 145 187
Color: 48 198 163 194
Color: 49.7999 198 163 194
Color: 49.9 198 183 198
Color: 50.7999 198 183 198
Color: 50.9 198 163 194
Color: 50.9999 198 163 194
`;

const RAW_IVT = `
Color: 20 235 235 235
Color: 30 225 225 225
Color: 40 200 200 200
Color: 50 175 175 175
Color: 60 140 140 140
Color: 80 91 150 197
Color: 100 42 159 255
Color: 125 42 182 255
Color: 150 42 204 255
Color: 175 54 248 235
Color: 200 90 255 198
Color: 225 126 255 162
Color: 250 162 255 126
Color: 300 235 255 54
Color: 350 255 219 42
Color: 400 255 178 42
Color: 450 255 137 42
Color: 500 255 95 42
Color: 550 250 53 42
Color: 600 199 42 42
Color: 700 148 42 42
Color: 800 153 0 0
Color: 900 153 0 102
Color: 1000 153 0 153
Color: 1250 204 0 255
Color: 1500 255 0 255
Color: 1750 235 44 235
Color: 2000 215 88 215
Color: 2500 195 131 195
`;

export const IVT_PALETTE = generateGrLevelxPalette(RAW_IVT, 20, 2700, 256);
IVT_PALETTE[0] = 'transparent';

const TEMP_ADV_LIGHT_STOPS = [
    [-999, "#0a2054"], [-5, "#19468f"], [-4.5, "#245ca5"], [-4, "#3474b6"],
    [-3.5, "#4b8dc4"], [-3, "#68a5d1"], [-2.5, "#89bbdd"], [-2, "#a9cee7"],
    [-1.5, "#c6dfef"], [-1, "#deedf7"], [-0.5, "#ffffff"], [0.5, "#fde5dc"],
    [1, "#fbcfbf"], [1.5, "#f8b6a1"], [2, "#f39b83"], [2.5, "#ec7f68"],
    [3, "#e26250"], [3.5, "#d5473e"], [4, "#c32f31"], [4.5, "#a91d29"],
    [5, "#650818"]
];

export const TEMP_ADV_PALETTE = createStoppedPalette(TEMP_ADV_LIGHT_STOPS, -15, 15, 256);

function scaleRawPalette(rawText, factor) {
    return rawText.replace(/(Color:\s*)([\d.-]+)/g, (_, prefix, num) => `${prefix}${(Number(num) * factor).toFixed(2)}`);
}

export const MT_DEEP_PALETTE = generateGrLevelxPalette(scaleRawPalette(RAW_IVT, 2000 / 2700), 0, 2000, 256);
MT_DEEP_PALETTE[0] = 'transparent';

export const MT_MID_PALETTE = generateGrLevelxPalette(scaleRawPalette(RAW_IVT, 1200 / 2700), 0, 1200, 256);
MT_MID_PALETTE[0] = 'transparent';

export function createStoppedPalette(stops, minVal = 0, maxVal = 100, numEntries = 256) {
    const sorted = [...stops].sort((a, b) => a[0] - b[0]);
    const palette = [];
    for (let i = 0; i < numEntries; i++) {
        const v = minVal + (i / (numEntries - 1)) * (maxVal - minVal);
        if (v <= sorted[0][0]) {
            palette.push(sorted[0][1]);
            continue;
        }
        if (v >= sorted[sorted.length - 1][0]) {
            palette.push(sorted[sorted.length - 1][1]);
            continue;
        }
        let color = sorted[0][1];
        for (let j = 0; j < sorted.length - 1; j++) {
            if (v >= sorted[j][0] && v < sorted[j + 1][0]) {
                color = sorted[j][1];
                break;
            }
        }
        palette.push(color);
    }
    return palette;
}

const RH_SCALE = [
    [0, "#461635"], [0.25, "#531838"], [0.5, "#611B3C"], [0.75, "#6E1D3F"],
    [1, "#7C1F43"], [1.25, "#8A2146"], [1.5, "#972548"], [1.75, "#A32A48"],
    [2, "#AF2E49"], [2.6, "#BC344A"], [3.2, "#C8394B"], [3.8, "#D1464C"],
    [4.4, "#D7544E"], [5, "#DE6150"], [5.8, "#E46D52"], [6.6, "#EA7853"],
    [7.4, "#EE8456"], [8.2, "#F0905B"], [9, "#F29D61"], [10.5, "#F4AA69"],
    [12, "#F5B571"], [13.5, "#F5BF7C"], [15, "#F5C889"], [16.5, "#F4CF95"],
    [18, "#F4D6A0"], [20.67, "#F4DCAB"], [23.33, "#F3E0B0"], [26, "#F3E3B8"],
    [28.67, "#F4E5BF"], [31.33, "#F4E7C8"], [34, "#F4E9CF"], [37.33, "#F4ECD7"],
    [40.67, "#F5EEDB"], [44, "#F6F0E0"], [47.33, "#F7F2E3"], [50.67, "#F9F4E8"],
    [54, "#FAF7ED"], [55.5, "transparent"], [60, "#E6F6DD"], [61.89, "#D8F1CE"],
    [63.78, "#CBECC1"], [65.67, "#BFE9B4"], [67.56, "#B3E4AD"], [69.44, "#A7E0AA"],
    [71.33, "#9ADCA9"], [73.22, "#8ED8A8"], [75.11, "#88D3AC"], [77, "#7BCCAC"],
    [78.5, "#6CC5AB"], [80, "#5FBFAE"], [81.5, "#59BDB5"], [83, "#54BBBC"],
    [84.5, "#4FB8C4"], [86, "#4CB1CB"], [86.86, "#4CA9D2"], [87.71, "#4DA1D8"],
    [88.57, "#5098DC"], [89.43, "#538DDA"], [90.29, "#5582D8"], [91.14, "#5575D5"],
    [92, "#5D6DD2"], [92.67, "#6666CE"], [93.33, "#6D5FCB"], [94, "#7457C8"],
    [94.67, "#7E53C8"], [95.33, "#884EC8"], [96, "#9247C9"], [96.5, "#9E47C8"],
    [97, "#AB48C7"], [97.5, "#B94AC5"], [98, "#C74CC4"], [98.5, "#D157C5"],
    [98.72, "#DC63C5"], [98.93, "#E76FC6"], [99.15, "#EF81CB"], [99.37, "#F497D6"],
    [99.58, "#F8ADDF"], [99.8, "#FBC3EA"]
];

export const RH_PALETTE = createStoppedPalette(RH_SCALE, 0, 100, 256);

export const T2M_ANOM_PALETTE = generateGrLevelxPalette(RAW_T2M_ANOM, -30.0, 33.0, 256);
export const T850_ANOM_PALETTE = generateGrLevelxPalette(RAW_T850_ANOM, -36.0, 36.0, 256);
export const MSLP_ANOM_PALETTE = generateGrLevelxPalette(RAW_MSLP_ANOM, -52.0, 52.0, 256);

const Z100_ANOM_LEVELS = ANOM_LEVELS.map(v => (v / 450.0) * 1000.0);
export const Z100_ANOM_PALETTE = createAnomalyPalette(
    Z100_ANOM_LEVELS,
    ANOM_COLORS,
    ANOM_BELOW,
    ANOM_ABOVE,
    -1000.0,
    1000.0,
    256
);

const PWAT_ANOM_COLORS = [
    "#3D0A2B", "#4A0C2E", "#580E31", "#661034", "#741137", "#83123A",
    "#90163B", "#9D1A3B", "#AA1E3B", "#B7233B", "#C4273A", "#CD333A",
    "#D4413B", "#DB4E3B", "#E25A3B", "#E9653A", "#ED723C", "#F07E3F",
    "#F28B42", "#F49745", "#F5A248", "#F6AC4F", "#F6B55A", "#F5BD64",
    "#F5C56E", "#F4CC77", "#F3D383", "#F3D892", "#F4DCA0", "#F4E0AF",
    "#F4E4BC", "#F4E8C9", "#F6EBD0", "#F7EED7", "#F8F1DE", "#FAF4E5",
    "#FBF7EC", "transparent",
    "#E4F6DA", "#D4F1C8", "#C3EBB7", "#B2E6A5",
    "#A0E098", "#8CD991", "#76D28B", "#5ECC85", "#4FC286", "#3FB988",
    "#2DAF89", "#1DA88F", "#19A79B", "#16A5A7", "#13A3B3", "#139BBD",
    "#1591C7", "#1987D0", "#1F7CD5", "#256FD3", "#2A63D0", "#2E56CD",
    "#3B4ECA", "#4848C6", "#5342C3", "#5D3CC0", "#6B39C1", "#7836C2",
    "#8531C4", "#9432C3", "#A336C2", "#B339C1", "#C33DC0", "#CF4DC2",
    "#DB5BC3", "#E669C4", "#EF7DCA", "#F495D5", "#F8ACDF", "#FBC3EA"
];

const PWAT_ANOM_LEVELS_77 = [
    -450, -441, -432, -423, -414, -405, -378, -333, -306, -288, -279, -270,
    -261, -243, -234, -225, -207, -198, -189, -180, -171, -162, -153, -144,
    -135, -126, -117, -108, -99, -90, -81, -72, -63, -54, -45, -36, -27, -18,
    18, 27, 36, 54, 63, 72, 81, 90, 99, 108, 126, 135, 144, 153, 162, 171,
    180, 189, 198, 207, 216, 225, 234, 252, 261, 270, 279, 288, 297, 306,
    315, 324, 333, 342, 351, 378, 414, 423, 432, 441, 450
];

// Scale 77 levels to match PWAT Anomaly (-2.0 .. +2.0 in)
const LIGHT_PWAT_ANOM_LEVELS = PWAT_ANOM_LEVELS_77.map(v => (v / 450.0) * 2.0);
export const PWAT_ANOM_PALETTE = createAnomalyPalette(
    LIGHT_PWAT_ANOM_LEVELS,
    PWAT_ANOM_COLORS,
    "#3D0A2B",
    "#FBC3EA",
    -2.0,
    2.0,
    256
);

// Scale 77 levels to match Multi-Day Precip Anomaly (-4.0 .. +4.0 in)
const LIGHT_PRECIP_ANOM_LEVELS = PWAT_ANOM_LEVELS_77.map(v => (v / 450.0) * 4.0);
export const PRECIP_ANOM_PALETTE = createAnomalyPalette(
    LIGHT_PRECIP_ANOM_LEVELS,
    PWAT_ANOM_COLORS,
    "#3D0A2B",
    "#FBC3EA",
    -4.0,
    4.0,
    256
);

export const MOISTURE_ANOM_PALETTE = PWAT_ANOM_PALETTE;

const WIND_ANOM_LIGHT = [
  "#431778", "#431778", "#431778", "#431778", "#431778", "#431778", "#431778", "#431778",
  "#60309f", "#7d4fbb", "#9a74cf", "#b79ce0",
  "#37ae39", "#49c749", "#68ca63", "#7ecb76", "#a6d29e",
  "#1957af", "#2a6ec6", "#478bcb", "#7faece", "#97c6ce",
  "#ffffff",
  "#d3ce8f", "#d2c066", "#d2a038", "#d38716", "#d35412", "#d33111",
  "#bb1b0f", "#a0100e", "#8b0f0c",
  "#57372e", "#67473e", "#77574e", "#97776f", "#bb9e97", "#c7b6ae",
  "#d2a6a6", "#cb8786", "#bf6e6f", "#bb5657", "#b34746", "#b0362b",
  "#872221"
];

export const WIND_ANOM_PALETTE = createLinearPalette(WIND_ANOM_LIGHT, 256);

// 📈 Light Mode 700-500mb Lapse Rate Anomaly Colors (±8 scale, ramps up slightly quicker than linear)
const LR_ANOM_COLORS = [
    "#0D021A", "#3B0764", "#6B21A8", "#1E3A8A", "#0284C7", "#0D9488",
    "#10B981", "#84CC16", "#D9F99D", "#F7F7F7", "#FEF08A", "#FACC15",
    "#F59E0B", "#F97316", "#EF4444", "#DC2626", "#BE185D", "#831843",
    "#2E0211"
];

export function createDivergingPalette(hexColors, numEntries = 256, gamma = 1.0, saturateFrac = 1.0) {
    const center = (numEntries - 1) / 2;
    const maxStop = hexColors.length - 1;
    const palette = [];
    for (let i = 0; i < numEntries; i++) {
        const rawT = (i - center) / center; // -1..1 across data range (±10)
        const t = Math.max(-1, Math.min(1, rawT / saturateFrac)); // clamp at ±8
        const u = Math.sign(t) * Math.pow(Math.abs(t), gamma);
        const idx = Math.round(((u + 1) / 2) * maxStop);
        palette.push(hexColors[Math.max(0, Math.min(maxStop, idx))]);
    }
    return palette;
}

export const LR_ANOM_PALETTE = createDivergingPalette(LR_ANOM_COLORS, 256, 0.65, 8.0 / 10.0);

const PRATE_BYTE_POINTS = [11, 22, 33, 44, 55, 66, 77, 89, 100, 111, 122, 133, 144, 155, 166, 177, 188, 199, 210, 221, 232, 244, 255];

export const PRATE_PALETTE = createNonLinearPrecipPalette(
    PRATE_LEVELS,
    PRATE_COLORS,
    PRATE_LEVELS,
    PRATE_BYTE_POINTS,
    256
);

export const FRZR_PALETTE = createNonLinearPrecipPalette(
    PRATE_LEVELS,
    FRZR_COLORS,
    PRATE_LEVELS,
    PRATE_BYTE_POINTS,
    256
);

export const SLEET_PALETTE = createNonLinearPrecipPalette(
    PRATE_LEVELS,
    SLEET_COLORS,
    PRATE_LEVELS,
    PRATE_BYTE_POINTS,
    256
);

export const SNOW_PALETTE = createNonLinearPrecipPalette(
    PRATE_LEVELS,
    SNOW_COLORS,
    PRATE_LEVELS,
    PRATE_BYTE_POINTS,
    256
);

// 💧 Light Mode PWAT Palette (0.0" -> 4.0" piecewise mapped matching parameters.json)
export const PWAT_PALETTE = createNonLinearPrecipPalette(
    LIGHT_PWAT_LEVELS,
    LIGHT_PWAT_HEX,
    [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0],
    [0, 32, 64, 96, 128, 160, 192, 255],
    256
);

// 🌀 Light Mode 500mb PVA Palette (0 -> 80 piecewise mapped matching parameters.json)
export const PVA_PALETTE = createNonLinearPrecipPalette(
    LIGHT_PVA_LEVELS,
    LIGHT_PVA_HEX,
    [0.0, 3.0, 80.0],
    [0, 30, 107],
    256
);

export const VO_PALETTE = createNonLinearPrecipPalette(
    LIGHT_PVA_LEVELS,
    LIGHT_PVA_HEX,
    [0.0, 80.0],
    [0, 255],
    256
);

// 💨 250mb & 300mb Wind Speed Palette (knots, mapped to parameters.json scaling)
export const W250_PALETTE = createNonLinearPrecipPalette(
    W250_LEVELS,
    W250_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 📈 Light Mode Q-Vector Palette (uses all 250mb wind colors, transparent < 25, gentle ramp to 600)
export const QVEC_PALETTE = Array.from({ length: 256 }, (_, i) => {
    const v = (i / 255) * 600;
    if (v < 25) return 'transparent';
    const t = (v - 25) / (600 - 25);
    const u = Math.pow(t, 0.85);
    const idx = Math.min(W250_COLORS.length - 1, Math.round(u * (W250_COLORS.length - 1)));
    return W250_COLORS[idx];
});

// 📈 Light Mode Q-Vector Divergence Palette (-16..16, transparent ±1.5; negative=ascent/warm, positive=subsidence/cool)
const QDIV_SCALE_LIGHT = [
    [-16, "#581c87"], [-12, "#9d174d"], [-9, "#dc2626"], [-6.5, "#ef4444"],
    [-4.5, "#f97316"], [-3.0, "#fb923c"], [-1.5, "#fde047"],
    [-1.2, "transparent"],
    [1.5, "#bae6fd"], [3.0, "#7dd3fc"], [4.5, "#38bdf8"], [6.5, "#0284c7"],
    [9, "#1d4ed8"], [12, "#1e3a8a"], [16, "#172554"]
];
export const QDIV_PALETTE = createStoppedPalette(QDIV_SCALE_LIGHT, -16, 16, 256);

const OMEGA_LIGHT_LEVELS = [
    -50.0, -48.5915, -47.1831, -45.7746, -44.3662, -42.9577, -41.5493, -40.1408,
    -38.7324, -37.3239, -35.9155, -34.507, -33.0986, -31.6901, -30.2817,
    -28.8732, -27.4648, -26.0563, -24.6479, -23.2394, -21.831, -20.4225,
    -19.0141, -17.6056, -16.1972, -14.7887, -13.3803, -11.9718, -10.5634,
    -9.1549, -7.7465, -6.338, -4.9296, -3.5211, -2.1127, -0.7042, 0.7042,
    2.1127, 3.5211, 4.9296, 6.338, 7.7465, 9.1549, 10.5634, 11.9718,
    13.3803, 14.7887, 16.1972, 17.6056, 19.0141, 20.4225, 21.831, 23.2394,
    24.6479, 26.0563, 27.4648, 28.8732, 30.2817, 31.6901, 33.0986, 34.507,
    35.9155, 37.3239, 38.7324, 40.1408, 41.5493, 42.9577, 44.3662, 45.7746,
    47.1831, 48.5915, 50.0
];

const OMEGA_LIGHT_COLORS = [
    "#bab6bf", "#aab1b6", "#a5acab", "#9ea3a2", "#7aa285", "#679f68",
    "#328353", "#699e68", "#78a384", "#a3cc87", "#c2d6a5", "#d7e1a8",
    "#dce6a4", "#c4d5a7", "#bdc9a6", "#b6bfa8", "#afb4a8", "#a7a8aa",
    "#a19dae", "#9992ac", "#9186ae", "#8879af", "#6e5cb6", "#5b4fb5",
    "#4549b5", "#2c58b5", "#1a6bb6", "#1e7acb", "#2888e1", "#4497e6",
    "#5ca6e9", "#7ab5ee", "#96c3ee", "#9fc8f0", "#aacef3", "#fefefe",
    "#fefcb9", "#fff6a2", "#ffef98", "#feea8f", "#ffe282", "#ffdd7c",
    "#fdd672", "#fdcc69", "#fbc55f", "#fdb953", "#fdad4a", "#ffa241",
    "#ff9333", "#fe771a", "#fe6910", "#ff5602", "#fb4402", "#f33500",
    "#ea2702", "#e11b00", "#d90e00", "#d10300", "#cb0001", "#cf021c",
    "#d80c3b", "#dc1b55", "#de296a", "#da4284", "#d65997", "#d067a4",
    "#cf76ad", "#ce88b9", "#ca98c0", "#cbaac8", "#ccbfce"
];

const OMEGA_LIGHT_STOPS = OMEGA_LIGHT_LEVELS.slice(0, -1).map((level, index) => [
    level,
    OMEGA_LIGHT_COLORS[index]
]);
export const OMEGA_LIGHT_PALETTE = createStoppedPalette(OMEGA_LIGHT_STOPS, -70, 70, 256);

// ⚡ Saturated EPV Palette (uses vertical velocity colors, ±4 PVU inside ±8 encoding, quick ramp)
export const SEPV_PALETTE = createDivergingPalette(OMEGA_LIGHT_COLORS, 256, 0.6, 4.0 / 8.0);

// ☁️ Light Mode Cloud Cover Palette (0-100%: sky blue -> white -> dark grey)
const CLOUD_COVER_COLORS = [
    "#3B93E8", //   0% clear sky blue
    "#62B0F2", // ~14%
    "#A6D6FB", // ~29%
    "#F8FAFC", // ~43% crisp cloud white
    "#E2E8F0", // ~57%
    "#CBD5E1", // ~71%
    "#64748B", // ~86%
    "#334155"  // 100% dark overcast grey
];
export function createSmoothLinearPalette(hexColors, numEntries = 256) {
    const rgb = hexColors.map((h) => {
        const clean = h.replace('#', '');
        return [
            parseInt(clean.slice(0, 2), 16),
            parseInt(clean.slice(2, 4), 16),
            parseInt(clean.slice(4, 6), 16)
        ];
    });
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    const maxStop = rgb.length - 1;
    return Array.from({ length: numEntries }, (_, i) => {
        const pos = (i / (numEntries - 1)) * maxStop;
        const lo = Math.floor(pos);
        const hi = Math.min(maxStop, lo + 1);
        const f = pos - lo;
        const r = rgb[lo][0] + (rgb[hi][0] - rgb[lo][0]) * f;
        const g = rgb[lo][1] + (rgb[hi][1] - rgb[lo][1]) * f;
        const b = rgb[lo][2] + (rgb[hi][2] - rgb[lo][2]) * f;
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
    });
}
export const CLOUD_COVER_PALETTE = createSmoothLinearPalette(CLOUD_COVER_COLORS, 256);

const CLOUD_COVER_OVERLAY_TONES = [
    [0.0, 166, 179, 185],
    [0.25, 185, 195, 198],
    [0.5, 204, 211, 210],
    [0.75, 221, 224, 220],
    [1.0, 235, 235, 230]
];

export const CLOUD_COVER_OVERLAY_PALETTE = Array.from({ length: 256 }, (_, index) => {
    const coverage = index / 255;
    let toneIndex = 0;
    while (toneIndex < CLOUD_COVER_OVERLAY_TONES.length - 2 && coverage > CLOUD_COVER_OVERLAY_TONES[toneIndex + 1][0]) {
        toneIndex++;
    }
    const lower = CLOUD_COVER_OVERLAY_TONES[toneIndex];
    const upper = CLOUD_COVER_OVERLAY_TONES[toneIndex + 1];
    const blend = (coverage - lower[0]) / (upper[0] - lower[0]);
    return {
        r: Math.round(lower[1] + (upper[1] - lower[1]) * blend),
        g: Math.round(lower[2] + (upper[2] - lower[2]) * blend),
        b: Math.round(lower[3] + (upper[3] - lower[3]) * blend),
        a: Math.round(coverage * 0.88 * 255)
    };
});

export const CLOUD_COVER_LIGHT_DEFAULT_PALETTE = Array.from({ length: 256 }, (_, index) => ({
    r: 0x52,
    g: 0x66,
    b: 0x7A,
    a: Math.round((index / 255) * 0.88 * 255)
}));

// 💨 500mb & 700mb Wind Speed Palette (knots, mapped to parameters.json scaling)
export const W500_PALETTE = createNonLinearPrecipPalette(
    W500_LEVELS,
    W500_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

// 💨 850mb & 925mb Wind Speed Palette (knots, mapped to parameters.json scaling)
export const W850_PALETTE = createNonLinearPrecipPalette(
    W850_LEVELS,
    W850_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

export const W10_PALETTE = createNonLinearPrecipPalette(
    W10_LEVELS,
    W10_COLORS,
    [0.0, 50.0, 75.0, 100.0, 125.0, 150.0, 175.0, 200.0, 250.0],
    [0, 40, 75, 110, 145, 180, 210, 235, 255],
    256
);

/**
 * 🌟 Dynamic Palette Selector
 */
export function getPaletteForParameter(paramId, manifest = null) {
    const id = (paramId || '').toLowerCase();
    const active = (stateManager.activeParam || stateManager.paramConfig?.id || '').toLowerCase();
    if (id === '2t' || id === '2d' || id === 'feels_like' || (id === 'temp' && (active === '2t' || !active))) {
        return TEMP_2M_PALETTE;
    }
    if (id === 'theta_2pvu') {
        return DYNAMIC_TROPOPAUSE_PALETTE;
    }
    if (id.startsWith('omega')) {
        return OMEGA_LIGHT_PALETTE;
    }
    if (id.startsWith('sepv')) {
        return SEPV_PALETTE;
    }
    if (id.startsWith('tadv_')) {
        return TEMP_ADV_PALETTE;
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
    if (id === '2t_anom') {
        return T2M_ANOM_PALETTE;
    }
    if (id === 't850_anom' || id === 't700_anom' || id === 't500_anom' || id === 't100_anom' || id === 't50_anom' || id === 't10_anom') {
        return T850_ANOM_PALETTE;
    }
    if (id === 'mslp_anom') {
        return MSLP_ANOM_PALETTE;
    }
    if (id === 'z100_anom' || id === 'z50_anom') {
        return Z100_ANOM_PALETTE;
    }
    if (id === 'z500_anom' || id === 'z850_anom' || id === 'z700_anom' || id.includes('height_anom')) {
        return Z500_ANOM_PALETTE;
    }
    if (id === 'pwat_anom' || id === 'moisture_anom') {
        return PWAT_ANOM_PALETTE;
    }
    if (id.startsWith('tp_') && id.endsWith('_anom')) {
        return PRECIP_ANOM_PALETTE;
    }
    if (id === 'lr700_500_anom') {
        return LR_ANOM_PALETTE;
    }
    if (id === 'w100_anom' || id === 'w50_anom' || id.startsWith('w') && id.endsWith('_anom')) {
        return WIND_ANOM_PALETTE;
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
    if (id === 'ivt') {
        return IVT_PALETTE;
    }
    if (id === 'mt_1000_700' || id === 'mt_850_500') {
        return MT_DEEP_PALETTE;
    }
    if (id === 'mt_850_700' || id === 'mt_700_500') {
        return MT_MID_PALETTE;
    }
    if (id === 'rh' || /^rh\d+$/.test(id) || id.includes('rh_') || id.includes('humidity')) {
        return RH_PALETTE;
    }
    if (id === 'qvec' || id.startsWith('qvec_')) {
        return QVEC_PALETTE;
    }
    if (id === 'qdiv' || id.startsWith('qdiv_')) {
        return QDIV_PALETTE;
    }
    if (id === 'tcc' || id === 'lcc' || id === 'mcc' || id === 'hcc' || id.includes('cloud')) {
        return CLOUD_COVER_PALETTE;
    }
    if (id === 'pva' || id.includes('pva') || id === 'vo' || id.includes('vort')) {
        return PVA_PALETTE;
    }
    if (id === 'vo700' || id === 'vo850') {
        return VO_PALETTE;
    }
    if (id === 'w250' || id === 'w300') {
        return W250_PALETTE;
    }
    if (id === 'w500' || id === 'w700' || id === 'w100' || id === 'w50' || id === 'w10_mb' || id === 'z500') {
        return W500_PALETTE;
    }
    if (id === 'w850' || id === 'w925') {
        return W850_PALETTE;
    }
    if (id === 'w10' || id === 'gust10' || id === 'max_gust10'){
        return W10_PALETTE;
    }
    if (id.startsWith('fzra')) {
        return FRZR_PALETTE;
    }
    if (id === 'cape'){
        return CAPE_PALETTE;
    }
    if (id.includes('wind')) {
        return W850_PALETTE;
    }
    // All other parameters (temperatures: t1000, t925, t850, t700, t600, t500, t400, etc.)
    return createTemperaturePalette(TEMP_COLORS, TEMP_STOPS_F, 256, manifest);
}
