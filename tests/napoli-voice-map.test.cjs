const test = require('node:test');
const assert = require('node:assert/strict');

const { counts, inferredBindings, resolve } = require('../js/napoli-voice-map.js');

function manifest() {
    const cues = [
        { bank: 'cv-69902', cue: 'touch_head_2', file: 'sounds/cv-69902/touch_head_2.wav' },
        ...Object.values(inferredBindings).map(binding => ({
            bank: binding.bank,
            cue: binding.cue,
            file: `sounds/${binding.bank}/${binding.cue}.wav`
        }))
    ];
    return {
        language: 'ja-JP',
        cues,
        bindings: {
            touch_head: {
                bank: 'cv-69902',
                cue: 'touch_head_2',
                confidence: 'owner-verified',
                source: 'ALR-012'
            }
        }
    };
}

test('confirmed TouchHead and derived action mappings remain separately classified', () => {
    const voiceManifest = manifest();
    assert.deepEqual(counts(voiceManifest), { confirmed: 1, derived: 12 });
    assert.equal(resolve('TOUCH_HEAD', voiceManifest).confidence, 'confirmed');
    assert.equal(resolve('touch_body', voiceManifest).confidence, 'derived');
    assert.equal(resolve('touch_body', voiceManifest).cue.cue, 'touch_1_2');
});

test('unknown or unsupported action and conditional extra cues remain unmapped', () => {
    const voiceManifest = manifest();
    voiceManifest.cues.push({
        bank: 'cv-69902',
        cue: 'touch_head_ex1100',
        file: 'sounds/cv-69902/touch_head_ex1100.wav'
    });
    assert.equal(resolve('touch_idle1', voiceManifest), null);
    assert.equal(resolve('touch_drag12', voiceManifest), null);
    assert.equal(resolve('touch_head_ex1100', voiceManifest), null);
});

test('an unavailable local cue cannot launch automatic playback', () => {
    const voiceManifest = manifest();
    voiceManifest.cues = voiceManifest.cues.filter(item => item.cue !== 'login_2');
    assert.equal(resolve('login', voiceManifest), null);
    assert.deepEqual(counts(voiceManifest), { confirmed: 1, derived: 11 });
});

test('automatic mapping accepts only Japanese voice manifests and safe cue paths', () => {
    const voiceManifest = manifest();
    assert.equal(resolve('login', { ...voiceManifest, language: 'en-US' }), null);
    const body = voiceManifest.cues.find(item => item.cue === 'touch_1_2');
    body.file = 'sounds/../../touch_1_2.wav';
    assert.equal(resolve('touch_body', voiceManifest), null);
});
