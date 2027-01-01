// Боковая панель: подписи выбранных категории/серии/машины/трассы, итоги гаража и лицензий.
import { store, state } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, GOAL_TYPES, goalTypeMeta } from '../core/config.js';
import { esc, formatDate, imgTag, getNoun } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { updateDateReadable } from './datePicker.js';
import { dateInput } from '../core/dom.js';
import { saveSidebarCompact, saveGoalOpen, saveUiState, saveTheme, loadTheme, savePlanMode } from '../services/storage.js';
import {
    getTrackBase,
    learnedTracks,
    getLicenseInfo,
    licenseBadgesHtml,
    licenseRequiredText
} from '../domain/garage.js';
import {
    getCurrentSeries, getCurrentCar, getCurrentTrack, getSeriesImage,
    getTrainingCar, getTrainingTrack, defaultDateForTrack
} from '../domain/schedule.js';
import { refreshTimeslots } from './timeslots.js';

export function refreshSelectors(opts) {
    if (!store.scheduleData) return;
    const autoPick = !(opts && opts.autoPick === false);
    const training = state.sessionKind === 'training';

    // Переключатель «Серия / Тренировка» и видимость полей серии.
    const seriesFields = document.getElementById('seriesFields');
    if (seriesFields) seriesFields.hidden = training;
    const kindSeries = document.getElementById('kindSeriesBtn');
    const kindTraining = document.getElementById('kindTrainingBtn');
    if (kindSeries) {
        kindSeries.classList.toggle('active', !training);
        kindSeries.setAttribute('aria-pressed', String(!training));
    }
    if (kindTraining) {
        kindTraining.classList.toggle('active', training);
        kindTraining.setAttribute('aria-pressed', String(training));
    }
    const trackGroupLabel = document.getElementById('trackGroupLabel');
    if (trackGroupLabel) trackGroupLabel.textContent = training ? 'Трасса (из гаража)' : 'Трасса (неделя сезона)';

    const cat = state.category;
    const series = getCurrentSeries();
    const car = training ? getTrainingCar() : getCurrentCar();
    const track = training ? getTrainingTrack() : getCurrentTrack();

    if (!training) {
        document.getElementById('categoryLabel').textContent = cat || '—';
        document.getElementById('categoryIcon').innerHTML = icon((CATEGORY_META[cat] && CATEGORY_META[cat].icon) || 'flag');

        const seriesEl = document.getElementById('seriesLabel');
        const seriesPreview = document.getElementById('seriesPreview');
        if (series) {
            const li = getLicenseInfo(series);
            let subHtml, subColor = '';
            if (!li.discipline) {
                subHtml = 'Без требования лицензии';
            } else if (li.ok) {
                subHtml = li.required === 'Rookie' ? 'Лицензия: Rookie' : `${esc(licenseRequiredText(li.required))} ${icon('check')}`;
            } else {
                subHtml = `${icon('triangle-alert')} Нужна лицензия ${esc(licenseRequiredText(li.required))}`;
                subColor = ' style="color:#fbbf24"';
            }
            seriesEl.innerHTML = `<span class="field-sub"${subColor}>${subHtml}</span>${esc(series.series)}`;
            if (seriesPreview) {
                const sImg = getSeriesImage(series);
                if (sImg) seriesPreview.innerHTML = imgTag(sImg, PLACEHOLDER_CAR, '');
                else seriesPreview.innerHTML = icon('trophy');
            }
        } else {
            seriesEl.textContent = '—';
            if (seriesPreview) seriesPreview.innerHTML = icon('trophy');
        }
    }

    const carPreview = document.getElementById('carPreview');
    if (car) {
        carPreview.innerHTML = imgTag(car.image, PLACEHOLDER_CAR, '');
        const ownedMark = car.free ? ' • вкл.' : (store.ownedCars.has(car.name) ? ' • в гараже' : '');
        document.getElementById('carLabel').innerHTML =
            `<span class="field-sub">Машина${ownedMark}</span>${esc(car.name)}`;
    } else {
        carPreview.innerHTML = icon('car');
        document.getElementById('carLabel').textContent = training ? 'Выберите машину из гаража' : '—';
    }

    const trackPreview = document.getElementById('trackPreview');
    if (track) {
        trackPreview.innerHTML = imgTag(track.image, PLACEHOLDER_TRACK, '');
        if (training) {
            const learned = learnedTracks.has(track.base);
            document.getElementById('trackLabel').innerHTML =
                `<span class="field-sub">Трасса из гаража${learned ? ' • ' + icon('graduation-cap') + ' изучена' : ''}</span>${esc(track.base)}`;
        } else {
            const base = getTrackBase(track);
            const learned = learnedTracks.has(base);
            document.getElementById('trackLabel').innerHTML =
                `<span class="field-sub">Неделя ${track.week} • ${esc(formatDate(track.date))}${learned ? ' • ' + icon('graduation-cap') + ' изучена' : ''}</span>${esc(track.track)}`;
        }
    } else {
        trackPreview.innerHTML = icon('route');
        document.getElementById('trackLabel').textContent = training
            ? 'Выберите трассу из гаража'
            : (series ? 'Выберите неделю сезона' : '—');
    }

    if (!training && track && track.date && !dateInput.value) {
        dateInput.value = defaultDateForTrack(track);
    }
    if (series && dateInput.value) {
        refreshTimeslots({ autoPick });
    }
    applyPlanFormMode();
}

