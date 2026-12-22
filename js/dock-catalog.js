(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.DockCatalog = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function groupByShip(catalog) {
        const groups = new Map();
        for (const item of Array.isArray(catalog) ? catalog : []) {
            if (!item || item.shipId === undefined || item.shipId === null || String(item.shipId) === '' ||
                typeof item.folder !== 'string' || !item.folder ||
                typeof item.displayName !== 'string' || !item.displayName) continue;
            const id = String(item.shipId);
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push(item);
        }
        return groups;
    }

    function skinsForShip(catalog, shipId) {
        return (groupByShip(catalog).get(String(shipId)) || []).slice();
    }

    function getPreference(storage, key, fallback, allowedFolders) {
        const value = storage.getItem(key);
        return allowedFolders.includes(value) ? value : fallback;
    }

    function setPreference(storage, key, folder) {
        storage.setItem(key, folder);
        return folder;
    }

    const DOCK_DECORATION = Object.freeze({
        '69902': Object.freeze({
            background: 'assets/dock-ui/69902/shipbg.png',
            frame: 'assets/dock-ui/69902/shipframe.png',
            rarity: 'assets/dock-ui/69902/rarity.png',
            classIcon: 'assets/dock-ui/69902/class.png',
            factionIcon: 'assets/dock-ui/69902/faction.png',
        }),
        '960003': Object.freeze({
            background: 'assets/dock-ui/960003/shipbg.png',
            frame: 'assets/dock-ui/960003/shipframe.png',
            rarity: 'assets/dock-ui/960003/rarity.png',
            classIcon: 'assets/dock-ui/960003/class.png',
            factionIcon: 'assets/dock-ui/960003/faction.png',
        }),
    });

    function portraitCandidates(folder) {
        return ['png', 'webp', 'jpg', 'jpeg'].map(extension => 'assets/' + folder + '/icon.' + extension);
    }

    function decorationForShip(shipId, decorations) {
        const source = decorations && typeof decorations === 'object' ? decorations : DOCK_DECORATION;
        const decoration = source[String(shipId)];
        if (!decoration) return null;
        const result = {
            background: decoration.background || decoration.shipbg || null,
            frame: decoration.frame || decoration.shipframe || null,
            rarity: decoration.rarity || null,
            classIcon: decoration.classIcon || decoration.class || null,
            factionIcon: decoration.factionIcon || decoration.faction || null,
        };
        return Object.values(result).some(Boolean) ? result : null;
    }

    return { groupByShip, skinsForShip, getPreference, setPreference, portraitCandidates, decorationForShip };
});
