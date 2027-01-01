// UI-состояние плана заездов и общие хелперы сортировки.
import { store } from '../../core/store.js';

// Пагинация плана: карточки показываются порциями, дальше — кнопка «Показать ещё».
export const PLAN_PAGE_SIZE = 10;

export const planState = {
    // Раскрытая карточка плана (id сессии). Сбрасывается при перерисовке списка.
    expandedSessionId: null,
    visibleCount: PLAN_PAGE_SIZE,
    // Какое меню открыто в подробностях: { id, kind: 'car' | 'slot' | 'goal' | 'copy' }.
    menu: null,
    // Set выбранных времён в меню таймслота (мультивыбор).
    slotPicks: null,
    // Следующая перерисовка списка — без анимации появления карточек (анти-мерцание).
    suppressAnim: false,
};

export function sortPlanSessions() {
    return [...store.sessions].sort((a, b) => {
        const byDate = String(a.date || '').localeCompare(String(b.date || ''));
        if (byDate !== 0) return byDate;
        return String(a.time || '').localeCompare(String(b.time || ''));
    });
}
