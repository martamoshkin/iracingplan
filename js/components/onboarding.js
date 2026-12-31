// Онбординг: пошаговый тур по приложению для новых пользователей.
// Первый запуск — автоматически, повтор — кнопка «?» внизу сайдбара.
import { openPicker, closePicker, setGarageTab } from './picker.js';
import { openPlanForm } from './sidebar.js';

const KEY = 'iracing_onboarding_v1';

let layer, hl, tip;
let stepIndex = 0;
let active = false;
let rafPending = false;

// target — CSS-селектор элемента для подсветки; без target — карточка по центру.
// onPrimary вызывается при нажатии основной кнопки перед переходом дальше.
const STEPS = [
    {
        center: true,
        step: 'Добро пожаловать',
        title: 'iRacing Season Planner',
        text: 'Это планировщик вашего сезона: гараж с контентом, умный подбор заездов, план и календарь. Настроим всё за 5 коротких шагов.',
        primary: 'Начать'
    },
    {
        target: '#garageHeaderBtn',
        step: 'Шаг 1 из 5 · Гараж',
        title: 'Сначала — гараж',
        text: 'От него зависит всё остальное. Отметьте <b>машины</b> и <b>трассы</b>, которые у вас есть, и укажите <b>лицензию</b> — по ним считаются подбор и предупреждения серий.',
        primary: 'Открыть гараж',
        onPrimary: () => openPicker('garage')
    },
    {
        target: '#modalOverlay .modal',
        step: 'Шаг 1 из 5 · Гараж · Машины',
        title: 'Отметьте ваши машины',
        text: 'Пройдитесь по списку и отметьте <b>все купленные машины</b>. Чем полнее гараж, тем точнее подбор: показываются только серии с вашим контентом.',
        primary: 'К трассам',
        onPrimary: () => setGarageTab('tracks')
    },
    {
        target: '#modalOverlay .modal',
        step: 'Шаг 1 из 5 · Гараж · Трассы',
        title: 'Отметьте трассы',
        text: 'Отметьте <b>купленные трассы</b> и задайте <b>уровень изученности</b> — от этого зависят статус «Готово к заезду», подсказки подготовки и рекомендации.',
        primary: 'Далее'
    },
    {
        target: '#modalOverlay .modal-license-bar',
        step: 'Шаг 1 из 5 · Гараж · Лицензии',
        title: 'Укажите лицензию',
        text: 'В шапке гаража выберите <b>свою текущую лицензию</b> для каждой дисциплины — она действует на обеих вкладках. Приложение предупредит, если серия требует более высокий допуск, и отфильтрует подбор.',
        primary: 'Готово',
        onPrimary: () => closePicker()
    },
    {
        target: '#recommendHeaderBtn',
        step: 'Шаг 2 из 5 · Подбор',
        title: 'Подбор заезда',
        text: 'Приложение само подберёт серии и недели под ваш гараж и лицензию. Настройте фильтры (категория, готовность, тюнинг) и нажмите <b>«+»</b> на карточке — серия и неделя сразу попадут в календарь.',
        primary: 'Далее'
    },
    {
        target: '#railAddBtn',
        step: 'Шаг 3 из 5 · План',
        title: 'Планирование заезда',
        text: 'Нажмите <b>«+»</b> слева: выберите серию (или свободную тренировку), дату и время старта. Заезд появится в плане и в календаре.',
        primary: 'Далее'
    },
    {
        target: '#calendarCard',
        step: 'Шаг 4 из 5 · Календарь',
        title: 'Как устроен сезон',
        text: 'Сезон iRacing длится <b>13 недель</b>, у каждой — своё расписание серий и свой трек. Неделя «открывается» в свой день: до начала недели заезд добавить нельзя. Календарь всегда подскажет, какая неделя идёт сейчас.',
        primary: 'Далее'
    },
    {
        target: '#calendarCard .calendar-top',
        step: 'Шаг 4 из 5 · Календарь',
        title: 'Подсветки и виды',
        text: '<b>Зелёная</b> рамка — текущая неделя, <b>жёлтая пунктирная</b> — неделя выбранного этапа. Переключайте виды: месяц, неделя, день. Клик по дню — быстрое добавление заезда, «Сегодня» вернёт к текущей дате.',
        primary: 'Далее'
    },
    {
        target: '.sessions-container',
        step: 'Шаг 5 из 5 · Ваш план',
        title: 'Ваши заезды',
        text: 'Все запланированные заезды — здесь. Отмечайте выполненные, скачивайте <b>.ics</b> в календарь или выгружайте план в <b>Todoist</b>.',
        primary: 'Далее'
    },
    {
        center: true,
        step: 'Готово',
        title: 'Гонка началась! 🏁',
        text: 'Порядок простой: <b>гараж → подбор → план → календарь</b>. Если что-то забудется — вызовите этот тур кнопкой <b>«?»</b> внизу левой панели.',
        primary: 'Погнали!'
    }
];

function ensureDom() {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'ob-layer hidden';
    hl = document.createElement('div');
    hl.className = 'ob-highlight';
    tip = document.createElement('div');
    tip.className = 'ob-tip';
    layer.append(hl, tip);
    document.body.appendChild(layer);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
}

