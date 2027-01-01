// Кастомный тёмный календарь для поля «Дата» в сайдбаре (вместо системного пикера).
// Сам <input type="date"> остаётся источником значения: все изменения идут через
// dateInput.value + событие change, поэтому остальной код приложения не меняется.
import { store, state } from '../core/store.js';
import { MONTH_NOM, MONTH_GEN, WEEKDAY_SHORT } from '../core/config.js';
import { todayIso, isoLocal, isIsoDate, isDateInTrackWeek, isTrackWeekClosed, isDayPast, formatWeekRange, esc } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { dateInput } from '../core/dom.js';
import { getCurrentTrack } from '../domain/schedule.js';
import { applySelectedDate } from './calendar/index.js';

const wrap = document.getElementById('dateWrap');
const picker = document.getElementById('datePicker');
let cursor = null; // { year, month } — отображаемый месяц
let restrictDays = true; // ограничения недели этапа только для сайдбара; из календаря доступны все дни

// Кастомный календарь берёт поле на себя только если разметка попапа на месте.
// Иначе поле остаётся нативным (например, при закэшированном старом JS).
if (wrap && picker) {
    dateInput.readOnly = true;
}

/* Человекочитаемая дата поверх нативного поля (нативный текст скрыт через color: transparent) */
const readable = document.getElementById('dateReadable');
export function updateDateReadable() {
    if (!readable) return;
    const v = dateInput.value;
    if (!isIsoDate(v)) {
        readable.textContent = 'Выберите дату';
        readable.classList.add('empty');
        return;
    }
    readable.classList.remove('empty');
    const [y, m, d] = v.split('-').map(Number);
    if (document.body.classList.contains('sb-compact')) {
        readable.textContent = `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
        return;
    }
    const wd = WEEKDAY_SHORT[new Date(y, m - 1, d).getDay()];
    readable.textContent = `${d} ${MONTH_GEN[m - 1]} ${y} · ${wd.toLowerCase()}`;
}
// Ловим все присвоения dateInput.value из любого места приложения
{
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && readable) {
        Object.defineProperty(dateInput, 'value', {
            get() { return desc.get.call(this); },
            set(v) { desc.set.call(this, v); updateDateReadable(); }
        });
    }
    dateInput.addEventListener('change', updateDateReadable);
    updateDateReadable();
}

function cursorFromDate() {
    const v = dateInput.value;
    if (isIsoDate(v)) {
        const p = v.split('-').map(Number);
        return { year: p[0], month: p[1] - 1 };
    }
    const n = new Date();
    return { year: n.getFullYear(), month: n.getMonth() };
}

// Почему день нельзя выбрать: прошло, вне недели этапа или неделя закрыта.
// Пустая строка — день доступен.
function dayBlocked(iso) {
    if (isDayPast(iso)) return 'Дата уже прошла';
    if (state.sessionKind !== 'series') return '';
    const track = getCurrentTrack();
    if (!track || !isIsoDate(track.date)) return '';
    if (!isDateInTrackWeek(iso, track)) {
        return `Этап «${track.track}» доступен только ${formatWeekRange(track.date)}`;
    }
    if (isTrackWeekClosed(iso)) return 'Эта неделя этапа уже прошла';
    return '';
}

function renderDatePicker() {
    if (!cursor) return;
    const { year, month } = cursor;
    const selected = dateInput.value;
    const today = todayIso();

    // Дни с заездами — точка-маркер под числом.
    const byDate = new Set(store.sessions.map(x => x.date));

    // Дни недели выбранного этапа, доступные для добавления заезда.
    const track = getCurrentTrack();
    const availTrack = (track && isIsoDate(track.date)) ? track : null;

    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7; // неделя с понедельника
    const start = new Date(year, month, 1 - offset);
    const weeks = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7);

    let days = '';
    for (let i = 0; i < weeks * 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoLocal(d);
        const wd = d.getDay();
        const inWeek = !!availTrack && isDateInTrackWeek(iso, availTrack);
        const blockedReason = restrictDays ? dayBlocked(iso) : '';
        const locked = !!blockedReason;
        const cls = ['dp-day',
            d.getMonth() !== month ? 'other' : '',
            (wd === 0 || wd === 6) ? 'weekend' : '',
            iso === today ? 'today' : '',
            iso === selected ? 'selected' : '',
            (inWeek && !locked) ? 'can-add' : '',
            locked ? 'locked' : '',
            byDate.has(iso) ? 'has-session' : ''].filter(Boolean).join(' ');
        days += `<button type="button" class="${cls}" data-iso="${iso}" ${locked ? `disabled title="${esc(blockedReason)}"` : `onclick="dpSelect('${iso}')"`}>${d.getDate()}</button>`;
    }

    picker.innerHTML = `
        <div class="dp-head">
            <span class="dp-month">${MONTH_NOM[month]} ${year}</span>
            <span class="dp-nav">
                <button type="button" class="dp-nav-btn" title="Предыдущий месяц" onclick="dpShift(-1)">${icon('chevron-left')}</button>
                <button type="button" class="dp-nav-btn dp-now" title="Текущий месяц" onclick="dpTodayMonth()">${icon('circle-dot')}</button>
                <button type="button" class="dp-nav-btn" title="Следующий месяц" onclick="dpShift(1)">${icon('chevron-right')}</button>
            </span>
        </div>
        <div class="dp-weekdays">${WEEKDAY_SHORT.slice(1).concat(WEEKDAY_SHORT[0]).map(w => `<span>${esc(w)}</span>`).join('')}</div>
        <div class="dp-grid">${days}</div>
        <div class="dp-foot">
            <span class="dp-legend"><i class="dp-dot"></i> есть заезд</span>
            <button type="button" class="dp-legend-btn" ${restrictDays && dayBlocked(today) ? `disabled title="${esc(dayBlocked(today))}"` : ''} onclick="dpSelect('${today}')">Сегодня</button>
        </div>`;
}

// Пикер живёт в body: поле даты может быть внутри скрытой панели формы
// (например, в компактном сайдбаре), и тогда пикер из чипа календаря не виден.
function mountPicker() {
    if (picker.parentElement !== document.body) document.body.appendChild(picker);
}

function positionPicker(anchorRect, width) {
    const w = width || 290;
    let left = Math.max(8, Math.min(anchorRect.left, window.innerWidth - w - 8));
    let top = anchorRect.bottom + 8;
    picker.classList.add('fixed');
    picker.style.width = w + 'px';
    picker.style.left = left + 'px';
    picker.style.top = top + 'px';
    picker.hidden = false;
    // Если снизу не помещается — открываем над якорем.
    const h = picker.offsetHeight;
    if (h && top + h > window.innerHeight - 8) {
        picker.style.top = Math.max(8, anchorRect.top - h - 8) + 'px';
    }
}

export function openDatePicker() {
    if (!wrap || !picker) return;
    restrictDays = true;
    chipAnchor = null;
    cursor = cursorFromDate();
    // Если выбранная дата не подходит к комбинации серия+трасса (вне недели этапа,
    // прошлая или закрытая неделя) — пикер открывается на месяце недели этапа,
    // а дата подменяется на старт недели.
    if (state.sessionKind === 'series') {
        const track = getCurrentTrack();
        if (track && isIsoDate(track.date) && dayBlocked(dateInput.value)) {
            // Не подменяем выбранную дату молча: просто открываем месяц недели этапа,
            // чтобы можно было выбрать подходящий день вручную.
            const p = track.date.split('-').map(Number);
            cursor = { year: p[0], month: p[1] - 1 };
        }
    }
    renderDatePicker();
    mountPicker();
    const r = dateInput.getBoundingClientRect();
    // В компактном сайдбаре попап шире полоски: фиксированная ширина 290px.
    const w = document.body.classList.contains('sb-compact') ? 290 : Math.max(220, r.width);
    positionPicker(r, w);
    wrap.classList.add('open');
}

let chipAnchor = null;

// Открыть пикер у чипа выбранной даты в шапке календаря.
export function openDatePickerForChip(chipEl) {
    if (!wrap || !picker || !chipEl) return;
    restrictDays = false;
    chipAnchor = chipEl;
    const sel = store.calendarSelected;
    if (sel && isIsoDate(sel)) {
        const p = sel.split('-').map(Number);
        cursor = { year: p[0], month: p[1] - 1 };
    } else {
        cursor = cursorFromDate();
    }
    renderDatePicker();
    mountPicker();
    positionPicker(chipEl.getBoundingClientRect(), 290);
    wrap.classList.add('open');
}
window.dpOpenForChip = openDatePickerForChip;

export function closeDatePicker() {
    if (!wrap || !picker) return;
    picker.hidden = true;
    wrap.classList.remove('open');
}

export function dpToggle() {
    if (picker.hidden) openDatePicker(); else closeDatePicker();
}

window.dpToggle = dpToggle;
window.dpShift = (delta) => {
    if (!cursor) return;
    const d = new Date(cursor.year, cursor.month + delta, 1);
    cursor = { year: d.getFullYear(), month: d.getMonth() };
    renderDatePicker();
};
window.dpTodayMonth = () => {
    const n = new Date();
    cursor = { year: n.getFullYear(), month: n.getMonth() };
    renderDatePicker();
};
window.dpSelect = (iso) => {
    if (restrictDays && dayBlocked(iso)) return; // страховка: прямой вызов с недоступной датой
    applySelectedDate(iso);
    cursor = cursorFromDate();
    renderDatePicker();
    closeDatePicker();
};

// Клик по полю открывает календарь, клик мимо — закрывает.
dateInput.addEventListener('click', dpToggle);
dateInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dpToggle(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); openDatePicker(); }
});
document.addEventListener('click', (e) => {
    // e.target.isConnected: клик по кнопке пикера перерисовывает его содержимое,
    // кнопка удаляется из DOM и без этой проверки клик считается «мимо».
    if (!picker.hidden && e.target.isConnected && !wrap.contains(e.target) && !picker.contains(e.target) && !(chipAnchor && chipAnchor.contains(e.target))) closeDatePicker();
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !picker.hidden) closeDatePicker();
});
// Прокрутка сайдбара в компактном режиме уводит поле от фиксированного попапа — закрываем.
const sbEl = wrap && wrap.closest('.sidebar');
if (sbEl) sbEl.addEventListener('scroll', closeDatePicker, { passive: true });
window.addEventListener('resize', closeDatePicker);
