// Календарь плана: отображение месяца/недели, выбор даты и синхронизация с полем даты.
import { store, state } from '../core/store.js';
import { CATEGORY_META, MONTH_NOM, MONTH_GEN, WEEKDAY_FULL, WEEKDAY_SHORT, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { esc, parseIsoLocal, todayIso, isoLocal, getNoun, isIsoDate, isDateInTrackWeek, isTrackWeekClosed, isDayPast, formatWeekRange, imgTag } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { dateInput } from '../core/dom.js';
import { findSeriesForSession, getCurrentTrack, getCurrentSeries, getCurrentCar, getSeriesImage, generateSlotsForDate } from '../domain/schedule.js';
import { recWeekForDate, formatRaceLength } from '../domain/recommendations.js';
import { getTrackBase, licenseRequiredText } from '../domain/garage.js';
import { saveUiState, saveCalendarOpen, saveCalendarView } from '../services/storage.js';
import { refreshTimeslots } from './timeslots.js';

// Понедельник недели, содержащей указанную ISO-дату (сетка месячного вида).
function mondayOf(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return d;
}

// iRacing-неделя: со вторника по понедельник включительно
// (этапы сезона стартуют во вторник; вт = 0, ..., пн = 6).
function iracingWeekStart(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - (d.getDay() + 5) % 7);
    return d;
}

// Подпись недели с типографическим выделением чисел, месяцев и года.
function formatWeekLabelHtml(weekStart) {
    const weekEnd = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 6);
    const day = d => `<b class="cal-range-day">${d.getDate()}</b>`;
    const mon = d => `<span class="cal-range-mon">${MONTH_GEN[d.getMonth()]}</span>`;
    return `${day(weekStart)} ${mon(weekStart)}<span class="cal-range-sep">–</span>` +
        `${day(weekEnd)} ${mon(weekEnd)}<span class="cal-range-year">${weekEnd.getFullYear()}</span>`;
}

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
    if (view === 'week') store.weekCursor = weekAnchorIso();
    if (view === 'day' && !isIsoDate(store.dayCursor)) store.dayCursor = weekAnchorIso();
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
    ensureCalendarOpen();
    if (store.calendarView === 'day') {
        const base = parseIsoLocal(dayAnchorIso());
        if (isNaN(base.getTime())) return;
        base.setDate(base.getDate() + delta);
        store.dayCursor = isoLocal(base);
        renderCalendar();
        return;
    }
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

