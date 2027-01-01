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
        `<button type="button" class="cal-avail-link" onclick="calGoToTrackWeek()">К неделе</button>` +
        (opts.daySlotsHtml ? `<div class="cal-avail-slots">
            <div class="cal-dv-sub">${icon('clock')} Таймслоты серии</div>
            ${opts.daySlotsHtml}
        </div>` : '');
}
