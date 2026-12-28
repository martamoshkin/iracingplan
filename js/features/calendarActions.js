// Клики по дням календаря: выбрать дату (+ открыть рекомендации) или добавить заезд.
import { calApplyDay } from '../components/calendar.js';
import { openPicker } from '../components/picker.js';
import { getCurrentTrack, trackWeekError } from '../domain/schedule.js';
import { addSession } from './sessions.js';

// Клик по дню календаря: выбираем дату и сразу открываем «Что могу катать» для её недели.
export function calSelectDay(iso) {
    calApplyDay(iso);
    openPicker('recommend', { date: iso });
}

export function calAddOnDay(iso, ev) {
    if (ev) ev.stopPropagation();
    const err = trackWeekError(iso, getCurrentTrack());
    if (err) {
        alert(err);
        return;
    }
    calApplyDay(iso);
    addSession();
}
