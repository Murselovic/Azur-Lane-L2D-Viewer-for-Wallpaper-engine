const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const DockCatalog = require('../js/dock-catalog.js');

const catalog = [
    { shipId: '1', skinId: '101', displayName: 'Ship A - Default', folder: 'a' },
    { shipId: '1', skinId: '102', displayName: 'Ship A - Summer', folder: 'a2' },
    { shipId: '2', skinId: '201', displayName: 'Ship B', folder: 'b' },
    { shipId: '', skinId: '301', displayName: 'Invalid', folder: 'bad' },
];

test('groups skins by ship and filters missing identifiers', () => {
    const groups = DockCatalog.groupByShip(catalog);
    assert.equal(groups.size, 2);
    assert.deepEqual(DockCatalog.skinsForShip(catalog, '1').map(x => x.folder), ['a', 'a2']);
});

test('portrait and selected-skin preferences persist independently', () => {
    const values = new Map();
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    DockCatalog.setPreference(storage, 'dockPortrait_1', 'a2');
    DockCatalog.setPreference(storage, 'selectedSkin_1', 'a');
    assert.equal(DockCatalog.getPreference(storage, 'dockPortrait_1', 'a', ['a', 'a2']), 'a2');
    assert.equal(DockCatalog.getPreference(storage, 'selectedSkin_1', 'a2', ['a', 'a2']), 'a');
    assert.equal(DockCatalog.getPreference(storage, 'selectedSkin_1', 'a2', ['a2']), 'a2');
});

test('portrait fallbacks include all supported local formats', () => {
    assert.deepEqual(DockCatalog.portraitCandidates('ship'), [
        'assets/ship/icon.png', 'assets/ship/icon.webp',
        'assets/ship/icon.jpg', 'assets/ship/icon.jpeg',
    ]);
});

