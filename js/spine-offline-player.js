(function(global) {
  'use strict';

  function b64ToUint8(b64) {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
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

  function parseLayerWithPixiLoader(skelBytes, atlasObj) {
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

  class SpineOfflinePlayer {
    constructor(app) {
      this.app = app; this.container = null; this.spines = []; this._tickFn = null;
    }
    destroy() {
      if (this._tickFn && this.app && this.app.ticker) { this.app.ticker.remove(this._tickFn); this._tickFn = null; }
      if (this.container) { if (this.container.parent) this.container.parent.removeChild(this.container); this.container.destroy({ children: true }); this.container = null; }
      this.spines = [];
    }
    async load(folder) {
      this.destroy();
      const NS = global.NagamiSpine;
      if (!NS || !NS.Spine || !NS.TextureAtlas) throw new Error('NagamiSpine runtime missing');
      const bundle = await loadBundleScript(folder);
      const root = new PIXI.Container();
      root.sortableChildren = true;
      const layers = Array.from(bundle.layers || []).sort((a, b) => (a.sortingOrder || a.order || 0) - (b.sortingOrder || b.order || 0));
      for (const layer of layers) {
        const texMap = {};
        for (const [fn, dataUrl] of Object.entries(layer.textures || {})) texMap[fn] = await loadImageBaseTexture(dataUrl);
        const atlas = new NS.TextureAtlas(layer.atlas, (line, cb) => cb(texMap[line] || Object.values(texMap).at(0) || null));
        const skelData = await parseLayerWithPixiLoader(b64ToUint8(layer.skelBase64), atlas);
        const sp = new NS.Spine(skelData);
        sp.autoUpdate = false;
        sp.zIndex = layer.sortingOrder || layer.order || 0;
        if (layer.initialSkin && skelData.findSkin(layer.initialSkin)) { sp.skeleton.setSkinByName(layer.initialSkin); sp.skeleton.setSlotsToSetupPose(); }
        sp.state.data.defaultMix = layer.defaultMix || 0.2;
        sp.state.timeScale = layer.timeScale || 1.0;
        const firstAnim = skelData.animations && skelData.animations.at(0) ? skelData.animations.at(0).name : null;
        const startAnim = (layer.startingAnimation && skelData.findAnimation(layer.startingAnimation)) ? layer.startingAnimation : firstAnim;
        if (startAnim) sp.state.setAnimation(0, startAnim, layer.loop !== false);
        const pos = Array.isArray(layer.position) ? layer.position : new Array(0, 0);
        const scl = Array.isArray(layer.scale) ? layer.scale : new Array(1, 1);
        sp.position.set(pos.at(0) || 0, -(pos.at(1) || 0));
        sp.scale.set(scl.at(0) || 1, scl.at(1) || 1);
        root.addChild(sp);
        this.spines.push({ spine: sp, layer, startAnim });
      }
      this.container = root;
      this.app.stage.addChild(root);
      this.fitToScreen();
      this._tickFn = () => {
        const dt = (this.app.ticker.deltaMS || 16.67) / 1000;
        for (const it of this.spines) it.spine.update(dt);
      };
      this.app.ticker.add(this._tickFn);
    }
    fitToScreen() {
      if (!this.container || !this.app) return;
      const w = this.app.renderer.width, h = this.app.renderer.height;
      this.container.scale.set(1, 1); this.container.position.set(0, 0);
      for (const it of this.spines) it.spine.update(0.016);
      const b = this.container.getLocalBounds();
      const sizeEl = document.getElementById('modelSizeSlider');
      const xEl = document.getElementById('modelXSlider');
      const yEl = document.getElementById('modelYSlider');
      const userScale = sizeEl ? (parseFloat(sizeEl.value) / 100) : 1.0;
      const offX = xEl ? parseFloat(xEl.value) : 0;
      const offY = yEl ? parseFloat(yEl.value) : 0;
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