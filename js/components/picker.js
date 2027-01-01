// Модальное окно выбора: категория, серия, машина, трасса, гараж и рекомендации.
import { store, state } from '../core/store.js';
import {
    PICKER_TITLES,
    CATEGORY_META,
    LICENSE_ORDER,
    LICENSE_LABELS,
    LICENSE_DISCIPLINES,
    KNOWLEDGE_LEVELS,
    PLACEHOLDER_CAR,
    PLACEHOLDER_TRACK
} from '../core/config.js';
import { icon } from '../core/icons.js';
import { esc, getNoun, imgTag, formatDate, parseIsoLocal, formatRecDate, isTrackWeekClosed } from '../core/utils.js';
import {
    overlay, modalGrid, modalFilters, modalTitle, modalSubtitle, modalLicenseBar, searchInput
} from '../core/dom.js';
import {
    getTrackBase,
    learnedTracks,
    licenseBadgesHtml,
    licenseColor,
    licenseBadgeHtml,
    licenseMarkStyle,
    knowledgeControlHtml,
    categoryBadgesHtml,
    seriesAvailability
} from '../domain/garage.js';
import {
    learnedTracksView,
    learnedCounts,
    learnedFocusList,
    learnedDistribution,
    trackUsageText,
    trackSeriesDetails,
    focusReasonText,
    nextStepText
} from '../domain/learned.js';
import { getCurrentSeries, getSeriesImage } from '../domain/schedule.js';
import { recWeekForDate } from '../domain/recommendations.js';
import {
    saveFilterPanels, loadRecFilters, saveRecFilters, loadLearnedFilters, saveLearnedFilters,
    loadLearnedFocusOpen, saveLearnedFocusOpen, loadLearnedSeries, saveLearnedSeries
} from '../services/storage.js';
import { renderGarageTab } from './garage.js';
import { renderRecommendationsTab } from './recommendations.js';

// Типографика строк в карточке трассы: экранируем текст и подсвечиваем неделю сезона.
function highlightTrackWeek(text) {
    return esc(text)
        .replace(/неделя\s+(\d+)\s*\(([^)]+)\)/gi,
            `<span class="learned-week">неделя $1 <span class="learned-week-date">$2</span></span>`)
        .replace(/неделя\s+(\d+)/gi, '<span class="learned-week">неделя $1</span>')
        .replace(/эта неделя/gi, '<span class="learned-week">эта неделя</span>');
}

function learnedUsageHtml(text) {
    return String(text).split(' • ').map((part, i) => {
        const h = highlightTrackWeek(part);
        return i === 0 && /^\d+\s/.test(part) ? `<b class="learned-info-label">${h}</b>` : h;
    }).join(' • ');
}

