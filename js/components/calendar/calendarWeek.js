// Недельный вид календаря — «агенда»: строка на день, заезды широкими строками.
import { MONTH_GEN, WEEKDAY_SHORT } from '../../core/config.js';
import { esc, isoLocal, isDateInTrackWeek, isTrackWeekClosed, isDayPast } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { sessionEventHtml } from './calendarEvents.js';

export function renderCalendarWeek(grid, { start, days, byDate, today, calendarSelected, availTrack, inCurrentWeek, inTrackWeekMark }) {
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
        const events = list.map(x => sessionEventHtml(x, 'week')).join('');
        ag += `<div class="${cls}" data-date="${iso}" ${locked ? `title="Неделя уже идёт или прошла — добавление недоступно"` : `onclick="calSelectDay('${iso}')"`}>
            <div class="ca-day"><span class="ca-wd">${WEEKDAY_SHORT[d.getDay()]}</span><span class="ca-num">${d.getDate()}</span><span class="ca-mon">${MONTH_GEN[d.getMonth()].slice(0, 3).toLowerCase()}</span></div>
            <div class="ca-events">${events || '<div class="ca-empty">Нет заездов</div>'}</div>
            ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}<span class="cal-add-label">Добавить</span></button>` : ''}
        </div>`;
    }
    grid.innerHTML = ag;
}
