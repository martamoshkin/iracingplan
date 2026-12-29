// Вкладка «Что могу катать»: список рекомендаций по неделям и раскрывающиеся детали.
import { store, state } from '../core/store.js';
import { CATEGORY_META, LICENSE_DISCIPLINES, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { icon } from '../core/icons.js';
import {
    esc, imgTag, formatDate, formatWeekRange, todayIso, isTrackWeekPast,
    isDateInTrackWeek, formatRecDate, getNoun, parseIsoLocal, isIsoDate
} from '../core/utils.js';
import { modalSubtitle } from '../core/dom.js';
import {
    getTrackBase,
    getTrackLevel,
    knowledgeControlHtml,
    licenseBadgesHtml,
    licenseColor,
    licenseMarkStyle,
    licenseRequiredText
} from '../domain/garage.js';
import { getSeriesImage } from '../domain/schedule.js';
import { TRACK_TYPES, classifyTrackType, carAffinity } from '../domain/trackTypes.js';import {
    recKey,
    recWeekForDate,
    formatRaceLength,
    collectRecommendations
} from '../domain/recommendations.js';

// Секция «Особенности трассы»: характер трассы, совет и соответствие машинам.
// Бейджи группируются по типам машин; клик по бейджу раскрывает список машин.
// Бейджи соответствия машин серии типу трассы: группировка по классам, но
// привязка — персональная у каждой машины. Внутри класса может быть неоднородно
// (Porsche/AMG vs BMW/McLaren): тогда loved-машины и hard-машины одного класса
// попадут в разные бейджи. Показываем все машины серии, включая не из гаража
// (они затемнены). Моноклассы бейджей не получают — там выбора нет.
export function fitBadgesHtml(cars, typeId) {
    const list = cars || [];
    const affs = list.map(c => carAffinity(c.name));
    const uniform = affs.length > 0 && affs.every(a =>
        a && affs[0] && a.loved.join() === affs[0].loved.join() && a.hard.join() === affs[0].hard.join());
    if (uniform) return '';
    const groups = new Map();
    for (const c of list) {
        const aff = carAffinity(c.name);
        if (!aff?.arch) continue;
        const kind = aff.loved.includes(typeId) ? 'fit' : (aff.hard.includes(typeId) ? 'hard' : null);
        if (!kind) continue;
        const key = aff.arch.id + ':' + kind;
        if (!groups.has(key)) groups.set(key, { label: aff.arch.label, kind, names: [] });
        groups.get(key).names.push(c.name);
    }
    return [...groups.values()].map(g => {
        const owned = g.names.filter(n => store.ownedCars.has(n));
        const cls = g.kind === 'fit' ? (owned.length ? 'fit' : 'fit dim') : (owned.length ? 'hard' : 'hard dim');
        const ico = g.kind === 'fit' ? icon('check') : icon('triangle-alert');
        const what = g.kind === 'fit' ? 'раскрывает' : 'непросто для';
        const n = g.names.length;
        const ownTxt = owned.length ? ` • ${owned.length} в гараже` : ' • не в гараже';
        const carsList = g.names
            .map(nm => `<span>${store.ownedCars.has(nm) ? `<b>${esc(nm)} ${icon('check')}</b>` : esc(nm)}</span>`)
            .join('');
        return `<details class="rtt-badge ${cls}">
            <summary>${ico} ${esc(what)} ${esc(g.label)} — ${n} ${getNoun(n, 'машина', 'машины', 'машин')}${esc(ownTxt)}</summary>
            <div class="rtt-carlist">${carsList}</div>
        </details>`;
    }).join('');
}

function trackTypeSectionHtml(rec) {
    const typeId = classifyTrackType(rec.track, rec.category);
    const type = TRACK_TYPES[typeId];
    if (!type) return '';
    const fitBadges = fitBadgesHtml(rec.s.cars, typeId);
    return `<div class="rec-detail-section">
        <div class="rec-detail-label">${icon(type.icon)} Особенности трассы</div>
        <div class="rec-track-type">
            <div class="rtt-name">${icon(type.icon)} ${esc(type.label)}</div>
            <div class="rtt-advice">${esc(type.advice)}</div>
            ${fitBadges ? `<div class="rtt-badges">${fitBadges}</div>` : ''}
        </div>
    </div>`;
}

export function renderRecommendationDetails(rec, i) {
    const { s, a, category, week, date, base } = rec;
    const meta = CATEGORY_META[category] || { icon: 'flag', color: '#71717a', label: category };
    const trackOwned = !!rec.trackOwned;
    const trackImg = rec.trackImage || store.trackImageMap.get(base) || PLACEHOLDER_TRACK;
    const trackLen = formatRaceLength(rec.trackLength);
    const reqLic = rec.reqLicense || s.license || 'Rookie';
    const disciplineInfo = a.license && a.license.discipline
        ? LICENSE_DISCIPLINES.find(d => d.id === a.license.discipline)
        : null;
    const userLic = a.license && a.license.discipline ? a.license.user : null;
    const licenseLineHtml = disciplineInfo
        ? `требуется <b>${esc(licenseRequiredText(reqLic))}</b> <span class="rdi-dim">(${esc(disciplineInfo.name)})</span> • ваша: <b class="${(a.license && a.license.ok) ? 'ok' : 'warn'}">${esc(licenseRequiredText(userLic))}</b> ${(a.license && a.license.ok) ? icon('check') : icon('x')}`
        : 'не требуется';
    const freq = s.frequency || (s.timeslots && s.timeslots.raw) || '';
    const flags = (s.flags || []).map(f => {
        if (f === 'Heat racing') return `<span class="card-badge badge-warn" title="Хэт-рейсинг: гонка с квалификации и обязательным пит-стопом — рассчитывайте топливо и износ">${icon('flame')} Хэт-рейсинг — нужен пит-стоп</span>`;
        if (f === 'Team racing') return `<span class="card-badge badge-warn" title="В одиночку выступить нельзя: заезды только для команд">${icon('users')} Только команды</span>`;
        return `<span class="card-badge badge-muted">${esc(f)}</span>`;
    }).join('');
    const typeId = classifyTrackType(rec.track, rec.category);
    const isFit = (name) => !!carAffinity(name)?.loved.includes(typeId);
    const isHard = (name) => !!carAffinity(name)?.hard.includes(typeId);
    // Пометки нужны только в смешанных сериях: если каждая машина серии
    // одинаково подходит к трассе — помечать всех нет смысла.
    const showFitMarks = !s.cars.every(c => isFit(c.name));
    const carsHtml = s.cars.map(c => {
        const own = store.ownedCars.has(c.name);
        const fit = showFitMarks && isFit(c.name);
        const hard = showFitMarks && !fit && isHard(c.name);
        const mark = fit
            ? ` <span class="car-fit-mark" title="Раскрывается на этой трассе">${icon('sparkles')}</span>`
            : (hard ? ` <span class="car-fit-mark" title="Машине тяжело на этой трассе">${icon('triangle-alert')}</span>` : '');
        const tip = fit ? ' title="Эта машина раскрывается на данной трассе"'
            : (hard ? ' title="Эта машина слабее на данной трассе"' : '');
        return `<span class="rec-car-tag${own ? ' owned' : ''}${fit ? ' fit' : ''}${hard ? ' warn' : ''}"${tip}>${own ? icon('check') + ' ' : ''}${esc(c.name)}${c.free ? ' <em>вкл.</em>' : ''}${mark}</span>`;
    }).join('');
    const weekChips = s.tracks.map(t => {
        const tb = getTrackBase(t);
        const own = store.ownedTracks.has(tb);
        const isCur = Number(t.week) === Number(week);
        const tip = `Неделя ${t.week}: ${t.track || tb} • ${formatDate(t.date)}${own ? ' • трасса в гараже' : ' • трасса не куплена'}`;
        return `<span class="rec-wk-chip${own ? ' owned' : ''}${isCur ? ' current' : ''}" title="${esc(tip)}">${esc(t.week)}${own ? ' ' + icon('check') : ''}</span>`;
    }).join('');

    return `
        <div class="rec-details">
            <div class="rec-detail-track">
                ${imgTag(trackImg, PLACEHOLDER_TRACK, 'rec-detail-track-img')}
                <div class="rec-detail-track-info">
                    <div class="rec-detail-kicker">${icon('calendar')} Неделя ${esc(week)}${date ? ` • ${esc(formatWeekRange(date))} • ${esc(formatDate(date))}` : ''}</div>
                    <div class="rec-detail-series">${icon('trophy')} ${esc(s.series)}</div>
                    <div class="rec-detail-track-name">${icon('flag')} ${esc(rec.track)}</div>
                    <div class="rec-detail-badges">
                        <span class="card-badge" style="background:${meta.color}22;color:${meta.color}">${icon(meta.icon || 'flag')} ${esc(meta.label || category)}</span>
                        ${rec.fixed ? `<span class="card-badge badge-fixed">${icon('wrench')} Fixed</span>` : `<span class="card-badge badge-open">${icon('gauge')} Open</span>`}
                        ${rec.multiclass ? `<span class="card-badge badge-muted">${icon('users')} Мультикласс</span>` : ''}
                        ${trackLen ? `<span class="card-badge badge-muted">${icon('timer')} Заезд: ${esc(trackLen)}</span>` : ''}
                        ${rec.trackFree ? '<span class="card-badge badge-free">Входит в подписку</span>' : ''}
                        ${trackOwned ? `<span class="card-badge badge-owned">Трасса в гараже ${icon('check')}</span>` : '<span class="card-badge badge-warn">Трасса не куплена</span>'}
                        ${a.carOwned ? `<span class="card-badge badge-owned">Машина в гараже ${icon('check')}</span>` : '<span class="card-badge badge-warn">Машина не куплена</span>'}
                    </div>
                    <div class="rec-detail-grid">
                        <div class="rec-detail-item wide">
                            <span class="rdi-label">${icon('id-card')} Лицензия</span>
                            <span class="rdi-val">${licenseLineHtml}</span>
                        </div>
                        ${freq ? `<div class="rec-detail-item wide">
                            <span class="rdi-label">${icon('clock')} Расписание</span>
                            <span class="rdi-val">${esc(freq)}</span>
                        </div>` : ''}
                    </div>
                    ${flags ? `<div class="rec-detail-badges">${flags}</div>` : ''}
                </div>
            </div>
            ${knowledgeControlHtml(rec.track || base, 'rec', i)}
            ${trackTypeSectionHtml(rec)}
            <div class="rec-detail-section">
                <div class="rec-detail-head">
                    <div class="rec-detail-label">${icon('car')} Машины серии</div>
                    <div class="rec-legend">
                        <span class="rec-legend-chip">${icon('check')} в гараже</span>
                        ${showFitMarks ? `<span class="rec-legend-chip">${icon('sparkles')} раскрывается здесь</span>` : ''}
                        <span class="rec-legend-chip">${icon('calendar')} ${a.full ? 'весь сезон' : `${a.ownedWeeks}/${a.total} нед.`}</span>
                    </div>
                </div>
                <div class="rec-cars">${carsHtml}</div>
            </div>
            <div class="rec-detail-section">
                <div class="rec-detail-head">
                    <div class="rec-detail-label">${icon('calendar')} Недели серии</div>
                    <div class="rec-legend">
                        <span class="rec-legend-chip">${icon('check')} трасса в гараже</span>
                        <span class="rec-legend-chip current">${icon('target')} эта неделя</span>
                    </div>
                </div>
                <div class="rec-week-chips">${weekChips}</div>
            </div>
            <div class="rec-detail-actions">
                <button type="button" class="btn-mini primary rec-choose-btn" onclick="chooseRecommendation(${i})">${icon('check')} Выбрать серию и неделю</button>
                ${rec.seriesUrl ? `<a class="btn-mini" href="${esc(rec.seriesUrl)}" target="_blank" rel="noopener" title="Официальная страница серии на iRacing.com">${icon('external-link')} iRacing.com</a>` : ''}
                <button type="button" class="btn-mini" onclick="toggleRecDetails(${i})">Свернуть</button>
            </div>
        </div>`;
}

// Строит HTML вкладки и обновляет store.recommendationView / подзаголовок модалки.
export function renderRecommendationsTab() {
    const q = state.search;
    const catFilter = state.recCategories || [];
    const licFilter = state.recLicenses || [];
    const recDate = state.recDate || null;
    const dateWeek = recDate ? recWeekForDate(recDate) : null;
    const hidePast = !recDate && !!state.recHidePast;
    const status = state.filter;
    const season = store.scheduleData.season || '';
    const collected = collectRecommendations({
        categories: catFilter,
        licenses: licFilter,
        status,
        query: q,
        recDate,
        hidePast
    });
    // Фильтр по уровню знания трассы (мультивыбор, пусто — любой уровень).
    const knowFilter = (state.recKnowledge || []).map(Number);
    const all = knowFilter.length
        ? collected.filter(r => knowFilter.includes(getTrackLevel(r.track)))
        : collected;

    store.recommendationView = all;

    const uniqSeries = new Set(all.map(r => r.category + '::' + r.s.series)).size;
    const uniqWeeks = new Set(all.map(r => r.week)).size;
    const recDateLabel = recDate ? formatRecDate(recDate) : '';
    const dateSuffix = recDateLabel ? ` • на ${recDateLabel}` : '';
    modalSubtitle.innerHTML = all.length
        ? `${esc(season)}${dateSuffix} • серий: ${uniqSeries}${recDate ? '' : ` • недель: ${uniqWeeks}`} • ваши лицензии: ${licenseBadgesHtml()}`
        : `${esc(season)}${dateSuffix} • ваши лицензии: ${licenseBadgesHtml()}`;

    if (!all.length) {
        let hint, action = '';
        if (recDate) {
            const when = recDateLabel || recDate;
            if (dateWeek == null) {
                hint = `На ${when} в расписании нет недели сезона. Снимите дату, чтобы посмотреть все недели.`;
            } else if (catFilter.length || licFilter.length || knowFilter.length || q) {
                hint = `На ${when} (неделя ${dateWeek}) нет серий с текущими фильтрами категорий, лицензий, знания трасс или поиска. Снимите дату или измените фильтры.`;
            } else {
                hint = `На ${when} (неделя ${dateWeek}) нет серий, доступных с вашей лицензией и гаражом. Снимите дату, чтобы посмотреть другие недели.`;
            }
            action = `<br><button type="button" class="chip chip-reset" style="margin-top:0.8rem" onclick="clearRecDate()">${icon('x')} Показать все недели</button>`;
        } else {
            hint = hidePast
                ? 'Прошедшие недели скрыты. Разверните «Фильтры» и выберите «Все недели» в строке «Недели» или измените категории и лицензии.'
                : (status === 'potential'
                    ? 'Нет серий, для которых не хватает только машины или только трассы: проверьте фильтры категорий и лицензий.'
                    : (status === 'full'
                        ? 'Пока нет серий, полностью проходимых на вашем контенте с вашей лицензией.'
                        : 'Нет серий, которые можно катать уже сейчас: проверьте фильтры категорий и лицензий, лицензии в разделе «Мой гараж» и купленные машины/трассы.'));
        }
        return `<div class="modal-empty">${esc(hint)}${action}</div>`;
    }

    let html = '';
    const byWeek = new Map();
    all.forEach((rec, i) => {
        if (!byWeek.has(rec.week)) byWeek.set(rec.week, []);
        byWeek.get(rec.week).push({ rec, i });
    });

    // Диапазоны недель по группам. Сезоны перекрываются на несколько дней:
    // в диапазон «сегодня» могут попасть и уходящая неделя старого сезона,
    // и уже начавшаяся нового. «Текущей» помечаем только самую позднюю по окончанию.
    const weekDates = new Map();
    byWeek.forEach((items, week) => {
        const dateCounts = new Map();
        items.forEach(({ rec }) => {
            if (rec.date) dateCounts.set(rec.date, (dateCounts.get(rec.date) || 0) + 1);
        });
        let bestDate = '', bestCount = 0;
        dateCounts.forEach((cnt, d) => { if (cnt > bestCount) { bestCount = cnt; bestDate = d; } });
        weekDates.set(week, bestDate);
    });
    const weekEndIso = (d) => {
        if (!d || !isIsoDate(d)) return '';
        const end = parseIsoLocal(d);
        end.setDate(end.getDate() + 6);
        return [end.getFullYear(), end.getMonth() + 1, end.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    };
    const today = todayIso();
    let currentEndIso = '';
    weekDates.forEach((d) => {
        if (!d || !isDateInTrackWeek(today, { date: d })) return;
        const endIso = weekEndIso(d);
        if (endIso > currentEndIso) currentEndIso = endIso;
    });

    byWeek.forEach((items, week) => {
        const bestDate = weekDates.get(week);
        const range = bestDate ? formatWeekRange(bestDate) : '';
        const weekPast = bestDate ? isTrackWeekPast(bestDate) : false;
        const weekCurrent = !!bestDate && !!currentEndIso &&
            isDateInTrackWeek(today, { date: bestDate }) && weekEndIso(bestDate) === currentEndIso;
        const weekTag = weekCurrent
            ? '<span class="rec-week-tag current">текущая</span>'
            : (weekPast && !weekCurrent ? '<span class="rec-week-tag past">прошла</span>' : '');
        html += `<div class="rec-week">
            <div class="rec-week-head">
                <div class="rec-week-title">
                    <span class="rec-week-num">Неделя ${week}</span>
                    ${range ? `<span class="rec-week-dates">${esc(range)}</span>` : ''}
                    ${weekTag}
                </div>
                <span class="rec-week-count">${items.length} ${getNoun(items.length, 'серия', 'серии', 'серий')}</span>
            </div>
            <div class="rec-week-list">`;
        items.forEach(({ rec, i }) => {
            const { category, s, a, trackOwned } = rec;
            const img = getSeriesImage(s) || PLACEHOLDER_CAR;
            const trackImg = rec.trackImage || store.trackImageMap.get(rec.base) || PLACEHOLDER_TRACK;
            const isCurrent = category === state.category &&
                (store.scheduleData.categories[category] || [])[state.seriesIndex] === s &&
                state.trackIndex === rec.trackIndex;
            const meta = CATEGORY_META[category] || { icon: 'flag', color: '#71717a', label: category };
            const trackLabel = `${rec.track}${rec.date ? ' • ' + formatDate(rec.date) : ''}`;
            const lic = a.license || {};
            let licenseFact = '';
            if (lic.discipline) {
                if (!lic.ok) {
                    licenseFact = `<span class="rec-fact warn">${icon('lock')} Нужна ${esc(licenseRequiredText(lic.required))}</span>`;
                } else if (lic.required !== 'Rookie') {
                    licenseFact = `<span class="rec-fact" style="color:${licenseColor(lic.required)}">${icon('id-card')} ${esc(licenseRequiredText(lic.required))}</span>`;
                }
            }
            const rowLen = formatRaceLength(rec.trackLength);
            const factsTop = [
                `<span class="rec-fact" style="color:${meta.color}">${icon(meta.icon || 'flag')} ${esc(meta.label || category)}</span>`,
                rec.fixed ? `<span class="rec-fact fixed">${icon('wrench')} Fixed</span>` : `<span class="rec-fact open">${icon('gauge')} Open</span>`,
                rec.multiclass ? `<span class="rec-fact muted">${icon('users')} Мультикласс</span>` : '',
                licenseFact
            ].filter(Boolean).join('');
            const factsMid = [
                rec.date ? `<span class="rec-fact muted">${icon('calendar')} ${esc(formatDate(rec.date))}</span>` : '',
                rowLen ? `<span class="rec-fact muted">${icon('flag')} ${esc(rowLen)}</span>` : '',
                (rec.seriesFlags || []).includes('Heat racing') ? `<span class="rec-fact warn">${icon('flame')} Хэт-рейсинг</span>` : '',
                (rec.seriesFlags || []).includes('Team racing') ? `<span class="rec-fact warn">${icon('users')} Только команды</span>` : '',
                rec.fitTop ? `<span class="rec-fact fit">${icon('sparkles')} Идеально для гаража</span>` : ''
            ].filter(Boolean).join('');
            const factsBottom = [
                a.carOwned
                    ? `<span class="rec-fact ok">${icon('car')} Машина в гараже</span>`
                    : `<span class="rec-fact warn">${icon('car')} Нужна машина</span>`,
                a.full
                    ? `<span class="rec-fact free">${icon('circle-check')} Весь сезон</span>`
                    : `<span class="rec-fact muted">${icon('calendar')} Недель: ${a.ownedWeeks}/${a.total}</span>`
            ].join('');
            const key = recKey(rec);
            const expanded = state.recExpanded === key;
            const trackCardTip = `Трасса: ${trackLabel}${trackOwned ? ' • в гараже' : ' • не куплена'}`;
            html += `
                <div class="rec-row-wrap" style="${licenseMarkStyle(rec.reqLicense)}">
                    <div class="rec-row${isCurrent ? ' selected' : ''}" role="button" tabindex="0" aria-expanded="${expanded}"
                         onclick="toggleRecDetails(${i})"
                         onkeydown="if(event.target!==event.currentTarget) return; if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleRecDetails(${i});}">
                        <div class="rec-row-media">
                            <div class="rec-media-card rec-media-series" title="Серия: ${esc(s.series)}">
                                ${imgTag(img, PLACEHOLDER_CAR, 'rec-row-img')}
                                <div class="rec-media-cap">${esc(s.series)}</div>
                            </div>
                            <div class="rec-media-card rec-media-track${trackOwned ? ' owned' : ''}" title="${esc(trackCardTip)}">
                                ${imgTag(trackImg, PLACEHOLDER_TRACK, 'rec-row-track-img')}
                                <div class="rec-media-cap">${esc(rec.track)}</div>
                                <span class="rec-media-mark ${trackOwned ? 'ok' : 'locked'}" title="${trackOwned ? 'Трасса в гараже' : 'Трасса не куплена'}">${icon(trackOwned ? 'check' : 'lock')}</span>
                            </div>
                        </div>
                        <div class="rec-row-info">
                            <div class="rec-info-line">${factsTop}</div>
                            ${factsMid ? `<div class="rec-info-line">${factsMid}</div>` : ''}
                            <div class="rec-info-line">${factsBottom}</div>
                        </div>
                        <button type="button" class="rec-expand-btn${expanded ? ' open' : ''}" title="${expanded ? 'Свернуть детали' : 'Подробнее о заезде'}" onclick="event.stopPropagation(); toggleRecDetails(${i})" aria-expanded="${expanded}">${expanded ? 'Свернуть' : 'Подробнее'} ${icon('chevron-down')}</button>
                    </div>
                    ${expanded ? renderRecommendationDetails(rec, i) : ''}
                </div>`;
        });
        html += '</div></div>';
    });

    return html;
}
