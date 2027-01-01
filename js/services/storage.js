// Сохранение пользовательских данных в localStorage: гараж, лицензии, план, UI.
import { store, state } from '../core/store.js';
import { dateInput } from '../core/dom.js';
import { TRACK_KNOWLEDGE_KEY, UI_STATE_KEY, FILTER_PANELS_KEY, STATS_OPEN_KEY, TIME_OPEN_KEY, CAL_OPEN_KEY, CAL_VIEW_KEY, SB_COMPACT_KEY, THEME_KEY, PLAN_MODE_KEY, GOAL_OPEN_KEY, REC_FILTERS_KEY, LEARNED_FILTERS_KEY, LEARNED_FOCUS_KEY, LEARNED_SERIES_KEY, LICENSE_DISCIPLINES, LICENSE_ORDER, DEFAULT_CATEGORY } from '../core/config.js';
import { getCurrentSeries, getCurrentCar, getCurrentTrack, pickDefaultTrackIndex, defaultDateForTrack } from '../domain/schedule.js';

export function loadSet(key) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? new Set(arr) : null;
    } catch (e) {
        return null;
    }
}

export function loadUserData() {
    const storedCars = loadSet('iracing_owned_cars_v1');
    store.ownedCars = storedCars || new Set();
    store.freeCars.forEach(c => store.ownedCars.add(c));

    const storedTracks = loadSet('iracing_owned_tracks_v1');
    store.ownedTracks = storedTracks || new Set();
    store.freeTracks.forEach(t => store.ownedTracks.add(t));

    // Уровни знания трасс: 0 — не изучена, 1..4 — от «знакомлюсь» до «мастер»
    store.trackKnowledge = new Map();
    let hasKnowledgeKey = false;
    try {
        const rawK = localStorage.getItem(TRACK_KNOWLEDGE_KEY);
        if (rawK) {
            hasKnowledgeKey = true;
            const parsed = JSON.parse(rawK);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                Object.entries(parsed).forEach(([base, v]) => {
                    const n = Math.max(0, Math.min(4, Math.round(Number(v) || 0)));
                    if (n > 0) store.trackKnowledge.set(base, n);
                });
            }
        }
    } catch (e) { /* ignore */ }
    if (!hasKnowledgeKey) {
        // Миграция со старой булевой отметки «изучена»
        const legacy = loadSet('iracing_learned_tracks_v1');
        if (legacy) legacy.forEach(base => store.trackKnowledge.set(base, 3));
    }

    try {
        const rawLic = localStorage.getItem('iracing_licenses_v1');
        if (rawLic) {
            const parsed = JSON.parse(rawLic);
            if (parsed) {
                // Миграция со старой схемы, где Road был общим для Sports Car и Formula
                const legacyRoad = parsed.road;
                if (legacyRoad && !parsed.sports_car) parsed.sports_car = legacyRoad;
                if (legacyRoad && !parsed.formula_car) parsed.formula_car = legacyRoad;
                let migrated = false;
                LICENSE_DISCIPLINES.forEach(d => {
                    if (LICENSE_ORDER.includes(parsed[d.id])) store.licenses[d.id] = parsed[d.id];
                    else migrated = true;
                });
                if (migrated || parsed.road) saveLicenses();
            }
        }
    } catch (e) { /* ignore */ }
}

export function saveLicenses() {
    try {
        localStorage.setItem('iracing_licenses_v1', JSON.stringify(store.licenses));
    } catch (e) { /* ignore */ }
}

export function saveUserData() {
    try {
        localStorage.setItem('iracing_owned_cars_v1', JSON.stringify([...store.ownedCars]));
        localStorage.setItem('iracing_owned_tracks_v1', JSON.stringify([...store.ownedTracks]));
        const obj = {};
        store.trackKnowledge.forEach((v, k) => { if (v > 0) obj[k] = v; });
        localStorage.setItem(TRACK_KNOWLEDGE_KEY, JSON.stringify(obj));
    } catch (e) { /* ignore */ }
}

