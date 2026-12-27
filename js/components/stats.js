// Карточки статистики в шапке основной области.
import { store } from '../core/store.js';
import { getNoun } from '../core/utils.js';
import { seriesAvailability } from '../domain/garage.js';

export function updateStats() {
    const sessions = store.sessions;
    document.getElementById('statSessions').textContent = sessions.length;

    const uniqueTracks = new Set(sessions.map(s => s.track)).size;
    document.getElementById('statTracks').textContent = uniqueTracks;

    const done = sessions.filter(s => s.completed).length;
    const progress = sessions.length > 0 ? Math.round((done / sessions.length) * 100) : 0;
    document.getElementById('statProgress').textContent = `${progress}%`;

    let available = 0;
    let full = 0;
    if (store.scheduleData) {
        for (const seriesList of Object.values(store.scheduleData.categories)) {
            for (const s of seriesList) {
                const a = seriesAvailability(s);
                if (a.availableNow) available++;
                if (a.full) full++;
            }
        }
    }
    document.getElementById('statAvailable').textContent = available;
    document.getElementById('statAvailableSub').textContent =
        `${full} ${getNoun(full, 'сезон', 'сезона', 'сезонов')} полностью`;
}
