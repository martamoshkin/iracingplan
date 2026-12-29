// Красивые тултипы: глобальный обработчик title-атрибутов вместо системных подсказок.
// Нативный title временно снимается с элемента, чтобы не было двойного тултипа.
const el = document.createElement('div');
el.id = 'tooltip';
el.setAttribute('role', 'tooltip');
document.body ? init() : document.addEventListener('DOMContentLoaded', init);

let current = null;   // элемент, под которым показан тултип
let savedTitle = null;
let showTimer = null;

function init() {
    document.body.appendChild(el);

    document.addEventListener('mouseover', (e) => {
        const target = e.target.closest && e.target.closest('[title]');
        if (!target || target === current) return;
        hide(true);
        current = target;
        savedTitle = target.getAttribute('title');
        if (!savedTitle) { current = null; return; }
        target.removeAttribute('title');
        showTimer = setTimeout(() => show(target), 350);
    });

    document.addEventListener('mouseout', (e) => {
        if (!current) return;
        const related = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[title]');
        if (related === current) return; // переход по внутренним элементам той же цели
        hide();
    });

    document.addEventListener('mousedown', () => hide(), true);
    window.addEventListener('scroll', () => hide(), true);
    window.addEventListener('blur', () => hide());
}

function show(target) {
    el.textContent = savedTitle;
    // цель могла исчезнуть из DOM за время задержки
    if (!target.isConnected) { hide(true); return; }
    const r = target.getBoundingClientRect();
    el.classList.add('show');
    const tw = el.offsetWidth, th = el.offsetHeight, m = 8, gap = 8;
    let top = r.bottom + gap;
    if (top + th > window.innerHeight - m && r.top - gap - th > m) top = r.top - gap - th;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.min(Math.max(m, left), window.innerWidth - tw - m);
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
}

function hide(instant) {
    clearTimeout(showTimer);
    showTimer = null;
    if (current && savedTitle != null && !current.hasAttribute('title')) {
        current.setAttribute('title', savedTitle); // вернуть нативный title
    }
    current = null;
    savedTitle = null;
    if (instant) { el.classList.remove('show'); return; }
    el.classList.remove('show');
}
