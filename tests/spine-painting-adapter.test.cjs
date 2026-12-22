const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function harness({ webgl = true, loadError = false, runtimeAvailable = true, loadingComplete = true, runtimeGate = null } = {}) {
    const queued = new Map();
    const cancelled = [];
    const canvasEvents = new Map();
    const windowEvents = new Map();
    const calls = [];
    let cameraUpdates = 0;
    let nextFrame = 1;
    const canvas = {
        width: 0,
        height: 0,
        style: {},
        getContext: () => webgl ? { COLOR_BUFFER_BIT: 1, viewport() {}, clearColor() {}, clear() {} } : null,
        getBoundingClientRect: () => ({ width: 1280, height: 720 }),
        addEventListener: (name, callback) => canvasEvents.set(name, callback),
        removeEventListener: name => canvasEvents.delete(name),
        remove() { this.removed = true; },
    };
    class AssetManager {
        constructor() { this.disposed = false; this.errors = loadError ? { missing: '404' } : {}; this.loadingComplete = loadingComplete; }
        loadBinary(path) { calls.push(['binary', path]); }
        loadTextureAtlas(path) { calls.push(['atlas', path]); }
        hasErrors() { return Object.keys(this.errors).length > 0; }
        getErrors() { return this.errors; }
        isLoadingComplete() { return this.loadingComplete; }
        get(path) { return path.endsWith('.atlas') ? {} : new Uint8Array([1]); }
        dispose() { this.disposed = true; calls.push(['asset-dispose']); }
    }
    class SceneRenderer {
        constructor() {
            this.context = { gl: canvas.getContext() };
            this.camera = { position: {}, update() { cameraUpdates += 1; } };
        }
        begin() {}
        drawSkeleton(skeleton) { calls.push(['draw', skeleton.name]); }
        end() {}
        dispose() { this.disposed = true; calls.push(['renderer-dispose']); }
    }
    class SkeletonBinary {
        constructor() { this.scale = 1; }
        readSkeletonData() { calls.push(['scale', this.scale]); return { findAnimation: name => ({ name }), bones: [] }; }
    }
    class Skeleton {
        constructor(data) { this.data = data; this.name = 'skeleton'; }
        updateWorldTransform() {}
        getBounds(offset, size) { offset.x = -20; offset.y = -50; size.x = 40; size.y = 70; }
    }
    class AnimationState {
        constructor() {}
        setAnimationWith(track, animation, loop) { calls.push(['animation', track, animation.name, loop]); }
        update() {}
        apply() {}
    }
    class AnimationStateData {}
    const window = {
        spine: runtimeAvailable ? {
            webgl: { AssetManager, SceneRenderer },
            SkeletonBinary, Skeleton, AnimationState, AnimationStateData,
            Vector2: class { constructor(x = 0, y = 0) { this.x = x; this.y = y; } },
            AtlasAttachmentLoader: class {},
        } : undefined,
        requestAnimationFrame(callback) { const id = nextFrame++; queued.set(id, callback); return id; },
        cancelAnimationFrame(id) { cancelled.push(id); queued.delete(id); },
        addEventListener(name, callback) { windowEvents.set(name, callback); },
        removeEventListener(name) { windowEvents.delete(name); },
        fetch: () => runtimeGate
            ? new Promise((resolve, reject) => { runtimeGate.resolve = resolve; runtimeGate.reject = reject; })
            : Promise.resolve({ ok: false, text: async () => '' }),
        document: { createElement: () => ({}), head: { appendChild() {} } },
        devicePixelRatio: 1,
    };
    const context = { window, globalThis: window, performance: { now: () => 1 } };
    vm.runInNewContext(fs.readFileSync(require.resolve('../js/spine-painting-adapter.js'), 'utf8'), context);
    return {
        canvas, calls, queued, cancelled, window, canvasEvents, windowEvents, adapters: window.SpinePaintingAdapter,
        get cameraUpdates() { return cameraUpdates; },
        flush() {
            const [id, callback] = queued.entries().next().value;
            queued.delete(id);
            callback(20);
            return id;
        },
    };
}