// Режим заезда: серия по расписанию или свободная тренировка на трассе из гаража.
export function setSessionKind(kind) {
    const next = kind === 'training' ? 'training' : 'series';
    if (state.sessionKind === next) return;
    state.sessionKind = next;
    if (next === 'training') ensureTrainingDefaults();
    refreshSelectors({ autoPick: false });
    refreshTimeslots({ autoPick: false });
    saveUiState();
}

// Подставляет машину и трассу для тренировки по умолчанию (из гаража).
export function ensureTrainingDefaults() {
    if (!state.trainingCar || !store.ownedCars.has(state.trainingCar)) {
        const cur = getCurrentCar();
        state.trainingCar = (cur && store.ownedCars.has(cur.name))
            ? cur.name
            : (store.ownedCars.values().next().value || '');
    }
    if (!state.trainingTrack || !store.ownedTracks.has(state.trainingTrack)) {
        const tr = getCurrentTrack();
        const curBase = tr ? getTrackBase(tr) : '';
        state.trainingTrack = (curBase && store.ownedTracks.has(curBase))
            ? curBase
            : (store.ownedTracks.values().next().value || '');
    }
}

// При смене серии / машины / трассы: если выбранный день уже в рамках недели
// трассы — оставляем его, иначе переезжаем на первый доступный день недели.
export function syncDateToTrack() {
    const track = getCurrentTrack();
    if (track && track.date) {
        const iso = defaultDateForTrack(track, dateInput.value || store.calendarSelected);
        dateInput.value = iso;
        if (iso) {
            store.calendarSelected = iso;
            store.weekCursor = iso;
            store.dayCursor = iso;
            const p = iso.split('-').map(Number);
            if (p.length === 3 && p[0] && p[1]) store.calendarCursor = { year: p[0], month: p[1] - 1 };
        } else {
            store.calendarSelected = null;
            store.weekCursor = null;
            store.dayCursor = null;
        }
    } else {
        dateInput.value = '';
        store.calendarSelected = null;
        store.weekCursor = null;
        store.dayCursor = null;
    }
    state.time = '';
    updatePlanAutoSummary();
}

export function refreshGarageButton() {    const carsEl = document.getElementById('garageCars');
    const tracksEl = document.getElementById('garageTracks');
    if (!carsEl || !tracksEl) return;
    carsEl.textContent = store.ownedCars.size;
    tracksEl.textContent = store.ownedTracks.size;
}

export function refreshLicenseSummary() {
    const el = document.getElementById('licenseSummary');
    if (!el) return;
    const s = store.licenses;
    el.innerHTML = licenseBadgesHtml({ compact: true });
    el.title = `Лицензии (открыть: Мой гараж → Лицензии) — Sports Car: ${licenseRequiredText(s.sports_car)} · Формула: ${licenseRequiredText(s.formula_car)} · Овал: ${licenseRequiredText(s.oval)} · Грязь (овал): ${licenseRequiredText(s.dirt_oval)} · Грязь (трасса): ${licenseRequiredText(s.dirt_road)}`;
}

// Компактный режим сайдбара («в полоску»): только иконки.
export function applySidebarCompact() {
    document.body.classList.toggle('sb-compact', !!store.sidebarCompact);
    const btn = document.getElementById('sbToggle');
    if (btn) {
        btn.setAttribute('aria-expanded', store.sidebarCompact ? 'false' : 'true');
        btn.title = store.sidebarCompact ? 'Развернуть панель' : 'Компактный режим';
    }
    updateDateReadable();
}

export function toggleSidebarCompact() {
    store.sidebarCompact = !store.sidebarCompact;
    applySidebarCompact();
    saveSidebarCompact();
    updateDateReadable();
}

