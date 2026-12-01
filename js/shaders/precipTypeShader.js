// js/shaders/precipTypeShader.js
import { getPaletteForParameter as getLightPalette, FRZR_PALETTE, SLEET_PALETTE, SNOW_PALETTE } from '../config/palettes.js';
import { getPaletteForParameter as getDarkPalette } from '../config/darkPalettes.js';
import { stateManager } from '../core/stateManager.js';

/**
 * 🌟 Generates an interleaved vertex buffer [x, y, u, v]
 * Continuous x values prevent any antimeridian wrapping streak in 2D and 3D!
 */
function createSubdividedGrid(minX = -1.0, maxX = 2.0, cols = 96, rows = 48, includeCaps = true) {
    const vertices = [];
    const dx = (maxX - minX) / cols;
    const dy = 1.0 / rows;

    function mercatorYToV(y) {
        const mercY = (0.5 - y) * 6.28318530718;
        const latRad = 2.0 * Math.atan(Math.exp(mercY)) - 1.57079632679;
        return 0.5 - (latRad / 3.14159265359);
    }

    const vTopEdge = mercatorYToV(0.0);    // ~0.0275 (85.05°N)
    const vBottomEdge = mercatorYToV(1.0); // ~0.9725 (85.05°S)

    // 1. Main Grid Body first (85.05°N to 85.05°S)
    for (let r = 0; r < rows; r++) {
        const y0 = r * dy;
        const y1 = (r + 1) * dy;
        const v0 = mercatorYToV(y0);
        const v1 = mercatorYToV(y1);

        for (let c = 0; c < cols; c++) {
            const x0 = minX + c * dx;
            const x1 = minX + (c + 1) * dx;

            vertices.push(
                x0, y0, x0, v0,
                x1, y0, x1, v0,
                x0, y1, x0, v1,
                x0, y1, x0, v1,
                x1, y0, x1, v0,
                x1, y1, x1, v1
            );
        }
    }

    const bodyVertexCount = vertices.length / 4;

    if (includeCaps) {
        // 2. North Polar Cap (85.05°N to exact 90°N pole)
        for (let c = 0; c < cols; c++) {
            const x0 = minX + c * dx;
            const x1 = minX + (c + 1) * dx;
            const xMid = (x0 + x1) * 0.5;

            vertices.push(
                x0, 0.0, x0, vTopEdge,
                x1, 0.0, x1, vTopEdge,
                xMid, -10.0, xMid, 0.0
            );
        }

        // 3. South Polar Cap (-85.05°S to exact -90°S pole)
        for (let c = 0; c < cols; c++) {
            const x0 = minX + c * dx;
            const x1 = minX + (c + 1) * dx;
            const xMid = (x0 + x1) * 0.5;

            vertices.push(
                x0, 1.0, x0, vBottomEdge,
                xMid, 10.0, xMid, 1.0,
                x1, 1.0, x1, vBottomEdge
            );
        }
    }

    return {
        data: new Float32Array(vertices),
        bodyVertexCount,
        totalVertexCount: vertices.length / 4
    };
}

