// Выбор категории, серии, машины, трассы и применение рекомендации.
import { store, state } from '../core/store.js';
import { closePicker, renderPicker } from '../components/picker.js';
import { refreshSelectors, syncDateToTrack } from '../components/sidebar.js';
import { renderCalendar } from '../components/calendar.js';
import { saveUiState } from '../services/storage.js';
import { getCurrentSeries } from '../domain/schedule.js';
import { recKey } from '../domain/recommendations.js';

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
        const ownedCarIdx = series.cars.findIndex(c => store.ownedCars.has(c.name));
        if (ownedCarIdx >= 0) state.carIndex = ownedCarIdx;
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