test('loads both Laffey layers in B then T order and loops normal', async () => {
    const h = harness();
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    await started;
    assert.deepEqual(h.calls.slice(0, 4), [
        ['binary', 'lafei_12B.skel.bytes'], ['atlas', 'lafei_12B.atlas'],
        ['binary', 'lafei_12T.skel.bytes'], ['atlas', 'lafei_12T.atlas'],
    ]);
    assert.deepEqual(h.calls.filter(call => call[0] === 'animation'), [
        ['animation', 0, 'normal', true], ['animation', 0, 'normal', true],
    ]);
    const scheduled = [...h.queued.keys()][0];
    adapter.dispose();
    assert.equal(h.cancelled.includes(scheduled), true);
    assert.equal(h.canvas.removed, true);
    assert.equal(adapter.renderer, null);
    assert.equal(h.windowEvents.size, 0);
});

test('loads the Golden Hind descriptor as one scaled normal-loop skeleton', async () => {
    const h = harness();
    const descriptor = {
        layers: [{ name: 'jinluhao_4' }],
        animation: 'normal',
        loop: true,
        scale: 0.01,
        camera: { fitBounds: true, zoomFactor: 0.42, invertY: true },
    };
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/jinluhao_4/', descriptor);
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    await started;
    assert.deepEqual(h.calls.slice(0, 2), [
        ['binary', 'jinluhao_4.skel.bytes'], ['atlas', 'jinluhao_4.atlas'],
    ]);
    assert.deepEqual(h.calls.filter(call => call[0] === 'scale'), [['scale', 0.01]]);
    assert.deepEqual(h.calls.filter(call => call[0] === 'animation'), [
        ['animation', 0, 'normal', true],
    ]);
    assert.equal(adapter.renderer.camera.position.x, 0);
    assert.equal(adapter.renderer.camera.position.y, 15);
    assert.ok(adapter.renderer.camera.zoom < 0.1);
    adapter.dispose();
});

test('settles cancellation before the first resource polling frame', async () => {
    const h = harness();
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    await Promise.resolve();
    adapter.dispose();
    await assert.rejects(started, error => error.name === 'AbortError');
    adapter.dispose();
    assert.equal(h.queued.size, 0);
    assert.equal(adapter.renderer, null);
    assert.equal(adapter.canvas.removed, true);
    assert.equal(h.windowEvents.size, 0);
});

test('does not recalculate the camera on every animation frame', async () => {
    const h = harness();
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    await started;
    assert.equal(h.cameraUpdates, 1);
    h.flush();
    assert.equal(h.cameraUpdates, 1);
    adapter.dispose();
});

test('settles cancellation while atlases and skeletons are loading', async () => {
    const h = harness({ loadingComplete: false });
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    adapter.dispose();
    await assert.rejects(started, error => error.name === 'AbortError');
    assert.equal(h.queued.size, 0);
    assert.deepEqual(h.calls.filter(call => call[0].endsWith('dispose')), [
        ['asset-dispose'], ['renderer-dispose'],
    ]);
});

test('settles cancellation while the local Spine runtime is loading', async () => {
    const runtimeGate = {};
    const h = harness({ runtimeAvailable: false, runtimeGate });
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    adapter.dispose();
    await assert.rejects(started, error => error.name === 'AbortError');
    assert.equal(h.queued.size, 0);
    assert.equal(adapter.renderer, null);
    runtimeGate.resolve({ ok: false, text: async () => '' });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(h.queued.size, 0);
});

test('rejects cleanly when WebGL is unavailable', async () => {
    const h = harness({ webgl: false });
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    await assert.rejects(adapter.start(), /WebGL is unavailable/);
    adapter.dispose();
    assert.equal(h.canvas.removed, true);
});

test('rejects when the local licensed Spine runtime is missing', async () => {
    const h = harness({ runtimeAvailable: false });
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    await assert.rejects(adapter.start(), /Local Spine runtime is unavailable/);
    adapter.dispose();
    assert.equal(h.canvas.removed, true);
});

test('rejects missing local resources and releases the runtime renderer', async () => {
    const h = harness({ loadError: true });
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    await assert.rejects(started, /404/);
    assert.equal(adapter.disposed, true);
    assert.equal(h.canvas.removed, true);
    assert.equal(h.queued.size, 0);
});

test('context loss stops the active animation and reports to its owner', async () => {
    const h = harness();
    const adapter = new h.adapters(h.canvas, './assets/spine-probe/lafei_12/');
    let notified = false;
    adapter.onContextLost = () => { notified = true; };
    const started = adapter.start();
    await Promise.resolve();
    h.flush();
    await started;
    h.canvasEvents.get('webglcontextlost')({ preventDefault() {} });
    assert.equal(notified, true);
    assert.equal(adapter.disposed, true);
    assert.equal(h.queued.size, 0);
});
