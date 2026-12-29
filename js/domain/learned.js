// «Мои трассы и изученность»: использование трасс в сезоне, приоритет прокачки,
// фильтрация и сортировка списка.
import { store, state } from '../core/store.js';
import { KNOWLEDGE_LEVELS } from '../core/config.js';
import { todayIso, isTrackWeekPast, isDateInTrackWeek, formatDate, getNoun } from '../core/utils.js';
import { getTrackBase, getLicenseInfo } from './garage.js';
import { classifyTrackType } from './trackTypes.js';
import { getSeriesImage } from './schedule.js';

// Типы трасс, где ошибка стоит дороже всего и новичку сложнее всего.
const HARD_TYPES = new Set(['street', 'tech_road', 'rallycross', 'dirt_oval']);

let usageKey = null;
let usageSig = '';
let usageCache = null;

// Индекс использования трасс в расписании сезона:
// base -> { uses, upcoming, next, thisWeek, total, upcomingCount }.
export function trackUsageIndex() {
    const data = store.scheduleData;
    if (!data || !data.categories) return new Map();
    const sig = store.ownedCars.size + '|' + Object.values(store.licenses).join(',') + '|'
        + [...store.ownedCars].sort().join(',');
    if (usageKey === data && usageSig === sig && usageCache) return usageCache;
    const today = todayIso();
    const map = new Map();
    for (const [category, list] of Object.entries(data.categories)) {
        for (const s of list || []) {
            const li = getLicenseInfo(s);
            const carOwned = s.cars.some(c => store.ownedCars.has(c.name));
            for (const t of s.tracks || []) {
                const base = getTrackBase(t);
                if (!map.has(base)) {
                    map.set(base, { uses: [], upcoming: [], next: null, thisWeek: false, total: 0, upcomingCount: 0 });
                }
                const e = map.get(base);
                const past = isTrackWeekPast(t.date);
                const use = {
                    category,
                    series: s.series,
                    image: getSeriesImage(s),
                    week: t.week,
                    date: t.date,
                    licenseOk: li.ok,
                    carOwned,
                    available: li.ok && carOwned,
                    past
                };
                e.uses.push(use);
                e.total++;
                if (!past) {
                    e.upcoming.push(use);
                    e.upcomingCount++;
                    if (isDateInTrackWeek(today, t)) e.thisWeek = true;
                }
            }
        }
    }
    map.forEach(e => {
        e.upcoming.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        e.next = e.upcoming[0] || null;
    });
    usageKey = data;
    usageSig = sig;
    usageCache = map;
    return map;
}

// Приоритет прокачки трассы: чем выше балл, тем полезнее подтянуть знание сейчас.
export function trackPriority(base, lvl) {
    const owned = store.ownedTracks.has(base);
    const usage = trackUsageIndex().get(base) || null;
    const today = todayIso();
    const planned = store.sessions
        .filter(s => !s.completed && String(s.date || '') >= today && getTrackBase({ track: s.track }) === base)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const typeId = classifyTrackType(base, '');
    const hard = HARD_TYPES.has(typeId);
    const reasons = [];
    let score = 0;

    if (lvl < 4) {
        score += (4 - lvl) * 10;
        if (lvl === 0) reasons.push('не изучена');
    }
    if (usage) {
        if (usage.thisWeek) {
            score += 10;
            reasons.unshift('эта неделя в сезоне');
        } else if (usage.next) {
            score += 4;
            reasons.push(`ближайшая — неделя ${usage.next.week} (${formatDate(usage.next.date)})`);
        }
        const avail = usage.upcoming.filter(x => x.available).length;
        score += Math.min(usage.upcomingCount, 3) * 2 + Math.min(avail, 3) * 3;
    }
    if (planned.length) {
        score += Math.min(planned.length, 2) * 12;
        reasons.unshift(`в плане: ${formatDate(planned[0].date)}`);
    }
    if (hard && lvl <= 2) {
        score += 4;
        reasons.push('сложный тип трассы');
    }
    if (lvl >= 4) score = 0;
    if (!owned) score = Math.min(score, 4);

    return {
        score,
        owned,
        usage,
        planned,
        hard,
        typeId,
        reasons,
        focus: owned && lvl < 4 && score > 0
    };
}

// Короткая строка «где трасса встречается в сезоне».
export function trackUsageText(usage) {
    if (!usage || !usage.total) return 'В расписании сезона не встречается';
    const parts = [`${usage.total} ${getNoun(usage.total, 'серия', 'серии', 'серий')} в сезоне`];
    if (usage.thisWeek) parts.push('эта неделя');
    else if (usage.next) parts.push(`ближайшая — неделя ${usage.next.week} (${formatDate(usage.next.date)})`);
    return parts.join(' • ');
}

// Причина, по которой трассу стоит прокачать.
export function focusReasonText(pr) {
    if (!pr || !pr.reasons || !pr.reasons.length) return 'Низкий уровень знания';
    const s = pr.reasons.join(' • ');
    return s.charAt(0).toUpperCase() + s.slice(1);
}

