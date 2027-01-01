// Клики по дням календаря: выбрать дату (+ открыть рекомендации) или добавить заезд.
import { state } from '../core/store.js';
import { calApplyDay } from '../components/calendar/index.js';
import { openPicker } from '../components/picker.js';
import { getCurrentTrack, trackWeekError } from '../domain/schedule.js';
import { addSession, revealSessionDetails, copySessionsToDate, sessionCopyErrorForIds } from './sessions.js';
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

// ── Drag&drop в календаре: перетаскивание заезда на другой день копирует его ──
let calDrag = null; // { id, date } — перетаскиваемый заезд
let suppressCalClickUntil = 0;

function dragDayCell(target) {
    if (!target || !target.closest) return null;
    return target.closest('.cal-cell[data-date], .cal-agenda-day[data-date]');
}

function clearCalDragMarks() {
    document.querySelectorAll('#calGrid .drag-over, #calGrid .dragging')
        .forEach(el => el.classList.remove('drag-over', 'dragging'));
}

export function initCalendarDrag() {
    const grid = document.getElementById('calGrid');
    if (!grid || grid.dataset.dragInit === '1') return;
    grid.dataset.dragInit = '1';

    grid.addEventListener('dragstart', e => {
        const el = e.target && e.target.closest ? e.target.closest('.cal-event, .ca-event') : null;
        if (!el) return;
        const day = dragDayCell(el);
        const id = el.dataset.sessionId;
        if (!day || !id) return;
        calDrag = { id, date: day.dataset.date };
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData('text/plain', id);
        }
        el.classList.add('dragging');
    });

    grid.addEventListener('dragover', e => {
        if (!calDrag) return;
        const day = dragDayCell(e.target);
        if (!day || day.dataset.date === calDrag.date || sessionCopyErrorForIds(calDrag.id, day.dataset.date)) {
            if (day) day.classList.remove('drag-over');
            return;
        }
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        grid.querySelectorAll('.drag-over').forEach(el => { if (el !== day) el.classList.remove('drag-over'); });
        day.classList.add('drag-over');
    });

    grid.addEventListener('dragleave', e => {
        const day = dragDayCell(e.target);
        if (day && !day.contains(e.relatedTarget)) day.classList.remove('drag-over');
    });

    grid.addEventListener('drop', e => {
        if (!calDrag) return;
        const day = dragDayCell(e.target);
        if (!day) return;
        e.preventDefault();
        e.stopPropagation();
        const info = calDrag;
        calDrag = null;
        suppressCalClickUntil = Date.now() + 400;
        clearCalDragMarks();
        if (day.dataset.date === info.date) return;
        copySessionsToDate(info.id, day.dataset.date, { rerenderCalendar: true });
    });

    grid.addEventListener('dragend', () => {
        calDrag = null;
        clearCalDragMarks();
    });

    // После перетаскивания браузер может дослать click — не открываем подробности/день.
    grid.addEventListener('click', e => {
        if (Date.now() < suppressCalClickUntil) {
            suppressCalClickUntil = 0;
            e.preventDefault();
            e.stopPropagation();
        }
    }, true);
}
