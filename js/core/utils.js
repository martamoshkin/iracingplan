// Общие чистые помощники: экранирование, даты, склонения, длительность.
import { MONTH_SHORT, MONTH_GEN, WEEKDAY_SHORT, WEEKDAY_FULL } from './config.js';

export function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function imgTag(src, fallback, cls) {
    const safeSrc = src || fallback;
    return `<img class="${cls}" src="${safeSrc}" loading="lazy" data-fallback="${fallback}" alt="">`;
}

export function getNoun(number, one, two, five) {
    let n = Math.abs(number);
    n %= 100;
    if (n >= 5 && n <= 20) return five;
    n %= 10;
    if (n === 1) return one;
    if (n >= 2 && n <= 4) return two;
    return five;
}

export function pad2(n) { return String(n).padStart(2, '0'); }

export function isoLocal(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseIsoLocal(iso) {
    const p = String(iso || '').split('-').map(Number);
    if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return new Date(NaN);
    return new Date(p[0], p[1] - 1, p[2]);
}

export function todayIso() { return isoLocal(new Date()); }

export function isIsoDate(value) {
    const iso = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    const d = parseIsoLocal(iso);
    return !isNaN(d.getTime()) && isoLocal(d) === iso;
}

export function isTimeHHMM(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
}

export function formatDate(iso) {
    try {
        return new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    } catch (e) { return iso; }
}

// Диапазон недели сезона: «15–21 дек» или «29 дек – 4 янв»
export function formatWeekRange(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return '';
    const e = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
    const sm = MONTH_SHORT[d.getMonth()], em = MONTH_SHORT[e.getMonth()];
    if (d.getMonth() === e.getMonth()) return `${d.getDate()}–${e.getDate()} ${sm}`;
    return `${d.getDate()} ${sm} – ${e.getDate()} ${em}`;
}

export function isDateInTrackWeek(iso, track) {
    if (!iso || !track || !track.date) return false;
    const a = parseIsoLocal(iso), b = parseIsoLocal(track.date);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return false;
    const diff = Math.round((a - b) / 86400000);
    return diff >= 0 && diff <= 6;
}

export function isTrackWeekPast(iso) {
    const start = parseIsoLocal(iso);
    if (isNaN(start.getTime())) return false;
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return todayIso() > isoLocal(end);
}

export function formatRecDate(iso, compact) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return '';
    return compact
        ? `${d.getDate()} ${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}, ${WEEKDAY_SHORT[d.getDay()].toLowerCase()}`
        : `${d.getDate()} ${MONTH_GEN[d.getMonth()]} ${d.getFullYear()}, ${WEEKDAY_FULL[d.getDay()]}`;
}

export function addMinutes(hhmm, minutes) {
    const parts = String(hhmm || '').split(':').map(Number);
    const h = parts[0], m = parts[1];
    if (isNaN(h) || isNaN(m)) return '';
    const total = ((h * 60 + m + Number(minutes || 60)) % 1440 + 1440) % 1440;
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export function getSessionDateParts(iso) {
    const d = parseIsoLocal(iso);
    if (isNaN(d.getTime())) return { day: '?', mon: '—', wd: '' };
    return { day: String(d.getDate()), mon: MONTH_SHORT[d.getMonth()], wd: WEEKDAY_SHORT[d.getDay()] };
}

export function localUtcOffsetLabel(date) {
    const off = -date.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const a = Math.abs(off);
    const hh = Math.floor(a / 60), mm = a % 60;
    return `UTC${sign}${hh}${mm ? ':' + pad2(mm) : ''}`;
}

export function formatDuration(minutes) {
    const m = Number(minutes) || 60;
    if (m < 60) return `${m} мин`;
    const h = m / 60;
    const str = Number.isInteger(h) ? String(h) : String(Math.round(h * 10) / 10).replace('.', ',');
    return `${str} ${getNoun(Math.round(h * 10) / 10, 'час', 'часа', 'часов')}`;
}