// Светлая тема: класс body.light + иконка-переключатель в шапке.
export function applyTheme() {
    document.body.classList.toggle('light', !!store.lightTheme);
    const btn = document.getElementById('themeToggle');
    if (btn) {
        btn.innerHTML = icon(store.lightTheme ? 'moon' : 'sun');
        btn.title = store.lightTheme ? 'Тёмная тема' : 'Светлая тема';
        btn.setAttribute('aria-label', btn.title);
    }
}

export function toggleTheme() {
    store.lightTheme = !store.lightTheme;
    applyTheme();
    saveTheme();
}

// ── Умная мини-форма планирования ─────────────────────────────────
// Мини-режим: категория + серия + дата + время; машина/трасса подставляются
// автоматически (строка-сводка). Кнопка «Настроить вручную» раскрывает все поля.

export function updatePlanAutoSummary() {
    const el = document.getElementById('planAutoSummary');
    if (!el) return;
    const mini = !!store.planMiniForm && state.sessionKind !== 'training';
    el.hidden = !mini;
    if (!mini) return;
    const car = getCurrentCar();
    const track = getCurrentTrack();
    const carPart = car
        ? `<span class="pa-item">${icon('car')}<b>${esc(car.name)}</b></span>`
        : `<span class="pa-item warn">${icon('triangle-alert')} выбрать машину</span>`;
    const trackPart = track
        ? `<span class="pa-item">${icon('route')}<b>${esc(track.track)}</b><span class="pa-sub">неделя ${esc(track.week)}</span></span>`
        : `<span class="pa-item warn">${icon('triangle-alert')} нет трассы на эту дату</span>`;
    el.innerHTML = `<span class="pa-hint">${icon('sparkles')} Автоматом</span>${carPart}${trackPart}`;
}

export function applyPlanFormMode() {
    const mini = !!store.planMiniForm;
    const training = state.sessionKind === 'training';
    document.body.classList.toggle('plan-mini', mini);
    // В мини-режиме серии ручные поля машина/трасса скрыты; для тренировки нужны всегда.
    document.querySelectorAll('.manual-only').forEach(el => {
        el.style.display = (mini && !training) ? 'none' : '';
    });
    // Цель — необязательное поле, в мини-режиме прячем всегда.
    const goal = document.querySelector('.goal-group');
    if (goal) goal.style.display = mini ? 'none' : '';
    const btn = document.getElementById('formModeToggle');
    if (btn) {
        const label = btn.querySelector('#formModeToggleLabel') || btn;
        label.textContent = mini ? 'Настроить вручную' : 'Простой режим';
        btn.title = mini ? 'Показать все поля: машина, трасса, цель' : 'Вернуть компактную форму с авто-подстановкой';
    }
    updatePlanAutoSummary();
}

export function togglePlanFormMode() {
    store.planMiniForm = !store.planMiniForm;
    applyPlanFormMode();
    savePlanMode();
}

// ── Форма поверх контента (в компактном режиме-рельсе) ────────────
export function openPlanForm() {
    document.body.classList.add('plan-form-open');
}

export function closePlanForm() {
    document.body.classList.remove('plan-form-open');
}

// Сворачиваемый блок «Цель тренировки»: кнопка-шапка + тело с выбором типа цели.
export function applyGoalBlock() {
    const body = document.getElementById('goalBody');
    const btn = document.getElementById('goalToggle');
    if (!body || !btn) return;
    body.hidden = !store.goalOpen;
    btn.setAttribute('aria-expanded', store.goalOpen ? 'true' : 'false');
    btn.classList.toggle('open', store.goalOpen);
    renderGoalChips();
    updateGoalSummary();
}

// Чипы выбора цели: гонка / тренировка / квалификация / изучение трассы / настройка.
export function renderGoalChips() {
    const el = document.getElementById('goalChips');
    if (!el) return;
    el.innerHTML = GOAL_TYPES.map(g => {
        const active = state.goalType === g.id;
        return `<button type="button" class="goal-chip${active ? ' active' : ''}" aria-pressed="${active}" onclick="setGoalType('${g.id}')" title="${esc(g.label)}">${icon(g.icon)} ${esc(g.label)}</button>`;
    }).join('');
}

export function setGoalType(id) {
    state.goalType = state.goalType === id ? '' : id;
    renderGoalChips();
    updateGoalSummary();
}

export function updateGoalSummary() {
    const summary = document.getElementById('goalSummary');
    if (!summary) return;
    const meta = goalTypeMeta(state.goalType);
    summary.textContent = meta ? meta.label : '';
}

export function toggleGoalBlock() {
    store.goalOpen = !store.goalOpen;
    applyGoalBlock();
    saveGoalOpen();
}
