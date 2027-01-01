// Карточка плана: шапка заезда/группы заездов, чипы, действия и подробности.
import { store, state } from '../../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, goalTypeMeta, sessionGoalText } from '../../core/config.js';
import { esc, imgTag, formatDate, getSessionDateParts, isDayPast, todayIso } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { knowledgeChipHtml } from '../../domain/garage.js';
import { getSessionVisuals, findSeriesForSession } from '../../domain/schedule.js';
import { sessionDetailsHtml } from './sessionDetails.js';
import { planState } from './sessionState.js';

export function sessionCardHtml(grp, index) {
    const session = grp[0];
    const grpIds = grp.map(s => s.id);
    const idsStr = grpIds.join(',');
    const times = grp.map(s => s.time).filter(Boolean).sort();
    const training = session.kind === 'training';
    const meta = training
        ? { color: '#38bdf8', icon: 'wrench' }
        : (CATEGORY_META[session.category] || { color: '#71717a', icon: 'flag' });
    const itemCls = 'session-item' + (session.completed ? ' completed' : '')
        + (!session.completed && isDayPast(session.date) ? ' expired' : '')
        + (session.date === todayIso() ? ' today' : '');
    const animDelay = `${index * 0.04}s`;
    const borderColor = meta.color;

    const dp = getSessionDateParts(session.date);
    const visuals = getSessionVisuals(session);
    const base = visuals.base;
    const timesChips = times.length
        ? times.map(t => `<span class="sess-chip time">${icon('clock')} ${esc(t)}</span>`).join('')
        : `<span class="sess-chip time">${icon('clock')} Время не указано</span>`;
    const doneCount = grp.filter(s => s.completed).length;
    const doneChip = doneCount === grp.length
        ? `<span class="sess-chip done">${icon('check')} Выполнено</span>`
        : (doneCount ? `<span class="sess-chip done">${icon('check')} ${doneCount}/${grp.length}</span>` : '');
    const knowChip = knowledgeChipHtml(base);
    const isOpen = planState.expandedSessionId === session.id;
    const goalMeta = goalTypeMeta(session.goalType);
    const goalText = sessionGoalText(session);
    const goalHtml = goalText
        ? `<div class="sess-goal">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText)}</div>`
        : '';
    const thumbsHtml = training
        ? `
            <div class="sess-thumb" title="Трасса: ${esc(session.track)}">
                ${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}
                <span>Трасса</span>
            </div>
            <div class="sess-thumb" title="Машина: ${esc(session.car)}">
                ${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}
                <span>Машина</span>
            </div>`
        : `
            <div class="sess-thumb" title="Серия: ${esc(session.series)}">
                ${imgTag(visuals.seriesImg, PLACEHOLDER_CAR, '')}
                <span>Серия</span>
            </div>
            <div class="sess-thumb" title="Трасса: ${esc(session.track)}">
                ${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}
                <span>Трасса</span>
            </div>
            <div class="sess-thumb" title="Машина: ${esc(session.car)}">
                ${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}
                <span>Машина</span>
            </div>`;
    const metaChip = training
        ? `<span class="sess-chip">${icon('wrench')} Тренировка</span>`
        : `<span class="sess-chip">${icon(meta.icon || 'flag')} ${esc(session.category || '—')}</span>`;
    // Доп. информация о серии: Fixed/Open, мультикласс, хэт-рейсинг, команды, ссылка
    const seriesInfo = !training ? findSeriesForSession(session) : null;
    const seriesChips = seriesInfo ? [
        seriesInfo.fixed
            ? `<span class="sess-chip fixed" title="Фиксированные заезды: у всех одна машина и общий тюнинг">${icon('wrench')} Fixed</span>`
            : `<span class="sess-chip open" title="Открытые заезды: машина и тюнинг на ваш выбор">${icon('wrench')} Open</span>`,
        seriesInfo.cars.length > 1 ? `<span class="sess-chip" title="В серии несколько машин — мультикласс">${icon('users')} Мультикласс</span>` : '',
        (seriesInfo.flags || []).includes('Heat racing') ? `<span class="sess-chip warn" title="Хэт-рейсинг: гонка с квалификации и обязательным пит-стопом">${icon('flame')} Хэт-рейсинг</span>` : '',
        (seriesInfo.flags || []).includes('Team racing') ? `<span class="sess-chip warn" title="Заезды только для команд, в одиночку не выступить">${icon('users')} Только команды</span>` : '',
        seriesInfo.url ? `<a class="sess-chip link" href="${esc(seriesInfo.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Официальная страница серии на iRacing.com">${icon('external-link')} iRacing.com</a>` : ''
    ].filter(Boolean).join('') : '';
    const selected = state.bulkSelected.has(session.id);
    const bulkCheck = `<button type="button" class="sess-check${selected ? ' on' : ''}" onclick="bulkToggleGroup('${idsStr}', event)" title="${selected ? 'Снять выбор' : 'Выбрать'}" aria-pressed="${selected}">${icon(selected ? 'check-square' : 'square')}</button>`;
    const inner = `
        ${bulkCheck}
        <div class="session-date" title="${esc(formatDate(session.date))}">
            <span class="sd-day">${esc(dp.day)}</span>
            <span class="sd-mon">${esc(dp.mon)}</span>
            <span class="sd-wd">${esc(dp.wd)}</span>
        </div>
        <div class="session-thumbs${training ? ' two' : ''}">
            ${thumbsHtml}
        </div>
        <div class="session-body">
            <div class="session-meta">
                ${metaChip}
                ${timesChips}
                ${knowChip}
                ${doneChip}
                ${seriesChips}
            </div>
            <div class="session-title">${esc(session.series)}</div>
            <div class="sess-line"><b>${esc(session.car)}</b><span class="sl-dot"></span><span class="sl-track">${esc(session.track)}</span></div>
            ${goalHtml}
        </div>
        <div class="session-actions">
            <button class="btn-icon ics" onclick="exportSessionIcs('${idsStr}')" title="Экспортировать в календарь (.ics)${grp.length > 1 ? ` — ${grp.length} события` : ''}">
                ${icon('calendar-arrow-down')}
            </button>
            <button class="btn-icon done${session.completed ? ' is-done' : ''}"${!session.completed && session.date > todayIso() ? ' disabled title="Отметить выполненной можно будет в день заезда или позже"' : ` onclick="toggleCompletedGroup('${idsStr}')" title="${session.completed ? 'Отметить как запланированную' : 'Отметить как выполненную'}"`}>
                ${session.completed ? icon('circle-check') : icon('circle')}
            </button>
            <button class="btn-icon" onclick="toggleSessionMenu(${session.id}, 'copy', event, '${idsStr}')" title="Скопировать на другой день недели${grp.length > 1 ? ` — все ${grp.length} заездов дня` : ''}">
                ${icon('copy')}
            </button>
            <button class="btn-icon" onclick="removeSessionGroup('${idsStr}')" title="Удалить${grp.length > 1 ? ` все ${grp.length} заездов дня` : ''}">
                ${icon('trash-2')}
            </button>
        </div>
        ${sessionDetailsHtml(session, isOpen, times, grpIds)}
    `;
    return { itemCls, animDelay, borderColor, sessionId: session.id, inner };
}
