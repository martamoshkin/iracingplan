// Календарь плана: отображение месяца, выбор даты и синхронизация с полем даты.
import { store } from '../core/store.js';
import { CATEGORY_META, MONTH_NOM, MONTH_GEN, WEEKDAY_FULL } from '../core/config.js';
import { esc, parseIsoLocal, todayIso, isoLocal, getNoun, isIsoDate, isDateInTrackWeek, formatWeekRange } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { dateInput } from '../core/dom.js';
import { findSeriesForSession, getCurrentTrack } from '../domain/schedule.js';
import { saveUiState } from '../services/storage.js';
import { refreshTimeslots } from './timeslots.js';

export function calShiftMonth(delta) {
    const cursor = store.calendarCursor;
    if (!cursor) return;
    const d = new Date(cursor.year, cursor.month + delta, 1);
    store.calendarCursor = { year: d.getFullYear(), month: d.getMonth() };
    renderCalendar();
}

export function calGoToday() {
    const n = new Date();
    store.calendarCursor = { year: n.getFullYear(), month: n.getMonth() };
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
    refreshTimeslots({ autoPick: true });
    renderCalendar();
    saveUiState();
}

export function renderCalendar() {
    const grid = document.getElementById('calGrid');
    const cursor = store.calendarCursor;
    if (!grid || !cursor) return;
    const { year, month } = cursor;
    document.getElementById('calMonthLabel').textContent = `${MONTH_NOM[month]} ${year}`;

    const sessions = store.sessions;
    const calendarSelected = store.calendarSelected;
    const info = document.getElementById('calSelectedInfo');
    if (calendarSelected) {
        const d = parseIsoLocal(calendarSelected);
        const n = sessions.filter(x => x.date === calendarSelected).length;
        info.innerHTML = isNaN(d.getTime()) ? '' :
            `Выбрано: <b>${d.getDate()} ${MONTH_GEN[d.getMonth()]}, ${WEEKDAY_FULL[d.getDay()]}</b>` +
            (n ? ` • ${n} ${getNoun(n, 'заезд', 'заезда', 'заездов')}` : '');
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
            availEl.innerHTML = `<span class="cal-avail-main">${icon('flag')}<span>Можно добавить: <b>${esc(availTrack.track)}</b> · неделя ${esc(availTrack.week)} · ${esc(formatWeekRange(availTrack.date))}</span></span>` +
                `<button type="button" class="cal-avail-link" onclick="calGoToTrackWeek()">К неделе</button>`;
        } else {
            availEl.hidden = true;
            availEl.innerHTML = '';
        }
    }

    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7; // неделя с понедельника
    const start = new Date(year, month, 1 - offset);
    const weeks = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7);
    const today = todayIso();
    let html = '';
    for (let i = 0; i < weeks * 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoLocal(d);
        const list = byDate.get(iso) || [];
        const wd = d.getDay();
        const canAdd = !!availTrack && isDateInTrackWeek(iso, availTrack);
        const cls = ['cal-cell',
            d.getMonth() !== month ? 'other' : '',
            (wd === 0 || wd === 6) ? 'weekend' : '',
            iso === today ? 'today' : '',
            iso === calendarSelected ? 'selected' : '',
            canAdd ? 'can-add' : '',
            list.length ? 'has-events' : ''].filter(Boolean).join(' ');
        const events = list.slice(0, 3).map(x => {
            const meta = CATEGORY_META[x.category] || { color: '#71717a' };
            const s = findSeriesForSession(x);
            const img = s ? (s.image || '') : '';
            return `<div class="cal-event${x.completed ? ' done' : ''}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}">` +
                (img ? `<img class="cal-ev-thumb" src="${esc(img)}" alt="" loading="lazy">` : '') +
                (x.time ? `<span class="cal-ev-time">${esc(x.time)}</span>` : '') +
                `<span class="cal-ev-name">${esc(x.series)}</span></div>`;
        }).join('');
        const more = list.length > 3 ? `<div class="cal-more">ещё ${list.length - 3}</div>` : '';
        html += `<div class="${cls}" onclick="calSelectDay('${iso}')">
            <div class="cal-cell-head"><span class="cal-daynum">${d.getDate()}</span>${iso === today ? '<span class="cal-today-tag">сегодня</span>' : ''}
            ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}</button>` : ''}</div>
            <div class="cal-events">${events}${more}</div></div>`;
    }
    grid.innerHTML = html;
}
