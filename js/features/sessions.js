// Действия с планом: добавить, удалить и отметить выполненной сессию.
import { store, state } from '../core/store.js';
import { dateInput } from '../core/dom.js';
import {
    getCurrentSeries, getCurrentCar, getCurrentTrack, trackWeekError,
    getTrainingCar, getTrainingTrack
} from '../domain/schedule.js';
import { getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { saveSessions, saveGoalOpen } from '../services/storage.js';
import { renderSessions, revealSessionDetails, toggleSessionDetails, ensureSessionVisible, planShowMore } from '../components/sessions.js';
import { applyGoalBlock, renderGoalChips, updateGoalSummary, closePlanForm } from '../components/sidebar.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';

// Реэкспорт: клик по заезду в календаре раскрывает подробности в плане.
export { revealSessionDetails, planShowMore };

// Клик по карточке плана: раскрыть/свернуть подробности, если кликнули не по кнопке.
export function sessionCardClick(id, ev) {
    if (ev && ev.target && ev.target.closest && ev.target.closest('button, a, input, .session-details')) return;
    toggleSessionDetails(id);
}

export function addSession() {
    if (!dateInput.value) {
        alert('Пожалуйста, выберите дату.');
        return;
    }

    let session;
    if (state.sessionKind === 'training') {
        const car = getTrainingCar();
        const track = getTrainingTrack();
        if (!car || !track) {
            alert('Выберите машину и трассу из гаража.');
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
            alert('Выберите категорию, серию, машину и трассу.');
            return;
        }
        const dateError = trackWeekError(dateInput.value, track);
        if (dateError) {
            alert(dateError);
            return;
        }

        const licInfo = getLicenseInfo(series);
        if (!licInfo.ok) {
            const proceed = confirm(`Серия «${series.series}» требует лицензию ${licenseRequiredText(licInfo.required)}, а у вас ${licenseRequiredText(licInfo.user)}. Добавить заезд всё равно?`);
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

    store.sessions.push(session);

    saveSessions();
    ensureSessionVisible(session.id);
    renderSessions();
    closePlanForm();
    updateStats();
    showToast();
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

export function removeSession(id) {
    store.sessions = store.sessions.filter(s => s.id !== id);
    saveSessions();
    renderSessions();
    updateStats();
}

export function toggleCompleted(id) {
    const s = store.sessions.find(x => x.id === id);
    if (!s) return;
    s.completed = !s.completed;
    saveSessions();
    renderSessions();
    updateStats();
}
