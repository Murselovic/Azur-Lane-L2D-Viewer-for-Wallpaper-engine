const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');

function fixture() {
    const oath = { checked: false };
    const document = {
        getElementById: id => id === 'oathModeCheckbox' ? oath : { querySelector: () => null, style: {} },
        querySelector: () => null,
    };
    const context = { window: { addEventListener() {} }, PIXI: { utils: {} }, document, clearTimeout };
    const source = fs.readFileSync(require.resolve('../js/main.js'), 'utf8');
    const viewer = vm.runInNewContext(source + '\nObject.create(Viewer.prototype)', context);
    const calls = [];
    Object.assign(viewer, {
        currentCharFolder: 'jp', voiceVolume: 0.7, controllerActionChangeVersion: 0,
        voiceIndex: { touch_body: 'touch', touch_body_ex: 'touch_ex', login: 'login', idle: 'idle', effect: 'effect' },
        model: { internalModel: { motionManager: { definitions: {} } } },
        stopCurrentAudio() {}, clearQuotePlayback() {},
        playAudioSource: source => calls.push(source.split('/').pop()),
    });
    return { viewer, calls, oath };
}

test('only available OGG cues play, with oath preference and base fallback', () => {
    const { viewer, calls, oath } = fixture();
    viewer.playActionVoice('touch_body');
    oath.checked = true;
    for (const action of ['touch_body', 'login_ex', 'idle', 'effect', 'touch_idle1']) viewer.playActionVoice(action);
    viewer.voiceVolume = 0;
    viewer.playActionVoice('login');
    assert.deepEqual(calls, ['touch.ogg', 'touch_ex.ogg', 'login.ogg']);
});

test('manual trigger uses controller audio once, falls back on silence and discards stale loads', async () => {
    const { viewer, calls } = fixture();
    const controller = viewer.nagamiController = {
        poseForAction: () => null,
        trigger(name) {
            viewer.controllerActionChangeVersion++;
            viewer.playActionVoice(name);
        },
    };
    await viewer.startAnimation('touch_body');
    assert.deepEqual(calls, ['touch.ogg']);
    controller.trigger = () => {};
    await viewer.startAnimation('touch_body');
    controller.trigger = () => { viewer.voiceSession = {}; };
    await viewer.startAnimation('touch_body');
    assert.deepEqual(calls, ['touch.ogg', 'touch.ogg']);
});
