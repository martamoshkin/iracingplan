// Боковая панель: подписи выбранных категории/серии/машины/трассы, итоги гаража и лицензий.
import { store, state } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { esc, formatDate, imgTag, getNoun } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { dateInput, goalInput } from '../core/dom.js';
import { saveSidebarCompact, saveGoalOpen } from '../services/storage.js';
import {
    getTrackBase,
    learnedTracks,
    getLicenseInfo,
    licenseBadgesHtml,
    licenseRequiredText
} from '../domain/garage.js';
import { getCurrentSeries, getCurrentCar, getCurrentTrack, getSeriesImage } from '../domain/schedule.js';
import { refreshTimeslots } from './timeslots.js';

export function refreshSelectors(opts) {
    if (!store.scheduleData) return;
    const autoPick = !(opts && opts.autoPick === false);

    const cat = state.category;
    const series = getCurrentSeries();
    const car = getCurrentCar();
    const track = getCurrentTrack();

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

    const carPreview = document.getElementById('carPreview');
    if (car) {
        carPreview.innerHTML = imgTag(car.image, PLACEHOLDER_CAR, '');
        const ownedMark = car.free ? ' • вкл.' : (store.ownedCars.has(car.name) ? ' • в гараже' : '');
        document.getElementById('carLabel').innerHTML =
            `<span class="field-sub">Машина${ownedMark}</span>${esc(car.name)}`;
    } else {
        carPreview.innerHTML = icon('car');
        document.getElementById('carLabel').textContent = '—';
    }

    const trackPreview = document.getElementById('trackPreview');
    if (track) {
        trackPreview.innerHTML = imgTag(track.image, PLACEHOLDER_TRACK, '');
        const base = getTrackBase(track);
        const learned = learnedTracks.has(base);
        document.getElementById('trackLabel').innerHTML =
            `<span class="field-sub">Неделя ${track.week} • ${esc(formatDate(track.date))}${learned ? ' • ' + icon('graduation-cap') + ' изучена' : ''}</span>${esc(track.track)}`;
    } else {
        trackPreview.innerHTML = icon('route');
        document.getElementById('trackLabel').textContent = '—';
    }

    if (track && track.date && !dateInput.value) {
        dateInput.value = track.date;
    }
    if (series && dateInput.value) {
        refreshTimeslots({ autoPick });
    }
}

// При смене серии / машины / трассы выбранная дата переезжает на дату недели трассы.
export function syncDateToTrack() {
    const track = getCurrentTrack();
    if (track && track.date) {
        dateInput.value = track.date;
        store.calendarSelected = track.date;
        const p = track.date.split('-').map(Number);
        if (p.length === 3 && p[0] && p[1]) store.calendarCursor = { year: p[0], month: p[1] - 1 };
    }
    state.time = '';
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
}

export function toggleSidebarCompact() {
    store.sidebarCompact = !store.sidebarCompact;
    applySidebarCompact();
    saveSidebarCompact();
}

// Сворачиваемый блок «Цель тренировки»: кнопка-шапка + тело с textarea.
export function applyGoalBlock() {
    const body = document.getElementById('goalBody');
    const btn = document.getElementById('goalToggle');
    if (!body || !btn) return;
    body.hidden = !store.goalOpen;
    btn.setAttribute('aria-expanded', store.goalOpen ? 'true' : 'false');
    btn.classList.toggle('open', store.goalOpen);
    updateGoalSummary();
}

export function updateGoalSummary() {
    const summary = document.getElementById('goalSummary');
    if (summary && goalInput) summary.textContent = goalInput.value.trim() || '';
}

export function onGoalInput(value) {
    updateGoalSummary();
}

export function toggleGoalBlock() {
    store.goalOpen = !store.goalOpen;
    applyGoalBlock();
    saveGoalOpen();
}
