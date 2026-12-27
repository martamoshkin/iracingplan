// Список карточек запланированных сессий.
import { store } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { esc, imgTag, getNoun, formatDate, addMinutes, getSessionDateParts, formatDuration } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { sessionList } from '../core/dom.js';
import { knowledgeChipHtml } from '../domain/garage.js';
import { getSessionVisuals } from '../domain/schedule.js';
import { renderCalendar } from './calendar.js';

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
        const meta = CATEGORY_META[session.category] || { color: '#71717a', icon: 'flag' };
        el.className = 'session-item' + (session.completed ? ' completed' : '');
        el.style.animationDelay = `${index * 0.04}s`;
        el.style.borderLeft = `3px solid ${meta.color}`;

        const dp = getSessionDateParts(session.date);
        const visuals = getSessionVisuals(session);
        const base = visuals.base;
        const dur = Number(session.duration) || 60;
        const endTime = session.time ? addMinutes(session.time, dur) : '';
        const timeChip = session.time
            ? `<span class="sess-chip time">${icon('clock')} ${esc(session.time)}${endTime ? '–' + esc(endTime) : ''}</span>`
            : `<span class="sess-chip time">${icon('clock')} Время не указано</span>`;
        const doneChip = session.completed ? `<span class="sess-chip done">${icon('check')} Выполнено</span>` : '';
        const knowChip = knowledgeChipHtml(base);

        el.innerHTML = `
            <div class="session-date" title="${esc(formatDate(session.date))}">
                <span class="sd-day">${esc(dp.day)}</span>
                <span class="sd-mon">${esc(dp.mon)}</span>
                <span class="sd-wd">${esc(dp.wd)}</span>
            </div>
            <div class="session-thumbs">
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
                </div>
            </div>
            <div class="session-body">
                <div class="session-meta">
                    <span class="sess-chip">${icon(meta.icon || 'flag')} ${esc(session.category || '—')}</span>
                    ${timeChip}
                    <span class="sess-chip">${icon('timer')} ${esc(formatDuration(dur))}</span>
                    ${knowChip}
                    ${doneChip}
                </div>
                <div class="session-title">${esc(session.series)}</div>
                <div class="sess-line"><b>${esc(session.car)}</b> <span>•</span> ${esc(session.track)}${session.week ? ` <span>•</span> неделя ${esc(session.week)}` : ''}</div>
                <div class="sess-goal">${icon('target')} ${esc(session.goal || 'Свободная практика')}</div>
            </div>
            <div class="session-actions">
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
        `;
        sessionList.appendChild(el);
    });
}