const fragmentShaderBody = `
    // 🌟 Cell-Confined Bilinear Interpolation (Confined strictly to the 4 corners of the active grid cell)
    // Prevents steep gradients (e.g. 15-20" snow 35 miles away) from artificially bleeding across boundaries.
    float sampleCellBilinear(sampler2D tex, vec2 uv, vec2 texRes) {
        vec2 pos = uv * texRes - 0.5;
        vec2 i = floor(pos);
        vec2 f = fract(pos);

        vec2 invTex = 1.0 / texRes;
        
        // Cyclic longitude wrap on X, clamped latitude on Y
        float x0 = fract((i.x + 0.5) * invTex.x);
        float x1 = fract((i.x + 1.5) * invTex.x);
        float y0 = clamp((i.y + 0.5) * invTex.y, 0.0, 1.0);
        float y1 = clamp((i.y + 1.5) * invTex.y, 0.0, 1.0);

        float v00 = texture(tex, vec2(x0, y0)).r;
        float v10 = texture(tex, vec2(x1, y0)).r;
        float v01 = texture(tex, vec2(x0, y1)).r;
        float v11 = texture(tex, vec2(x1, y1)).r;

        return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
    }

    vec4 getPtypeColor(float code, float palU, sampler2D palTex, sampler2D frzrTex, sampler2D sleetTex, sampler2D snowTex) {
        if (code == 5.0 || code == 6.0 || code == 9.0 || code == 10.0) {
            return texture(snowTex, vec2(palU, 0.5));
        } else if (code == 3.0 || code == 4.0 || code == 12.0) {
            return texture(frzrTex, vec2(palU, 0.5));
        } else if (code == 7.0 || code == 8.0) {
            return texture(sleetTex, vec2(palU, 0.5));
        }
        return texture(palTex, vec2(palU, 0.5));
    }

    vec4 sampleSmoothPtypeColor(sampler2D ptypeTex, vec2 uv, vec2 texRes, float palU, sampler2D palTex, sampler2D frzrTex, sampler2D sleetTex, sampler2D snowTex) {
        vec2 pos = uv * texRes - 0.5;
        vec2 i = floor(pos);
        vec2 f = fract(pos);
        vec2 invTex = 1.0 / texRes;

        // 🌟 5x5 Isotropic Gaussian Curvature Filter (sigma = 1.15)
        // Eliminates 1-cell checkerboard scalloping, teeth, and isolated convective specks,
        // transforming discrete ptype decisions into broad, sweeping, natural curves!
        const float invTwoSigmaSq = 0.378;

        float wy[5];
        for (int y = 0; y < 5; y++) {
            float d = float(y - 2) - f.y;
            wy[y] = exp(-d * d * invTwoSigmaSq);
        }

        float wx[5];
        for (int x = 0; x < 5; x++) {
            float d = float(x - 2) - f.x;
            wx[x] = exp(-d * d * invTwoSigmaSq);
        }

        float wSnow = 0.0;
        float wFrzr = 0.0;
        float wSleet = 0.0;
        float wRain = 0.0;

        for (int dy = -2; dy <= 2; dy++) {
            float yCoord = clamp((i.y + float(dy) + 0.5) * invTex.y, 0.0, 1.0);
            float weightY = wy[dy + 2];

            for (int dx = -2; dx <= 2; dx++) {
                float xCoord = fract((i.x + float(dx) + 0.5) * invTex.x + 1.0);
                float weight = weightY * wx[dx + 2];

                // 🌟 P-Type code is sampled directly from the green channel
                float code = floor(texture(ptypeTex, vec2(xCoord, yCoord)).g * 255.0 + 0.5);

                if (code == 5.0 || code == 6.0 || code == 9.0 || code == 10.0) {
                    wSnow += weight;
                } else if (code == 3.0 || code == 4.0 || code == 12.0) {
                    wFrzr += weight;
                } else if (code == 7.0 || code == 8.0) {
                    wSleet += weight;
                } else if (code > 0.5) {
                    wRain += weight;
                }
            }
        }

        float totalPrecip = wSnow + wFrzr + wSleet + wRain;
        if (totalPrecip < 0.0001) {
            return texture(palTex, vec2(palU, 0.5));
        }

        // Dominant category selection with clean solid colors (zero blurriness, zero fake freezing rain)
        float maxW = max(max(wSnow, wSleet), max(wFrzr, wRain));

        if (maxW == wFrzr) {
            return texture(frzrTex, vec2(palU, 0.5));
        } else if (maxW == wSleet) {
            return texture(sleetTex, vec2(palU, 0.5));
        } else if (maxW == wSnow) {
            return texture(snowTex, vec2(palU, 0.5));
        } else {
            return texture(palTex, vec2(palU, 0.5));
        }
    }
`;

function createPrecipPaletteTexture(gl, paletteHexArray, transparentFirst = true) {
    const paletteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, paletteTex);
    const paletteData = new Uint8Array(paletteHexArray.length * 4);
    
    paletteHexArray.forEach((hex, i) => {
        if (hex === 'transparent' || !hex || (transparentFirst && i === 0)) {
            paletteData[i * 4]     = 0;
            paletteData[i * 4 + 1] = 0;
            paletteData[i * 4 + 2] = 0;
            paletteData[i * 4 + 3] = 0;
        } else {
            const num = parseInt(hex.replace('#', ''), 16);
            paletteData[i * 4]     = (num >> 16) & 255;
            paletteData[i * 4 + 1] = (num >> 8) & 255;
            paletteData[i * 4 + 2] = num & 255;
            paletteData[i * 4 + 3] = 255;
        }
    });

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, paletteHexArray.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, paletteData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return paletteTex;
}

