(function(global) {
  'use strict';

  (function protectFavoritesOnReset() {
    const origClear = Storage.prototype.clear;
    Storage.prototype.clear = function() {
      const savedFavs = this.getItem('favoriteSkins');
      origClear.apply(this, arguments);
      if (savedFavs !== null) this.setItem('favoriteSkins', savedFavs);
    };
  })();

  const extras = (typeof extraSkinsData === 'object' && extraSkinsData) ? extraSkinsData : {};
  const folderToMeta = {};

  const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (typeof charData === 'object' && charData !== null) {
    const labelByNorm = {};
    for (const [lbl, fld] of Object.entries(charData)) {
      labelByNorm[normKey(lbl)] = lbl;
      const ex = extras[fld];
      folderToMeta[fld] = ex ? Object.assign({ l2dFolder: fld }, ex) : { folder: fld, l2dFolder: fld, mode: 'live2d', hasLive2D: true, hasSpine: false, hasStatic: false };
    }
    for (const [folder, info] of Object.entries(extras)) {
      if (Object.values(charData).includes(folder)) continue;
      const rawLabel = info.displayName || folder;
      const existingLabel = charData[rawLabel] ? rawLabel : labelByNorm[normKey(rawLabel)];
      if (existingLabel && charData[existingLabel] && charData[existingLabel] !== folder) {
        const primaryFolder = charData[existingLabel];
        const prev = folderToMeta[primaryFolder] || { folder: primaryFolder, l2dFolder: primaryFolder, mode: 'live2d', hasLive2D: true, hasSpine: false, hasStatic: false };
        const merged = Object.assign({}, prev, {
          hasLive2D: prev.hasLive2D || info.hasLive2D,
          hasSpine: prev.hasSpine || info.hasSpine,
          hasStatic: prev.hasStatic || info.hasStatic,
          l2dFolder: prev.l2dFolder || (info.hasLive2D ? folder : ''),
          spineFolder: info.hasSpine ? folder : (prev.spineFolder || ''),
          staticFolder: info.hasStatic ? folder : (prev.staticFolder || ''),
          bg: prev.bg || info.bg || ''
        });
        const animCount = (merged.hasLive2D ? 1 : 0) + (merged.hasSpine ? 1 : 0);
        merged.mode = (animCount >= 2 || (animCount >= 1 && merged.hasStatic)) ? 'dual' : (merged.hasLive2D ? 'live2d' : (merged.hasSpine ? 'spine' : 'static'));
        folderToMeta[primaryFolder] = merged;
        folderToMeta[folder] = merged;
      } else {
        const entryMeta = Object.assign({
          l2dFolder: info.hasLive2D ? folder : '',
          spineFolder: info.hasSpine ? folder : '',
          staticFolder: info.hasStatic ? folder : ''
        }, info);
        folderToMeta[folder] = entryMeta;
        charData[rawLabel] = folder;
        labelByNorm[normKey(rawLabel)] = rawLabel;
      }
    }
  }

  let spinePlayer = null;
  let activeFilter = 'all';

  function getSkinMeta(folder) {
    return folderToMeta[folder] || { folder, mode: 'live2d', hasLive2D: true, hasSpine: false, hasStatic: false };
  }

  function getBadge(folder) {
    const meta = getSkinMeta(folder);
    const map = {
      live2d: { txt: 'L2D', bg: '#0284c7' },
      spine:   { txt: 'DYN', bg: '#9333ea' }, dynamic: { txt: 'DYN', bg: '#9333ea' },
      static: { txt: 'STATIC', bg: '#475569' },
      dual:   { txt: 'DUAL', bg: '#059669' }
    };
    const item = map[meta.mode] || map.live2d;
    return `<span class="skin-badge" style="background:${item.bg};color:#fff;">${item.txt}</span>`;
  }

  function fitStaticArtwork() {
    const img = document.getElementById('staticArtworkImg');
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const isScene = (img.naturalWidth / img.naturalHeight) >= 1.25;
    const sizeEl = document.getElementById('modelSizeSlider');
    const xEl = document.getElementById('modelXSlider');
    const yEl = document.getElementById('modelYSlider');
    const sc = sizeEl ? (parseFloat(sizeEl.value) / 100) : 1.0;
    const ox = xEl ? parseFloat(xEl.value) : 0;
    const oy = yEl ? parseFloat(yEl.value) : 0;
    img.style.width = isScene ? '100vw' : 'auto';
    img.style.height = '100vh';
    img.style.maxWidth = isScene ? 'none' : '100vw';
    img.style.maxHeight = '100vh';
    img.style.objectFit = isScene ? 'cover' : 'contain';
    img.style.transform = `translate(${ox}px, ${oy}px) scale(${sc})`;
  }

  function ensureStaticOverlay() {
    let el = document.getElementById('staticArtworkOverlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'staticArtworkOverlay';
      el.style.cssText = 'position:fixed;inset:0;z-index:3;display:none;align-items:center;justify-content:center;pointer-events:auto;overflow:hidden;';
      const img = document.createElement('img');
      img.id = 'staticArtworkImg';
      img.style.cssText = 'user-select:none;transform-origin:center center;';
      img.onload = fitStaticArtwork;
      el.appendChild(img);
      document.body.appendChild(el);
      ['modelSizeSlider', 'modelXSlider', 'modelYSlider'].forEach(id => {
        const s = document.getElementById(id);
        if (s) s.addEventListener('input', fitStaticArtwork);
      });
      window.addEventListener('resize', fitStaticArtwork);
    }
    return el;
  }

  function ensureModeBar() {
    let bar = document.getElementById('allInOneModeBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'allInOneModeBar';
      bar.style.cssText = 'position:fixed;top:14px;left:185px;z-index:30;display:none;gap:6px;align-items:center;background:rgba(15,23,42,0.88);border:1px solid #334155;padding:5px 10px;border-radius:8px;color:#f8fafc;font-size:12px;';
      document.body.appendChild(bar);
    }
    return bar;
  }

  function hideExtraRenderers() {
    if (spinePlayer) spinePlayer.destroy();
    const st = document.getElementById('staticArtworkOverlay');
    if (st) st.style.display = 'none';
    const cv = document.querySelector('.Canvas');
    if (cv) cv.style.visibility = 'visible';
  }

  async function renderInMode(viewer, folder, desiredMode) {
    const meta = getSkinMeta(folder);
    hideExtraRenderers();
    if (desiredMode !== 'live2d' && meta.bg && typeof global.selectBG === 'function') { const bgFn = /\.[a-z0-9]+$/i.test(meta.bg) ? meta.bg : meta.bg + '.png'; const bi = new Image(); bi.onload = () => global.selectBG(bgFn); bi.src = './assets/bg/' + bgFn; }

    const l2dFld = meta.l2dFolder || (meta.hasLive2D ? folder : '');
    const spineFld = meta.spineFolder || (meta.hasSpine ? folder : '');
    const staticFld = meta.staticFolder || spineFld || l2dFld || folder;

    const modes = [];
    if (meta.hasLive2D && l2dFld) modes.push({ m: 'live2d', lbl: 'Live2D' });
    if (meta.hasSpine && spineFld) modes.push({ m: 'spine', lbl: 'Dynamic' });
    if (meta.hasStatic && staticFld && !(meta.hasLive2D && meta.hasSpine)) modes.push({ m: 'static', lbl: 'Static' });

    const bar = ensureModeBar();
    if (modes.length > 1) {
      bar.style.display = 'flex';
      bar.innerHTML = `<span style="color:#94a3b8">Dual-Form:</span>`
        + modes.map(x => `<button data-m="${x.m}" style="padding:3px 8px;border-radius:5px;border:none;cursor:pointer;background:${desiredMode === x.m ? '#0284c7' : '#334155'};color:#fff">${x.lbl}</button>`).join('');
      bar.querySelectorAll('button').forEach(btn => {
        btn.onclick = async () => {
          const nextMode = btn.getAttribute('data-m');
          if (nextMode === desiredMode) return;
          if (nextMode === 'live2d' && viewer && typeof viewer.loadCharacter === 'function') {
            viewer._forceLive2DOnce = true;
            viewer.loadCharacter(l2dFld);
          } else {
            if (viewer && viewer.model && viewer.app && viewer.app.stage) {
              viewer.app.stage.removeChild(viewer.model);
              viewer.model = null;
            }
            await renderInMode(viewer, folder, nextMode);
          }
        };
      });
    } else {
      bar.style.display = 'none';
    }

    if (desiredMode === 'static') {
      const cv = document.querySelector('.Canvas');
      if (cv) cv.style.visibility = 'hidden';
      const st = ensureStaticOverlay();
      document.getElementById('staticArtworkImg').src = `assets/${staticFld}/painting.png`;
      st.style.display = 'flex';
      return true;
    }

    if (desiredMode === 'spine') {
      const pixiApp = (viewer && viewer.app) || global.app;
      if (!pixiApp) return false;
      try {
        if (!spinePlayer) spinePlayer = new global.SpineOfflinePlayer(pixiApp);
        await spinePlayer.load(spineFld);
      } catch (err) {
        console.error('[SpineOfflinePlayer]', err);
        bar.style.display = 'flex';
        const detail = window.__SPINE_BUNDLE_ERR__ ? ` (${window.__SPINE_BUNDLE_ERR__.message})` : "";
        bar.innerHTML += `<span style="color:#f87171;margin-left:8px;">Spine-Fehler: ${err.message}${detail}</span>`;
      }
      return true;
    }
    return false;
  }

  async function handleCharacter(viewer, folder) {
    const meta = getSkinMeta(folder);
    if (viewer && viewer._forceLive2DOnce) {
      viewer._forceLive2DOnce = false;
      await renderInMode(viewer, folder, 'live2d');
      return false;
    }
    if (!meta.hasLive2D && (meta.hasSpine || meta.hasStatic)) {
      if (viewer) {
        viewer.currentCharFolder = folder;
        localStorage.setItem('selectedCharacter', folder);
        viewer.currentSubtitles = {};
        try {
          const sr = await fetch(`assets/${folder}/subtitles.json`);
          if (sr.ok) viewer.currentSubtitles = await sr.json();
        } catch (e) {}
        if (typeof viewer.buildQuotesGrid === 'function') viewer.buildQuotesGrid();
      }
      return await renderInMode(viewer, folder, meta.hasSpine ? 'spine' : 'static');
    }
    await renderInMode(viewer, folder, 'live2d');
    return false;
  }

  function applyCardFilter() {
    const alphaBtns = Array.from(document.querySelectorAll('#charModal button')).filter(b => !b.closest('#skinTypeFilterRow') && /^(ALL|[A-Z]|#)$/.test(b.textContent.trim()));
    const activeAlphaBtn = alphaBtns.find(b => { const bg = (b.style.background || '').toLowerCase(); const fg = (b.style.color || '').toLowerCase(); return bg.includes('26a9e0') || bg.includes('38, 169, 224') || fg.includes('0b131e') || fg.includes('11, 19, 30'); });
    const rawLetter = activeAlphaBtn ? activeAlphaBtn.textContent.trim().toUpperCase() : 'ALL';
    const searchInp = document.querySelector('#charModal input[type="search"], #charModal input[type="text"]');
    const q = searchInp ? searchInp.value.trim().toLowerCase() : '';

    document.querySelectorAll('#charModal .skin-card-wrap').forEach(wrap => {
      const inp = wrap.querySelector('input[type="radio"]');
      const folder = inp ? inp.value : '';
      if (!folder) return;
      const meta = getSkinMeta(folder);
      let favList = []; try { favList = JSON.parse(localStorage.getItem('favoriteSkins') || '[]'); } catch (_) {} const typeOk = activeFilter === 'fav' ? favList.includes(folder) : (activeFilter === 'all' || (meta.mode === activeFilter || ((activeFilter === 'spine' || activeFilter === 'dynamic') && (meta.mode === 'dynamic' || (meta.mode === 'spine' || meta.mode === 'dynamic')))));

      const ship = (wrap.dataset.ship || '').trim();
      const searchTxt = (wrap.dataset.search || ship).toLowerCase();
      const firstCh = ship.charAt(0).toUpperCase();
      let letterOk = true;
      if (rawLetter && rawLetter !== 'ALL') {
        if (rawLetter === '#') letterOk = !/^[A-Z]/.test(firstCh);
        else letterOk = (firstCh === rawLetter);
      }
      const searchOk = !q || searchTxt.includes(q);

      wrap.style.display = (typeOk && letterOk && searchOk) ? 'flex' : 'none';
    });
  }

  function initFilterBar() {
    const row = document.getElementById('skinTypeFilterRow');
    if (!row || row.children.length > 0) return;
    [
      { val: 'all', lbl: 'ALL TYPES' },
      { val: 'live2d', lbl: 'LIVE2D' },
      { val: 'spine', lbl: 'DYNAMIC' },
      { val: 'static', lbl: 'STATIC' },
      { val: 'dual', lbl: 'DUAL-FORM' },
      { val: 'fav', lbl: '★ FAVORITES' }
    ].forEach(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t.lbl;
      b.dataset.filter = t.val;
      b.style.cssText = `padding:4px 10px;border-radius:4px;border:1px solid #334155;background:${t.val==='all'?'#0284c7':'#1e293b'};color:#f8fafc;cursor:pointer;font-size:11px;font-weight:700;`;
      b.onclick = () => {
        activeFilter = t.val;
        row.querySelectorAll('button').forEach(x => x.style.background = x.dataset.filter === t.val ? '#0284c7' : '#1e293b');
        applyCardFilter();
      };
      row.appendChild(b);
    });
  }

function triggerSpineMotion(motionGroup, isOath) {
    if (!spinePlayer || !spinePlayer.spines) return;
    const low = String(motionGroup || '').toLowerCase();
    for (const item of spinePlayer.spines) {
      const sd = item.spine && item.spine.spineData;
      if (!sd || !Array.isArray(sd.animations)) continue;
      const names = sd.animations.map(a => a.name);
      const candidates = isOath ? [low + '_ex', low] : [low];
      if (low === 'get') candidates.push('unlock');
      const hit = names.find(n => candidates.includes(n.toLowerCase()));
      if (hit) {
        item.spine.state.setAnimation(0, hit, false);
        if (item.startAnim && item.startAnim !== hit) {
          item.spine.state.addAnimation(0, item.startAnim, true, 0);
        }
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    initFilterBar();
    const alphaBar = document.getElementById('alphaFilterBar');
    if (alphaBar) alphaBar.addEventListener('click', () => setTimeout(applyCardFilter, 10));
  });

  global.AllInOneBridge = { getBadge, renderInMode, handleCharacter, getSkinMeta, hideExtraRenderers, applyCardFilter, triggerSpineMotion };
})(window);