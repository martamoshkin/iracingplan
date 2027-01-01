// Точка входа приложения: инициализация, подписка на события и глобальные обработчики для inline-разметки.
import { store, state } from './core/store.js';
import { DEFAULT_CATEGORY } from './core/config.js';
import { dateInput } from './core/dom.js';
import { loadData, enrichData } from './services/scheduleData.js';
import { loadUserData, loadUiState, loadSessions, saveLicenses, loadFilterPanels, loadStatsOpen, loadTimeOpen, loadGoalOpen, loadCalendarOpen, loadCalendarView, loadSidebarCompact, loadTheme, loadPlanMode } from './services/storage.js';
import { getCurrentTrack, pickDefaultTrackIndex, defaultDateForTrack } from './domain/schedule.js';
import { getTrackBase } from './domain/garage.js';

import { refreshSelectors, refreshGarageButton, refreshLicenseSummary, syncDateToTrack, applySidebarCompact, toggleSidebarCompact, applyTheme, toggleTheme, applyPlanFormMode, togglePlanFormMode, openPlanForm, closePlanForm, toggleGoalBlock, applyGoalBlock, setSessionKind, setGoalType, ensureTrainingDefaults } from './components/sidebar.js';
import { refreshTimeslots, selectTimeSlot, onTimeInputChange, toggleTimeBlock } from './components/timeslots.js';
import { calShiftMonth, calGoToday, calGoToTrackWeek, calApplyDay, renderCalendar, onDateInputChange, calSetView, toggleCalendar, applyCalendarOpen, calPickDay } from './components/calendar/index.js';
import './components/datePicker.js';
import { renderSessions, toggleSessionDetails, toggleSessionMenu, applySessionCar, applySessionSlot, applySessionGoal, toggleMenuSlot, applyMenuSlots } from './components/sessions/index.js';
import { toggleStrategyBlock, toggleStrategyLenEdit, resetStrategyLen, focusStrategyField, setStrategyExtraOpen, setStrategyLenUnit, setStrategyMode, setStrategyPitTires, setStrategyTireForm, setStrategyPreset, onStrategyInput, onStrategyLapPart, normalizeStrategyLap, onStrategyStep, copyStrategyPlan } from './components/strategy/index.js';
import { updateStats, applyStatsPanel, toggleStatsPanel } from './components/stats.js';
import { showToast } from './components/toast.js';
import {
    openPicker, closePicker, onSearch, setFilter, toggleFilterPanel,
    toggleRecCategory, toggleRecLicense, toggleRecKnowledge, setRecHidePast, setRecSetup, clearRecDate, resetRecFilters,
    setGarageTab, toggleGarageCategory, setGarageAccess, setGarageKnowledge,
    resetGarageFilters, renderPicker,
    setLearnedKnowledge, setLearnedScope, setLearnedSort, toggleLearnedCategory, resetLearnedFilters, toggleLearnedFocus,
    toggleLearnedDetails, learnedCardClick, toggleLearnedSeriesPast
} from './components/picker.js';

import { selectCategoryByIndex, selectSeries, selectCar, selectTrack, chooseRecommendation, toggleRecDetails, selectTrainingCar, selectTrainingTrack, startTrainingFromTrack } from './features/selections.js';
import { addSession, removeSession, toggleCompleted, sessionCardClick, planShowMore, toggleBulkMode, bulkToggleSelect, bulkSelectAll, bulkClearSelection, bulkDelete, bulkComplete, removeSessionGroup, toggleCompletedGroup, bulkToggleGroup, applySessionCopy } from './features/sessions.js';
import { calSelectDay, calAddOnDay, calAddAtTime, openSessionDetails, initCalendarDrag } from './features/calendarActions.js';
import {
    toggleOwnedCarByName, toggleOwnedCarByIndex, toggleOwnedCarByGlobalIndex,
    toggleOwnedTrackByBase, toggleOwnedTrackByIndex, toggleOwnedTrackByGlobalIndex,
    setTrackLevel, setTrackLevelByIndex, setTrackLevelByGlobalIndex, setTrackLevelByRecommendation,
    upgradeTrackLevelByGlobalIndex, resetTrackLevelByGlobalIndex, bulkLearnedAction
} from './features/ownership.js';
import { setLicense } from './features/licenses.js';
import { exportPlanJson, triggerImportPlan, importPlanJson } from './features/backup.js';
import { exportIcs, exportSessionIcs } from './features/ics.js';
import { openTodoistExport, closeTodoistModal, isTodoistOpen } from './features/todoist.js';
import { startOnboarding, maybeStartOnboarding } from './components/onboarding.js';
import './components/tooltip.js';
import { esc, isIsoDate } from './core/utils.js';