export function createPrecipTypeShaderLayer(mapInstance) {
    return {
        id: 'weather-gpu-shader',
        type: 'custom',
        chunkTextures: {},
        frameSources: {},
        textureLru: [],
        activeTex: null,
        paletteTex: null,
        frzrPaletteTex: null,
        sleetPaletteTex: null,
        snowPaletteTex: null,
        texResolution: [1440.0, 721.0],
        programs: {},
        vertexCount: 0,

        clearTextures: function() {
            if (!this.gl) return;
            for (const key in this.chunkTextures) {
                if (this.chunkTextures[key]) {
                    this.gl.deleteTexture(this.chunkTextures[key]);
                }
            }
            this.chunkTextures = {};
            this.frameSources = {};
            this.textureLru = [];
            this.activeTex = null;
        },

        onRemove: function(map, gl) {
            this.clearTextures();
            for (const key of ['paletteTex', 'frzrPaletteTex', 'sleetPaletteTex', 'snowPaletteTex']) {
                if (this[key]) { gl.deleteTexture(this[key]); this[key] = null; }
            }
            if (this.mercVertexBuffer) { gl.deleteBuffer(this.mercVertexBuffer); this.mercVertexBuffer = null; }
            if (this.globeVertexBuffer) { gl.deleteBuffer(this.globeVertexBuffer); this.globeVertexBuffer = null; }
            for (const k in this.programs) {
                if (this.programs[k]) gl.deleteProgram(this.programs[k]);
            }
            this.programs = {};
        },

        updatePalette: function(paramIdOrHexArray) {
            if (!this.gl) return;
            let hexArray;
            if (Array.isArray(paramIdOrHexArray)) {
                hexArray = paramIdOrHexArray;
            } else {
                const paletteFunc = (stateManager.currentTheme === 'dark') ? getDarkPalette : getLightPalette;
                hexArray = paletteFunc(paramIdOrHexArray || stateManager.activeParam || 'prate');
            }

            if (this.paletteTex) {
                this.gl.deleteTexture(this.paletteTex);
            }
            this.paletteTex = createPrecipPaletteTexture(this.gl, hexArray, true);
            mapInstance.triggerRepaint();
        },
        
        onAdd: function (map, gl) {
            this.gl = gl;

            // 2D flat Mercator mesh (-1..2 for seamless horizontal wrapping)
            const mercGrid = createSubdividedGrid(-1.0, 2.0, 96, 48, false);
            this.mercVertexCount = mercGrid.totalVertexCount;
            this.mercVertexBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.mercVertexBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, mercGrid.data, gl.STATIC_DRAW);

            // 3D Globe / fold mesh (strictly 0..1 — no duplicate world storms or horizon overlap)
            const globeGrid = createSubdividedGrid(0.0, 1.0, 144, 72, true);
            this.globeBodyCount = globeGrid.bodyVertexCount;
            this.globeTotalCount = globeGrid.totalVertexCount;
            this.globeVertexBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.globeVertexBuffer);
            gl.bufferData(gl.ARRAY_BUFFER, globeGrid.data, gl.STATIC_DRAW);

            this.vertexBuffer = this.mercVertexBuffer;
            this.vertexCount = this.mercVertexCount;

            const paletteFunc = (stateManager.currentTheme === 'dark') ? getDarkPalette : getLightPalette;
            const initialPalette = paletteFunc(stateManager.activeParam || 'prate');
            this.paletteTex = createPrecipPaletteTexture(gl, initialPalette, true);
            this.frzrPaletteTex = createPrecipPaletteTexture(gl, FRZR_PALETTE, true);
            this.sleetPaletteTex = createPrecipPaletteTexture(gl, SLEET_PALETTE, true);
            this.snowPaletteTex = createPrecipPaletteTexture(gl, SNOW_PALETTE, true);
        },

        getProgram: function(gl, shaderData) {
            const variant = shaderData?.variantName || 'default';
            if (this.programs[variant]) {
                return this.programs[variant];
            }

            const isGlobe = (variant === 'globe');
            let vsSource, fsSource;

            if (shaderData && shaderData.vertexShaderPrelude) {
                vsSource = `#version 300 es
                ${shaderData.vertexShaderPrelude}
                ${shaderData.define || ''}

                in vec2 a_pos;
                in vec2 a_uv;
                out vec2 v_uv;

                void main() {
                    v_uv = a_uv;

                    ${isGlobe ? `
                    if (a_pos.y < -5.0) {
                        vec3 pos = vec3(0.0, 1.0, 0.0);
                        if (dot(pos, u_projection_clipping_plane.xyz) + u_projection_clipping_plane.w < 0.0) {
                            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
                        } else {
                            gl_Position = u_projection_matrix * vec4(pos, 1.0);
                        }
                    } else if (a_pos.y > 5.0) {
                        vec3 pos = vec3(0.0, -1.0, 0.0);
                        if (dot(pos, u_projection_clipping_plane.xyz) + u_projection_clipping_plane.w < 0.0) {
                            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
                        } else {
                            gl_Position = u_projection_matrix * vec4(pos, 1.0);
                        }
                    } else {
                        gl_Position = projectTile(a_pos);
                    }
                    ` : `
                    if (a_pos.y < -5.0 || a_pos.y > 5.0) {
                        gl_Position = vec4(0.0, 0.0, -2.0, 0.0);
                    } else {
                        gl_Position = projectTile(a_pos);
                    }
                    `}
                }
                `;

                fsSource = `#version 300 es
                precision highp float;

                in vec2 v_uv;
                out vec4 fragColor;

                uniform sampler2D u_dataTexture;
                uniform sampler2D u_paletteTexture;
                uniform sampler2D u_frzrPalette;
                uniform sampler2D u_sleetPalette;
                uniform sampler2D u_snowPalette;
                uniform float u_hasPtype;
                uniform float u_opacity;
                uniform vec2 u_texResolution;

                ${fragmentShaderBody}

                void main() {
                    vec2 uv = vec2(fract(v_uv.x), clamp(v_uv.y, 0.0, 1.0));
                    float rawVal = sampleCellBilinear(u_dataTexture, uv, u_texResolution);

                    if (rawVal < 0.00001) {
                        discard;
                    }

                    float palIndex = clamp(rawVal * 255.0, 0.0, 255.0);
                    float palU = (palIndex + 0.5) / 256.0;
                    vec4 color = texture(u_paletteTexture, vec2(palU, 0.5));

                    if (u_hasPtype > 0.5) {
                        color = sampleSmoothPtypeColor(u_dataTexture, uv, u_texResolution, palU, u_paletteTexture, u_frzrPalette, u_sleetPalette, u_snowPalette);
                    }
                    
                    if (color.a == 0.0) {
                        discard;
                    }

                    fragColor = vec4(color.rgb, color.a * u_opacity);
                }
                `;
            } else {
                vsSource = `
                attribute vec2 a_pos;
                attribute vec2 a_uv;
                varying vec2 v_uv;
                uniform mat4 u_matrix;

                void main() {
                    v_uv = a_uv;
                    if (a_pos.y < -5.0 || a_pos.y > 5.0) {
                        gl_Position = vec4(0.0, 0.0, -2.0, 0.0);
                    } else {
                        gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
                    }
                }
                `;

                fsSource = `
                precision highp float;
                varying vec2 v_uv;
                uniform sampler2D u_dataTexture;
                uniform sampler2D u_paletteTexture;
                uniform sampler2D u_frzrPalette;
                uniform sampler2D u_sleetPalette;
                uniform sampler2D u_snowPalette;
                uniform float u_hasPtype;
                uniform float u_opacity;
                uniform vec2 u_texResolution;

                ${fragmentShaderBody.replace(/texture\(/g, 'texture2D(')}

                void main() {
                    vec2 uv = vec2(fract(v_uv.x), clamp(v_uv.y, 0.0, 1.0));
                    float rawVal = sampleCellBilinear(u_dataTexture, uv, u_texResolution);

                    if (rawVal < 0.00001) {
                        discard;
                    }

                    float palIndex = clamp(rawVal * 255.0, 0.0, 255.0);
                    float palU = (palIndex + 0.5) / 256.0;
                    vec4 color = texture2D(u_paletteTexture, vec2(palU, 0.5));

                    if (u_hasPtype > 0.5) {
                        color = sampleSmoothPtypeColor(u_dataTexture, uv, u_texResolution, palU, u_paletteTexture, u_frzrPalette, u_sleetPalette, u_snowPalette);
                    }
                    
                    if (color.a == 0.0) {
                        discard;
                    }

                    gl_FragColor = vec4(color.rgb, color.a * u_opacity);
                }
                `;
            }

            const vs = gl.createShader(gl.VERTEX_SHADER);
            gl.shaderSource(vs, vsSource);
            gl.compileShader(vs);

            const fs = gl.createShader(gl.FRAGMENT_SHADER);
            gl.shaderSource(fs, fsSource);
            gl.compileShader(fs);

            const prog = gl.createProgram();
            gl.attachShader(prog, vs);
            gl.attachShader(prog, fs);
            gl.linkProgram(prog);

            this.programs[variant] = prog;
            return prog;
        },
        
        preloadChunkTexture: function(chunkIndex, source) {
            if (!this.gl || !source) return;

            if (source.frames && Array.isArray(source.frames)) {
                if (source.width && source.height) {
                    this.texResolution = [source.width, source.height];
                }
                const hasPtype = Boolean(source.hasPtype && source.ptypeFrames);
                source.frames.forEach((frameData, fIdx) => {
                    const key = `${chunkIndex}_${fIdx}`;
                    if (!this.frameSources[key] && frameData) {
                        this.frameSources[key] = source.isRaw
                            ? {
                                isRaw: true,
                                rawBytes: frameData,
                                ptypeBytes: hasPtype ? source.ptypeFrames[fIdx] : null,
                                width: source.width,
                                height: source.height
                            }
                            : { isRaw: false, img: frameData, width: source.width, height: source.height };
                    }
                });
            } else {
                const key = `${chunkIndex}_0`;
                if (!this.frameSources[key]) {
                    this.frameSources[key] = { isRaw: false, img: source };
                }
                this.frameSources[chunkIndex] = this.frameSources[key];
            }
        },

        updateFrame: function (frameState) {
            if (!this.gl || !frameState) return;
            const gl = this.gl;
            const cIdx = frameState.chunkIndex;
            const fIdx = frameState.frameIndex !== undefined ? frameState.frameIndex : (frameState.col || 0);
            const key = this.frameSources[`${cIdx}_${fIdx}`] || this.chunkTextures[`${cIdx}_${fIdx}`]
                ? `${cIdx}_${fIdx}`
                : String(cIdx);

            if (!this.chunkTextures[key] && this.frameSources[key]) {
                const src = this.frameSources[key];
                const tex = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, tex);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

                if (src.isRaw && src.rawBytes) {
                    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
                    const numPixels = src.width * src.height;
                    if (src.ptypeBytes) {
                        if (isWebGL2) {
                            const rgData = new Uint8Array(numPixels * 2);
                            for (let i = 0; i < numPixels; i++) {
                                rgData[i * 2] = src.rawBytes[i];
                                rgData[i * 2 + 1] = src.ptypeBytes[i];
                            }
                            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
                            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, src.width, src.height, 0, gl.RG, gl.UNSIGNED_BYTE, rgData);
                        } else {
                            const rgbaData = new Uint8Array(numPixels * 4);
                            for (let i = 0; i < numPixels; i++) {
                                rgbaData[i * 4] = src.rawBytes[i];
                                rgbaData[i * 4 + 1] = src.ptypeBytes[i];
                                rgbaData[i * 4 + 3] = 255;
                            }
                            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.width, src.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaData);
                        }
                    } else {
                        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
                        if (isWebGL2) {
                            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, src.width, src.height, 0, gl.RED, gl.UNSIGNED_BYTE, src.rawBytes);
                        } else {
                            gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, src.width, src.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, src.rawBytes);
                        }
                    }
                    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
                } else if (src.img) {
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.img);
                }

                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

                this.chunkTextures[key] = tex;
            }

            if (this.chunkTextures[key]) {
                const lruIdx = this.textureLru.indexOf(key);
                if (lruIdx !== -1) this.textureLru.splice(lruIdx, 1);
                this.textureLru.push(key);

                const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
                const maxTextures = isMobile ? 12 : 48;
                while (this.textureLru.length > maxTextures) {
                    const oldestKey = this.textureLru.shift();
                    if (oldestKey !== key && this.chunkTextures[oldestKey]) {
                        gl.deleteTexture(this.chunkTextures[oldestKey]);
                        delete this.chunkTextures[oldestKey];
                    }
                }

                const src = this.frameSources[key];
                if (src?.width && src?.height) {
                    this.texResolution = [src.width, src.height];
                }
                this.activeTex = this.chunkTextures[key];
            }

            mapInstance.triggerRepaint();
        },

        render: function (gl, matrixOrArgs) {
            if (!this.activeTex) return;

            const isV5 = Boolean(matrixOrArgs && (matrixOrArgs.defaultProjectionData || matrixOrArgs.shaderData));
            const shaderData = isV5 ? matrixOrArgs.shaderData : null;
            const projData = isV5 ? matrixOrArgs.defaultProjectionData : null;
            const matrix = isV5 
                ? (matrixOrArgs.modelViewProjectionMatrix || projData?.mainMatrix) 
                : matrixOrArgs;

            const program = this.getProgram(gl, shaderData);
            if (!program) return;

            gl.useProgram(program);
            
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.activeTex);
            gl.uniform1i(gl.getUniformLocation(program, 'u_dataTexture'), 0);

            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
            gl.uniform1i(gl.getUniformLocation(program, 'u_paletteTexture'), 1);

            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_2D, this.frzrPaletteTex);
            gl.uniform1i(gl.getUniformLocation(program, 'u_frzrPalette'), 2);

            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, this.sleetPaletteTex);
            gl.uniform1i(gl.getUniformLocation(program, 'u_sleetPalette'), 3);

            gl.activeTexture(gl.TEXTURE4);
            gl.bindTexture(gl.TEXTURE_2D, this.snowPaletteTex);
            gl.uniform1i(gl.getUniformLocation(program, 'u_snowPalette'), 4);

            gl.uniform1f(gl.getUniformLocation(program, 'u_hasPtype'), 1.0);

            if (projData) {
                const locMain = gl.getUniformLocation(program, 'u_projection_matrix');
                if (locMain) gl.uniformMatrix4fv(locMain, false, projData.mainMatrix);

                const locFallback = gl.getUniformLocation(program, 'u_projection_fallback_matrix');
                if (locFallback) gl.uniformMatrix4fv(locFallback, false, projData.fallbackMatrix);

                const locCoords = gl.getUniformLocation(program, 'u_projection_tile_mercator_coords');
                if (locCoords) gl.uniform4f(locCoords, projData.tileMercatorCoords[0], projData.tileMercatorCoords[1], projData.tileMercatorCoords[2], projData.tileMercatorCoords[3]);

                const locClip = gl.getUniformLocation(program, 'u_projection_clipping_plane');
                if (locClip) gl.uniform4f(locClip, projData.clippingPlane[0], projData.clippingPlane[1], projData.clippingPlane[2], projData.clippingPlane[3]);

                const locTrans = gl.getUniformLocation(program, 'u_projection_transition');
                const foldTrans = (stateManager.globeFoldTransition !== null && stateManager.globeFoldTransition !== undefined)
                    ? stateManager.globeFoldTransition
                    : projData.projectionTransition;
                if (locTrans) gl.uniform1f(locTrans, foldTrans);
            } else if (matrix) {
                const locMat = gl.getUniformLocation(program, 'u_matrix');
                if (locMat) gl.uniformMatrix4fv(locMat, false, matrix);
            }

            gl.uniform1f(gl.getUniformLocation(program, 'u_opacity'), 1.0);
            gl.uniform2f(gl.getUniformLocation(program, 'u_texResolution'), this.texResolution[0], this.texResolution[1]);

            const isGlobeVariant = Boolean(shaderData && shaderData.variantName === 'globe');
            const liveTrans = (stateManager.globeFoldTransition !== null && stateManager.globeFoldTransition !== undefined)
                ? stateManager.globeFoldTransition
                : (projData ? projData.projectionTransition : 0.0);
            const useGlobeMesh = isGlobeVariant || liveTrans > 0.0;
            const activeBuf = useGlobeMesh ? this.globeVertexBuffer : this.mercVertexBuffer;
            const drawCount = useGlobeMesh
                ? (liveTrans >= 0.985 ? this.globeTotalCount : this.globeBodyCount)
                : this.mercVertexCount;

            gl.bindBuffer(gl.ARRAY_BUFFER, activeBuf);
            
            const aPos = gl.getAttribLocation(program, 'a_pos');
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);

            const aUv = gl.getAttribLocation(program, 'a_uv');
            if (aUv !== -1) {
                gl.enableVertexAttribArray(aUv);
                gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
            }

            gl.disable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.drawArrays(gl.TRIANGLES, 0, drawCount);
        }
    };
}
