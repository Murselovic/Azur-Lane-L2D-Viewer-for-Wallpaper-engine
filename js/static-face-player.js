(function(global) {
  'use strict';

  function decodeTiles(tiles, texW, texH) {
    const maxN = Math.min(tiles.length, 16384);
    const verts = new Float32Array(maxN * 8);
    const uvs = new Float32Array(maxN * 8);
    const idx = new Uint16Array(maxN * 6);
    const w = texW > 0 ? texW : 1;
    const h = texH > 0 ? texH : 1;
    for (let i = 0; i < maxN; i++) {
      const t = tiles[i];
      const x = t[0], y = t[1], tw = t[2], th = t[3];
      const u0 = x / (16 * w), v0 = y / (16 * h);
      const u1 = (x + tw) / (16 * w), v1 = (y + th) / (16 * h);
      let q;
      if (t.length === 12) {
        q = t.slice(4).map(v => v / 16);
      } else {
        const vx = t[4] / 16, vy = t[5] / 16, vw = t[6] / 16, vh = t[7] / 16;
        q = [vx, vy, vx + vw, vy, vx + vw, vy + vh, vx, vy + vh];
      }
      const g = i * 8;
      verts.set([q[0], q[1], q[6], q[7], q[4], q[5], q[2], q[3]], g);
      uvs.set([u0, v0, u0, v1, u1, v1, u1, v0], g);
      const r = i * 6, m = i * 4;
      idx[r] = m; idx[r+1] = m+1; idx[r+2] = m+2;
      idx[r+3] = m; idx[r+4] = m+2; idx[r+5] = m+3;
    }
    return { vertices: verts, uvs, indices: idx };
  }

  function loadTex(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tex = PIXI.Texture.from(img);
        tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
        tex.baseTexture.mipmap = PIXI.MIPMAP_MODES.OFF;
        tex.baseTexture.wrapMode = PIXI.WRAP_MODES.CLAMP;
        resolve(tex);
      };
      img.onerror = () => reject(new Error('Failed to load ' + url));
      img.src = url;
    });
  }

  function createMesh(tex, tiles, rawSize, pos) {
    const { vertices, uvs, indices } = decodeTiles(tiles, rawSize[0], rawSize[1]);
    const geom = new PIXI.MeshGeometry(vertices, uvs, indices);
    const mat = new PIXI.MeshMaterial(tex);
    const mesh = new PIXI.Mesh(geom, mat, undefined, PIXI.DRAW_MODES.TRIANGLES);
    mesh.position.set(pos[0] || 0, pos[1] || 0);
    return mesh;
  }

  class StaticFacePlayer {
    constructor(app) {
      this.app = app;
      this.container = null;
      this.data = null;
      this.folder = '';
      this.variant = null;
      this.layout = null;
      this.faceMeshes = [];
      this.texCache = new Map();
      this.currentFaceId = '0';
    }

    destroy() {
      if (this.container) {
        if (this.container.parent) this.container.parent.removeChild(this.container);
        this.container.destroy({ children: true });
        this.container = null;
      }
      this.faceMeshes = [];
      this.data = null;
      for (const tex of this.texCache.values()) {
        try { tex.destroy(true); } catch (_) {}
      }
      this.texCache.clear();
    }

    async getTexture(relFile) {
      const clean = String(relFile || '').replace(/^\/+/, '');
      const url = `assets/${this.folder}/pf/${clean}`;
      if (!this.texCache.has(url)) {
        this.texCache.set(url, await loadTex(url));
      }
      return this.texCache.get(url);
    }

    async load(folder, initialFaceId) {
      this.destroy();
      const res = await fetch(`assets/${folder}/painting_face.json`);
      if (!res.ok) return false;
      const data = await res.json();
      if (!data || !Array.isArray(data.layers) || !Array.isArray(data.variants)) return false;

      this.folder = folder;
      this.data = data;
      this.variant = data.variants.find(v => v.id === data.defaultVariant) || data.variants[0];
      this.layout = data.layouts.find(l => l.id === this.variant.layout) || data.layouts[0];

      const root = new PIXI.Container();
      root.sortableChildren = true;

      const allowedIds = new Set(this.variant.layers || []);
      for (const lyr of data.layers) {
        if (!allowedIds.has(lyr.id)) continue;
        const tex = await this.getTexture(lyr.file);
        const mesh = createMesh(tex, lyr.tiles, lyr.rawSize, lyr.position);
        mesh.zIndex = lyr.zIndex || 0;
        root.addChild(mesh);
      }

      this.container = root;
      this.app.stage.addChild(root);
      this.fitToScreen();

      const defFace = initialFaceId || data.defaultFace || (data.faces[0] && data.faces[0].id) || '0';
      await this.setFace(defFace);
      return true;
    }

    getAvailableFaces() {
      if (!this.data || !Array.isArray(this.data.faces)) return [];
      const ids = this.data.faces.map(f => String(f.id));
      if (!ids.includes('0') && this.layout && this.layout.faceSlot) ids.unshift('0');
      return ids;
    }

    async setFace(faceId) {
      if (!this.data || !this.container || !this.layout) return;
      const fid = String(faceId ?? '0');
      this.currentFaceId = fid;

      for (const m of this.faceMeshes) {
        if (m.parent) m.parent.removeChild(m);
        m.destroy();
      }
      this.faceMeshes = [];

      const faceObj = this.data.faces.find(f => String(f.id) === fid);
      const exprTiles = this.layout.expressionTiles && this.layout.expressionTiles[fid];
      if (!faceObj || !exprTiles || !this.layout.faceSlot) return;

      const tex = await this.getTexture(faceObj.file);
      const mesh = createMesh(tex, exprTiles.tiles, faceObj.rawSize, this.layout.faceSlot.position);
      mesh.zIndex = this.layout.faceSlot.zIndex || 10;
      this.container.addChild(mesh);
      this.faceMeshes.push(mesh);

      if (faceObj.subFile && exprTiles.subTiles && this.layout.subFaceSlot && faceObj.subRawSize) {
        const subTex = await this.getTexture(faceObj.subFile);
        const subMesh = createMesh(subTex, exprTiles.subTiles, faceObj.subRawSize, this.layout.subFaceSlot.position);
        subMesh.zIndex = this.layout.subFaceSlot.zIndex || 11;
        this.container.addChild(subMesh);
        this.faceMeshes.push(subMesh);
      }
    }

    resolveFaceForEvent(motionGroup, isOath) {
      if (!this.data || !Array.isArray(this.data.faces)) return null;
      const low = String(motionGroup || '').toLowerCase().replace(/_ex$/, '');
      const candidates = [low];
      if (low === 'touch_body') candidates.push('touch');
      if (low === 'touch_special') candidates.push('touch2');
      if (low === 'touch_head') candidates.push('headtouch');
      if (low === 'win_mvp') candidates.push('mvp');
      if (low === 'get') candidates.push('unlock');

      let bestFace = null;
      let bestAff = -1;
      const maxAff = isOath ? 100 : 50;

      for (const fc of this.data.faces) {
        for (const u of (fc.uses || [])) {
          const ev = String(u.event || '').toLowerCase();
          if (!candidates.includes(ev)) continue;
          const aff = typeof u.affinity === 'number' ? u.affinity : 0;
          if (aff <= maxAff && aff >= bestAff) {
            bestAff = aff;
            bestFace = String(fc.id);
          }
        }
      }
      return bestFace || String(this.data.defaultFace || '0');
    }

    fitToScreen() {
      if (!this.container || !this.app || !this.layout) return;
      const w = this.app.renderer.width, h = this.app.renderer.height;
      const cw = this.layout.canvas.width || 1600, ch = this.layout.canvas.height || 900;
      const charKey = (window.viewerInstance && window.viewerInstance.currentCharFolder) || localStorage.getItem('selectedCharacter') || 'default';
      const savedPct = parseFloat(localStorage.getItem('modelSizePct_' + charKey));
      const userScale = (!isNaN(savedPct) && savedPct > 0) ? (savedPct / 100) : 1.0;
      const offX = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0);
      const offY = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0);

      const aspect = cw / ch;
      const baseS = aspect >= 1.25 ? Math.max(w / cw, h / ch) : (h / ch);
      const s = baseS * userScale;
      this.container.scale.set(s, s);
      this.container.position.set(w / 2 - (cw / 2) * s + offX, h / 2 - (ch / 2) * s + offY);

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

  global.StaticFacePlayer = StaticFacePlayer;
})(window);

