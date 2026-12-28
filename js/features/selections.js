// Выбор категории, серии, машины, трассы и применение рекомендации.
import { store, state } from '../core/store.js';
import { closePicker, renderPicker } from '../components/picker.js';
import { refreshSelectors, syncDateToTrack } from '../components/sidebar.js';
import { renderCalendar } from '../components/calendar.js';
import { saveUiState } from '../services/storage.js';
import { getCurrentSeries } from '../domain/schedule.js';
import { recKey } from '../domain/recommendations.js';
import { classifyTrackType, trackFitForCars } from '../domain/trackTypes.js';

export function toggleRecDetails(i) {
    const rec = store.recommendationView[i];
    if (!rec) return;
    const key = recKey(rec);
    state.recExpanded = state.recExpanded === key ? null : key;
    renderPicker(true);
}

export function selectCategoryByIndex(idx) {
    const names = Object.keys(store.scheduleData.categories);
    if (!names[idx]) return;
    state.category = names[idx];
    state.seriesIndex = 0;
    state.carIndex = 0;
    state.trackIndex = 0;
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
}

export function selectSeries(idx) {
    state.seriesIndex = idx;
    state.carIndex = 0;
    state.trackIndex = 0;
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
}

export function selectCar(idx) {
    state.carIndex = idx;
    closePicker();
    refreshSelectors();
    saveUiState();
}

export function selectTrack(idx) {
    state.trackIndex = idx;
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
}

export function chooseRecommendation(i) {
    const rec = store.recommendationView[i];
    if (!rec) return;
    state.category = rec.category;
    state.seriesIndex = rec.seriesIndex;
    state.carIndex = 0;
    state.trackIndex = rec.trackIndex;
    state.time = '';

    const series = getCurrentSeries();
    if (series) {
        // Машина — под характер трассы: из купленных берём ту, что раскрывается
        // на этом типе трассы; иначе первую купленную.
        const ownedCars = series.cars
            .map((c, idx) => ({ c, idx }))
            .filter(x => store.ownedCars.has(x.c.name));
        if (ownedCars.length) {
            const typeId = classifyTrackType(rec.track, rec.category);
            const fit = trackFitForCars(ownedCars.map(x => x.c.name), typeId);
            const best = ownedCars.find(x => fit.loved.includes(x.c.name))
                || ownedCars.find(x => !fit.hard.includes(x.c.name));
            state.carIndex = (best || ownedCars[0]).idx;
        } else {
            state.carIndex = 0;
        }
        // В карточке рекомендации указана конкретная неделя — выбираем именно её.
        if (rec.trackIndex >= 0 && rec.trackIndex < series.tracks.length) {
            state.trackIndex = rec.trackIndex;
        }
    }

    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
}
