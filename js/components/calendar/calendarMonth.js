// Месячный вид календаря: сетка недель по 7 дней с компактными заездами.
import { esc, isoLocal, isDateInTrackWeek, isTrackWeekClosed, isDayPast } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { sessionEventHtml } from './calendarEvents.js';

export function renderCalendarMonth(grid, { year, month, start, days, byDate, today, calendarSelected, availTrack, inCurrentWeek, inTrackWeekMark }) {
    const maxEvents = 3;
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
            d.getMonth() !== month ? 'other' : '',
            (wd === 0 || wd === 6) ? 'weekend' : '',
            iso === today ? 'today' : '',
            iso === calendarSelected ? 'selected' : '',
            canAdd ? 'can-add' : '',
            inCurrentWeek(iso) ? 'cur-week' : '',
            inTrackWeekMark(iso) ? 'possible' : '',
            locked ? 'locked' : '',
            list.length ? 'has-events' : ''].filter(Boolean).join(' ');
        const events = list.slice(0, maxEvents).map(x => sessionEventHtml(x, 'month')).join('');
        const more = list.length > maxEvents ? `<div class="cal-more">ещё ${list.length - maxEvents}</div>` : '';
        html += `<div class="${cls}" data-date="${iso}" ${locked ? `title="Неделя уже идёт или прошла — добавление недоступно"` : `onclick="calSelectDay('${iso}')"`}>
            <div class="cal-cell-head"><span class="cal-daynum">${d.getDate()}</span>${iso === today ? '<span class="cal-today-tag">сегодня</span>' : ''}
            ${canAdd ? `<button class="cal-add" title="Добавить выбранный заезд на этот день (неделя ${esc(availTrack.week)})" onclick="calAddOnDay('${iso}', event)">${icon('plus')}</button>` : ''}</div>
            <div class="cal-events">${events}${more}</div></div>`;
    }
    grid.innerHTML = html;
}
