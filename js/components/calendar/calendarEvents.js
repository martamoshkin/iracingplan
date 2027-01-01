// Разметка карточки заезда для всех видов календаря.
import { store } from '../../core/store.js';
import { CATEGORY_META } from '../../core/config.js';
import { esc } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { findSeriesForSession } from '../../domain/schedule.js';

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
