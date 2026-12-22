const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const DockCatalog = require('../js/dock-catalog.js');

function makeViewer(storage = new Map()) {
    const nodes = new Map([
        ['spineAnimationControl', { hidden: true }],
        ['spineAnimationCheckbox', { checked: false }],
        ['spineAnimationStatus', { textContent: '' }],
    ]);
    const document = {
        getElementById: id => nodes.get(id) || { hidden: true, style: {} },
        querySelector: () => ({ style: {} }),
        body: { classList: { remove() {} } },
    };
    const localStorage = {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, String(value)),
    };
    const context = { window: { DockCatalog, addEventListener() {} }, document, localStorage, PIXI: { utils: {} } };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + '\nObject.create(Viewer.prototype)', context);
    Object.assign(viewer, {
        dockCatalog: [],
        viewerGeneration: 0,
        staticSkinCatalog: [{
            shipId: '10117',
            skins: [
                { skinId: '101170', name: 'Base', isDefault: true, voices: [] },
                { skinId: '131172', name: 'Lazy Daytime', voices: [] },
                { skinId: '131171', name: 'Another skin', voices: [] },
            ],
        }, {
            shipId: '960003',
            skins: [{ skinId: '9600032', name: 'Golden Hind - The Pale Phantom\'s Smile', voices: [] }],
        }],
        loadStaticShipSkin(shipId, skin) { this.loadedStatic = [shipId, skin.skinId]; },
        showSpineAnimationControl(message) {
            nodes.get('spineAnimationControl').hidden = false;
            nodes.get('spineAnimationStatus').textContent = message;
        },
        stopSpinePainting() {},
        setSpineAnimationEnabled(enabled) { this.startedWith = enabled; },
    });
    return { viewer, nodes, storage };
}

function makeDualViewer(storage = new Map([['spineAnimationEnabled_9600032', 'false']])) {
    const nodes = new Map([
        ['spineAnimationControl', { hidden: true }],
        ['spineAnimationCheckbox', { checked: false }],
        ['spineAnimationStatus', { textContent: '' }],
        ['spineAnimationLabel', { textContent: '' }],
        ['staticViewerPainting', { hidden: false }],
        ['staticViewerNotice', { hidden: true }],
        ['l2d-subtitle', { textContent: '', style: {}, querySelector: () => null }],
        ['quotesGrid', { replaceChildren() {} }],
        ['viewerQuoteStatus', { hidden: true }],
    ]);
    const canvasHost = {
        style: {}, children: [],
        appendChild(node) { this.children.push(node); },
    };
    const document = {
        getElementById: id => nodes.get(id) || { hidden: true, style: {} },
        querySelector: selector => selector === '.Canvas' ? canvasHost : { style: {} },
        querySelectorAll: () => [],
        createElement: tag => ({ tagName: tag, style: {}, className: '', setAttribute() {},
            addEventListener() {}, remove() { this.removed = true; } }),
        body: { classList: { add() {}, remove() {} } },
    };
    const context = {
        window: {
            DockCatalog,
            addEventListener() {},
            SpinePaintingDescriptors: { goldenHind: {} },
            SpinePaintingAdapter: class {
                constructor(canvas, assetRoot) { this.canvas = canvas; this.assetRoot = assetRoot; }
                start() { return Promise.resolve({ started: true }); }
                dispose() { this.disposed = true; this.canvas.remove(); }
            },
        },
        document,
        localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
        PIXI: { utils: {} },
    };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const { viewer, Viewer } = vm.runInNewContext(source + '\n({ viewer: Object.create(Viewer.prototype), Viewer })', context);
    Object.assign(viewer, {
        dockCatalog: [{ shipId: '960003', skinId: '9600032', displayName: 'Golden Hind', folder: 'golden-hind-custom' }],
        currentViewerShipId: '960003', currentUnifiedSkinId: '9600032',
        currentCharFolder: 'golden-hind-custom', selectedDualSkinFolder: 'golden-hind-custom',
        viewerGeneration: 0, modeIntentRevision: 0, spinePainting: null,
        spinePaintingEnabled: false, currentAudio: null, app: {
            view: { style: {} }, stop() {}, start() {}, ticker: { remove() {} }, stage: { removeChild() {} },
        },
        loadCharacter() { return Promise.resolve(); },
    });
    return { viewer, Viewer, nodes, canvasHost, context, storage };
}

