// Гараж, лицензии и знание трасс: вычисления и небольшие HTML-фрагменты.
import { store } from '../core/store.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/utils.js';
import {
    CATEGORY_META,
    LICENSE_LABELS,
    LICENSE_SHORT,
    LICENSE_COLORS,
    LICENSE_RANKS,
    LICENSE_DISCIPLINES,
    CATEGORY_DISCIPLINE,
    KNOWLEDGE_LEVELS
} from '../core/config.js';

export function getTrackBase(t) {
    return t.base || String(t.track || '').split(' - ')[0].trim();
}

export function getTrackLevel(name) {
    // Знание трассы: точный ключ (полное имя с конфигурацией, например
    // «Charlotte Motor Speedway - Oval»), при отсутствии — общий уровень базы.
    const v = store.trackKnowledge.get(name);
    if (v) return v;
    const base = String(name || '').split(' - ')[0].trim();
    if (base && base !== name) return store.trackKnowledge.get(base) || 0;
    return 0;
}

export function getLearnedCount() {
    let n = 0;
    store.trackKnowledge.forEach(v => { if (v > 0) n++; });
    return n;
}

export const learnedTracks = {
    has: base => getTrackLevel(base) > 0,
    get size() { return getLearnedCount(); }
};

export function knowledgeChipClass(level) {
    return level >= 4 ? 'kchip-5' : 'kchip-' + level;
}

export function knowledgeChipHtml(base) {
    const lvl = getTrackLevel(base);
    if (!lvl) return '';
    const li = KNOWLEDGE_LEVELS[lvl];
    return `<span class="sess-chip ${knowledgeChipClass(lvl)}" title="Уровень знания трассы: ${esc(li.name)}">${icon(li.icon)} ${esc(li.chip)}</span>`;
}

export function knowledgeControlHtml(base, kind, idx) {
    const lvl = getTrackLevel(base);
    const cur = KNOWLEDGE_LEVELS[lvl];
    const fn = kind === 'global' ? `setTrackLevelByGlobalIndex(${idx},`
        : kind === 'rec' ? `setTrackLevelByRecommendation(${idx},`
        : `setTrackLevelByIndex(${idx},`;
    return `
        <div class="know-control" onclick="event.stopPropagation()" title="Знание трассы — отметьте уровень: знакомлюсь, знаю траекторию, уверенно, мастер">
            <div class="know-scale">
                ${[1, 2, 3, 4].map(n => {
                    const li = KNOWLEDGE_LEVELS[n];
                    return `<button class="know-step k${n}${lvl >= n ? ' on' : ''}${lvl === n ? ' cur' : ''}" title="${esc(li.name)} — нажмите, чтобы отметить${lvl === n ? ' (ещё раз — сбросить)' : ''}" onclick="${fn}${n})"><span class="ks-ico">${icon(li.icon)}</span></button>`;
                }).join('')}
            </div>
            <span class="know-current k${lvl}" title="${lvl ? esc(cur.name) : 'Трасса не изучена'}">${icon(cur.icon)} ${lvl ? esc(cur.chip) : 'Не изучена'}</span>
        </div>`;
}

export function categoryLabel(cat) {
    return (CATEGORY_META[cat] && CATEGORY_META[cat].label) || cat || '';
}

export function categoryBadgesHtml(cats) {
    if (!cats || typeof cats.has !== 'function') return '';
    const order = Object.keys((store.scheduleData && store.scheduleData.categories) || {});
    return order.filter(c => cats.has(c)).map(c => {
        const meta = CATEGORY_META[c] || { icon: 'flag', color: '#71717a', label: c };
        return `<span class="card-badge badge-cat" style="background:${meta.color}1f;color:${meta.color}">${icon(meta.icon || 'flag')} ${esc(meta.label || c)}</span>`;
    }).join('');
}

export function licenseRequiredText(required) {
    return LICENSE_LABELS[required] || required || 'Rookie';
}

export function licenseColor(cls) {
    return LICENSE_COLORS[cls] || '#71717a';
}

export function licenseMarkStyle(cls) {
    const c = licenseColor(cls);
    return `--lic-color:${c};--lic-soft:${c}55;`;
}

export function licenseCompactText() {
    const s = store.licenses;
    return `SC ${LICENSE_SHORT[s.sports_car]} · F ${LICENSE_SHORT[s.formula_car]} · O ${LICENSE_SHORT[s.oval]} · DO ${LICENSE_SHORT[s.dirt_oval]} · DR ${LICENSE_SHORT[s.dirt_road]}`;
}

// Цветные бейджи лицензий (как в виджете «Мой гараж» в шапке).
// compact: короткие коды (SC/F/O/DO/DR), иначе — полное название дисциплины.
export function licenseBadgesHtml({ compact = false } = {}) {
    const s = store.licenses;
    const short = { sports_car: 'SC', formula_car: 'F', oval: 'O', dirt_oval: 'DO', dirt_road: 'DR' };
    return LICENSE_DISCIPLINES.map(d => {
        const lvl = s[d.id];
        const label = compact ? `${short[d.id]} ${LICENSE_SHORT[lvl]}` : `${d.name} ${LICENSE_SHORT[lvl]}`;
        return `<span class="gw-lic" style="--lic:${LICENSE_COLORS[lvl]}" title="${esc(d.name)}: ${esc(licenseRequiredText(lvl))}">${esc(label)}</span>`;
    }).join('');
}

export function getDiscipline(s) {
    return s ? (CATEGORY_DISCIPLINE[s._category] || null) : null;
}

// License eligibility for a series in its category
export function getLicenseInfo(s) {
    if (!s) return { ok: true, discipline: null, required: 'Rookie', user: null, requiredRank: 0, userRank: 99 };
    const discipline = getDiscipline(s);
    const required = s.license || 'Rookie';
    if (!discipline) {
        // UNRANKED category — no licence requirement
        return { ok: true, discipline: null, required, user: null, requiredRank: 0, userRank: 99 };
    }
    const user = store.licenses[discipline] || 'Rookie';
    const requiredRank = LICENSE_RANKS[required] || 0;
    const userRank = LICENSE_RANKS[user] || 0;
    return { ok: userRank >= requiredRank, discipline, required, user, requiredRank, userRank };
}

export function licenseBadgeHtml(li) {
    if (!li.discipline) return '';
    if (!li.ok) return `<span class="card-badge badge-warn">${icon('lock')} Нужна ${esc(licenseRequiredText(li.required))}</span>`;
    if (li.required !== 'Rookie') {
        const c = licenseColor(li.required);
        return `<span class="card-badge badge-lic" style="background:${c}22;color:${c}">${icon('id-card')} ${esc(licenseRequiredText(li.required))} ${icon('check')}</span>`;
    }
    return '';
}

export function seriesAvailability(s) {
    const carOwned = s.cars.some(c => store.ownedCars.has(c.name));
    let ownedWeeks = 0;
    const ownedWeekNumbers = [];
    s.tracks.forEach(t => {
        if (store.ownedTracks.has(getTrackBase(t))) {
            ownedWeeks++;
            ownedWeekNumbers.push(t.week);
        }
    });
    const total = s.tracks.length;
    const li = getLicenseInfo(s);
    return {
        carOwned,
        ownedWeeks,
        total,
        ownedWeekNumbers,
        license: li,
        licenseOk: li.ok,
        availableNow: li.ok && carOwned && ownedWeeks > 0,
        full: li.ok && carOwned && total > 0 && ownedWeeks === total
    };
}
