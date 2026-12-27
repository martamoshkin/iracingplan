// Перечитывание schedule.json с сайта без перезагрузки страницы («Обновить расписание»).
import { store, state } from '../core/store.js';
import { icon } from '../core/icons.js';
import { dateInput } from '../core/dom.js';
import { loadData, enrichData } from '../services/scheduleData.js';
import { loadUserData, saveUiState } from '../services/storage.js';
import { getCurrentSeries, getCurrentCar, getCurrentTrack } from '../domain/schedule.js';
import { refreshSelectors, refreshGarageButton, refreshLicenseSummary } from '../components/sidebar.js';
import { renderDurationChips, refreshTimeslots } from '../components/timeslots.js';
import { renderCalendar } from '../components/calendar.js';
import { renderSessions } from '../components/sessions.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';
import { renderPicker } from '../components/picker.js';

function setScheduleRefreshBtn(text, disabled) {
    const btn = document.getElementById('scheduleRefreshBtn');
    if (!btn) return;
    btn.innerHTML = icon('refresh-cw') + ' ' + text;
    btn.disabled = !!disabled;
}

export async function reloadScheduleData(bustCache) {
    const prevSeries = getCurrentSeries();
    const prevCar = getCurrentCar();
    const prevTrack = getCurrentTrack();
    const keep = {
        category: state.category,
        series: prevSeries ? prevSeries.series : null,
        car: prevCar ? prevCar.name : null,
        week: prevTrack ? prevTrack.week : null,
        date: dateInput.value || null,
        time: state.time || '',
        duration: state.duration || 60
    };

    await loadData(bustCache);
    const scheduleData = store.scheduleData;
    if (!scheduleData || !scheduleData.categories) return false;
    const cats = Object.keys(scheduleData.categories);
    if (!cats.length) return false;

    enrichData();
    loadUserData();

    state.category = (keep.category && cats.includes(keep.category)) ? keep.category : cats[0];
    const list = scheduleData.categories[state.category] || [];
    let si = keep.series ? list.findIndex(s => s.series === keep.series) : 0;
    if (si < 0) si = 0;
    state.seriesIndex = si;

    const series = list[si];
    if (series) {
        let ci = keep.car ? series.cars.findIndex(c => c.name === keep.car) : 0;
        if (ci < 0) ci = 0;
        state.carIndex = ci;
        let ti = keep.week != null ? series.tracks.findIndex(t => t.week === keep.week) : 0;
        if (ti < 0) ti = 0;
        state.trackIndex = ti;
    }

    state.time = keep.time;
    state.duration = Number(keep.duration) || 60;
    dateInput.value = keep.date || '';
    if (!dateInput.value) {
        const tr = getCurrentTrack();
        if (tr && tr.date) dateInput.value = tr.date;
    }
    if (dateInput.value) {
        const p = dateInput.value.split('-').map(Number);
        if (p.length === 3 && p[0] && p[1]) {
            store.calendarSelected = dateInput.value;
            store.calendarCursor = { year: p[0], month: p[1] - 1 };
        }
    }

    const badge = document.getElementById('currentSeasonBadge');
    if (badge) badge.textContent = scheduleData.season || '—';

    refreshSelectors();
    refreshGarageButton();
    refreshLicenseSummary();
    renderDurationChips();
    refreshTimeslots({ autoPick: false });
    renderCalendar();
    renderSessions();
    updateStats();
    if (state.picker) renderPicker(true);
    saveUiState();
    return true;
}

export async function refreshScheduleData() {
    if (store.scheduleRefreshing) return;
    store.scheduleRefreshing = true;
    setScheduleRefreshBtn('Обновление…', true);
    try {
        const ok = await reloadScheduleData(true);
        if (!ok) throw new Error('не удалось прочитать schedule.json');
        showToast('Расписание обновлено', 'Данные перечитаны из schedule.json на сайте');
    } catch (e) {
        alert('Не удалось обновить расписание: ' + (e && e.message ? e.message : e));
    } finally {
        store.scheduleRefreshing = false;
        setScheduleRefreshBtn('Обновить расписание', false);
    }
}