function isDone() {
    try { return localStorage.getItem(KEY) === 'done'; } catch { return false; }
}

function markDone() {
    try { localStorage.setItem(KEY, 'done'); } catch { /* ignore */ }
}

export function isOnboardingActive() {
    return active;
}

export function startOnboarding(fromBeginning = true) {
    ensureDom();
    if (document.getElementById('modalOverlay') && !document.getElementById('modalOverlay').classList.contains('hidden')) closePicker();
    active = true;
    stepIndex = fromBeginning ? 0 : stepIndex;
    layer.classList.remove('hidden');
    renderStep();
}

export function stopOnboarding(mark = true) {
    if (!active) return;
    active = false;
    if (mark) markDone();
    if (layer) layer.classList.add('hidden');
}

function renderStep() {
    const st = STEPS[stepIndex];
    const last = stepIndex === STEPS.length - 1;
    tip.innerHTML = `
        <span class="ob-step">${esc(st.step)}</span>
        <h3 class="ob-title">${esc(st.title)}</h3>
        <p class="ob-text">${st.text}</p>
        <div class="ob-actions">
            <button type="button" class="ob-btn primary" id="obNext">${esc(st.primary)}</button>
            ${last ? '' : '<button type="button" class="ob-btn ghost" id="obSkip">Пропустить</button>'}
        </div>`;
    tip.querySelector('#obNext').onclick = () => {
        if (st.onPrimary) st.onPrimary();
        if (last) { stopOnboarding(); return; }
        stepIndex += 1;
        renderStep();
    };
    const skip = tip.querySelector('#obSkip');
    if (skip) skip.onclick = () => stopOnboarding();
    repositionSoon();
}

// Подсветить цель и разместить карточку рядом (или по центру).
function reposition() {
    if (!active) return;
    const st = STEPS[stepIndex];
    const vh = window.innerHeight, vw = window.innerWidth;
    const m = 10; // отступ карточки от края экрана

    if (!st.target) {
        centerHighlight();
        const r = tip.getBoundingClientRect();
        tip.style.left = `${Math.max(m, (vw - r.width) / 2)}px`;
        tip.style.top = `${Math.max(m, (vh - r.height) / 2)}px`;
        return;
    }

    const el = document.querySelector(st.target);
    if (!el) { // цель не найдена — просто по центру
        centerHighlight();
        const r = tip.getBoundingClientRect();
        tip.style.left = `${Math.max(m, (vw - r.width) / 2)}px`;
        tip.style.top = `${Math.max(m, (vh - r.height) / 2)}px`;
        return;
    }

    const t = el.getBoundingClientRect();
    const pad = 6;
    hl.classList.remove('centered');
    hl.style.top = `${t.top - pad}px`;
    hl.style.left = `${t.left - pad}px`;
    hl.style.width = `${t.width + pad * 2}px`;
    hl.style.height = `${t.height + pad * 2}px`;

    // сначала измерить карточку вне потока позиционирования
    const tr = tip.getBoundingClientRect();
    const gap = 14;
    let top;
    if (t.bottom + gap + tr.height < vh - m) top = t.bottom + gap;          // снизу
    else if (t.top - gap - tr.height > m) top = t.top - gap - tr.height;    // сверху
    else top = Math.min(Math.max(m, t.bottom + gap), vh - tr.height - m);   // не влезло — прижать
    let left = t.left + t.width / 2 - tr.width / 2;
    left = Math.min(Math.max(m, left), vw - tr.width - m);
    tip.style.top = `${top}px`;
    tip.style.left = `${left}px`;
}

// Сбросить геометрию подсветки, чтобы не осталось незатемнённого «окна» от прошлого шага.
function centerHighlight() {
    hl.classList.add('centered');
    hl.style.top = '';
    hl.style.left = '';
    hl.style.width = '';
    hl.style.height = '';
}

// Дать анимациям/перерисовке отработать, при необходимости проскроллить цель в зону видимости.
function repositionSoon() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            rafPending = false;
            if (!active) return;
            const st = STEPS[stepIndex];
            if (st.target) {
                const el = document.querySelector(st.target);
                if (el) {
                    const t = el.getBoundingClientRect();
                    const visible = t.top >= 0 && t.bottom <= window.innerHeight && t.height > 0;
                    if (!visible) el.scrollIntoView({ block: 'center', behavior: 'instant' });
                }
            }
            reposition();
        });
    });
}

// Первый визит: показать тур автоматически.
export function maybeStartOnboarding() {
    if (isDone()) return;
    setTimeout(() => startOnboarding(), 700);
}

document.addEventListener('keydown', (e) => {
    if (!active || e.key !== 'Escape') return;
    // На шаге с открытым модальным окном ESC закрывает окно (обработчик в main.js)
    // и переводит тур на следующий шаг, а не бросает тур.
    if (isOnboardingModalOpen()) {
        stepIndex = Math.min(stepIndex + 1, STEPS.length - 1);
        renderStep();
        return;
    }
    stopOnboarding();
});

function isOnboardingModalOpen() {
    const ov = document.getElementById('modalOverlay');
    return ov && !ov.classList.contains('hidden') && STEPS[stepIndex] && STEPS[stepIndex].target === '#modalOverlay .modal';
}
