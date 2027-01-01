// Разметка карточки заезда для всех видов календаря.
import { store } from '../../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, goalTypeMeta, sessionGoalText } from '../../core/config.js';
import { esc, imgTag } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { getSessionVisuals, findSeriesForSession } from '../../domain/schedule.js';
import { getLicenseInfo, licenseRequiredText } from '../../domain/garage.js';
import { formatRaceLength } from '../../domain/recommendations.js';

function eventMeta(x) {
    return x.kind === 'training' ? { color: '#38bdf8' } : (CATEGORY_META[x.category] || { color: '#71717a' });
}

function eventImage(x, s) {
    return s ? (s.image || '')
        : (x.kind === 'training' ? (store.trackImageMap.get(String(x.track || '').split(' - ')[0].trim()) || '') : '');
}

function eventTitle(x, withDone) {
    return `${esc(x.series)} — ${esc(x.car)} • ${esc(x.track)}${withDone && x.completed ? ' • выполнено' : ''} — нажмите для подробностей, перетащите на другой день, чтобы скопировать`;
}

// Дневной вид: карточка заезда на вертикальном таймлайне
// с превью серии/трассы/машины, временем и дистанцией.
export function sessionDayEventHtml(x) {
    const meta = eventMeta(x);
    const s = findSeriesForSession(x);
    const training = x.kind === 'training';
    const visuals = getSessionVisuals(x);
    const catMeta = training
        ? { icon: 'wrench', label: 'Тренировка', color: '#38bdf8' }
        : (CATEGORY_META[x.category] || { icon: 'flag', label: x.category || '—', color: '#71717a' });
    const goalMeta = goalTypeMeta(x.goalType);
    const goalText = sessionGoalText(x);
    const trackInfo = (!training && s && x.week) ? (s.tracks || []).find(t => t.week === x.week) : null;
    const lenText = formatRaceLength(trackInfo ? trackInfo.length : '');
    // Доп. важные факты справа: настройки серии, лицензия, состав и наличие в гараже.
    const sideFacts = [];
    if (s) {
        sideFacts.push(['wrench', 'Настройки', s.fixed ? 'Fixed' : 'Открытые', false]);
        const lic = getLicenseInfo(s);
        if (lic && lic.required) {
            sideFacts.push(['id-card', 'Лицензия', licenseRequiredText(lic.required), !lic.ok]);
        }
        if ((s.cars || []).length > 1) sideFacts.push(['users', 'Состав', 'Мультикласс', false]);
        if ((s.flags || []).includes('Heat racing')) sideFacts.push(['flame', 'Формат', 'Хэт-рейсинг', false]);
        if ((s.flags || []).includes('Team racing')) sideFacts.push(['users', 'Формат', 'Только команды', false]);
    }
    sideFacts.push(['car', 'Машина', store.ownedCars.has(x.car) ? 'в гараже' : 'не куплена', !store.ownedCars.has(x.car)]);
    sideFacts.push(['route', 'Трасса', store.ownedTracks.has(visuals.base) ? 'в гараже' : 'не куплена', !store.ownedTracks.has(visuals.base)]);
    const sideHtml = `<div class="ca-day-side">` + sideFacts.map(([ic, label, value, warn]) =>
        `<span class="ca-dfact${warn ? ' warn' : ''}">${icon(ic)}<span>${esc(label)}:</span> <b>${esc(value)}</b></span>`
    ).join('') + `</div>`;
    const thumbs = training
        ? `<div class="ca-tl-thumb" title="Трасса: ${esc(x.track)}">${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}<span>Трасса</span></div>` +
          `<div class="ca-tl-thumb" title="Машина: ${esc(x.car)}">${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}<span>Машина</span></div>`
        : `<div class="ca-tl-thumb" title="Серия: ${esc(x.series)}">${imgTag(visuals.seriesImg, PLACEHOLDER_CAR, '')}<span>Серия</span></div>` +
          `<div class="ca-tl-thumb" title="Трасса: ${esc(x.track)}">${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}<span>Трасса</span></div>` +
          `<div class="ca-tl-thumb" title="Машина: ${esc(x.car)}">${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}<span>Машина</span></div>`;
    return `<div class="ca-event ca-day-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${eventTitle(x, true)}" onclick="openSessionDetails(${x.id}, event)">` +
        `<div class="ca-tl-time"><span class="ca-time">${x.time ? esc(x.time) : '—'}</span></div>` +
        `<div class="ca-tl-axis"><span class="ca-tl-dot"></span></div>` +
        `<div class="ca-tl-card">` +
            `<div class="ca-tl-thumbs">${thumbs}</div>` +
            `<div class="ca-day-body">` +
                `<div class="ca-day-head">` +
                    `<span class="ca-day-series">${esc(x.series)}</span>` +
                    (x.completed ? `<span class="ca-done">${icon('check')} выполнено</span>` : '') +
                `</div>` +
                `<div class="ca-day-sub">${esc(x.car)} • ${esc(x.track)}</div>` +
                `<div class="ca-day-meta">` +
                    `<span class="ca-day-chip" style="--chip:${catMeta.color}">${icon(catMeta.icon || 'flag')} ${esc(catMeta.label)}</span>` +
                    (lenText ? `<span class="ca-day-chip">${icon('flag')} Дистанция: ${esc(lenText)}</span>` : '') +
                    (!training && x.week ? `<span class="ca-day-chip">${icon('trophy')} Неделя ${esc(x.week)}</span>` : '') +
                    (goalText ? `<span class="ca-day-chip goal">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText)}</span>` : '') +
                `</div>` +
            `</div>` +
            `${sideHtml}` +
        `</div>` +
        `</div>`;
}

// variant: 'day' | 'week' — широкая строка с машиной/трассой; 'month' — компактная.
export function sessionEventHtml(x, variant) {
    const meta = eventMeta(x);
    const s = findSeriesForSession(x);
    const img = eventImage(x, s);
    if (variant === 'month') {
        return `<div class="cal-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${eventTitle(x, false)}" onclick="openSessionDetails(${x.id}, event)">` +
            (img ? `<img class="cal-ev-thumb" src="${esc(img)}" alt="" loading="lazy">` : '') +
            (x.time ? `<span class="cal-ev-time">${esc(x.time)}</span>` : '') +
            `<span class="cal-ev-name">${esc(x.series)}</span></div>`;
    }
    return `<div class="ca-event${x.completed ? ' done' : ''}" draggable="true" data-session-id="${esc(x.id)}" style="--ev-color:${meta.color}" title="${eventTitle(x, true)}" onclick="openSessionDetails(${x.id}, event)">` +
        (img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '') +
        (x.time ? `<span class="ca-time">${esc(x.time)}</span>` : '') +
        `<span class="ca-info"><b>${esc(x.series)}</b><span>${esc(x.car)} • ${esc(x.track)}</span></span>` +
        (x.completed ? `<span class="ca-done">${icon('check')}</span>` : '') +
        `</div>`;
}
