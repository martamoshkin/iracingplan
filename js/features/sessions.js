// Действия с планом: добавить, удалить и отметить выполненной сессию.
import { store, state } from '../core/store.js';
import { dateInput } from '../core/dom.js';
import {
    getCurrentSeries, getCurrentCar, getCurrentTrack, trackWeekError,
    getTrainingCar, getTrainingTrack, findSeriesForSession
} from '../domain/schedule.js';
import { getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { saveSessions, saveGoalOpen } from '../services/storage.js';
import { icon } from '../core/icons.js';
import { todayIso, isIsoDate, isDayPast, formatDate } from '../core/utils.js';
import { renderSessions, renderBulkBar, revealSessionDetails, toggleSessionDetails, ensureSessionVisible, planShowMore, closeSessionMenu } from '../components/sessions/index.js';
import { renderCalendar } from '../components/calendar/index.js';
import { applyGoalBlock, renderGoalChips, updateGoalSummary, closePlanForm } from '../components/sidebar.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';
import { uiAlert, uiConfirm } from '../components/dialog.js';

// Реэкспорт: клик по заезду в календаре раскрывает подробности в плане.
export { revealSessionDetails, planShowMore };

// Клик по карточке плана: раскрыть/свернуть подробности, если кликнули не по кнопке.
export function sessionCardClick(id, ev) {
    if (ev && ev.target && ev.target.closest && ev.target.closest('button, a, input, .session-details')) return;
    toggleSessionDetails(id);
}

export async function addSession() {
    if (!dateInput.value) {
        await uiAlert('Пожалуйста, выберите дату.', { title: 'Добавление заезда' });
        return;
    }

    let session;
    if (state.sessionKind === 'training') {
        const car = getTrainingCar();
        const track = getTrainingTrack();
        if (!car || !track) {
            await uiAlert('Выберите машину и трассу из гаража.', { title: 'Добавление заезда' });
            return;
        }
        session = {
            id: Date.now(),
            kind: 'training',
            date: dateInput.value,
            category: '',
            series: 'Тренировка трассы',
            car: car.name,
            track: track.base,
            week: null,
            time: state.time || '',
            goal: '',
            goalType: state.goalType || '',
            completed: false
        };
    } else {
        const series = getCurrentSeries();
        const car = getCurrentCar();
        const track = getCurrentTrack();

        if (!series || !car || !track) {
            await uiAlert('Выберите категорию, серию, машину и трассу.', { title: 'Добавление заезда' });
            return;
        }
        const dateError = trackWeekError(dateInput.value, track);
        if (dateError) {
            await uiAlert(dateError, { title: 'Нельзя добавить заезд' });
            return;
        }

        const licInfo = getLicenseInfo(series);
        if (!licInfo.ok) {
            const proceed = await uiConfirm(
                `Серия «${series.series}» требует лицензию ${licenseRequiredText(licInfo.required)}, а у вас ${licenseRequiredText(licInfo.user)}. Добавить заезд всё равно?`,
                { title: 'Недостаточная лицензия', confirmLabel: 'Добавить заезд' }
            );
            if (!proceed) return;
        }

        session = {
            id: Date.now(),
            date: dateInput.value,
            category: state.category,
            series: series.series,
            car: car.name,
            track: track.track,
            week: track.week,
            time: state.time || '',
            goal: '',
            goalType: state.goalType || '',
            completed: false
        };
    }

    // Мультивыбор таймслотов: по заезду на каждый выбранный слот дня.
    const multiTimes = (session.kind !== 'training' && state.selectedTimes && state.selectedTimes.size > 1)
        ? [...state.selectedTimes].sort()
        : null;
    const created = [];
    if (multiTimes) {
        let id = Date.now();
        for (const t of multiTimes) {
            created.push({ ...session, id: id++, time: t });
        }
    } else {
        created.push(session);
    }
    created.forEach(s => store.sessions.push(s));
    state.selectedTimes = new Set();

    saveSessions();
    ensureSessionVisible(created[0].id);
    renderSessions();
    closePlanForm();
    updateStats();
    if (created.length > 1) {
        showToast(`Добавлено заездов: ${created.length}`, created.map(s => s.time).join(', '));
    } else {
        showToast();
    }
    state.goalType = '';
    renderGoalChips();
    updateGoalSummary();
    // Цель добавлена — сворачиваем блок, как это делает выбор времени.
    if (store.goalOpen) {
        store.goalOpen = false;
        applyGoalBlock();
        saveGoalOpen();
    }
}

// Полная перерисовка списка с сохранением позиции скролла:
// при замене DOM контейнер main сбрасывает scrollTop и страница «прыгает».
function rerenderKeepingScroll() {
    const main = document.querySelector('.main');
    const st = main ? main.scrollTop : 0;
    const wy = window.scrollY;
    renderSessions();
    updateStats();
    if (main) main.scrollTop = st;
    if (window.scrollY !== wy) window.scrollTo(0, wy);
}

// ── Копирование заезда на другой день той же недели ─────────────────
// Проверка, можно ли скопировать группу заездов на дату iso.
function sessionCopyError(grp, iso) {
    const rep = grp[0];
    // Дата должна быть в пределах недели этапа и не в прошлом
    if (rep.kind !== 'training') {
        const s = findSeriesForSession(rep);
        const trackInfo = s && rep.week ? (s.tracks || []).find(t => t.week === rep.week) : null;
        return trackInfo ? trackWeekError(iso, trackInfo) : (isDayPast(iso) ? 'Эта дата уже прошла.' : '');
    }
    return isDayPast(iso) ? 'Эта дата уже прошла.' : '';
}

// Проверка для drag&drop: пустая строка — копировать можно.
export function sessionCopyErrorForIds(idsStr, iso) {
    const ids = parseIdList(idsStr);
    const grp = store.sessions.filter(s => ids.includes(String(s.id)));
    if (!grp.length || !isIsoDate(iso)) return 'Заезд не найден.';
    return sessionCopyError(grp, iso);
}

// Копирование заездов на другую дату (меню копирования и drag&drop в календаре).
export function copySessionsToDate(idsStr, iso, { rerenderCalendar = false } = {}) {
    const ids = parseIdList(idsStr);
    const grp = store.sessions.filter(s => ids.includes(String(s.id)));
    if (!grp.length || !isIsoDate(iso)) return 0;
    const err = sessionCopyError(grp, iso);
    if (err) {
        uiAlert(err, { title: 'Нельзя скопировать' });
        return 0;
    }
    const created = grp.map(s => ({
        ...s,
        id: nextSessionId(),
        date: iso,
        ...(s.strategy ? { strategy: { ...s.strategy } } : {}),
    }));
    created.forEach(s => store.sessions.push(s));
    saveSessions();
    closeSessionMenu();
    rerenderKeepingScroll();
    if (rerenderCalendar) renderCalendar();
    showToast(
        created.length > 1 ? `Скопировано заездов: ${created.length}` : 'Заезд скопирован',
        `${formatDate(iso)}${created.length > 1 ? ` · ${created.map(x => x.time).join(', ')}` : ''}`
    );
    return created.length;
}

// Применить выбор дня из меню копирования: полные копии группы заездов дня
// (машина, время, цель, стратегия) на выбранную дату недели.
export function applySessionCopy(idsStr, iso, ev) {
    if (ev) ev.stopPropagation();
    copySessionsToDate(idsStr, iso, { rerenderCalendar: true });
}

// Уникальный id для нового заезда.
function nextSessionId() {
    let id = Date.now();
    while (store.sessions.some(s => String(s.id) === String(id))) id += 1;
    return id;
}

export function removeSession(id) {
    store.sessions = store.sessions.filter(s => s.id !== id);
    saveSessions();
    rerenderKeepingScroll();
}

// ── Групповые операции: одна карточка может объединять несколько заездов одного дня ──
function parseIdList(idsStr) {
    return String(idsStr || '').split(',').map(x => x.trim()).filter(Boolean);
}

export function removeSessionGroup(idsStr, ev) {
    if (ev) ev.stopPropagation();
    const ids = parseIdList(idsStr);
    if (!ids.length) return;
    store.sessions = store.sessions.filter(s => !ids.includes(String(s.id)));
    saveSessions();
    rerenderKeepingScroll();
}

export function toggleCompletedGroup(idsStr, ev) {
    if (ev) ev.stopPropagation();
    const grp = store.sessions.filter(s => parseIdList(idsStr).includes(String(s.id)));
    if (!grp.length) return;
    // Отметить выполненной можно только в день заезда или позже.
    if (!grp[0].completed && grp[0].date > todayIso()) return;
    const target = !grp[0].completed;
    grp.forEach(s => { s.completed = target; });
    saveSessions();
    rerenderKeepingScroll();
}

export function toggleCompleted(id) {
    const s = store.sessions.find(x => x.id === id);
    if (!s) return;
    // Отметить выполненной можно только в день заезда или позже.
    if (!s.completed && s.date > todayIso()) return;
    s.completed = !s.completed;
    saveSessions();
    rerenderKeepingScroll();
}

// ── Массовые операции: чекбоксы на карточках, удалить/выполнить выбранное ──
// Обновляем только классы/иконки карточек и панель — без перерисовки списка,
// чтобы страница не прыгала при клике по чекбоксу.
function updateBulkUi() {
    document.querySelectorAll('.session-item').forEach(item => {
        const id = Number(item.dataset.sessionId);
        const sel = state.bulkSelected.has(id);
        item.classList.toggle('bulk-selected', sel);
        const btn = item.querySelector('.sess-check');
        if (btn) {
            btn.classList.toggle('on', sel);
            btn.setAttribute('aria-pressed', String(sel));
            btn.title = sel ? 'Снять выбор' : 'Выбрать';
            btn.innerHTML = icon(sel ? 'check-square' : 'square');
        }
    });
    renderBulkBar(store.sessions.length);
}

export function toggleBulkMode() {
    state.bulkSelected = new Set();
    rerenderKeepingScroll();
}

export function bulkToggleSelect(id, ev) {
    if (ev) ev.stopPropagation();
    if (state.bulkSelected.has(id)) state.bulkSelected.delete(id);
    else state.bulkSelected.add(id);
    updateBulkUi();
}

// Выделить/снять группу заездов одной карточки.
export function bulkToggleGroup(idsStr, ev) {
    if (ev) ev.stopPropagation();
    const ids = parseIdList(idsStr).map(Number);
    if (!ids.length) return;
    const allSel = ids.every(id => state.bulkSelected.has(id));
    ids.forEach(id => { if (allSel) state.bulkSelected.delete(id); else state.bulkSelected.add(id); });
    updateBulkUi();
}

export function bulkSelectAll() {
    store.sessions.forEach(s => state.bulkSelected.add(s.id));
    updateBulkUi();
}

export function bulkClearSelection() {
    state.bulkSelected = new Set();
    updateBulkUi();
}

export async function bulkDelete() {
    const ids = [...state.bulkSelected];
    if (!ids.length) return;
    const ok = await uiConfirm(
        `Удалить выбранные заезды (${ids.length})?`,
        { title: 'Удаление заездов', confirmLabel: 'Удалить', danger: true }
    );
    if (!ok) return;
    store.sessions = store.sessions.filter(s => !state.bulkSelected.has(s.id));
    state.bulkSelected = new Set();
    saveSessions();
    rerenderKeepingScroll();
    showToast(`Удалено заездов: ${ids.length}`);
}

export function bulkComplete() {
    const ids = [...state.bulkSelected];
    if (!ids.length) return;
    let n = 0;
    store.sessions.forEach(s => {
        if (state.bulkSelected.has(s.id) && !s.completed) { s.completed = true; n++; }
    });
    state.bulkSelected = new Set();
    saveSessions();
    rerenderKeepingScroll();
    if (n) showToast(`Отмечено выполненными: ${n}`);
}
