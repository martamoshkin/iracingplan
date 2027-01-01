// Баннер над календарём: текущий выбор этапа, его характеристики и кнопка «К неделе».
import { store } from '../../core/store.js';
import { PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../../core/config.js';
import { esc, todayIso, isoLocal, getNoun, isDateInTrackWeek, isTrackWeekClosed, formatWeekRange, imgTag } from '../../core/utils.js';
import { getCurrentSeries, getCurrentCar, getSeriesImage } from '../../domain/schedule.js';
import { formatRaceLength } from '../../domain/recommendations.js';
import { icon } from '../../core/icons.js';
import { getTrackBase, licenseRequiredText } from '../../domain/garage.js';
import { iracingWeekStart } from './calendarDates.js';

export function renderCalendarBanner(sessions, availTrack, opts = {}) {
    const availEl = document.getElementById('calAvailInfo');
    if (!availEl) return;
    if (!availTrack) {
        availEl.hidden = true;
        availEl.innerHTML = '';
        return;
    }
    availEl.hidden = false;
    const series = getCurrentSeries();
    const car = getCurrentCar();
    const seriesImg = (series && getSeriesImage(series)) || null;
    const trackImg = store.trackImageMap.get(getTrackBase(availTrack)) || availTrack.image || null;
    const carImg = car ? (store.carImageMap.get(car.name) || car.image || null) : null;
    const trackWeekStartIso = isoLocal(iracingWeekStart(availTrack.date));
    const curWeekStartIso = isoLocal(iracingWeekStart(todayIso()));
    const weekClosed = isTrackWeekClosed(availTrack.date);
    const weekCurrent = !weekClosed && trackWeekStartIso === curWeekStartIso;
    const weekStateLabel = weekClosed ? 'Неделя прошла' : (weekCurrent ? 'Текущая неделя' : 'Будущая неделя');
    const weekStateCls = weekClosed ? ' past' : (weekCurrent ? ' current' : ' future');
    const stagePlanned = series
        ? sessions.filter(x => isDateInTrackWeek(x.date, availTrack) && x.series === series.series).length
        : 0;
    const facts = [];
    const trackLen = formatRaceLength(availTrack.length);
    if (trackLen) facts.push({ icon: 'route', label: 'Дистанция', value: trackLen });
    if (series) facts.push({ icon: 'wrench', label: 'Настройки', value: series.fixed ? 'Fixed' : 'Открытые' });
    if (series && series.license) facts.push({ icon: 'id-card', label: 'Лицензия', value: licenseRequiredText(series.license) });
    if (series && (series.cars || []).length > 1) facts.push({ icon: 'users', label: 'Состав', value: 'Мультикласс' });
    availEl.innerHTML =
        `<div class="session-thumbs cal-avail-thumbs">` +
            `<div class="sess-thumb" title="Серия: ${esc(series ? series.series : '')}">${imgTag(seriesImg, PLACEHOLDER_CAR, '')}<span>Серия</span></div>` +
            `<div class="sess-thumb" title="Трасса: ${esc(availTrack.track)}">${imgTag(trackImg, PLACEHOLDER_TRACK, '')}<span>Трасса</span></div>` +
            (car ? `<div class="sess-thumb" title="Машина: ${esc(car.name)}">${imgTag(carImg, PLACEHOLDER_CAR, '')}<span>Машина</span></div>` : '') +
        `</div>` +
        `<div class="cal-avail-main"><span class="cal-avail-text">` +
            `<span class="cal-avail-label">Текущий выбор</span>` +
            (series ? `<span class="cal-avail-series">${esc(series.series)}</span>` : '') +
            `<span class="cal-avail-track">` +
                (car ? `<span class="cal-avail-car">${icon('car')}<b>${esc(car.name)}</b></span>` : '') +
                `<span class="cal-avail-tr">${icon('route')}${esc(availTrack.track)}</span>` +
            `</span>` +
            `<span class="cal-avail-tags">` +
                `<span class="cal-avail-tag">${icon('flag')}Неделя ${esc(availTrack.week)}</span>` +
                `<span class="cal-avail-tag">${icon('calendar')}${esc(formatWeekRange(availTrack.date))}</span>` +
                `<span class="cal-avail-tag${weekStateCls}">${esc(weekStateLabel)}</span>` +
                (stagePlanned ? `<span class="cal-avail-tag planned">${icon('check')}Запланировано: ${stagePlanned}</span>` : '') +
            `</span>` +
            (facts.length ? `<span class="cal-avail-facts">` +
                facts.map(f => `<span class="cal-avail-fact">${icon(f.icon)}<span>${esc(f.label)}</span><b>${esc(f.value)}</b></span>`).join('') +
            `</span>` : '') +
        `</span></div>` +
        `<button type="button" class="cal-avail-link" onclick="calGoToTrackWeek()">К неделе</button>` +
        (opts.daySlotsHtml ? `<div class="cal-avail-slots">
            <div class="cal-dv-sub">${icon('clock')} Таймслоты серии</div>
            ${opts.daySlotsHtml}
        </div>` : '');
}
