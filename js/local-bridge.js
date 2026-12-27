(function () {
    const skinCodeToFolder = {};

    // Automatically builds a map from skinCode (e.g. "aerbien_5") -> local folder name
    async function initSkinMapping() {
        if (typeof charData === 'undefined') return;
        const folders = Object.values(charData);
        await Promise.all(folders.map(async (folder) => {
            try {
                const res = await fetch(`./assets/${folder}/meta.json`);
                if (res.ok) {
                    const meta = await res.json();
                    if (meta.skinCode) skinCodeToFolder[meta.skinCode.toLowerCase()] = folder;
                    if (meta.skinId) skinCodeToFolder[String(meta.skinId)] = folder;
                }
            } catch (_) {}
            skinCodeToFolder[folder.toLowerCase()] = folder;
        }));
    }

    function resolveLocalUrl(urlStr) {
        if (!urlStr || typeof urlStr !== 'string') return urlStr;

        // 1. Redirect Live2D assets (model3.json, moc3, textures, motions)
        const assetMatch = urlStr.match(/azlassets\.nagami\.moe\/(?:[A-Z]+\/)?live2d\/([^\/]+)\/(.+)$/i);
        if (assetMatch) {
            const rawCode = assetMatch[1].toLowerCase();
            const restPath = assetMatch[2];
            const folder = skinCodeToFolder[rawCode] || rawCode;
            if (restPath.endsWith(`${rawCode}.model3.json`)) {
                return `./assets/${folder}/${folder}.model3.json`;
            }
            return `./assets/${folder}/${restPath}`;
        }

        // 2. Redirect states.json
        const stateMatch = urlStr.match(/data\.nagami\.moe\/(?:live2d|l2d)\/(?:[A-Z]+\/)?([^\/?]+)\.json/i);
        if (stateMatch) {
            const rawCode = stateMatch[1].toLowerCase();
            const folder = skinCodeToFolder[rawCode] || rawCode;
            return `./assets/${folder}/states.json`;
        }

        // 3. Hintergründe umleiten
        const bgMatch = urlStr.match(/azlassets\.nagami\.moe\/(?:[A-Z]+\/)?bg\/([^\/?]+)/i);
        if (bgMatch) {
            return `./assets/bg/${bgMatch[1]}`;
        }

        // 4. Redirect audio files (.ogg)
        const audioMatch = urlStr.match(/azlassets\.nagami\.moe\/(?:[A-Z]+\/)?(?:voices|audio)\/([^\/]+)\/([^\/?]+)/i);
        if (audioMatch) {
            const rawCode = audioMatch[1].toLowerCase();
            const folder = skinCodeToFolder[rawCode] || rawCode;
            return `./assets/${folder}/sounds/${audioMatch[2]}`;
        }

        return urlStr;
    }

    // Intercept window.fetch
    const origFetch = window.fetch.bind(window);
    window.fetch = function (resource, init) {
        if (typeof resource === 'string') {
            resource = resolveLocalUrl(resource);
        } else if (resource instanceof Request) {
            const mapped = resolveLocalUrl(resource.url);
            if (mapped !== resource.url) {
                resource = new Request(mapped, resource);
            }
        }
        return origFetch(resource, init);
    };

    // Intercept XMLHttpRequest (used by PIXI / Cubism)
    const origXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        return origXhrOpen.call(this, method, resolveLocalUrl(url), ...rest);
    };

    window.NagamiBridge = { ready: initSkinMapping(), skinCodeToFolder, resolveLocalUrl };
})();