test('legacy ship-page modal hides every other ship', () => {
    const document = {
        getElementById: () => null,
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document,
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const wraps = catalog.map(item => ({
        item,
        style: {},
        querySelector: () => ({ value: item.folder }),
    }));
    Object.assign(viewer, {
        currentCharFolder: 'a',
        dockCatalog: catalog,
        selectCharacter: { querySelectorAll: () => wraps },
    });
    viewer.filterCharacterListForCurrentShip();
    assert.deepEqual(wraps.map(item => item.style.display), ['flex', 'flex', 'none', 'none']);
});


test('unified skin default preference overrides base and remains per ship', () => {
    const values = new Map([['viewerDefaultSkin_1', '102']]);
    const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const context = { window: { addEventListener() {}, DockCatalog }, localStorage, PIXI: { utils: {} } };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockCatalog = [
        { shipId: '1', skinId: '101', displayName: 'Ship - Base', folder: 'base' },
        { shipId: '1', skinId: '102', displayName: 'Ship - Installed', folder: 'installed' },
        { shipId: '2', skinId: '201', displayName: 'Other - Base', folder: 'other' },
    ];
    viewer.staticSkinCatalog = [{ shipId: '1', skins: [
        { skinId: '101', name: 'JP Base', isDefault: true, imageAvailable: true, voices: [] },
        { skinId: '103', name: 'JP Static', imageAvailable: true, voices: [] },
    ] }];
    const rows = viewer.unifiedSkinsForShip('1');
    assert.deepEqual(Array.from(rows, x => [x.skinId, x.mode, x.displayName]), [
        ['101', 'live2d', 'JP Base'], ['103', 'static', 'JP Static'], ['102', 'live2d', 'Ship - Installed'],
    ]);
    const selected = [];
    viewer.selectUnifiedSkin = (_shipId, skinId) => selected.push(skinId);
    viewer.openDockShip('1');
    viewer.openDockShip('2');
    assert.deepEqual(selected, ['102', '201']);
    assert.equal(values.get('viewerDefaultSkin_1'), '102');
});

test('default skin selects its matching Dock icon and falls back without changing legacy settings', () => {
    const values = new Map([
        ['viewerDefaultSkin_1', '11'],
        ['dockPortrait_1', 'other'],
        ['viewerDefaultSkin_2', 'stale-id'],
        ['dockPortrait_2', 'legacy-two'],
    ]);
    const localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const context = { window: { addEventListener() {}, DockCatalog }, localStorage, PIXI: { utils: {} } };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockCatalog = [
        { shipId: '1', skinId: '11', displayName: 'Ship - Installed', folder: 'installed' },
        { shipId: '1', skinId: '13', displayName: 'Ship - Other L2D', folder: 'other' },
    ];
    viewer.staticSkinCatalog = [{ shipId: '1', skins: [
        { skinId: '11', name: 'Installed', isDefault: true, dockPortraitPath: 'assets/static-skins/dock-icons/base.png', dockPortraitAvailable: true, voices: [] },
        { skinId: '12', name: 'Ordinary', dockPortraitPath: 'assets/static-skins/dock-icons/ordinary.png', dockPortraitAvailable: false, voices: [] },
        { skinId: '13', name: 'L2D', dockPortraitPath: 'assets/static-skins/dock-icons/l2d.png', dockPortraitAvailable: true, voices: [] },
    ] }];
    viewer.fullDockNames = { '1': 'JP Ship', '2': 'JP Other' };
    let resolution = viewer.dockPortraitResolution('1', viewer.dockCatalog, null);
    assert.equal(resolution.paths[0], 'assets/static-skins/dock-icons/base.png');
    values.set('viewerDefaultSkin_1', '12');
    resolution = viewer.dockPortraitResolution('1', viewer.dockCatalog, null);
    assert.equal(resolution.skinId, '12');
    assert.deepEqual(Array.from(resolution.paths), [
        'assets/other/icon.png', 'assets/other/icon.webp', 'assets/other/icon.jpg', 'assets/other/icon.jpeg',
    ]);
    values.set('viewerDefaultSkin_1', '13');
    resolution = viewer.dockPortraitResolution('1', viewer.dockCatalog, null);
    assert.equal(resolution.skinId, '13');
    assert.equal(resolution.paths[0], 'assets/static-skins/dock-icons/l2d.png');
    values.delete('viewerDefaultSkin_1');
    resolution = viewer.dockPortraitResolution('1', viewer.dockCatalog, null);
    assert.equal(resolution.skinId, null);
    assert.equal(resolution.paths[0], 'assets/other/icon.png');
    values.set('viewerDefaultSkin_1', '11');
    resolution = viewer.dockPortraitResolution('1', viewer.dockCatalog, null);
    assert.equal(resolution.paths[0], 'assets/static-skins/dock-icons/base.png');
    values.set('viewerDefaultSkin_2', 'stale-id');
    resolution = viewer.dockPortraitResolution('2', [], 'assets/dock-full/2.png');
    assert.equal(resolution.skinId, null);
    assert.deepEqual(Array.from(resolution.paths), ['assets/dock-full/2.png']);
    assert.equal(values.get('dockPortrait_1'), 'other');
    assert.equal(values.get('dockPortrait_2'), 'legacy-two');
    assert.equal(values.get('viewerDefaultSkin_1'), '11');
    assert.equal(values.get('viewerDefaultSkin_2'), 'stale-id');
});

test('static default-skin icon is applied to its Dock card while other ships use old portraits', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add() {} }; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
    }
    const grid = new Element('div');
    const values = new Map([['viewerDefaultSkin_2', '21']]);
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? new Element('p') : null, createElement: tag => new Element(tag) },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        PIXI: { utils: {} },
        fetch: async url => ({ ok: true, json: async () => url.includes('dock-catalog-full') ? [
            { shipId: '2', displayName: 'Other Ship', portraitPath: 'assets/dock-full/2.png' },
            { shipId: '3', displayName: 'Untouched Ship', portraitPath: 'assets/dock-full/3.png' },
        ] : url.includes('static-skin-catalog') ? { ships: [{ shipId: '2', skins: [
            { skinId: '21', name: '普通', dockPortraitPath: 'assets/static-skins/dock-icons/painting.png', dockPortraitAvailable: true, voices: [] },
        ] }] } : [] }),
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockCatalog = [];
    await viewer.buildDockCatalog();
    assert.equal(grid.children[0].children[0].children.find(item => item.className === 'dock-card-portrait').src, './assets/static-skins/dock-icons/painting.png');
    assert.equal(grid.children[1].children[0].children.find(item => item.className === 'dock-card-portrait').src, './assets/dock-full/3.png');
});

