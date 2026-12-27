// Загрузка schedule.json и обогащение данных (гараж, изображения, недели).
import { store } from '../core/store.js';
import { getTrackBase } from '../domain/garage.js';
import { buildRecWeekStarts } from '../domain/recommendations.js';

export async function loadData(bustCache) {
    try {
        const url = './schedule.json' + (bustCache ? '?v=' + Date.now() : '');
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        store.scheduleData = await response.json();
    } catch (error) {
        console.error('Failed to load schedule.json:', error);
        const hint = location.protocol === 'file:'
            ? 'Откройте через локальный HTTP-сервер (например, python3 -m http.server 8080) или GitHub Pages'
            : 'Ошибка загрузки';
        store.scheduleData = { season: hint, categories: {} };
    }
}

export function enrichData() {
    const carMap = new Map();
    const trackMap = new Map();
    const { scheduleData, freeCars, freeTracks, carImageMap, trackImageMap, seriesByKey } = store;
    seriesByKey.clear();
    carImageMap.clear();
    trackImageMap.clear();
    freeCars.clear();
    freeTracks.clear();

    for (const [category, seriesList] of Object.entries(scheduleData.categories)) {
        for (const s of seriesList) {
            s._category = category;
            seriesByKey.set(category + '::' + s.series, s);
            s.cars.forEach(c => {
                if (c.free) freeCars.add(c.name);
                if (c.image && !carImageMap.has(c.name)) carImageMap.set(c.name, c.image);
                if (!carMap.has(c.name)) {
                    carMap.set(c.name, { name: c.name, image: c.image, free: !!c.free, cats: new Set() });
                } else if (c.free) {
                    carMap.get(c.name).free = true;
                }
                carMap.get(c.name).cats.add(category);
            });
            s.tracks.forEach(t => {
                const base = getTrackBase(t);
                t.base = base;
                if (t.free) freeTracks.add(base);
                if (t.image && !trackImageMap.has(base)) trackImageMap.set(base, t.image);
                if (!trackMap.has(base)) {
                    trackMap.set(base, { base, image: t.image, free: !!t.free, cats: new Set() });
                } else if (t.free) {
                    trackMap.get(base).free = true;
                }
                trackMap.get(base).cats.add(category);
            });
        }
    }

    store.allCarsList = Array.from(carMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    store.allTracksList = Array.from(trackMap.values()).sort((a, b) => a.base.localeCompare(b.base));
    buildRecWeekStarts();
}