// Подсказка, какой уровень знания следующий.
export function nextStepText(lvl) {
    if (lvl >= 4) return 'Максимальный уровень';
    const next = KNOWLEDGE_LEVELS[lvl + 1];
    return `Следующий шаг: ${next ? next.chip : 'Мастер'}`;
}

// Счётчики для чипов фильтра (с учётом области, поиска и категорий, но без фильтра знания).
export function learnedCounts() {
    const f = state.learnedFilters || {};
    const q = String(state.search || '').trim().toLowerCase();
    const scope = f.scope === 'all' ? 'all' : 'owned';
    const cats = Array.isArray(f.categories) ? f.categories : [];
    const counts = { all: 0, unlearned: 0, 1: 0, 2: 0, 3: 0, 4: 0, focus: 0 };
    store.allTracksList.forEach(t => {
        const owned = store.ownedTracks.has(t.base);
        if (scope === 'owned' && !owned) return;
        if (q && !t.base.toLowerCase().includes(q)) return;
        if (cats.length && !cats.some(c => t.cats && t.cats.has(c))) return;
        const lvl = store.trackKnowledge.get(t.base) || 0;
        counts.all++;
        if (lvl === 0) counts.unlearned++;
        else counts[lvl]++;
        if (owned && lvl < 4 && trackPriority(t.base, lvl).focus) counts.focus++;
    });
    return counts;
}

// Отфильтрованный и отсортированный список трасс для модалки.
export function learnedTracksView() {
    const f = state.learnedFilters || {};
    const q = String(state.search || '').trim().toLowerCase();
    const scope = f.scope === 'all' ? 'all' : 'owned';
    const knowledge = f.knowledge || 'all';
    const sort = f.sort || 'priority';
    const cats = Array.isArray(f.categories) ? f.categories : [];
    const rows = [];
    store.allTracksList.forEach((t, idx) => {
        const owned = store.ownedTracks.has(t.base);
        if (scope === 'owned' && !owned) return;
        if (q && !t.base.toLowerCase().includes(q)) return;
        if (cats.length && !cats.some(c => t.cats && t.cats.has(c))) return;
        const lvl = store.trackKnowledge.get(t.base) || 0;
        const pr = trackPriority(t.base, lvl);
        if (knowledge === 'focus' && !pr.focus) return;
        if (knowledge === 'unlearned' && lvl !== 0) return;
        if (knowledge !== 'all' && knowledge !== 'focus' && knowledge !== 'unlearned'
            && String(lvl) !== String(knowledge)) return;
        rows.push({ t, idx, lvl, owned, pr });
    });
    const byName = (a, b) => a.t.base.localeCompare(b.t.base);
    const cmp = {
        priority: (a, b) => (b.pr.score - a.pr.score) || (a.lvl - b.lvl) || byName(a, b),
        weak: (a, b) => (a.lvl - b.lvl) || (b.pr.score - a.pr.score) || byName(a, b),
        strong: (a, b) => (b.lvl - a.lvl) || (b.pr.score - a.pr.score) || byName(a, b),
        name: byName
    }[sort] || ((a, b) => (b.pr.score - a.pr.score) || byName(a, b));
    return rows.sort(cmp);
}

// Топ трасс «что стоит прокачать» среди купленных.
export function learnedFocusList(limit = 3) {
    const rows = [];
    store.allTracksList.forEach((t, idx) => {
        if (!store.ownedTracks.has(t.base)) return;
        const lvl = store.trackKnowledge.get(t.base) || 0;
        if (lvl >= 4) return;
        const pr = trackPriority(t.base, lvl);
        if (pr.focus) rows.push({ t, idx, lvl, pr });
    });
    rows.sort((a, b) => (b.pr.score - a.pr.score) || (a.lvl - b.lvl) || a.t.base.localeCompare(b.t.base));
    return { total: rows.length, items: rows.slice(0, limit) };
}

// Распределение трасс гаража по уровням знания (0..4).
export function learnedDistribution() {
    const counts = [0, 0, 0, 0, 0];
    store.ownedTracks.forEach(base => {
        const lvl = store.trackKnowledge.get(base) || 0;
        counts[Math.max(0, Math.min(4, lvl))]++;
    });
    return { counts, total: counts.reduce((a, b) => a + b, 0) };
}

// Серии сезона, в которых встречается трасса (для блока «Подробности» в карточке).
// Сначала актуальные и ближайшие, затем прошедшие.
export function trackSeriesDetails(base) {
    const usage = trackUsageIndex().get(base);
    if (!usage || !usage.uses.length) return [];
    const today = todayIso();
    return usage.uses
        .map(u => ({
            ...u,
            thisWeek: !u.past && isDateInTrackWeek(today, { date: u.date })
        }))
        .sort((a, b) => {
            if (a.past !== b.past) return a.past ? 1 : -1;
            return String(a.date).localeCompare(String(b.date))
                || String(a.series).localeCompare(String(b.series));
        });
}
