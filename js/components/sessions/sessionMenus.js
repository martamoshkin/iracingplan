// Разметка меню в подробностях заезда: выбор машины, таймслота и день копирования.
import { store } from '../../core/store.js';
import { esc, formatDate, getSessionDateParts, isDayPast, parseIsoLocal, isoLocal } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { findSeriesForSession, generateSlotsForDate } from '../../domain/schedule.js';
import { GOAL_TYPES } from '../../core/config.js';
import { planState } from './sessionState.js';

export function sessionCarOptions(session) {
    if (session.kind === 'training') return [...store.ownedCars];
    const s = findSeriesForSession(session);
    return s ? (s.cars || []).map(c => c.name) : [session.car];
}

export function sessionMenuHtml(session) {
    const sessionMenu = planState.menu;
    if (!sessionMenu || String(sessionMenu.id) !== String(session.id)) return '';
    const groupIds = sessionMenu.groupIds || [session.id];
    // Копирование заезда на другой день недели (вся информация переносится)
    if (sessionMenu.kind === 'copy') {
        const s = session.kind === 'training' ? null : findSeriesForSession(session);
        const trackInfo = s && session.week ? (s.tracks || []).find(t => t.week === session.week) : null;
        const startStr = trackInfo && trackInfo.date ? trackInfo.date : session.date;
        const start = parseIsoLocal(startStr);
        if (isNaN(start.getTime())) {
            return `<div class="sd-menu" onclick="event.stopPropagation()"><div class="sd-menu-empty">Не удалось определить неделю заезда.</div></div>`;
        }
        const grpSessions = store.sessions.filter(x => groupIds.includes(String(x.id)));
        const times = [...new Set(grpSessions.map(x => x.time).filter(Boolean))];
        const sameSeries = x => session.kind === 'training' ? x.kind === 'training' : x.series === session.series;
        let chips = '';
        for (let i = 0; i < 7; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const iso = isoLocal(d);
            const dp = getSessionDateParts(iso);
            const cur = grpSessions.some(x => x.date === iso);
            const busy = !cur && store.sessions.some(x => !groupIds.includes(String(x.id)) && x.date === iso && sameSeries(x) && times.includes(x.time));
            const past = isDayPast(iso);
            chips += cur
                ? `<button type="button" class="sd-menu-chip on" disabled title="Заезд уже на этот день">${dp.wd}, ${dp.day} ${dp.mon}<small>текущий</small></button>`
                : past
                    ? `<button type="button" class="sd-menu-chip" disabled title="Дата уже прошла">${dp.wd}, ${dp.day} ${dp.mon}</button>`
                    : `<button type="button" class="sd-menu-chip" onclick="applySessionCopy('${groupIds.join(',')}', '${iso}')" title="Скопировать на ${esc(formatDate(iso))}">${dp.wd}, ${dp.day} ${dp.mon}${busy ? '<small>время занято</small>' : ''}</button>`;
        }
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('copy')} Скопировать на день недели</div>
            <div class="sd-menu-chips">${chips}</div>
            <div class="sd-menu-foot"><span class="sd-menu-hint">Машина, время, цель и стратегия скопируются целиком</span></div>
        </div>`;
    }
    if (sessionMenu.kind === 'car') {
        const cars = sessionCarOptions(session);
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('car')} Машина для ${groupIds.length > 1 ? 'этих заездов' : 'этого заезда'}</div>
            <div class="sd-menu-chips">
                ${cars.map((name, i) => `<button type="button" class="sd-menu-chip${name === session.car ? ' on' : ''}" onclick="applySessionCar('${groupIds.join(',')}', ${i})">${esc(name)}</button>`).join('')}
            </div>
        </div>`;
    }
    if (sessionMenu.kind === 'goal') {
        const cur = session.goalType || '';
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('target')} Цель для ${groupIds.length > 1 ? 'этих заездов' : 'этого заезда'}</div>
            <div class="sd-menu-chips">
                ${GOAL_TYPES.map(g => `<button type="button" class="sd-menu-chip${cur === g.id ? ' on' : ''}" onclick="applySessionGoal('${groupIds.join(',')}', '${g.id}')">${icon(g.icon)} ${esc(g.label)}</button>`).join('')}
                ${cur || session.goal ? `<button type="button" class="sd-menu-chip" onclick="applySessionGoal('${groupIds.join(',')}', '')">Без цели</button>` : ''}
            </div>
        </div>`;
    }
    // таймслоты серии на дату заезда; занятые другими заездами — помечены
    const s = session.kind === 'training' ? null : findSeriesForSession(session);
    const slots = s ? generateSlotsForDate(s, session.date) : [];
    const grpTimes = sessionMenu.groupTimes && sessionMenu.groupTimes.length
        ? sessionMenu.groupTimes
        : (session.time ? [session.time] : []);
    const busyBy = (local) => store.sessions.find(x => !groupIds.includes(String(x.id)) && x.date === session.date && x.time === local);
    // нестандартные времена группы (нет в слотах серии) — показываем отключёнными
    const oddTimes = grpTimes.filter(t => t && !slots.some(sl => sl.local === t));
    const picks = planState.slotPicks || new Set(grpTimes);
    return `<div class="sd-menu" onclick="event.stopPropagation()">
        <div class="sd-menu-title">${icon('clock')} Таймслоты на дату заезда</div>
        ${slots.length ? `<div class="sd-menu-chips">
            ${slots.map(sl => {
                const busy = busyBy(sl.local);
                const isCur = grpTimes.includes(sl.local);
                if (busy && !isCur) {
                    return `<button type="button" class="sd-menu-chip busy" disabled title="Занято другим заездом (${esc(busy.time)})">${esc(sl.local)}<small>занято</small></button>`;
                }
                return `<button type="button" class="sd-menu-chip${picks.has(sl.local) ? ' on' : ''}" onclick="toggleMenuSlot(${session.id}, '${sl.local}')">${esc(sl.local)}${isCur ? '<small>текущее</small>' : `<small>${esc(sl.utc)} UTC</small>`}</button>`;
            }).join('')}
            ${oddTimes.map(t => `<button type="button" class="sd-menu-chip on" disabled title="Нестандартное время заезда">${esc(t)}<small>текущее</small></button>`).join('')}
        </div>
        <div class="sd-menu-foot">
            <span class="sd-menu-hint">Можно выбрать несколько — для каждого создастся свой заезд</span>
            <button type="button" class="sd-menu-apply" onclick="applyMenuSlots(${session.id})">Сохранить</button>
        </div>` : `<div class="sd-menu-empty">${s ? 'Для этой даты таймслотов серии нет.' : 'Для тренировки время задаётся при создании заезда.'}</div>`}
    </div>`;
}
