window.PIXI = PIXI;
if (PIXI.live2d && PIXI.live2d.SoundManager) { PIXI.live2d.SoundManager.play = () => {}; PIXI.live2d.SoundManager.volume = 0; }

if (!PIXI.utils.url) PIXI.utils.url = {};
if (!PIXI.utils.url.resolve) {
    PIXI.utils.url.resolve = function (from, to) {
        return new URL(to, new URL(from, window.location.href)).href;
    };
}

if (window.Live2DCubismCore && !Live2DCubismCore.Drawables.prototype.isInvertedMask) {
    Live2DCubismCore.Drawables.prototype.isInvertedMask = function (index) {
        return (this.constantFlags[index] & 8) !== 0;
    };
}

function installCubismColorShaders() {
    if (!window.PIXI || !PIXI.live2d || window.PIXI.live2d._colorShadersInstalled) return;
    const { CubismRenderer_WebGL, CubismShader_WebGL } = PIXI.live2d;
    if (!CubismRenderer_WebGL || !CubismShader_WebGL) return;

    PIXI.live2d._colorShadersInstalled = true;
    let currentDrawableIdx = -1;

    const texRegex = /texture2D\(\s*s_texture0\s*,\s*v_texCoord\s*\)\s*\*\s*u_baseColor/;
    const glslHeader = "uniform vec3 u_multiplyColor;uniform vec3 u_screenColor;vec4 drawableColor(vec4 tex){tex.rgb = tex.rgb * u_multiplyColor;tex.rgb = (tex.rgb + u_screenColor * tex.a) - (tex.rgb * u_screenColor);return tex;}";

    const origLoadShader = CubismShader_WebGL.prototype.loadShaderProgram;
    const origGenShaders = CubismShader_WebGL.prototype.generateShaders;
    const origSetupShader = CubismShader_WebGL.prototype.setupShaderProgram;

    CubismShader_WebGL.prototype.loadShaderProgram = function (gl, fragSrc) {
        const patchedSrc = texRegex.test(fragSrc)
            ? fragSrc.replace("void main()", `${glslHeader}void main()`).replace(texRegex, "drawableColor(texture2D(s_texture0, v_texCoord)) * u_baseColor")
            : fragSrc;
        return origLoadShader.call(this, gl, patchedSrc);
    };

    CubismShader_WebGL.prototype.generateShaders = function () {
        origGenShaders.call(this);
        for (let i = 1; i < 4; i++) {
            const set = this._shaderSets && this._shaderSets[i];
            if (set) {
                set.uniformMultiplyColorLocation = this.gl.getUniformLocation(set.shaderProgram, "u_multiplyColor");
                set.uniformScreenColorLocation = this.gl.getUniformLocation(set.shaderProgram, "u_screenColor");
            }
        }
    };
    CubismShader_WebGL.prototype.setupShaderProgram = function (...args) {
        origSetupShader.apply(this, args);
        const drawContext = args[0];
        if (!drawContext || drawContext.getClippingContextBufferForMask() != null) return;

        const hasClip = drawContext.getClippingContextBufferForDraw() != null;
        const isInverted = !!args[12];
        const set = this._shaderSets[1 + (hasClip ? (isInverted ? 2 : 1) : 0)];
        if (!set) return;

        const rawDrawables = drawContext.getModel().getModel().drawables;
        const multiplyColors = rawDrawables.multiplyColors;
        const screenColors = rawDrawables.screenColors;

        if (multiplyColors && screenColors && currentDrawableIdx >= 0) {
            const offset = currentDrawableIdx * 4;
            const r = multiplyColors[offset];
            const g = multiplyColors[offset + 1];
            const b = multiplyColors[offset + 2];
            const isValid = Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && (r > 0.001 || g > 0.001 || b > 0.001);

            if (isValid) {
                this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, r, g, b);
                this.gl.uniform3f(set.uniformScreenColorLocation ?? null, screenColors[offset] || 0, screenColors[offset + 1] || 0, screenColors[offset + 2] || 0);
            } else {
                this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, 1.0, 1.0, 1.0);
                this.gl.uniform3f(set.uniformScreenColorLocation ?? null, 0.0, 0.0, 0.0);
            }
        } else {
            this.gl.uniform3f(set.uniformMultiplyColorLocation ?? null, 1.0, 1.0, 1.0);
            this.gl.uniform3f(set.uniformScreenColorLocation ?? null, 0.0, 0.0, 0.0);
        }
    };

    CubismRenderer_WebGL.prototype.doDrawModel = function () {
        this.preDraw();
        const model = this.getModel();
        if (this._clippingManager) this._clippingManager.setupClippingContext(model, this);

        const count = model.getDrawableCount();
        const renderOrders = model.getDrawableRenderOrders();
        for (let i = 0; i < count; i++) {
            this._sortedDrawableIndexList[renderOrders[i]] = i;
        }

        const clipList = this._clippingManager ? this._clippingManager.getClippingContextListForDraw() : null;
        for (let i = 0; i < count; i++) {
            const idx = this._sortedDrawableIndexList[i];
            if (model.getDrawableDynamicFlagIsVisible(idx)) {
                this.setClippingContextBufferForDraw(clipList ? clipList[idx] : null);
                this.setIsCulling(model.getDrawableCulling(idx));
                currentDrawableIdx = idx;
                this.drawMesh(
                    model.getDrawableTextureIndices(idx),
                    model.getDrawableVertexIndexCount(idx),
                    model.getDrawableVertexCount(idx),
                    model.getDrawableVertexIndices(idx),
                    model.getDrawableVertices(idx),
                    model.getDrawableVertexUvs(idx),
                    model.getDrawableOpacity(idx),
                    model.getDrawableBlendMode(idx),
                    model.getDrawableInvertedMaskBit(idx)
                );
            }
        }
    };
}
//installCubismColorShaders();
function smoothDamp(current, target, velocity, smoothTime, deltaTime) {
    if (smoothTime <= 0) return { value: target, velocity: 0 };
    const omega = 2 / smoothTime;
    const x = omega * deltaTime;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = current - target;
    const temp = (velocity + omega * change) * deltaTime;
    const newVel = (velocity - omega * temp) * exp;
    return { value: target + (change + temp) * exp, velocity: newVel };
}

function applyParaRangeFocus(x, y, paraRange) {
    const base = [
        ["ParamEyeBallX", x],
        ["ParamEyeBallY", y],
        ["ParamAngleX", x * 30],
        ["ParamAngleY", y * 30],
        ["ParamAngleZ", x * y * -30],
        ["ParamBodyAngleX", x * 10]
    ];
    if (!paraRange) return base;
    return base.map(([id, val]) => {
        const bounds = paraRange[id];
        return Array.isArray(bounds) && bounds.length >= 2
            ? [id, Math.min(Math.max(val, bounds[0]), bounds[1])]
            : [id, val];
    });
}

class WriteDefaultsManager {
    constructor(coreModel) {
        this.target = coreModel;
        this.channels = new Map();
        this.channelsByTable = new WeakMap();
        this.boundTables = new WeakSet();
        const partCount = coreModel.getPartCount();
        this.partDefaults = new Float32Array(partCount);
        for (let i = 0; i < partCount; i++) {
            this.partDefaults[i] = coreModel.getPartOpacityByIndex(i);
        }
    }

    channelsOf(motionData) {
        let list = this.channelsByTable.get(motionData);
        if (!list) {
            list = (motionData.curves || [])
                .filter(c => c.type === 1 || c.type === 2)
                .map(c => ({ key: `${c.type}:${c.id}`, part: c.type === 2, id: c.id }));
            this.channelsByTable.set(motionData, list);
        }
        return list;
    }

    bind(motionData) {
        if (!motionData || this.boundTables.has(motionData)) return;
        this.boundTables.add(motionData);
        for (const { key, part, id } of this.channelsOf(motionData)) {
            if (this.channels.has(key)) continue;
            const idx = part ? this.target.getPartIndex(id) : this.target.getParameterIndex(id);
            const count = part ? this.target.getPartCount() : this.target.getParameterCount();
            if (idx < 0 || idx >= count) continue;
            const defVal = part ? this.partDefaults[idx] : this.target.getParameterDefaultValue(idx);
            this.channels.set(key, { part, index: idx, value: defVal, release: null });
        }
    }

