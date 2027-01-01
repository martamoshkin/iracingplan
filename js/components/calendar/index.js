// Календарь плана: выбор даты, переключение видов и синхронизация с полем даты.
// Рендер видов вынесен в calendarDay/Week/Month, баннер — в calendarBanner.
import { store, state } from '../../core/store.js';
import { MONTH_NOM, MONTH_GEN, WEEKDAY_FULL, WEEKDAY_SHORT } from '../../core/config.js';
import { esc, parseIsoLocal, todayIso, isoLocal, getNoun, isIsoDate, isDateInTrackWeek, formatWeekRange } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { dateInput } from '../../core/dom.js';
import { getCurrentTrack } from '../../domain/schedule.js';
import { recWeekForDate } from '../../domain/recommendations.js';
import { saveUiState, saveCalendarOpen, saveCalendarView } from '../../services/storage.js';
import { refreshTimeslots } from '../timeslots.js';
import { iracingWeekStart, formatWeekLabelHtml } from './calendarDates.js';
import { renderCalendarBanner } from './calendarBanner.js';
import { renderCalendarDay, renderDaySlots } from './calendarDay.js';
import { renderCalendarWeek } from './calendarWeek.js';
import { renderCalendarMonth } from './calendarMonth.js';

// Дата, от которой строится недельный вид.
function weekAnchorIso() {
    if (isIsoDate(store.weekCursor)) return store.weekCursor;
    if (isIsoDate(store.calendarSelected)) return store.calendarSelected;
    if (isIsoDate(dateInput.value)) return dateInput.value;
    return todayIso();
}

// Дата, которую показывает дневной вид.
function dayAnchorIso() {
    if (isIsoDate(store.dayCursor)) return store.dayCursor;
    if (isIsoDate(store.calendarSelected)) return store.calendarSelected;
    if (isIsoDate(dateInput.value)) return dateInput.value;
    return todayIso();
}

// Если календарь свёрнут — раскрываем его (клики по управлению вид были намеренными).
function ensureCalendarOpen() {
    if (store.calendarOpen) return;
    store.calendarOpen = true;
    applyCalendarOpen();
    saveCalendarOpen();
}

export function calSetView(view) {
    if (view !== 'month' && view !== 'week' && view !== 'day') return;
    ensureCalendarOpen();
    if (store.calendarView === view) { renderCalendar(); return; }
    store.calendarView = view;
    if (view === 'week') {
        store.weekCursor = isIsoDate(store.calendarSelected)
            ? store.calendarSelected
            : (isIsoDate(store.weekCursor) ? store.weekCursor : weekAnchorIso());
    }
    if (view === 'day') {
        store.dayCursor = isIsoDate(store.calendarSelected)
            ? store.calendarSelected
            : (isIsoDate(store.dayCursor) ? store.dayCursor : weekAnchorIso());
    }
    saveCalendarView();
    saveUiState();
    renderCalendar();
}

// Сворачивание/разворачивание календаря.
export function applyCalendarOpen() {
    const card = document.getElementById('calendarCard');
    const body = document.getElementById('calBody');
    const btn = document.getElementById('calCollapseBtn');
    if (!card || !body) return;
    const open = !!store.calendarOpen;
    body.hidden = !open;
    card.classList.toggle('closed', !open);
    if (btn) {
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.title = open ? 'Свернуть календарь' : 'Развернуть календарь';
    }
}

export function toggleCalendar() {
    store.calendarOpen = !store.calendarOpen;
    applyCalendarOpen();
    saveCalendarOpen();
}

export function calShiftMonth(delta) {
    ensureCalendarOpen();
    if (store.calendarView === 'day') {
        const base = parseIsoLocal(dayAnchorIso());
        if (isNaN(base.getTime())) return;
        base.setDate(base.getDate() + delta);
        calApplyDay(isoLocal(base));
        return;
    }
    if (store.calendarView === 'week') {
        const base = parseIsoLocal(weekAnchorIso());
        if (isNaN(base.getTime())) return;
        base.setDate(base.getDate() + delta * 7);
        store.weekCursor = isoLocal(base);
        saveUiState();
        renderCalendar();
        return;
    }
    const cursor = store.calendarCursor;
    if (!cursor) return;
    const d = new Date(cursor.year, cursor.month + delta, 1);
    store.calendarCursor = { year: d.getFullYear(), month: d.getMonth() };
    saveUiState();
    renderCalendar();
}