export function loadUiState() {
    try {
        const raw = localStorage.getItem(UI_STATE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) { return null; }
}

export function getUiStateSnapshot() {
    const series = getCurrentSeries();
    const car = getCurrentCar();
    const track = getCurrentTrack();
    return {
        category: state.category,
        series: series ? series.series : null,
        car: car ? car.name : null,
        trackWeek: track ? track.week : null,
        date: dateInput.value || null,
        calendarCursor: (store.calendarCursor && typeof store.calendarCursor.year === 'number' && typeof store.calendarCursor.month === 'number')
            ? { year: store.calendarCursor.year, month: store.calendarCursor.month }
            : null,
        weekCursor: typeof store.weekCursor === 'string' ? store.weekCursor : null,
        dayCursor: typeof store.dayCursor === 'string' ? store.dayCursor : null,
        time: state.time || '',
        lastTime: state.lastTime || '',
        sessionKind: state.sessionKind === 'training' ? 'training' : 'series',
        trainingCar: state.trainingCar || '',
        trainingTrack: state.trainingTrack || ''
    };
}

export function saveUiState() {
    try {
        localStorage.setItem(UI_STATE_KEY, JSON.stringify(getUiStateSnapshot()));
    } catch (e) { /* ignore */ }
}

// Свёрнутость блоков фильтров в модальных окнах (переживает перезагрузку страницы).
export function loadFilterPanels() {
    try {
        const raw = localStorage.getItem(FILTER_PANELS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        Object.keys(store.filterPanels).forEach(key => {
            if (typeof parsed[key] === 'boolean') store.filterPanels[key] = parsed[key];
        });
    } catch (e) { /* ignore */ }
}

export function saveFilterPanels() {
    try {
        localStorage.setItem(FILTER_PANELS_KEY, JSON.stringify(store.filterPanels));
    } catch (e) { /* ignore */ }
}

// Фильтры «Что могу катать»: категории, лицензии, статус, скрытие прошедших недель.
export function loadRecFilters() {
    try {
        const raw = localStorage.getItem(REC_FILTERS_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) { return {}; }
}

export function saveRecFilters() {
    try {
        localStorage.setItem(REC_FILTERS_KEY, JSON.stringify({
            categories: Array.isArray(state.recCategories) ? state.recCategories : [],
            licenses: Array.isArray(state.recLicenses) ? state.recLicenses : [],
            knowledge: Array.isArray(state.recKnowledge) ? state.recKnowledge : [],
            status: state.filter || 'available',
            hidePast: !!state.recHidePast,
            setup: state.recSetup || 'all'
        }));
    } catch (e) { /* ignore */ }
}

// Фильтры модалки «Мои трассы и изученность».
export function loadLearnedFilters() {
    const defaults = { knowledge: 'all', scope: 'owned', sort: 'priority', categories: [] };
    try {
        const raw = localStorage.getItem(LEARNED_FILTERS_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
        const knowledge = ['all', 'focus', 'unlearned', '1', '2', '3', '4'].includes(String(parsed.knowledge))
            ? String(parsed.knowledge) : 'all';
        const scope = parsed.scope === 'all' ? 'all' : 'owned';
        const sort = ['priority', 'weak', 'strong', 'name'].includes(parsed.sort) ? parsed.sort : 'priority';
        const categories = Array.isArray(parsed.categories)
            ? parsed.categories.filter(v => typeof v === 'string')
            : [];
        return { knowledge, scope, sort, categories };
    } catch (e) { return defaults; }
}

export function saveLearnedFilters() {
    try {
        const f = state.learnedFilters || {};
        localStorage.setItem(LEARNED_FILTERS_KEY, JSON.stringify({
            knowledge: f.knowledge || 'all',
            scope: f.scope === 'all' ? 'all' : 'owned',
            sort: f.sort || 'priority',
            categories: Array.isArray(f.categories) ? f.categories : []
        }));
    } catch (e) { /* ignore */ }
}

// Сортировка и фильтр серий в «Подробностях» карточки изученной трассы.
export function loadLearnedSeries() {
    const defaults = { sort: 'week', hidePast: false };
    try {
        const raw = localStorage.getItem(LEARNED_SERIES_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== 'object') return defaults;
        return {
            sort: parsed.sort === 'date' ? 'date' : 'week',
            hidePast: parsed.hidePast === true
        };
    } catch (e) { return defaults; }
}

export function saveLearnedSeries() {
    try {
        const s = state.learnedSeries || {};
        localStorage.setItem(LEARNED_SERIES_KEY, JSON.stringify({
            sort: s.sort === 'date' ? 'date' : 'week',
            hidePast: s.hidePast === true
        }));
    } catch (e) { /* ignore */ }
}

// Развёрнутость панели «Что стоит прокачать» в модалке «Мои трассы и изученность».
// По умолчанию панель свёрнута.
export function loadLearnedFocusOpen() {
    try {
        const raw = localStorage.getItem(LEARNED_FOCUS_KEY);
        if (raw == null) return false;
        const parsed = JSON.parse(raw);
        return typeof parsed === 'boolean' ? parsed : false;
    } catch (e) { return false; }
}

export function saveLearnedFocusOpen() {
    try {
        localStorage.setItem(LEARNED_FOCUS_KEY, JSON.stringify(!!state.learnedFocusOpen));
    } catch (e) { /* ignore */ }
}

// Развёрнутость блока статистики в основной области.
export function loadStatsOpen() {
    try {
        const raw = localStorage.getItem(STATS_OPEN_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.statsOpen = parsed;
    } catch (e) { /* ignore */ }
}

export function saveStatsOpen() {
    try {
        localStorage.setItem(STATS_OPEN_KEY, JSON.stringify(!!store.statsOpen));
    } catch (e) { /* ignore */ }
}

// Развёрнутость блока «Время старта» в сайдбаре.
export function loadTimeOpen() {
    try {
        const raw = localStorage.getItem(TIME_OPEN_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.timeOpen = parsed;
    } catch (e) { /* ignore */ }
}

export function saveTimeOpen() {
    try {
        localStorage.setItem(TIME_OPEN_KEY, JSON.stringify(!!store.timeOpen));
    } catch (e) { /* ignore */ }
}

// Развёрнутость блока «Цель тренировки» в сайдбаре.
export function loadGoalOpen() {
    try {
        const raw = localStorage.getItem(GOAL_OPEN_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.goalOpen = parsed;
    } catch (e) { /* ignore */ }
}

export function saveGoalOpen() {
    try {
        localStorage.setItem(GOAL_OPEN_KEY, JSON.stringify(!!store.goalOpen));
    } catch (e) { /* ignore */ }
}

// Календарь плана: свёрнутость и режим представления.
export function loadCalendarOpen() {
    try {
        const raw = localStorage.getItem(CAL_OPEN_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.calendarOpen = parsed;
    } catch (e) { /* ignore */ }
}

export function saveCalendarOpen() {
    try {
        localStorage.setItem(CAL_OPEN_KEY, JSON.stringify(!!store.calendarOpen));
    } catch (e) { /* ignore */ }
}

export function loadCalendarView() {
    try {
        const raw = localStorage.getItem(CAL_VIEW_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (parsed === 'month' || parsed === 'week' || parsed === 'day') store.calendarView = parsed;
    } catch (e) { /* ignore */ }
}

export function saveCalendarView() {
    try {
        localStorage.setItem(CAL_VIEW_KEY, JSON.stringify(store.calendarView));
    } catch (e) { /* ignore */ }
}

// Компактный режим левого сайдбара («в полоску»).
export function loadSidebarCompact() {
    try {
        const raw = localStorage.getItem(SB_COMPACT_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.sidebarCompact = parsed;
    } catch (e) { /* ignore */ }
}

export function saveSidebarCompact() {
    try {
        localStorage.setItem(SB_COMPACT_KEY, JSON.stringify(!!store.sidebarCompact));
    } catch (e) { /* ignore */ }
}

// Светлая/тёмная тема.
export function loadTheme() {
    try {
        const raw = localStorage.getItem(THEME_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.lightTheme = parsed;
    } catch (e) { /* ignore */ }
}

export function saveTheme() {
    try {
        localStorage.setItem(THEME_KEY, JSON.stringify(!!store.lightTheme));
    } catch (e) { /* ignore */ }
}

// Режим формы планирования: мини (авто-подстановка) или ручной (все поля).
export function loadPlanMode() {
    try {
        const raw = localStorage.getItem(PLAN_MODE_KEY);
        if (raw == null) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'boolean') store.planMiniForm = parsed;
    } catch (e) { /* ignore */ }
}

export function savePlanMode() {
    try {
        localStorage.setItem(PLAN_MODE_KEY, JSON.stringify(!!store.planMiniForm));
    } catch (e) { /* ignore */ }
}

export function applyImportedUiState(ui) {
    if (!ui || typeof ui !== 'object') return false;
    const cats = Object.keys((store.scheduleData && store.scheduleData.categories) || {});
    if (!cats.length) return false;
    if (typeof ui.category === 'string' && cats.includes(ui.category)) state.category = ui.category;
    if (!cats.includes(state.category)) {
        state.category = cats.includes(DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : cats[0];
    }

    const list = store.scheduleData.categories[state.category] || [];
    let si = 0;
    if (typeof ui.series === 'string') {
        const found = list.findIndex(s => s.series === ui.series);
        if (found >= 0) si = found;
    }
    state.seriesIndex = si;
    const series = list[si];
    if (series) {
        let ci = 0;
        if (typeof ui.car === 'string') {
            const found = series.cars.findIndex(c => c.name === ui.car);
            if (found >= 0) ci = found;
        }
        state.carIndex = ci;
        let ti = 0;
        let weekFound = false;
        if (ui.trackWeek != null) {
            const found = series.tracks.findIndex(t => t.week === Number(ui.trackWeek));
            if (found >= 0) { ti = found; weekFound = true; }
        }
        if (!weekFound) ti = pickDefaultTrackIndex(series);
        state.trackIndex = ti;
    }
    state.time = /^\d{2}:\d{2}$/.test(String(ui.time || '')) ? String(ui.time) : '';
    state.sessionKind = ui.sessionKind === 'training' ? 'training' : 'series';
    state.trainingCar = (typeof ui.trainingCar === 'string' && store.ownedCars.has(ui.trainingCar)) ? ui.trainingCar : '';
    state.trainingTrack = (typeof ui.trainingTrack === 'string' && store.ownedTracks.has(ui.trainingTrack)) ? ui.trainingTrack : '';
    let isoDate = /^\d{4}-\d{2}-\d{2}$/.test(String(ui.date || '')) ? String(ui.date) : null;
    if (!isoDate) {
        const tr = getCurrentTrack();
        isoDate = defaultDateForTrack(tr) || null;
    }
    dateInput.value = isoDate || '';
    store.calendarSelected = isoDate;
    store.weekCursor = isoDate;
    store.dayCursor = isoDate;
    if (isoDate) {
        const p = isoDate.split('-').map(Number);
        store.calendarCursor = { year: p[0], month: p[1] - 1 };
    }
    if (ui.calendarCursor && typeof ui.calendarCursor.year === 'number' && typeof ui.calendarCursor.month === 'number') {
        store.calendarCursor = { year: ui.calendarCursor.year, month: ui.calendarCursor.month };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(ui.weekCursor || ''))) store.weekCursor = String(ui.weekCursor);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(ui.dayCursor || ''))) store.dayCursor = String(ui.dayCursor);
    return true;
}

export function loadSessions() {
    try {
        const stored = localStorage.getItem('iracing_sessions');
        if (stored) store.sessions = JSON.parse(stored) || [];
    } catch (e) {
        store.sessions = [];
    }
}

export function saveSessions() {
    try {
        localStorage.setItem('iracing_sessions', JSON.stringify(store.sessions));
    } catch (e) { /* ignore */ }
}

// Глобальная память баков машин: { имя машины: литры }. Заполняется правками
// поля «Бак» в калькуляторе стратегии — подставляется для этой машины везде.
export function loadTankMemory() {
    try {
        const raw = localStorage.getItem('iracing_tanks_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        const out = {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.entries(parsed).forEach(([car, v]) => {
                const n = Number(v);
                if (car && isFinite(n) && n > 0) out[car] = n;
            });
        }
        return out;
    } catch (e) { return {}; }
}

export function saveTankMemory(map) {
    try {
        localStorage.setItem('iracing_tanks_v1', JSON.stringify(map || {}));
    } catch (e) { /* ignore */ }
}

// Глобальная память стартового топлива Fixed серий: { 'категория::серия': литры }.
export function loadStartFuelMemory() {
    try {
        const raw = localStorage.getItem('iracing_startfuel_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        const out = {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.entries(parsed).forEach(([key, v]) => {
                const n = Number(v);
                if (key && isFinite(n) && n > 0) out[key] = n;
            });
        }
        return out;
    } catch (e) { return {}; }
}

export function saveStartFuelMemory(map) {
    try {
        localStorage.setItem('iracing_startfuel_v1', JSON.stringify(map || {}));
    } catch (e) { /* ignore */ }
}

// Память стратегии по паре «машина + трасса»: { 'машина::трасса': { lapTime, fpl, tank } }.
export function loadStrategyMemory() {
    try {
        const raw = localStorage.getItem('iracing_strategy_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        const out = {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.entries(parsed).forEach(([key, v]) => {
                if (key && v && typeof v === 'object' && !Array.isArray(v)) out[key] = v;
            });
        }
        return out;
    } catch (e) { return {}; }
}

export function saveStrategyMemory(map) {
    try {
        localStorage.setItem('iracing_strategy_v1', JSON.stringify(map || {}));
    } catch (e) { /* ignore */ }
}

// BoP-лимит бака по сериям: { 'категория::серия': % от полного бака }.
export function loadTankLimitMemory() {
    try {
        const raw = localStorage.getItem('iracing_tanklimit_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        const out = {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.entries(parsed).forEach(([key, v]) => {
                const n = Number(v);
                if (key && isFinite(n) && n >= 10 && n <= 100) out[key] = n;
            });
        }
        return out;
    } catch (e) { return {}; }
}

export function saveTankLimitMemory(map) {
    try {
        localStorage.setItem('iracing_tanklimit_v1', JSON.stringify(map || {}));
    } catch (e) { /* ignore */ }
}

// Память дистанции заезда по серии и трассе: { 'категория::серия::трасса': { unit, laps?, minutes? } }.
export function loadLenMemory() {
    try {
        const raw = localStorage.getItem('iracing_stratlen_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        const out = {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.entries(parsed).forEach(([key, v]) => {
                if (!key || !v || typeof v !== 'object' || Array.isArray(v)) return;
                const unit = v.unit === 'time' ? 'time' : 'laps';
                const val = Number(unit === 'time' ? v.minutes : v.laps);
                if (isFinite(val) && val > 0) {
                    out[key] = unit === 'time' ? { unit: 'time', minutes: val } : { unit: 'laps', laps: val };
                }
            });
        }
        return out;
    } catch (e) { return {}; }
}

export function saveLenMemory(map) {
    try {
        localStorage.setItem('iracing_stratlen_v1', JSON.stringify(map || {}));
    } catch (e) { /* ignore */ }
}
