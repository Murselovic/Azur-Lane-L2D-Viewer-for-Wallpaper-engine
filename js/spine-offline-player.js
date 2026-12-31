(function(global) {
  'use strict';

  function b64ToUint8(b64) {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function detectSkelVersion(bytes) {
    const len = (bytes[8] || 0) - 1;
    if (len < 3 || len > 20 || bytes.length < 9 + len) return '3.8';
    return String.fromCharCode(...bytes.subarray(9, 9 + len));
  }

  function loadBundleScript(folder) {
    return new Promise((resolve, reject) => {
      global.__ACTIVE_SPINE_BUNDLE__ = null;
      const prev = document.getElementById('dynamicSpineBundleScript');
      if (prev) prev.remove();
      const s = document.createElement('script');
      s.id = 'dynamicSpineBundleScript';
      s.src = `assets/${folder}/spine_bundle.js`;
      s.onload = () => global.__ACTIVE_SPINE_BUNDLE__ ? resolve(global.__ACTIVE_SPINE_BUNDLE__) : reject(new Error('Empty bundle'));
      s.onerror = () => reject(new Error('Failed to load spine_bundle.js'));
      document.head.appendChild(s);
    });
  }

  function loadImageBaseTexture(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(new PIXI.BaseTexture(img));
      img.onerror = () => reject(new Error('Texture decode error'));
      img.src = dataUrl;
    });
  }

  async function buildSpine3899Instance(layer) {
    const PS = global.PIXI && global.PIXI.spine;
    if (!PS || !PS.Spine || !PS.TextureAtlas || !PS.SkeletonBinary || !PS.AtlasAttachmentLoader) {
      throw new Error('PIXI.spine 3.8.99 not loaded');
    }

    const texMap = {};
    for (const [fn, dataUrl] of Object.entries(layer.textures || {})) {
      texMap[fn.trim()] = await loadImageBaseTexture(dataUrl);
    }

    const atlas = new PS.TextureAtlas(layer.atlas, (line, cb) => {
      const key = (line || '').trim();
      cb(texMap[key] || Object.values(texMap)[0] || null);
    });

    const atlasLoader = new PS.AtlasAttachmentLoader(atlas);
    const skelBin = new PS.SkeletonBinary(atlasLoader);
    const skelData = skelBin.readSkeletonData(b64ToUint8(layer.skelBase64));
    const sp = new PS.Spine(skelData);
    return { sp, skelData };
  }

  function parseLayerWithNagamiLoader(skelBytes, atlasObj) {
    return new Promise((resolve, reject) => {
      const blobUrl = URL.createObjectURL(new Blob([skelBytes], { type: 'application/octet-stream' }));
      const loader = new PIXI.Loader();
      loader.add('skel', blobUrl, {
        loadType: PIXI.LoaderResource.LOAD_TYPE.XHR,
        xhrType: PIXI.LoaderResource.XHR_RESPONSE_TYPE.BUFFER,
        metadata: { spineAtlas: atlasObj, spineMetadata: true }
      });
      loader.onError.add((err) => { URL.revokeObjectURL(blobUrl); reject(err); });
      loader.load((_, res) => {
        URL.revokeObjectURL(blobUrl);
        (res.skel && res.skel.spineData) ? resolve(res.skel.spineData) : reject(new Error('spineData missing'));
      });
    });
  }

  async function buildNagamiSpineInstance(layer) {
    const NS = global.NagamiSpine;
    const texMap = {};
    for (const [fn, dataUrl] of Object.entries(layer.textures || {})) {
      texMap[fn.trim()] = await loadImageBaseTexture(dataUrl);
    }
    const atlas = new NS.TextureAtlas(layer.atlas, (line, cb) => {
      const key = (line || '').trim();
      cb(texMap[key] || Object.values(texMap)[0] || null);
    });
    const skelData = await parseLayerWithNagamiLoader(b64ToUint8(layer.skelBase64), atlas);
    const T=180/Math.PI;function _ikA(t,o,i,s,d,W,p){t.appliedValid||t.updateAppliedTransform();const a=t.parent.matrix,h=t.skeleton.scaleX,x=-t.skeleton.scaleY,y=Math.abs(a.a*a.d-a.c*a.b)/(a.a*a.a+a.b*a.b),X=a.a/h,k=a.b/x,M=-k*y*h,u=X*y*x,Y=o-a.tx,I=i-a.ty,g=a.a*u-M*a.b,r=(Y*u-I*M)/g-t.ax,l=(I*a.a-Y*a.b)/g-t.ay;let c=-t.ashearX-t.arotation+Math.atan2(k,X)*T+Math.atan2(l,r)*T;t.ascaleX<0&&(c+=180),c>180?c-=360:c<-180&&(c+=360);let e=t.ascaleX,m=t.ascaleY;if(s||d){const n=t.data.length*e,f=Math.sqrt(r*r+l*l);if(s&&f<n||d&&f>n&&n>1e-4){const R=(f/n-1)*p+1;e*=R,W&&(m*=R)}}t.updateWorldTransformWith(t.ax,t.ay,t.arotation+c*p,e,m,t.ashearX,t.ashearY)}function _patchSkel(sk,NS){if(sk.data.version.startsWith("3.8")){const m=NS.TransformMode?NS.TransformMode.NoRotationOrReflection:2;for(const s of sk.ikConstraints)s.bones.length===1&&s.bones[0].data.transformMode===m&&(s.apply1=_ikA)}const ct=NS.AttachmentType?NS.AttachmentType.Clipping:4,wm=new WeakMap,ou=sk.updateWorldTransform;sk.updateWorldTransform=function(){ou.call(this);for(const r of this.slots){const i=r.getAttachment();if(i){if(i.type!==ct){r.currentGraphics&&(wm.set(r,r.currentGraphics),r.currentGraphics=null);continue}wm.has(r)&&(r.currentGraphics=wm.get(r),wm.delete(r)),r.currentMesh&&(r.currentMesh.visible=!1,r.currentMesh=null,r.currentMeshId=void 0,r.currentMeshName=void 0),r.currentSprite&&(r.currentSprite.visible=!1,r.currentSprite=null,r.currentSpriteName=void 0)}}}} const sp = new NS.Spine(skelData); _patchSkel(sp.skeleton, NS);
    return { sp, skelData };
  }

  class SpineOfflinePlayer {
    constructor(app) {
      this.app = app; this.container = null; this.spines = []; this._tickFn = null;
    }
    destroy() {
      if (this._tickFn && this.app && this.app.ticker) { this.app.ticker.remove(this._tickFn); this._tickFn = null; }
      if (this.container) { if (this.container.parent) this.container.parent.removeChild(this.container); this.container.destroy({ children: true }); this.container = null; }
      this.spines = [];
      const oldToggle = document.getElementById('spineVariantToggleBtn');
      if (oldToggle) oldToggle.remove();
    }
    async load(folder) {
      await this.loadSkinMeta(folder);
      this.modelMeta = null;
      try {
        const mr = await fetch('./assets/' + folder + '/spine_model.json');
        if (mr.ok) this.modelMeta = await mr.json();
      } catch (_) {}
      this.destroy();
      const bundle = await loadBundleScript(folder);
      const root = new PIXI.Container();
      root.sortableChildren = true;
      const layers = Array.from(bundle.layers || []).sort((a, b) => (a.sortingOrder || a.order || 0) - (b.sortingOrder || b.order || 0));

      for (const layer of layers) {
        const bytes = b64ToUint8(layer.skelBase64);
        const ver = detectSkelVersion(bytes);
        const use3899 = false;

        const { sp, skelData } = use3899
          ? await buildSpine3899Instance(layer)
          : await buildNagamiSpineInstance(layer);

        sp.autoUpdate = false;
        sp.zIndex = layer.sortingOrder || layer.order || 0;

        if (layer.initialSkin && skelData.findSkin(layer.initialSkin)) {
          sp.skeleton.setSkinByName(layer.initialSkin);
        } else if (skelData.findSkin('default')) {
          sp.skeleton.setSkinByName('default');
        }
        sp.skeleton.setSlotsToSetupPose();

        sp.state.data.defaultMix = layer.defaultMix || 0.2;
        sp.state.timeScale = layer.timeScale || 1.0;

        const firstAnim = skelData.animations && skelData.animations[0] ? skelData.animations[0].name : null;
        const startAnim = (layer.startingAnimation && skelData.findAnimation(layer.startingAnimation)) ? layer.startingAnimation : firstAnim;
        if (startAnim) {
          sp.state.clearTracks();
          sp.state.setAnimation(0, startAnim, layer.loop !== false);
        }

        const pos = Array.isArray(layer.position) ? layer.position : new Array(0, 0);
        const scl = Array.isArray(layer.scale) ? layer.scale : new Array(1, 1);
        sp.position.set(pos[0] || 0, -(pos[1] || 0));
        sp.scale.set(scl[0] || 1, scl[1] || 1);

        root.addChild(sp);
        this.spines.push({ spine: sp, layer, startAnim });
      }

      for (const it of this.spines) it.spine.update(0);

      this.container = root;
      this.app.stage.addChild(root);
      this.fitToScreen();
      this._tickFn = () => {
        const dt = (this.app.ticker.deltaMS || 16.67) / 1000;
        for (const it of this.spines) it.spine.update(dt);
      };
      this.app.ticker.add(this._tickFn);
    }
    async loadSkinMeta(folder) {
      this.skinMeta = null;
      this.currentFaceId = '0';
      try {
        const r = await fetch(`assets/${folder}/spine_skin.json`);
        if (r.ok) this.skinMeta = await r.json();
      } catch (_) {}
    }
    getAvailableFaces() {
      const set = new Set(['0']);
      for (const it of this.spines) {
        const anims = (it.spine && it.spine.spineData && it.spine.spineData.animations) || [];
        for (const a of anims) {
          if (/^\d+$/.test(String(a.name))) set.add(String(a.name));
        }
      }
      return Array.from(set).sort((a, b) => Number(a) - Number(b));
    }
    setFace(faceId) {
      const fid = String(faceId ?? '0');
      this.currentFaceId = fid;
      for (const it of this.spines) {
        const sp = it.spine;
        const sd = sp && sp.spineData;
        if (!sd) continue;
        if (sd.findAnimation(fid)) {
          sp.state.setAnimation(1, fid, true);
        } else if (fid === '0' && sp.state.tracks && sp.state.tracks[1]) {
          sp.state.clearTrack(1);
          sp.skeleton.setToSetupPose();
        }
      }
    }
    resolveFaceForEvent(motionGroup, isOath) {
      const ex = this.skinMeta && this.skinMeta.expressions;
      if (!ex) return null;
      const low = String(motionGroup || '').toLowerCase().replace(/_ex$/, '');
      const keys = [low];
      if (low === 'touch_body') keys.push('touch');
      if (low === 'touch_special') keys.push('touch2');
      if (low === 'touch_head') keys.push('headtouch');
      if (low === 'win_mvp') keys.push('mvp');
      if (low === 'get') keys.push('unlock');
      const pools = isOath ? [ex.extended, ex.standard] : [ex.standard];
      for (const pool of pools) {
        if (!pool) continue;
        for (const k of keys) {
          if (pool[k] !== undefined && pool[k] !== null && pool[k] !== '') return String(pool[k]);
        }
      }
      return '0';
    }
    getHitboxes() {
      const boxes = [];
      if (!this.container) return boxes;

      const areas = this.modelMeta && Array.isArray(this.modelMeta.hitAreas) ? this.modelMeta.hitAreas : [];
      if (areas.length > 0) {
        const sorted = areas.slice().sort((a, b) => {
          const ay = ((a.rootPosition && a.rootPosition[1]) || 0) + ((a.position && a.position[1]) || 0);
          const by = ((b.rootPosition && b.rootPosition[1]) || 0) + ((b.position && b.position[1]) || 0);
          return by - ay;
        });
        const labelMap = { '3': 'Head', 'drag': 'Body', '2': 'Body', '1': 'Special touch' };

        for (const e of sorted) {
          if (!e || !Array.isArray(e.position) || !Array.isArray(e.size)) continue;
          const rp = Array.isArray(e.rootPosition) ? e.rootPosition : [0, 0];
          const pv = Array.isArray(e.pivot) ? e.pivot : [0.5, 0.5];
          const lx = rp[0] + e.position[0] - e.size[0] * pv[0];
          const ly = -(rp[1] + e.position[1]) - e.size[1] * (1 - pv[1]);
          const p1 = this.container.toGlobal(new PIXI.Point(lx, ly));
          const p2 = this.container.toGlobal(new PIXI.Point(lx + e.size[0], ly + e.size[1]));
          const rawName = String(e.name || 'Body');
          const label = labelMap[rawName.toLowerCase()] || rawName;
          boxes.push({
            name: label,
            rawName: rawName,
            left: Math.min(p1.x, p2.x),
            top: Math.min(p1.y, p2.y),
            width: Math.abs(p2.x - p1.x),
            height: Math.abs(p2.y - p1.y)
          });
        }
      }
      return boxes;
    }

    hitTest(clientX, clientY) {
      const boxes = this.getHitboxes();
      let best = null;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (clientX >= b.left && clientX <= b.left + b.width &&
            clientY >= b.top && clientY <= b.top + b.height) {
          const area = b.width * b.height;
          if (!best || area <= best.area) best = { box: b, area };
        }
      }
      return best ? best.box.name : null;
    }
    fitToScreen() {
      if (!this.container || !this.app) return;
      const w = this.app.renderer.width, h = this.app.renderer.height;
      this.container.scale.set(1, 1); this.container.position.set(0, 0);
      for (const it of this.spines) it.spine.update(0.016);
      const b = this.container.getLocalBounds();
      const charKey = (window.viewerInstance && window.viewerInstance.currentCharFolder) || localStorage.getItem('selectedCharacter') || 'default';
      const savedPct = parseFloat(localStorage.getItem('modelSizePct_' + charKey));
      const userScale = (!isNaN(savedPct) && savedPct > 0) ? (savedPct / 100) : 1.0;
      const offX = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0);
      const offY = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0);
      if (b.width > 10 && b.height > 10) {
        const aspect = b.width / b.height;
        const baseS = aspect >= 1.25 ? Math.max(w / b.width, h / b.height) : (h / b.height);
        const s = baseS * userScale;
        this.container.scale.set(s, s);
        this.container.position.set(
          w / 2 - (b.x + b.width / 2) * s + offX,
          h / 2 - (b.y + b.height / 2) * s + offY
        );
      } else { this.container.position.set(w / 2 + offX, h * 0.85 + offY); }
      if (!this._uiBound) {
        this._uiBound = true;
        ['modelSizeSlider', 'modelXSlider', 'modelYSlider'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.addEventListener('input', () => this.fitToScreen());
        });
        window.addEventListener('resize', () => this.fitToScreen());
      }
    }
  }
  global.SpineOfflinePlayer = SpineOfflinePlayer;
})(window);


