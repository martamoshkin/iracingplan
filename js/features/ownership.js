// Изменение гаража и уровня знания трасс (машины, трассы, ступени 1–4).
import { store, state } from '../core/store.js';
import { getTrackBase, getTrackLevel } from '../domain/garage.js';
import { getCurrentSeries } from '../domain/schedule.js';
import { saveUserData } from '../services/storage.js';
import { refreshSelectors, refreshGarageButton } from '../components/sidebar.js';
import { renderSessions } from '../components/sessions.js';
import { updateStats } from '../components/stats.js';
import { renderPicker } from '../components/picker.js';

export function toggleOwnedCarByName(name) {
    if (store.freeCars.has(name)) return;
    if (store.ownedCars.has(name)) store.ownedCars.delete(name);
    else store.ownedCars.add(name);
    afterUserDataChange();
}

export function toggleOwnedCarByIndex(idx) {
    const series = getCurrentSeries();
    if (!series || !series.cars[idx]) return;
    toggleOwnedCarByName(series.cars[idx].name);
}

export function toggleOwnedCarByGlobalIndex(idx) {
    const c = store.allCarsList[idx];
    if (!c) return;
    toggleOwnedCarByName(c.name);
}

export function toggleOwnedTrackByBase(base) {
    if (store.freeTracks.has(base)) return;
    if (store.ownedTracks.has(base)) store.ownedTracks.delete(base);
    else store.ownedTracks.add(base);
    afterUserDataChange();
}

export function toggleOwnedTrackByIndex(idx) {
    const series = getCurrentSeries();
    if (!series || !series.tracks[idx]) return;
    toggleOwnedTrackByBase(getTrackBase(series.tracks[idx]));
}

export function toggleOwnedTrackByGlobalIndex(idx) {
    const t = store.allTracksList[idx];
    if (!t) return;
    toggleOwnedTrackByBase(t.base);
}

export function setTrackLevel(base, level) {
    if (!base) return;
    const n = Math.max(0, Math.min(4, Math.round(Number(level) || 0)));
    if (n === 0) store.trackKnowledge.delete(base);
    else store.trackKnowledge.set(base, n);
    afterUserDataChange();
}

export function setTrackLevelByIndex(idx, level) {
    const series = getCurrentSeries();
    if (!series || !series.tracks[idx]) return;
    const base = getTrackBase(series.tracks[idx]);
    const cur = getTrackLevel(base);
    setTrackLevel(base, cur === level ? 0 : level);
}

export function setTrackLevelByGlobalIndex(idx, level) {
    const t = store.allTracksList[idx];
    if (!t) return;
    const cur = getTrackLevel(t.base);
    setTrackLevel(t.base, cur === level ? 0 : level);
}

export function setTrackLevelByRecommendation(idx, level) {
    const rec = store.recommendationView[idx];
    if (!rec) return;
    const cur = getTrackLevel(rec.base);
    setTrackLevel(rec.base, cur === level ? 0 : level);
}

export function afterUserDataChange() {
    saveUserData();
    refreshSelectors();
    refreshGarageButton();
    updateStats();
    renderSessions();
    if (state.picker) renderPicker(true);
}
