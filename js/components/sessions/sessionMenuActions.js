// Действия меню карточки: выбор машины/времени и копирование заезда.
import { store } from '../../core/store.js';
import { GOAL_TYPES } from '../../core/config.js';
import { saveSessions } from '../../services/storage.js';
import { showToast } from '../toast.js';
import { planState } from './sessionState.js';
import { sessionCarOptions } from './sessionMenus.js';
import { rerenderPreservingView } from './sessionList.js';

export function toggleSessionMenu(id, kind, ev, idsStr, timesStr) {
    if (ev) ev.stopPropagation();
    const sessionMenu = planState.menu;
    const same = sessionMenu && String(sessionMenu.id) === String(id) && sessionMenu.kind === kind;
    planState.menu = same ? null : {
        id, kind,
        groupIds: String(idsStr || id).split(',').map(x => x.trim()).filter(Boolean),
        groupTimes: String(timesStr || '').split(',').map(x => x.trim()).filter(Boolean),
    };
    planState.slotPicks = null;
    // меню копирования открывается из действий карточки — раскрываем подробности,
    // где рендерится меню
    if (!same && kind === 'copy') planState.expandedSessionId = Number(id);
    // при открытии меню слотов стартуем со всех времён группы (или времени заезда)
    if (!same && kind === 'slot') {
        const sess = store.sessions.find(x => String(x.id) === String(id));
        const startTimes = planState.menu.groupTimes.length ? planState.menu.groupTimes : (sess && sess.time ? [sess.time] : []);
        planState.slotPicks = new Set(startTimes);
    }
    rerenderPreservingView();
}

// Переключить слот в меню редактирования (мультивыбор; пустой выбор отклонится при сохранении).
export function toggleMenuSlot(id, time, ev) {
    if (ev) ev.stopPropagation();
    if (!planState.slotPicks) planState.slotPicks = new Set();
    if (planState.slotPicks.has(time)) planState.slotPicks.delete(time);
    else planState.slotPicks.add(time);
    rerenderPreservingView();
}

// Закрыть меню редактирования (после применения, например при копировании заезда).
export function closeSessionMenu() {
    planState.menu = null;
    planState.slotPicks = null;
}

// Применить выбранные слоты к заезду (или группе заездов одной карточки):
// новые слоты — создать заезды, снятые — удалить, время представителя — первый выбранный.
export function applyMenuSlots(id, ev) {
    if (ev) ev.stopPropagation();
    const norm = (t) => {
        const m = String(t || '').match(/(\d{1,2})[:.](\d{2})/);
        return m ? `${String(m[1]).padStart(2, '0')}:${m[2]}` : null;
    };
    const ids = (planState.menu && planState.menu.groupIds) || [String(id)];
    const grp = store.sessions.filter(s => ids.includes(String(s.id)));
    if (!grp.length) return;
    const rep = grp.find(s => String(s.id) === String(id)) || grp[0];
    const picks = [...(planState.slotPicks || [])].map(norm).filter(Boolean);
    if (!picks.length) {
        showToast('Выберите хотя бы один слот');
        return;
    }
    const newTimes = [...new Set(picks)].sort();
    const oldTimes = [...new Set(grp.map(s => norm(s.time)).filter(Boolean))];
    const toAdd = newTimes.filter(t => !oldTimes.includes(t));
    // время представителя снято — переводим его на первый из выбранных слотов
    if (!newTimes.includes(norm(rep.time)) && toAdd.length) {
        rep.time = toAdd.shift();
    }
    // заезды, чьи времена больше не выбраны (кроме представителя), удаляем
    const removed = grp.filter(s => s !== rep && !newTimes.includes(norm(s.time)));
    if (removed.length) store.sessions = store.sessions.filter(s => !removed.includes(s));
    const created = [];
    let nid = Date.now();
    for (const t of toAdd) {
        created.push({ ...rep, id: nid++, time: t, completed: false });
    }
    created.forEach(x => store.sessions.push(x));
    planState.menu = null;
    planState.slotPicks = null;
    saveSessions();
    if (created.length) showToast(`Добавлено заездов: ${created.length}`, created.map(x => x.time).join(', '));
    else if (removed.length) showToast(`Удалено заездов: ${removed.length}`);
    else showToast('Время обновлено');
    rerenderPreservingView();
}

export function applySessionCar(id, idx, ev) {
    if (ev) ev.stopPropagation();
    // id — один заезд или группа (строка id через запятую)
    const ids = String(id).split(',').map(x => x.trim()).filter(Boolean);
    const sess = store.sessions.find(x => String(x.id) === String(ids[0]));
    const name = sessionCarOptions(sess || {})[idx];
    if (sess && name) {
        store.sessions.forEach(s => { if (ids.includes(String(s.id))) s.car = name; });
    }
    planState.menu = null;
    saveSessions();
    rerenderPreservingView();
}

export function applySessionGoal(id, goalType, ev) {
    if (ev) ev.stopPropagation();
    const ids = String(id).split(',').map(x => x.trim()).filter(Boolean);
    const type = GOAL_TYPES.some(g => g.id === goalType) ? goalType : '';
    store.sessions.forEach(s => {
        if (!ids.includes(String(s.id))) return;
        s.goalType = type;
        s.goal = '';
    });
    planState.menu = null;
    saveSessions();
    rerenderPreservingView();
}

export function applySessionSlot(id, time, ev) {
    if (ev) ev.stopPropagation();
    const sess = store.sessions.find(x => String(x.id) === String(id));
    if (!sess) return;
    const m = String(time || '').match(/(\d{1,2})[:.](\d{2})/);
    if (!m) {
        showToast('Не удалось определить время — выберите слот из списка');
        return;
    }
    sess.time = `${String(m[1]).padStart(2, '0')}:${m[2]}`;
    planState.menu = null;
    saveSessions();
    rerenderPreservingView();
}
