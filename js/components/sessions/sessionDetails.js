// Блок подробностей сессии: факты, редактирование, подготовка и особенности трассы.
import { store } from '../../core/store.js';
import { goalTypeMeta, sessionGoalText } from '../../core/config.js';
import { esc, formatWeekRange } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { getLicenseInfo, licenseRequiredText } from '../../domain/garage.js';
import { getSessionVisuals, findSeriesForSession, getSeriesTimeslots, describeTimeslots } from '../../domain/schedule.js';
import { TRACK_TYPES, classifyTrackType, trackFitForCars } from '../../domain/trackTypes.js';
import { fitBadgesHtml } from '../recommendations.js';
import { sessionStrategyHtml } from '../strategy/strategyView.js';
import { sessionMenuHtml } from './sessionMenus.js';
import { planState } from './sessionState.js';

// Одиночный бейдж для машины сессии — когда серия однообразна и общих бейджей нет.
function sessionCarBadgeHtml(carName, typeId) {
    const fit = trackFitForCars([carName], typeId);
    const badge = fit.loved.length
        ? `<span class="rtt-badge fit">${icon('check')} раскрывает вашу ${esc(carName)}</span>`
        : (fit.hard.length ? `<span class="rtt-badge hard">${icon('triangle-alert')} непрочно для вашей ${esc(carName)}</span>` : '');
    return badge ? `<div class="rtt-badges">${badge}</div>` : '';
}

