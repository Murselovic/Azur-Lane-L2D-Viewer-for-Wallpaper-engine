(function () {
    'use strict';

    const assetRoot = '../assets/spine-probe/lafei_12/';
    const canvas = document.getElementById('spine-stage');
    const status = document.getElementById('status');
    const playToggle = document.getElementById('play-toggle');
    const showBack = document.getElementById('show-back');
    const showTop = document.getElementById('show-top');
    const layers = [];
    let renderer;
    let assetManager;
    let previousTime = 0;
    let playing = true;

    function report(message) {
        status.textContent = message;
    }

    function resize() {
        const bounds = canvas.getBoundingClientRect();
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, Math.round(bounds.width * ratio));
        const height = Math.max(1, Math.round(bounds.height * ratio));
        if (canvas.width === width && canvas.height === height) return;

        canvas.width = width;
        canvas.height = height;
        renderer.camera.viewportWidth = width;
        renderer.camera.viewportHeight = height;
        renderer.camera.zoom = Math.max(1864 / width, 1393 / height) * 1.08;
        renderer.camera.position.x = -1;
        renderer.camera.position.y = 330;
        renderer.camera.update();
    }

    function loadAssets() {
        const context = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true });
        if (!context) throw new Error('WebGL is unavailable in this browser.');

        renderer = new spine.webgl.SceneRenderer(canvas, context, true);
        assetManager = new spine.webgl.AssetManager(renderer.context, assetRoot);
        for (const layer of ['lafei_12B', 'lafei_12T']) {
            assetManager.loadBinary(layer + '.skel.bytes');
            assetManager.loadTextureAtlas(layer + '.atlas');
        }
        requestAnimationFrame(waitForAssets);
    }

    function waitForAssets() {
        if (assetManager.hasErrors()) {
            throw new Error(JSON.stringify(assetManager.getErrors()));
        }
        if (!assetManager.isLoadingComplete()) {
            requestAnimationFrame(waitForAssets);
            return;
        }

        for (const layer of ['lafei_12B', 'lafei_12T']) {
            const atlas = assetManager.get(layer + '.atlas');
            const binary = assetManager.get(layer + '.skel.bytes');
            const data = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(binary);
            const skeleton = new spine.Skeleton(data);
            const state = new spine.AnimationState(new spine.AnimationStateData(data));
            const animation = data.findAnimation('normal');
            if (!animation) throw new Error(layer + ' is missing normal animation.');
            state.setAnimationWith(0, animation, true);
            layers.push({ name: layer, skeleton, state, animation });
        }

        playToggle.disabled = false;
        report('Spine ' + layers[0].skeleton.data.version + '\n' +
            layers.map(layer => layer.name + ': ' + layer.skeleton.data.bones.length +
                ' bones, normal ' + layer.animation.duration.toFixed(2) + ' s').join('\n') +
            '\nCanvas sorting order: B -80, T -79.\nRequests are local to this viewer.');
        resize();
        previousTime = performance.now();
        requestAnimationFrame(drawFrame);
    }

    function drawFrame(now) {
        const delta = Math.min((now - previousTime) / 1000, 0.1);
        previousTime = now;
        if (playing) {
            for (const layer of layers) {
                layer.state.update(delta);
                layer.state.apply(layer.skeleton);
                layer.skeleton.updateWorldTransform();
            }
        }

        resize();
        const gl = renderer.context.gl;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        renderer.begin();
        if (showBack.checked) renderer.drawSkeleton(layers[0].skeleton, true);
        if (showTop.checked) renderer.drawSkeleton(layers[1].skeleton, true);
        renderer.end();
        requestAnimationFrame(drawFrame);
    }

    playToggle.addEventListener('click', function () {
        playing = !playing;
        playToggle.textContent = playing ? 'Pause' : 'Play';
    });
    window.addEventListener('resize', resize);
    window.addEventListener('error', function (event) {
        report('Probe error: ' + (event.message || event.error?.message || 'unknown error'));
    });

    try {
        loadAssets();
    } catch (error) {
        report('Probe failed: ' + (error.message || String(error)));
        console.error(error);
    }
}());