test('static scene cleanup preserves shared Cubism textures and is idempotent', () => {
    const calls = [];
    const model = { destroy: options => calls.push(['destroy', options]) };
    const viewer = Object.create({});
    const context = {
        window: { addEventListener() {}, DockCatalog }, PIXI: { utils: {} },
        document: { getElementById: () => null, querySelector: () => ({ style: {} }) },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const target = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(target, {
        app: { ticker: { remove: () => calls.push(['ticker']) }, stage: { removeChild: () => calls.push(['remove']) } },
        _nagamiTicker: () => {}, nagamiController: { destroy: () => calls.push(['controller']) }, model,
    });
    target.clearModelForStaticView();
    target.clearModelForStaticView();
    assert.equal(target.model, null);
    assert.equal(calls.filter(([name]) => name === 'destroy').length, 1);
    const destroyOptions = calls.find(([name]) => name === 'destroy')[1];
    assert.equal(destroyOptions.children, true);
    assert.equal(destroyOptions.texture, false);
    assert.equal(destroyOptions.baseTexture, false);
    assert.match(source, /this\.model\.destroy\(\{ children: true, texture: false, baseTexture: false \}\)/);
    assert.match(source, /model\.destroy\(\{ children: true, texture: false, baseTexture: false \}\)/);
});

test('unified skin list labels installed Live2D and stores a ship-specific default', () => {
    class Element {
        constructor() { this.children = []; this.attributes = {}; this.dataset = {}; }
        replaceChildren(...items) { this.children = items; }
        appendChild(item) { this.children.push(item); }
        append(...items) { this.children.push(...items); }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, fn) { this[name] = fn; }
    }
    const list = new Element();
    const notice = new Element();
    const values = new Map();
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const context = {
        window: { addEventListener() {}, DockCatalog }, localStorage: storage, PIXI: { utils: {} },
        document: { getElementById: id => id === 'viewerSkinList' ? list : id === 'viewerSkinNotice' ? notice : null, createElement: () => new Element() },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockCatalog = [{ shipId: '1', skinId: '102', displayName: 'Laffey - Installed', folder: 'laffey_default' }];
    viewer.staticSkinCatalog = [{ shipId: '1', skins: [
        { skinId: '101', name: '通常', imageAvailable: true, isDefault: true, voices: [] },
        { skinId: '102', name: 'Live2D', imageAvailable: true, voices: [] },
    ] }];
    viewer.currentUnifiedSkinId = '101';
    viewer.populateShipSkinSelect('1');
    assert.equal(list.children.length, 2);
    assert.equal(list.children[0].children[0].textContent, '通常');
    assert.equal(list.children[1].children[0].children[0].textContent, ' Live2D');
    list.children[0].children[1].click();
    assert.equal(values.get('viewerDefaultSkin_1'), '101');
});

test('skin rail restores collapse state, toggles with a keyboard-accessible handle and scrolls selection', () => {
    const values = new Map([['viewerSkinRailCollapsed', 'true']]);
    const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const rail = {
        classList: { toggle(name, enabled) { rail.collapsed = enabled; } },
        addEventListener() {},
        querySelector() { return { scrollIntoView: ({ block }) => { rail.scrolled = block; } }; },
    };
    const content = { hidden: false };
    const toggle = {
        attributes: {}, listeners: {}, setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); },
        click() { for (const listener of this.listeners.click || []) listener(); }, focus() {},
    };
    const context = {
        window: { addEventListener() {}, DockCatalog, matchMedia: () => ({ matches: true, addEventListener() {} }) },
        localStorage: storage, PIXI: { utils: {} },
        document: { getElementById: id => ({ skinRail: rail, skinRailToggle: toggle, skinRailContent: content }[id] || null) },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.initSkinRail();
    viewer.initSkinRail();
    assert.equal(rail.collapsed, true);
    assert.equal(content.hidden, true);
    assert.equal(toggle.attributes['aria-expanded'], 'false');
    toggle.click();
    assert.equal(rail.collapsed, false);
    assert.equal(content.hidden, false);
    assert.equal(rail.scrolled, 'nearest');
    assert.equal(values.get('viewerSkinRailCollapsed'), 'false');
    toggle.click();
    assert.equal(values.get('viewerSkinRailCollapsed'), 'true');
});