export function calGoToday() {
    ensureCalendarOpen();
    const n = new Date();
    store.calendarCursor = { year: n.getFullYear(), month: n.getMonth() };
    store.weekCursor = isoLocal(n);
    store.dayCursor = isoLocal(n);
    calApplyDay(todayIso());
}

// Выбрать дату начала недели выбранного этапа и показать её месяц в календаре.
export function calGoToTrackWeek() {
    ensureCalendarOpen();
    const track = getCurrentTrack();
    if (!track || !isIsoDate(track.date)) return;
    calApplyDay(track.date);
}

// Единая точка выбора даты: поле ввода, курсоры видов и сохранение UI-состояния
// всегда синхронизированы (пикер, календарь, сайдбар).
export function applySelectedDate(iso) {
    if (!iso || !isIsoDate(iso)) return;
    store.calendarSelected = iso;
    dateInput.value = iso;
    const p = iso.split('-').map(Number);
    store.calendarCursor = { year: p[0], month: p[1] - 1 };
    store.weekCursor = iso;
    store.dayCursor = iso;
    refreshTimeslots({ autoPick: true });
    // Сохраняем дату до рендера: даже если отрисовка упадёт, выбор переживёт перезагрузку.
    saveUiState();
    renderCalendar();
}

export function calApplyDay(iso) {
    applySelectedDate(iso);
}

// Ручное изменение даты в поле ввода: переезжаем в её месяц и обновляем таймслоты.
export function onDateInputChange() {
    if (!dateInput.value) return;
    applySelectedDate(dateInput.value);
}

// Выбрать дату без открытия рекомендаций (клик по заезду в недельном виде).
export function calPickDay(iso) {
    calApplyDay(iso);
}

