// Модальное окно выбора: категория, серия, машина, трасса, гараж и рекомендации.
import { store, state } from '../core/store.js';
import {
    PICKER_TITLES,
    CATEGORY_META,
    LICENSE_ORDER,
    LICENSE_LABELS,
    PLACEHOLDER_CAR,
    PLACEHOLDER_TRACK
} from '../core/config.js';
import { icon } from '../core/icons.js';
import { esc, getNoun, imgTag, formatDate, parseIsoLocal, formatRecDate } from '../core/utils.js';
import {
    overlay, modalGrid, modalFilters, modalTitle, modalSubtitle, searchInput
} from '../core/dom.js';
import {
    getTrackBase,
    learnedTracks,
    licenseCompactText,
    licenseColor,
    licenseBadgeHtml,
    licenseMarkStyle,
    knowledgeControlHtml,
    seriesAvailability
} from '../domain/garage.js';
import { getCurrentSeries, getSeriesImage } from '../domain/schedule.js';
import { recWeekForDate } from '../domain/recommendations.js';
import { renderGarageTab } from './garage.js';
import { renderRecommendationsTab } from './recommendations.js';

export function openPicker(type, opts) {
    if (!store.scheduleData) return;
    if (!type || !PICKER_TITLES[type]) return;
    if ((type === 'series' || type === 'car' || type === 'track') && !getCurrentSeries()) return;

    state.picker = type;
    state.search = "";
    state.filter = type === 'recommend' ? 'available' : 'all';
    state.garageTab = 'cars';
    state.garageCategory = 'all';
    state.garageAccess = 'all';
    state.garageKnowledge = 'all';
    state.recCategory = 'all';
    state.recLicense = 'all';
    state.recDate = null;
    state.recHidePast = true;
    state.recExpanded = null;
    if (type === 'recommend' && opts && typeof opts.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
        && !isNaN(parseIsoLocal(opts.date).getTime())) {
        state.recDate = opts.date;
        state.recHidePast = false; // явно выбранная дата показывается даже в прошедшей неделе
    }
    searchInput.value = "";

    renderPicker();
    overlay.classList.remove('hidden');
    const hideSearch = type === 'garage' && state.garageTab === 'licenses';
    if (!hideSearch) setTimeout(() => searchInput.focus(), 50);
}

export function closePicker() {
    overlay.classList.add('hidden');
    state.picker = null;
}

export function onSearch(value) {
    state.search = String(value || '').trim().toLowerCase();
    if (state.picker === 'recommend') state.recExpanded = null;
    renderPicker(true);
}

export function setFilter(id) {
    state.filter = id;
    if (state.picker === 'recommend') state.recExpanded = null;
    renderPicker(true);
}

export function setRecCategory(id) {
    state.recCategory = id || 'all';
    state.recExpanded = null;
    renderPicker(true);
}

export function setRecLicense(id) {
    state.recLicense = id || 'all';
    state.recExpanded = null;
    renderPicker(true);
}

export function setRecHidePast(id) {
    state.recHidePast = id === 'hide';
    state.recExpanded = null;
    renderPicker(true);
}

export function clearRecDate() {
    state.recDate = null;
    state.recHidePast = true;
    state.recExpanded = null;
    renderPicker();
}

export function setGarageTab(tab) {
    state.garageTab = tab;
    state.filter = 'all';
    state.garageKnowledge = 'all';
    state.search = '';
    searchInput.value = '';
    renderPicker();
}

export function setGarageCategory(id) {
    state.garageCategory = (id && store.scheduleData.categories && store.scheduleData.categories[id]) ? id : 'all';
    renderPicker(true);
}

export function setGarageAccess(id) {
    state.garageAccess = ['all', 'free', 'paid'].includes(id) ? id : 'all';
    renderPicker(true);
}

export function setGarageKnowledge(id) {
    state.garageKnowledge = ['all', 'learned', 'unlearned'].includes(id) ? id : 'all';
    renderPicker(true);
}

export function resetGarageFilters(resetSearch) {
    state.filter = 'all';
    state.garageCategory = 'all';
    state.garageAccess = 'all';
    state.garageKnowledge = 'all';
    if (resetSearch) {
        state.search = '';
        searchInput.value = '';
    }
    renderPicker(true);
}

