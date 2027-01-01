// Хелперы дат календаря: границы недель и подписи диапазонов.
import { parseIsoLocal } from '../../core/utils.js';
import { MONTH_GEN } from '../../core/config.js';

// Понедельник недели, содержащей указанную ISO-дату (сетка месячного вида).
export function mondayOf(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return d;
}

// iRacing-неделя: со вторника по понедельник включительно
// (этапы сезона стартуют во вторник; вт = 0, ..., пн = 6).
export function iracingWeekStart(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - (d.getDay() + 5) % 7);
    return d;
}

// Подпись недели с типографическим выделением чисел, месяцев и года.
export function formatWeekLabelHtml(weekStart) {
    const weekEnd = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 6);
    const day = d => `<b class="cal-range-day">${d.getDate()}</b>`;
    const mon = d => `<span class="cal-range-mon">${MONTH_GEN[d.getMonth()]}</span>`;
    return `${day(weekStart)} ${mon(weekStart)}<span class="cal-range-sep">–</span>` +
        `${day(weekEnd)} ${mon(weekEnd)}<span class="cal-range-year">${weekEnd.getFullYear()}</span>`;
}
