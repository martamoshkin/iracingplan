// Таймслоты серии и ручной ввод времени старта.
import { state, store } from '../core/store.js';
import { esc, parseIsoLocal, todayIso, localUtcOffsetLabel } from '../core/utils.js';
import { dateInput, timeInput } from '../core/dom.js';
import {
    getCurrentSeries,
    getSeriesTimeslots,
    generateSlotsForDate,
    describeTimeslots
} from '../domain/schedule.js';
import { saveUiState, saveTimeOpen } from '../services/storage.js';

export function refreshTimeslots(opts) {
    const autoPick = !!(opts && opts.autoPick);
    // Смена даты/серии/трассы сбрасывает мультивыбор слотов.
    if (autoPick && state.selectedTimes) state.selectedTimes.clear();
    const iso = dateInput.value;
    const local = iso ? parseIsoLocal(iso) : new Date();
    const tz = localUtcOffsetLabel(isNaN(local.getTime()) ? new Date() : local);
    const hint = document.getElementById('timeHint');
    if (hint) hint.textContent = tz;

    // Тренировка трассы: таймслотов серии нет — только своё время старта.
    if (state.sessionKind === 'training') {
        const chipsEl = document.getElementById('slotChips');
        if (chipsEl) chipsEl.innerHTML = '<div class="slot-empty">Тренировка трассы — укажите время старта вручную.</div>';
        const hintEl = document.getElementById('slotHint');
        if (hintEl) hintEl.textContent = '';
        const rowEl = document.getElementById('timeRow');
        if (rowEl) rowEl.hidden = false;
        if (timeInput) timeInput.value = state.time || '';
        const ruleEl = document.getElementById('slotRule');
        if (ruleEl) ruleEl.innerHTML = '';
        applyTimeBlock();
        return;
    }

    const series = getCurrentSeries();
    const slots = series && iso ? generateSlotsForDate(series, iso) : [];

    const has = t => slots.some(sl => sl.local === t);
    if (autoPick && (!state.time || !has(state.time))) {
        // Предпочитаем последнее время, выбранное пользователем вручную.
        if (state.lastTime && has(state.lastTime)) {
            state.time = state.lastTime;
        } else {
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
    }
    if (!state.time && slots.length) state.time = slots[0].local;

    // Есть слоты серии — мультивыбор чипами, ручной ввод не показываем.
    const rowEl = document.getElementById('timeRow');
    if (rowEl) rowEl.hidden = slots.length > 0;

    const chipsEl = document.getElementById('slotChips');
    if (chipsEl) {
        if (!slots.length) {
            const ts = getSeriesTimeslots(series);
            chipsEl.innerHTML = `<div class="slot-empty">${ts.kind === 'special'
                ? 'У серии особое расписание — укажите время старта вручную.'
                : 'Нет регулярных таймслотов на эту дату — укажите время вручную.'}</div>`;
        } else {
            chipsEl.innerHTML = slots.map(sl =>
                `<button class="slot-chip${sl.local === state.time || isSelectedTime(sl.local) ? ' active' : ''}" title="UTC ${sl.utc}" onclick="selectTimeSlot('${sl.local}')">${sl.local}</button>`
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
    // Подсказка о мультивыборе слотов
    const hintHost = chipsEl && chipsEl.parentElement ? chipsEl.parentElement : null;
    let slotHintEl = document.getElementById('slotHint');
    if (hintHost && slots.length && !slotHintEl) {
        slotHintEl = document.createElement('div');
        slotHintEl.id = 'slotHint';
        slotHintEl.className = 'slot-hint';
        hintHost.appendChild(slotHintEl);
    }
    if (slotHintEl) slotHintEl.textContent = slots.length ? 'Можно выбрать несколько слотов — для каждого создастся свой заезд' : '';
    applyTimeBlock();
    // Нет таймслотов на дату — раскрываем блок, чтобы было видно ручной ввод.
    if (!slots.length && !store.timeOpen) toggleTimeBlock();
}

// Сворачиваемый блок времени: кнопка-шапка со сводкой + тело с таймслотами.
export function applyTimeBlock() {
    const body = document.getElementById('timeBody');
    const btn = document.getElementById('timeToggle');
    if (!body || !btn) return;
    const open = !!store.timeOpen;
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.classList.toggle('open', open);
    const summary = document.getElementById('timeSummary');
    if (summary) {
        const n = state.selectedTimes ? state.selectedTimes.size : 0;
        summary.textContent = n > 1 ? `${state.time} +${n - 1}` : (state.time || '—');
    }
}

export function toggleTimeBlock() {
    store.timeOpen = !store.timeOpen;
    applyTimeBlock();
    saveTimeOpen();
}

// Мультивыбор слотов: выбранные времена текущей даты.
export function isSelectedTime(t) {
    return !!(state.selectedTimes && state.selectedTimes.has(t));
}

export function selectTimeSlot(t) {
    if (!state.selectedTimes) state.selectedTimes = new Set();
    if (state.selectedTimes.has(t) && state.selectedTimes.size > 1) {
        // снять выбор, но оставить как минимум один
        state.selectedTimes.delete(t);
        if (state.time === t) state.time = [...state.selectedTimes][0] || '';
    } else {
        state.selectedTimes.add(t);
        state.time = t;
        state.lastTime = t;
    }
    refreshTimeslots({ autoPick: false });
    saveUiState();
    // Блок остаётся открытым — можно выбрать несколько слотов; закрыть можно шевроном.
}

export function onTimeInputChange(value) {
    state.time = String(value || '').slice(0, 5);
    state.lastTime = state.time;
    if (state.selectedTimes) state.selectedTimes.clear(); // ручной ввод — мультивыбор сброшен
    refreshTimeslots({ autoPick: false });
    saveUiState();
    if (store.timeOpen) toggleTimeBlock();
}