export function sessionDetailsHtml(session, isOpen, groupTimes, groupIds) {
    const training = session.kind === 'training';
    const typeId = classifyTrackType(session.track, session.category);
    const type = TRACK_TYPES[typeId];
    const visuals = getSessionVisuals(session);
    const base = visuals.base;
    const carOwned = store.ownedCars.has(session.car);
    const trackOwned = store.ownedTracks.has(base);
    const ownChip = (ok, okText, warnText) => ok
        ? `<span class="sd-chip ok">${icon('check')} ${okText}</span>`
        : `<span class="sd-chip warn">${icon('lock')} ${warnText}</span>`;
    const s = training ? null : findSeriesForSession(session);
    const li = training ? null : getLicenseInfo(s);
    const tsDesc = s ? describeTimeslots(getSeriesTimeslots(s)) : '';
    const trackInfo = s && session.week ? (s.tracks || []).find(t => t.week === session.week) : null;
    const weekRange = trackInfo && trackInfo.date ? formatWeekRange(trackInfo.date) : '';
    // Компактные чипы фактов — только то, чего нет в шапке карточки:
    // неделя с диапазоном дат и владение машиной/трассой.
    const factChip = (ic, text, color) => `<span class="sd-fact"${color ? ` style="color:${color}"` : ''}>${icon(ic)} ${text}</span>`;
    const facts = [];
    if (!training) {
        facts.push(factChip('trophy', esc(`Неделя ${session.week || '—'}${weekRange ? ` · ${weekRange}` : ''}`), 'var(--cyan)'));
    }
    facts.push(ownChip(carOwned, 'Машина в гараже', 'Машина не куплена'));
    facts.push(ownChip(trackOwned, 'Трасса в гараже', 'Трасса не куплена'));
    const factsHtml = `<div class="sd-facts">${facts.join('')}</div>`;
    // Перевыбор машины и таймслота прямо в карточке (groupTimes/groupIds — группа заездов дня)
    const times = (groupTimes && groupTimes.length ? groupTimes : (session.time ? [session.time] : []));
    const idsStr = (groupIds && groupIds.length ? groupIds : [session.id]).join(',');
    const timesLabel = times.length > 1 ? `${times[0]} +${times.length - 1}` : (times[0] || 'время не указано');
    const menu = planState.menu;
    const goalMeta = goalTypeMeta(session.goalType);
    const goalText = sessionGoalText(session);
    const editRow = `
        <div class="sd-edit" onclick="event.stopPropagation()">
            <button type="button" class="sd-edit-btn${menu && menu.id === session.id && menu.kind === 'car' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'car', event, '${idsStr}')" title="Выбрать другую машину из серии">${icon('car')} ${esc(session.car)} ${icon('pencil')}</button>
            <button type="button" class="sd-edit-btn${menu && menu.id === session.id && menu.kind === 'slot' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'slot', event, '${idsStr}', '${times.join(',')}')" title="Выбрать время старта">${icon('clock')} ${esc(timesLabel)} ${icon('pencil')}</button>
            <button type="button" class="sd-edit-btn${menu && menu.id === session.id && menu.kind === 'goal' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'goal', event, '${idsStr}')" title="Выбрать цель заезда">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText || 'Цель не выбрана')} ${icon('pencil')}</button>
        </div>
        ${sessionMenuHtml(session)}`;
    // Подготовка к заезду: тип, особенности серии, расписание, ссылка
    const prepItems = [];
    if (s) {
        prepItems.push(s.fixed
            ? ['wrench', 'Fixed-заезд', esc('У всех одна машина и общий тюнинг — конкуренция на равных настройках')]
            : ['wrench', 'Open-заезд', esc('Свободный выбор машины и тюнинга — заранее подготовьте свой сетап')]);
        if ((s.cars || []).length > 1) prepItems.push(['users', 'Мультикласс', esc(`В пелотоне несколько типов машин — учитывайте разницу в скорости и уважайте флаги`)]);
        if ((s.flags || []).includes('Heat racing')) prepItems.push(['flame', 'Хэт-рейсинг', esc('Гонка сразу с квалификации и обязательный пит-стоп')]);
        if ((s.flags || []).includes('Team racing')) prepItems.push(['users', 'Только команды', esc('Выступать можно только в составе команды')]);
        if (li) prepItems.push(['id-card', 'Ваша лицензия', esc(li.ok ? `Открыты серии до ${licenseRequiredText(li.user)} включительно` : `Требуется класс ${licenseRequiredText(li.required)} — вашего класса не хватает`), !li.ok]);
        if (tsDesc) prepItems.push(['clock', 'Расписание стартов', esc(tsDesc)]);
        if (s.url) prepItems.push(['external-link', 'Официальная страница', `<a class="sd-link" href="${esc(s.url)}" target="_blank" rel="noopener">iRacing.com — время стартов и регистрация</a>`]);
    } else if (training) {
        prepItems.push(['wrench', 'Тренировка', esc('Свободный заезд для изучения трассы — ориентируйтесь на быстрых пилотов в сессии')]);
    }
    const prepHtml = `
        <div class="sd-prep">
            <div class="sd-prep-title">${icon('circle-check')} Подготовка к заезду</div>
            <div class="sd-prep-grid">
                ${prepItems.map(([ic, t, d, warn]) => `
                    <div class="sd-prep-item${warn ? ' warn' : ''}">
                        <span class="sd-prep-ico">${icon(ic)}</span>
                        <span class="sd-prep-text"><b>${esc(t)}</b><span>${d}</span></span>
                    </div>`).join('')}
            </div>
        </div>`;
    const strategyHtml = sessionStrategyHtml(session, trackInfo ? trackInfo.length : '');
    const typeHtml = type ? `
        <div class="rec-track-type">
            <div class="rtt-name">${icon(type.icon)} ${esc(type.label)}</div>
            <div class="rtt-advice">${esc(type.advice)}</div>
            ${(() => {
                // Полный набор бейджей по машинам серии (включая не из гаража),
                // как в рекомендациях; если серия однообразна — бейдж только для
                // машины этой сессии.
                const cats = (store.scheduleData && store.scheduleData.categories) || {};
                const seriesObj = training ? null : (cats[session.category] || []).find(s => s.series === session.series);
                return fitBadgesHtml(seriesObj ? seriesObj.cars : [{ name: session.car }], typeId)
                    || sessionCarBadgeHtml(session.car, typeId);
            })()}
        </div>` : '';
    return `
        <div class="session-details"${isOpen ? '' : ' hidden'}>
            ${factsHtml}
            ${editRow}
            ${prepHtml}
            ${strategyHtml}
            ${typeHtml}
        </div>`;
}