async function init() {
    await loadData();
    enrichData();
    loadUserData();
    loadFilterPanels();
    loadStatsOpen();
    loadTimeOpen();
    loadGoalOpen();
    loadCalendarOpen();
    loadCalendarView();
    loadSidebarCompact();
    loadTheme();
    loadPlanMode();
    applyGoalBlock();

    document.getElementById('currentSeasonBadge').textContent = store.scheduleData.season;

    const cats = Object.keys(store.scheduleData.categories);
    const saved = loadUiState();
    if (cats.length) {
        const fallbackCat = cats.includes(DEFAULT_CATEGORY) ? DEFAULT_CATEGORY : cats[0];
        const cat = (saved && cats.includes(saved.category)) ? saved.category : fallbackCat;
        state.category = cat;
        const list = store.scheduleData.categories[cat] || [];
        let si = 0;
        if (saved && saved.series) {
            const found = list.findIndex(s => s.series === saved.series);
            if (found >= 0) si = found;
        }
        state.seriesIndex = si;
        const series = list[si];
        if (series) {
            let ci = 0;
            if (saved && saved.car) {
                const found = series.cars.findIndex(c => c.name === saved.car);
                if (found >= 0) ci = found;
            }
            state.carIndex = ci;
            let ti = 0;
            let savedWeekFound = false;
            if (saved && saved.trackWeek != null) {
                const found = series.tracks.findIndex(t => t.week === saved.trackWeek);
                if (found >= 0) { ti = found; savedWeekFound = true; }
            }
            if (!savedWeekFound) ti = pickDefaultTrackIndex(series);
            state.trackIndex = ti;
        }
        if (saved && typeof saved.time === 'string') state.time = saved.time;
        if (saved && typeof saved.lastTime === 'string') state.lastTime = saved.lastTime;
        if (saved && saved.sessionKind === 'training') state.sessionKind = 'training';
        if (saved && typeof saved.trainingCar === 'string' && store.ownedCars.has(saved.trainingCar)) state.trainingCar = saved.trainingCar;
        if (saved && typeof saved.trainingTrack === 'string' && store.ownedTracks.has(saved.trainingTrack)) state.trainingTrack = saved.trainingTrack;
        if (state.sessionKind === 'training') ensureTrainingDefaults();
        if (saved && saved.date) dateInput.value = saved.date;
        if (!dateInput.value) {
            const tr = getCurrentTrack();
            const defDate = defaultDateForTrack(tr);
            if (defDate) dateInput.value = defDate;
        }
    }
    if (saved && isIsoDate(saved.date)) {
        store.calendarSelected = saved.date;
        store.weekCursor = saved.date;
        store.dayCursor = saved.date;
        const p = saved.date.split('-').map(Number);
        if (p.length === 3 && p[0] && p[1]) store.calendarCursor = { year: p[0], month: p[1] - 1 };
    }
    if (saved && saved.calendarCursor && typeof saved.calendarCursor.year === 'number' && typeof saved.calendarCursor.month === 'number') {
        store.calendarCursor = { year: saved.calendarCursor.year, month: saved.calendarCursor.month };
    }
    if (saved && isIsoDate(saved.weekCursor)) store.weekCursor = saved.weekCursor;
    if (saved && isIsoDate(saved.dayCursor)) store.dayCursor = saved.dayCursor;
    if (!store.calendarCursor) {
        if (dateInput.value) {
            const p = dateInput.value.split('-').map(Number);
            if (p.length === 3 && p[0] && p[1]) store.calendarCursor = { year: p[0], month: p[1] - 1 };
        } else {
            const n = new Date();
            store.calendarCursor = { year: n.getFullYear(), month: n.getMonth() };
        }
    }

    refreshSelectors({ autoPick: !(saved && saved.time) });
    refreshGarageButton();
    refreshLicenseSummary();
    refreshTimeslots({ autoPick: !(saved && saved.time) });
    applySidebarCompact();
    applyTheme();
    applyCalendarOpen();
    initCalendarDrag();
    renderCalendar();
    renderSessions();
    updateStats();
    applyStatsPanel();

    // Тур для новых пользователей (пропущен или ещё не проходился).
    maybeStartOnboarding();
}

