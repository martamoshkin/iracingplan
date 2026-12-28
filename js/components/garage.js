// Вкладки «Мой гараж»: машины, трассы и лицензии.
import { store, state } from '../core/store.js';
import { LICENSE_ORDER, LICENSE_DISCIPLINES, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { icon } from '../core/icons.js';
import { esc, imgTag } from '../core/utils.js';
import {
    learnedTracks,
    categoryBadgesHtml,
    knowledgeControlHtml,
    licenseRequiredText
} from '../domain/garage.js';

function garageEmptyHtml() {
    const hasFilters = state.filter !== 'all' || state.garageCategories.length > 0 || state.garageAccess !== 'all'
        || (state.garageTab === 'tracks' && state.garageKnowledge !== 'all') || !!state.search;
    if (!hasFilters) return '<div class="modal-empty">Ничего не найдено</div>';
    return `<div class="modal-empty">Ничего не найдено<br><button type="button" class="chip chip-reset" style="margin-top:0.8rem" onclick="resetGarageFilters(true)">${icon('x')} Сбросить фильтры и поиск</button></div>`;
}

export function renderGarageTab() {
    const q = state.search;
    let html = '';

    if (state.garageTab === 'cars') {
        const catFilter = state.garageCategories || [];
        const accessFilter = state.garageAccess || 'all';
        const filtered = store.allCarsList
            .map((c, idx) => ({ c, idx }))
            .filter(({ c }) => {
                const owned = store.ownedCars.has(c.name);
                if (q && !c.name.toLowerCase().includes(q)) return false;
                if (catFilter.length && !catFilter.some(cat => c.cats && c.cats.has(cat))) return false;
                if (accessFilter === 'free' && !c.free) return false;
                if (accessFilter === 'paid' && c.free) return false;
                if (state.filter === 'owned' && !owned) return false;
                if (state.filter === 'not-owned' && owned) return false;
                return true;
            });

        filtered.forEach(({ c, idx }) => {
            const owned = store.ownedCars.has(c.name);
            html += `
                <div class="card static-card">
                    ${imgTag(c.image, PLACEHOLDER_CAR, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${c.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : (owned ? '<span class="card-badge badge-owned">В гараже</span>' : '<span class="card-badge badge-muted">Не куплена</span>')}
                            ${categoryBadgesHtml(c.cats)}
                        </div>
                        <div class="card-title">${esc(c.name)}</div>
                        ${!c.free ? `<div class="card-toggles"><button class="pill-toggle ${owned ? 'on' : ''}" onclick="toggleOwnedCarByGlobalIndex(${idx})" title="Нажмите, чтобы изменить">${owned ? icon('check') + ' В гараже' : icon('plus') + ' Добавить в гараж'}</button></div>` : ''}
                    </div>
                </div>
            `;
        });
        return html || garageEmptyHtml();
    }

    if (state.garageTab === 'tracks') {
        const catFilter = state.garageCategories || [];
        const accessFilter = state.garageAccess || 'all';
        const knowFilter = state.garageKnowledge || 'all';
        const filtered = store.allTracksList
            .map((t, idx) => ({ t, idx }))
            .filter(({ t }) => {
                const owned = store.ownedTracks.has(t.base);
                const learned = learnedTracks.has(t.base);
                if (q && !t.base.toLowerCase().includes(q)) return false;
                if (catFilter.length && !catFilter.some(cat => t.cats && t.cats.has(cat))) return false;
                if (accessFilter === 'free' && !t.free) return false;
                if (accessFilter === 'paid' && t.free) return false;
                if (state.filter === 'owned' && !owned) return false;
                if (state.filter === 'not-owned' && owned) return false;
                if (knowFilter === 'learned' && !learned) return false;
                if (knowFilter === 'unlearned' && learned) return false;
                return true;
            });

        filtered.forEach(({ t, idx }) => {
            const owned = store.ownedTracks.has(t.base);
            const learned = learnedTracks.has(t.base);
            html += `
                <div class="card static-card">
                    ${imgTag(t.image, PLACEHOLDER_TRACK, 'card-img')}
                    <div class="card-body">
                        <div class="card-badges">
                            ${t.free ? '<span class="card-badge badge-free">Входит в подписку</span>' : (owned ? '<span class="card-badge badge-owned">Куплена</span>' : '<span class="card-badge badge-muted">Не куплена</span>')}
                            ${learned ? `<span class="card-badge badge-learned">${icon('graduation-cap')} Изучена</span>` : ''}
                            ${categoryBadgesHtml(t.cats)}
                        </div>
                        <div class="card-title">${esc(t.base)}</div>
                        <div class="card-toggles">
                            ${!t.free ? `<button class="pill-toggle ${owned ? 'on' : ''}" onclick="toggleOwnedTrackByGlobalIndex(${idx})" title="Нажмите, чтобы изменить">${owned ? icon('check') + ' Куплена' : icon('plus') + ' Купить'}</button>` : ''}
                            ${knowledgeControlHtml(t.base, 'global', idx)}
                        </div>
                    </div>
                </div>
            `;
        });
        return html || garageEmptyHtml();
    }

    // Вкладка «Лицензии»: выбор имеющихся лицензий по дисциплинам
    LICENSE_DISCIPLINES.forEach(d => {
        const cur = store.licenses[d.id] || 'Rookie';
        html += `
            <div class="license-card">
                <div class="license-head">
                    <div>
                        <div class="license-name">${icon(d.icon)} ${esc(d.name)}</div>
                        <div class="license-desc">${esc(d.desc)}</div>
                    </div>
                    <div>
                        <div class="license-current">Ваша лицензия: <b>${esc(licenseRequiredText(cur))}</b></div>
                    </div>
                </div>
                <div class="license-classes">
                    ${LICENSE_ORDER.map(c => `<button class="lic-btn ${c === cur ? 'active' : ''}" onclick="setLicense('${d.id}','${c}')">${esc(licenseRequiredText(c))}</button>`).join('')}
                </div>
            </div>
        `;
    });
    html += `<div class="profile-note">
        <b>Как это работает.</b> Планировщик считает серию доступной, если ваша лицензия не ниже требуемой iRacing
        (например, с Class C доступны серии Rookie, D и C). У каждой дисциплины своя лицензия: Sports Car и Formula Car учитываются раздельно,
        как в iRacing. Требования берутся из актуального расписания <code>schedule.json</code>.
        <br><br>
        <b>Хранение данных.</b> Лицензии, купленные машины и трассы, уровни знания трасс и план заездов сохраняются в <code>localStorage</code> этого браузера.
        Состояние можно выгрузить в JSON кнопкой «Экспорт данных» и загрузить на другом устройстве.
    </div>`;
    return html;
}
