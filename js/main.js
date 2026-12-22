window.PIXI = PIXI;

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
        this.dockCatalog = [];
        this.dockNames = {};
        this.dockDecorations = null;
        this.dockShipMeta = {};
        this.localVoiceMode = false;
        this.localVoiceMetadata = null;
        this.controllerActionChangeVersion = 0;
        this.voiceIndex = {};
        this.currentAudio = null;
        this.model = null;
        this.spinePainting = null;
        this.spinePaintingEnabled = false;
        this.viewerGeneration = 0;
        this.modeIntentRevision = 0;
        this.voiceVolume = parseFloat(localStorage.getItem('voiceVolume') ?? 0.7);
		this.focusTarget = { x: 0, y: 0 };
        this.focusCurrent = { x: 0, y: 0 };
        this.focusVelocity = { x: 0, y: 0 };


        this.initUI();
        this.buildCharacterList();
        this.buildDockCatalog();
        this.buildQuotesGrid();

        this.app = new PIXI.Application({
            backgroundColor: 0x11151c,
            backgroundAlpha: 0,
            resizeTo: window,
            antialias: true,
            stencil: true,
            premultipliedAlpha: false
        });
        this.app.stop();
        this.canvas.innerHTML = "";
        this.canvas.appendChild(this.app.view);
        window.app = this.app;

        window.onresize = () => {
            this.app.renderer.resize(window.innerWidth, window.innerHeight);
            this.applyModelTransform();
        };

        this.bindCanvasInteractions();
        const dockBack = document.getElementById('dockBackBtn');
        if (dockBack) dockBack.addEventListener('click', () => this.showDock());
        if (typeof charData !== 'undefined') {
            const charValues = Object.values(charData);
            const savedChar = localStorage.getItem('selectedCharacter');
            // Dock is the initial screen. A model loads only after a ship is selected.
        }
    }
    applyModelTransform() {
        if (!this.model) return;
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
        this.applyModelTransform();
    }

    async resetPose() {
        if (!this.model) return;
        this.paramOverrides = {};

        this.stopCurrentAudio();
        this.clearQuotePlayback();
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
        const spineAnimationCheckbox = document.getElementById('spineAnimationCheckbox');
        if (spineAnimationCheckbox) {
            spineAnimationCheckbox.addEventListener('change', () => {
                this.setSpineAnimationEnabled(spineAnimationCheckbox.checked);
            });
        }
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
        this.initSkinRail();
        const toggleBtn = document.getElementById('toggleSidebarBtn');
        const sidebar = document.getElementById('sidebar');
        if (toggleBtn && sidebar && !this.sidebarToggleInitialized) {
            this.sidebarToggleInitialized = true;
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
                this.filterCharacterListForCurrentShip();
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
                this.renderSubtitle(this.subtitleText);
            });
        }
    }
    async buildDockCatalog() {
        const grid = document.getElementById('dockGrid');
        const summary = document.getElementById('dockSummary');
        if (!grid) return;
        const densityControls = document.getElementById('dockDensityControls');
        const densityPreference = localStorage.getItem('dockDensity');
        this.setDockDensity(densityPreference || 'compact');
        if (densityControls) {
            for (const button of densityControls.querySelectorAll('[data-dock-density]')) {
                button.onclick = () => this.setDockDensity(button.dataset.dockDensity);
            }
        }
        try {
            const response = await fetch('./assets/dock-catalog.json', { cache: 'no-store' });
            this.dockCatalog = response.ok ? await response.json() : [];
        } catch (_) {
            this.dockCatalog = [];
        }
        try {
            const namesResponse = await fetch('./assets/dock-names-ja.json', { cache: 'no-store' });
            const names = namesResponse.ok ? await namesResponse.json() : {};
            this.dockNames = names && typeof names === 'object' && !Array.isArray(names) ? names : {};
        } catch (_) {
            this.dockNames = {};
        }
        try {
            const decorationResponse = await fetch('./assets/dock-decorations.json', { cache: 'no-store' });
            const decorations = decorationResponse.ok ? await decorationResponse.json() : null;
            this.dockDecorations = decorations && typeof decorations === 'object' && !Array.isArray(decorations) ? decorations : null;
        } catch (_) {
            this.dockDecorations = null;
        }
        try {
            const metaResponse = await fetch('./assets/dock-ship-meta.json', { cache: 'no-store' });
            const metadata = metaResponse.ok ? await metaResponse.json() : {};
            this.dockShipMeta = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
        } catch (_) {
            this.dockShipMeta = {};
        }
        let fullCatalog = [];
        let fullNames = {};
        let fullDecorations = {};
        try {
            const fullResponse = await fetch('./assets/dock-catalog-full.json', { cache: 'no-store' });
            fullCatalog = fullResponse.ok ? await fullResponse.json() : [];
            if (!Array.isArray(fullCatalog)) fullCatalog = [];
        } catch (_) {
            fullCatalog = [];
        }
        try {
            const fullNamesResponse = await fetch('./assets/dock-full-names-ja.json', { cache: 'no-store' });
            const value = fullNamesResponse.ok ? await fullNamesResponse.json() : {};
            fullNames = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        } catch (_) {
            fullNames = {};
        }
        try {
            const fullDecorationsResponse = await fetch('./assets/dock-full-decorations.json', { cache: 'no-store' });
            const value = fullDecorationsResponse.ok ? await fullDecorationsResponse.json() : {};
            fullDecorations = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        } catch (_) {
            fullDecorations = {};
        }
        try {
            const skinResponse = await fetch('./assets/static-skin-catalog.json', { cache: 'no-store' });
            const skinData = skinResponse.ok ? await skinResponse.json() : null;
            this.staticSkinCatalog = skinData && Array.isArray(skinData.ships) ? skinData.ships : [];
        } catch (_) {
            this.staticSkinCatalog = [];
        }
        this.fullDockCatalog = fullCatalog;
        this.fullDockNames = fullNames;
        if (!Array.isArray(this.dockCatalog)) this.dockCatalog = [];
        const grouped = window.DockCatalog.groupByShip(this.dockCatalog);
        if (!grouped.size && !fullCatalog.length) {
            grid.replaceChildren();
            if (summary) summary.textContent = 'No generated local Dock catalog. Prepare the local JP Dock assets first.';
            return;
        }
        grid.replaceChildren();
        for (const [shipId, skins] of grouped) {
            const card = document.createElement('article');
            card.className = 'dock-card';
            card.dataset.shipId = shipId;
            card.setAttribute('role', 'button');
            if (window.DockCatalog.decorationForShip(shipId, this.dockDecorations)) card.classList.add('dock-card-decorated');
            card.tabIndex = 0;
            const portrait = this.dockPortraitResolution(shipId, skins, null);
            const visual = document.createElement('div');
            visual.className = 'dock-card-visual';
            const decoration = window.DockCatalog.decorationForShip(shipId, this.dockDecorations);
            const appendDecorationImage = (path, className) => {
                if (!path) return;
                const layer = document.createElement('img');
                layer.className = className;
                layer.alt = '';
                layer.loading = 'lazy';
                layer.decoding = 'async';
                layer.setAttribute('aria-hidden', 'true');
                layer.src = './' + path;
                layer.onerror = () => layer.remove();
                visual.appendChild(layer);
            };
            appendDecorationImage(decoration?.background, 'dock-layer-background');
            const image = document.createElement('img');
            image.className = 'dock-card-portrait';
            image.alt = portrait.displayName;
            image.loading = 'lazy';
            image.decoding = 'async';
            this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
            visual.appendChild(image);
            appendDecorationImage(decoration?.frame, 'dock-layer-frame');
            appendDecorationImage(decoration?.classIcon, 'dock-layer-class');
            appendDecorationImage(decoration?.factionIcon, 'dock-layer-faction');
            const name = document.createElement('div');
            name.className = 'dock-card-name';
            name.textContent = this.dockNames[shipId] || portrait.displayName.split(' - ')[0] || portrait.displayName;
            visual.appendChild(name);
            const open = () => {
                this.openDockShip(shipId);
                this.hideDock();
            };
            card.addEventListener('click', open);
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    open();
                }
            });
            card.append(visual);
            grid.appendChild(card);
        }
        const installedIds = new Set(grouped.keys());
        for (const item of fullCatalog) {
            const shipId = String(item.shipId);
            if (installedIds.has(shipId)) continue;
            const card = document.createElement('article');
            card.className = 'dock-card dock-card-static';
            card.dataset.shipId = shipId;
            card.setAttribute('role', 'button');
            const decoration = fullDecorations[shipId] || {};
            if (decoration.background || decoration.frame) card.classList.add('dock-card-decorated');
            card.tabIndex = 0;
            const visual = document.createElement('div');
            visual.className = 'dock-card-visual';
            const appendStaticLayer = (path, className) => {
                if (!path) return;
                const layer = document.createElement('img');
                layer.className = className;
                layer.alt = '';
                layer.loading = 'lazy';
                layer.decoding = 'async';
                layer.setAttribute('aria-hidden', 'true');
                layer.src = './' + path;
                layer.onerror = () => layer.remove();
                visual.appendChild(layer);
            };
            appendStaticLayer(decoration.background, 'dock-layer-background');
            const image = document.createElement('img');
            image.className = 'dock-card-portrait';
            image.alt = fullNames[shipId] || item.displayName;
            image.loading = 'lazy';
            image.decoding = 'async';
            const portrait = this.dockPortraitResolution(shipId, [], item.portraitPath);
            this.setDockPortraitImage(image, visual, portrait.paths, portrait.displayName);
            visual.appendChild(image);
            appendStaticLayer(decoration.frame, 'dock-layer-frame');
            appendStaticLayer(decoration.classIcon, 'dock-layer-class');
            appendStaticLayer(decoration.factionIcon, 'dock-layer-faction');
            const name = document.createElement('div');
            name.className = 'dock-card-name';
            name.textContent = fullNames[shipId] || item.displayName;
            visual.appendChild(name);
            card.addEventListener('click', () => {
                this.openDockShip(shipId);
                this.hideDock();
            });
            card.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    this.openDockShip(shipId);
                    this.hideDock();
                }
            });
            card.append(visual);
            grid.appendChild(card);
        }
        const totalShips = fullCatalog.length || grouped.size;
        if (summary) summary.textContent = totalShips + ' JP ships · ' + this.dockCatalog.length + ' local Live2D skins';
    }

    dockPortraitResolution(shipId, installedSkins, fallbackPath) {
        const id = String(shipId);
        const skins = this.unifiedSkinsForShip(id);
        const defaultId = localStorage.getItem('viewerDefaultSkin_' + id);
        const selected = skins.find(skin => skin.skinId === defaultId);
        let preferredPaths = [];
        if (selected?.dockPortraitAvailable === true &&
            /^assets\/static-skins\/dock-icons\/[\w-]+\.png$/.test(selected.dockPortraitPath || '')) {
            preferredPaths = [selected.dockPortraitPath];
        } else if (selected?.mode === 'live2d' && selected.folder) {
            preferredPaths = window.DockCatalog.portraitCandidates(selected.folder);
        }

        let fallbackPaths = [];
        if (installedSkins.length) {
            const folders = installedSkins.map(skin => skin.folder);
            const legacyFolder = window.DockCatalog.getPreference(
                localStorage, 'dockPortrait_' + id, installedSkins[0].folder, folders
            );
            fallbackPaths = window.DockCatalog.portraitCandidates(legacyFolder);
        } else if (fallbackPath) {
            fallbackPaths = [fallbackPath];
        }

        const displayName = selected?.displayName ||
            installedSkins[0]?.displayName || this.fullDockNames?.[id] || id;
        return {
            skinId: selected?.skinId || null,
            displayName,
            paths: [...new Set([...preferredPaths, ...fallbackPaths])],
        };
    }

    setDockPortraitImage(image, visual, paths, displayName) {
        const candidates = Array.isArray(paths) ? paths.filter(path => typeof path === 'string' && path) : [];
        let index = 0;
        image.alt = displayName;
        image.onerror = () => {
            index += 1;
            if (index < candidates.length) {
                image.src = './' + candidates[index];
                return;
            }
            image.onerror = null;
            image.removeAttribute('src');
            image.alt = 'Portrait unavailable';
            visual.dataset.portraitUnavailable = 'true';
        };
        if (candidates.length) image.src = './' + candidates[0];
        else {
            image.removeAttribute('src');
            image.alt = 'Portrait unavailable';
            visual.dataset.portraitUnavailable = 'true';
        }
    }

    setDockDensity(density) {
        const allowed = ['large', 'medium', 'compact'];
        const selected = allowed.includes(density) ? density : 'compact';
        const dock = document.getElementById('dockView');
        if (dock) dock.dataset.density = selected;
        localStorage.setItem('dockDensity', selected);
        const controls = document.getElementById('dockDensityControls');
        if (controls) {
            for (const button of controls.querySelectorAll('[data-dock-density]')) {
                button.setAttribute('aria-pressed', String(button.dataset.dockDensity === selected));
            }
        }
        return selected;
    }

    initSkinRail() {
        if (this.skinRailInitialized) return;
        this.skinRailInitialized = true;
        const rail = document.getElementById('skinRail');
        const toggle = document.getElementById('skinRailToggle');
        const content = document.getElementById('skinRailContent');
        const narrow = window.matchMedia('(max-width: 1366px)');
        const setCollapsed = collapsed => {
            rail.classList.toggle('collapsed', collapsed);
            content.hidden = collapsed;
            toggle.setAttribute('aria-expanded', String(!collapsed));
            toggle.textContent = collapsed ? '‹ Skins' : '› Skins';
            toggle.title = collapsed ? 'Show JP skins' : 'Hide JP skins';
            if (!collapsed) rail.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
        };
        const restore = () => {
            const saved = localStorage.getItem('viewerSkinRailCollapsed');
            setCollapsed(saved === null ? narrow.matches : saved === 'true');
        };
        restore();
        narrow.addEventListener('change', restore);
        toggle.addEventListener('click', () => {
            setCollapsed(!content.hidden);
            localStorage.setItem('viewerSkinRailCollapsed', String(content.hidden));
        });
        rail.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !content.hidden) {
                toggle.click();
                toggle.focus();
            }
        });
    }

    // JP group_index 0 identifies the ship base independently of the user's preferred skin.
    staticQuotes(ship, skin) {
        const base = ship.skins.find(item => item.isDefault === true);
        const lines = new Map();
        for (const voice of base?.voices || []) {
            lines.set(voice.key, { ...voice, specific: false, sourceSkinId: base.skinId });
        }
        for (const voice of skin.voices || []) {
            const original = lines.get(voice.key);
            const comparable = Boolean(original?.cue && voice.cue);
            const specific = skin !== base && (voice.own === true || (
                voice.own !== false && comparable && voice.cue !== original.cue
            ));
            lines.set(voice.key, { ...voice, specific, sourceSkinId: skin.skinId });
        }
        return Array.from(lines.values());
    }

    populateShipSkinSelect(shipId) {
        this.currentViewerShipId = String(shipId);
        const skins = this.unifiedSkinsForShip(shipId);
        const list = document.getElementById('viewerSkinList');
        const rail = document.getElementById('skinRail');
        if (rail) rail.hidden = !skins.length;
        if (!list) return;
        list.replaceChildren();
        const activeId = String(this.currentUnifiedSkinId || '');
        for (const skin of skins) {
            const row = document.createElement('div');
            row.className = 'viewer-skin-row';
            const choice = document.createElement('button');
            choice.type = 'button';
            choice.className = 'viewer-skin-choice';
            choice.dataset.skinId = skin.skinId;
            choice.setAttribute('aria-current', String(skin.skinId === activeId));
            choice.textContent = skin.displayName;
            if (skin.mode === 'live2d' || skin.mode === 'dual') {
                const badge = document.createElement('span');
                badge.className = 'viewer-skin-badge';
                badge.textContent = skin.mode === 'dual' ? ' Live2D / Dynamic' : ' Live2D';
                choice.appendChild(badge);
            }
            choice.addEventListener('click', () => {
                this.selectUnifiedSkin(shipId, skin.skinId);
                list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
            });
            const setDefault = document.createElement('button');
            setDefault.type = 'button';
            setDefault.className = 'viewer-skin-default';
            const isDefault = localStorage.getItem('viewerDefaultSkin_' + shipId) === skin.skinId;
            setDefault.setAttribute('aria-pressed', String(isDefault));
            setDefault.textContent = isDefault ? '★' : '☆';
            setDefault.title = 'Use as default for this ship · ' + skin.displayName;
            setDefault.setAttribute('aria-label', setDefault.title);
            setDefault.addEventListener('click', () => {
                localStorage.setItem('viewerDefaultSkin_' + shipId, skin.skinId);
                this.populateShipSkinSelect(shipId);
                list.querySelector?.('[aria-pressed="true"]')?.focus();
            });
            row.append(choice, setDefault);
            list.appendChild(row);
        }
        list.querySelector?.('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    }

    unifiedSkinsForShip(shipId) {
        const id = String(shipId);
        const prepared = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === id);
        const installed = window.DockCatalog.skinsForShip(this.dockCatalog || [], id);
        const installedById = new Map(installed.map(skin => [String(skin.skinId), skin]));
        const skins = [];
        const seen = new Set();
        for (const skin of prepared?.skins || []) {
            const key = String(skin.skinId);
            const live = installedById.get(key);
            skins.push({
                shipId: id,
                skinId: key,
                displayName: skin.name,
                mode: key === '131172' && id === '10117' ? 'spine' :
                    (key === '9600032' && id === '960003' && live ? 'dual' : (live ? 'live2d' : 'static')),
                folder: live?.folder || null,
                imagePath: skin.imagePath || null,
                imageAvailable: skin.imageAvailable === true,
                dockPortraitPath: skin.dockPortraitPath || null,
                dockPortraitAvailable: skin.dockPortraitAvailable === true,
                isDefault: skin.isDefault === true,
                voices: live ? [] : this.staticQuotes(prepared, skin)
            });
            seen.add(key);
        }
        for (const skin of installed) {
            const key = String(skin.skinId);
            if (seen.has(key)) continue;
            skins.push({
                shipId: id,
                skinId: key,
                displayName: skin.displayName,
                mode: key === '9600032' && id === '960003' ? 'dual' : 'live2d',
                folder: skin.folder,
                imagePath: null,
                imageAvailable: false,
                isDefault: false,
                voices: []
            });
        }
        return skins;
    }

    openDockShip(shipId) {
        const id = String(shipId);
        const skins = this.unifiedSkinsForShip(id);
        const saved = localStorage.getItem('viewerDefaultSkin_' + id);
        const skin = skins.find(item => item.skinId === saved) ||
            skins.find(item => item.isDefault) || skins[0];
        if (skin) {
            this.selectUnifiedSkin(id, skin.skinId);
            return;
        }
        this.loadDockPortraitFallback(id);
    }

    selectUnifiedSkin(shipId, skinId) {
        this.viewerGeneration += 1;
        const modeIntentRevision = ++this.modeIntentRevision;
        const id = String(shipId);
        const skin = this.unifiedSkinsForShip(id).find(item => item.skinId === String(skinId));
        if (!skin) return false;
        this.currentUnifiedSkinId = skin.skinId;
        this.currentViewerShipId = id;
        this.stopSpinePainting();
        const animationControl = document.getElementById('spineAnimationControl');
        if (animationControl) animationControl.hidden = skin.mode !== 'spine' && skin.mode !== 'dual';
        if (skin.mode === 'live2d' && skin.folder) {
            this.currentStaticSkin = null;
            document.body.classList.remove('static-viewer-mode');
            document.getElementById('staticViewerPainting').hidden = true;
            document.getElementById('staticViewerNotice').hidden = true;
            document.querySelector('.Canvas').style.visibility = 'visible';
            this.loadCharacter(skin.folder);
            return true;
        }
        if (skin.mode === 'dual' && skin.folder) {
            this.currentStaticSkin = null;
            this.selectedDualSkinFolder = skin.folder;
            document.body.classList.remove('static-viewer-mode');
            this.showSpineAnimationControl('', 'Live2D / Dynamic');
            const saved = localStorage.getItem('spineAnimationEnabled_' + skin.skinId) === 'true';
            const checkbox = document.getElementById('spineAnimationCheckbox');
            if (checkbox) checkbox.checked = saved;
            Promise.resolve(this.loadCharacter(skin.folder)).then(() => {
                if (this.modeIntentRevision !== modeIntentRevision ||
                    this.currentViewerShipId !== id || this.currentUnifiedSkinId !== skin.skinId ||
                    document.getElementById('spineAnimationCheckbox')?.checked !== saved ||
                    (localStorage.getItem('spineAnimationEnabled_' + skin.skinId) === 'true') !== saved) return;
                this.showSpineAnimationControl('', 'Live2D / Dynamic');
                if (saved) this.setSpineAnimationEnabled(true);
            }).catch(() => {
                if (this.modeIntentRevision === modeIntentRevision &&
                    this.currentViewerShipId === id && this.currentUnifiedSkinId === skin.skinId) {
                    this.showSpineAnimationControl('Live2D is unavailable.', 'Live2D / Dynamic');
                }
            });
            return true;
        }
        if (skin.mode === 'spine') {
            this.loadStaticShipSkin(id, skin);
            this.showSpineAnimationControl();
            const saved = localStorage.getItem('spineAnimationEnabled_' + skin.skinId) === 'true';
            const checkbox = document.getElementById('spineAnimationCheckbox');
            if (checkbox) checkbox.checked = saved;
            this.setSpineAnimationEnabled(saved);
            return true;
        }
        this.loadStaticShipSkin(id, skin);
        return true;
    }

    showSpineAnimationControl(message = '', label = 'Animation') {
        const control = document.getElementById('spineAnimationControl');
        const status = document.getElementById('spineAnimationStatus');
        const labelNode = document.getElementById('spineAnimationLabel');
        if (control) control.hidden = false;
        if (status) status.textContent = message;
        if (labelNode) labelNode.textContent = label;
    }

    stopSpinePainting() {
        if (this.spinePainting) {
            this.spinePainting.dispose();
            this.spinePainting = null;
        }
        this.spinePaintingEnabled = false;
        const checkbox = document.getElementById('spineAnimationCheckbox');
        if (checkbox) checkbox.checked = false;
        const canvas = this.app?.view;
        if (canvas) canvas.style.visibility = '';
        const control = document.getElementById('spineAnimationControl');
        if (control) control.hidden = true;
    }

    resolveGoldenHindFolder() {
        const selected = (this.dockCatalog || []).find(item =>
            String(item.shipId) === '960003' && String(item.skinId) === '9600032' &&
            typeof item.folder === 'string' && item.folder
        );
        return selected?.folder || this.selectedDualSkinFolder || null;
    }

    setSpineAnimationEnabled(enabled) {
        const generation = ++this.viewerGeneration;
        const modeIntentRevision = ++this.modeIntentRevision;
        const skinId = String(this.currentUnifiedSkinId || '');
        const isLaffeySpine = this.currentViewerShipId === '10117' && skinId === '131172';
        const isGoldenHindDual = this.currentViewerShipId === '960003' && skinId === '9600032';
        const checkbox = document.getElementById('spineAnimationCheckbox');
        if (!isLaffeySpine && !isGoldenHindDual) {
            if (checkbox) checkbox.checked = false;
            return;
        }
        const on = Boolean(enabled);
        if (checkbox) checkbox.checked = on;
        localStorage.setItem('spineAnimationEnabled_' + skinId, String(on));
        const controlLabel = isGoldenHindDual ? 'Live2D / Dynamic' : 'Animation';
        this.showSpineAnimationControl(on ? 'Loading local Spine animation…' : '', controlLabel);
        this.spinePaintingEnabled = on;
        if (!on) {
            this.stopSpinePainting();
            this.stopStaticViewerPlayback();
            localStorage.setItem('spineAnimationEnabled_' + skinId, 'false');
            if (isGoldenHindDual) {
                const folder = this.resolveGoldenHindFolder();
                if (!folder) {
                    this.fallbackSpinePainting('Golden Hind Live2D package is unavailable.');
                    return;
                }
                Promise.resolve(this.loadCharacter(folder)).then(() => {
                    if (this.modeIntentRevision === modeIntentRevision &&
                        this.currentViewerShipId === '960003' && this.currentUnifiedSkinId === '9600032' &&
                        document.getElementById('spineAnimationCheckbox')?.checked === false &&
                        localStorage.getItem('spineAnimationEnabled_9600032') !== 'true') {
                        this.showSpineAnimationControl('', 'Live2D / Dynamic');
                    }
                }).catch(() => {
                    if (this.modeIntentRevision === modeIntentRevision) {
                        this.showSpineAnimationControl('Live2D is unavailable.', 'Live2D / Dynamic');
                    }
                });
                return;
            }
            const painting = document.getElementById('staticViewerPainting');
            if (painting) painting.hidden = false;
            document.querySelector('.Canvas').style.visibility = 'hidden';
            this.showSpineAnimationControl();
            return;
        }

        const adapterClass = window.SpinePaintingAdapter;
        if (!adapterClass) {
            this.fallbackSpinePainting('Spine adapter is unavailable.');
            return;
        }
        if (isGoldenHindDual) {
            this.stopStaticViewerPlayback();
            const folder = this.resolveGoldenHindFolder();
            if (!folder) {
                this.fallbackSpinePainting('Golden Hind Dynamic resources are unavailable.');
                return;
            }
            this.clearModelForStaticView();
            this.currentCharFolder = folder;
            this.currentStaticSkin = null;
            this.spinePaintingEnabled = true;
            if (checkbox) checkbox.checked = true;
            document.body.classList.remove('static-viewer-mode');
        }
        const canvas = document.createElement('canvas');
        canvas.className = 'spine-painting-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        document.querySelector('.Canvas').appendChild(canvas);
        const descriptor = isGoldenHindDual ? window.SpinePaintingDescriptors?.goldenHind :
            window.SpinePaintingDescriptors?.laffey;
        const assetRoot = isGoldenHindDual ? './assets/spine-probe/jinluhao_4/' :
            './assets/spine-probe/lafei_12/';
        const adapter = new adapterClass(canvas, assetRoot, descriptor);
        this.spinePainting = adapter;
        adapter.onContextLost = () => {
            if (this.viewerGeneration === generation && this.spinePainting === adapter) {
                this.fallbackSpinePainting('WebGL was lost. Showing the static illustration.');
            }
        };
        document.querySelector('.Canvas').style.visibility = 'visible';
        if (this.app?.view) this.app.view.style.visibility = 'hidden';
        const painting = document.getElementById('staticViewerPainting');
        if (painting) painting.hidden = true;
        adapter.start().then(() => {
            if (this.viewerGeneration !== generation || this.spinePainting !== adapter || !this.spinePaintingEnabled) {
                adapter.dispose();
                return;
            }
            this.showSpineAnimationControl('Spine 3.8.99 · normal loop', controlLabel);
        }).catch(error => {
            if (this.viewerGeneration !== generation || this.spinePainting !== adapter) return;
            console.warn('Laffey Spine animation unavailable. Showing the static JP illustration.', error);
            this.fallbackSpinePainting('Animation unavailable. Showing the static illustration.');
        });
    }

    fallbackSpinePainting(message) {
        const modeIntentRevision = ++this.modeIntentRevision;
        const isGoldenHindDual = this.currentViewerShipId === '960003' &&
            String(this.currentUnifiedSkinId) === '9600032';
        this.stopSpinePainting();
        localStorage.setItem('spineAnimationEnabled_' + String(this.currentUnifiedSkinId || ''), 'false');
        const checkbox = document.getElementById('spineAnimationCheckbox');
        if (checkbox) checkbox.checked = false;
        if (isGoldenHindDual) {
            const folder = this.resolveGoldenHindFolder();
            if (!folder) {
                this.showSpineAnimationControl(message, 'Live2D / Dynamic');
                return;
            }
            Promise.resolve(this.loadCharacter(folder)).then(() => {
                if (this.modeIntentRevision === modeIntentRevision &&
                    this.currentViewerShipId === '960003' && this.currentUnifiedSkinId === '9600032') {
                    this.showSpineAnimationControl(message, 'Live2D / Dynamic');
                }
            }).catch(() => {});
            return;
        }
        const painting = document.getElementById('staticViewerPainting');
        if (painting) painting.hidden = false;
        document.querySelector('.Canvas').style.visibility = 'hidden';
        this.showSpineAnimationControl(message,
            this.currentViewerShipId === '960003' && String(this.currentUnifiedSkinId) === '9600032'
                ? 'Live2D / Dynamic' : 'Animation');
    }

    stopStaticViewerPlayback() {
        this.stopCurrentAudio();
        this.clearQuotePlayback();
    }

    clearModelForStaticView() {
        // Invalidate an in-flight Cubism load before disposing the current
        // model. Otherwise a request started for Live2D can install a model
        // after Dynamic has already taken over the canvas.
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopSpinePainting();
        this.app?.stop?.();
        if (this._nagamiTicker) {
            this.app.ticker.remove(this._nagamiTicker);
            this._nagamiTicker = null;
        }
        if (this.nagamiController) {
            try { this.nagamiController.destroy(); } catch (_) {}
            this.nagamiController = null;
        }
        if (this.model) {
            const model = this.model;
            this.model = null;
            try { this.app.stage.removeChild(model); } catch (_) {}
            try { model.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
        }
    }

    loadStaticShipSkin(shipId, skin) {
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopStaticViewerPlayback();
        this.voiceIndex = {};
        this.localVoiceMode = false;
        this.localVoiceMetadata = null;
        this.clearModelForStaticView();
        this.currentCharFolder = null;
        this.currentStaticSkin = skin;
        this.currentStaticShipId = String(shipId);
        this.currentSubtitles = Object.fromEntries((skin.voices || []).map(voice => [voice.key, voice.text || '']));
        this.currentStates = null;
        this.paramOverrides = {};
        document.querySelector('.Canvas').style.visibility = 'hidden';
        const painting = document.getElementById('staticViewerPainting');
        const notice = document.getElementById('staticViewerNotice');
        const full = (this.staticSkinCatalog || []).find(ship => String(ship.shipId) === String(shipId));
        painting.onerror = () => {
            if (this.currentStaticSkin !== skin) return;
            const fallback = (this.fullDockCatalog || []).find(ship => String(ship.shipId) === String(shipId));
            if (fallback?.portraitPath && painting.dataset.fallback !== 'true') {
                painting.dataset.fallback = 'true';
                painting.src = './' + fallback.portraitPath;
                painting.alt = `${full?.name || skin.displayName} · Dock portrait`;
                painting.hidden = false;
            } else {
                painting.hidden = true;
            }
            notice.hidden = false;
        };
        painting.dataset.fallback = 'false';
        if (skin.imageAvailable && skin.imagePath) {
            painting.src = './' + skin.imagePath;
            painting.alt = skin.displayName;
            painting.hidden = false;
            notice.hidden = true;
        } else {
            const fallback = (this.fullDockCatalog || []).find(ship => String(ship.shipId) === String(shipId));
            if (fallback?.portraitPath) {
                painting.src = './' + fallback.portraitPath;
                painting.alt = `${this.fullDockNames?.[shipId] || fallback.displayName} · Dock portrait`;
                painting.hidden = false;
            } else {
                painting.removeAttribute('src');
                painting.hidden = true;
            }
            notice.hidden = false;
        }
        document.body.classList.add('static-viewer-mode');
        this.updateRarityBadge(null);
        this.populateShipSkinSelect(shipId);
        const animationTab = document.getElementById('tab-animations');
        if (animationTab?.classList.contains('active')) {
            document.querySelector('[data-tab="tab-viewer"]')?.click();
        }
        this.buildQuotesGrid();
        this.updateStaticViewerTitle(full?.name || this.fullDockNames?.[shipId] || skin.displayName);
        this.hideDock();
        return true;
    }

    loadDockPortraitFallback(shipId) {
        const fallback = (this.fullDockCatalog || []).find(ship => String(ship.shipId) === String(shipId));
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.stopStaticViewerPlayback();
        this.clearModelForStaticView();
        this.currentStaticSkin = { voices: [] };
        this.currentCharFolder = null;
        this.currentViewerShipId = String(shipId);
        this.currentUnifiedSkinId = '';
        this.voiceIndex = {};
        this.localVoiceMode = false;
        this.localVoiceMetadata = null;
        this.currentSubtitles = {};
        this.currentStates = null;
        this.paramOverrides = {};
        document.querySelector('.Canvas').style.visibility = 'hidden';
        const painting = document.getElementById('staticViewerPainting');
        const notice = document.getElementById('staticViewerNotice');
        if (fallback?.portraitPath) {
            painting.src = './' + fallback.portraitPath;
            painting.alt = this.fullDockNames?.[shipId] || fallback.displayName;
            painting.hidden = false;
        } else {
            painting.removeAttribute('src');
            painting.hidden = true;
        }
        notice.hidden = false;
        document.body.classList.add('static-viewer-mode');
        this.populateShipSkinSelect(shipId);
        this.buildQuotesGrid();
        this.updateStaticViewerTitle(this.fullDockNames?.[shipId] || fallback?.displayName || shipId);
        this.hideDock();
    }

    updateStaticViewerTitle(name) {
        const button = document.getElementById('openCharModalBtn');
        if (button) button.textContent = name;
    }

    hideDock() {
        const dock = document.getElementById('dockView');
        const back = document.getElementById('dockBackBtn');
        if (dock) dock.hidden = true;
        if (back) back.hidden = false;
    }
    showDock() {
        this.viewerGeneration += 1;
        this.modeIntentRevision += 1;
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        // Invalidate pending model/voice loads and release the active scene while Dock is visible.
        this.modelLoadSession = {};
        this.voiceSession = this.modelLoadSession;
        this.clearModelForStaticView();
        this.currentStaticSkin = null;
        document.body.classList.remove('static-viewer-mode');
        document.getElementById('staticViewerPainting').hidden = true;
        document.getElementById('staticViewerNotice').hidden = true;
        const dock = document.getElementById('dockView');
        const back = document.getElementById('dockBackBtn');
        if (dock) dock.hidden = false;
        if (back) back.hidden = true;
        this.updateRarityBadge(null);
        this.buildDockCatalog();
    }

    updateRarityBadge(shipId) {
        const badge = document.getElementById('shipRarityBadge');
        if (!badge) return;
        const rarity = this.dockShipMeta?.[String(shipId)]?.rarity;
        const labels = { 6: 'UR', 5: 'SSR', 4: 'SR', 3: 'R', 2: 'N' };
        const label = labels[Number(rarity)];
        badge.textContent = label || '';
        badge.hidden = !label;
    }

    filterCharacterListForCurrentShip() {
        const current = this.dockCatalog.find(item => item.folder === this.currentCharFolder);
        const allowed = new Set(current
            ? window.DockCatalog.skinsForShip(this.dockCatalog, current.shipId).map(item => item.folder)
            : []);
        this.selectCharacter?.querySelectorAll('.skin-card-wrap').forEach(wrap => {
            const folder = wrap.querySelector('input[name="selectedCharacter"]')?.value;
            wrap.style.display = allowed.has(folder) ? 'flex' : 'none';
        });
        const alphaBar = document.getElementById('alphaFilterBar');
        if (alphaBar) alphaBar.hidden = true;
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

        Object.entries(charData).forEach(([displayName, folder]) => {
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
            badges.innerHTML = `<span class="skin-badge">L2D</span>` +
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

    async buildQuotesGrid() {
        const grid = document.getElementById('quotesGrid');
        if (!grid) return;
        grid.innerHTML = '';

        if (this.currentStaticSkin) {
            const quoteStatus = document.getElementById('viewerQuoteStatus');
            if (quoteStatus) quoteStatus.hidden = true;
            const session = this.voiceSession;
            const skin = this.currentStaticSkin;
            const candidates = skin.voices || [];
            const checked = await Promise.all(candidates.map(async voice => {
                if (!voice.available || !/^assets\/static-skins\/audio\/(?:[\w-]+\/)*[\w-]+\.ogg$/.test(voice.audioPath)) return null;
                try {
                    const response = await fetch('./' + voice.audioPath, { method: 'HEAD', cache: 'no-store' });
                    return response.ok && response.headers.get('Content-Length') !== '0' ? voice : null;
                } catch (_) { return null; }
            }));
            if (session !== this.voiceSession || skin !== this.currentStaticSkin) return;
            const voices = checked.filter(Boolean);
            if (quoteStatus && voices.length < candidates.length) {
                quoteStatus.hidden = false;
                quoteStatus.textContent = 'Some local Japanese voices are unavailable.';
            }
            for (const voice of voices) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = voice.specific ? 'quote-card skin-specific' : 'quote-card';
                button.dataset.voice = voice.key;
                const label = document.createElement('span');
                const action = QUOTE_BUTTONS.find(item => item.motion === voice.key);
                label.textContent = action?.label || voice.key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
                const progress = document.createElement('div');
                progress.className = 'quote-progress';
                button.append(label, progress);
                button.addEventListener('click', () => {
                    if (session !== this.voiceSession) return;
                    this.playAudioSource('./' + voice.audioPath, button, () => {
                        quoteStatus.hidden = false;
                        quoteStatus.textContent = 'This Japanese voice file could not be played locally.';
                    }, voice.text);
                });
                grid.appendChild(button);
            }
            const heading = document.querySelector('.quotes-header .sec-title');
            if (heading) heading.textContent = 'Quotes';
            const legend = document.querySelector('.quotes-legend');
            if (legend) legend.hidden = false;
            const localHeading = document.querySelector('.local-voice-heading');
            if (localHeading) localHeading.hidden = true;
            const localGrid = document.getElementById('localVoiceGrid');
            if (localGrid) localGrid.hidden = true;
            if (!voices.length) {
                const empty = document.createElement('p');
                empty.textContent = 'No prepared Japanese voice data for this skin.';
                grid.appendChild(empty);
            }
            return;
        }

        const heading = document.querySelector('.quotes-header .sec-title');
        if (heading) heading.textContent = 'Quotes';
        const quoteStatus = document.getElementById('viewerQuoteStatus');
        if (quoteStatus) quoteStatus.hidden = true;
        const legend = document.querySelector('.quotes-legend');
        if (legend) legend.hidden = false;
        const localHeading = document.querySelector('.local-voice-heading');
        if (localHeading) localHeading.hidden = !this.localVoiceMode;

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

    buildLocalVoiceGrid() {
        const grid = document.getElementById('localVoiceGrid');
        const status = document.getElementById('localVoiceStatus');
        if (!grid) return;
        grid.replaceChildren();

        const cues = this.localVoiceMetadata?.cues;
        const heading = status?.closest('.local-voice-heading');
        const available = this.localVoiceMode && Array.isArray(cues) &&
            this.localVoiceMetadata?.language === 'ja-JP';
        grid.hidden = !available;
        if (heading) heading.hidden = !available;
        if (!available) {
            if (status) status.textContent = 'No local Japanese WAV package loaded.';
            return;
        }

        let playableCount = 0;
        for (const cue of cues) {
            if (!cue || typeof cue.bank !== 'string' || typeof cue.cue !== 'string' ||
                cue.file !== `sounds/${cue.bank}/${cue.cue}.wav` ||
                !/^[a-z0-9_-]+$/i.test(cue.bank) || !/^[a-z0-9_-]+$/i.test(cue.cue)) {
                continue;
            }

            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'quote-card local-voice-card';
            button.dataset.voice = `${cue.bank}/${cue.cue}`;

            const label = document.createElement('span');
            label.textContent = cue.cue;
            const bank = document.createElement('span');
            bank.className = 'voice-bank';
            bank.textContent = cue.bank;
            const progress = document.createElement('div');
            progress.className = 'quote-progress';
            button.append(label, bank, progress);
            button.addEventListener('click', () => this.playLocalVoice(cue, button));
            grid.appendChild(button);
            playableCount += 1;
        }

        if (status) {
            const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
            status.textContent = playableCount
                ? `${playableCount} WAV clips · ${mappings.confirmed} confirmed, ${mappings.derived} inferred`
                : 'No valid local Japanese WAV clips found.';
        }
    }

    clearQuotePlayback() {
        document.querySelectorAll('.quote-card').forEach(card => {
            card.classList.remove('playing');
            const bar = card.querySelector('.quote-progress');
            if (bar) bar.style.width = '0%';
        });
    }

    stopCurrentAudio() {
        this.renderSubtitle('');
        const audio = this.currentAudio;
        if (!audio) return;
        this.currentAudio = null;
        audio.pause();
        audio.currentTime = 0;
        this.clearQuotePlayback();
    }

    playAudioSource(source, activeCard, onRejected = null, transcript = '') {
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        if (activeCard) activeCard.classList.add('playing');

        const audio = new Audio(source);
        audio.volume = this.voiceVolume;
        this.currentAudio = audio;
        let settled = false;
        const finish = (rejected = false) => {
            if (settled || this.currentAudio !== audio) return;
            settled = true;
            if (activeCard) {
                activeCard.classList.remove('playing');
                const bar = activeCard.querySelector('.quote-progress');
                if (bar) bar.style.width = '0%';
            }
            this.currentAudio = null;
            this.renderSubtitle('');
            if (rejected && onRejected) onRejected();
        };

        audio.addEventListener('playing', () => {
            if (transcript && this.currentAudio === audio) this.renderSubtitle(transcript);
        });
        audio.addEventListener('timeupdate', () => {
            if (this.currentAudio !== audio) return;
            if (activeCard && audio.duration > 0) {
                const bar = activeCard.querySelector('.quote-progress');
                if (bar) bar.style.width = `${Math.min(100, (audio.currentTime / audio.duration) * 100)}%`;
            }
        });
        audio.addEventListener('ended', () => finish());
        audio.addEventListener('error', () => finish(true));

        try {
            const playResult = audio.play();
            if (playResult && typeof playResult.catch === 'function') {
                playResult.catch(() => finish(true));
            }
        } catch (_) {
            finish(true);
        }
        return audio;
    }

    playLocalVoice(cue, button) {
        const relative = cue && cue.file;
        if (!this.localVoiceMetadata || typeof relative !== 'string' ||
            !/^sounds\/[a-z0-9_-]+\/[a-z0-9_-]+\.wav$/i.test(relative) ||
            relative !== `sounds/${cue.bank}/${cue.cue}.wav`) {
            return;
        }
        const source = `./assets/${this.currentCharFolder}/${relative}`;
        const status = document.getElementById('localVoiceStatus');
        if (status) {
            const mappings = window.NapoliVoiceMap?.counts(this.localVoiceMetadata) || { confirmed: 0, derived: 0 };
            status.textContent = `${this.localVoiceMetadata.cues.length} WAV clips · ${mappings.confirmed} confirmed, ${mappings.derived} inferred`;
        }
        this.playAudioSource(source, button, () => {
            if (status) status.textContent = 'Playback failed. Check Edge audio permissions and try again.';
        });
    }

    playNapoliActionVoice(action, activeCard = null) {
        const name = typeof action === 'string' ? action.toLowerCase() : '';
        if (!this.localVoiceMode || !name || /^idle\d*$/.test(name) || name === 'effect') return;

        const mapping = window.NapoliVoiceMap?.resolve(name, this.localVoiceMetadata);
        if (!mapping || this.voiceVolume <= 0) {
            this.stopCurrentAudio();
            this.clearQuotePlayback();
            return;
        }

        const card = activeCard || Array.from(document.querySelectorAll('.quote-card[data-motion]'))
            .find(item => item.dataset.motion === name) || null;
        this.playLocalVoice(mapping.cue, card);
    }

    playActionVoice(name, activeCard = null) {
        if (this.localVoiceMode) return this.playNapoliActionVoice(name, activeCard);
        const base = name.replace(/_ex$/, '');
        if (!base || /^(idle\d*|effect)$/.test(base)) return;

        const oath = name.endsWith('_ex') || document.getElementById('oathModeCheckbox')?.checked;
        const cue = (oath && this.voiceIndex[base + '_ex']) || this.voiceIndex[base];
        if (this.voiceVolume <= 0 || typeof cue !== 'string' || !/^[a-z0-9_-]+$/i.test(cue)) {
            this.stopCurrentAudio();
            this.clearQuotePlayback();
            return;
        }
        const card = activeCard || document.querySelector(`.quote-card[data-motion="${base}"]`);
        this.playAudioSource(`./assets/${this.currentCharFolder}/sounds/${cue}.ogg`, card);
    }

    async loadCharacter(value) {
        const generation = ++this.viewerGeneration;
        this.stopSpinePainting();
        this.app?.start?.();
        const loadSession = this.modelLoadSession = { generation };
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        this.currentCharFolder = value;
        this.voiceSession = loadSession;
        const catalogEntry = this.dockCatalog.find(item => item.folder === value);
        if (catalogEntry) {
            this.currentViewerShipId = String(catalogEntry.shipId);
            this.currentUnifiedSkinId = String(catalogEntry.skinId);
            this.populateShipSkinSelect(catalogEntry.shipId);
        }
        this.currentStaticSkin = null;
        this.currentStaticShipId = null;
        document.getElementById('quotesGrid').replaceChildren();
        document.getElementById('viewerQuoteStatus').hidden = true;
        document.body.classList.remove('static-viewer-mode');
        document.getElementById('staticViewerPainting').hidden = true;
        document.getElementById('staticViewerNotice').hidden = true;
        document.querySelector('.Canvas').style.visibility = 'visible';
		if (window.NagamiBridge && window.NagamiBridge.ready) {
			await window.NagamiBridge.ready;
		}
        if (loadSession !== this.modelLoadSession) return;
        this.stopCurrentAudio();
        this.clearQuotePlayback();
        const voiceSession = this.voiceSession = loadSession;
        this.voiceIndex = {};
        this.localVoiceMode = value === 'nabulesi_3';
        this.localVoiceMetadata = null;
        if (this.localVoiceMode) {
            try {
                const voiceResponse = await fetch(`./assets/${value}/voices.json`);
                if (voiceResponse.ok) {
                    const metadata = await voiceResponse.json();
                    if (metadata?.language === 'ja-JP' && Array.isArray(metadata.cues)) {
                        this.localVoiceMetadata = metadata;
                    }
                }
            } catch (_) {}
        } else {
            try {
                const response = await fetch(`./assets/${value}/voice-index.json`, { cache: 'no-store' });
                const index = response.ok ? await response.json() : {};
                if (voiceSession === this.voiceSession) this.voiceIndex = index;
            } catch (_) {}
        }
        if (voiceSession !== this.voiceSession) return;
        this.buildLocalVoiceGrid();
        localStorage.setItem('selectedCharacter', value);
        this.updateRarityBadge(catalogEntry?.shipId);

        const labelEl = document.querySelector('.selectCharacter input[value="' + value + '"]');
        const openBtn = document.getElementById('openCharModalBtn');
        if (labelEl) {
            labelEl.checked = true;
            const entry = Object.entries(charData).find(([, folder]) => folder === value);
            if (openBtn && entry) openBtn.textContent = entry[0];
        }

        const exts = ['png', 'jpg', 'jpeg', 'webp'];
        const tryLoadBg = (idx) => {
            if (idx >= exts.length) return;
            const fileName = value + "." + exts[idx];
            const img = new Image();
            img.onload = () => {
                if (voiceSession !== this.voiceSession) return;
                selectBG(fileName);
                localStorage.setItem('selectedBg', fileName);
            };
            img.onerror = () => tryLoadBg(idx + 1);
            img.src = "./assets/bg/" + fileName;
        };
        tryLoadBg(0);

        this.currentSubtitles = {};
        fetch("./assets/" + value + "/subtitles.json")
            .then(res => res.ok ? res.json() : {})
            .then(data => { if (voiceSession === this.voiceSession) this.currentSubtitles = data; })
            .catch(() => {});

        this.currentStates = null;
        this.paramOverrides = {};
        try {
            const stRes = await fetch("./assets/" + value + "/states.json");
            if (stRes.ok) {
                const states = await stRes.json();
                if (voiceSession === this.voiceSession) this.currentStates = states;
            }
        } catch (e) {
            if (voiceSession === this.voiceSession) this.currentStates = null;
        }
        if (voiceSession !== this.voiceSession) return;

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
            // Texture ownership can already be released by a superseded async load.
            try { this.model.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
            this.model = null;
        }

        const modelUrl = "./assets/" + value + "/" + value + ".model3.json";
        try {
            const model = await PIXI.live2d.Live2DModel.from(modelUrl, {
                autoHitTest: false,
                autoFocus: false,
                autoUpdate: false,
                useHighPrecisionMask: true
            });
            if (voiceSession !== this.voiceSession) {
                try { model.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
                return;
            }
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
			const lookEnabled = !lookCb || lookCb.checked;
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
                if (voiceSession !== this.voiceSession) return;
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
                    onActionChange: (action) => {
                        if (voiceSession !== this.voiceSession) return;
                        const name = typeof action === 'string' ? action.toLowerCase() : '';
                        this.lastPlayedMotion = name;
                        this.controllerActionChangeVersion += 1;
                        this.playActionVoice(name);
                    },
                    onIdleChange: () => {}
                });

                this.nagamiController.setFocusEnabled(!!document.getElementById('lookAtPointerCheckbox')?.checked);
                this.nagamiController.beginWarmup();
this.nagamiController.endWarmup();
                await this.nagamiController.trigger("idle", { force: true });
                if (voiceSession !== this.voiceSession) return;
                setTimeout(() => { if (voiceSession === this.voiceSession) this.startAnimation("login"); }, 250);

		this._nagamiTicker = () => {
			if (!this.nagamiController) return;
			this.nagamiController.update(this.app.ticker.deltaMS, window.innerHeight);

			const lookCb = document.getElementById('lookAtPointerCheckbox');
			const lookEnabled = !lookCb || lookCb.checked;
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
            console.error("Fehler beim Laden des Live2D-Modells:", err);
        }
    }

    populateAnimationsList(model) {
        if (!this.selectAnimation) return;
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

        if (!cb || !cb.checked || !this.model) {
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
                x: (clientX - rect.left) * (this.app.screen.width / Math.max(rect.width, 1)),
                y: (clientY - rect.top) * (this.app.screen.height / Math.max(rect.height, 1))
            };
        };

        document.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target.closest('#sidebar, #skinRail, #dockBackBtn, #charModal, #selector, #toggleSidebarBtn')) return;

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

                if (this.model && modelCb && modelCb.checked) {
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
        if (!this.model) return;

        const oathCb = document.getElementById('oathModeCheckbox');
        const isOath = oathCb && oathCb.checked;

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
        const voiceSession = this.voiceSession;
        const actionChangeVersion = this.controllerActionChangeVersion;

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
                await this.nagamiController.trigger(exactGroup, { force: true });
            }
        } else {
            if (lowGroup.startsWith('idle')) {
                mm.groups.idle = exactGroup;
            }
            this.model.motion(exactGroup, 0, 3);
        }

        if (voiceSession !== this.voiceSession) return;
        // Controller callbacks own playback. Fall back when trigger emits no event.
        if (this.controllerActionChangeVersion === actionChangeVersion) {
            const activeCard = document.querySelector(`.quote-card[data-motion="${motionGroup.toLowerCase()}"]`);
            this.playActionVoice(lowGroup, activeCard);
        }

        let text = null;
        if (this.currentSubtitles) {
            if (isOath && this.currentSubtitles[motionGroup + "_ex"]) {
                text = this.currentSubtitles[motionGroup + "_ex"];
            } else {
                text = this.currentSubtitles[motionGroup] || (motionGroup === "get" ? this.currentSubtitles["unlock"] : null);
            }
        }

        this.renderSubtitle(text);
    }

    renderSubtitle(text) {
        this.subtitleText = text || '';
        if (this.subtitleTimeout) clearTimeout(this.subtitleTimeout);
        const enabled = document.getElementById('showSubtitlesCheckbox')?.checked !== false;
        const visible = enabled && !!text;
        let subBox = document.getElementById("l2d-subtitle");
        if (!subBox && !visible) return;
        if (!subBox) {
            subBox = document.createElement("div");
            subBox.id = "l2d-subtitle";
            subBox.innerHTML = `<span class="sub-text"></span><div class="sub-wave">${'<span></span>'.repeat(18)}</div>`;
            document.body.appendChild(subBox);
        }


        const textEl = subBox.querySelector(".sub-text");
        if (textEl) textEl.textContent = visible ? text : '';
        subBox.style.opacity = visible ? '1' : '0';
        if (text && !this.currentAudio) this.subtitleTimeout = setTimeout(() => this.renderSubtitle(''), 5500);
    }
}
function selectBG(id) {
    const img = document.getElementById("backgroundImage")
        || document.querySelector(".backgroundimage")
        || document.querySelector("#backgroundImagePosition img");
    if (!img) return;
    if (id) {
        img.src = "./assets/bg/" + id;
        img.alt = id;
        img.style.display = "block";
    } else {
        img.removeAttribute("src");
        img.style.display = "none";
    }
}

if (typeof backgroundData !== "undefined" && backgroundData.length > 0) {
    const initialBackground = () => selectBG(localStorage.getItem('selectedBg') || backgroundData[0]);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialBackground, { once: true });
    else initialBackground();
}

function reloadAnimation() {
    location.reload();
}

