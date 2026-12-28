// Действия с планом: добавить, удалить и отметить выполненной сессию.
import { store, state } from '../core/store.js';
import { dateInput, goalInput } from '../core/dom.js';
import { getCurrentSeries, getCurrentCar, getCurrentTrack, trackWeekError } from '../domain/schedule.js';
import { getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { saveSessions, saveGoalOpen } from '../services/storage.js';
import { renderSessions } from '../components/sessions.js';
import { applyGoalBlock } from '../components/sidebar.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';

export function addSession() {
    const series = getCurrentSeries();
    const car = getCurrentCar();
    const track = getCurrentTrack();

    if (!series || !car || !track) {
        alert('Выберите категорию, серию, машину и трассу.');
        return;
    }
    if (!dateInput.value) {
        alert('Пожалуйста, выберите дату.');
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

    store.sessions.push({
        id: Date.now(),
        date: dateInput.value,
        category: state.category,
        series: series.series,
        car: car.name,
        track: track.track,
        week: track.week,
        time: state.time || '',
        goal: goalInput.value.trim(),
        completed: false
    });

    saveSessions();
    renderSessions();
    updateStats();
    showToast();
    goalInput.value = '';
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
