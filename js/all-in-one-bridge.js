(function(global) {
  'use strict';

  // Single-voice deduplicator: allow only local /sounds/ OGGs and block NagamiCore internal audio from interrupting them
  (function singleVoiceGuard() {
    if (global.__singleVoiceGuardInstalled) return;
    global.__singleVoiceGuardInstalled = true;
    let activeAudio = null;
    const origPlay = HTMLAudioElement.prototype.play;
    HTMLAudioElement.prototype.play = function() {
      const src = String(this.src || "");
      if (/\.(ogg|mp3|wav)(\?|$)/i.test(src)) {
        if (activeAudio && activeAudio !== this) {
          try { activeAudio.pause(); activeAudio.currentTime = 0; } catch (_) {}
        }
        activeAudio = this;
      }
      return origPlay.apply(this, arguments);
    };
  })();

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
    const groupByNorm = {};

    for (const [lbl, fld] of Object.entries(charData)) {
      const nk = normKey(lbl);
      labelByNorm[nk] = lbl;
      const ex = extras[fld];
      const base = ex
        ? Object.assign({ l2dFolder: ex.hasLive2D ? fld : '', spineFolder: ex.hasSpine ? fld : '', staticFolder: ex.hasStatic ? fld : '' }, ex)
        : { folder: fld, l2dFolder: fld, spineFolder: '', staticFolder: '', mode: 'live2d', hasLive2D: true, hasSpine: false, hasStatic: false };
      groupByNorm[nk] = base;
      folderToMeta[fld] = base;
    }

    for (const [folder, info] of Object.entries(extras)) {
      const rawLabel = info.displayName || folder;
      const nk = normKey(rawLabel);
      if (groupByNorm[nk]) {
        const grp = groupByNorm[nk];
        grp.hasLive2D = Boolean(grp.hasLive2D || info.hasLive2D);
        grp.hasSpine = Boolean(grp.hasSpine || info.hasSpine);
        grp.hasStatic = Boolean(grp.hasStatic || info.hasStatic);
        if (info.hasLive2D) grp.l2dFolder = folder;
        if (info.hasSpine) grp.spineFolder = folder;
        if (info.hasStatic) grp.staticFolder = folder;
        if (!grp.bg && info.bg) grp.bg = info.bg;
        grp.mode = (grp.hasLive2D && grp.hasSpine)
          ? 'dual'
          : (grp.hasLive2D ? 'live2d' : (grp.hasSpine ? 'spine' : 'static'));
        folderToMeta[folder] = grp;
      } else {
        const entryMeta = Object.assign({
          l2dFolder: info.hasLive2D ? folder : '',
          spineFolder: info.hasSpine ? folder : '',
          staticFolder: info.hasStatic ? folder : ''
        }, info);
        groupByNorm[nk] = entryMeta;
        folderToMeta[folder] = entryMeta;
        charData[rawLabel] = folder;
        labelByNorm[nk] = rawLabel;
      }
    }
  }

  let spinePlayer = null;
  let staticFacePlayer = null;
  let sharedFaceId = '0';

    const EVENT_DISPLAY = {
    feeling1: 'Disappointed', feeling2: 'Stranger', feeling3: 'Friendly', feeling4: 'Crush', feeling5: 'Love',
    headtouch: 'Headpat', touch_head: 'Headpat', touch: 'Touch', touch_body: 'Touch',
    touch2: 'Touch 2', touch_special: 'Touch 2',
    login: 'Login', mail: 'Mail', home: 'Return to Port', detail: 'View Details',
    main_1: 'Main 1', main_2: 'Main 2', main_3: 'Main 3',
    mission: 'Mission', mission_complete: 'Mission Complete', expedition: 'Commission',
    battle: 'Flagship Fight', skill: 'Skills', mvp: 'Victory', win_mvp: 'Victory',
    lose: 'Defeat', hp_warning: 'Low HP', upgrade: 'Enhance', propose: 'Pledge', wedding: 'Pledge',
    unlock: 'Receive', get: 'Receive', gift_prefer: 'Present (Liked)', gift_dislike: 'Present (Disliked)', gift: 'Present'
  };

  function prettyEventName(ev) {
    const raw = String(ev || '').trim();
    const low = raw.toLowerCase().replace(/_ex$/, '');
    const base = EVENT_DISPLAY[low] || raw.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    return raw.toLowerCase().endsWith('_ex') ? `${base} (Oath)` : base;
  }

  function buildFaceUsageMap(mode) {
    const map = {};
    const addUse = (fid, label) => {
      const k = String(fid);
      if (!map[k]) map[k] = [];
      if (label && !map[k].includes(label)) map[k].push(label);
    };
    if (mode === 'spine' && spinePlayer && spinePlayer.skinMeta && spinePlayer.skinMeta.expressions) {
      const ex = spinePlayer.skinMeta.expressions;
      for (const [poolName, pool] of [['standard', ex.standard], ['extended', ex.extended]]) {
        if (!pool || typeof pool !== 'object') continue;
        for (const [ev, fid] of Object.entries(pool)) {
          if (fid === null || fid === undefined || fid === '') continue;
          const lbl = prettyEventName(ev) + (poolName === 'extended' ? ' (Oath)' : '');
          addUse(fid, lbl);
        }
      }
    } else if (mode === 'static' && staticFacePlayer && staticFacePlayer.data && Array.isArray(staticFacePlayer.data.faces)) {
      for (const fc of staticFacePlayer.data.faces) {
        const fid = String(fc.id);
        for (const u of (fc.uses || [])) {
          if (typeof u === 'string') {
            addUse(fid, prettyEventName(u));
          } else if (u && typeof u === 'object') {
            const lbl = u.label || prettyEventName(u.event);
            const aff = (typeof u.affinity === 'number' && u.affinity >= 100) ? ' (Oath)' : '';
            addUse(fid, lbl + aff);
          }
        }
      }
    }
    return map;
  }

  function clearAioAnimationsPanel() {
    const pane = document.getElementById('aioAnimationsPane');
    if (pane) pane.remove();
    document.querySelectorAll('#selectAnimation, .selectAnimation').forEach(el => { el.style.display = ''; });
  }

  function renderAioAnimationsPanel(mode, activeFaceId) {
    const tab = document.getElementById('tab-animations');
    if (!tab) return;
    if (mode === 'live2d') {
      clearAioAnimationsPanel();
      return;
    }
    document.querySelectorAll('#selectAnimation, .selectAnimation').forEach(el => { el.innerHTML = ''; el.style.display = 'none'; });

    let pane = document.getElementById('aioAnimationsPane');
    if (!pane) {
      pane = document.createElement('div');
      pane.id = 'aioAnimationsPane';
      pane.style.cssText = 'display:flex;flex-direction:column;gap:14px;padding-bottom:16px;';
      tab.appendChild(pane);
    }

    let animHtml = '';
    if (mode === 'spine' && spinePlayer && Array.isArray(spinePlayer.spines) && spinePlayer.spines.length > 0) {
      const animSet = new Set();
      let currentAnim = '';
      for (const it of spinePlayer.spines) {
        if (!currentAnim && it.startAnim) currentAnim = it.startAnim;
        const anims = (it.spine && it.spine.spineData && it.spine.spineData.animations) || [];
        for (const a of anims) {
          const nm = String(a.name || '');
          if (nm && !/^\d+$/.test(nm)) animSet.add(nm);
        }
      }
      const animList = Array.from(animSet);
      if (animList.length > 0) {
        const activeAnim = currentAnim || animList[0];
        animHtml = `
          <div>
            <div class="sec-title" style="margin-bottom:8px;">&#9642; ANIMATIONS &middot; IDLE</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              ${animList.map(an => {
                const isAct = an === activeAnim;
                return `<button type="button" data-aio-anim="${an}" style="padding:7px 14px;border-radius:8px;border:1px solid ${isAct ? '#f8fafc' : '#2d3446'};background:${isAct ? '#f8fafc' : '#1c202b'};color:${isAct ? '#0f172a' : '#e2e8f0'};font-size:13px;font-weight:700;cursor:pointer;">${an}</button>`;
              }).join('')}
            </div>
          </div>`;
      }
    }

    const faces = (mode === 'spine' && spinePlayer)
      ? spinePlayer.getAvailableFaces()
      : ((mode === 'static' && staticFacePlayer) ? staticFacePlayer.getAvailableFaces() : []);
    const usageMap = buildFaceUsageMap(mode);
    const curFid = String(activeFaceId ?? sharedFaceId ?? '0');

    let exprHtml = '';
    if (faces.length > 0) {
      const subHeader = mode === 'spine' ? 'EXPRESSIONS &middot; TRACK 1' : 'EXPRESSIONS &middot; FACES';
      exprHtml = `
        <div>
          <div class="sec-title" style="margin-bottom:8px;">&#9642; ${subHeader}</div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${faces.map(fid => {
              const isAct = String(fid) === curFid;
              const uses = usageMap[String(fid)] || [];
              const descHtml = (String(fid) === '0' && uses.length === 0)
                ? `<div style="font-size:12px;color:#94a3b8;margin-top:2px;">Base face</div>`
                : (uses.length > 0
                    ? uses.map(u => `<div style="font-size:12px;color:#94a3b8;line-height:1.45;">- ${u}</div>`).join('')
                    : '');
              return `
                <div data-aio-face="${fid}" style="display:flex;align-items:flex-start;gap:12px;padding:10px 12px;border-radius:10px;background:#161b26;border:1.5px solid ${isAct ? '#38bdf8' : '#262d3d'};cursor:pointer;transition:border-color 0.15s;">
                  <div style="min-width:34px;height:34px;border-radius:7px;background:#1e2636;color:#38bdf8;font-weight:800;font-size:14px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${fid}</div>
                  <div style="display:flex;flex-direction:column;min-width:0;">
                    <div style="font-size:14px;font-weight:700;color:#f8fafc;">Face ${fid}</div>
                    ${descHtml}
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>`;
    }

    pane.innerHTML = animHtml + exprHtml;

    pane.querySelectorAll('[data-aio-anim]').forEach(btn => {
      btn.onclick = () => {
        const animName = btn.getAttribute('data-aio-anim');
        if (spinePlayer && Array.isArray(spinePlayer.spines)) {
          for (const it of spinePlayer.spines) {
            if (it.spine && it.spine.spineData && it.spine.spineData.findAnimation(animName)) {
              it.startAnim = animName;
              it.spine.state.setAnimation(0, animName, true);
            }
          }
        }
        renderAioAnimationsPanel(mode, sharedFaceId);
      };
    });

    pane.querySelectorAll('[data-aio-face]').forEach(card => {
      card.onclick = () => {
        const fid = card.getAttribute('data-aio-face');
        sharedFaceId = fid;
        if (mode === 'spine' && spinePlayer) spinePlayer.setFace(fid);
        if (mode === 'static' && staticFacePlayer) staticFacePlayer.setFace(fid);
        renderAioAnimationsPanel(mode, fid);
      };
    });
  }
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
    const charKey = (window.viewerInstance && window.viewerInstance.currentCharFolder) || localStorage.getItem('selectedCharacter') || 'default';
    const savedPct = parseFloat(localStorage.getItem('modelSizePct_' + charKey));
    const sc = (!isNaN(savedPct) && savedPct > 0) ? (savedPct / 100) : 1.0;
    const ox = parseFloat(localStorage.getItem('modelOffsetX_' + charKey) || 0);
    const oy = parseFloat(localStorage.getItem('modelOffsetY_' + charKey) || 0);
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
      document.body.appendChild(bar);
    }
    bar.style.cssText = 'position:fixed;top:14px;left:16px;z-index:9999;display:none;gap:6px;align-items:center;background:rgba(15,23,42,0.92);border:1px solid #38bdf8;padding:6px 12px;border-radius:8px;color:#f8fafc;font-size:12px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.45);';
    return bar;
  }

  function hideExtraRenderers() {
    if (spinePlayer) spinePlayer.destroy();
    if (staticFacePlayer) staticFacePlayer.destroy();
    clearAioAnimationsPanel();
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
      const pixiApp = (viewer && viewer.app) || global.app;
      let usedPixiFaces = false;
      if (pixiApp && global.StaticFacePlayer) {
        try {
          if (!staticFacePlayer) staticFacePlayer = new global.StaticFacePlayer(pixiApp);
          usedPixiFaces = await staticFacePlayer.load(staticFld, sharedFaceId);
        } catch (e) { console.warn('[StaticFacePlayer]', e); }
      }
      if (usedPixiFaces) {
        const cv = document.querySelector('.Canvas');
        if (cv) cv.style.visibility = 'visible';
        renderAioAnimationsPanel('static', sharedFaceId);
      } else {
        const cv = document.querySelector('.Canvas');
        if (cv) cv.style.visibility = 'hidden';
        const st = ensureStaticOverlay();
        document.getElementById('staticArtworkImg').src = `assets/${staticFld}/painting.png`;
        st.style.display = 'flex';
      }
      return true;
    }

    if (desiredMode === 'spine') {
      const pixiApp = (viewer && viewer.app) || global.app;
      if (!pixiApp) return false;
      try {
        if (!spinePlayer) spinePlayer = new global.SpineOfflinePlayer(pixiApp);
        await spinePlayer.load(spineFld);
        if (sharedFaceId && sharedFaceId !== '0') spinePlayer.setFace(sharedFaceId);
        renderAioAnimationsPanel('spine', sharedFaceId);
      } catch (err) {
        console.error('[SpineOfflinePlayer]', err);
        bar.style.display = 'flex';
        const detail = window.__SPINE_BUNDLE_ERR__ ? ` (${window.__SPINE_BUNDLE_ERR__.message})` : "";
        bar.innerHTML += `<span style="color:#f87171;margin-left:8px;">Spine Error: ${err.message}${detail}</span>`;
      }
      return true;
    }
    return false;
  }

    function getTimeOfDayMainBg() {
    const h = new Date().getHours();
    if (h >= 8 && h < 16) return 'bg_main_day.png';
    if ((h >= 5 && h < 8) || (h >= 16 && h < 19)) return 'bg_main_twilight.png';
    return 'bg_main_night.png';
  }

  function applyProceduralHoneycombBg() {
    const bgEl = document.getElementById('backgroundImage');
    const posEl = document.getElementById('backgroundImagePosition');
    if (posEl) {
      posEl.style.backgroundColor = '#1e1633';
      posEl.style.backgroundImage = 'radial-gradient(circle at 50% 45%, rgba(124, 58, 237, 0.28), rgba(15, 12, 28, 0.96) 78%), url("data:image/svg+xml,%3Csvg xmlns=%27http://w3.org width=%2756%27 height=%2798%27 viewBox=%270 0 56 98%27%3E%3Cpath d=%27M28 66L0 50L0 16L28 0L56 16L56 50L28 66L28 100%27 fill=%27none%27 stroke=%27%23a78bfa%27 stroke-opacity=%270.14%27 stroke-width=%271.2%27/%3E%3Cpath d=%27M28 0L28 34L0 50L0 84L28 98L56 84L56 50L28 34%27 fill=%27none%27 stroke=%27%23a78bfa%27 stroke-opacity=%270.14%27 stroke-width=%271.2%27/%3E%3C/svg%3E")';
      posEl.style.backgroundSize = 'cover, 56px 98px';
    }
    if (bgEl) bgEl.style.opacity = '0';
  }

  window.stopAllVoiceAudio = function () {
    const v = window.viewerInstance || window.l2dViewer;
    if (v) {
      v._voiceSeq = (v._voiceSeq || 0) + 1;
      if (v.currentAudio) {
        try {
          v.currentAudio.pause();
          v.currentAudio.currentTime = 0;
        } catch (_) {}
        v.currentAudio = null;
      }
    }
  };

  async function applySkinBackground(folder) {
    const bgEl = document.getElementById('backgroundImage');
    const posEl = document.getElementById('backgroundImagePosition');
    const resetProc = () => {
      if (posEl) { posEl.style.backgroundColor = ''; posEl.style.backgroundImage = ''; posEl.style.backgroundSize = ''; }
      if (bgEl) bgEl.style.opacity = '';
    };

    const meta = getSkinMeta(folder);
    const candidates = [`${folder}.png`, `${folder}.webp`, `${folder}.jpg`];
    if (meta && meta.bg && !/^bg_main_[2-6]/.test(meta.bg)) {
      const cleanBg = String(meta.bg).trim();
      if (cleanBg) candidates.push(/\.(png|webp|jpg|jpeg)$/i.test(cleanBg) ? cleanBg : `${cleanBg}.png`);
    }
    try {
      const mRes = await fetch(`assets/${folder}/meta.json`);
      if (mRes.ok) {
        const mJson = await mRes.json();
        if (mJson && mJson.bg && !/^bg_main_[2-6]/.test(mJson.bg)) {
          const b = String(mJson.bg).trim();
          if (b) candidates.push(/\.(png|webp|jpg|jpeg)$/i.test(b) ? b : `${b}.png`);
        }
      }
    } catch (_) {}
    try {
      const sRes = await fetch(`assets/${folder}/spine_skin.json`);
      if (sRes.ok) {
        const sJson = await sRes.json();
        if (sJson && sJson.specialBackground === false) {
          candidates.push(getTimeOfDayMainBg());
        } else {
          const rawBg = sJson && (sJson.background || sJson.bg);
          if (rawBg) {
            const bStr = String(rawBg).trim();
            candidates.push(/^\d+$/.test(bStr) ? `star_level_bg_${bStr}.png` : (/\.(png|webp|jpg|jpeg)$/i.test(bStr) ? bStr : `${bStr}.png`));
          }
        }
      }
    } catch (_) {}

    if (meta && meta.hasLive2D && !meta.hasSpine && !meta.hasStatic) {
      candidates.push(getTimeOfDayMainBg());
    } else if (meta && meta.hasSpine && !meta.hasLive2D) {
      candidates.push(getTimeOfDayMainBg());
    }

    const unique = [...new Set(candidates.filter(Boolean))];
    const tryNext = (idx) => {
      if (idx >= unique.length) {
        applyProceduralHoneycombBg();
        return;
      }
      const fn = unique[idx];
      const img = new Image();
      img.onload = () => {
        resetProc();
        if (typeof selectBG === 'function') selectBG(fn);
        if (bgEl && !bgEl.src.endsWith('/' + fn)) bgEl.src = `./assets/bg/${fn}`;
        localStorage.setItem('selectedBg', fn);
      };
      img.onerror = () => tryNext(idx + 1);
      img.src = `./assets/bg/${fn}`;
    };
    tryNext(0);
  }

  async function handleCharacter(viewer, folder) {
    if (typeof window.stopAllVoiceAudio === 'function') window.stopAllVoiceAudio();
    applySkinBackground(folder);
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
      { val: 'fav', lbl: '\u2605 FAVORITES' }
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
    if (spinePlayer && spinePlayer.spines && spinePlayer.spines.length > 0) {
      const low = String(motionGroup || '').toLowerCase();
      for (const item of spinePlayer.spines) {
        const sd = item.spine && item.spine.spineData;
        if (!sd || !Array.isArray(sd.animations)) continue;
        const names = sd.animations.map(a => a.name);
        const candidates = isOath ? [low + '_ex', low] : [low];
        if (low === 'get') candidates.push('unlock');
        if (low === 'touch_special' || low === 'special') candidates.push('touch2', 'special', 'touch');
        if (low === 'touch_head' || low === 'head' || low === 'touch_body' || low.startsWith('main_')) candidates.push('touch');
        const dragCfg = spinePlayer.skinMeta && spinePlayer.skinMeta.interaction && spinePlayer.skinMeta.interaction.drag_data && spinePlayer.skinMeta.interaction.drag_data.config_client;
        if (Array.isArray(dragCfg) && dragCfg.length > 0 && low !== 'idle' && low !== 'normal') {
          candidates.push(String(dragCfg[0]).toLowerCase());
        }
        const hit = names.find(n => candidates.includes(n.toLowerCase()));
        if (hit) {
          item.spine.state.setAnimation(0, hit, false);
          if (item.startAnim && item.startAnim !== hit) {
            item.spine.state.addAnimation(0, item.startAnim, true, 0);
          }
        }
      }
      const fid = spinePlayer.resolveFaceForEvent(motionGroup, isOath);
      if (fid !== null) {
        sharedFaceId = fid;
        spinePlayer.setFace(fid);
        renderAioAnimationsPanel('spine', fid);
      }
    }
    if (staticFacePlayer && staticFacePlayer.data) {
      const fid = staticFacePlayer.resolveFaceForEvent(motionGroup, isOath);
      if (fid !== null) {
        sharedFaceId = fid;
        staticFacePlayer.setFace(fid);
        renderAioAnimationsPanel('static', fid);
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    initFilterBar();
    const alphaBar = document.getElementById('alphaFilterBar');
    if (alphaBar) alphaBar.addEventListener('click', () => setTimeout(applyCardFilter, 10));
  });

    function getExtraHitboxes() { return (spinePlayer && spinePlayer.getHitboxes) ? spinePlayer.getHitboxes() : []; }
  function hitTestExtra(x, y) { return (spinePlayer && spinePlayer.hitTest) ? spinePlayer.hitTest(x, y) : null; }
  function hasActiveExtra() {
    const st = document.getElementById('staticArtworkOverlay');
    return Boolean(spinePlayer || staticFacePlayer || (st && st.style.display !== 'none'));
  }

  function updateExtraTransform() {
    if (spinePlayer) spinePlayer.fitToScreen();
    if (staticFacePlayer) staticFacePlayer.fitToScreen();
    fitStaticArtwork();
  }

  global.AllInOneBridge = { getBadge, renderInMode, handleCharacter, getSkinMeta, hideExtraRenderers, applyCardFilter, triggerSpineMotion, hasActiveExtra, updateExtraTransform, getExtraHitboxes, hitTestExtra };
})(window);