    apply(motionDataList, dt, fadeSeconds = 0.2) {
        const activeKeys = new Set();
        for (const md of motionDataList) {
            if (!md) continue;
            this.bind(md);
            for (const { key } of this.channelsOf(md)) {
                activeKeys.add(key);
            }
        }

        for (const [key, ch] of this.channels) {
            if (activeKeys.has(key)) {
                ch.release = null;
                continue;
            }
            if (!ch.release) {
                const cur = ch.part ? this.target.getPartOpacityByIndex(ch.index) : this.target.getParameterValueByIndex(ch.index);
                ch.release = { from: cur, elapsed: 0, seconds: fadeSeconds };
            }
            ch.release.elapsed += dt;
            const ratio = ch.release.seconds > 0 ? Math.min(1, Math.max(0, ch.release.elapsed / ch.release.seconds)) : 1;
            const ease = ratio <= 0 ? 0 : (ratio >= 1 ? 1 : 0.5 - 0.5 * Math.cos(ratio * Math.PI));
            const nextVal = ch.release.from + (ch.value - ch.release.from) * ease;

            if (ch.part) {
                this.target.setPartOpacityByIndex(ch.index, nextVal);
            } else {
                this.target.setParameterValueByIndex(ch.index, nextVal);
            }
        }
    }
}
const QUOTE_BUTTONS = [
    { label: "Receive", motion: "get" },
    { label: "Log in", motion: "login" },
    { label: "View details", motion: "detail" },
    { label: "Main screen 1", motion: "main_1" },
    { label: "Main screen 2", motion: "main_2" },
    { label: "Main screen 3", motion: "main_3" },
    { label: "Normal touch", motion: "touch_body" },
    { label: "Special touch", motion: "touch_special" },
    { label: "Rub", motion: "touch_head" },
    { label: "Mission reminder", motion: "mission" },
    { label: "Mission complete", motion: "mission_complete" },
    { label: "Mail reminder", motion: "mail" },
    { label: "Return to port", motion: "home" },
    { label: "Upset", motion: "feeling1" },
    { label: "Stranger", motion: "feeling2" },
    { label: "Friendly", motion: "feeling3" },
    { label: "Crush", motion: "feeling4" },
    { label: "Love", motion: "feeling5" },
    { label: "Promise", motion: "wedding" },
    { label: "Commission complete", motion: "expedition" },
    { label: "Enhancing complete", motion: "upgrade" },
    { label: "Flagship fight", motion: "battle" },
    { label: "Victory", motion: "mvp" },
    { label: "Defeat", motion: "lose" },
    { label: "Skills", motion: "skill" },
    { label: "Low HP", motion: "hp_warning" },
    { label: "Present", motion: "gift" }
];

window.addEventListener('DOMContentLoaded', () => {
    window.viewerInstance = new Viewer();
});