function learnedStepHtml(text) {
    const s = String(text);
    const i = s.indexOf(':');
    if (i < 0) return esc(s);
    return `<b class="learned-info-label">${esc(s.slice(0, i + 1))}</b> ${esc(s.slice(i + 1).trim())}`;
}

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
    // Фильтры всегда стартуют свёрнутыми при открытии модалки
    store.filterPanels[type] = false;
    if (type === 'recommend') {
        // «Что могу катать»: восстанавливаем сохранённые фильтры
        const saved = loadRecFilters();
        state.recCategories = Array.isArray(saved.categories) ? saved.categories : [];
        state.recLicenses = Array.isArray(saved.licenses) ? saved.licenses : [];
        state.recKnowledge = Array.isArray(saved.knowledge) ? saved.knowledge : [];
        state.filter = ['available', 'full', 'potential'].includes(saved.status) ? saved.status : 'available';
        state.recHidePast = typeof saved.hidePast === 'boolean' ? saved.hidePast : true;
        state.recSetup = ['all', 'open', 'fixed'].includes(saved.setup) ? saved.setup : 'all';
        state.recDate = null;
    } else if (type === 'learned') {
        state.learnedFilters = loadLearnedFilters();
        state.learnedFocusOpen = loadLearnedFocusOpen();
        state.learnedSeries = loadLearnedSeries();
        state.learnedExpanded = null;
        state.filter = 'all';
        state.recCategories = [];
        state.recLicenses = [];
        state.recKnowledge = [];
        state.recDate = null;
        state.recHidePast = true;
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
    setTimeout(() => searchInput.focus(), 50);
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

// Фильтр по тюнингу: any / open (свободный) / fixed (единый для всех).
export function setRecSetup(id) {
    state.recSetup = ['all', 'open', 'fixed'].includes(id) ? id : 'all';
    state.recExpanded = null;
    saveRecFilters();
    renderPicker(true);
}

export function resetRecFilters() {
    state.recCategories = [];
    state.recLicenses = [];
    state.recKnowledge = [];
    state.filter = 'available';
    state.recSetup = 'all';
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
    state.garageTab = tab === 'tracks' ? 'tracks' : 'cars';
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

// Фильтры модалки «Мои трассы и изученность».
export function setLearnedKnowledge(id) {
    const valid = ['all', 'focus', 'unlearned', '1', '2', '3', '4'];
    state.learnedFilters.knowledge = valid.includes(String(id)) ? String(id) : 'all';
    saveLearnedFilters();
    renderPicker(true);
}

export function setLearnedScope(id) {
    state.learnedFilters.scope = id === 'all' ? 'all' : 'owned';
    saveLearnedFilters();
    renderPicker(true);
}

export function setLearnedSort(id) {
    state.learnedFilters.sort = ['priority', 'weak', 'strong', 'name'].includes(id) ? id : 'priority';
    saveLearnedFilters();
    renderPicker(true);
}

export function toggleLearnedCategory(id) {
    if (!id || id === 'all') {
        state.learnedFilters.categories = [];
    } else if (scheduleCategoryKeys().includes(id)) {
        state.learnedFilters.categories = toggledValue(state.learnedFilters.categories, id);
    }
    saveLearnedFilters();
    renderPicker(true);
}

export function resetLearnedFilters() {
    state.learnedFilters = { knowledge: 'all', scope: 'owned', sort: 'priority', categories: [] };
    saveLearnedFilters();
    renderPicker(true);
}

// Свернуть/развернуть панель «Что стоит прокачать».
export function toggleLearnedFocus() {
    state.learnedFocusOpen = !state.learnedFocusOpen;
    saveLearnedFocusOpen();
    renderPicker(true);
}

// Раскрыть/свернуть «Подробности» в карточке трассы: серии сезона, где она встречается.
export function toggleLearnedDetails(idx) {
    const t = store.allTracksList[idx];
    if (!t) return;
    state.learnedExpanded = state.learnedExpanded === t.base ? null : t.base;
    renderPicker(true);
    if (state.learnedExpanded) {
        setTimeout(() => {
            const panel = modalGrid.querySelector('.learned-details-panel');
            if (!panel) return;
            const gr = modalGrid.getBoundingClientRect();
            const pr = panel.getBoundingClientRect();
            // Панель открылась ниже видимой области — подкручиваем к её началу
            if (pr.top > gr.bottom - 80) {
                modalGrid.scrollTo({ top: modalGrid.scrollTop + (pr.top - gr.top) - 12 });
            }
        }, 0);
    }
}

// Клик по карточке изученной трассы открывает «Подробности»,
// но не мешает кнопкам и контролам внутри карточки.
export function learnedCardClick(event, idx) {
    if (event.target.closest('button, .pill-toggle, .know-control, .know-scale, input, select, a')) return;
    toggleLearnedDetails(idx);
}

// Сортировка серий в «Подробностях» — всегда по неделям (селектор убран).

// Скрыть/показать прошедшие серии в «Подробностях».
export function toggleLearnedSeriesPast() {
    state.learnedSeries = { ...state.learnedSeries, hidePast: !state.learnedSeries.hidePast };
    saveLearnedSeries();
    renderPicker(true);
}

// --- MODAL HEADER / FILTERS ---
function buildPickerSubtitle(type) {
    if (type === 'series') return esc(state.category || '');
    if (type === 'car' || type === 'track') {
        if (state.sessionKind === 'training') {
            return type === 'car'
                ? 'Тренировка трассы • выберите машину из гаража'
                : 'Тренировка трассы • выберите трассу из гаража';
        }
        const s = getCurrentSeries();
        return esc(s ? s.series : '');
    }
    if (type === 'learned') {
        const owned = store.ownedTracks.size;
        let learned = 0, confident = 0, master = 0;
        store.ownedTracks.forEach(base => {
            const lvl = store.trackKnowledge.get(base) || 0;
            if (lvl > 0) learned++;
            if (lvl >= 3) confident++;
            if (lvl >= 4) master++;
        });
        return `${owned} ${getNoun(owned, 'трасса', 'трассы', 'трасс')} в гараже • изучено ${learned} • уверенно ${confident} • мастер ${master}`;
    }
    if (type === 'garage') {
        const cars = store.ownedCars.size;
        const tracks = store.ownedTracks.size;
        const learned = learnedTracks.size;
        return `${cars} ${getNoun(cars, 'авто', 'авто', 'авто')} • ${tracks} ${getNoun(tracks, 'трасса', 'трассы', 'трасс')} • ${learned} ${getNoun(learned, 'изучена', 'изучено', 'изучено')}`;
    }
    if (type === 'recommend') {
        return `${esc(store.scheduleData.season)} • ваши лицензии: ${licenseBadgesHtml({ compact: true })}`;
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
function filterPanelHtml(panel, bodyHtml, summary, activeCount, resetHtml, afterBarHtml, barPrefix) {
    const open = !!store.filterPanels[panel];
    const items = summary.length ? summary : [{ text: 'Без фильтров', active: false }];
    const summaryHtml = items.map(item =>
        `<span class="filter-summary-item${item.active ? ' active' : ''}">${esc(item.text)}</span>`
    ).join('<span class="filter-summary-sep">•</span>');
    const summaryTitle = items.map(item => item.text).join(' • ');
    return `<div class="filter-bar">
        ${barPrefix || ''}
        <div class="filter-summary" title="${esc(summaryTitle)}">${summaryHtml}</div>
        ${resetHtml || ''}
        <button type="button" class="filter-toggle${open ? ' open' : ''}" id="filterToggleBtn" aria-expanded="${open}" aria-controls="filterPanelBody" onclick="toggleFilterPanel('${panel}')" title="${open ? 'Свернуть фильтры' : 'Развернуть фильтры'}">
            ${icon('sliders-horizontal')}<span>Фильтры</span>${activeCount > 0 ? `<span class="filter-count">${activeCount}</span>` : ''}${icon('chevron-down', 'filter-chevron')}
        </button>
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

    // Выбор из гаража для тренировки — без фильтров, только поиск.
    if ((type === 'car' || type === 'track') && state.sessionKind === 'training') {
        modalFilters.innerHTML = '';
        modalFilters.style.display = 'none';
        return;
    }

    if (type === 'learned') {
        const f = state.learnedFilters || { knowledge: 'all', scope: 'owned', sort: 'priority', categories: [] };
        const counts = learnedCounts();
        const catLabel = (c) => (CATEGORY_META[c] && CATEGORY_META[c].label) || c;
        const knowChips = [
            { id: 'all', label: `Все (${counts.all})` },
            { id: 'focus', label: `Стоит прокачать (${counts.focus})`, icon: 'flame' },
            { id: 'unlearned', label: `Не изучены (${counts.unlearned})`, icon: 'circle-dashed' }
        ].concat(KNOWLEDGE_LEVELS.slice(1).map(l => ({
            id: String(l.level),
            label: `${l.chip} (${counts[l.level] || 0})`,
            icon: l.icon
        })));
        const scopeChips = [
            { id: 'owned', label: `В гараже (${store.ownedTracks.size})` },
            { id: 'all', label: `Все трассы (${store.allTracksList.length})` }
        ];
        const sortChips = [
            { id: 'priority', label: 'По приоритету' },
            { id: 'weak', label: 'Слабые сначала' },
            { id: 'strong', label: 'Сильные сначала' },
            { id: 'name', label: 'По алфавиту' }
        ];
        const cats = scheduleCategoryKeys();
        const selectedCats = cats.filter(c => f.categories.includes(c));
        const catChips = [{ id: 'all', label: 'Все' }].concat(cats.map(c => {
            const meta = CATEGORY_META[c] || { icon: 'flag', label: c };
            return { id: c, label: meta.label || c, icon: meta.icon || 'flag' };
        }));

        const bodyHtml =
            filterRowHtml('Знание', knowChips, 'setLearnedKnowledge',
                id => f.knowledge === id, 'Фильтр по уровню знания трассы') +
            filterRowHtml('Показывать', scopeChips, 'setLearnedScope',
                id => f.scope === id, 'Только трассы из гаража или все трассы сезона') +
            filterRowHtml('Категория', catChips, 'toggleLearnedCategory',
                id => id === 'all' ? selectedCats.length === 0 : selectedCats.includes(id),
                'Можно выбрать несколько категорий') +
            filterRowHtml('Сортировка', sortChips, 'setLearnedSort',
                id => f.sort === id, 'Порядок карточек');

        const summary = [];
        const knowChip = knowChips.find(c => c.id === f.knowledge);
        if (f.knowledge !== 'all') summary.push({ text: knowChip ? knowChip.label.replace(/\s*\(\d+\)$/, '') : f.knowledge, active: true });
        if (f.scope === 'all') summary.push({ text: 'Все трассы', active: true });
        if (selectedCats.length) summary.push({ text: selectedCats.map(catLabel).join(', '), active: true });
        if (f.sort !== 'priority') {
            const sortChip = sortChips.find(c => c.id === f.sort);
            summary.push({ text: sortChip ? sortChip.label : f.sort, active: true });
        }
        const activeCount = (f.knowledge !== 'all' ? 1 : 0) + (f.scope === 'all' ? 1 : 0)
            + selectedCats.length + (f.sort !== 'priority' ? 1 : 0);
        const resetHtml = activeCount > 0 ? resetButtonHtml('resetLearnedFilters', 'Сбросить фильтры') : '';
        html = filterPanelHtml('learned', bodyHtml, summary, activeCount, resetHtml);
        modalFilters.innerHTML = html;
        modalFilters.style.display = 'flex';
        return;
    }

    if (type === 'garage') {
        const tabs = [
            { id: 'cars', label: `${icon('car')} Машины (${store.ownedCars.size}/${store.allCarsList.length})` },
            { id: 'tracks', label: `${icon('flag')} Трассы (${store.ownedTracks.size}/${store.allTracksList.length})` }
        ];
        const tabsHtml = '<div class="filter-tabs">' + tabs.map(t =>
            `<button type="button" class="chip ${state.garageTab === t.id ? 'active' : ''}" aria-pressed="${state.garageTab === t.id}" onclick="setGarageTab('${t.id}')">${t.label}</button>`
        ).join('') + '</div>';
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
        html += filterPanelHtml('garage', bodyHtml, summary, activeCount, resetHtml, '', tabsHtml);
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
            { id: 'available', label: 'Готово к заезду' },
            { id: 'full', label: 'Вся серия в гараже' },
            { id: 'potential', label: 'Частично в гараже' }
        ];
        const setupChips = [
            { id: 'all', label: 'Любой' },
            { id: 'open', label: 'Open · свой тюнинг' },
            { id: 'fixed', label: 'Fixed · единый' }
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
                    ${dateWeek != null ? `<span class="hint-week-badge">Неделя ${esc(dateWeek)}</span>` : ''}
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
            filterRowHtml('Показывать', statusChips, 'setFilter', state.filter,
                'Готово к заезду: машина и трасса в гараже • Частично: чего-то не хватает') +
            filterRowHtml('Тюнинг', setupChips, 'setRecSetup', state.recSetup,
                'Open: свободный выбор тюнинга • Fixed: у всех одинаковый') +
            (state.recDate ? '' : filterRowHtml('Недели', weekChips, 'setRecHidePast', state.recHidePast ? 'hide' : 'all', 'Скрыть недели, которые уже закончились'));

        const statusLabels = { available: 'Готово к заезду', full: 'Вся серия в гараже', potential: 'Частично в гараже' };
        const summary = [];
        if (selectedCats.length) summary.push({ text: selectedCats.map(catLabel).join(', '), active: true });
        if (selectedLics.length) summary.push({ text: selectedLics.map(l => LICENSE_LABELS[l] || l).join(', '), active: true });
        if (selectedKnow.length) {
            summary.push({ text: selectedKnow.map(l => KNOWLEDGE_LEVELS[+l].chip).join(', '), active: true });
        }
        summary.push({ text: statusLabels[state.filter] || statusLabels.available, active: state.filter !== 'available' });
        if (state.recSetup && state.recSetup !== 'all') {
            summary.push({ text: state.recSetup === 'open' ? 'Open' : 'Fixed', active: true });
        }
        if (!state.recDate) {
            summary.push({ text: state.recHidePast ? 'Прошедшие скрыты' : 'Все недели', active: !state.recHidePast });
        }

        const activeCount = selectedCats.length + selectedLics.length + selectedKnow.length
            + (state.filter !== 'available' ? 1 : 0)
            + (state.recSetup && state.recSetup !== 'all' ? 1 : 0)
            + (state.recDate ? 1 : 0)
            + (!state.recDate && !state.recHidePast ? 1 : 0);
        const hasNonDefault = selectedCats.length > 0 || selectedLics.length > 0 || selectedKnow.length > 0
            || state.filter !== 'available' || (state.recSetup && state.recSetup !== 'all')
            || (!state.recDate && !state.recHidePast);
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

// Кастомный выпадающий список лицензий в стилистике сайта (нативный select на macOS не стилизуется).
let licenseMenuEl = null;
let licenseMenuState = null;

function ensureLicenseMenu() {
    if (licenseMenuEl) return licenseMenuEl;
    licenseMenuEl = document.createElement('div');
    licenseMenuEl.className = 'mlb-menu';
    licenseMenuEl.setAttribute('role', 'listbox');
    licenseMenuEl.hidden = true;
    document.body.appendChild(licenseMenuEl);
    return licenseMenuEl;
}

function closeLicenseMenu() {
    if (!licenseMenuState) return;
    const { btn } = licenseMenuState;
    licenseMenuState = null;
    if (licenseMenuEl) licenseMenuEl.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

function openLicenseMenu(btn, discipline) {
    if (licenseMenuState && licenseMenuState.btn === btn) { closeLicenseMenu(); return; }
    closeLicenseMenu();
    const menu = ensureLicenseMenu();
    const cur = store.licenses[discipline] || 'Rookie';
    menu.innerHTML = LICENSE_ORDER.map(c => {
        const active = c === cur;
        return `<button type="button" class="mlb-opt${active ? ' active' : ''}" role="option" aria-selected="${active}" style="--opt-lic:${licenseColor(c)}" data-value="${esc(c)}">
            <span class="mlb-opt-dot"></span>
            <span class="mlb-opt-label">${esc(LICENSE_LABELS[c] || c)}</span>
            ${active ? icon('check', 'mlb-opt-check') : ''}
        </button>`;
    }).join('');
    menu.querySelectorAll('.mlb-opt').forEach(opt => {
        opt.addEventListener('click', () => {
            const val = opt.dataset.value;
            closeLicenseMenu();
            setLicense(discipline, val);
        });
    });
    menu.hidden = false;
    menu.style.visibility = 'hidden';
    menu.style.top = '0px';
    menu.style.left = '0px';
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const gap = 6;
    let top = r.bottom + gap;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - gap);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.visibility = '';
    licenseMenuState = { btn, discipline };
    btn.setAttribute('aria-expanded', 'true');
}

document.addEventListener('click', (e) => {
    if (!licenseMenuState) return;
    if (licenseMenuEl && licenseMenuEl.contains(e.target)) return;
    if (licenseMenuState.btn && licenseMenuState.btn.contains(e.target)) return;
    closeLicenseMenu();
});
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !licenseMenuState) return;
    e.stopPropagation();
    closeLicenseMenu();
}, true);
window.addEventListener('resize', closeLicenseMenu);
window.addEventListener('scroll', closeLicenseMenu, true);

// Короткие подписи дисциплин для панели в шапке модалки.
const LICENSE_SHORT_NAMES = {
    sports_car: 'Sports Car',
    formula_car: 'Формула',
    oval: 'Овал',
    dirt_oval: 'Грязь: овал',
    dirt_road: 'Грязь: трасса'
};

// Панель лицензий в строке заголовка модалки «Мой гараж»: отдельный блок, не похожий на фильтры.
function renderLicenseBar() {
    closeLicenseMenu();
    if (!modalLicenseBar) return;
    if (state.picker !== 'garage') {
        modalLicenseBar.classList.add('hidden');
        modalLicenseBar.innerHTML = '';
        return;
    }
    modalLicenseBar.innerHTML = `
        <span class="mlb-title" title="Мои лицензии: действуют на всех вкладках гаража">${icon('id-card')} Лицензии</span>
        <div class="mlb-items">${LICENSE_DISCIPLINES.map(d => {
            const cur = store.licenses[d.id] || 'Rookie';
            const label = LICENSE_LABELS[cur] || cur;
            const name = LICENSE_SHORT_NAMES[d.id] || d.name;
            return `<span class="mlb-item" style="--lic:${licenseColor(cur)}" title="${esc(d.name)}: ${esc(d.desc)}">
                <span class="mlb-name">${icon(d.icon)} ${esc(name)}</span>
                <button type="button" class="mlb-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Лицензия: ${esc(d.name)}" data-discipline="${esc(d.id)}">
                    <span class="mlb-dot"></span>
                    <span class="mlb-val">${esc(label)}</span>
                    ${icon('chevron-down', 'mlb-chevron')}
                </button>
            </span>`;
        }).join('')}</div>`;
    modalLicenseBar.classList.remove('hidden');
    modalLicenseBar.querySelectorAll('.mlb-btn').forEach(btn => {
        btn.addEventListener('click', () => openLicenseMenu(btn, btn.dataset.discipline));
    });
}

// --- RENDER PICKER CONTENT ---
export function renderPicker(preserveScroll) {
    const type = state.picker;
    if (!type) return;

    const scrollTop = preserveScroll ? modalGrid.scrollTop : 0;
    modalGrid.classList.toggle('learned-grid', type === 'learned');

    modalTitle.textContent = state.sessionKind === 'training' && type === 'car'
        ? 'Выберите машину из гаража'
        : (state.sessionKind === 'training' && type === 'track'
            ? 'Выберите трассу из гаража'
            : (PICKER_TITLES[type] || 'Выбор'));
    modalSubtitle.innerHTML = buildPickerSubtitle(type);
    searchInput.parentElement.style.display = '';
    document.querySelector('.modal-close').style.marginLeft = '';
    renderLicenseBar();
    renderFilters();

    const q = state.search;
    let html = '';

    // Тренировка трассы: выбор машины из гаража.
    if (type === 'car' && state.sessionKind === 'training') {
        const filtered = store.allCarsList
            .map((c, idx) => ({ c, idx }))
            .filter(({ c }) => store.ownedCars.has(c.name) && (!q || c.name.toLowerCase().includes(q)));
        filtered.forEach(({ c, idx }) => {
            const selected = c.name === state.trainingCar ? ' selected' : '';
            html += `
                <div class="card static-card${selected}" role="button" tabindex="0"
                     onclick="selectTrainingCar(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectTrainingCar(${idx});}">
                    ${imgTag(c.image, PLACEHOLDER_CAR, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${c.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : '<span class="card-badge badge-owned">В гараже</span>'}
                            ${categoryBadgesHtml(c.cats)}
                        </div>
                        <div class="card-title">${esc(c.name)}</div>
                    </div>
                </div>`;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">В гараже нет машин — добавьте их в «Моём гараже»</div>';
        modalGrid.scrollTop = scrollTop;
        return;
    }

    // Тренировка трассы: выбор трассы из гаража.
    if (type === 'track' && state.sessionKind === 'training') {
        const filtered = store.allTracksList
            .map((t, idx) => ({ t, idx }))
            .filter(({ t }) => store.ownedTracks.has(t.base) && (!q || t.base.toLowerCase().includes(q)));
        filtered.forEach(({ t, idx }) => {
            const learned = learnedTracks.has(t.base);
            const selected = t.base === state.trainingTrack ? ' selected' : '';
            html += `
                <div class="card static-card${selected}" role="button" tabindex="0"
                     onclick="selectTrainingTrack(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectTrainingTrack(${idx});}">
                    ${imgTag(t.image, PLACEHOLDER_TRACK, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${t.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : '<span class="card-badge badge-owned">Куплена</span>'}
                            ${learned ? `<span class="card-badge badge-learned">${icon('graduation-cap')} Изучена</span>` : ''}
                            ${categoryBadgesHtml(t.cats)}
                        </div>
                        <div class="card-title">${esc(t.base)}</div>
                        <div class="card-toggles">${knowledgeControlHtml(t.base, 'global', idx)}</div>
                    </div>
                </div>`;
        });
        modalGrid.innerHTML = html || '<div class="modal-empty">В гараже нет трасс — добавьте их в «Моём гараже»</div>';
        modalGrid.scrollTop = scrollTop;
        return;
    }

    // «Мои трассы и изученность»: приоритет прокачки, фильтры, массовые действия и быстрый старт тренировки.
    if (type === 'learned') {
        const f = state.learnedFilters || { knowledge: 'all', scope: 'owned', sort: 'priority', categories: [] };
        const rows = learnedTracksView();
        const counts = learnedCounts();
        const focus = learnedFocusList(3);
        const dist = learnedDistribution();
        let topHtml = '';

        // Панель «Что стоит прокачать» и распределение по уровням — для трасс гаража.
        if (f.scope !== 'all' && dist.total > 0) {
            const distHtml = `
                <div class="learned-dist-wrap">
                    <div class="learned-dist" title="Распределение трасс гаража по уровням знания">
                        ${dist.counts.map((n, lvl) => n
                            ? `<span class="ld-seg ld-${lvl}" style="width:${(n / dist.total * 100).toFixed(1)}%" title="${esc(KNOWLEDGE_LEVELS[lvl].name)}: ${n}"></span>`
                            : '').join('')}
                    </div>
                    <div class="learned-dist-legend">
                        ${dist.counts.map((n, lvl) => `<span class="ld-item ld-${lvl}"><i></i>${esc(KNOWLEDGE_LEVELS[lvl].chip)} <b>${n}</b></span>`).join('')}
                    </div>
                </div>`;
            const itemsHtml = focus.items.map(({ t, idx, lvl, pr }) => {
                const cur = KNOWLEDGE_LEVELS[lvl];
                return `<div class="lfp-item">
                    <div class="lfp-info">
                        <div class="lfp-name">${esc(t.base)}</div>
                        <div class="lfp-reason">${icon('flame')} ${esc(focusReasonText(pr))}</div>
                    </div>
                    <div class="lfp-actions">
                        <span class="lfp-lvl k${lvl}" title="Текущий уровень: ${esc(cur.name)}">${icon(cur.icon)} ${esc(cur.chip)}</span>
                        <button type="button" class="btn-mini primary" onclick="upgradeTrackLevelByGlobalIndex(${idx})" title="${esc(nextStepText(lvl))}">${icon('plus')} +1</button>
                    </div>
                </div>`;
            }).join('');
            const focusOpen = !!state.learnedFocusOpen;
            topHtml = `<div class="learned-focus-panel${focusOpen ? '' : ' collapsed'}">
                <button type="button" class="lfp-head" onclick="toggleLearnedFocus()" aria-expanded="${focusOpen}" title="${focusOpen ? 'Свернуть блок' : 'Развернуть блок'}">
                    <span class="lfp-title">${icon('target')} Что стоит прокачать</span>
                    <span class="lfp-head-right">
                        <span class="lfp-sub">${focus.total
                            ? `${focus.total} ${getNoun(focus.total, 'трасса', 'трассы', 'трасс')} в гараже ниже «Мастера»`
                            : 'Все трассы гаража на максимуме'}</span>
                        <span class="lfp-chevron">${icon('chevron-down')}</span>
                    </span>
                </button>
                ${focusOpen ? `${itemsHtml ? `<div class="lfp-list">${itemsHtml}</div>` : ''}${distHtml}` : ''}
            </div>`;
        }

        const toolbarHtml = `<div class="learned-toolbar">
            <span class="lt-count">Показано: <b>${rows.length}</b>${rows.length !== counts.all ? ` из ${counts.all}` : ''}</span>
            <div class="lt-actions">
                <button type="button" class="btn-mini" onclick="bulkLearnedAction('raise')" title="Поднять до уровня «Уверенно» все показанные трассы ниже этого уровня">${icon('chevron-up')} До «Уверенно»</button>
                <button type="button" class="btn-mini danger" onclick="bulkLearnedAction('reset')" title="Сбросить изученность у всех показанных трасс">${icon('refresh-cw')} Сбросить</button>
            </div>
        </div>`;

        rows.forEach(({ t, idx, lvl, owned, pr }) => {
            const learned = lvl > 0;
            const cur = KNOWLEDGE_LEVELS[lvl];
            const detailsOpen = state.learnedExpanded === t.base;
            let detailsHtml = '';
            if (detailsOpen) {
                const ls = state.learnedSeries || { sort: 'week', hidePast: false };
                let uses = trackSeriesDetails(t.base);
                const pastCount = uses.filter(u => u.past).length;
                if (ls.hidePast) uses = uses.filter(u => !u.past);
                if (ls.sort === 'week') {
                    uses = [...uses].sort((a, b) =>
                        (a.past - b.past) || (a.week - b.week)
                        || String(a.date).localeCompare(String(b.date))
                        || String(a.series).localeCompare(String(b.series)));
                }
                const seriesItems = uses.map(u => {
                    const meta = CATEGORY_META[u.category] || { icon: 'flag', label: u.category, color: '#71717a' };
                    const tags = [];
                    if (u.thisWeek) tags.push(`<span class="ld-tag week">${icon('target')} эта неделя</span>`);
                    if (u.past) tags.push('<span class="ld-tag muted">прошла</span>');
                    else if (u.available) tags.push(`<span class="ld-tag ok">${icon('check')} доступна</span>`);
                    else if (!u.licenseOk) tags.push('<span class="ld-tag warn">нужна лицензия</span>');
                    else if (!u.carOwned) tags.push('<span class="ld-tag muted">нет машины в гараже</span>');
                    return `<div class="ld-series-item" style="--cat-color:${esc(meta.color || '#71717a')}">
                        <div class="ld-series-thumb">
                            ${imgTag(u.image, PLACEHOLDER_CAR, 'ld-series-img')}
                            ${tags.length ? `<div class="ld-thumb-tags">${tags.join('')}</div>` : ''}
                            <div class="ld-thumb-week">${icon('flag')} Неделя ${esc(String(u.week))} · ${esc(formatDate(u.date))}</div>
                        </div>
                        <div class="ld-series-name">${icon(meta.icon || 'flag')} <span>${esc(u.series)}</span></div>
                        <div class="ld-series-meta"><span class="ld-meta-chip cat">${icon(meta.icon || 'flag')} ${esc(meta.label || u.category)}</span></div>
                    </div>`;
                }).join('');
                detailsHtml = `<div class="learned-details-panel">
                    <div class="ldp-head">
                        <div class="ldp-title">${icon('list-todo')} <span>Серии сезона${uses.length ? ` <b>${uses.length}</b>` : ''} · <span class="ldp-track">${esc(t.base)}</span></span></div>
                        <div class="ldp-controls">
                            ${pastCount ? `<button type="button" class="ldp-chip${ls.hidePast ? ' on' : ''}" onclick="toggleLearnedSeriesPast()" title="${ls.hidePast ? 'Показать прошедшие серии' : 'Скрыть прошедшие серии'}">${icon(ls.hidePast ? 'check' : 'clock')} ${ls.hidePast ? 'Прошлые скрыты' : 'Скрыть прошлые'}${ls.hidePast ? '' : ` (${pastCount})`}</button>` : ''}
                            <button type="button" class="btn-mini" onclick="toggleLearnedDetails(${idx})" title="Скрыть серии сезона">${icon('x')} Скрыть</button>
                        </div>
                    </div>
                    ${uses.length
                        ? `<div class="ld-series-list">${seriesItems}</div>`
                        : '<div class="ld-series-empty">В расписании сезона эта трасса не встречается</div>'}
                </div>`;
            }
            const focusLine = pr.focus
                ? `<div class="learned-focus-line">${icon('flame')} <span><b class="learned-info-label">Стоит прокачать:</b> ${highlightTrackWeek(focusReasonText(pr))}</span></div>`
                : '';
            const actions = [];
            if (lvl < 4) {
                actions.push(`<button type="button" class="btn-mini primary" onclick="upgradeTrackLevelByGlobalIndex(${idx})" title="${esc(nextStepText(lvl))}">${icon('plus')} Прокачать</button>`);
            }
            if (owned) {
                actions.push(`<button type="button" class="btn-mini" onclick="startTrainingFromTrack(${idx})">${icon('wrench')} Тренировка</button>`);
            }
            if (lvl > 0) {
                actions.push(`<button type="button" class="btn-mini learned-reset" onclick="resetTrackLevelByGlobalIndex(${idx})" title="Сбросить изученность трассы">${icon('x')} Сбросить</button>`);
            }
            const catsHtml = categoryBadgesHtml(t.cats);
            html += `
                <div class="card static-card learned-card${pr.focus ? ' focus' : ''}${detailsOpen ? ' details-open' : ''}" onclick="learnedCardClick(event, ${idx})" title="Нажмите, чтобы открыть серии сезона">
                    <div class="learned-card-top">
                        ${imgTag(t.image, PLACEHOLDER_TRACK, 'card-img')}
                        <div class="learned-card-head">
                            <div class="card-title">${esc(t.base)}</div>
                            <div class="learned-status-row">
                                ${t.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : (owned ? '<span class="card-badge badge-owned">Куплена</span>' : '<span class="card-badge badge-muted">Не куплена</span>')}
                                ${learned ? `<span class="card-badge badge-learned">${icon('graduation-cap')} ${esc(cur.chip)}</span>` : '<span class="card-badge badge-muted">Не изучена</span>'}
                            </div>
                            <div class="learned-usage-row">
                                <div class="learned-usage">${icon('calendar')} <span>${learnedUsageHtml(trackUsageText(pr.usage))}</span></div>
                            </div>
                        </div>
                    </div>
                    <div class="card-body">
                        ${catsHtml ? `<div class="learned-cats">${catsHtml}</div>` : ''}
                        ${focusLine}
                        <div class="learned-step">${icon('target')} <span>${learnedStepHtml(nextStepText(lvl))}</span></div>
                        <div class="card-toggles">
                            ${f.scope === 'all' && !t.free ? `<button class="pill-toggle ${owned ? 'on' : ''}" onclick="toggleOwnedTrackByGlobalIndex(${idx})" title="Нажмите, чтобы изменить">${owned ? icon('check') + ' В гараже' : icon('plus') + ' В гараж'}</button>` : ''}
                            ${knowledgeControlHtml(t.base, 'global', idx)}
                        </div>
                        <div class="learned-actions">${actions.join('')}</div>
                    </div>
                </div>${detailsHtml}`;
        });
        modalGrid.innerHTML = topHtml + toolbarHtml
            + (html || '<div class="modal-empty">Ничего не найдено — измените фильтры или поиск</div>');
        modalGrid.scrollTop = scrollTop;
        return;
    }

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
                        ${s.url ? `<div class="card-toggles"><a class="card-link" href="${esc(s.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Официальная страница серии на iRacing.com">${icon('external-link')} Открыть на iRacing.com</a></div>` : ''}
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
            // Прошедшую неделю показываем, но выбрать нельзя: карточка серая и без обработчиков.
            const past = isTrackWeekClosed(t.date);
            html += `
                <div class="card static-card track-card${selected}${past ? ' track-past' : ''}"${past ? ' aria-disabled="true" title="Неделя уже прошла — выбор недоступен"' : ` role="button" tabindex="0"
                     onclick="selectTrack(${idx})"
                     onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();selectTrack(${idx});}"`}>
                    <div class="track-card-media">
                        ${imgTag(t.image, PLACEHOLDER_TRACK, 'card-img')}
                        <span class="track-week-chip">Неделя ${t.week}</span>
                    </div>
                    <div class="card-body">
                        <div class="card-title">${esc(t.track)}</div>
                        <div class="track-card-meta">
                            <span class="track-meta-item">${icon('calendar')} ${esc(formatDate(t.date))}</span>
                            ${t.length ? `<span class="track-meta-item">${icon('route')} ${esc(t.length)}</span>` : ''}
                        </div>
                        <div class="card-badges track-card-badges">
                            ${past ? `<span class="card-badge badge-muted">${icon('lock')} Неделя прошла</span>` : ''}
                            ${t.free ? `<span class="card-badge badge-free">${icon('sparkles')} Входит в подписку</span>` : (owned ? `<span class="card-badge badge-owned">${icon('check')} Куплена</span>` : `<span class="card-badge badge-muted">${icon('lock')} Не куплена</span>`)}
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