export function calApplyDay(iso) {
    store.calendarSelected = iso;
    dateInput.value = iso;
    const p = iso.split('-').map(Number);
    store.calendarCursor = { year: p[0], month: p[1] - 1 };
    store.weekCursor = iso;
    store.dayCursor = iso;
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
    if (isIsoDate(dateInput.value)) { store.weekCursor = dateInput.value; store.dayCursor = dateInput.value; }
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
    const availEl = document.getElementById('calAvailInfo');
    if (availEl) {
        if (availTrack) {
            availEl.hidden = false;
            const series = getCurrentSeries();
            const car = getCurrentCar();
            const seriesImg = (series && getSeriesImage(series)) || null;
            const trackImg = store.trackImageMap.get(getTrackBase(availTrack)) || availTrack.image || null;
            const carImg = car ? (store.carImageMap.get(car.name) || car.image || null) : null;
            const trackWeekStartIso = isoLocal(iracingWeekStart(availTrack.date));
            const curWeekStartIso = isoLocal(iracingWeekStart(todayIso()));
            const weekState = isTrackWeekClosed(availTrack.date)
                ? 'неделя прошла'
                : (trackWeekStartIso === curWeekStartIso ? 'текущая неделя' : 'будущая неделя');
            const stagePlanned = series
                ? sessions.filter(x => isDateInTrackWeek(x.date, availTrack) && x.series === series.series).length
                : 0;
            const facts = [];
            const trackLen = formatRaceLength(availTrack.length);
            if (trackLen) facts.push(`Дистанция: <b>${esc(trackLen)}</b>`);
            if (series) facts.push(`Настройки: <b>${series.fixed ? 'Fixed' : 'открытые'}</b>`);
            if (series && series.license) facts.push(`Лицензия: <b>${esc(licenseRequiredText(series.license))}</b>`);
            if (series && (series.cars || []).length > 1) facts.push(`<b>Мультикласс</b>`);
            availEl.innerHTML =
                `<div class="session-thumbs cal-avail-thumbs">` +
                    `<div class="sess-thumb" title="Серия: ${esc(series ? series.series : '')}">${imgTag(seriesImg, PLACEHOLDER_CAR, '')}<span>Серия</span></div>` +
                    `<div class="sess-thumb" title="Трасса: ${esc(availTrack.track)}">${imgTag(trackImg, PLACEHOLDER_TRACK, '')}<span>Трасса</span></div>` +
                    (car ? `<div class="sess-thumb" title="Машина: ${esc(car.name)}">${imgTag(carImg, PLACEHOLDER_CAR, '')}<span>Машина</span></div>` : '') +
                `</div>` +
                `<div class="cal-avail-main"><span class="cal-avail-text">` +
                    `<span class="cal-avail-label">Текущий выбор</span>` +
                    (series ? `<span class="cal-avail-series">${esc(series.series)}</span>` : '') +
                    `<span class="cal-avail-track">${car ? `<b>${esc(car.name)}</b> • ` : ''}${esc(availTrack.track)}</span>` +
                    `<span class="cal-avail-meta">неделя ${esc(availTrack.week)} · ${esc(formatWeekRange(availTrack.date))} · ${weekState}` +
                        (stagePlanned ? ` · запланировано ${stagePlanned} ${getNoun(stagePlanned, 'заезд', 'заезда', 'заездов')}` : '') + `</span>` +
                    (facts.length ? `<span class="cal-avail-facts">${facts.join(' · ')}</span>` : '') +
                `</span></div>` +
                `<button type="button" class="cal-avail-link" onclick="calGoToTrackWeek()">К неделе</button>`;
        } else {
            availEl.hidden = true;
            availEl.innerHTML = '';
        }
    }

    // Диапазон отображаемых дней: месяц, неделя или один день.
    let start, days;
    const today = todayIso();
    // Текущая iRacing-неделя (вт–пн) — зелёная; неделя выбранного этапа — жёлтый пунктир.
    // Этап (серия+трасса) добавляется только в свою неделю, тренировки — где угодно.
    const curMon = iracingWeekStart(today);
    const curSun = new Date(curMon); curSun.setDate(curMon.getDate() + 6);
    const inCurrentWeek = iso => iso >= isoLocal(curMon) && iso <= isoLocal(curSun);
    const trackMon = (availTrack && isIsoDate(availTrack.date)) ? iracingWeekStart(availTrack.date) : null;
    const trackSun = trackMon ? new Date(trackMon) : null;
    if (trackSun) trackSun.setDate(trackMon.getDate() + 6);
    const trackIsCurrentWeek = trackMon && isoLocal(trackMon) === isoLocal(curMon);
    const isTrainingMode = state.sessionKind === 'training';
    const inTrackWeekMark = iso => !isTrainingMode && !trackIsCurrentWeek && availTrack
        && isDateInTrackWeek(iso, availTrack);
    const wdRow = document.querySelector('#calBody .cal-weekdays');
    grid.classList.remove('agenda', 'dayview');
    if (view === 'week') {
        start = iracingWeekStart(weekAnchorIso());
        if (!start) start = new Date(year, month, 1);
        days = 7;
        grid.classList.add('agenda');
        if (wdRow) wdRow.style.display = 'none';
    } else if (view === 'day') {
        grid.classList.add('dayview');
        if (wdRow) wdRow.style.display = 'none';
        const iso = dayAnchorIso();
        const d0 = parseIsoLocal(iso);
        const list = byDate.get(iso) || [];
        const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
        const canAdd = inWeek && !isTrackWeekClosed(iso) && !isDayPast(iso);
        const events = list.map(x => {
            const meta = x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
            const s = findSeriesForSession(x);
            const img = s ? (s.image || '') : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
            return `<div class="ca-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}${x.completed ? ' • выполнено' : ''} — нажмите для подробностей, перетащите на другой день, чтобы скопировать" onclick="openSessionDetails(${x.id}, event)">` +
                (img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '') +
                (x.time ? `<span class="ca-time">${esc(x.time)}</span>` : '') +
                `<span class="ca-info"><b>${esc(x.series)}</b><span>${esc(x.car)} • ${esc(x.track)}</span></span>` +
                (x.completed ? `<span class="ca-done">${icon('check')}</span>` : '') +
                `</div>`;
        }).join('');
        // Таймслоты выбранной серии на этот день — клик добавляет заезд на это время.
        const isTraining = state.sessionKind === 'training';
        const slots = (canAdd && !isTraining) ? generateSlotsForDate(getCurrentSeries(), iso) : [];
        const slotsHtml = !canAdd
            ? `<div class="cal-slots-empty">${inWeek && isTrackWeekClosed(iso) ? 'Эта неделя уже прошла — добавлять заезды больше нельзя.' : isDayPast(iso) ? 'Этот день уже прошёл — добавлять заезды нельзя.' : availTrack ? 'Этот день вне недели выбранного этапа — выберите другой день.' : 'Выберите этап (серию и трассу), чтобы планировать заезды.'}</div>`
            : slots.length
                ? `<div class="cal-slots">` +
                    slots.map(sl => `<button class="cal-slot" title="Добавить заезд в ${esc(sl.local)} (UTC ${esc(sl.utc)})" onclick="calAddAtTime('${iso}','${sl.local}', event)">${icon('plus')}<span>${esc(sl.local)}</span></button>`).join('') +
                    `<button class="cal-slot own" title="Добавить заезд с временем, выбранным в панели слева" onclick="calAddOnDay('${iso}', event)">${icon('clock')}<span>Своё время</span></button>` +
                `</div>`
                : `<div class="cal-slots-empty">${isTraining ? 'Тренировка трассы — укажите время в панели слева.' : 'У серии нет регулярных таймслотов на этот день — укажите время в панели слева.'}</div>` +
                  `<div class="cal-slots"><button class="cal-slot own" title="Добавить выбранный заезд на этот день" onclick="calAddOnDay('${iso}', event)">${icon('plus')}<span>Добавить заезд</span></button></div>`;
        grid.innerHTML = `<div class="cal-day-view${iso === today ? ' today' : ''}">
            <div class="cal-dv-planner">
                <div class="cal-dv-head">
                    <div class="cal-dv-title">${icon('clock')} Запланировать на время</div>
                    <button class="cal-dv-recs" title="Открыть доступные серии для этого дня" onclick="calSelectDay('${iso}')">${icon('trophy')} Доступные серии</button>
                </div>
                ${slotsHtml}
            </div>
            <div class="cal-dv-planner">
                <div class="cal-dv-title">${icon('trophy')} Заезды дня</div>
                <div class="cal-dv-sessions">${events || `<div class="ca-empty">Заездов пока нет — выберите таймслот выше или <button class="cal-dv-recs inline" onclick="calSelectDay('${iso}')">подберите серию</button></div>`}</div>
            </div>
        </div>`;
        return;
    } else {
        const first = new Date(year, month, 1);
        const offset = (first.getDay() + 6) % 7; // неделя с понедельника
        start = new Date(year, month, 1 - offset);
        days = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
        grid.classList.remove('agenda');
        if (wdRow) wdRow.style.display = '';
    }

    const maxEvents = view === 'week' ? 99 : 3;

    // Недельный вид — «агенда»: строка на день, заезды — широкими строками.
    if (view === 'week') {
        let ag = '';
        for (let i = 0; i < days; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const iso = isoLocal(d);
            const list = byDate.get(iso) || [];
            const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
            const canAdd = inWeek && !isTrackWeekClosed(iso) && !isDayPast(iso);
            const locked = isDayPast(iso) || (inWeek && !canAdd);
            const cls = ['cal-agenda-day',
                iso === today ? 'today' : '',
                iso === calendarSelected ? 'selected' : '',
                canAdd ? 'can-add' : '',
                inCurrentWeek(iso) ? 'cur-week' : '',
                inTrackWeekMark(iso) ? 'possible' : '',
                locked ? 'locked' : ''].filter(Boolean).join(' ');
            const events = list.map(x => {
                const meta = x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
                const s = findSeriesForSession(x);
                const img = s ? (s.image || '') : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
                return `<div class="ca-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}${x.completed ? ' • выполнено' : ''} — нажмите для подробностей, перетащите на другой день, чтобы скопировать" onclick="openSessionDetails(${x.id}, event)">` +
                    (img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '') +
                    (x.time ? `<span class="ca-time">${esc(x.time)}</span>` : '') +
                    `<span class="ca-info"><b>${esc(x.series)}</b><span>${esc(x.car)} • ${esc(x.track)}</span></span>` +
                    (x.completed ? `<span class="ca-done">${icon('check')}</span>` : '') +
                    `</div>`;
            }).join('');
            ag += `<div class="${cls}" data-date="${iso}" ${locked ? `title="Неделя уже идёт или прошла — добавление недоступно"` : `onclick="calSelectDay('${iso}')"`}>
                <div class="ca-day"><span class="ca-wd">${WEEKDAY_SHORT[d.getDay()]}</span><span class="ca-num">${d.getDate()}</span><span class="ca-mon">${MONTH_GEN[d.getMonth()].slice(0, 3).toLowerCase()}</span></div>
                <div class="ca-events">${events || '<div class="ca-empty">Нет заездов</div>'}</div>
                ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}<span class="cal-add-label">Добавить</span></button>` : ''}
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
        const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
        const canAdd = inWeek && !isTrackWeekClosed(iso) && !isDayPast(iso);
        const locked = isDayPast(iso) || (inWeek && !canAdd);
        const cls = ['cal-cell',
            d.getMonth() !== month && view === 'month' ? 'other' : '',
            (wd === 0 || wd === 6) ? 'weekend' : '',
            iso === today ? 'today' : '',
            iso === calendarSelected ? 'selected' : '',
            canAdd ? 'can-add' : '',
            inCurrentWeek(iso) ? 'cur-week' : '',
            inTrackWeekMark(iso) ? 'possible' : '',
            locked ? 'locked' : '',
            list.length ? 'has-events' : ''].filter(Boolean).join(' ');
        const events = list.slice(0, maxEvents).map(x => {
            const meta = x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
            const s = findSeriesForSession(x);
            const img = s ? (s.image || '') : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
            return `<div class="cal-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)} — нажмите для подробностей, перетащите на другой день, чтобы скопировать" onclick="openSessionDetails(${x.id}, event)">` +
                (img ? `<img class="cal-ev-thumb" src="${esc(img)}" alt="" loading="lazy">` : '') +
                (x.time ? `<span class="cal-ev-time">${esc(x.time)}</span>` : '') +
                `<span class="cal-ev-name">${esc(x.series)}</span></div>`;
        }).join('');
        const more = list.length > maxEvents ? `<div class="cal-more">ещё ${list.length - maxEvents}</div>` : '';
        html += `<div class="${cls}" data-date="${iso}" ${locked ? `title="Неделя уже идёт или прошла — добавление недоступно"` : `onclick="calSelectDay('${iso}')"`}>
            <div class="cal-cell-head"><span class="cal-daynum">${d.getDate()}</span>${iso === today ? '<span class="cal-today-tag">сегодня</span>' : ''}
            ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}</button>` : ''}</div>
            <div class="cal-events">${events}${more}</div></div>`;
    }
    grid.innerHTML = html;
}