test('static JP quotes merge base actions once and use confirmed ownership only', () => {
    const context = { window: { addEventListener() {}, DockCatalog }, PIXI: { utils: {} } };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const ship = { skins: [{ skinId: '10', isDefault: true, voices: [
        { key: 'main_1', cue: 'base/main_1', text: 'base' },
        { key: 'main_2', cue: 'base/main_2', text: 'base 2' },
    ] }] };
    ship.skins.push({ skinId: '11', voices: [
        { key: 'main_1', cue: 'base/main_1_2', text: 'specific' },
        { key: 'main_2', cue: 'base/main_2', text: 'inherited', own: false },
        { key: 'main_3', cue: 'base/main_3', text: 'unconfirmed' },
        { key: 'main_4', cue: 'base/main_4', text: 'explicit', own: true },
    ] });
    const lines = Array.from(viewer.staticQuotes(ship, ship.skins[1]));
    assert.deepEqual(Array.from(lines, line => [line.key, line.text, line.specific]), [
        ['main_1', 'specific', true], ['main_2', 'inherited', false],
        ['main_3', 'unconfirmed', false], ['main_4', 'explicit', true],
    ]);
});

test('static skin list and quote controls use compact, independent layouts', () => {
    const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
    assert.match(html, /#skinRail\s*\{[^}]*right:\s*var\(--sidebar\)/s);
    assert.match(html, /\.viewer-skin-list\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(html, /overscroll-behavior:\s*contain/);
    assert.match(html, /grid-template-columns:\s*repeat\(2,\s*1fr\)/);
    assert.match(html, /\.quote-card\.skin-specific\s*\{[^}]*border-left-color:\s*#eab308/s);
});

test('skin transitions stop audio, and returning to Dock invalidates pending model loads', () => {
    const events = [];
    const bodyClasses = new Set(['static-viewer-mode']);
    const classes = { add: value => bodyClasses.add(value), remove: value => bodyClasses.delete(value) };
    const elements = {
        staticViewerPainting: { hidden: false }, staticViewerNotice: { hidden: false },
        viewerModelSettings: { hidden: false },
        dockView: { hidden: false }, dockBackBtn: { hidden: true }, shipRarityBadge: { hidden: false },
    };
    const context = {
        window: { addEventListener() {}, DockCatalog }, PIXI: { utils: {} },
        document: {
            body: { classList: classes }, getElementById: id => elements[id] || null,
            querySelector: selector => selector === '.Canvas' ? { style: {} } : null,
        },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(viewer, {
        stopCurrentAudio() { events.push('stop audio'); }, clearQuotePlayback() { events.push('clear quotes'); },
        clearModelForStaticView() { events.push('clear model'); }, buildDockCatalog() { events.push('show dock'); },
        dockCatalog: [{ shipId: '1', skinId: '101', displayName: 'Ship - L2D', folder: 'l2d' }],
        staticSkinCatalog: [{ shipId: '1', skins: [
            { skinId: '100', name: '普通', imageAvailable: true, voices: [] },
            { skinId: '101', name: 'L2D', imageAvailable: true, voices: [] },
        ] }],
    });
    viewer.loadStaticShipSkin = (_id, skin) => { viewer.currentStaticSkin = skin; viewer.stopCurrentAudio(); };
    viewer.loadCharacter = folder => { viewer.currentStaticSkin = null; viewer.stopCurrentAudio(); events.push('load ' + folder); };
    viewer.selectUnifiedSkin('1', '100');
    viewer.selectUnifiedSkin('1', '101');
    const pendingLoad = viewer.modelLoadSession = {};
    viewer.showDock();
    assert.equal(viewer.currentStaticSkin, null);
    assert.notEqual(viewer.modelLoadSession, pendingLoad);
    assert.equal(elements.staticViewerPainting.hidden, true);
    assert.equal(elements.staticViewerNotice.hidden, true);
    assert.equal(elements.dockView.hidden, false);
    assert.equal(bodyClasses.has('static-viewer-mode'), false);
    assert.equal(events.filter(event => event === 'stop audio').length, 3);
    assert.ok(events.includes('clear model'));
});

test('unprepared ship fallback clears prior ship voice and model state', () => {
    const classes = { add() {}, remove() {} };
    const elements = { staticViewerPainting: { hidden: true, dataset: {}, removeAttribute(name) { delete this[name]; } }, staticViewerNotice: { hidden: true } };
    const context = {
        window: { addEventListener() {}, DockCatalog }, PIXI: { utils: {} },
        document: { body: { classList: classes }, getElementById: id => elements[id] || null, querySelector: () => ({ style: {} }) },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(viewer, {
        fullDockCatalog: [{ shipId: '2', portraitPath: 'assets/dock-full/2.png', displayName: 'Ship 2' }],
        fullDockNames: { '2': '艦船二' }, currentCharFolder: 'old-model', currentSubtitles: { main_1: 'stale' },
        voiceIndex: { main_1: 'stale-cue' }, localVoiceMode: true, localVoiceMetadata: { cues: [] },
        currentStates: { stale: true }, paramOverrides: { stale: 1 }, currentAudio: {}, currentUnifiedSkinId: 'old-skin',
        stopStaticViewerPlayback() {}, clearModelForStaticView() {}, populateShipSkinSelect() {}, buildQuotesGrid() {},
        updateStaticViewerTitle() {}, hideDock() {},
    });
    viewer.loadDockPortraitFallback('2');
    assert.equal(viewer.currentCharFolder, null);
    assert.deepEqual(Object.keys(viewer.currentSubtitles), []);
    assert.deepEqual(Object.keys(viewer.voiceIndex), []);
    assert.equal(viewer.localVoiceMode, false);
    assert.equal(viewer.localVoiceMetadata, null);
    assert.equal(viewer.currentStates, null);
    assert.deepEqual(Object.keys(viewer.paramOverrides), []);
    assert.equal(viewer.currentUnifiedSkinId, '');
    assert.equal(viewer.voiceSession, viewer.modelLoadSession);
    assert.equal(elements.staticViewerPainting.src, './assets/dock-full/2.png');
    assert.equal(elements.staticViewerNotice.hidden, false);
});


test('Dock cards have no nested skin action and open the unified main viewer', async () => {
    class Element {
        constructor(tag) {
            this.tagName = tag;
            this.children = [];
            this.listeners = {};
            this.dataset = {};
            this.style = {};
        }
        append(...items) { this.children.push(...items); }
        appendChild(item) { this.children.push(item); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this, name); }
        classListAdd(name) { this.className += ' ' + name; }
        remove() {
            if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
            this.removed = true;
        }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const values = new Map([['selectedSkin_1', 'a2'], ['viewerDefaultSkin_1', '102']]);
    const localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: {
            getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? summary : null,
            createElement: tag => new Element(tag),
        },
        localStorage,
        fetch: async url => ({ ok: true, json: async () => url.includes('dock-catalog-full') ? [] : catalog }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], hideDock() { calls.push('hide'); }, openDockShip(id) { calls.push('viewer:' + id); } });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 2);
    const shipA = grid.children.find(card => card.children[0].children.at(-1).textContent === 'Ship A');
    assert.equal(shipA.children.length, 1);
    assert.equal(shipA.children[0].children.at(-1).className, 'dock-card-name');
    const portrait = shipA.children[0].children[0];
    assert.equal(portrait.src, './assets/a2/icon.png');
    for (let i = 0; i < 8; i += 1) portrait.onerror();
    assert.equal(portrait.alt, 'Portrait unavailable');
    assert.equal(shipA.children[0].dataset.portraitUnavailable, 'true');
    shipA.listeners.click();
    assert.deepEqual(calls, ['viewer:1', 'hide']);
});

test('static full-catalog cards open the unified viewer without a second button', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add: name => { this.className += ' ' + name; } }; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const controls = { querySelectorAll: () => [] };
    const values = new Map();
    const installed = [{ shipId: '1', skinId: '11', displayName: 'Ship - Skin', folder: 'ship' }];
    const full = [
        { shipId: '1', modelAvailable: true, displayName: 'Stale installed flag', portraitPath: 'assets/dock-full/portraits/1.png' },
        { shipId: '2', modelAvailable: false, displayName: '静的な艦', portraitPath: 'assets/dock-full/portraits/2.png' },
        { shipId: '3', modelAvailable: true, displayName: 'Stale static row', portraitPath: 'assets/dock-full/portraits/3.png' },
    ];
    const context = {
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
        document: {
            getElementById: id => ({ dockGrid: grid, dockSummary: summary, dockView: { dataset: {} }, dockDensityControls: controls }[id] || null),
            createElement: tag => new Element(tag),
        },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async url => ({ ok: true, json: async () => url.includes('static-skin-catalog') ? { ships: [{ shipId: '1', name: '既存艦', skins: [] }, { shipId: '2', name: '静的な艦', skins: [{ skinId: '20', name: '通常', imagePath: 'assets/static.png', voices: [{ key: 'main_1', text: '声', audioPath: 'assets/voice.ogg' }] }] }] } : url.includes('dock-catalog-full') ? full : url.includes('dock-catalog') ? installed : url.includes('dock-full-names') ? { '2': '静的な艦' } : url.includes('dock-full-decorations') ? { '2': { background: 'assets/bg.png', frame: 'assets/frame.png', classIcon: 'assets/class.png', factionIcon: 'assets/faction.png', rarity: 'assets/rarity.png' }, '3': { frame: 'assets/frame3.png' } } : {} }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], hideDock() { calls.push('hide'); }, openDockShip(id) { calls.push('viewer:' + id); } });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 3);
    const liveCard = grid.children[0];
    assert.equal(liveCard.children[0].children.some(child => child.className === 'dock-card-skins'), false);
    liveCard.listeners.keydown({ target: liveCard, key: 'Enter', preventDefault() {} });
    assert.deepEqual(calls, ['viewer:1', 'hide']);
    calls.length = 0;
    const staticCard = grid.children[1];
    assert.equal(staticCard.role, 'button');
    assert.equal(staticCard.className, 'dock-card dock-card-static dock-card-decorated');
    assert.equal(staticCard.children[0].children[0].loading, 'lazy');
    assert.equal(staticCard.children[0].children.some(child => child.className === 'dock-card-skins'), false);
    assert.equal(staticCard.children[0].children.find(child => child.className === 'dock-card-name').textContent, '静的な艦');
    assert.equal(staticCard.children[0].children.some(child => child.className === 'dock-card-model-status'), false);
    assert.equal(staticCard.children[0].children.some(child => child.className === 'dock-layer-rarity'), false);
    assert.equal(grid.children[2].className, 'dock-card dock-card-static dock-card-decorated');
    staticCard.listeners.click();
    assert.deepEqual(calls, ['viewer:2', 'hide']);
    assert.equal(summary.textContent, '3 JP ships · 1 local Live2D skins');
});

