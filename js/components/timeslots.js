// Длительность сессии, таймслоты серии и ручной ввод времени.
import { state } from '../core/store.js';
import { DURATION_OPTIONS } from '../core/config.js';
import { esc, parseIsoLocal, todayIso, localUtcOffsetLabel } from '../core/utils.js';
import { dateInput, timeInput } from '../core/dom.js';
import {
    getCurrentSeries,
    getSeriesTimeslots,
    generateSlotsForDate,
    describeTimeslots
} from '../domain/schedule.js';
import { saveUiState } from '../services/storage.js';

export function renderDurationChips() {
    const el = document.getElementById('durChips');
    if (!el) return;
    el.innerHTML = DURATION_OPTIONS.map(d =>
        `<button class="dur-chip${Number(state.duration) === d.min ? ' active' : ''}" onclick="selectDuration(${d.min})">${d.label}</button>`
    ).join('');
}

export function selectDuration(min) {
    state.duration = Number(min) || 60;
    renderDurationChips();
    saveUiState();
}

export function refreshTimeslots(opts) {
    const autoPick = !!(opts && opts.autoPick);
    const series = getCurrentSeries();
    const iso = dateInput.value;
    const slots = series && iso ? generateSlotsForDate(series, iso) : [];
    const local = iso ? parseIsoLocal(iso) : new Date();
    const tz = localUtcOffsetLabel(isNaN(local.getTime()) ? new Date() : local);
    const hint = document.getElementById('timeHint');
    if (hint) hint.textContent = `${tz} · местное время`;

    const has = t => slots.some(sl => sl.local === t);
    if (autoPick && (!state.time || !has(state.time))) {
        let pickSlot = slots[0] || null;
        if (iso === todayIso() && pickSlot) {
            const now = new Date();
            const nowMin = now.getHours() * 60 + now.getMinutes();
            const next = slots.find(sl => {
                const parts = sl.local.split(':').map(Number);
                return parts[0] * 60 + parts[1] >= nowMin;
            });
            if (next) pickSlot = next;
        }
        state.time = pickSlot ? pickSlot.local : '';
    }
    if (!state.time && slots.length) state.time = slots[0].local;

    const chipsEl = document.getElementById('slotChips');
    if (chipsEl) {
        if (!slots.length) {
            const ts = getSeriesTimeslots(series);
            chipsEl.innerHTML = `<div class="slot-empty">${ts.kind === 'special'
                ? 'У серии особое расписание — укажите время старта вручную.'
                : 'Нет регулярных таймслотов на эту дату — укажите время вручную.'}</div>`;
        } else {
            chipsEl.innerHTML = slots.map(sl =>
                `<button class="slot-chip${sl.local === state.time ? ' active' : ''}" title="UTC ${sl.utc}" onclick="selectTimeSlot('${sl.local}')">${sl.local}</button>`
            ).join('');
            const activeChip = chipsEl.querySelector('.slot-chip.active');
            if (activeChip) {
                const top = activeChip.offsetTop - chipsEl.offsetTop;
                if (top < chipsEl.scrollTop || top + activeChip.offsetHeight > chipsEl.scrollTop + chipsEl.clientHeight) {
                    chipsEl.scrollTop = Math.max(0, top - activeChip.offsetHeight);
                }
            }
        }
    }
    if (timeInput) timeInput.value = state.time || '';
    const ruleEl = document.getElementById('slotRule');
    if (ruleEl) {
        const desc = describeTimeslots(getSeriesTimeslots(series));
        ruleEl.innerHTML = desc ? `Расписание серии: ${esc(desc)}` : '';
    }
}

export function selectTimeSlot(t) {
    state.time = t;
    refreshTimeslots({ autoPick: false });
    saveUiState();
}

export function onTimeInputChange(value) {
    state.time = String(value || '').slice(0, 5);
    refreshTimeslots({ autoPick: false });
    saveUiState();
}