// --- MODAL HEADER / FILTERS ---
function buildPickerSubtitle(type) {
    if (type === 'series') return esc(state.category || '');
    if (type === 'car' || type === 'track') {
        const s = getCurrentSeries();
        return esc(s ? s.series : '');
    }
    if (type === 'garage') {
        const cars = store.ownedCars.size;
        const tracks = store.ownedTracks.size;
        const learned = learnedTracks.size;
        return `${cars} ${getNoun(cars, 'авто', 'авто', 'авто')} • ${tracks} ${getNoun(tracks, 'трасса', 'трассы', 'трасс')} • ${learned} ${getNoun(learned, 'изучена', 'изучено', 'изучено')} • ${icon('id-card')} ${esc(licenseCompactText())}`;
    }
    if (type === 'recommend') {
        return esc(`${store.scheduleData.season} • ваши лицензии: ${licenseCompactText()} • с учётом гаража`);
    }
    return esc(store.scheduleData.season || '');
}

function filterRowHtml(label, chips, handler, activeId, title) {
    return `<div class="filter-row">
        <span class="filter-label">${label}</span>
        <div class="filter-group">${chips.map(c =>
            `<button type="button" class="chip ${activeId === c.id ? 'active' : ''}" onclick="${handler}('${esc(c.id)}')"${title ? ` title="${esc(title)}"` : ''}>${c.dot ? `<span class="lic-dot" style="background:${c.dot}"></span>` : ''}${c.icon ? icon(c.icon) + ' ' : ''}${esc(c.label)}</button>`
        ).join('')}</div>
    </div>`;
}

