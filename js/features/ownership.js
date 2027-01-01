// Изменение гаража и уровня знания трасс (машины, трассы, ступени 1–4).
import { store, state } from '../core/store.js';
import { getNoun } from '../core/utils.js';
import { getTrackBase, getTrackLevel } from '../domain/garage.js';
import { getCurrentSeries } from '../domain/schedule.js';
import { learnedTracksView } from '../domain/learned.js';
import { saveUserData } from '../services/storage.js';
import { refreshSelectors, refreshGarageButton } from '../components/sidebar.js';
import { renderSessions } from '../components/sessions/index.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';
import { renderPicker } from '../components/picker.js';
import { uiConfirm } from '../components/dialog.js';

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
    // Пишем уровень на конкретную конфигурацию недели («… - Oval»),
    // для трасс без конфигураций ключ совпадает с базой.
    const key = rec.track || rec.base;
    const exact = store.trackKnowledge.get(key) || 0;
    const cur = getTrackLevel(key);
    if (cur === level) {
        // повторный клик по текущему уровню — сброс: сначала очищаем
        // конфигурацию, если она переопределена, иначе общую базу трассы
        if (exact) setTrackLevel(key, 0);
        else setTrackLevel(rec.base, 0);
    } else {
        setTrackLevel(key, level);
    }
}

// Быстрое управление изученностью из модалки «Мои трассы и изученность».
export function upgradeTrackLevelByGlobalIndex(idx) {
    const t = store.allTracksList[idx];
    if (!t) return;
    const cur = getTrackLevel(t.base);
    if (cur >= 4) return;
    setTrackLevel(t.base, cur + 1);
}

export function resetTrackLevelByGlobalIndex(idx) {
    const t = store.allTracksList[idx];
    if (!t) return;
    setTrackLevel(t.base, 0);
}

// Массовые действия по показанным (отфильтрованным) трассам.
export async function bulkLearnedAction(action) {
    const rows = learnedTracksView();
    if (!rows.length) return;
    if (action === 'raise') {
        const targets = rows.filter(r => r.lvl < 3);
        if (!targets.length) {
            showToast('Уже уверенно', 'Среди показанных нет трасс ниже уровня «Уверенно»');
            return;
        }
        const ok = await uiConfirm(
            `Поднять до «Уверенно» ${targets.length} ${getNoun(targets.length, 'трассу', 'трассы', 'трасс')}?`,
            { title: 'Повысить изученность', confirmLabel: 'Поднять' }
        );
        if (!ok) return;
        targets.forEach(r => store.trackKnowledge.set(r.t.base, 3));
        afterUserDataChange();
        showToast('Изученность обновлена', `Поднято до «Уверенно»: ${targets.length}`);
    } else if (action === 'reset') {
        const targets = rows.filter(r => r.lvl > 0);
        if (!targets.length) {
            showToast('Нечего сбрасывать', 'Среди показанных нет изученных трасс');
            return;
        }
        const ok = await uiConfirm(
            `Сбросить изученность у ${targets.length} ${getNoun(targets.length, 'трассы', 'трасс', 'трасс')}?`,
            { title: 'Сбросить изученность', confirmLabel: 'Сбросить', danger: true }
        );
        if (!ok) return;
        targets.forEach(r => store.trackKnowledge.delete(r.t.base));
        afterUserDataChange();
        showToast('Изученность сброшена', `Сброшено трасс: ${targets.length}`);
    }
}

export function afterUserDataChange() {
    saveUserData();
    refreshSelectors();
    refreshGarageButton();
    updateStats();
    renderSessions();
    if (state.picker) renderPicker(true);
}