// Кнопка «+» на рельсе: в компактном режиме открывает форму поверх, в развёрнутом — сразу добавляет.
function planAddClick() {
    if (document.body.classList.contains('sb-compact')) {
        if (!document.body.classList.contains('plan-form-open')) openPlanForm();
        return;
    }
    addSession();
}

// Inline-обработчики в HTML и шаблонах ищут функции в глобальной области.
Object.assign(window, {
    // picker
    openPicker, closePicker, onSearch, setFilter, toggleFilterPanel,
    toggleRecCategory, toggleRecLicense, toggleRecKnowledge, setRecHidePast, setRecSetup, clearRecDate, resetRecFilters,
    setGarageTab, toggleGarageCategory, setGarageAccess, setGarageKnowledge,
    resetGarageFilters,
    setLearnedKnowledge, setLearnedScope, setLearnedSort, toggleLearnedCategory, resetLearnedFilters, toggleLearnedFocus,
    toggleLearnedDetails, learnedCardClick, toggleLearnedSeriesPast,
    // selections
    selectCategoryByIndex, selectSeries, selectCar, selectTrack, chooseRecommendation, toggleRecDetails,
    selectTrainingCar, selectTrainingTrack, startTrainingFromTrack,
    toggleSidebarCompact,
    toggleTheme,
    togglePlanFormMode,
    planAddClick,
    closePlanForm,
    // sessions & calendar
    addSession, removeSession, toggleCompleted, toggleSessionDetails, sessionCardClick, planShowMore,
    removeSessionGroup, toggleCompletedGroup, bulkToggleGroup,
    toggleSessionMenu, applySessionCar, applySessionSlot, applySessionGoal, toggleMenuSlot, applyMenuSlots, applySessionCopy, setStrategyTireForm, setStrategyPreset,
    toggleStrategyBlock, toggleStrategyLenEdit, resetStrategyLen, focusStrategyField, setStrategyExtraOpen, setStrategyLenUnit, setStrategyMode, onStrategyInput, onStrategyLapPart, normalizeStrategyLap, onStrategyStep, setStrategyPitTires, copyStrategyPlan,
    toggleBulkMode, bulkToggleSelect, bulkSelectAll, bulkClearSelection, bulkDelete, bulkComplete,
    calSelectDay, calAddOnDay, calAddAtTime, openSessionDetails, calShiftMonth, calGoToday, calGoToTrackWeek, calSetView, toggleCalendar, calPickDay,
    // stats
    toggleStatsPanel,
    // timeslots
    selectTimeSlot, onTimeInputChange, toggleTimeBlock,
    // goal block & session kind
    toggleGoalBlock, setGoalType, setSessionKind,
    // ownership & knowledge
    toggleOwnedCarByName, toggleOwnedCarByIndex, toggleOwnedCarByGlobalIndex,
    toggleOwnedTrackByBase, toggleOwnedTrackByIndex, toggleOwnedTrackByGlobalIndex,
    setTrackLevel, setTrackLevelByIndex, setTrackLevelByGlobalIndex, setTrackLevelByRecommendation,
    upgradeTrackLevelByGlobalIndex, resetTrackLevelByGlobalIndex, bulkLearnedAction,
    // licenses
    setLicense,
    // backup & export
    exportPlanJson, triggerImportPlan, importPlanJson,
    exportIcs, exportSessionIcs,
    // todoist
    openTodoistExport, closeTodoistModal,
    // onboarding
    startOnboarding,
    // utils used in inline handlers
    esc
});

dateInput.addEventListener('change', onDateInputChange);

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (isTodoistOpen()) { closeTodoistModal(); return; }
    if (state.picker) closePicker();
});

// --- START ---
loadSessions();
init();