function renderFilters() {
    const type = state.picker;
    let html = '';
    let chips = [];

    if (type === 'garage') {
        const tabs = [
            { id: 'cars', label: `${icon('car')} Машины (${store.ownedCars.size}/${store.allCarsList.length})` },
            { id: 'tracks', label: `${icon('flag')} Трассы (${store.ownedTracks.size}/${store.allTracksList.length})` },
            { id: 'licenses', label: `${icon('id-card')} Лицензии` }
        ];
        html += '<div class="filter-group">' + tabs.map(t =>
            `<button type="button" class="chip ${state.garageTab === t.id ? 'active' : ''}" onclick="setGarageTab('${t.id}')">${t.label}</button>`
        ).join('') + '</div>';

        if (state.garageTab === 'cars' || state.garageTab === 'tracks') {
            const cats = Object.keys(store.scheduleData.categories || {});
            const catChips = [{ id: 'all', label: 'Все' }].concat(cats.map(c => {
                const meta = CATEGORY_META[c] || { icon: 'flag', label: c };
                return { id: c, label: meta.label || c, icon: meta.icon || 'flag' };
            }));
            const statusChips = state.garageTab === 'cars'
                ? [
                    { id: 'all', label: 'Все' },
                    { id: 'owned', label: 'В гараже' },
                    { id: 'not-owned', label: 'Не куплены' }
                ]
                : [
                    { id: 'all', label: 'Все' },
                    { id: 'owned', label: 'Куплены' },
                    { id: 'not-owned', label: 'Не куплены' }
                ];
            const accessChips = [
                { id: 'all', label: 'Все' },
                { id: 'free', label: 'В подписке' },
                { id: 'paid', label: 'Платные' }
            ];

            html += filterRowHtml('Категория', catChips, 'setGarageCategory', state.garageCategory, 'Тип серии, в которой используется контент');
            html += filterRowHtml('Наличие', statusChips, 'setFilter', state.filter);
            if (state.garageTab === 'tracks') {
                const knowChips = [
                    { id: 'all', label: 'Все' },
                    { id: 'learned', label: 'Изучены', icon: 'graduation-cap' },
                    { id: 'unlearned', label: 'Не изучены' }
                ];
                html += filterRowHtml('Знание', knowChips, 'setGarageKnowledge', state.garageKnowledge, 'Уровень знания трассы');
            }
            html += filterRowHtml('Контент', accessChips, 'setGarageAccess', state.garageAccess, 'Входит в подписку или покупается отдельно');

            const active = state.filter !== 'all' || state.garageCategory !== 'all'
                || state.garageAccess !== 'all' || (state.garageTab === 'tracks' && state.garageKnowledge !== 'all');
            if (active) {
                html += `<div class="filter-actions"><button type="button" class="chip chip-reset" onclick="resetGarageFilters()">${icon('x')} Сбросить фильтры</button></div>`;
            }
            modalFilters.innerHTML = html;
            modalFilters.style.display = 'flex';
            return;
        }
    } else if (type === 'track') {
        chips = [
            { id: 'all', label: 'Все' },
            { id: 'owned', label: 'Куплены' },
            { id: 'not-owned', label: 'Не куплены' },
            { id: 'learned', label: 'Изучены', icon: 'graduation-cap' },
            { id: 'unlearned', label: 'Не изучены' }
        ];
    } else if (type === 'car') {
        chips = [
            { id: 'all', label: 'Все' },
            { id: 'owned', label: 'В гараже' },
            { id: 'not-owned', label: 'Не куплены' }
        ];
    } else if (type === 'series') {
        chips = [
            { id: 'all', label: 'Все' },
            { id: 'licensed', label: 'По лицензии', icon: 'id-card' },
            { id: 'available', label: 'Доступные' },
            { id: 'full', label: 'Полный сезон' }
        ];
    } else if (type === 'recommend') {
        const cats = Object.keys(store.scheduleData.categories || {});
        const catChips = [{ id: 'all', label: 'Все' }].concat(cats.map(c => {
            const meta = CATEGORY_META[c] || { icon: 'flag', label: c };
            return { id: c, label: meta.label || c, icon: meta.icon || 'flag' };
        }));
        const present = new Set();
        Object.values(store.scheduleData.categories || {}).forEach(list => list.forEach(s => present.add(s.license || 'Rookie')));
        const licChips = [{ id: 'all', label: 'Любая' }].concat(
            LICENSE_ORDER.filter(l => present.has(l)).map(l => ({ id: l, label: LICENSE_LABELS[l] || l, dot: licenseColor(l) }))
        );
        const statusChips = [
            { id: 'available', label: 'Можно сейчас' },
            { id: 'full', label: 'Весь сезон' },
            { id: 'potential', label: 'Потенциально' }
        ];
        const weekChips = [
            { id: 'all', label: 'Все недели' },
            { id: 'hide', label: 'Скрыть прошедшие' }
        ];
        let dateRow = '';
        if (state.recDate) {
            const dateWeek = recWeekForDate(state.recDate);
            const dateLabel = formatRecDate(state.recDate, true) || state.recDate;
            dateRow = `<div class="filter-row filter-row-date">
                <span class="filter-label">Дата</span>
                <div class="filter-group">
                    <button type="button" class="chip active chip-date" onclick="clearRecDate()" title="Снять дату и показать все недели">${icon('calendar')} ${esc(dateLabel)} ${icon('x', 'chip-x')}</button>
                    <span class="filter-hint">${dateWeek != null ? `Неделя ${esc(dateWeek)} • серии на выбранную дату` : 'В расписании нет недели на эту дату'} • нажмите, чтобы снять</span>
                </div>
            </div>`;
        }
        html += dateRow +
            filterRowHtml('Категория', catChips, 'setRecCategory', state.recCategory) +
            filterRowHtml('Лицензия', licChips, 'setRecLicense', state.recLicense, 'Показать серии, требующие выбранную лицензию') +
            filterRowHtml('Показывать', statusChips, 'setFilter', state.filter) +
            (state.recDate ? '' : filterRowHtml('Недели', weekChips, 'setRecHidePast', state.recHidePast ? 'hide' : 'all', 'Скрыть недели, которые уже закончились'));
        modalFilters.innerHTML = html;
        modalFilters.style.display = 'flex';
        return;
    }

    if (chips.length) {
        html += '<div class="filter-group">' + chips.map(c =>
            `<button class="chip ${state.filter === c.id ? 'active' : ''}" onclick="setFilter('${c.id}')">${c.icon ? icon(c.icon) + ' ' : ''}${esc(c.label)}</button>`
        ).join('') + '</div>';
    }

    if (!html) {
        modalFilters.innerHTML = '';
        modalFilters.style.display = 'none';
    } else {
        modalFilters.innerHTML = html;
        modalFilters.style.display = 'flex';
    }
}