test('full JP Dock renders when installed Live2D catalog is empty', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add(name) { this.owner.className += ' ' + name; } }; this.classList.owner = this; }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        append(...items) { items.forEach(item => this.appendChild(item)); }
        replaceChildren(...items) { this.children = items; }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    const values = new Map();
    const context = {
        window: { addEventListener() {} },
        window: { addEventListener() {}, DockCatalog, location: { search: '' } },
        document: { getElementById: id => ({ dockGrid: grid, dockSummary: summary, dockView: { dataset: {} }, dockDensityControls: { querySelectorAll: () => [] } }[id] || null), createElement: tag => new Element(tag) },
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        fetch: async url => ({ ok: true, json: async () => url.includes('dock-catalog-full') ? [{ shipId: '9', displayName: '静的艦', modelAvailable: true, portraitPath: 'assets/static.png' }] : url.includes('dock-catalog') ? [] : {} }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, { dockCatalog: [], loadCharacter: folder => calls.push(folder) });
    await viewer.buildDockCatalog();
    assert.equal(grid.children.length, 1);
    assert.equal(grid.children[0].className, 'dock-card dock-card-static');
    assert.equal(calls.length, 0);
    assert.equal(summary.textContent, '1 JP ships · 0 local Live2D skins');
});

test('static JP lines use compact buttons, the existing audio player and subtitles', async () => {
    class Element {
        constructor() { this.children = []; this.dataset = {}; this.listeners = {}; this.classList = { add() {}, remove() {} }; this.style = {}; }
        append(...items) { this.children.push(...items); }
        appendChild(item) { this.children.push(item); }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        querySelector() { return { style: {} }; }
    }
    const grid = new Element();
    const headings = new Map([['.quotes-header .sec-title', new Element()], ['.quotes-legend', new Element()], ['.local-voice-heading', new Element()]]);
    const subtitleText = { textContent: '' };
    const subtitle = { style: {}, querySelector: () => subtitleText };
    const context = {
        window: { addEventListener() {}, NapoliVoiceMap: {} },
        document: {
            getElementById: id => id === 'quotesGrid' ? grid : id === 'localVoiceGrid' ? new Element() : id === 'showSubtitlesCheckbox' ? { checked: true } : id === 'l2d-subtitle' ? subtitle : null,
            createElement: () => new Element(), querySelector: selector => headings.get(selector), querySelectorAll: () => [],
            body: { appendChild() {} },
        },
        fetch: async () => ({ ok: true, headers: { get: () => '12' } }),
        Audio: class { constructor(src) { this.src = src; this.events = {}; this.volume = 0; this.currentTime = 0; this.duration = 2; this.addEventListener = (name, fn) => { this.events[name] = fn; }; this.play = () => Promise.resolve(); this.pause = () => {}; } },
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    Object.assign(viewer, { currentStaticSkin: { voices: [{ key: 'main_1', text: '日本語の台詞', audioPath: 'assets/static-skins/audio/cue.ogg', available: true, specific: true }] }, voiceVolume: 0.65 });
    await viewer.buildQuotesGrid();
    assert.equal(grid.children.length, 1);
    assert.equal(grid.children[0].className, 'quote-card skin-specific');
    assert.equal(grid.children[0].children[0].textContent, 'Main screen 1');
    grid.children[0].listeners.click();
    assert.equal(viewer.currentAudio.src, './assets/static-skins/audio/cue.ogg');
    assert.equal(viewer.currentAudio.volume, 0.65);
    viewer.currentAudio.events.playing();
    assert.equal(subtitleText.textContent, '日本語の台詞');
    viewer.stopCurrentAudio();
    assert.equal(subtitleText.textContent, '');
});


test('Dock density defaults to Compact and persists the selected mode', async () => {
    const dockView = { dataset: {} };
    const buttons = ['large', 'medium', 'compact'].map(density => ({
        dataset: { dockDensity: density },
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
    }));
    const controls = { querySelectorAll: () => buttons };
    const grid = { replaceChildren() {} };
    const values = new Map();
    const localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
    };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => ({ dockView, dockDensityControls: controls, dockGrid: grid }[id] || null) },
        localStorage,
        fetch: async () => ({ ok: true, json: async () => [] }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    await viewer.buildDockCatalog();
    assert.equal(dockView.dataset.density, 'compact');
    assert.equal(values.get('dockDensity'), 'compact');
    assert.equal(buttons[2].attributes['aria-pressed'], 'true');
    buttons[1].onclick();
    assert.equal(dockView.dataset.density, 'medium');
    assert.equal(values.get('dockDensity'), 'medium');
    assert.equal(buttons[1].attributes['aria-pressed'], 'true');
    await viewer.buildDockCatalog();
    assert.equal(dockView.dataset.density, 'medium');
    assert.equal(viewer.setDockDensity('unknown'), 'compact');
});

