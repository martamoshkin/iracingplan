// Дневной вид календаря: таймслоты серии и заезды выбранного дня.
import { state } from '../../core/store.js';
import { esc, isDateInTrackWeek, isTrackWeekClosed, isDayPast } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { getCurrentSeries, generateSlotsForDate } from '../../domain/schedule.js';
import { sessionDayEventHtml } from './calendarEvents.js';

export function renderCalendarDay(grid, { iso, today, list, availTrack }) {
    const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
    const canAdd = inWeek && !isTrackWeekClosed(iso) && !isDayPast(iso);
    const events = list.map(x => sessionDayEventHtml(x)).join('');
    // Таймслоты выбранной серии на этот день — клик добавляет заезд на это время.
    const isTraining = state.sessionKind === 'training';
    const slots = (canAdd && !isTraining) ? generateSlotsForDate(getCurrentSeries(), iso) : [];
    const emptyHtml = text => `<div class="cal-slots-empty">${icon('circle-help')}<span>${text}</span></div>`;
    const notAvailableText = inWeek && isTrackWeekClosed(iso)
        ? 'Эта неделя уже прошла — добавлять заезды больше нельзя.'
        : isDayPast(iso)
            ? 'Этот день уже прошёл — добавлять заезды нельзя.'
            : !availTrack
                ? 'Выберите этап (серию и трассу), чтобы планировать заезды.'
                : '';
    // Своё время доступно только для тренировки; у серий — только их таймслоты.
    const ownTimeBtn = `<button class="cal-slot own" title="Добавить тренировку с временем, выбранным в панели слева" onclick="calAddOnDay('${iso}', event)">${icon('clock')}<span>Своё время</span></button>`;
    const slotsHtml = !canAdd
        ? (notAvailableText ? emptyHtml(notAvailableText) : '')
        : isTraining
            ? emptyHtml('Тренировка трассы — укажите время в панели слева.') +
              `<div class="cal-slots">${ownTimeBtn}</div>`
            : slots.length
                ? `<div class="cal-slots">` +
                    slots.map(sl => `<button class="cal-slot" title="Добавить заезд в ${esc(sl.local)} (UTC ${esc(sl.utc)})" onclick="calAddAtTime('${iso}','${sl.local}', event)">${icon('plus')}<span>${esc(sl.local)}</span></button>`).join('') +
                `</div>`
                : emptyHtml('У серии нет регулярных таймслотов на этот день.');
    grid.innerHTML = `<div class="cal-day-view${iso === today ? ' today' : ''}">
        <div class="cal-dv-planner">
            <div class="cal-dv-head">
                <div class="cal-dv-title">${icon('flag')} Заезды дня</div>
                <button class="cal-dv-recs" title="Открыть доступные серии для этого дня" onclick="calSelectDay('${iso}')">${icon('trophy')} Доступные серии</button>
            </div>
            ${slotsHtml}
            <div class="cal-dv-sessions">${events || `<div class="cal-dv-empty">
                <span class="cal-dv-empty-ico">${icon('flag')}</span>
                <b>Пока нет заездов</b>
                <span>${slots.length ? 'Выберите таймслот выше, чтобы запланировать заезд.' : 'На этот день ничего не запланировано.'}</span>
            </div>`}</div>
        </div>
    </div>`;
}
