// Модальное окно выбора: категория, серия, машина, трасса, гараж и рекомендации.
import { store, state } from '../core/store.js';
import {
    PICKER_TITLES,
    CATEGORY_META,
    LICENSE_ORDER,
    LICENSE_LABELS,
    KNOWLEDGE_LEVELS,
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
    licenseBadgesHtml,
    licenseColor,
    licenseBadgeHtml,
    licenseMarkStyle,
    knowledgeControlHtml,
    seriesAvailability
} from '../domain/garage.js';
import { getCurrentSeries, getSeriesImage } from '../domain/schedule.js';
import { recWeekForDate } from '../domain/recommendations.js';
import { saveFilterPanels, loadRecFilters, saveRecFilters } from '../services/storage.js';
import { renderGarageTab } from './garage.js';
import { renderRecommendationsTab } from './recommendations.js';

export function openPicker(type, opts) {
    if (!store.scheduleData) return;
    if (!type || !PICKER_TITLES[type]) return;
    if ((type === 'series' || type === 'car' || type === 'track') && !getCurrentSeries()) return;

    state.picker = type;
    state.search = "";
    state.garageTab = 'cars';
    state.garageCategories = [];
    state.garageAccess = 'all';
    state.garageKnowledge = 'all';
    state.recExpanded = null;
    if (type === 'recommend') {
        // «Что могу катать»: восстанавливаем сохранённые фильтры
        const saved = loadRecFilters();
        state.recCategories = Array.isArray(saved.categories) ? saved.categories : [];
        state.recLicenses = Array.isArray(saved.licenses) ? saved.licenses : [];
        state.recKnowledge = Array.isArray(saved.knowledge) ? saved.knowledge : [];
        state.filter = ['available', 'full', 'potential'].includes(saved.status) ? saved.status : 'available';
        state.recHidePast = typeof saved.hidePast === 'boolean' ? saved.hidePast : true;
        state.recDate = null;
    } else {
        state.filter = 'all';
        state.recCategories = [];
        state.recLicenses = [];
        state.recKnowledge = [];
        state.recDate = null;
        state.recHidePast = true;
    }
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
    if (state.picker === 'recommend') {
        state.recExpanded = null;
        saveRecFilters();
    }
    renderPicker(true);
}

// Свернуть/развернуть блок фильтров текущего пикера; состояние хранится в localStorage.
export function toggleFilterPanel(panel) {
    const key = panel || state.picker;
    if (!key || !(key in store.filterPanels)) return;
    store.filterPanels[key] = !store.filterPanels[key];
    saveFilterPanels();
    const open = !!store.filterPanels[key];
    const body = document.getElementById('filterPanelBody');
    if (body) body.classList.toggle('open', open);
    const btn = document.getElementById('filterToggleBtn');
    if (btn) {
        btn.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', String(open));
        btn.title = open ? 'Свернуть фильтры' : 'Развернуть фильтры';
    }
}

function toggledValue(list, id) {
    return list.includes(id) ? list.filter(x => x !== id) : list.concat(id);
}

function scheduleCategoryKeys() {
    return Object.keys((store.scheduleData && store.scheduleData.categories) || {});
}

function scheduleLicenseIds() {
    const present = new Set();
    Object.values((store.scheduleData && store.scheduleData.categories) || {}).forEach(list => {
        (list || []).forEach(s => present.add(s.license || 'Rookie'));
    });
    return LICENSE_ORDER.filter(l => present.has(l));
}

