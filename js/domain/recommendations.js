// Рекомендации «Что могу катать»: недели сезона и подбор доступных серий.
import { store } from '../core/store.js';
import { getNoun, isDateInTrackWeek, isTrackWeekPast } from '../core/utils.js';
import { seriesAvailability, getTrackBase } from './garage.js';
import { classifyTrackType, trackFitForCars } from './trackTypes.js';

// Приводит фильтр к списку значений: пустой список — без ограничения.
function filterList(values, single) {
    if (Array.isArray(values)) return values.filter(v => v && v !== 'all');
    if (typeof single === 'string' && single !== 'all') return [single];
    return [];
}

// Основная дата старта каждой недели сезона (самая частая дата среди серий этой недели).
export function buildRecWeekStarts() {
    const counts = new Map();
    Object.values((store.scheduleData && store.scheduleData.categories) || {}).forEach(list => {
        (list || []).forEach(s => (s.tracks || []).forEach(t => {
            const w = Number(t.week);
            const d = t.date;
            if (!Number.isFinite(w) || !/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return;
            if (!counts.has(w)) counts.set(w, new Map());
            const m = counts.get(w);
            m.set(d, (m.get(d) || 0) + 1);
        }));
    });
    const out = new Map();
    counts.forEach((m, w) => {
        let best = '', bestN = -1;
        Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0])).forEach(([d, n]) => {
            if (n > bestN) { bestN = n; best = d; }
        });
        if (best) out.set(w, best);
    });
    store.recWeekStarts = out;
}

// Неделя сезона, в диапазон которой (старт + 6 дней) попадает выбранная дата.
export function recWeekForDate(iso) {
    if (!store.recWeekStarts.size) buildRecWeekStarts();
    for (const [w, start] of store.recWeekStarts) {
        if (isDateInTrackWeek(iso, { date: start })) return w;
    }
    return null;
}

export function recKey(rec) {
    return `${rec.category}::${rec.seriesIndex}::${rec.trackIndex}`;
}

export function formatRaceLength(len) {
    const raw = String(len || '').trim();
    if (!raw) return '';
    return raw
        .replace(/(\d+)\s*mins?\b/gi, (m, n) => `${n} мин`)
        .replace(/(\d+)\s*laps?\b/gi, (m, n) => `${n} ${getNoun(Number(n), 'круг', 'круга', 'кругов')}`);
}

// Подбирает серии/недели под фильтры и сортирует результат.
export function collectRecommendations(opts = {}) {
    const q = String(opts.query || '').trim().toLowerCase();
    const catFilter = filterList(opts.categories, opts.category);
    const licFilter = filterList(opts.licenses, opts.license);
    const status = opts.status || 'available';
    const setup = opts.setup || 'all';
    const recDate = opts.recDate || null;
    const dateWeek = recDate ? recWeekForDate(recDate) : null;
    const hidePast = !recDate && !!opts.hidePast;
    const categories = (store.scheduleData && store.scheduleData.categories) || {};
    const all = [];

    Object.keys(categories).forEach((category, catIdx) => {
        if (catFilter.length && !catFilter.includes(category)) return;
        const seriesList = categories[category] || [];
        seriesList.forEach((s, seriesIndex) => {
            const a = seriesAvailability(s);
            if (!a.licenseOk) return;
            // Фильтр по тюнингу: Open — свободный, Fixed — единый для всех.
            if (setup === 'open' && s.fixed) return;
            if (setup === 'fixed' && !s.fixed) return;
            const reqLicense = s.license || 'Rookie';
            if (licFilter.length && !licFilter.includes(reqLicense)) return;
            const seriesHay = (s.series + ' ' + s.cars.map(c => c.name).join(' ')).toLowerCase();
            const seriesMatch = !q || seriesHay.includes(q);
            s.tracks.forEach((t, trackIndex) => {
                if (recDate) {
                    // Показываем только неделю, в которую попадает выбранная в календаре дата,
                    // и только если неделя самой серии реально идёт в эту дату
                    // (у двухнедельных серий номер недели не совпадает с календарём сезона).
                    if (dateWeek == null || Number(t.week) !== Number(dateWeek)) return;
                    if (!isDateInTrackWeek(recDate, t)) return;
                } else if (hidePast && isTrackWeekPast(t.date)) return;
                const base = getTrackBase(t);
                const trackOwned = store.ownedTracks.has(base);
                const pairAvailable = a.carOwned && trackOwned;
                const pairPotential = a.carOwned !== trackOwned;
                if (status === 'available' && !pairAvailable) return;
                if (status === 'full' && !a.full) return;
                if (status === 'potential' && !pairPotential) return;
                if (!seriesMatch) {
                    const trackHay = ((t.track || '') + ' ' + base).toLowerCase();
                    if (!q || !trackHay.includes(q)) return;
                }
                // «Лучшая рекомендация»: купленная машина серии раскрывается
                // на характере этой трассы.
                const trackName = t.track || base;
                const ownedCarNames = s.cars
                    .filter(c => store.ownedCars.has(c.name))
                    .map(c => c.name);
                const fitTop = ownedCarNames.length > 0 &&
                    trackFitForCars(ownedCarNames, classifyTrackType(trackName, category)).loved.length > 0;
                all.push({
                    category, catIdx, seriesIndex, trackIndex,
                    week: Number(t.week) || 0, date: t.date || '',
                    track: trackName, base, trackOwned,
                    trackImage: t.image || '', trackLength: t.length || '', trackFree: !!t.free,
                    pairAvailable, pairPotential, fitTop, s, a, reqLicense,
                    fixed: !!s.fixed,
                    multiclass: s.cars.length > 1,
                    seriesFlags: s.flags || [],
                    seriesUrl: s.url || null
                });
            });
        });
    });

    all.sort((x, y) => {
        const wx = Number.isFinite(x.week) ? x.week : 999;
        const wy = Number.isFinite(y.week) ? y.week : 999;
        if (wx !== wy) return wx - wy;
        // внутри недели лучшие под гараж — первыми
        if (x.fitTop !== y.fitTop) return x.fitTop ? -1 : 1;
        if (x.catIdx !== y.catIdx) return x.catIdx - y.catIdx;
        if (x.a.full !== y.a.full) return x.a.full ? -1 : 1;
        if (x.a.carOwned !== y.a.carOwned) return x.a.carOwned ? -1 : 1;
        return x.s.series.localeCompare(y.s.series);
    });
    return all;
}
