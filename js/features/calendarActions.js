// Клики по дням календаря: выбрать дату (+ открыть рекомендации) или добавить заезд.
import { state } from '../core/store.js';
import { calApplyDay } from '../components/calendar.js';
import { openPicker } from '../components/picker.js';
import { getCurrentTrack, trackWeekError } from '../domain/schedule.js';
import { addSession, revealSessionDetails } from './sessions.js';
import { uiAlert } from '../components/dialog.js';

// Клик по дню календаря: выбираем дату и сразу открываем «Что могу катать» для её недели.
export function calSelectDay(iso) {
    calApplyDay(iso);
    openPicker('recommend', { date: iso });
}

export async function calAddOnDay(iso, ev) {
    if (ev) ev.stopPropagation();
    const err = trackWeekError(iso, getCurrentTrack());
    if (err) {
        await uiAlert(err, { title: 'Нельзя добавить заезд' });
        return;
    }
    calApplyDay(iso);
    addSession();
}

// Добавить заезд в конкретный таймслот из дневного вида календаря.
export async function calAddAtTime(iso, time, ev) {
    if (ev) ev.stopPropagation();
    const err = trackWeekError(iso, getCurrentTrack());
    if (err) {
        await uiAlert(err, { title: 'Нельзя добавить заезд' });
        return;
    }
    state.time = time;
    state.lastTime = time;
    calApplyDay(iso);
    addSession();
}

// Клик по запланированному заезду в календаре: раскрыть его подробности в плане.
export function openSessionDetails(id, ev) {
    if (ev) ev.stopPropagation();
    revealSessionDetails(id);
}
