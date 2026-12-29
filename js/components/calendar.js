// Календарь плана: отображение месяца/недели, выбор даты и синхронизация с полем даты.
import { store } from '../core/store.js';
import { CATEGORY_META, MONTH_NOM, MONTH_GEN, WEEKDAY_FULL, WEEKDAY_SHORT, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { esc, parseIsoLocal, todayIso, isoLocal, getNoun, isIsoDate, isDateInTrackWeek, formatWeekRange, imgTag } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { dateInput } from '../core/dom.js';
import { findSeriesForSession, getCurrentTrack, getCurrentSeries, getCurrentCar, getSeriesImage } from '../domain/schedule.js';
import { getTrackBase } from '../domain/garage.js';
import { saveUiState, saveCalendarOpen, saveCalendarView } from '../services/storage.js';
import { refreshTimeslots } from './timeslots.js';

// Понедельник недели, содержащей указанную ISO-дату.
function mondayOf(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return d;
}

function formatWeekLabel(monday) {
    const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
    const left = `${monday.getDate()} ${MONTH_GEN[monday.getMonth()]}`;
    const right = sunday.getMonth() === monday.getMonth()
        ? `${sunday.getDate()} ${MONTH_GEN[sunday.getMonth()]}`
        : `${sunday.getDate()} ${MONTH_GEN[sunday.getMonth()]}`;
    return `Неделя: ${left} – ${right} ${sunday.getFullYear()}`;
}

// Дата, от которой строится недельный вид.
function weekAnchorIso() {
    if (isIsoDate(store.weekCursor)) return store.weekCursor;
    if (isIsoDate(store.calendarSelected)) return store.calendarSelected;
    if (isIsoDate(dateInput.value)) return dateInput.value;
    return todayIso();
}

export function calSetView(view) {
    if (view !== 'month' && view !== 'week') return;
    if (store.calendarView === view) { renderCalendar(); return; }
    store.calendarView = view;
    if (view === 'week') store.weekCursor = weekAnchorIso();
    saveCalendarView();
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
    if (store.calendarView === 'week') {
        const base = parseIsoLocal(weekAnchorIso());
        if (isNaN(base.getTime())) return;
        base.setDate(base.getDate() + delta * 7);
        store.weekCursor = isoLocal(base);
        renderCalendar();
        return;
    }
    const cursor = store.calendarCursor;
    if (!cursor) return;
    const d = new Date(cursor.year, cursor.month + delta, 1);
    store.calendarCursor = { year: d.getFullYear(), month: d.getMonth() };
    renderCalendar();
}

export function calGoToday() {
    const n = new Date();
    store.calendarCursor = { year: n.getFullYear(), month: n.getMonth() };
    store.weekCursor = isoLocal(n);
    calApplyDay(todayIso());
}

// Выбрать дату начала недели выбранного этапа и показать её месяц в календаре.
export function calGoToTrackWeek() {
    const track = getCurrentTrack();
    if (!track || !isIsoDate(track.date)) return;
    calApplyDay(track.date);
}

export function calApplyDay(iso) {
    store.calendarSelected = iso;
    dateInput.value = iso;
    const p = iso.split('-').map(Number);
    store.calendarCursor = { year: p[0], month: p[1] - 1 };
    store.weekCursor = iso;
    refreshTimeslots({ autoPick: true });
    renderCalendar();
    saveUiState();
}

// Ручное изменение даты в поле ввода: переезжаем в её месяц и обновляем таймслоты.
export function onDateInputChange() {
    if (!dateInput.value) return;
    store.calendarSelected = dateInput.value;
    const p = dateInput.value.split('-').map(Number);
    if (p.length === 3 && p[0] && p[1]) store.calendarCursor = { year: p[0], month: p[1] - 1 };
    if (isIsoDate(dateInput.value)) store.weekCursor = dateInput.value;
    refreshTimeslots({ autoPick: true });
    renderCalendar();
    saveUiState();
}

// Выбрать дату без открытия рекомендаций (клик по заезду в недельном виде).
export function calPickDay(iso) {
    calApplyDay(iso);
}

export function renderCalendar() {
    const grid = document.getElementById('calGrid');
    if (!grid) return;
    const view = store.calendarView === 'week' ? 'week' : 'month';
    const cursor = store.calendarCursor;
    // Кнопки вида и подписи
    const mb = document.getElementById('calViewMonthBtn');
    const wb = document.getElementById('calViewWeekBtn');
    if (mb) mb.classList.toggle('active', view === 'month');
    if (wb) wb.classList.toggle('active', view === 'week');
    if (!cursor) return;
    const { year, month } = cursor;
    document.getElementById('calMonthLabel').textContent = view === 'week'
        ? formatWeekLabel(mondayOf(weekAnchorIso()) || new Date(year, month, 1))
        : `${MONTH_NOM[month]} ${year}`;

    const sessions = store.sessions;
    const calendarSelected = store.calendarSelected;
    const info = document.getElementById('calSelectedInfo');
    if (calendarSelected) {
        const d = parseIsoLocal(calendarSelected);
        const n = sessions.filter(x => x.date === calendarSelected).length;
        info.innerHTML = isNaN(d.getTime()) ? '' :
            `<span class="cal-sel-chip">${icon('calendar')}<b>${d.getDate()} ${MONTH_GEN[d.getMonth()]}, ${WEEKDAY_FULL[d.getDay()]}</b></span>` +
            (n ? `<span class="cal-sel-chip cal-sel-sessions">${icon('trophy')}${n} ${getNoun(n, 'заезд', 'заезда', 'заездов')}</span>` : '');
    } else {
        info.textContent = 'Нажмите на день, чтобы выбрать дату';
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
    const availEl = document.getElementById('calAvailInfo');
    if (availEl) {
        if (availTrack) {
            availEl.hidden = false;
            const series = getCurrentSeries();
            const car = getCurrentCar();
            const seriesImg = (series && getSeriesImage(series)) || null;
            const trackImg = store.trackImageMap.get(getTrackBase(availTrack)) || availTrack.image || null;
            const carImg = car ? (store.carImageMap.get(car.name) || car.image || null) : null;
            availEl.innerHTML =
                `<div class="session-thumbs cal-avail-thumbs">` +
                    `<div class="sess-thumb" title="Серия: ${esc(series ? series.series : '')}">${imgTag(seriesImg, PLACEHOLDER_CAR, '')}<span>Серия</span></div>` +
                    `<div class="sess-thumb" title="Трасса: ${esc(availTrack.track)}">${imgTag(trackImg, PLACEHOLDER_TRACK, '')}<span>Трасса</span></div>` +
                    (car ? `<div class="sess-thumb" title="Машина: ${esc(car.name)}">${imgTag(carImg, PLACEHOLDER_CAR, '')}<span>Машина</span></div>` : '') +
                `</div>` +
                `<div class="cal-avail-main"><span class="cal-avail-text">` +
                    `<span class="cal-avail-label">Можно добавить</span>` +
                    (series ? `<span class="cal-avail-series">${esc(series.series)}</span>` : '') +
                    `<span class="cal-avail-track">${car ? `<b>${esc(car.name)}</b> • ` : ''}${esc(availTrack.track)}</span>` +
                    `<span class="cal-avail-meta">неделя ${esc(availTrack.week)} · ${esc(formatWeekRange(availTrack.date))}</span>` +
                `</span></div>` +
                `<button type="button" class="cal-avail-link" onclick="calGoToTrackWeek()">К неделе</button>`;
        } else {
            availEl.hidden = true;
            availEl.innerHTML = '';
        }
    }

    // Диапазон отображаемых дней: месяц или одна неделя.
    let start, days;
    const wdRow = document.querySelector('#calBody .cal-weekdays');
    if (view === 'week') {
        start = mondayOf(weekAnchorIso());
        if (!start) start = new Date(year, month, 1);
        days = 7;
        grid.classList.add('agenda');
        if (wdRow) wdRow.style.display = 'none';
    } else {
        const first = new Date(year, month, 1);
        const offset = (first.getDay() + 6) % 7; // неделя с понедельника
        start = new Date(year, month, 1 - offset);
        days = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
        grid.classList.remove('agenda');
        if (wdRow) wdRow.style.display = '';
    }

    const today = todayIso();
    const maxEvents = view === 'week' ? 99 : 3;

    // Недельный вид — «агенда»: строка на день, заезды — широкими строками.
    if (view === 'week') {
        let ag = '';
        for (let i = 0; i < days; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const iso = isoLocal(d);
            const list = byDate.get(iso) || [];
            const canAdd = !!availTrack && isDateInTrackWeek(iso, availTrack);
            const cls = ['cal-agenda-day',
                iso === today ? 'today' : '',
                iso === calendarSelected ? 'selected' : '',
                canAdd ? 'can-add' : ''].filter(Boolean).join(' ');
            const events = list.map(x => {
                const meta = x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
                const s = findSeriesForSession(x);
                const img = s ? (s.image || '') : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
                return `<div class="ca-event${x.completed ? ' done' : ''}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}${x.completed ? ' • выполнено' : ''}" onclick="calPickDay('${iso}')">` +
                    (img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '') +
                    (x.time ? `<span class="ca-time">${esc(x.time)}</span>` : '') +
                    `<span class="ca-info"><b>${esc(x.series)}</b><span>${esc(x.car)} • ${esc(x.track)}</span></span>` +
                    (x.completed ? `<span class="ca-done">${icon('check')}</span>` : '') +
                    `</div>`;
            }).join('');
            ag += `<div class="${cls}" onclick="calSelectDay('${iso}')">
                <div class="ca-day"><span class="ca-wd">${WEEKDAY_SHORT[d.getDay()]}</span><span class="ca-num">${d.getDate()}</span><span class="ca-mon">${MONTH_GEN[d.getMonth()].slice(0, 3).toLowerCase()}</span></div>
                <div class="ca-events">${events || '<div class="ca-empty">Нет заездов</div>'}</div>
                ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}</button>` : ''}
            </div>`;
        }
        grid.innerHTML = ag;
        return;
    }

    let html = '';
    for (let i = 0; i < days; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoLocal(d);
        const list = byDate.get(iso) || [];
        const wd = d.getDay();
        const canAdd = !!availTrack && isDateInTrackWeek(iso, availTrack);
        const cls = ['cal-cell',
            d.getMonth() !== month && view === 'month' ? 'other' : '',
            (wd === 0 || wd === 6) ? 'weekend' : '',
            iso === today ? 'today' : '',
            iso === calendarSelected ? 'selected' : '',
            canAdd ? 'can-add' : '',
            list.length ? 'has-events' : ''].filter(Boolean).join(' ');
        const events = list.slice(0, maxEvents).map(x => {
            const meta = x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
            const s = findSeriesForSession(x);
            const img = s ? (s.image || '') : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
            return `<div class="cal-event${x.completed ? ' done' : ''}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}">` +
                (img ? `<img class="cal-ev-thumb" src="${esc(img)}" alt="" loading="lazy">` : '') +
                (x.time ? `<span class="cal-ev-time">${esc(x.time)}</span>` : '') +
                `<span class="cal-ev-name">${esc(x.series)}</span></div>`;
        }).join('');
        const more = list.length > maxEvents ? `<div class="cal-more">ещё ${list.length - maxEvents}</div>` : '';
        html += `<div class="${cls}" onclick="calSelectDay('${iso}')">
            <div class="cal-cell-head"><span class="cal-daynum">${d.getDate()}</span>${iso === today ? '<span class="cal-today-tag">сегодня</span>' : ''}
            ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}</button>` : ''}</div>
            <div class="cal-events">${events}${more}</div></div>`;
    }
    grid.innerHTML = html;
}