// --- RENDER PICKER CONTENT ---
export function renderPicker(preserveScroll) {
    const type = state.picker;
    if (!type) return;

    const scrollTop = preserveScroll ? modalGrid.scrollTop : 0;

    modalTitle.textContent = PICKER_TITLES[type] || 'Выбор';
    modalSubtitle.innerHTML = buildPickerSubtitle(type);
    searchInput.parentElement.style.display = (type === 'garage' && state.garageTab === 'licenses') ? 'none' : '';
    document.querySelector('.modal-close').style.marginLeft = (type === 'garage' && state.garageTab === 'licenses') ? 'auto' : '';
    renderFilters();

    const q = state.search;
    let html = '';

    if (type === 'category') {
        const entries = Object.entries(store.scheduleData.categories);
        const filtered = entries
            .map(([name, seriesList], idx) => ({ name, seriesList, idx }))
            .filter(({ name }) => !q || name.toLowerCase().includes(q));

        filtered.forEach(({ name, seriesList, idx }) => {
            const meta = CATEGORY_META[name] || { icon: 'flag', color: '#71717a' };
            const selected = name === state.category ? ' selected' : '';
            html += `
                <div class="card category-card static-card${selected}" role="button" tabindex="0"
                     style="background: linear-gradient(145deg, ${meta.color}22, rgba(255,255,255,0.02))"
                     onclick="selectCategoryByIndex(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectCategoryByIndex(${idx});}">
                    <div class="category-icon">${icon(meta.icon || 'flag')}</div>
                    <div class="category-name">${esc(name)}</div>
                    <div class="category-count">${seriesList.length} ${getNoun(seriesList.length, 'серия', 'серии', 'серий')}</div>
                </div>
            `;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">Ничего не найдено</div>';
    }

    else if (type === 'series') {
        const list = store.scheduleData.categories[state.category] || [];
        const filtered = list
            .map((s, idx) => ({ s, idx, a: seriesAvailability(s) }))
            .filter(({ s, a }) => {
                if (q && !s.series.toLowerCase().includes(q) && !s.cars.some(c => c.name.toLowerCase().includes(q))) return false;
                if (state.filter === 'licensed' && !a.licenseOk) return false;
                if (state.filter === 'available' && !a.availableNow) return false;
                if (state.filter === 'full' && !a.full) return false;
                return true;
            });

        filtered.forEach(({ s, idx, a }) => {
            const img = getSeriesImage(s) || PLACEHOLDER_CAR;
            const selected = idx === state.seriesIndex ? ' selected' : '';
            const carCount = s.cars.length;
            const carNames = s.cars.slice(0, 2).map(c => c.name).join(', ') + (carCount > 2 ? ` +${carCount - 2}` : '');
            html += `
                <div class="card static-card lic-marked${selected}${a.licenseOk ? '' : ' license-locked'}" role="button" tabindex="0"
                     style="${licenseMarkStyle(a.license.required)}"
                     onclick="selectSeries(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectSeries(${idx});}">
                    ${imgTag(img, PLACEHOLDER_CAR, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${licenseBadgeHtml(a.license)}
                            ${a.carOwned ? `<span class="card-badge badge-owned">${icon('car')} Машина ${icon('check')}</span>` : '<span class="card-badge badge-muted">Машина не куплена</span>'}
                            ${a.full ? `<span class="card-badge badge-free">Весь сезон ${icon('check')}</span>` : `<span class="card-badge ${a.ownedWeeks ? 'badge-owned' : 'badge-muted'}">${a.ownedWeeks}/${a.total} трасс</span>`}
                        </div>
                        <div class="card-title">${esc(s.series)}</div>
                        <div class="card-sub">${esc(carNames)}</div>
                        <div class="card-sub">${s.tracks.length} ${getNoun(s.tracks.length, 'неделя', 'недели', 'недель')}${s.flags && s.flags.length ? ' • ' + esc(s.flags.map(f => f === 'Heat racing' ? 'Heat racing' : 'Team racing').join(', ')) : ''}</div>
                    </div>
                </div>
            `;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">Ничего не найдено</div>';
    }

    else if (type === 'car') {
        const series = getCurrentSeries();
        if (!series) { modalGrid.innerHTML = ''; return; }
        const filtered = series.cars
            .map((c, idx) => ({ c, idx }))
            .filter(({ c }) => {
                const owned = store.ownedCars.has(c.name);
                if (q && !c.name.toLowerCase().includes(q)) return false;
                if (state.filter === 'owned' && !owned) return false;
                if (state.filter === 'not-owned' && owned) return false;
                return true;
            });

        filtered.forEach(({ c, idx }) => {
            const owned = store.ownedCars.has(c.name);
            const selected = idx === state.carIndex ? ' selected' : '';
            html += `
                <div class="card static-card${selected}" role="button" tabindex="0"
                     onclick="selectCar(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectCar(${idx});}">
                    ${imgTag(c.image, PLACEHOLDER_CAR, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${c.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : (owned ? '<span class="card-badge badge-owned">В гараже</span>' : '<span class="card-badge badge-muted">Не куплена</span>')}
                        </div>
                        <div class="card-title">${esc(c.name)}</div>
                        ${!c.free ? `<div class="card-toggles"><button class="pill-toggle ${owned ? 'on' : ''}" onclick="event.stopPropagation(); toggleOwnedCarByIndex(${idx})">${owned ? icon('check') + ' В гараже' : icon('plus') + ' Добавить в гараж'}</button></div>` : ''}
                    </div>
                </div>
            `;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">Ничего не найдено</div>';
    }

    else if (type === 'track') {
        const series = getCurrentSeries();
        if (!series) { modalGrid.innerHTML = ''; return; }
        const filtered = series.tracks
            .map((t, idx) => ({ t, idx }))
            .filter(({ t }) => {
                const base = getTrackBase(t);
                const owned = store.ownedTracks.has(base);
                const learned = learnedTracks.has(base);
                if (q && !t.track.toLowerCase().includes(q) && !base.toLowerCase().includes(q)) return false;
                if (state.filter === 'owned' && !owned) return false;
                if (state.filter === 'not-owned' && owned) return false;
                if (state.filter === 'learned' && !learned) return false;
                if (state.filter === 'unlearned' && learned) return false;
                return true;
            });

        filtered.forEach(({ t, idx }) => {
            const base = getTrackBase(t);
            const owned = store.ownedTracks.has(base);
            const learned = learnedTracks.has(base);
            const selected = idx === state.trackIndex ? ' selected' : '';
            html += `
                <div class="card static-card${selected}" role="button" tabindex="0"
                     onclick="selectTrack(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectTrack(${idx});}">
                    ${imgTag(t.image, PLACEHOLDER_TRACK, 'card-img')}
                    <div class="card-body">
                        <span class="card-badge">Неделя ${t.week} • ${esc(formatDate(t.date))}</span>
                        <div class="card-title">${esc(t.track)}</div>
                        <div class="card-sub">${esc(t.length)}</div>
                        <div class="card-badges" style="margin-top:0.5rem">
                            ${t.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : (owned ? '<span class="card-badge badge-owned">Куплена</span>' : '<span class="card-badge badge-muted">Не куплена</span>')}
                            ${learned ? `<span class="card-badge badge-learned">${icon('graduation-cap')} Изучена</span>` : ''}
                        </div>
                        <div class="card-toggles">
                            ${!t.free ? `<button class="pill-toggle ${owned ? 'on' : ''}" onclick="event.stopPropagation(); toggleOwnedTrackByIndex(${idx})">${owned ? icon('check') + ' В гараже' : icon('plus') + ' В гараж'}</button>` : ''}
                            ${knowledgeControlHtml(base, 'index', idx)}
                        </div>
                    </div>
                </div>
            `;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">Ничего не найдено</div>';
    }

    else if (type === 'garage') {
        modalGrid.innerHTML = renderGarageTab();
    }

    else if (type === 'recommend') {
        modalGrid.innerHTML = renderRecommendationsTab();
    }

    modalGrid.scrollTop = scrollTop;
}
