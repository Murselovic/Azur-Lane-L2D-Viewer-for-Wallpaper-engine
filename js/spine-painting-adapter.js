(function (root) {
    'use strict';

    const LAFFEY_DESCRIPTOR = {
        layers: ['lafei_12B', 'lafei_12T'].map(name => ({ name })),
        animation: 'normal',
        scale: 1,
        camera: { worldWidth: 1864, worldHeight: 1393, x: -1, y: 330 }
    };
    const GOLDEN_HIND_DESCRIPTOR = {
        layers: [{ name: 'jinluhao_4' }],
        animation: 'normal',
        loop: true,
        scale: 0.01,
        camera: {
            fitBounds: true,
            zoomFactor: 0.85,
            // The sampled visible envelope is already in the runtime's world
            // coordinates. Its centre has a positive Y value, so inverting
            // this camera would move the artwork above the viewport.
            invertY: false,
            visibleBounds: { x: -12.879, y: -0.06, width: 34.275, height: 20.002 }
        }
    };
    let runtimePromise = null;

    function loadRuntime() {
        if (root.spine?.webgl?.SceneRenderer) return Promise.resolve(root.spine);
        if (!runtimePromise) {
            runtimePromise = root.fetch('./assets/spine-probe/runtime/spine-webgl-3.8.js')
                .then(response => {
                    if (!response.ok) throw new Error('Local Spine runtime is unavailable.');
                    return response.text();
                })
                .then(source => {
                    const script = root.document.createElement('script');
                    script.textContent = source;
                    root.document.head.appendChild(script);
                    script.remove();
                    if (!root.spine?.webgl?.SceneRenderer) throw new Error('Spine 3.8 runtime did not initialize.');
                    return root.spine;
                })
                .catch(error => {
                    runtimePromise = null;
                    throw error;
                });
        }
        return runtimePromise;
    }

    function createAbortError() {
        const error = new Error('Spine startup was cancelled.');
        error.name = 'AbortError';
        return error;
    }

    class SpinePaintingAdapter {
        constructor(canvas, assetRoot, descriptor = LAFFEY_DESCRIPTOR) {
            this.canvas = canvas;
            this.assetRoot = assetRoot;
            this.descriptor = descriptor || LAFFEY_DESCRIPTOR;
            this.runtime = root.spine;
            this.raf = 0;
            this.disposed = false;
            this.layers = [];
            this.assetManager = null;
            this.renderer = null;
            this.previousTime = 0;
            this.startupPromise = null;
            this.startupResolve = null;
            this.startupReject = null;
            this.startupSettled = false;
            this.lastCanvasWidth = 0;
            this.lastCanvasHeight = 0;
            this.lastDevicePixelRatio = 0;
            this.worldBounds = null;
            this.handleContextLost = event => {
                event.preventDefault();
                this.dispose();
                this.onContextLost?.();
            };
            this.handleResize = () => this.resize();
            this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
            root.addEventListener?.('resize', this.handleResize);
        }

        start() {
            if (this.startupPromise) return this.startupPromise;
            this.startupPromise = new Promise((resolve, reject) => {
                this.startupResolve = resolve;
                this.startupReject = reject;
            });
            if (this.disposed) {
                this.settleStartup(createAbortError());
                return this.startupPromise;
            }
            loadRuntime().then(runtime => {
                if (this.disposed) return;
                this.runtime = runtime;
                this.startWithRuntime();
            }).catch(error => {
                if (this.disposed) return;
                this.settleStartup(error);
                this.dispose();
            });
            return this.startupPromise;
        }

        settleStartup(error = null, value = undefined) {
            if (this.startupSettled) return;
            this.startupSettled = true;
            const resolve = this.startupResolve;
            const reject = this.startupReject;
            this.startupResolve = null;
            this.startupReject = null;
            if (error) reject?.(error);
            else resolve?.(value);
        }

        startWithRuntime() {
            if (this.disposed) {
                this.settleStartup(createAbortError());
                return;
            }
            let gl;
            try {
                gl = this.canvas.getContext('webgl', {
                    alpha: true,
                    premultipliedAlpha: true,
                    antialias: true,
                    preserveDrawingBuffer: false
                });
            } catch (_) {
                gl = null;
            }
            if (!gl) {
                const error = new Error('WebGL is unavailable.');
                this.settleStartup(error);
                this.dispose();
                return;
            }

            try {
                this.renderer = new this.runtime.webgl.SceneRenderer(this.canvas, gl, true);
                this.assetManager = new this.runtime.webgl.AssetManager(this.renderer.context, this.assetRoot);
                for (const layer of this.descriptor.layers) {
                    this.assetManager.loadBinary(layer.skeleton || layer.name + '.skel.bytes');
                    this.assetManager.loadTextureAtlas(layer.atlas || layer.name + '.atlas');
                }
            } catch (error) {
                this.settleStartup(error);
                this.dispose();
                return;
            }

            const poll = () => {
                    if (this.disposed) return;
                    if (this.assetManager.hasErrors()) {
                        const error = new Error(JSON.stringify(this.assetManager.getErrors()));
                        this.settleStartup(error);
                        this.dispose();
                        return;
                    }
                    if (!this.assetManager.isLoadingComplete()) {
                        this.raf = root.requestAnimationFrame(poll);
                        return;
                    }
                    try {
                        for (const layer of this.descriptor.layers) {
                            const name = layer.name;
                            const atlasName = layer.atlas || name + '.atlas';
                            const binaryName = layer.skeleton || name + '.skel.bytes';
                            const atlas = this.assetManager.get(atlasName);
                            const binary = this.assetManager.get(binaryName);
                            const binaryReader = new this.runtime.SkeletonBinary(
                                new this.runtime.AtlasAttachmentLoader(atlas)
                            );
                            if (typeof this.descriptor.scale === 'number') binaryReader.scale = this.descriptor.scale;
                            const data = binaryReader.readSkeletonData(binary);
                            const skeleton = new this.runtime.Skeleton(data);
                            const state = new this.runtime.AnimationState(
                                new this.runtime.AnimationStateData(data)
                            );
                            const animationName = this.descriptor.animation || 'normal';
                            const animation = data.findAnimation(animationName);
                            if (!animation) throw new Error(name + ' has no ' + animationName + ' animation.');
                            state.setAnimationWith(0, animation, this.descriptor.loop !== false);
                            this.layers.push({ skeleton, state });
                        }
                        this.worldBounds = this.measureBounds();
                        this.resize();
                        this.previousTime = performance.now();
                        this.raf = root.requestAnimationFrame(time => this.draw(time));
                        this.settleStartup(null, { started: true });
                    } catch (error) {
                        this.settleStartup(error);
                        this.dispose();
                    }
                };
                this.raf = root.requestAnimationFrame(poll);
        }

        resize() {
            if (this.disposed || !this.renderer) return;
            const bounds = this.canvas.getBoundingClientRect();
            const ratio = Math.min(root.devicePixelRatio || 1, 2);
            const width = Math.max(1, Math.round(bounds.width * ratio));
            const height = Math.max(1, Math.round(bounds.height * ratio));
            if (width === this.lastCanvasWidth && height === this.lastCanvasHeight &&
                ratio === this.lastDevicePixelRatio) return;
            this.lastCanvasWidth = width;
            this.lastCanvasHeight = height;
            this.lastDevicePixelRatio = ratio;
            if (this.canvas.width !== width) this.canvas.width = width;
            if (this.canvas.height !== height) this.canvas.height = height;
            this.renderer.camera.viewportWidth = width;
            this.renderer.camera.viewportHeight = height;
            const camera = this.descriptor.camera;
            const worldBounds = camera?.visibleBounds ? {
                offset: { x: camera.visibleBounds.x, y: camera.visibleBounds.y },
                size: { x: camera.visibleBounds.width, y: camera.visibleBounds.height }
            } : this.worldBounds;
            const worldWidth = camera?.worldWidth || worldBounds?.size.x || 1864;
            const worldHeight = camera?.worldHeight || worldBounds?.size.y || 1393;
            const fitZoom = Math.max(worldWidth / width, worldHeight / height) * 1.08;
            this.renderer.camera.zoom = fitZoom * (camera?.zoomFactor || 1);
            const centerX = worldBounds ? worldBounds.offset.x + worldBounds.size.x / 2 : -1;
            const centerY = worldBounds ? worldBounds.offset.y + worldBounds.size.y / 2 : 330;
            this.renderer.camera.position.x = camera?.x ?? centerX;
            this.renderer.camera.position.y = camera?.y ?? (camera?.invertY ? -centerY : centerY);
            this.renderer.camera.update();
        }

        measureBounds() {
            const skeleton = this.layers[0]?.skeleton;
            if (!skeleton || typeof skeleton.getBounds !== 'function') return null;
            const offset = new this.runtime.Vector2();
            const size = new this.runtime.Vector2();
            skeleton.updateWorldTransform();
            skeleton.getBounds(offset, size);
            return { offset, size };
        }

        draw(now) {
            if (this.disposed || !this.renderer) return;
            const delta = Math.min((now - this.previousTime) / 1000, 0.1);
            this.previousTime = now;
            for (const layer of this.layers) {
                layer.state.update(delta);
                layer.state.apply(layer.skeleton);
                layer.skeleton.updateWorldTransform();
            }
            const gl = this.renderer.context.gl;
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            this.renderer.begin();
            for (const layer of this.layers) this.renderer.drawSkeleton(layer.skeleton, true);
            this.renderer.end();
            this.raf = root.requestAnimationFrame(time => this.draw(time));
        }

        dispose() {
            if (this.disposed) return;
            this.disposed = true;
            this.settleStartup(createAbortError());
            if (this.raf) root.cancelAnimationFrame(this.raf);
            this.raf = 0;
            if (this.assetManager) {
                try { this.assetManager.dispose(); } catch (_) {}
            }
            if (this.renderer) {
                try { this.renderer.dispose(); } catch (_) {}
            }
            this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
            root.removeEventListener?.('resize', this.handleResize);
            this.layers = [];
            this.assetManager = null;
            this.renderer = null;
            this.canvas.remove();
        }
    }

    root.SpinePaintingAdapter = SpinePaintingAdapter;
    root.SpinePaintingDescriptors = {
        laffey: LAFFEY_DESCRIPTOR,
        goldenHind: GOLDEN_HIND_DESCRIPTOR
    };
})(typeof window !== 'undefined' ? window : globalThis);