class Viewer {
    constructor() {
        this.canvas = document.querySelector(".Canvas");
        this.selectCharacter = document.querySelector(".selectCharacter");
        this.selectAnimation = document.querySelector(".selectAnimation");
        this.currentSubtitles = {};
        this.currentCharFolder = "";
        this.model = null;
        this.voiceVolume = parseFloat(localStorage.getItem('voiceVolume') ?? 0.7);
		this.focusTarget = { x: 0, y: 0 };
        this.focusCurrent = { x: 0, y: 0 };
        this.focusVelocity = { x: 0, y: 0 };


        this.initUI();
        this.buildCharacterList();
        this.buildQuotesGrid();

        this.app = new PIXI.Application({
            backgroundColor: 0x11151c,
            backgroundAlpha: 0,
            resizeTo: window,
            antialias: true,
            stencil: true,
            premultipliedAlpha: false
        });
        this.canvas.innerHTML = "";
        this.canvas.appendChild(this.app.view);
        window.app = this.app;

        window.onresize = () => {
            this.app.renderer.resize(window.innerWidth, window.innerHeight);
            this.applyModelTransform();
        };

        this.bindCanvasInteractions();
        this.app.ticker.add(() => { if (!this.model) this.updateHitboxOverlay(); });

        if (typeof charData !== 'undefined') {
            const charValues = Object.values(charData);
            const savedChar = localStorage.getItem('selectedCharacter');
            const initValue = (savedChar && charValues.includes(savedChar)) ? savedChar : charValues[0];
            if (initValue) {
                this.loadCharacter(initValue);
            }
        }
    }
    applyModelTransform() {
        if (!this.model) {
            if (window.AllInOneBridge && typeof window.AllInOneBridge.updateExtraTransform === 'function') {
                window.AllInOneBridge.updateExtraTransform(this.currentCharFolder || "default");
            }
            return;
        }
        const width = window.innerWidth;
        const height = window.innerHeight;
        const charKey = this.currentCharFolder || "default";

        const designHeight = 1080;
        const screenRatio = height / designHeight;

        const core = this.model.internalModel && this.model.internalModel.coreModel;
        const ppu = (this.model.internalModel && this.model.internalModel.pixelsPerUnit)
            || (core && core._model && core._model.canvasinfo && core._model.canvasinfo.PixelsPerUnit)
            || 100;

        const entry = this.currentStates || {};
        const rawOffset = Array.isArray(entry.offset) ? entry.offset :[0, 0];
        const rawScale = (typeof entry.scale === 'number' && entry.scale > 0) ? entry.scale : 50;
        const newMainOffset = Array.isArray(entry.newMainOffset) ? entry.newMainOffset : [0, -10];
        const newMainScale = (typeof entry.newMainScale === 'number') ? entry.newMainScale : 1;

        const l = newMainScale * 1.5;
        const officialScale = (rawScale * l / Math.max(ppu, 1)) * screenRatio;

        const hX = newMainOffset[0] + l * (Number(rawOffset[0]) || 0);
        const hY = newMainOffset[1] + l * (Number(rawOffset[1]) || 0);
        const officialPosX = (width / 2) + (hX * screenRatio);
        const officialPosY = (height / 2) - (hY * screenRatio);

        const savedPct = parseFloat(localStorage.getItem('modelSizePct_' + charKey));
        const pct = (!isNaN(savedPct) && savedPct > 0) ? savedPct : 100;
        const finalScale = officialScale * (pct / 100);

        const sizeSlider = document.getElementById('modelSizeSlider');
        const sizeVal = document.getElementById('modelSizeVal');
        if (sizeSlider) sizeSlider.value = Math.round(pct);
        if (sizeVal) sizeVal.textContent = Math.round(pct);

        this.model.anchor.set(0.5, 0.5);
        this.model.scale.set(finalScale, finalScale);

        const manualOffsetX = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0);
        const manualOffsetY = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0);
        this.model.position.set(officialPosX + manualOffsetX, officialPosY + manualOffsetY);
    }

    resetView() {
        const charKey = this.currentCharFolder || "default";
        localStorage.removeItem('modelSizePct_' + charKey);
        localStorage.removeItem('modelOffsetX_' + charKey);
        localStorage.removeItem('modelOffsetY_' + charKey);
        const sizeSlider = document.getElementById('modelSizeSlider');
        const sizeVal = document.getElementById('modelSizeVal');
        if (sizeSlider) sizeSlider.value = 100;
        if (sizeVal) sizeVal.textContent = 100;
        this.applyModelTransform();

        localStorage.removeItem('backgroundSize');
        localStorage.removeItem('bgSize');
        const bgSlider = document.getElementById('bgSizeSlider') || document.getElementById('backgroundSizeSlider');
        const bgVal = document.getElementById('bgSizeVal') || document.getElementById('backgroundSizeVal');
        if (bgSlider) {
            bgSlider.value = 100;
            bgSlider.dispatchEvent(new Event('input'));
        }
        if (bgVal) bgVal.textContent = 100;
        const bgEl = document.getElementById('backgroundImagePosition');
        if (bgEl) bgEl.style.transform = 'scale(1)';
    }

    centerModelAndBG() {
        const charKey = this.currentCharFolder || "default";
        localStorage.setItem('modelOffsetX_' + charKey, 0);
        localStorage.setItem('modelOffsetY_' + charKey, 0);
        this.applyModelTransform();

        const bgPos = document.getElementById('backgroundImagePosition');
        if (bgPos) {
            bgPos.style.left = "0px";
            bgPos.style.top = "0px";
        }
        localStorage.setItem('backgroundX', 0);
        localStorage.setItem('backgroundY', 0);
    }

    async resetPose() {
        if (!this.model) return;
        this.paramOverrides = {};

        if (this.currentAudio) {
            this.currentAudio.pause();
            this.currentAudio.currentTime = 0;
        }
        const subBox = document.getElementById("l2d-subtitle");
        if (subBox) subBox.style.opacity = "0";

        if (this.nagamiController) {
            await this.nagamiController.resetInteractions();
            return;
        }

        const defs = this.model.internalModel.motionManager.definitions || {};
        const baseIdle = Object.keys(defs).find(k => k.toLowerCase() === 'idle') || 'idle';
        this.model.internalModel.motionManager.groups.idle = baseIdle;
        this.startAnimation(baseIdle);
    }

    initUI() {
		const lookCb = document.getElementById('lookAtPointerCheckbox');
		if (lookCb) {
			lookCb.addEventListener('change', () => {
				if (!lookCb.checked) {
					this.focusTarget = { x: 0, y: 0 };
				}
				if (this.nagamiController) {
					this.nagamiController.setFocusEnabled(lookCb.checked);
				}
			});
		}
        const toggleBtn = document.getElementById('toggleSidebarBtn');
        const sidebar = document.getElementById('sidebar');
        if (toggleBtn && sidebar) {
            toggleBtn.addEventListener('click', () => {
                sidebar.classList.toggle('collapsed');
            });
        }

        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
                btn.classList.add('active');
                const targetPane = document.getElementById(btn.dataset.tab);
                if (targetPane) targetPane.classList.add('active');
            });
        });

        const charModal = document.getElementById('charModal');
        const openBtn = document.getElementById('openCharModalBtn');
        const closeBtn = document.getElementById('closeCharModalBtn');
        const searchInput = document.getElementById('charSearchInput');

        if (openBtn && charModal) {
            openBtn.addEventListener('click', () => {
                charModal.classList.add('open');
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.dispatchEvent(new Event('input'));
                }
            });
        }
        if (closeBtn && charModal) {
            closeBtn.addEventListener('click', () => charModal.classList.remove('open'));
        }
        if (charModal) {
            charModal.addEventListener('click', (e) => {
                if (e.target === charModal) charModal.classList.remove('open');
            });
        }

        const alphaBar = document.getElementById('alphaFilterBar');
        if (alphaBar) {
            const letters = ['ALL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '#'];
            alphaBar.innerHTML = '';
            letters.forEach(char => {
                const btn = document.createElement('button');
                btn.textContent = char;
                Object.assign(btn.style, {
                    background: char === 'ALL' ? '#26a9e0' : '#222632',
                    color: char === 'ALL' ? '#0b131e' : '#e2e8f0',
                    border: '1px solid #32384a',
                    borderRadius: '4px',
                    padding: '4px 8px',
                    fontSize: '12px',
                    fontWeight: '700',
                    cursor: 'pointer'
                });
                btn.addEventListener('click', () => {
                    Array.from(alphaBar.children).forEach(b => {
                        b.style.background = '#222632';
                        b.style.color = '#e2e8f0';
                    });
                    btn.style.background = '#26a9e0';
                    btn.style.color = '#0b131e';

					document.querySelectorAll('.selectCharacter .skin-card-wrap').forEach(cardWrap => {
						const firstChar = (cardWrap.dataset.ship || '').trim().charAt(0).toUpperCase();
						if (char === 'ALL') {
							cardWrap.style.display = 'flex';
						} else if (char === '#') {
							cardWrap.style.display = !/[A-Z]/.test(firstChar) ? 'flex' : 'none';
						} else {
							cardWrap.style.display = (firstChar === char) ? 'flex' : 'none';
						}
					});
                });
                alphaBar.appendChild(btn);
            });
        }
        const volSlider = document.getElementById('voiceVolumeSlider');
        const volVal = document.getElementById('voiceVolumeVal');
        if (volSlider && volVal) {
            const initVol = Math.round(this.voiceVolume * 100);
            volSlider.value = initVol;
            volVal.textContent = initVol;
            volSlider.addEventListener('input', (e) => {
                const val = e.target.value;
                volVal.textContent = val;
                this.voiceVolume = val / 100;
                localStorage.setItem('voiceVolume', this.voiceVolume);
                if (this.currentAudio) this.currentAudio.volume = this.voiceVolume;
            });
        }

        const sizeSlider = document.getElementById('modelSizeSlider');
        const sizeVal = document.getElementById('modelSizeVal');
        if (sizeSlider && sizeVal) {
            sizeSlider.addEventListener('input', (e) => {
                const pct = Math.max(20, parseFloat(e.target.value));
                sizeVal.textContent = Math.round(pct);
                const charKey = this.currentCharFolder || "default";
                localStorage.setItem('modelSizePct_' + charKey, pct);
                this.applyModelTransform();
            });
        }

        const bgImg = document.getElementById('backgroundImage');
        const bgSlider = document.getElementById('backgroundSizeSlider');
        const bgVal = document.getElementById('bgSizeVal');
        const initBgSize = parseFloat(localStorage.getItem('backgroundSize') ?? 100);

        if (bgImg) {
            bgImg.style.width = initBgSize + "%";
            bgImg.style.height = initBgSize + "%";
        }
        if (bgSlider && bgVal) {
            bgSlider.value = initBgSize;
            bgVal.textContent = initBgSize;
            bgSlider.addEventListener('input', (e) => {
                const val = e.target.value;
                bgVal.textContent = val;
                if (bgImg) {
                    bgImg.style.width = val + "%";
                    bgImg.style.height = val + "%";
                }
                localStorage.setItem('backgroundSize', val);
            });
        }

        const bgPos = document.getElementById('backgroundImagePosition');
        if (bgPos) {
            bgPos.style.left = parseFloat(localStorage.getItem('backgroundX') || 0) + "px";
            bgPos.style.top = parseFloat(localStorage.getItem('backgroundY') || 0) + "px";
        }

        setInterval(() => {
            const chatterCb = document.getElementById('idleChatterCheckbox');
            if (chatterCb && chatterCb.checked && this.model) {
                const chatterPool = ["main_1", "main_2", "main_3", "touch_body", "touch_head"];
                const pick = chatterPool[Math.floor(Math.random() * chatterPool.length)];
                this.startAnimation(pick);
            }
        }, 15000);
        document.querySelectorAll('.slider-row input[type="range"]').forEach(slider => {
            const updateFromMouse = (clientX) => {
                const rect = slider.getBoundingClientRect();
                const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
                const min = parseFloat(slider.min || 0);
                const max = parseFloat(slider.max || 100);
                const step = parseFloat(slider.step || 1);
                let val = min + ratio * (max - min);
                val = Math.round(val / step) * step;
                slider.value = val;
                slider.dispatchEvent(new Event('input', { bubbles: true }));
            };

            slider.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                updateFromMouse(e.clientX);
                const onMove = (ev) => updateFromMouse(ev.clientX);
                const onUp = () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
            });
        });

        const charList = document.querySelector('.selectCharacter');
        const scrollTrack = document.getElementById('customCharScrollTrack');
        const scrollThumb = document.getElementById('customCharScrollThumb');

        if (charList && scrollTrack && scrollThumb) {
            const syncThumb = () => {
                const maxScroll = charList.scrollHeight - charList.clientHeight;
                if (maxScroll <= 0) {
                    scrollThumb.style.display = 'none';
                    return;
                }
                scrollThumb.style.display = 'block';
                const ratio = charList.scrollTop / maxScroll;
                const maxTop = scrollTrack.clientHeight - scrollThumb.clientHeight;
                scrollThumb.style.top = (ratio * maxTop) + 'px';
            };

            charList.addEventListener('scroll', syncThumb);
            if (openBtn) openBtn.addEventListener('click', () => setTimeout(syncThumb, 50));
            if (alphaBar) alphaBar.addEventListener('click', () => setTimeout(syncThumb, 50));

            const moveToClientY = (clientY) => {
                const rect = scrollTrack.getBoundingClientRect();
                const thumbH = scrollThumb.clientHeight;
                const maxTop = rect.height - thumbH;
                if (maxTop <= 0) return;
                const pos = Math.min(maxTop, Math.max(0, clientY - rect.top - (thumbH / 2)));
                const ratio = pos / maxTop;
                const maxScroll = charList.scrollHeight - charList.clientHeight;
                charList.scrollTop = ratio * maxScroll;
            };

            scrollTrack.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                moveToClientY(e.clientY);
                const onMove = (ev) => moveToClientY(ev.clientY);
                const onUp = () => {
                    window.removeEventListener('mousemove', onMove);
                    window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
            });
        }

        const resetViewBtn = document.getElementById('resetViewBtn');
        if (resetViewBtn) {
            resetViewBtn.addEventListener('click', () => this.resetView());
        }

        const centerBtn = document.getElementById('centerModelBtn')
            || Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Center Model'));
        if (centerBtn) {
            centerBtn.addEventListener('click', () => this.centerModelAndBG());
        }

        const resetPoseBtn = document.getElementById('resetPoseBtn');
        if (resetPoseBtn) {
            resetPoseBtn.addEventListener('click', () => this.resetPose());
        }

        const hitboxCb = document.getElementById('showHitboxesCheckbox');
        if (hitboxCb) {
            hitboxCb.addEventListener('change', () => {
                const overlay = document.getElementById('l2d-hitbox-overlay');
                if (overlay && !hitboxCb.checked) {
                    overlay.innerHTML = '';
                }
            });
        }

        const oathCb = document.getElementById('oathModeCheckbox');
        if (oathCb) {
            oathCb.checked = localStorage.getItem('oathMode') === 'true';
            oathCb.addEventListener('change', () => {
                localStorage.setItem('oathMode', oathCb.checked);
            });
        }
        const subCb = document.getElementById('showSubtitlesCheckbox');
        if (subCb) {
            const savedSub = localStorage.getItem('showSubtitles');
            subCb.checked = savedSub === null ? true : (savedSub === 'true');
            subCb.addEventListener('change', () => {
                localStorage.setItem('showSubtitles', subCb.checked);
                if (!subCb.checked) {
                    const subBox = document.getElementById("l2d-subtitle");
                    if (subBox) subBox.style.opacity = "0";
                }
            });
        }
    }
    buildCharacterList() {
        if (!this.selectCharacter || typeof charData === 'undefined') return;
        this.selectCharacter.innerHTML = '';

        let favs = [];
        try {
            favs = JSON.parse(localStorage.getItem('favoriteSkins') || '[]');
        } catch (_) {
            favs = [];
        }

        const bgSet = new Set(
            (typeof backgroundData !== 'undefined' ? backgroundData : [])
                .map(fn => fn.replace(/\.(png|jpg|jpeg|webp)$/i, '').toLowerCase())
        );

        Object.entries(charData).sort((a, b) => { const fa = favs.includes(a[1]) ? 0 : 1; const fb = favs.includes(b[1]) ? 0 : 1; return fa !== fb ? fa - fb : a[0].localeCompare(b[0]); }).forEach(([displayName, folder]) => {
            const parts = displayName.split(' - ');
            const shipName = parts[0] || displayName;
            const skinName = parts.slice(1).join(' - ') || 'Default';

            const wrap = document.createElement('div');
            wrap.className = 'skin-card-wrap';
            wrap.dataset.ship = shipName.toLowerCase();
            wrap.dataset.search = displayName.toLowerCase();

            const header = document.createElement('div');
            header.className = 'skin-ship-header';
            header.textContent = shipName;

            const card = document.createElement('label');
            card.className = 'skin-card';
            if (folder === this.currentCharFolder) card.classList.add('selected');

            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'selectedCharacter';
            radio.value = folder;
            radio.checked = (folder === this.currentCharFolder);

            const thumbBox = document.createElement('div');
            thumbBox.className = 'skin-thumb-box';

            const badges = document.createElement('div');
            badges.className = 'skin-badges';
            badges.innerHTML = (window.AllInOneBridge ? window.AllInOneBridge.getBadge(folder) : `<span class="skin-badge">L2D</span>`) +
                (bgSet.has(folder.toLowerCase()) ? `<span class="skin-badge">BG</span>` : '');

            const favBtn = document.createElement('button');
            favBtn.type = 'button';
            favBtn.className = 'skin-fav-btn' + (favs.includes(folder) ? ' active' : '');
            favBtn.textContent = favs.includes(folder) ? '★' : '☆';
            favBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const idx = favs.indexOf(folder);
                if (idx >= 0) {
                    favs.splice(idx, 1);
                } else {
                    favs.push(folder);
                }
                localStorage.setItem('favoriteSkins', JSON.stringify(favs));
                favBtn.classList.toggle('active', idx < 0);
                favBtn.textContent = idx < 0 ? '★' : '☆';
                const grid = this.selectCharacter;
                if (grid) {
                    const items = Array.from(grid.querySelectorAll('.skin-card-wrap'));
                    items.sort((a, b) => {
                        const va = a.querySelector('input')?.value || '';
                        const vb = b.querySelector('input')?.value || '';
                        const fa = favs.includes(va) ? 0 : 1;
                        const fb = favs.includes(vb) ? 0 : 1;
                        return fa !== fb ? fa - fb : (a.dataset.search || '').localeCompare(b.dataset.search || '');
                    });
                    items.forEach(el => grid.appendChild(el));
                    if (window.AllInOneBridge && typeof window.AllInOneBridge.applyCardFilter === 'function') {
                        window.AllInOneBridge.applyCardFilter();
                    }
                }
            });

            const img = document.createElement('img');
            img.alt = displayName;
            img.loading = 'lazy';
            const candidates = [
                `./assets/${folder}/icon.png`,
                `./assets/${folder}/icon.webp`,
                `./assets/${folder}/icon.jpg`,
                `./assets/${folder}/icon.jpeg`,
            ];
            let cIdx = 0;
            img.onerror = () => {
                cIdx += 1;
                if (cIdx < candidates.length) {
                    img.src = candidates[cIdx];
                } else {
                    img.onerror = null;
                }
            };
            img.src = candidates[0];

            thumbBox.appendChild(badges);
            thumbBox.appendChild(favBtn);
            thumbBox.appendChild(img);

            const title = document.createElement('div');
            title.className = 'skin-title';
            title.textContent = skinName;

            card.appendChild(radio);
            card.appendChild(thumbBox);
            card.appendChild(title);
            wrap.appendChild(header);
            wrap.appendChild(card);
            this.selectCharacter.appendChild(wrap);
        });

        this.selectCharacter.addEventListener('change', (e) => {
            if (e.target.name !== 'selectedCharacter') return;
            this.selectCharacter.querySelectorAll('.skin-card').forEach(c => c.classList.remove('selected'));
            const activeCard = e.target.closest('.skin-card');
            if (activeCard) activeCard.classList.add('selected');
            this.loadCharacter(e.target.value);
            const modal = document.getElementById('charModal');
            if (modal) modal.classList.remove('open');
        });
    }

    buildQuotesGrid() {
        const grid = document.getElementById('quotesGrid');
        if (!grid) return;
        grid.innerHTML = '';

        const defs = (this.model && this.model.internalModel && this.model.internalModel.motionManager.definitions) || {};
        const motionKeys = Object.keys(defs).map(k => k.toLowerCase());

        QUOTE_BUTTONS.forEach(item => {
            const btn = document.createElement('button');
            btn.className = 'quote-card';
            btn.dataset.motion = item.motion.toLowerCase();

            // Prüfen, ob eine Skin-spezifische Motion für diesen Quote im Modell existiert
            const mLow = item.motion.toLowerCase();
            const isSkinSpecific = motionKeys.includes(mLow) || motionKeys.includes(mLow + '_ex') ||
                (mLow === 'get' && motionKeys.includes('unlock'));
            if (isSkinSpecific) {
                btn.classList.add('skin-specific');
            }

            btn.innerHTML = `<span>${item.label}</span><div class="quote-progress"></div>`;
            btn.addEventListener('click', () => {
                this.startAnimation(item.motion);
            });
            grid.appendChild(btn);
        });
    }

    async loadCharacter(value) {
		if (window.NagamiBridge && window.NagamiBridge.ready) {
			await window.NagamiBridge.ready;
		}
        this.currentCharFolder = value;
        localStorage.setItem('selectedCharacter', value);

        const labelEl = document.querySelector('.selectCharacter input[value="' + value + '"]');
        const openBtn = document.getElementById('openCharModalBtn');
        if (labelEl) {
            labelEl.checked = true;
            const entry = Object.entries(charData).find(([, folder]) => folder === value);
            if (openBtn && entry) openBtn.textContent = entry[0];
        }



        this.currentSubtitles = {};
        fetch("./assets/" + value + "/subtitles.json")
            .then(res => res.ok ? res.json() : {})
            .then(data => { this.currentSubtitles = data; })
            .catch(() => { this.currentSubtitles = {}; });

        this.currentStates = null;
        this.paramOverrides = {};
        try {
            const stRes = await fetch("./assets/" + value + "/states.json");
            if (stRes.ok) {
                this.currentStates = await stRes.json();
            }
        } catch (e) {
            this.currentStates = null;
        }

        if (this._nagamiTicker) {
            this.app.ticker.remove(this._nagamiTicker);
            this._nagamiTicker = null;
        }
        if (this.nagamiController) {
            this.nagamiController.destroy();
            this.nagamiController = null;
        }

        if (this.model) {
            this.app.stage.removeChild(this.model);
            this.model.destroy({ children: true });
            this.model = null;
        }

        if (window.AllInOneBridge && typeof window.AllInOneBridge.handleCharacter === "function") {
            const handledExtra = await window.AllInOneBridge.handleCharacter(this, value);
            if (handledExtra) return;
        }

        const modelUrl = "./assets/" + value + "/" + value + ".model3.json";
        try {
            const model = await PIXI.live2d.Live2DModel.from(modelUrl, {
                autoHitTest: false,
                autoFocus: false,
                autoUpdate: false,
                useHighPrecisionMask: true
            });
            model.autoUpdate = false;
            this.model = model;

            const cm = model.internalModel.renderer && model.internalModel.renderer._clippingManager;
            const flags = model.internalModel.coreModel._model.drawables.constantFlags;
            if (cm && Array.isArray(cm._clippingContextListForDraw)) {
                cm._clippingContextListForDraw.forEach((ctx, idx) => {
                    if (ctx && (flags[idx] & 8) !== 0) {
                        if ('_isInvertedMask' in ctx) ctx._isInvertedMask = true;
                        if ('isInvertedMask' in ctx) ctx.isInvertedMask = true;
                    }
                });
            }

            const core = model.internalModel.coreModel;
            if (core && !core.getDrawableInvertedMaskBit) {
                core.getDrawableInvertedMaskBit = function (index) {
                    return (this._model.drawables.constantFlags[index] & 8) !== 0;
                };
            }

            const defs = model.internalModel.motionManager.definitions || {};
            const idleKey = Object.keys(defs).find(k => k.toLowerCase() === 'idle');
            if (idleKey) {
                model.internalModel.motionManager.groups.idle = idleKey;
            }

		model.internalModel.on('beforeModelUpdate', () => {
			const c = model.internalModel.coreModel;
			if (!c) return;

			const lookCb = document.getElementById('lookAtPointerCheckbox');
			const lookEnabled = !!(lookCb && lookCb.checked);
			const dt = Math.min(0.05, (this.app.ticker.deltaMS || 16.6) / 1000);
			const targetX = lookEnabled ? this.focusTarget.x : 0;
			const targetY = lookEnabled ? this.focusTarget.y : 0;

			const dx = smoothDamp(this.focusCurrent.x, targetX, this.focusVelocity.x, 0.15, dt);
			const dy = smoothDamp(this.focusCurrent.y, targetY, this.focusVelocity.y, 0.15, dt);
			this.focusCurrent.x = dx.value;
			this.focusVelocity.x = dx.velocity;
			this.focusCurrent.y = dy.value;
			this.focusVelocity.y = dy.velocity;

			if (lookEnabled || Math.abs(dx.value) > 0.001 || Math.abs(dy.value) > 0.001) {
				const paraRange = this.currentStates && this.currentStates.paraRange;
				for (const [paramId, val] of applyParaRangeFocus(dx.value, dy.value, paraRange)) {
					c.setParameterValueById(paramId, val);
				}
			}

			if (!this.paramOverrides) return;
			for (let paramId in this.paramOverrides) {
				if (paramId && paramId !== "empty") {
					c.setParameterValueById(paramId, this.paramOverrides[paramId]);
				}
			}
		});

            this.app.stage.addChild(model);
            this.applyModelTransform();
            this.populateAnimationsList(model);
			this.buildQuotesGrid();

            if (window.NagamiCore && window.NagamiCore.Controller) {
                if (this._nagamiTicker) {
                    this.app.ticker.remove(this._nagamiTicker);
                    this._nagamiTicker = null;
                }

                const animatorData = await window.NagamiCore.parseAnimator(fetch, modelUrl);
                const touchParts = (this.currentStates?.drags || []).map(d => d.part).filter(Boolean);
                const allTouch = Array.from(new Set(["TouchSpecial", "TouchHead", "TouchBody", ...touchParts]));

                this.nagamiController = new window.NagamiCore.Controller({
                    model: model,
                    live2d: PIXI.live2d,
                    config: {
                        defaultScale: 50,
                        designHeight: 1080,
                        dragRateMultipliers: { x: 0.2, y: 0.2, damping: 0.3 }
                    },
                    assistant: {
                        idleAction: "idle",
                        touchParts: allTouch
                    },
                    entry: this.currentStates || {},
                    interactions: !(document.getElementById('disableInteractions')?.checked),
                    censored: false,
                    animator: animatorData,
                    onSound: () => {},
                    playSound: () => {},
                    onActionChange: (action) => {
                        this.lastPlayedMotion = action.toLowerCase();
                    },
                    onIdleChange: () => {}
                });

                this.nagamiController.setFocusEnabled(!!document.getElementById('lookAtPointerCheckbox')?.checked);
                this.nagamiController.beginWarmup();
this.nagamiController.endWarmup();
                await this.nagamiController.trigger("idle", { force: true });
                setTimeout(() => this.startAnimation("login"), 250);

		this._nagamiTicker = () => {
			if (!this.nagamiController) return;
			this.nagamiController.update(this.app.ticker.deltaMS, window.innerHeight);

			const lookCb = document.getElementById('lookAtPointerCheckbox');
			const lookEnabled = !!(lookCb && lookCb.checked);
			const core = model.internalModel && model.internalModel.coreModel;
			if (lookEnabled && core) {
				const paraRange = this.currentStates && this.currentStates.paraRange;
				for (const [paramId, val] of applyParaRangeFocus(this.focusCurrent.x, this.focusCurrent.y, paraRange)) {
					core.setParameterValueById(paramId, val);
				}
				core.update();
			}

			this.updateHitboxOverlay();
		};
		this.app.ticker.add(this._nagamiTicker);
            }
        } catch (err) {
            console.error("Error loading Live2D model:", err);
        }
    }

    populateAnimationsList(model) {
        const oldAioPane = document.getElementById('aioAnimationsPane');
        if (oldAioPane) oldAioPane.remove();
        if (!this.selectAnimation) return;
        this.selectAnimation.style.display = '';
        this.selectAnimation.innerHTML = '';

        const definitions = model.internalModel.motionManager.definitions || {};
        const rawGroups = Object.keys(definitions).filter(g => g.toLowerCase() !== 'effect');

        const idleList = [];
        const mainLines = [];
        const touchList = [];
        const eventList = [];
        const dragList = [];

        const EVENT_LABELS = {
            mission: "Mission",
            mission_complete: "Mission Complete",
            complete: "Expedition Complete",
            expedition: "Expedition Complete",
            login: "Login",
            home: "Return to Port",
            mail: "Mail",
            wedding: "Pledge",
            get: "Receive",
            unlock: "Receive",
            detail: "View Details",
            mvp: "Victory",
            lose: "Defeat",
            upgrade: "Enhancing Complete",
            battle: "Flagship Fight",
            skill: "Skills",
            hp_warning: "Low HP",
            gift: "Present"
        };

        const TOUCH_LABELS = {
            touch_body: "Touch",
            touch_head: "Head Pat",
            touch_special: "Special Touch"
        };

        const naturalSort = (a, b) => a.group.localeCompare(b.group, undefined, { numeric: true, sensitivity: 'base' });

        rawGroups.forEach(group => {
            const low = group.toLowerCase();
            // _ex-Varianten ausblenden, da diese automatisch über den Oath-Mode-Schalter gesteuert werden
            if (low.endsWith('_ex')) return;

            if (/^idle\d*$/.test(low)) {
                const num = low.replace('idle', '');
                const label = num === '' ? 'Default' : `Idle Pose ${num}`;
                idleList.push({ group, label });
            } else if (/^main_\d+$/.test(low)) {
                const num = low.replace('main_', '');
                mainLines.push({ group, label: `Main Line ${num}` });
            } else if (TOUCH_LABELS[low]) {
                touchList.push({ group, label: TOUCH_LABELS[low] });
            } else if (low.startsWith('touch_drag')) {
                const num = low.replace('touch_drag', '');
                dragList.push({ group, label: `Drag ${num || '0'}` });
            } else if (low.startsWith('touch_idle')) {
                const num = low.replace('touch_idle', '');
                dragList.push({ group, label: `Drag Idle ${num === '' ? '0' : num}` });
            } else if (low.startsWith('touch_')) {
                const clean = group.replace(/^touch_/i, '').replace(/_/g, ' ');
                touchList.push({ group, label: clean.charAt(0).toUpperCase() + clean.slice(1) });
            } else {
                const label = EVENT_LABELS[low] || (group.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
                eventList.push({ group, label });
            }
        });

        idleList.sort(naturalSort);
        mainLines.sort(naturalSort);
        dragList.sort(naturalSort);

        // 1. IDLE POSE (Pill-Container)
        if (idleList.length > 0) {
            const sec = document.createElement('div');
            sec.className = 'anim-section';
            sec.innerHTML = `<div class="anim-sec-title">Idle Pose</div>`;
            const pillBox = document.createElement('div');
            pillBox.className = 'idle-pill-box';

            const curIdle = (model.internalModel.motionManager.groups.idle || 'idle').toLowerCase();

            idleList.forEach(item => {
                const btn = document.createElement('button');
                btn.className = 'idle-pill';
                btn.dataset.idleGroup = item.group.toLowerCase();
                if (item.group.toLowerCase() === curIdle) btn.classList.add('active');
                btn.textContent = item.label;
                btn.addEventListener('click', () => {
                    pillBox.querySelectorAll('.idle-pill').forEach(p => p.classList.remove('active'));
                    btn.classList.add('active');
                    this.startAnimation(item.group);
                });
                pillBox.appendChild(btn);
            });
            sec.appendChild(pillBox);
            this.selectAnimation.appendChild(sec);
        }

        // Helfer für die 2-Spalten-Kategorien
        const renderGridSection = (title, items) => {
            if (!items.length) return;
            const sec = document.createElement('div');
            sec.className = 'anim-section';
            sec.innerHTML = `<div class="anim-sec-title">${title}</div>`;
            const grid = document.createElement('div');
            grid.className = 'anim-grid-2';

            items.forEach(item => {
                const btn = document.createElement('button');
                btn.className = 'anim-btn';
                btn.textContent = item.label;
                btn.addEventListener('click', () => {
                    this.selectAnimation.querySelectorAll('.anim-btn').forEach(b => b.classList.remove('active-motion'));
                    btn.classList.add('active-motion');
                    this.startAnimation(item.group);
                });
                grid.appendChild(btn);
            });
            sec.appendChild(grid);
            this.selectAnimation.appendChild(sec);
        };

        renderGridSection('Main Lines', mainLines);
        renderGridSection('Touch', touchList);
        renderGridSection('Events', eventList);
        renderGridSection('Drag Poses', dragList);
    }

    updateHitboxOverlay() {
        const cb = document.getElementById('showHitboxesCheckbox');
        let overlay = document.getElementById('l2d-hitbox-overlay');

        const hasExtra = !this.model && window.AllInOneBridge && typeof window.AllInOneBridge.getExtraHitboxes === 'function';
        if (!cb || !cb.checked || (!this.model && !hasExtra)) {
            if (overlay) overlay.innerHTML = '';
            return;
        }

        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'l2d-hitbox-overlay';
            Object.assign(overlay.style, {
                position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '900', overflow: 'hidden'
            });
            document.body.appendChild(overlay);
        }

        if (!this.model && hasExtra) {
            let extraHtml = '';
            for (const b of window.AllInOneBridge.getExtraHitboxes()) {
                const isDrag = b.name.toLowerCase().includes('drag');
                const col = isDrag ? '#38bdf8' : '#fbbf24';
                const bg = isDrag ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 191, 36, 0.14)';
                extraHtml += `<div style="position:absolute;left:${Math.round(b.left)}px;top:${Math.round(b.top)}px;width:${Math.round(b.width)}px;height:${Math.round(b.height)}px;border:2px solid ${col};background:${bg};border-radius:4px;box-sizing:border-box;"><span style="position:absolute;top:2px;left:2px;background:${col};color:#0b131e;font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;white-space:nowrap;">${b.name}</span></div>`;
            }
            overlay.innerHTML = extraHtml;
            return;
        }
        const internal = this.model.internalModel;
        const core = internal && internal.coreModel;
        if (!core || !core._model) return;

        const ids = core._model.drawables.ids;
        const local = internal.localTransform;
        const world = this.model.transform.worldTransform;
        const dragsList = (this.currentStates && Array.isArray(this.currentStates.drags)) ? this.currentStates.drags : [];
        const curIdle = (internal.motionManager.groups.idle || "idle").toLowerCase();
        const curIdleNum = (curIdle === 'idle') ? 0 : (parseInt(curIdle.replace('idle', ''), 10) || 0);

        let html = '';
        for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            if (!id.toLowerCase().startsWith('touch')) continue;

            const b = internal.getDrawableBounds(i);
            if (!b || !Number.isFinite(b.x) || b.width < 4 || b.height < 4) continue;

            const matchingRules = dragsList.filter(d => d.part && d.part.toLowerCase() === id.toLowerCase());
            if (matchingRules.length > 0) {
                const isAllowedHere = matchingRules.some(r =>
                    !r.reactCondition || !Array.isArray(r.reactCondition.idleOn) || r.reactCondition.idleOn.includes(curIdleNum)
                );
                if (!isAllowedHere) continue;
            }

            const toScreen = (px, py) => {
                const lx = local.a * px + local.c * py + local.tx;
                const ly = local.b * px + local.d * py + local.ty;
                return {
                    x: world.a * lx + world.c * ly + world.tx,
                    y: world.b * lx + world.d * ly + world.ty
                };
            };

            const p1 = toScreen(b.x, b.y);
            const p2 = toScreen(b.x + b.width, b.y + b.height);
            const left = Math.min(p1.x, p2.x);
            const top = Math.min(p1.y, p2.y);
            const w = Math.abs(p2.x - p1.x);
            const h = Math.abs(p2.y - p1.y);

            if (left + w < 0 || top + h < 0 || left > window.innerWidth || top > window.innerHeight) continue;

            const isDrag = id.toLowerCase().startsWith('touchdrag');
            const color = isDrag ? '#38bdf8' : '#fbbf24';
            const bg = isDrag ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 191, 36, 0.14)';

            html += `<div style="position:absolute;left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(w)}px;height:${Math.round(h)}px;border:2px solid ${color};background:${bg};border-radius:4px;box-sizing:border-box;">
                <span style="position:absolute;top:2px;left:2px;background:${color};color:#0b131e;font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px;white-space:nowrap;">${id}</span>
            </div>`;
        }
        overlay.innerHTML = html;
    }

    getHitAreasAt(clientX, clientY) {
        if (!this.model) return [];
        const nativeHits = this.model.hitTest(clientX, clientY) || [];
        if (nativeHits.length > 0) return nativeHits;

        const core = this.model.internalModel && this.model.internalModel.coreModel;
        if (!core || !core._model) return [];

        const localPt = this.model.toLocal(new PIXI.Point(clientX, clientY));
        const ids = core._model.drawables.ids;
        const found = [];

        for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            if (!id.toLowerCase().startsWith('touch')) continue;

            const bounds = this.model.internalModel.getDrawableBounds(i);
            if (bounds && bounds.width > 0.01 && bounds.height > 0.01) {
                if (localPt.x >= bounds.x && localPt.x <= bounds.x + bounds.width &&
                    localPt.y >= bounds.y && localPt.y <= bounds.y + bounds.height) {
                    found.push(id);
                }
            }
        }
        return found;
    }

    findMatchingRule(areaName) {
        const dragsList = (this.currentStates && Array.isArray(this.currentStates.drags)) ? this.currentStates.drags : [];
        const curIdleStr = (this.model.internalModel.motionManager.groups.idle || "idle").toLowerCase();
        const curIdleNum = (curIdleStr === 'idle') ? 0 : (parseInt(curIdleStr.replace('idle', ''), 10) || 0);

        const candidates = dragsList.filter(d => d.part && d.part.toLowerCase() === areaName.toLowerCase());
        const exact = candidates.find(d => d.reactCondition && Array.isArray(d.reactCondition.idleOn) && d.reactCondition.idleOn.includes(curIdleNum));
        if (exact) return exact;

        return candidates.find(d => !d.reactCondition || !d.reactCondition.idleOn) || candidates[0] || null;
    }

    bindCanvasInteractions() {
        let dragStart = null;
        let hasMoved = false;
        let activeDragPart = null;

        const getCanvasCoords = (clientX, clientY) => {
            if (!this.app || !this.app.view) return { x: clientX, y: clientY };
            const rect = this.app.view.getBoundingClientRect();
            return {
                x: clientX - rect.left,
                y: clientY - rect.top
            };
        };

        document.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target.closest('#sidebar, #charModal, #selector, #toggleSidebarBtn')) return;

            dragStart = { x: e.clientX, y: e.clientY };
            hasMoved = false;
            activeDragPart = null;

            const disableCb = document.getElementById('disableInteractions');
            const modelCb = document.getElementById('modelPositionCheckbox');
            const bgCb = document.getElementById('backgroundPositionCheckbox');

            const canInteract = this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);

            if (canInteract && this.nagamiController) {
                const pt = getCanvasCoords(e.clientX, e.clientY);
                this.nagamiController.setPointerDown(true);
                activeDragPart = this.nagamiController.pressDragPart(pt.x, pt.y);
            }

            const mousemove = (ev) => {
                if (dragStart && Math.hypot(ev.clientX - dragStart.x, ev.clientY - dragStart.y) > 6) {
                    hasMoved = true;
                }

                if (canInteract && this.nagamiController) {
                    const pt = getCanvasCoords(ev.clientX, ev.clientY);
                    this.nagamiController.setPointer(pt.x, pt.y);
                    if (activeDragPart) {
                        this.nagamiController.moveDragPointer(pt.x, pt.y);
                        return;
                    }
                }

                const hasAnyModel = this.model || (window.AllInOneBridge && typeof window.AllInOneBridge.hasActiveExtra === 'function' && window.AllInOneBridge.hasActiveExtra());
                if (hasAnyModel && modelCb && modelCb.checked) {
                    const charKey = this.currentCharFolder || "default";
                    const curX = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0) + ev.movementX;
                    const curY = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0) + ev.movementY;
                    localStorage.setItem('modelOffsetX_' + charKey, curX);
                    localStorage.setItem('modelOffsetY_' + charKey, curY);
                    this.applyModelTransform();
                }

                if (bgCb && bgCb.checked) {
                    const style = document.getElementById('backgroundImagePosition').style;
                    const x = parseInt(style.left || 0) + ev.movementX;
                    const y = parseInt(style.top || 0) + ev.movementY;
                    style.left = x + "px";
                    style.top = y + "px";
                    localStorage.setItem('backgroundX', x);
                    localStorage.setItem('backgroundY', y);
                }
            };

            const mouseup = (ev) => {
                window.removeEventListener('mousemove', mousemove);
                window.removeEventListener('mouseup', mouseup);

                if (canInteract && this.nagamiController) {
                    const pt = getCanvasCoords(ev.clientX, ev.clientY);
                    this.nagamiController.setPointerDown(false);

                    if (activeDragPart) {
                        this.nagamiController.releaseDragPointer(pt.x, pt.y);
                        activeDragPart = null;
                        dragStart = null;
                        return;
                    }

                    if (!hasMoved && !this.nagamiController.ignoreReact) {
                        const hitTouch = this.nagamiController.hitTouchPart(pt.x, pt.y);
                        if (hitTouch) {
                            const low = hitTouch.toLowerCase();
                            if (low === 'touchhead') {
                                this.startAnimation('touch_head');
                            } else if (low === 'touchspecial') {
                                this.startAnimation('touch_special');
                            } else if (low === 'touchbody') {
                                const bodyMotions = ["touch_body", "main_1", "main_2", "main_3"];
                                this.startAnimation(bodyMotions[Math.floor(Math.random() * bodyMotions.length)]);
                            } else {
                                this.startAnimation(hitTouch);
                            }
                        }
                    }
                }

                const canExtra = !this.model && (!disableCb || !disableCb.checked) && (!modelCb || !modelCb.checked) && (!bgCb || !bgCb.checked);
                if (canExtra && !hasMoved && window.AllInOneBridge && typeof window.AllInOneBridge.hitTestExtra === 'function') {
                    const hit = window.AllInOneBridge.hitTestExtra(ev.clientX, ev.clientY);
                    if (hit) {
                        const low = hit.toLowerCase();
                        if (low.includes('head') || low === '3') this.startAnimation('touch_head');
                        else if (low.includes('special') || low === '1') this.startAnimation('touch_special');
                        else if (low.includes('body') || low.includes('drag') || low === '2') {
                            const pool = ["touch_body", "main_1", "main_2", "main_3"];
                            this.startAnimation(pool[Math.floor(Math.random() * pool.length)]);
                        } else this.startAnimation(hit);
                    }
                }
                activeDragPart = null;
                dragStart = null;
            };

            window.addEventListener('mousemove', mousemove);
            window.addEventListener('mouseup', mouseup);
        });

        window.addEventListener('mousemove', (event) => {
            this.lastPointerPos = { x: event.clientX, y: event.clientY };
            this.focusTarget.x = Math.max(-1, Math.min(1, (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1));
            this.focusTarget.y = Math.max(-1, Math.min(1, -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1)));
            if (this.nagamiController) {
                const pt = getCanvasCoords(event.clientX, event.clientY);
                this.nagamiController.setPointer(pt.x, pt.y);
            }
        });
    }

    applyStateRule(rule) {
        if (!this.model || !rule) return;
        const mm = this.model.internalModel.motionManager;
        const allGroups = Object.keys(mm.definitions || {});

        if (typeof rule.idle === 'number') {
            const targetName = (rule.idle === 0) ? 'idle' : ('idle' + rule.idle);
            const matched = allGroups.find(g => g.toLowerCase() === targetName);
            if (matched) {
                mm.groups.idle = matched;
            }
        }

        if (rule.trigger && rule.trigger.action) {
            this.startAnimation(rule.trigger.action);
        }
    }

    async startAnimation(motionGroup) {
        const now = Date.now();
        if (this._lastAnimAt && (now - this._lastAnimAt) < 150) {
            return;
        }
        this._lastAnimAt = now;
        const oathCb = document.getElementById('oathModeCheckbox');
        const isOath = oathCb && oathCb.checked;

        if (!this.model && window.AllInOneBridge && typeof window.AllInOneBridge.triggerSpineMotion === 'function') {
            window.AllInOneBridge.triggerSpineMotion(motionGroup, isOath);
        }

        if (this.model) {
        const mm = this.model.internalModel.motionManager;
        const definitions = mm.definitions || {};
        const allGroups = Object.keys(definitions);

        let targetGroupName = motionGroup;
        if (isOath) {
            const exCandidate = allGroups.find(g => g.toLowerCase() === (motionGroup + "_ex").toLowerCase());
            if (exCandidate) {
                targetGroupName = exCandidate;
            }
        }

        const exactGroup = allGroups.find(g => g.toLowerCase() === targetGroupName.toLowerCase()) || targetGroupName;
        const lowGroup = exactGroup.toLowerCase();
        this.lastPlayedMotion = lowGroup;

        if (this.nagamiController) {
            if (/^idle\d*$/.test(lowGroup)) {
        document.querySelectorAll('.idle-pill').forEach(p => {
            p.classList.toggle('active', p.dataset.idleGroup === lowGroup);
        });

                await this.nagamiController.setIdleVariant(exactGroup);
            } else {
                const poseIdx = this.nagamiController.poseForAction(exactGroup);
                if (poseIdx !== null) {
                    this.nagamiController.changeIdleIndex(poseIdx === 0 ? "idle" : `idle${poseIdx}`);
                }
                this.nagamiController.trigger(exactGroup, { force: true }).catch(() => {});
            }
        } else {
            if (lowGroup.startsWith('idle')) {
                mm.groups.idle = exactGroup;
            }
            this.model.motion(exactGroup, 0, 3);
        }
        }

        if (this.currentAudio) {
            this.currentAudio.pause();
            this.currentAudio.currentTime = 0;
        }

        // Vorherige aktive Quote-Hervorhebung zurücksetzen
        document.querySelectorAll('.quote-card').forEach(card => {
            card.classList.remove('playing');
            const bar = card.querySelector('.quote-progress');
            if (bar) bar.style.width = '0%';
        });

        const activeCard = document.querySelector(`.quote-card[data-motion="${motionGroup.toLowerCase()}"]`);
        if (activeCard) {
            activeCard.classList.add('playing');
        }

        const aliasMap = {
            touch_body: ["touch", "touch_1", "touch1"],
            touch_special: ["touch2", "touch_2"],
            touch_head: ["headtouch", "touch_head", "touch"],
            wedding: ["propose", "feeling5"],
            mvp: ["win_mvp", "win"],
            gift: ["gift_prefer", "gift_normal"],
            get: ["unlock"]
        };
        const baseKeys = [motionGroup, ...(aliasMap[motionGroup.toLowerCase()] || [])];
        const candidates = [];
        if (isOath) baseKeys.forEach(k => candidates.push(k + "_ex"));
        baseKeys.forEach(k => candidates.push(k));

        if (this.currentCharFolder && this.voiceVolume > 0) {

            this._voiceSeq = (this._voiceSeq || 0) + 1;
            const seq = this._voiceSeq;
            if (this.currentAudio) {
                try { this.currentAudio.pause(); this.currentAudio.src = ""; } catch (_) {}
                this.currentAudio = null;
            }
            document.querySelectorAll('.quote-card.playing').forEach(el => {
                if (el !== activeCard) {
                    el.classList.remove('playing');
                    const b = el.querySelector('.quote-progress');
                    if (b) b.style.width = '0%';
                }
            });

            const tryAudioQueue = (list) => {
                if (seq !== this._voiceSeq) return;
                if (!list.length) {
                    if (activeCard && seq === this._voiceSeq) {
                        setTimeout(() => { if (seq === this._voiceSeq) activeCard.classList.remove('playing'); }, 1500);
                    }
                    return;
                }
                const nextName = list[0];
                const audio = new Audio("./assets/" + this.currentCharFolder + "/sounds/" + nextName + ".ogg");
                audio.volume = this.voiceVolume;
                this.currentAudio = audio;

                audio.addEventListener('timeupdate', () => {
                    if (seq !== this._voiceSeq) return;
                    if (activeCard && audio.duration > 0) {
                        const pct = Math.min(100, (audio.currentTime / audio.duration) * 100);
                        const bar = activeCard.querySelector('.quote-progress');
                        if (bar) bar.style.width = pct + '%';
                    }
                });

                audio.addEventListener('loadedmetadata', () => {
                    if (seq !== this._voiceSeq) return;
                    if (Number.isFinite(audio.duration) && audio.duration > 0) {
                        clearTimeout(this.subtitleTimeout);
                        const sb = document.getElementById("l2d-subtitle");
                        if (sb && sb.style.opacity === "1") {
                            this.subtitleTimeout = setTimeout(() => {
                                if (seq === this._voiceSeq) sb.style.opacity = "0";
                            }, Math.max(3000, audio.duration * 1000 + 800));
                        }
                    }
                });

                const clearPlayingState = () => {
                    if (activeCard) {
                        activeCard.classList.remove('playing');
                        const bar = activeCard.querySelector('.quote-progress');
                        if (bar) bar.style.width = '0%';
                    }
                    if (seq === this._voiceSeq) {
                        clearTimeout(this.subtitleTimeout);
                        const sb = document.getElementById("l2d-subtitle");
                        if (sb) {
                            this.subtitleTimeout = setTimeout(() => {
                                if (seq === this._voiceSeq) sb.style.opacity = "0";
                            }, 800);
                        }
                    }
                };
                let advanced = false;
                const advance = () => {
                    if (advanced) return;
                    advanced = true;
                    if (seq === this._voiceSeq) tryAudioQueue(list.slice(1));
                };
                audio.addEventListener('ended', clearPlayingState);
                audio.addEventListener('error', advance);

                audio.play().catch(() => {
                    advance();
                });
            };
            tryAudioQueue(candidates);
        }

        let subBox = document.getElementById("l2d-subtitle");
        if (!subBox) {
            subBox = document.createElement("div");
            subBox.id = "l2d-subtitle";
            subBox.innerHTML = `<span class="sub-text"></span><div class="sub-wave">${'<span></span>'.repeat(18)}</div>`;
            document.body.appendChild(subBox);
        }

        clearTimeout(this.subtitleTimeout);
        let text = null;
        if (this.currentSubtitles) {
            for (const k of candidates) {
                if (this.currentSubtitles[k]) {
                    text = this.currentSubtitles[k];
                    break;
                }
            }
        }

        const subCb = document.getElementById('showSubtitlesCheckbox');
        const showSubs = !subCb || subCb.checked;

        const textEl = subBox.querySelector(".sub-text");
        if (text && showSubs) {
            if (textEl) textEl.textContent = text;
            else subBox.textContent = text;
            subBox.style.opacity = "1";
            const fallbackMs = Math.max(4000, text.length * 65);
            this.subtitleTimeout = setTimeout(() => { subBox.style.opacity = "0"; }, fallbackMs);
        } else {
            subBox.style.opacity = "0";
        }
    }
}
function selectBG(id) {
    const img = document.getElementById("backgroundImage")
        || document.querySelector(".backgroundimage")
        || document.querySelector("#backgroundImagePosition img");
    const posEl = document.getElementById("backgroundImagePosition");
    if (!img) return;
    if (id) {
        if (posEl) {
            posEl.style.backgroundColor = '';
            posEl.style.backgroundImage = '';
            posEl.style.backgroundSize = '';
        }
        img.style.opacity = "1";
        img.src = "./assets/bg/" + id;
        img.alt = id;
        img.style.display = "block";
        localStorage.setItem('selectedBg', id);
    } else {
        img.removeAttribute("src");
        img.style.display = "none";
    }
}

