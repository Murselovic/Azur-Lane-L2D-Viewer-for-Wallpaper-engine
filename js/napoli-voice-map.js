(function (root, createVoiceMap) {
    const voiceMap = createVoiceMap();
    root.NapoliVoiceMap = voiceMap;
    if (typeof module === 'object' && module.exports) module.exports = voiceMap;
})(globalThis, function () {
    // ALR-020 base-cue candidates with verified Animator action/clip names. Conditional _ex1100 variants stay manual.
    const inferredBindings = Object.freeze({
        touch_body: { bank: 'cv-69902', cue: 'touch_1_2', confidence: 'derived', source: 'ALR-020' },
        touch_special: { bank: 'cv-69902', cue: 'touch_2_2', confidence: 'derived', source: 'ALR-020' },
        complete: { bank: 'cv-69902', cue: 'expedition', confidence: 'derived', source: 'ALR-020' },
        login: { bank: 'cv-69902', cue: 'login_2', confidence: 'derived', source: 'ALR-020' },
        wedding: { bank: 'cv-69902', cue: 'propose', confidence: 'derived', source: 'ALR-020' },
        home: { bank: 'cv-69902', cue: 'home_2', confidence: 'derived', source: 'ALR-020' },
        mail: { bank: 'cv-69902', cue: 'mail', confidence: 'derived', source: 'ALR-020' },
        main_1: { bank: 'cv-69902', cue: 'main_1_2', confidence: 'derived', source: 'ALR-020' },
        main_2: { bank: 'cv-69902', cue: 'main_2_2', confidence: 'derived', source: 'ALR-020' },
        main_3: { bank: 'cv-69902', cue: 'main_3_2', confidence: 'derived', source: 'ALR-020' },
        mission: { bank: 'cv-69902', cue: 'task', confidence: 'derived', source: 'ALR-020' },
        mission_complete: { bank: 'cv-69902', cue: 'mission_complete', confidence: 'derived', source: 'ALR-020' }
    });

    function resolve(action, manifest) {
        if (typeof action !== 'string' || !manifest || manifest.language !== 'ja-JP' || !Array.isArray(manifest.cues)) {
            return null;
        }

        const name = action.toLowerCase();
        const confirmed = manifest.bindings && manifest.bindings[name];
        const binding = confirmed || inferredBindings[name];
        if (!binding) return null;

        const cue = manifest.cues.find(item => item.bank === binding.bank && item.cue === binding.cue);
        if (!cue || cue.file !== `sounds/${binding.bank}/${binding.cue}.wav`) return null;
        return { cue, confidence: confirmed ? 'confirmed' : 'derived', source: binding.source || 'ALR-012' };
    }

    function counts(manifest) {
        let confirmed = 0;
        let derived = 0;
        for (const action of Object.keys(manifest?.bindings || {})) {
            if (resolve(action, manifest)?.confidence === 'confirmed') confirmed += 1;
        }
        for (const action of Object.keys(inferredBindings)) {
            if (!manifest?.bindings?.[action] && resolve(action, manifest)?.confidence === 'derived') derived += 1;
        }
        return { confirmed, derived };
    }

    return Object.freeze({ inferredBindings, resolve, counts });
});
