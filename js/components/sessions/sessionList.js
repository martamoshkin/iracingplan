// Список плана заездов: пагинация, раскрытие подробностей, массовые операции.
import { store, state } from '../../core/store.js';
import { getNoun } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { sessionList } from '../../core/dom.js';
import { renderCalendar } from '../calendar/index.js';
import { PLAN_PAGE_SIZE, planState, sortPlanSessions } from './sessionState.js';
import { sessionCardHtml } from './sessionCard.js';

// Гарантировать, что сессия попадает в отображаемую порцию (например, только что добавленная).
export function ensureSessionVisible(id) {
    const idx = sortPlanSessions().findIndex(s => Number(s.id) === Number(id));
    if (idx >= 0 && idx >= planState.visibleCount) {
        planState.visibleCount = (Math.floor(idx / PLAN_PAGE_SIZE) + 1) * PLAN_PAGE_SIZE;
    }
}

// Кнопка «Показать ещё»: увеличить порцию и перерисовать план.
// Перерисовка с сохранением прокрутки — иначе страница откатывается вверх.
export function planShowMore() {
    planState.visibleCount += PLAN_PAGE_SIZE;
    rerenderPreservingView();
}

// Ключ визуальной группировки карточек плана (заезды одного дня одной серии/трассы/машины).
function planGroupKey(s) {
    return `${s.date}|${s.kind}|${s.category}|${s.series}|${s.track}|${s.car}`;
}

// Показать подробности сессии из календаря: раскрыть карточку в плане и прокрутить к ней.
// Перерисовка без анимации появления — иначе карточка (с раскрытыми подробностями)
// после скролла секунду невидима, пока играет её entry-анимация.
export function revealSessionDetails(id) {
    const sid = Number(id);
    const sorted = sortPlanSessions();
    const clicked = sorted.find(s => Number(s.id) === sid);
    // В плане заезды группируются в одну карточку по первому заезду группы,
    // поэтому раскрываем и ищем именно её, даже если кликнули по другому слоту.
    let targetId = sid;
    if (clicked) {
        const key = planGroupKey(clicked);
        const first = sorted.find(s => planGroupKey(s) === key);
        if (first) targetId = Number(first.id);
    }
    planState.expandedSessionId = targetId;
    ensureSessionVisible(targetId);
    planState.suppressAnim = true;
    renderSessions();
    requestAnimationFrame(() => {
        const item = document.querySelector(`.session-item[data-session-id="${targetId}"]`);
        if (!item) return;
        item.scrollIntoView({ behavior: 'smooth', block: 'center' });
        item.classList.remove('flash');
        void item.offsetWidth; // перезапуск анимации
        item.classList.add('flash');
        setTimeout(() => item.classList.remove('flash'), 1800);
    });
}

export function toggleSessionDetails(id) {
    planState.expandedSessionId = planState.expandedSessionId === id ? null : id;
    applySessionDetails();
}

// Переключает видимость блока подробностей без перерисовки списка
// (чтобы не переигрывать анимации появления карточек).
function applySessionDetails() {
    document.querySelectorAll('.session-item').forEach(item => {
        const id = Number(item.dataset.sessionId);
        const det = item.querySelector('.session-details');
        if (!det) return;
        det.hidden = planState.expandedSessionId !== id;
    });
}

// Перерисовать список, сохранив прокрутку и открытые подробности.
// Анимацию появления карточек на это обновление глушим (флаг снимает следующая
// обычная перерисовка — снятие класса после рендера само перезапускает анимацию).
export function rerenderPreservingView() {
    const main = document.querySelector('.main');
    const y = main ? main.scrollTop : window.scrollY;
    planState.suppressAnim = true;
    renderSessions();
    if (main) main.scrollTop = y; else window.scrollTo(0, y);
}

// Массовые операции: компактный чекбокс «Выбрать все» в шапке плана.
// При выборе появляются счётчик и действия — в той же строке, без отдельной полоски.
export function renderBulkBar(total) {
    const ctl = document.getElementById('bulkCtl');
    if (!ctl) return;
    if (total === 0) {
        ctl.hidden = true;
        ctl.innerHTML = '';
        return;
    }
    const n = state.bulkSelected.size;
    const allSelected = n === total;
    ctl.hidden = false;
    ctl.innerHTML = `
        <button type="button" class="bulk-master${allSelected ? ' on' : ''}" onclick="${allSelected ? 'bulkClearSelection()' : 'bulkSelectAll()'}" title="${allSelected ? 'Снять выбор со всех' : 'Выбрать все заезды в плане'}" aria-pressed="${allSelected}">
            ${icon(allSelected ? 'check-square' : 'square')}<span>${allSelected ? 'Снять все' : 'Выбрать все'}</span>
        </button>
        ${n > 0 ? `
            <span class="bulk-info">Выбрано: <b>${n}</b> из ${total}</span>
            <div class="bulk-actions">
                <button type="button" class="bulk-mini complete" onclick="bulkComplete()" title="Отметить выбранные как выполненные">
                    ${icon('circle-check')} Выполнено
                </button>
                <button type="button" class="bulk-mini delete" onclick="bulkDelete()" title="Удалить выбранные заезды">
                    ${icon('trash-2')} Удалить
                </button>
            </div>` : ''}
    `;
}

export function renderSessions() {
    sessionList.classList.toggle('no-anim', planState.suppressAnim);
    planState.suppressAnim = false;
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
        renderBulkBar(0);
        return;
    }

    const sorted = sortPlanSessions();
    const visible = sorted.slice(0, planState.visibleCount);

    renderBulkBar(sorted.length);

    // Визуальная группировка: заезды одного дня с одинаковой серией/трассой/машиной
    // показываются одной карточкой с несколькими чипами времени. Данные остаются
    // раздельными — выгрузки в календарь/Todoist работают по-заездно.
    const groups = [];
    {
        const byKey = new Map();
        for (const s of visible) {
            const k = planGroupKey(s);
            if (!byKey.has(k)) { const g = []; byKey.set(k, g); groups.push(g); }
            byKey.get(k).push(s);
        }
    }
    groups.forEach((grp, index) => {
        const card = sessionCardHtml(grp, index);
        const el = document.createElement('div');
        el.className = card.itemCls;
        el.style.animationDelay = card.animDelay;
        el.style.borderLeft = `3px solid ${card.borderColor}`;
        el.dataset.sessionId = card.sessionId;
        el.setAttribute('onclick', `sessionCardClick(${card.sessionId}, event)`);
        if (state.bulkSelected.has(card.sessionId)) el.classList.add('bulk-selected');
        el.innerHTML = card.inner;
        sessionList.appendChild(el);
    });

    // Подвал пагинации: «Показать ещё», если за пределами порции остались сессии.
    if (sorted.length > visible.length) {
        const rest = sorted.length - visible.length;
        const foot = document.createElement('div');
        foot.className = 'plan-more-wrap';
        foot.innerHTML = `
            <span class="plan-more-info">Показано ${visible.length} из ${sorted.length}</span>
            <button type="button" class="plan-more" onclick="planShowMore()">
                Показать ещё ${Math.min(PLAN_PAGE_SIZE, rest)} ${getNoun(Math.min(PLAN_PAGE_SIZE, rest), 'сессию', 'сессии', 'сессий')}
            </button>`;
        sessionList.appendChild(foot);
    }
}