test('Dock CSS caps target columns and keeps narrow viewports adaptive', () => {
    const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
    const gridRule = html.match(/\.dock-grid\s*\{([^}]*)\}/);
    assert.ok(gridRule, 'Dock grid CSS rule exists');
    assert.match(gridRule[1], /repeat\(auto-fit,/);
    assert.match(gridRule[1], /max-width:\s*var\(--dock-grid-max/);
    assert.match(html, /\.dock-card\s*\{[^}]*container-type:\s*inline-size/);
    assert.match(html, /font-size:\s*clamp\(10px,\s*7cqw,\s*15px\)/);
    const densityValues = {};
    for (const density of ['large', 'medium', 'compact']) {
        const rule = html.match(new RegExp(`#dockView\\[data-density="${density}"\\]\\s*\\{([^}]*)\\}`));
        assert.ok(rule, `${density} CSS density rule exists`);
        const minimum = rule[1].match(/--dock-card-min:\s*(\d+)px/);
        const maximum = rule[1].match(/--dock-grid-max:\s*(\d+)px/);
        assert.ok(minimum && maximum, `${density} defines card and grid widths`);
        densityValues[density] = { minimum: Number(minimum[1]), maximum: Number(maximum[1]) };
    }
    const gapAt = width => Math.max(6, Math.min(width * 0.0035, 10));
    const columnsAt = (width, density, viewportWidth) => {
        const gap = gapAt(viewportWidth);
        return Math.floor((width + gap) / (density.minimum + gap));
    };
    for (const [density, columns] of [['large', 6], ['medium', 8], ['compact', 10]]) {
        assert.equal(columnsAt(densityValues[density].maximum, densityValues[density], 2560), columns);
    }
    assert.ok(columnsAt(densityValues.compact.maximum, densityValues.compact, 2560) <= 10, 'Compact cannot exceed ten columns at the target viewport');
    assert.equal(columnsAt(1366 - 20, densityValues.compact, 1366), 8, 'Compact reduces to eight columns at a 1366px viewport');
    assert.ok(densityValues.compact.maximum < 2560, 'Compact grid remains centered within a bounded width');
});

test('confirmed Dock decoration map is limited to Napoli and Golden Hind', () => {
    const napoli = DockCatalog.decorationForShip('69902');
    const hind = DockCatalog.decorationForShip('960003');
    assert.equal(napoli.frame, 'assets/dock-ui/69902/shipframe.png');
    assert.equal(hind.factionIcon, 'assets/dock-ui/960003/faction.png');
    assert.equal(DockCatalog.decorationForShip('10117'), null);
});

test('generated decoration metadata is accepted for any ship ID', () => {
    const decoration = DockCatalog.decorationForShip('101', {
        '101': { shipbg: 'assets/dock-ui/shared/bg.png', shipframe: 'assets/dock-ui/shared/frame.png', rarity: 'assets/dock-ui/shared/rarity.png', class: 'assets/dock-ui/shared/class.png', faction: 'assets/dock-ui/shared/faction.png' },
    });
    assert.deepEqual(decoration, {
        background: 'assets/dock-ui/shared/bg.png', frame: 'assets/dock-ui/shared/frame.png', rarity: 'assets/dock-ui/shared/rarity.png',
        classIcon: 'assets/dock-ui/shared/class.png', factionIcon: 'assets/dock-ui/shared/faction.png',
    });
});

test('missing local decoration files are optional', () => {
    const decoration = DockCatalog.decorationForShip('69902');
    assert.match(decoration.background, /^assets\/dock-ui\/69902\//);
});

test('decorated card layers stay inside the card and missing layers are removed', async () => {
    class Element {
        constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.style = {}; this.classList = { add: name => { this.decorated = name; } }; }
        append(...items) { items.forEach(item => { item.parentNode = this; this.children.push(item); }); }
        appendChild(item) { item.parentNode = this; this.children.push(item); }
        replaceChildren(...items) { this.children = items; items.forEach(item => { item.parentNode = this; }); }
        addEventListener(name, fn) { this.listeners[name] = fn; }
        setAttribute(name, value) { this[name] = value; }
        removeAttribute(name) { delete this[name]; }
        remove() { this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.removed = true; }
    }
    const grid = new Element('div');
    const summary = new Element('p');
    let fetchCount = 0;
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => id === 'dockGrid' ? grid : id === 'dockSummary' ? summary : null, createElement: tag => new Element(tag) },
        localStorage: { getItem: () => null, setItem() {} },
        fetch: async () => ({ ok: true, json: async () => {
            const request = fetchCount++;
            if (request === 0) return [
                { shipId: '69902', skinId: '1', displayName: 'Napoli - Skin', folder: 'napoli' },
                { shipId: '960003', skinId: '2', displayName: 'Golden Hind - Skin', folder: 'hind' },
                { shipId: '10117', skinId: '3', displayName: 'Plain - Skin', folder: 'plain' },
            ];
            if (request === 1) return { '69902': 'ナポリ', '960003': 'ゴールデン・ハインド' };
            return { '69902': { background: 'bg', frame: 'frame', rarity: 'rarity', classIcon: 'class', factionIcon: 'faction' }, '960003': { background: 'bg2', frame: 'frame2', rarity: 'rarity2', classIcon: 'class2', factionIcon: 'faction2' } };
        } }),
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    await viewer.buildDockCatalog();
    const decorated = grid.children[0].children[0];
    assert.deepEqual(decorated.children.map(layer => layer.className), [
        'dock-layer-background', 'dock-card-portrait', 'dock-layer-frame', 'dock-layer-class', 'dock-layer-faction',
        'dock-card-name',
    ]);
    const missing = decorated.children[0];
    missing.onerror();
    assert.equal(decorated.children.includes(missing), false);
    assert.equal(decorated.children.some(layer => layer.className === 'dock-card-portrait'), true);
    assert.equal(decorated.children.some(layer => layer.className === 'dock-layer-rarity'), false);
    assert.equal(decorated.children.at(-1).textContent, 'ナポリ');
    assert.equal(decorated.children.at(-1).className, 'dock-card-name');
    assert.equal(grid.children[2].decorated, undefined);
});

test('viewer rarity badge maps verified metadata and hides without data', () => {
    const badge = { hidden: true, textContent: '' };
    const context = {
        window: { addEventListener() {}, DockCatalog },
        document: { getElementById: id => id === 'shipRarityBadge' ? badge : null },
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + String.fromCharCode(10) + 'Object.create(Viewer.prototype)', context);
    viewer.dockShipMeta = { '1': { rarity: 6 }, '2': { rarity: 3 } };
    viewer.updateRarityBadge('1');
    assert.equal(badge.textContent, 'UR');
    assert.equal(badge.hidden, false);
    viewer.updateRarityBadge('2');
    assert.equal(badge.textContent, 'R');
    viewer.updateRarityBadge('missing');
    assert.equal(badge.textContent, '');
    assert.equal(badge.hidden, true);
});