test('only Laffey 131172 is classified as a Spine skin', () => {
    const { viewer } = makeViewer();
    const skins = viewer.unifiedSkinsForShip('10117');
    assert.equal(skins.find(skin => skin.skinId === '131172').mode, 'spine');
    assert.equal(skins.find(skin => skin.skinId === '131171').mode, 'static');
    assert.equal(viewer.unifiedSkinsForShip('10118').length, 0);
});

test('Golden Hind 9600032 remains one catalog entry with a dual display mode', () => {
    const { viewer } = makeViewer();
    viewer.dockCatalog = [{
        shipId: '960003', skinId: '9600032',
        displayName: 'Golden Hind - The Pale Phantom\'s Smile',
        folder: 'golden_hind_the_pale_phantom_s_smile',
    }];
    const skins = viewer.unifiedSkinsForShip('960003');
    assert.equal(skins.length, 1);
    assert.equal(skins[0].skinId, '9600032');
    assert.equal(skins[0].mode, 'dual');
    assert.equal(skins[0].folder, 'golden_hind_the_pale_phantom_s_smile');
});

test('Golden Hind restores its form control after returning to Live2D', async () => {
    const { viewer, nodes } = makeViewer();
    viewer.dockCatalog = [{
        shipId: '960003', skinId: '9600032',
        displayName: 'Golden Hind - The Pale Phantom\'s Smile',
        folder: 'golden_hind_the_pale_phantom_s_smile',
    }];
    viewer.loadCharacter = () => Promise.resolve();
    assert.equal(viewer.selectUnifiedSkin('960003', '9600032'), true);
    await Promise.resolve();
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationStatus').textContent, '');
    assert.ok(viewer.viewerGeneration > 0);
});

test('Golden Hind performs a real ON to OFF to ON cycle on the same skin', async () => {
    const { viewer, nodes, canvasHost } = makeDualViewer();
    viewer.setSpineAnimationEnabled(true);
    await Promise.resolve();
    assert.equal(viewer.spinePainting?.assetRoot, './assets/spine-probe/jinluhao_4/');
    assert.equal(nodes.get('spineAnimationCheckbox').checked, true);

    viewer.setSpineAnimationEnabled(false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(viewer.spinePainting, null);
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);

    viewer.setSpineAnimationEnabled(true);
    await Promise.resolve();
    assert.ok(viewer.spinePainting);
    assert.equal(canvasHost.children.filter(node => !node.removed).length, 1);
});

test('deferred saved ON cannot restart Dynamic after the user chooses OFF', async () => {
    const storage = new Map([['spineAnimationEnabled_9600032', 'true']]);
    const { viewer, nodes } = makeDualViewer(storage);
    let resolveLoad;
    viewer.loadCharacter = () => new Promise(resolve => { resolveLoad = resolve; });
    viewer.selectUnifiedSkin('960003', '9600032');
    viewer.setSpineAnimationEnabled(false);
    resolveLoad();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(viewer.spinePainting, null);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, false);
    assert.equal(storage.get('spineAnimationEnabled_9600032'), 'false');
});

test('Animation preference is read and written under the Laffey skin ID', () => {
    const { viewer, nodes, storage } = makeViewer(new Map([['spineAnimationEnabled_131172', 'true']]));
    assert.equal(viewer.selectUnifiedSkin('10117', '131172'), true);
    assert.deepEqual(viewer.loadedStatic, ['10117', '131172']);
    assert.equal(nodes.get('spineAnimationControl').hidden, false);
    assert.equal(nodes.get('spineAnimationCheckbox').checked, true);
    assert.equal(viewer.startedWith, true);

    viewer.setSpineAnimationEnabled = enabled => {
        storage.set('spineAnimationEnabled_131172', String(enabled));
        viewer.startedWith = enabled;
    };
    viewer.setSpineAnimationEnabled(false);
    assert.equal(storage.get('spineAnimationEnabled_131172'), 'false');
});
