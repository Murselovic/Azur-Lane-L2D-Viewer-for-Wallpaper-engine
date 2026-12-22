(async () => {
    const folders = ["baiyanjuren_4", "jinluhao_3", "mojiaduoer_4"];
    const viewer = window.viewerInstance;
    if (!viewer?.loadCharacter) throw new Error("Open the local Nagami viewer.");
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const json = async path => {
        const response = await fetch(path, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status) + " " + path);
        return response.json();
    };
    const names = value => {
        if (Array.isArray(value)) {
            return value.map(item => typeof item === "string" ? item :
                item && typeof item === "object" ? item.name || item.id || item.action || item.group || null : null)
                .filter(Boolean).slice(0, 80);
        }
        return value && typeof value === "object" ? Object.keys(value).slice(0, 80) : [];
    };    const method = (target, key, ...args) => {
        try { return typeof target?.[key] === "function" ? target[key](...args) : undefined; }
        catch (_) { return undefined; }
    };
    const values = value => value && typeof value.length === "number" ? Array.from(value) : [];
    const drawableSnapshot = model => {
        const live = model?.internalModel;
        const core = live?.coreModel;
        const raw = core?._model?.drawables || {};
        const count = method(core, "getDrawableCount") ?? raw.ids?.length ?? raw.opacities?.length ?? 0;
        const ids = method(core, "getDrawableIds");
        const renderOrders = method(core, "getDrawableRenderOrders") || raw.renderOrders;
        const constantFlags = values(raw.constantFlags);
        const dynamicFlags = values(raw.dynamicFlags);
        const maskCounts = values(raw.maskCounts);
        const flatMasks = values(raw.masks);
        let offset = 0;
        const rows = [];
        for (let index = 0; index < count; index++) {
            let id = method(core, "getDrawableId", index) ?? ids?.[index] ?? raw.ids?.[index] ?? "#" + index;
            if (id instanceof Uint8Array) id = new TextDecoder().decode(id).replace(/\0.*$/, "");
            let masks = method(core, "getDrawableMasks", index);
            const maskCount = method(core, "getDrawableMaskCount", index) ?? maskCounts[index] ?? values(masks).length;
            if (!masks && maskCount) masks = flatMasks.slice(offset, offset + maskCount);
            offset += maskCount || 0;
            const inverted = method(core, "getDrawableInvertedMaskBit", index) ??
                method(live, "getDrawableInvertedMaskBit", index) ??
                ((constantFlags[index] & 8) !== 0);
            const visible = method(core, "getDrawableDynamicFlagIsVisible", index) ??
                method(live, "getDrawableDynamicFlagIsVisible", index) ??
                ((dynamicFlags[index] & 1) !== 0);
            rows.push({
                index, id: String(id), order: renderOrders?.[index] ?? null,
                visible: typeof visible === "boolean" ? visible : null,
                opacity: method(core, "getDrawableOpacity", index) ?? raw.opacities?.[index] ?? null,
                inverted: typeof inverted === "boolean" ? inverted : null,
                masks: values(masks).slice(0, 12)
            });
        }
        return {
            count,
            invisible: rows.filter(row => row.visible === false).length,
            masked: rows.filter(row => row.masks.length).length,
            inverted: rows.filter(row => row.inverted === true).length,
            namedCandidates: rows.filter(row => /eye|iris|pupil|mouth|lip|manju|water|leg|body|mask|face/i.test(row.id)),
            maskedSample: rows.filter(row => row.masks.length || row.inverted).slice(0, 40),
            availableDrawableMethods: Object.getOwnPropertyNames(Object.getPrototypeOf(core || {}))
                .filter(name => /Drawable|Parameter/i.test(name)).slice(0, 80)
        };
    };
    const parameterSnapshot = model => {
        const core = model?.internalModel?.coreModel;
        const ids = method(core, "getParameterIds");
        const count = method(core, "getParameterCount") ?? values(ids).length;
        const rows = [];
        for (let index = 0; index < count; index++) {
            const id = ids?.[index] ?? method(core, "getParameterId", index);
            if (!id || !/eye|iris|pupil|mouth|lip|face|pose|leg|body|water|manju|blink|open|close/i.test(String(id))) continue;
            rows.push({
                id: String(id),
                value: method(core, "getParameterValueById", String(id)) ?? method(core, "getParameterValueByIndex", index) ?? null,
                min: method(core, "getParameterMinimumValueById", String(id)) ?? method(core, "getParameterMinimumValue", index) ?? null,
                max: method(core, "getParameterMaximumValueById", String(id)) ?? method(core, "getParameterMaximumValue", index) ?? null
            });
        }
        return rows.slice(0, 100);
    };
    const currentSnapshot = label => {
        const current = window.viewerInstance;
        const controller = current?.nagamiController;
        return {
            label: String(label || "manual snapshot"),
            skin: current?.currentCharFolder,
            controllerState: controller?.stateName ?? null,
            controllerAction: controller?.lastAction ?? null,
            idleGroup: current?.model?.internalModel?.motionManager?.groups?.idle ?? null,
            parameters: parameterSnapshot(current?.model),
            drawables: drawableSnapshot(current?.model)
        };
    };
    const previousSkin = viewer.currentCharFolder;
    const playActionVoice = viewer.playActionVoice;
    const reports = [];
    try {
        viewer.playActionVoice = () => {};
        for (const folder of folders) {
            try {
                await viewer.loadCharacter(folder);
                for (let attempt = 0; attempt < 80; attempt++) {
                    if (viewer.currentCharFolder === folder && viewer.model && viewer.nagamiController) break;
                    await sleep(250);
                }
                if (viewer.currentCharFolder !== folder || !viewer.model || !viewer.nagamiController) {
                    throw new Error("viewer did not finish loading this package");
                }

                const root = "./assets/" + folder + "/";
                const [model3, animator, states] = await Promise.all([
                    json(root + folder + ".model3.json"),
                    json(root + folder + ".animator.json"),
                    json(root + "states.json")
                ]);
                const groups = Object.keys(model3.FileReferences?.Motions || {});
                const poseMappings = {};
                for (const group of groups) {
                    const pose = method(viewer.nagamiController, "poseForAction", group);
                    if (pose !== null && pose !== undefined) poseMappings[group] = pose;
                }
                const idleUiGroups = Array.from(document.querySelectorAll(".idle-pill"))
                    .map(button => button.dataset.idleGroup);
                const stateDrags = Array.isArray(states.drags) ? states.drags.map(item => ({
                    part: item.part ?? null,
                    action: item.action ?? item.trigger?.action ?? null
                })) : [];
                reports.push({
                    folder,
                    modelReferences: {
                        moc: model3.FileReferences?.Moc ?? null,
                        physics: model3.FileReferences?.Physics ?? null,
                        textures: model3.FileReferences?.Textures ?? [],
                        motionGroupCount: groups.length,
                        motionGroups: groups.slice(0, 120),
                        relevantMotionGroups: groups.filter(group =>
                            /(^idle\d*$|blink|eye|mouth|expression|face)/i.test(group)).slice(0, 40)
                    },
                    animatorSummary: {
                        topLevelKeys: Object.keys(animator || {}).slice(0, 80),
                        entryNames: Object.keys(animator?.entries || {}).slice(0, 80),
                        stateNames: Object.keys(animator?.states || {}).slice(0, 80)
                    },
                    statesSummary: {
                        topLevelKeys: Object.keys(states || {}).slice(0, 80),
                        drags: stateDrags.slice(0, 80),
                        poseNames: names(states?.poses),
                        parameterRangeIds: Object.keys(states?.paraRange || {}).slice(0, 80)
                    },
                    idleUiGroups,
                    controllerPoseMappings: poseMappings,
                    runtime: currentSnapshot("after package load")
                });
            } catch (error) {
                reports.push({ folder, error: String(error) });
            }
        }
    } finally {
        if (previousSkin && previousSkin !== viewer.currentCharFolder) {
            try { await viewer.loadCharacter(previousSkin); } catch (_) {}
        }
        viewer.playActionVoice = playActionVoice;
    }

    window.alr043Report = reports;
    window.alr043Snapshot = currentSnapshot;
    console.log("ALR-043 diagnostic. No asset files were changed.");
    console.log(JSON.stringify(reports, null, 2));
    console.log("To compare an eye or mouth motion, run window.alr043Snapshot('before'), play the motion in Animations, then run window.alr043Snapshot('after').");
    return reports;
})()
