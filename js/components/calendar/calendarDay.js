// Дневной вид календаря: таймслоты серии и заезды выбранного дня.
import { store, state } from '../../core/store.js';
import { esc, isDateInTrackWeek, isTrackWeekClosed, isDayPast } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { getCurrentSeries, generateSlotsForDate, findSeriesForSession } from '../../domain/schedule.js';
import { parseRaceLength } from '../../domain/raceStrategy.js';
import { sessionDayEventHtml } from './calendarEvents.js';

const DEFAULT_SESSION_MINUTES = 60; // запасная длительность, если дистанция не задана в минутах

function timeToMinutes(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    if (!m) return null;
    const h = Number(m[1]), mm = Number(m[2]);
    if (h > 23 || mm > 59) return null;
    return h * 60 + mm;
}

function raceMinutes(lengthStr) {
    const len = parseRaceLength(lengthStr);
    if (len && len.kind === 'time' && Number.isFinite(len.minutes) && len.minutes > 0) return len.minutes;
    return DEFAULT_SESSION_MINUTES;
}

function sessionMinutes(session) {
    if (!session || session.kind === 'training') return DEFAULT_SESSION_MINUTES;
    const s = findSeriesForSession(session);
    const t = s && session.week ? (s.tracks || []).find(tk => Number(tk.week) === Number(session.week)) : null;
    return raceMinutes(t && t.length);
}

// Пересекаются ли интервалы двух заездов (занят слот или наложился на другой заезд).
function intervalsOverlap(aStart, aLen, bStart, bLen) {
    return aStart < bStart + bLen && bStart < aStart + aLen;
}

export function renderDaySlots(iso, availTrack) {
    const isTraining = state.sessionKind === 'training';
    if (isTraining) return { slots: [], html: '' };
    const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
    const canAdd = inWeek && !isTrackWeekClosed(iso) && !isDayPast(iso);
    const emptyHtml = text => `<div class="cal-slots-empty">${icon('circle-help')}<span>${text}</span></div>`;
    const notAvailableText = inWeek && isTrackWeekClosed(iso)
        ? 'Эта неделя уже прошла — добавлять заезды больше нельзя.'
        : isDayPast(iso)
            ? 'Этот день уже прошёл — добавлять заезды нельзя.'
            : !availTrack
                ? 'Выберите этап (серию и трассу), чтобы планировать заезды.'
                : '';
    if (!canAdd) return { slots: [], html: notAvailableText ? emptyHtml(notAvailableText) : '' };
    const series = getCurrentSeries();
    const slots = generateSlotsForDate(series, iso);
    if (!slots.length) return { slots, html: emptyHtml('У серии нет регулярных таймслотов на этот день.') };
    // Занятые и пересекающиеся с уже запланированными заездами слоты блокируем.
    const daySessions = store.sessions
        .filter(x => x.date === iso && timeToMinutes(x.time) != null)
        .map(x => ({ ...x, start: timeToMinutes(x.time), len: sessionMinutes(x) }));
    const slotLen = raceMinutes(availTrack && availTrack.length);
    const slotConflicts = sl => {
        const start = timeToMinutes(sl.local);
        if (start == null) return [];
        return daySessions.filter(x => intervalsOverlap(start, slotLen, x.start, x.len));
    };
    const html = `<div class="cal-slots">` +
        slots.map(sl => {
            const conflicts = slotConflicts(sl);
            if (conflicts.length) {
                const busyTitle = conflicts
                    .map(x => `${x.time}${x.series ? ' — ' + x.series : ''}`)
                    .join('; ');
                return `<button class="cal-slot busy" disabled title="Время занято или пересекается с заездом: ${esc(busyTitle)}">${icon('lock')}<span>${esc(sl.local)}</span></button>`;
            }
            return `<button class="cal-slot" title="Добавить заезд в ${esc(sl.local)} (UTC ${esc(sl.utc)})" onclick="calAddAtTime('${iso}','${sl.local}', event)">${icon('plus')}<span>${esc(sl.local)}</span></button>`;
        }).join('') +
        `</div>`;
    return { slots, html };
}

export function renderCalendarDay(grid, { iso, today, list, availTrack, daySlots }) {
    const events = list.map(x => sessionDayEventHtml(x)).join('');
    const isTraining = state.sessionKind === 'training';
    // Слоты серии показываются в карточке «Текущий выбор»; в панели дня
    // остаётся только ручное время для тренировки или подсказка без выбора этапа.
    const ownTimeBtn = `<button class="cal-slot own" title="Добавить тренировку с временем, выбранным в панели слева" onclick="calAddOnDay('${iso}', event)">${icon('clock')}<span>Своё время</span></button>`;
    const emptyHtml = text => `<div class="cal-slots-empty">${icon('circle-help')}<span>${text}</span></div>`;
    const fallbackSlotsHtml = isTraining
        ? emptyHtml('Тренировка трассы — укажите время в панели слева.') +
          `<div class="cal-slots">${ownTimeBtn}</div>`
        : (!availTrack && daySlots ? daySlots.html : '');
    const anySlots = isTraining || !!(daySlots && daySlots.slots.length);
    grid.innerHTML = `<div class="cal-day-view${iso === today ? ' today' : ''}">
        <div class="cal-dv-planner">
            <div class="cal-dv-head">
                <div class="cal-dv-title">${icon('flag')} Заезды дня</div>
                <button class="cal-dv-recs" title="Открыть доступные серии для этого дня" onclick="calSelectDay('${iso}')">${icon('trophy')} Доступные серии</button>
            </div>
            ${fallbackSlotsHtml ? `<div class="cal-dv-slots">${fallbackSlotsHtml}</div>` : ''}
            ${events ? `<div class="cal-dv-sub cal-dv-sub-plan">${icon('calendar')} В плане на день</div>` : ''}
            <div class="cal-dv-sessions">${events || `<div class="cal-dv-empty">
                <span class="cal-dv-empty-ico">${icon('flag')}</span>
                <b>Пока нет заездов</b>
                <span>${anySlots ? 'Выберите таймслот выше, чтобы запланировать заезд.' : 'На этот день ничего не запланировано.'}</span>
            </div>`}</div>
        </div>
    </div>`;
}
