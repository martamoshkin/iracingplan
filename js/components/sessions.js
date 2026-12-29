// Список карточек запланированных сессий.
import { store } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, goalTypeMeta, sessionGoalText } from '../core/config.js';
import { esc, imgTag, getNoun, formatDate, getSessionDateParts } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { sessionList } from '../core/dom.js';
import { knowledgeChipHtml } from '../domain/garage.js';
import { getSessionVisuals, findSeriesForSession } from '../domain/schedule.js';
import { TRACK_TYPES, classifyTrackType, trackFitForCars } from '../domain/trackTypes.js';
import { fitBadgesHtml } from './recommendations.js';
import { renderCalendar } from './calendar.js';

// Раскрытая карточка плана (id сессии). Сбрасывается при перерисовке списка.
let expandedSessionId = null;

// Показать подробности сессии из календаря: раскрыть карточку в плане и прокрутить к ней.
export function revealSessionDetails(id) {
    expandedSessionId = Number(id);
    renderSessions();
    requestAnimationFrame(() => {
        const item = document.querySelector(`.session-item[data-session-id="${expandedSessionId}"]`);
        if (!item) return;
        item.scrollIntoView({ behavior: 'smooth', block: 'center' });
        item.classList.remove('flash');
        void item.offsetWidth; // перезапуск анимации
        item.classList.add('flash');
        setTimeout(() => item.classList.remove('flash'), 1800);
    });
}

export function toggleSessionDetails(id) {
    expandedSessionId = expandedSessionId === id ? null : id;
    applySessionDetails();
}

// Переключает видимость блока подробностей без перерисовки списка
// (чтобы не переигрывать анимации появления карточек).
function applySessionDetails() {
    document.querySelectorAll('.session-item').forEach(item => {
        const id = Number(item.dataset.sessionId);
        const det = item.querySelector('.session-details');
        const btn = item.querySelector('.sess-expand-btn');
        if (!det || !btn) return;
        const open = expandedSessionId === id;
        det.hidden = !open;
        btn.classList.toggle('open', open);
        const label = btn.querySelector('.seb-label');
        if (label) label.textContent = open ? 'Свернуть' : 'Подробнее';
    });
}

// Одиночный бейдж для машины сессии — когда серия однообразна и общих бейджей нет.
function sessionCarBadgeHtml(carName, typeId) {
    const fit = trackFitForCars([carName], typeId);
    const badge = fit.loved.length
        ? `<span class="rtt-badge fit">${icon('check')} раскрывает вашу ${esc(carName)}</span>`
        : (fit.hard.length ? `<span class="rtt-badge hard">${icon('triangle-alert')} непрочно для вашей ${esc(carName)}</span>` : '');
    return badge ? `<div class="rtt-badges">${badge}</div>` : '';
}