export function renderCalendar() {
    const grid = document.getElementById('calGrid');
    if (!grid) return;
    const view = ['month', 'week', 'day'].includes(store.calendarView) ? store.calendarView : 'month';
    const cursor = store.calendarCursor;
    // Кнопки вида и подписи
    const mb = document.getElementById('calViewMonthBtn');
    const wb = document.getElementById('calViewWeekBtn');
    const db = document.getElementById('calViewDayBtn');
    if (mb) mb.classList.toggle('active', view === 'month');
    if (wb) wb.classList.toggle('active', view === 'week');
    if (db) db.classList.toggle('active', view === 'day');
    if (!cursor) return;
    const { year, month } = cursor;
    const calMonthLabel = document.getElementById('calMonthLabel');
    if (view === 'week') {
        const ws = iracingWeekStart(weekAnchorIso()) || new Date(year, month, 1);
        const wn = recWeekForDate(weekAnchorIso());
        calMonthLabel.innerHTML =
            `${wn ? `<span class="cal-week-num">Неделя ${wn}</span>` : ''}<span class="cal-week-dates">${formatWeekLabelHtml(ws)}</span>`;
    } else if (view === 'day') {
        const iso = dayAnchorIso();
        const d = parseIsoLocal(iso);
        const wn = recWeekForDate(iso);
        calMonthLabel.innerHTML = `${wn ? `<span class="cal-week-num">Неделя ${wn}</span>` : ''}` +
            (isNaN(d.getTime()) ? `<span class="cal-week-dates">${esc(iso)}</span>`
                : `<span class="cal-week-dates"><b class="cal-range-day">${d.getDate()}</b> ` +
                  `<span class="cal-range-mon">${MONTH_GEN[d.getMonth()]}</span>` +
                  `<span class="cal-range-year">${d.getFullYear()}</span>` +
                  `<span class="cal-range-wd">${WEEKDAY_FULL[d.getDay()]}</span></span>`);
    } else {
        calMonthLabel.innerHTML = `<span class="cal-month-name">${MONTH_NOM[month]}</span>` +
            `<span class="cal-month-year">${year}</span>`;
    }

    const sessions = store.sessions;
    const calendarSelected = store.calendarSelected;
    const info = document.getElementById('calSelectedInfo');
    if (calendarSelected) {
        const d = parseIsoLocal(calendarSelected);
        const n = sessions.filter(x => x.date === calendarSelected).length;
        info.innerHTML = isNaN(d.getTime()) ? '' :
            `<span class="cal-sel-chip cal-sel-chip-btn" title="Выбрать дату" onclick="dpOpenForChip(this)">${icon('calendar')}<b>${d.getDate()} ${MONTH_GEN[d.getMonth()]}, ${WEEKDAY_SHORT[d.getDay()]}</b>` +
            (n ? `<span class="cal-sel-n">${n} ${getNoun(n, 'заезд', 'заезда', 'заездов')}</span>` : '') + `</span>`;
    } else {
        info.innerHTML = '';
    }

    const byDate = new Map();
    sessions.forEach(x => {
        if (!byDate.has(x.date)) byDate.set(x.date, []);
        byDate.get(x.date).push(x);
    });
    byDate.forEach(list => list.sort((a, b) => String(a.time || '').localeCompare(String(b.time || ''))));

    // Доступные для добавления дни недели выбранного этапа.
    const track = getCurrentTrack();
    const availTrack = (track && isIsoDate(track.date)) ? track : null;
    // В дневном виде таймслоты выбранной серии показываем в карточке «Текущий выбор».
    const dayIso = view === 'day' ? dayAnchorIso() : null;
    const daySlots = dayIso ? renderDaySlots(dayIso, availTrack) : null;
    renderCalendarBanner(sessions, availTrack, { daySlotsHtml: (daySlots && availTrack) ? daySlots.html : '' });

    // Диапазон отображаемых дней: месяц, неделя или один день.
    let start, days;
    const today = todayIso();
    // Текущая iRacing-неделя (вт–пн) — зелёная; неделя выбранного этапа — жёлтый пунктир.
    // Этап (серия+трасса) добавляется только в свою неделю, тренировки — где угодно.
    const curMon = iracingWeekStart(today);
    const curSun = new Date(curMon); curSun.setDate(curMon.getDate() + 6);
    const inCurrentWeek = iso => iso >= isoLocal(curMon) && iso <= isoLocal(curSun);
    const trackMon = (availTrack && isIsoDate(availTrack.date)) ? iracingWeekStart(availTrack.date) : null;
    const trackIsCurrentWeek = trackMon && isoLocal(trackMon) === isoLocal(curMon);
    const isTrainingMode = state.sessionKind === 'training';
    const inTrackWeekMark = iso => !isTrainingMode && !trackIsCurrentWeek && availTrack
        && isDateInTrackWeek(iso, availTrack);
    const wdRow = document.querySelector('#calBody .cal-weekdays');
    grid.classList.remove('agenda', 'dayview');
    if (view === 'day') {
        grid.classList.add('dayview');
        if (wdRow) wdRow.style.display = 'none';
        renderCalendarDay(grid, { iso: dayIso, today, list: byDate.get(dayIso) || [], availTrack, daySlots });
        return;
    }
    if (view === 'week') {
        start = iracingWeekStart(weekAnchorIso());
        if (!start) start = new Date(year, month, 1);
        days = 7;
        grid.classList.add('agenda');
        if (wdRow) wdRow.style.display = 'none';
        renderCalendarWeek(grid, { start, days, byDate, today, calendarSelected, availTrack, inCurrentWeek, inTrackWeekMark });
        return;
    }
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7; // неделя с понедельника
    start = new Date(year, month, 1 - offset);
    days = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
    if (wdRow) wdRow.style.display = '';
    renderCalendarMonth(grid, { year, month, start, days, byDate, today, calendarSelected, availTrack, inCurrentWeek, inTrackWeekMark });
}