if (typeof backgroundData !== "undefined" && backgroundData.length > 0) {
    selectBG(localStorage.getItem('selectedBg') || backgroundData[0]);
}

function reloadAnimation() {
    location.reload();
}
// Persist PLAYBACK toggle states in localStorage
(function () {
    const ids = [
        'lookAtPointerCheckbox',
        'idleChatterCheckbox',
        'modelPositionCheckbox',
        'backgroundPositionCheckbox',
        'disableInteractions',
        'showHitboxesCheckbox',
        'oathModeCheckbox',
        'showSubtitlesCheckbox'
    ];
    const prefix = 'viewerToggle:';

    function initPlaybackToggles() {
        ids.forEach(function (id) {
            const el = document.getElementById(id);
            if (!el) return;
            try {
                const saved = localStorage.getItem(prefix + id);
                if (saved === 'true' || saved === 'false') {
                    const shouldCheck = saved === 'true';
                    if (el.checked !== shouldCheck) {
                        el.checked = shouldCheck;
                        el.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }
            } catch (e) {}

            el.addEventListener('change', function () {
                try {
                    localStorage.setItem(prefix + id, String(el.checked));
                } catch (e) {}
            });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            setTimeout(initPlaybackToggles, 0);
        });
    } else {
        setTimeout(initPlaybackToggles, 0);
    }
})();

// Background modal initialization
(function initBackgroundModal() {
    function setup() {
        const bgBtn = document.getElementById('openBgModalBtn')
            || document.getElementById('bgBtn')
            || Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim().toLowerCase() === 'background');
        const bgModal = document.getElementById('bgModal') || document.querySelector('.darken');
        if (!bgBtn || !bgModal) return;

        const listContainer = bgModal.querySelector('.selectBG, .selectBackground, #bgList, [class*="select"]');
        const closeBtn = bgModal.querySelector('button[id*="close"], .close-btn, button');

        bgBtn.addEventListener('click', () => {
            bgModal.style.display = 'flex';
            bgModal.classList.add('open');
        });

        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                bgModal.style.display = 'none';
                bgModal.classList.remove('open');
            });
        }

        bgModal.addEventListener('click', (e) => {
            if (e.target === bgModal) {
                bgModal.style.display = 'none';
                bgModal.classList.remove('open');
            }
        });

        if (listContainer && typeof backgroundData !== 'undefined' && Array.isArray(backgroundData)) {
            listContainer.innerHTML = '';
            backgroundData.forEach(fn => {
                const item = document.createElement('div');
                item.style.cssText = 'cursor:pointer;border:1px solid #2d3446;border-radius:6px;overflow:hidden;background:#0f1117;display:flex;flex-direction:column;';
                item.innerHTML = '<img src="./assets/bg/' + fn + '" loading="lazy" style="width:100%;height:90px;object-fit:cover;display:block;">'
                    + '<div style="padding:4px 6px;font-size:11px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + fn.replace(/\.(png|jpg|jpeg|webp)$/i, '') + '</div>';
                item.addEventListener('click', () => {
                    if (typeof selectBG === 'function') selectBG(fn);
                    bgModal.style.display = 'none';
                    bgModal.classList.remove('open');
                });
                listContainer.appendChild(item);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setup);
    } else {
        setup();
    }
})();