// Мультивыбор категорий в «Что могу катать»: пустой список — все категории.
export function toggleRecCategory(id) {
    if (!id || id === 'all') {
        state.recCategories = [];
    } else if (scheduleCategoryKeys().includes(id)) {
        state.recCategories = toggledValue(state.recCategories, id);
    }
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

// Мультивыбор лицензий в «Что могу катать»: пустой список — любые лицензии.
export function toggleRecLicense(id) {
    if (!id || id === 'all') {
        state.recLicenses = [];
    } else if (scheduleLicenseIds().includes(id)) {
        state.recLicenses = toggledValue(state.recLicenses, id);
    }
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

// Мультивыбор уровней знания трассы в «Что могу катать»: пустой список — любой уровень.
export function toggleRecKnowledge(id) {
    const valid = KNOWLEDGE_LEVELS.map(l => String(l.level));
    if (!id || id === 'all') {
        state.recKnowledge = [];
    } else if (valid.includes(id)) {
        state.recKnowledge = toggledValue(state.recKnowledge, id);
    }
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

export function setRecHidePast(id) {
    state.recHidePast = id === 'hide';
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

export function resetRecFilters() {
    state.recCategories = [];
    state.recLicenses = [];
    state.recKnowledge = [];
    state.filter = 'available';
    if (!state.recDate) state.recHidePast = true;
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

export function clearRecDate() {
    state.recDate = null;
    state.recHidePast = true;
    state.recExpanded = null;
    saveRecFilters();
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

// Мультивыбор категорий в «Моём гараже»: пустой список — все категории.
export function toggleGarageCategory(id) {
    if (!id || id === 'all') {
        state.garageCategories = [];
    } else if (scheduleCategoryKeys().includes(id)) {
        state.garageCategories = toggledValue(state.garageCategories, id);
    }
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
    state.garageCategories = [];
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
        return `${cars} ${getNoun(cars, 'авто', 'авто', 'авто')} • ${tracks} ${getNoun(tracks, 'трасса', 'трассы', 'трасс')} • ${learned} ${getNoun(learned, 'изучена', 'изучено', 'изучено')} • ${icon('id-card')} ${licenseBadgesHtml()}`;
    }
    if (type === 'recommend') {
        return `${esc(store.scheduleData.season)} • ваши лицензии: ${licenseBadgesHtml()} • с учётом гаража`;
    }
    return esc(store.scheduleData.season || '');
}

function filterRowHtml(label, chips, handler, isActive, title) {
    const activeFn = typeof isActive === 'function' ? isActive : (id) => isActive === id;
    return `<div class="filter-row">
        <span class="filter-label">${label}</span>
        <div class="filter-group">${chips.map(c => {
            const active = !!activeFn(c.id);
            return `<button type="button" class="chip${active ? ' active' : ''}" aria-pressed="${active}" onclick="${handler}('${esc(c.id)}')"${title ? ` title="${esc(title)}"` : ''}>${c.dot ? `<span class="lic-dot" style="background:${c.dot}"></span>` : ''}${c.icon ? icon(c.icon) + ' ' : ''}${esc(c.label)}</button>`;
        }).join('')}</div>
    </div>`;
}

function filterChipGroupHtml(chips) {
    return '<div class="filter-group">' + chips.map(c => {
        const active = state.filter === c.id;
        return `<button type="button" class="chip${active ? ' active' : ''}" aria-pressed="${active}" onclick="setFilter('${esc(c.id)}')">${c.icon ? icon(c.icon) + ' ' : ''}${esc(c.label)}</button>`;
    }).join('') + '</div>';
}

// Компактная панель фильтров: строка с кнопкой-переключателем и сводкой выбранных фильтров,
// под ней — раскрываемый блок с самими фильтрами.
function filterPanelHtml(panel, bodyHtml, summary, activeCount, resetHtml, afterBarHtml) {
    const open = !!store.filterPanels[panel];
    const items = summary.length ? summary : [{ text: 'Без фильтров', active: false }];
    const summaryHtml = items.map(item =>
        `<span class="filter-summary-item${item.active ? ' active' : ''}">${esc(item.text)}</span>`
    ).join('<span class="filter-summary-sep">•</span>');
    const summaryTitle = items.map(item => item.text).join(' • ');
    return `<div class="filter-bar">
        <button type="button" class="filter-toggle${open ? ' open' : ''}" id="filterToggleBtn" aria-expanded="${open}" aria-controls="filterPanelBody" onclick="toggleFilterPanel('${panel}')" title="${open ? 'Свернуть фильтры' : 'Развернуть фильтры'}">
            ${icon('sliders-horizontal')}<span>Фильтры</span>${activeCount > 0 ? `<span class="filter-count">${activeCount}</span>` : ''}${icon('chevron-down', 'filter-chevron')}
        </button>
        <div class="filter-summary" title="${esc(summaryTitle)}">${summaryHtml}</div>
        ${resetHtml || ''}
    </div>
    ${afterBarHtml || ''}
    <div class="filter-body${open ? ' open' : ''}" id="filterPanelBody">${bodyHtml}</div>`;
}

function resetButtonHtml(action, title) {
    return `<button type="button" class="chip chip-reset filter-reset" onclick="${action}()" title="${esc(title)}">${icon('x')} Сбросить</button>`;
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
        html += '<div class="filter-tabs">' + tabs.map(t =>
            `<button type="button" class="chip ${state.garageTab === t.id ? 'active' : ''}" aria-pressed="${state.garageTab === t.id}" onclick="setGarageTab('${t.id}')">${t.label}</button>`
        ).join('') + '</div>';

        if (state.garageTab === 'cars' || state.garageTab === 'tracks') {
            const cats = scheduleCategoryKeys();
            const selectedCats = cats.filter(c => state.garageCategories.includes(c));
            const catLabel = (c) => (CATEGORY_META[c] && CATEGORY_META[c].label) || c;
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

            let bodyHtml = '';
            bodyHtml += filterRowHtml('Категория', catChips, 'toggleGarageCategory',
                id => id === 'all' ? selectedCats.length === 0 : selectedCats.includes(id),
                'Тип серии, в которой используется контент. Можно выбрать несколько');
            bodyHtml += filterRowHtml('Наличие', statusChips, 'setFilter', state.filter);
            if (state.garageTab === 'tracks') {
                const knowChips = [
                    { id: 'all', label: 'Все' },
                    { id: 'learned', label: 'Изучены', icon: 'graduation-cap' },
                    { id: 'unlearned', label: 'Не изучены' }
                ];
                bodyHtml += filterRowHtml('Знание', knowChips, 'setGarageKnowledge', state.garageKnowledge, 'Уровень знания трассы');
            }
            bodyHtml += filterRowHtml('Контент', accessChips, 'setGarageAccess', state.garageAccess, 'Входит в подписку или покупается отдельно');

            const summary = [];
            if (selectedCats.length) summary.push({ text: selectedCats.map(catLabel).join(', '), active: true });
            if (state.filter !== 'all') {
                const label = state.filter === 'owned'
                    ? (state.garageTab === 'cars' ? 'В гараже' : 'Куплены')
                    : 'Не куплены';
                summary.push({ text: label, active: true });
            }
            if (state.garageTab === 'tracks' && state.garageKnowledge !== 'all') {
                summary.push({ text: state.garageKnowledge === 'learned' ? 'Изучены' : 'Не изучены', active: true });
            }
            if (state.garageAccess !== 'all') {
                summary.push({ text: state.garageAccess === 'free' ? 'В подписке' : 'Платные', active: true });
            }
            const activeCount = selectedCats.length
                + (state.filter !== 'all' ? 1 : 0)
                + (state.garageTab === 'tracks' && state.garageKnowledge !== 'all' ? 1 : 0)
                + (state.garageAccess !== 'all' ? 1 : 0);
            const resetHtml = activeCount > 0 ? resetButtonHtml('resetGarageFilters', 'Сбросить фильтры гаража') : '';
            html += filterPanelHtml('garage', bodyHtml, summary, activeCount, resetHtml);
        }
        modalFilters.innerHTML = html;
        modalFilters.style.display = 'flex';
        return;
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
        const cats = scheduleCategoryKeys();
        const selectedCats = cats.filter(c => state.recCategories.includes(c));
        const catLabel = (c) => (CATEGORY_META[c] && CATEGORY_META[c].label) || c;
        const licIds = scheduleLicenseIds();
        const selectedLics = licIds.filter(l => state.recLicenses.includes(l));
        const catChips = [{ id: 'all', label: 'Все' }].concat(cats.map(c => {
            const meta = CATEGORY_META[c] || { icon: 'flag', label: c };
            return { id: c, label: meta.label || c, icon: meta.icon || 'flag' };
        }));
        const licChips = [{ id: 'all', label: 'Любая' }].concat(
            licIds.map(l => ({ id: l, label: LICENSE_LABELS[l] || l, dot: licenseColor(l) }))
        );
        const selectedKnow = KNOWLEDGE_LEVELS.map(l => String(l.level)).filter(l => state.recKnowledge.includes(l));
        const knowChips = [{ id: 'all', label: 'Любое' }].concat(
            KNOWLEDGE_LEVELS.map(l => ({ id: String(l.level), label: l.chip, icon: l.icon }))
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
                    <span class="filter-hint">${dateWeek != null ? `<span class="hint-week-badge">Неделя ${esc(dateWeek)}</span> нажмите, чтобы снять дату` : 'На эту дату нет недели сезона • нажмите, чтобы снять'}</span>
                </div>
            </div>`;
        }

        const bodyHtml =
            filterRowHtml('Категория', catChips, 'toggleRecCategory',
                id => id === 'all' ? selectedCats.length === 0 : selectedCats.includes(id),
                'Можно выбрать несколько категорий') +
            filterRowHtml('Лицензия', licChips, 'toggleRecLicense',
                id => id === 'all' ? selectedLics.length === 0 : selectedLics.includes(id),
                'Можно выбрать несколько лицензий') +
            filterRowHtml('Знание трассы', knowChips, 'toggleRecKnowledge',
                id => id === 'all' ? selectedKnow.length === 0 : selectedKnow.includes(id),
                'Можно выбрать несколько уровней') +
            filterRowHtml('Показывать', statusChips, 'setFilter', state.filter) +
            (state.recDate ? '' : filterRowHtml('Недели', weekChips, 'setRecHidePast', state.recHidePast ? 'hide' : 'all', 'Скрыть недели, которые уже закончились'));

        const statusLabels = { available: 'Можно сейчас', full: 'Весь сезон', potential: 'Потенциально' };
        const summary = [];
        if (selectedCats.length) summary.push({ text: selectedCats.map(catLabel).join(', '), active: true });
        if (selectedLics.length) summary.push({ text: selectedLics.map(l => LICENSE_LABELS[l] || l).join(', '), active: true });
        if (selectedKnow.length) {
            summary.push({ text: selectedKnow.map(l => KNOWLEDGE_LEVELS[+l].chip).join(', '), active: true });
        }
        summary.push({ text: statusLabels[state.filter] || statusLabels.available, active: state.filter !== 'available' });
        if (!state.recDate) {
            summary.push({ text: state.recHidePast ? 'Прошедшие скрыты' : 'Все недели', active: !state.recHidePast });
        }

        const activeCount = selectedCats.length + selectedLics.length + selectedKnow.length
            + (state.filter !== 'available' ? 1 : 0)
            + (state.recDate ? 1 : 0)
            + (!state.recDate && !state.recHidePast ? 1 : 0);
        const hasNonDefault = selectedCats.length > 0 || selectedLics.length > 0 || selectedKnow.length > 0
            || state.filter !== 'available' || (!state.recDate && !state.recHidePast);
        const resetHtml = hasNonDefault ? resetButtonHtml('resetRecFilters', 'Сбросить фильтры к значениям по умолчанию') : '';
        html = filterPanelHtml('recommend', bodyHtml, summary, activeCount, resetHtml, dateRow);
        modalFilters.innerHTML = html;
        modalFilters.style.display = 'flex';
        return;
    }

    if (!chips.length) {
        modalFilters.innerHTML = '';
        modalFilters.style.display = 'none';
        return;
    }

    const activeChip = chips.find(c => c.id === state.filter) || chips[0];
    const summary = [{ text: activeChip.label, active: state.filter !== 'all' }];
    html = filterPanelHtml(type, filterChipGroupHtml(chips), summary, state.filter !== 'all' ? 1 : 0, '');
    modalFilters.innerHTML = html;
    modalFilters.style.display = 'flex';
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
