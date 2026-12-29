// Список карточек запланированных сессий.
import { store, state } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, goalTypeMeta, sessionGoalText } from '../core/config.js';
import { esc, imgTag, getNoun, formatDate, getSessionDateParts, formatWeekRange, isDayPast, todayIso } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { sessionList } from '../core/dom.js';
import { knowledgeChipHtml, getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { getSessionVisuals, findSeriesForSession, getSeriesTimeslots, describeTimeslots, generateSlotsForDate } from '../domain/schedule.js';
import { TRACK_TYPES, classifyTrackType, trackFitForCars } from '../domain/trackTypes.js';
import { fitBadgesHtml } from './recommendations.js';
import { renderCalendar } from './calendar.js';
import { saveSessions } from '../services/storage.js';
import { showToast } from './toast.js';

// Раскрытая карточка плана (id сессии). Сбрасывается при перерисовке списка.
let expandedSessionId = null;

// Пагинация плана: карточки показываются порциями, дальше — кнопка «Показать ещё».
const PLAN_PAGE_SIZE = 10;
let planVisibleCount = PLAN_PAGE_SIZE;

function sortPlanSessions() {
    return [...store.sessions].sort((a, b) => {
        const byDate = String(a.date || '').localeCompare(String(b.date || ''));
        if (byDate !== 0) return byDate;
        return String(a.time || '').localeCompare(String(b.time || ''));
    });
}

// Гарантировать, что сессия попадает в отображаемую порцию (например, только что добавленная).
export function ensureSessionVisible(id) {
    const idx = sortPlanSessions().findIndex(s => Number(s.id) === Number(id));
    if (idx >= 0 && idx >= planVisibleCount) {
        planVisibleCount = (Math.floor(idx / PLAN_PAGE_SIZE) + 1) * PLAN_PAGE_SIZE;
    }
}

// Кнопка «Показать ещё»: увеличить порцию и перерисовать план.
export function planShowMore() {
    planVisibleCount += PLAN_PAGE_SIZE;
    renderSessions();
}

// Показать подробности сессии из календаря: раскрыть карточку в плане и прокрутить к ней.
export function revealSessionDetails(id) {
    expandedSessionId = Number(id);
    ensureSessionVisible(id);
    renderSessions();
    requestAnimationFrame(() => {
        const item = document.querySelector(`.session-item[data-session-id="${expandedSessionId}"]`);
        if (!item) return;
        item.scrollIntoView({ behavior: 'smooth', block: 'center' });
        item.classList.remove('flash');
        void item.offsetWidth; // перезапуск анимации
        item.classList.add('flash');
        setTimeout(() => item.classList.remove('flash'), 1800);
    });
}

export function toggleSessionDetails(id) {
    expandedSessionId = expandedSessionId === id ? null : id;
    applySessionDetails();
}

// Переключает видимость блока подробностей без перерисовки списка
// (чтобы не переигрывать анимации появления карточек).
function applySessionDetails() {
    document.querySelectorAll('.session-item').forEach(item => {
        const id = Number(item.dataset.sessionId);
        const det = item.querySelector('.session-details');
        if (!det) return;
        det.hidden = expandedSessionId !== id;
    });
}

// Одиночный бейдж для машины сессии — когда серия однообразна и общих бейджей нет.
function sessionCarBadgeHtml(carName, typeId) {
    const fit = trackFitForCars([carName], typeId);
    const badge = fit.loved.length
        ? `<span class="rtt-badge fit">${icon('check')} раскрывает вашу ${esc(carName)}</span>`
        : (fit.hard.length ? `<span class="rtt-badge hard">${icon('triangle-alert')} непрочно для вашей ${esc(carName)}</span>` : '');
    return badge ? `<div class="rtt-badges">${badge}</div>` : '';
}

// Блок подробностей сессии: данные заезда + блок «Подготовка к заезду» + особенности трассы.
// Перевыбор машины и таймслота прямо в карточке: sessionMenu — какое меню открыто.
let sessionMenu = null; // { id, kind: 'car' | 'slot' }

function sessionCarOptions(session) {
    if (session.kind === 'training') return [...store.ownedCars];
    const s = findSeriesForSession(session);
    return s ? (s.cars || []).map(c => c.name) : [session.car];
}

function sessionMenuHtml(session) {
    if (!sessionMenu || String(sessionMenu.id) !== String(session.id)) return '';
    if (sessionMenu.kind === 'car') {
        const cars = sessionCarOptions(session);
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('car')} Машина для этого заезда</div>
            <div class="sd-menu-chips">
                ${cars.map((name, i) => `<button type="button" class="sd-menu-chip${name === session.car ? ' on' : ''}" onclick="applySessionCar(${session.id}, ${i})">${esc(name)}</button>`).join('')}
            </div>
        </div>`;
    }
    // таймслоты серии на дату заезда; занятые другими заездами — помечены
    const s = session.kind === 'training' ? null : findSeriesForSession(session);
    const slots = s ? generateSlotsForDate(s, session.date) : [];
    const busyBy = (local) => store.sessions.find(x => x.id !== session.id && x.date === session.date && x.time === local);
    const hasCurrent = session.time && !slots.some(sl => sl.local === session.time);
    return `<div class="sd-menu" onclick="event.stopPropagation()">
        <div class="sd-menu-title">${icon('clock')} Таймслоты на дату заезда</div>
        ${slots.length ? `<div class="sd-menu-chips">
            ${slots.map(sl => {
                const busy = busyBy(sl.local);
                const isCur = sl.local === session.time;
                if (busy && !isCur) {
                    return `<button type="button" class="sd-menu-chip busy" disabled title="Занято другим заездом (${esc(busy.time)})">${esc(sl.local)}<small>занято</small></button>`;
                }
                return `<button type="button" class="sd-menu-chip${isCur ? ' on' : ''}" onclick="applySessionSlot(${session.id}, '${sl.local}')">${esc(sl.local)}${isCur ? '<small>текущее</small>' : `<small>${esc(sl.utc)} UTC</small>`}</button>`;
            }).join('')}
            ${hasCurrent ? `<button type="button" class="sd-menu-chip on" disabled title="Нестандартное время этого заезда">${esc(session.time)}<small>текущее</small></button>` : ''}
        </div>` : `<div class="sd-menu-empty">${s ? 'Для этой даты таймслотов серии нет.' : 'Для тренировки время задаётся при создании заезда.'}</div>`}
    </div>`;
}

export function toggleSessionMenu(id, kind, ev) {
    if (ev) ev.stopPropagation();
    const same = sessionMenu && String(sessionMenu.id) === String(id) && sessionMenu.kind === kind;
    sessionMenu = same ? null : { id, kind };
    rerenderPreservingView();
}

export function applySessionCar(id, idx, ev) {
    if (ev) ev.stopPropagation();
    const sess = store.sessions.find(x => String(x.id) === String(id));
    const name = sessionCarOptions(sess || {})[idx];
    if (sess && name) sess.car = name;
    sessionMenu = null;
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
    sessionMenu = null;
    saveSessions();
    rerenderPreservingView();
}

// Перерисовать список, сохранив прокрутку и открытые подробности.
// Анимацию появления карточек на это обновление глушим (флаг снимет следующая
// обычная перерисовка — снятие класса после рендера само перезапускает анимацию).
function rerenderPreservingView() {
    const main = document.querySelector('.main');
    const y = main ? main.scrollTop : window.scrollY;
    suppressAnim = true;
    renderSessions();
    if (main) main.scrollTop = y; else window.scrollTo(0, y);
}

function sessionDetailsHtml(session, isOpen) {
    const training = session.kind === 'training';
    const typeId = classifyTrackType(session.track, session.category);
    const type = TRACK_TYPES[typeId];
    const visuals = getSessionVisuals(session);
    const base = visuals.base;
    const carOwned = store.ownedCars.has(session.car);
    const trackOwned = store.ownedTracks.has(base);
    const ownChip = (ok, okText, warnText) => ok
        ? `<span class="sd-chip ok">${icon('check')} ${okText}</span>`
        : `<span class="sd-chip warn">${icon('lock')} ${warnText}</span>`;
    const s = training ? null : findSeriesForSession(session);
    const li = training ? null : getLicenseInfo(s);
    const tsDesc = s ? describeTimeslots(getSeriesTimeslots(s)) : '';
    const trackInfo = s && session.week ? (s.tracks || []).find(t => t.week === session.week) : null;
    const weekRange = trackInfo && trackInfo.date ? formatWeekRange(trackInfo.date) : '';
    // Компактные чипы фактов — только то, чего нет в шапке карточки:
    // неделя с диапазоном дат и владение машиной/трассой.
    const factChip = (ic, text, color) => `<span class="sd-fact"${color ? ` style="color:${color}"` : ''}>${icon(ic)} ${text}</span>`;
    const facts = [];
    if (!training) {
        facts.push(factChip('trophy', esc(`Неделя ${session.week || '—'}${weekRange ? ` · ${weekRange}` : ''}`), 'var(--cyan)'));
    }
    facts.push(ownChip(carOwned, 'Машина в гараже', 'Машина не куплена'));
    facts.push(ownChip(trackOwned, 'Трасса в гараже', 'Трасса не куплена'));
    const factsHtml = `<div class="sd-facts">${facts.join('')}</div>`;
    // Перевыбор машины и таймслота прямо в карточке
    const editRow = `
        <div class="sd-edit" onclick="event.stopPropagation()">
            <button type="button" class="sd-edit-btn${sessionMenu && sessionMenu.id === session.id && sessionMenu.kind === 'car' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'car', event)" title="Выбрать другую машину из серии">${icon('car')} ${esc(session.car)} ${icon('pencil')}</button>
            <button type="button" class="sd-edit-btn${sessionMenu && sessionMenu.id === session.id && sessionMenu.kind === 'slot' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'slot', event)" title="Выбрать другое время старта">${icon('clock')} ${session.time ? esc(session.time) : 'время не указано'} ${icon('pencil')}</button>
        </div>
        ${sessionMenuHtml(session)}`;
    // Подготовка к заезду: тип, особенности серии, расписание, ссылка
    const prepItems = [];
    if (s) {
        prepItems.push(s.fixed
            ? ['wrench', 'Fixed-заезд', esc('У всех одна машина и общий тюнинг — конкуренция на равных настройках')]
            : ['wrench', 'Open-заезд', esc('Свободный выбор машины и тюнинга — заранее подготовьте свой сетап')]);
        if ((s.cars || []).length > 1) prepItems.push(['users', 'Мультикласс', esc(`В пелотоне несколько типов машин — учитывайте разницу в скорости и уважайте флаги`)]);
        if ((s.flags || []).includes('Heat racing')) prepItems.push(['flame', 'Хэт-рейсинг', esc('Гонка сразу с квалификации и обязательный пит-стоп')]);
        if ((s.flags || []).includes('Team racing')) prepItems.push(['users', 'Только команды', esc('Выступать можно только в составе команды')]);
        if (li) prepItems.push(['id-card', 'Ваша лицензия', esc(li.ok ? `Открыты серии до ${licenseRequiredText(li.user)} включительно` : `Требуется класс ${licenseRequiredText(li.required)} — вашего класса не хватает`), !li.ok]);
        if (tsDesc) prepItems.push(['clock', 'Расписание стартов', esc(tsDesc)]);
        if (s.url) prepItems.push(['external-link', 'Официальная страница', `<a class="sd-link" href="${esc(s.url)}" target="_blank" rel="noopener">iRacing.com — время стартов и регистрация</a>`]);
    } else if (training) {
        prepItems.push(['wrench', 'Тренировка', esc('Свободный заезд для изучения трассы — ориентируйтесь на быстрых пилотов в сессии')]);
    }
    const prepHtml = `
        <div class="sd-prep">
            <div class="sd-prep-title">${icon('circle-check')} Подготовка к заезду</div>
            <div class="sd-prep-grid">
                ${prepItems.map(([ic, t, d, warn]) => `
                    <div class="sd-prep-item${warn ? ' warn' : ''}">
                        <span class="sd-prep-ico">${icon(ic)}</span>
                        <span class="sd-prep-text"><b>${esc(t)}</b><span>${d}</span></span>
                    </div>`).join('')}
            </div>
        </div>`;
    const goalMeta = goalTypeMeta(session.goalType);
    const goalText = sessionGoalText(session);
    const goalHtml = goalText
        ? `<div class="sd-goal">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText)}</div>`
        : '';
    const typeHtml = type ? `
        <div class="rec-track-type">
            <div class="rtt-name">${icon(type.icon)} ${esc(type.label)}</div>
            <div class="rtt-advice">${esc(type.advice)}</div>
            ${(() => {
                // Полный набор бейджей по машинам серии (включая не из гаража),
                // как в рекомендациях; если серия однообразна — бейдж только для
                // машины этой сессии.
                const cats = (store.scheduleData && store.scheduleData.categories) || {};
                const seriesObj = training ? null : (cats[session.category] || []).find(s => s.series === session.series);
                return fitBadgesHtml(seriesObj ? seriesObj.cars : [{ name: session.car }], typeId)
                    || sessionCarBadgeHtml(session.car, typeId);
            })()}
        </div>` : '';
    return `
        <div class="session-details"${isOpen ? '' : ' hidden'}>
            ${factsHtml}
            ${editRow}
            ${prepHtml}
            ${goalHtml}
            ${typeHtml}
        </div>`;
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

// Флаг: следующая перерисовка списка — без анимации появления карточек (анти-мерцание).
let suppressAnim = false;

export function renderSessions() {
    sessionList.classList.toggle('no-anim', suppressAnim);
    suppressAnim = false;
    renderCalendar();
    sessionList.innerHTML = '';    const sessions = store.sessions;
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
    const visible = sorted.slice(0, planVisibleCount);

    renderBulkBar(sorted.length);

    visible.forEach((session, index) => {
        const el = document.createElement('div');
        const training = session.kind === 'training';
        const meta = training
            ? { color: '#38bdf8', icon: 'wrench' }
            : (CATEGORY_META[session.category] || { color: '#71717a', icon: 'flag' });
        el.className = 'session-item' + (session.completed ? ' completed' : '')
            + (!session.completed && isDayPast(session.date) ? ' expired' : '')
            + (session.date === todayIso() ? ' today' : '');
        el.style.animationDelay = `${index * 0.04}s`;
        el.style.borderLeft = `3px solid ${meta.color}`;

        const dp = getSessionDateParts(session.date);
        const visuals = getSessionVisuals(session);
        const base = visuals.base;
        const timeChip = session.time
            ? `<span class="sess-chip time">${icon('clock')} ${esc(session.time)}</span>`
            : `<span class="sess-chip time">${icon('clock')} Время не указано</span>`;
        const doneChip = session.completed ? `<span class="sess-chip done">${icon('check')} Выполнено</span>` : '';
        const knowChip = knowledgeChipHtml(base);
        const isOpen = expandedSessionId === session.id;
        const goalMeta = goalTypeMeta(session.goalType);
        const goalText = sessionGoalText(session);
        const goalHtml = goalText
            ? `<div class="sess-goal">${icon(goalMeta ? goalMeta.icon : 'target')} ${esc(goalText)}</div>`
            : '';
        const thumbsHtml = training
            ? `
                <div class="sess-thumb" title="Трасса: ${esc(session.track)}">
                    ${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}
                    <span>Трасса</span>
                </div>
                <div class="sess-thumb" title="Машина: ${esc(session.car)}">
                    ${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}
                    <span>Машина</span>
                </div>`
            : `
                <div class="sess-thumb" title="Серия: ${esc(session.series)}">
                    ${imgTag(visuals.seriesImg, PLACEHOLDER_CAR, '')}
                    <span>Серия</span>
                </div>
                <div class="sess-thumb" title="Трасса: ${esc(session.track)}">
                    ${imgTag(visuals.trackImg, PLACEHOLDER_TRACK, '')}
                    <span>Трасса</span>
                </div>
                <div class="sess-thumb" title="Машина: ${esc(session.car)}">
                    ${imgTag(visuals.carImg, PLACEHOLDER_CAR, '')}
                    <span>Машина</span>
                </div>`;
        const metaChip = training
            ? `<span class="sess-chip">${icon('wrench')} Тренировка</span>`
            : `<span class="sess-chip">${icon(meta.icon || 'flag')} ${esc(session.category || '—')}</span>`;
        // Доп. информация о серии: Fixed/Open, мультикласс, хэт-рейсинг, команды, ссылка
        const seriesInfo = !training ? findSeriesForSession(session) : null;
        const seriesChips = seriesInfo ? [
            seriesInfo.fixed
                ? `<span class="sess-chip fixed" title="Фиксированные заезды: у всех одна машина и общий тюнинг">${icon('wrench')} Fixed</span>`
                : `<span class="sess-chip open" title="Открытые заезды: машина и тюнинг на ваш выбор">${icon('wrench')} Open</span>`,
            seriesInfo.cars.length > 1 ? `<span class="sess-chip" title="В серии несколько машин — мультикласс">${icon('users')} Мультикласс</span>` : '',
            (seriesInfo.flags || []).includes('Heat racing') ? `<span class="sess-chip warn" title="Хэт-рейсинг: гонка с квалификации и обязательным пит-стопом">${icon('flame')} Хэт-рейсинг</span>` : '',
            (seriesInfo.flags || []).includes('Team racing') ? `<span class="sess-chip warn" title="Заезды только для команд, в одиночку не выступить">${icon('users')} Только команды</span>` : '',
            seriesInfo.url ? `<a class="sess-chip link" href="${esc(seriesInfo.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Официальная страница серии на iRacing.com">${icon('external-link')} iRacing.com</a>` : ''
        ].filter(Boolean).join('') : '';

        el.dataset.sessionId = session.id;
        el.setAttribute('onclick', `sessionCardClick(${session.id}, event)`);
        const selected = state.bulkSelected.has(session.id);
        if (selected) el.classList.add('bulk-selected');
        const bulkCheck = `<button type="button" class="sess-check${selected ? ' on' : ''}" onclick="bulkToggleSelect(${session.id}, event)" title="${selected ? 'Снять выбор' : 'Выбрать'}" aria-pressed="${selected}">${icon(selected ? 'check-square' : 'square')}</button>`;
        el.innerHTML = `
            ${bulkCheck}
            <div class="session-date" title="${esc(formatDate(session.date))}">
                <span class="sd-day">${esc(dp.day)}</span>
                <span class="sd-mon">${esc(dp.mon)}</span>
                <span class="sd-wd">${esc(dp.wd)}</span>
            </div>
            <div class="session-thumbs${training ? ' two' : ''}">
                ${thumbsHtml}
            </div>
            <div class="session-body">
                <div class="session-meta">
                    ${metaChip}
                    ${timeChip}
                    ${knowChip}
                    ${doneChip}
                    ${seriesChips}
                </div>
                <div class="session-title">${esc(session.series)}</div>
                <div class="sess-line"><b>${esc(session.car)}</b><span class="sl-dot"></span><span class="sl-track">${esc(session.track)}</span></div>
                ${goalHtml}
            </div>
            <div class="session-actions">
                <button class="btn-icon ics" onclick="exportSessionIcs(${session.id})" title="Экспортировать сессию в календарь (.ics)">
                    ${icon('calendar-arrow-down')}
                </button>
                <button class="btn-icon done${session.completed ? ' is-done' : ''}"${!session.completed && session.date > todayIso() ? ' disabled title="Отметить выполненной можно будет в день заезда или позже"' : ` onclick="toggleCompleted(${session.id})" title="${session.completed ? 'Отметить как запланированную' : 'Отметить как выполненную'}"`}>
                    ${session.completed ? icon('circle-check') : icon('circle')}
                </button>
                <button class="btn-icon" onclick="removeSession(${session.id})" title="Удалить">
                    ${icon('trash-2')}
                </button>
            </div>
            ${sessionDetailsHtml(session, isOpen)}
        `;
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