// Блок подробностей сессии: полная информация + особенности трассы с советом.
function sessionDetailsHtml(session, isOpen) {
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
    const rowDefs = training
        ? [
            ['calendar', 'Дата', formatDate(session.date)],
            ['clock', 'Время', session.time || 'не указано'],
            ['wrench', 'Тип', 'Тренировка трассы'],
            ['car', 'Машина', session.car || '—'],
            ['route', 'Трасса', session.track || '—']
        ]
        : [
            ['calendar', 'Дата', formatDate(session.date)],
            ['clock', 'Время', session.time || 'не указано'],
            [CATEGORY_META[session.category]?.icon || 'flag', 'Категория', session.category || '—'],
            ['trophy', 'Неделя', session.week ? `неделя ${session.week}` : '—'],
            ['trophy', 'Серия', session.series || '—'],
            ['car', 'Машина', session.car || '—'],
            ['route', 'Трасса', session.track || '—']
        ];
    const rows = rowDefs.map(([ic, label, val]) => `
        <div class="sd-row">
            <span class="sd-label">${icon(ic)} ${esc(label)}</span>
            <span class="sd-val">${esc(val)}</span>
        </div>`).join('');
    const chips = `
        <div class="sd-chips">
            ${ownChip(carOwned, 'Машина в гараже', 'Машина не куплена')}
            ${ownChip(trackOwned, 'Трасса в гараже', 'Трасса не куплена')}
        </div>`;
    const goalMeta = goalTypeMeta(session.goalType);
    const goalText = sessionGoalText(session);
    const goalHtml = goalText
        ? `<div class="sd-goal">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText)}</div>`
        : '';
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
            <div class="sd-info">${rows}</div>
            ${chips}
            ${goalHtml}
            ${typeHtml}
        </div>`;
}

export function renderSessions() {
    renderCalendar();
    sessionList.innerHTML = '';

    const sessions = store.sessions;
    if (sessions.length === 0) {
        sessionList.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                <div>
                    <div style="font-weight: 600; color: var(--text-main); margin-bottom: 0.3rem;">Пока нет запланированных сессий</div>
                    <div style="font-size: 0.9rem;">Используйте панель слева, чтобы добавить первый заезд</div>
                </div>
            </div>
        `;
        document.getElementById('sessionCount').textContent = '0 сессий';
        return;
    }

    const sorted = [...sessions].sort((a, b) => {
        const byDate = String(a.date || '').localeCompare(String(b.date || ''));
        if (byDate !== 0) return byDate;
        return String(a.time || '').localeCompare(String(b.time || ''));
    });
    document.getElementById('sessionCount').textContent =
        `${sorted.length} ${getNoun(sorted.length, 'сессия', 'сессии', 'сессий')}`;

    sorted.forEach((session, index) => {
        const el = document.createElement('div');
        const training = session.kind === 'training';
        const meta = training
            ? { color: '#38bdf8', icon: 'wrench' }
            : (CATEGORY_META[session.category] || { color: '#71717a', icon: 'flag' });
        el.className = 'session-item' + (session.completed ? ' completed' : '');
        el.style.animationDelay = `${index * 0.04}s`;
        el.style.borderLeft = `3px solid ${meta.color}`;

        const dp = getSessionDateParts(session.date);
        const visuals = getSessionVisuals(session);
        const base = visuals.base;
        const timeChip = session.time
            ? `<span class="sess-chip time">${icon('clock')} ${esc(session.time)}</span>`
            : `<span class="sess-chip time">${icon('clock')} Время не указано</span>`;
        const doneChip = session.completed ? `<span class="sess-chip done">${icon('check')} Выполнено</span>` : '';
        const knowChip = knowledgeChipHtml(base);
        const isOpen = expandedSessionId === session.id;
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
                : `<span class="sess-chip open" title="Открытые заезды: машина и тюнинг на ваш выбор">${icon('gauge')} Open</span>`,
            seriesInfo.cars.length > 1 ? `<span class="sess-chip" title="В серии несколько машин — мультикласс">${icon('users')} Мультикласс</span>` : '',
            (seriesInfo.flags || []).includes('Heat racing') ? `<span class="sess-chip warn" title="Хэт-рейсинг: гонка с квалификации и обязательным пит-стопом">${icon('flame')} Хэт-рейсинг</span>` : '',
            (seriesInfo.flags || []).includes('Team racing') ? `<span class="sess-chip warn" title="Заезды только для команд, в одиночку не выступить">${icon('users')} Только команды</span>` : '',
            seriesInfo.url ? `<a class="sess-chip link" href="${esc(seriesInfo.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Официальная страница серии на iRacing.com">${icon('external-link')} iRacing.com</a>` : ''
        ].filter(Boolean).join('') : '';

        el.dataset.sessionId = session.id;
        el.innerHTML = `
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
                    ${timeChip}
                    ${knowChip}
                    ${doneChip}
                    ${seriesChips}
                </div>
                <div class="session-title">${esc(session.series)}</div>
                <div class="sess-line"><b>${esc(session.car)}</b> <span>•</span> ${esc(session.track)}${session.week ? ` <span>•</span> неделя ${esc(session.week)}` : ''}</div>
                ${goalHtml}
            </div>
            <div class="session-actions">
                <button type="button" class="sess-expand-btn${isOpen ? ' open' : ''}" onclick="toggleSessionDetails(${session.id})" title="Подробности сессии">
                    <span class="seb-label">${isOpen ? 'Свернуть' : 'Подробнее'}</span> ${icon('chevron-down')}
                </button>
                <button class="btn-icon ics" onclick="exportSessionIcs(${session.id})" title="Экспортировать сессию в календарь (.ics)">
                    ${icon('calendar-arrow-down')}
                </button>
                <button class="btn-icon done${session.completed ? ' is-done' : ''}" onclick="toggleCompleted(${session.id})" title="${session.completed ? 'Отметить как запланированную' : 'Отметить как выполненную'}">
                    ${session.completed ? icon('circle-check') : icon('circle')}
                </button>
                <button class="btn-icon" onclick="removeSession(${session.id})" title="Удалить">
                    ${icon('trash-2')}
                </button>
            </div>
            ${sessionDetailsHtml(session, isOpen)}
        `;
        sessionList.appendChild(el);
    });
}
