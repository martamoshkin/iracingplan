// Список карточек запланированных сессий.
import { store, state } from '../core/store.js';
import { CATEGORY_META, PLACEHOLDER_CAR, PLACEHOLDER_TRACK, goalTypeMeta, sessionGoalText } from '../core/config.js';
import { esc, imgTag, getNoun, formatDate, getSessionDateParts, formatWeekRange, isDayPast, todayIso, parseIsoLocal, isoLocal } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { sessionList } from '../core/dom.js';
import { knowledgeChipHtml, getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { getSessionVisuals, findSeriesForSession, getSeriesTimeslots, describeTimeslots, generateSlotsForDate } from '../domain/schedule.js';
import { TRACK_TYPES, classifyTrackType, trackFitForCars } from '../domain/trackTypes.js';
import { fitBadgesHtml } from './recommendations.js';
import { parseRaceLength, parseLapTime, fmtRaceTime, fuelPlan, tirePlan, isSprintRace, TIRE_CHANGE_LOSS } from '../domain/raceStrategy.js';
import { carTankLiters } from '../domain/carSpecs.js';
import { renderCalendar } from './calendar.js';
import { saveSessions, loadTankMemory, saveTankMemory, loadStartFuelMemory, saveStartFuelMemory, loadStrategyMemory, saveStrategyMemory, loadTankLimitMemory, saveTankLimitMemory, loadLenMemory, saveLenMemory } from '../services/storage.js';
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
// Перерисовка с сохранением прокрутки — иначе страница откатывается вверх.
export function planShowMore() {
    planVisibleCount += PLAN_PAGE_SIZE;
    rerenderPreservingView();
}

// Показать подробности сессии из календаря: раскрыть карточку в плане и прокрутить к ней.
// Перерисовка без анимации появления — иначе карточка (с раскрытыми подробностями)
// после скролла секунду невидима, пока играет её entry-анимация.
export function revealSessionDetails(id) {
    expandedSessionId = Number(id);
    ensureSessionVisible(id);
    suppressAnim = true;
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
let slotPicks = null; // Set выбранных времён в меню таймслота (мультивыбор)

// ── Стратегия заезда: топливо и шины ─────────────────────────────
let strategyOpenId = null; // id сессии с раскрытым блоком стратегии
let strategyTireForm = 'simple'; // форма шин: 'simple' — пресеты словами, 'exact' — точные значения
const strategyLenEditIds = new Set(); // id сессий с раскрытым редактором дистанции
const strategyExtraOpenIds = new Set(); // id сессий с раскрытыми «Ещё настройками»
const STRATEGY_DEFAULTS = { lapTime: '', fpl: '', tank: 110, reserve: 1, wear: 0.8, minGrip: 80, mode: 'balanced', pitLoss: 25, refuelRate: 2.5, pitTires: 'together', tankPct: 100 };

// Глобальная память: баки машин (правки поля «Бак») и стартовое топливо Fixed серий.
let tankMemory = loadTankMemory();
let startFuelMemory = loadStartFuelMemory();
// Память темпа/расхода/бака по паре «машина + трасса» и BoP-лимит бака по сериям.
let strategyMemory = loadStrategyMemory();
let tankLimitMemory = loadTankLimitMemory();
// Память дистанции по серии и трассе: правка пользователя перекрывает календарь.
let lenMemory = loadLenMemory();

// Fixed-серия расписания (стартовое топливо задаётся серией).
function isFixedSeries(session) {
    if (!session || session.kind === 'training') return false;
    const s = findSeriesForSession(session);
    return !!(s && s.fixed);
}

// Ключ памяти стартового топлива: 'категория::серия' (только заезды серии).
function startFuelKey(session) {
    if (!session || session.kind === 'training' || !session.series) return null;
    return `${session.category || ''}::${session.series}`;
}

// Ключ памяти дистанции: 'категория::серия::трасса' (только заезды серии).
function lenKey(session) {
    if (!session || session.kind === 'training' || !session.series || !session.track) return null;
    return `${session.category || ''}::${session.series}::${session.track}`;
}

// Запомненная дистанция для пары «серия + трасса».
function rememberedLen(session) {
    const key = lenKey(session);
    const m = key ? lenMemory[key] : null;
    if (!m) return null;
    if (m.unit === 'time' && Number(m.minutes) > 0) return { kind: 'time', minutes: Number(m.minutes) };
    if (Number(m.laps) > 0) return { kind: 'laps', laps: Number(m.laps) };
    return null;
}

// Откуда взята текущая дистанция: правка поля, память или календарь.
function lenSource(session) {
    const st = session.strategy || {};
    if ((st.unit === 'time' && Number(st.minutes) > 0) || (st.unit === 'laps' && Number(st.laps) > 0)) return 'edited';
    return rememberedLen(session) ? 'remembered' : 'calendar';
}

// Текст дистанции для компактной строки и чеклиста.
function fmtLen(len) {
    if (!len) return '';
    if (len.kind === 'time') return `${len.minutes} мин`;
    if (len.kind === 'laps') return `${len.laps} ${getNoun(len.laps, 'круг', 'круга', 'кругов')}`;
    if (len.kind === 'heat') {
        const total = len.heats.reduce((a, h) => a + h.laps, 0);
        return `${len.heats.map(h => `${h.name}:${h.laps}`).join(' · ')} (${total} ${getNoun(total, 'круг', 'круга', 'кругов')})`;
    }
    return '';
}

// Темп круга: раскладываем секунды на «минуты : секунды.доли» для двух полей ввода.
function fmtLapSec(sec) {
    const rounded = Math.round(sec * 1000) / 1000;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '');
}
function lapTimeParts(str) {
    const t = parseLapTime(str);
    if (!isFinite(t) || t < 0) return { min: '', sec: '' };
    const m = Math.floor(t / 60);
    return { min: String(m), sec: fmtLapSec(t - m * 60) };
}
// Собираем части обратно в каноничный формат «M:SS.mmm».
// Секунды 60+ нормализуются: 0 и 83.456 → 1:23.456.
function makeLapTime(minRaw, secRaw) {
    const minTxt = String(minRaw ?? '').trim();
    const secTxt = String(secRaw ?? '').trim().replace(',', '.');
    if (!minTxt && !secTxt) return '';
    const m = minTxt === '' ? 0 : Number(minTxt);
    const s = secTxt === '' ? 0 : Number(secTxt);
    if (!isFinite(m) || !isFinite(s) || m < 0 || s < 0) return '';
    const total = Math.round((m * 60 + s) * 1000) / 1000;
    if (!(total > 0)) return '';
    const mm = Math.floor(total / 60);
    const ss = total - mm * 60;
    return `${mm}:${ss.toFixed(3).padStart(6, '0')}`;
}
function cleanLapPart(part, value) {
    const s = String(value ?? '').replace(',', '.');
    if (part === 'min') return s.replace(/\D/g, '').slice(0, 2);
    let out = s.replace(/[^\d.]/g, '');
    const dot = out.indexOf('.');
    if (dot >= 0) out = out.slice(0, dot + 1) + out.slice(dot + 1).replace(/\./g, '');
    return out.slice(0, 6);
}

// Дистанция из правок пользователя, иначе — из памяти серии/трассы, иначе — из календаря.
function strategyLen(session, trackLenStr) {
    const st = session.strategy || {};
    if (st.unit === 'time') {
        const m = Number(st.minutes);
        if (m > 0) return { kind: 'time', minutes: m };
    }
    if (st.unit === 'laps') {
        const l = Number(st.laps);
        if (l > 0) return { kind: 'laps', laps: l };
    }
    const rem = rememberedLen(session);
    if (rem) return rem;
    return parseRaceLength(trackLenStr);
}

// Настройки стратегии сессии: сохранённые + дефолты из длины заезда и бака машины.
// Бак: правка пользователя → память «машина+трасса» → глобальная память машины → таблица → 110 л.
// Темп/расход: правка → память «машина+трасса». Старт/лимит бака: правка → память серии.
// Стартовое топливо учитывается только для Fixed-серий, у Open старт — полный бак.
function strategyOf(session, trackLenStr, fallbackTank) {
    const st = { ...STRATEGY_DEFAULTS, ...(session.strategy || {}) };
    const len = parseRaceLength(trackLenStr);
    const rem = rememberedLen(session);
    if (!st.unit) {
        if (rem) st.unit = rem.kind === 'time' ? 'time' : 'laps';
        else st.unit = len ? (len.kind === 'time' ? 'time' : len.kind === 'heat' ? 'heat' : 'laps') : 'laps';
    }
    if (st.laps == null) {
        if (rem && rem.kind === 'laps') st.laps = rem.laps;
        if (len && len.kind === 'laps') st.laps = len.laps;
        if (len && len.kind === 'heat') st.laps = len.heats.reduce((a, h) => a + h.laps, 0);
    }
    if (st.minutes == null) {
        if (rem && rem.kind === 'time') st.minutes = rem.minutes;
        if (len && len.kind === 'time') st.minutes = len.minutes;
    }
    // Память по паре «машина + трасса».
    const pairKey = session.car && session.track ? `${session.car}::${session.track}` : null;
    const pair = pairKey ? strategyMemory[pairKey] : null;
    if ((!st.lapTime || st.lapTime === '') && pair && pair.lapTime) st.lapTime = pair.lapTime;
    if (!(Number(st.fpl) > 0) && pair && Number(pair.fpl) > 0) st.fpl = pair.fpl;
    if (session.strategy && session.strategy.tank != null && session.strategy.tank !== '') {
        st.tank = Number(session.strategy.tank);
    } else if (pair && Number(pair.tank) > 0) {
        st.tank = Number(pair.tank);
    } else if (fallbackTank != null) {
        st.tank = fallbackTank;
    }
    const sfKey = startFuelKey(session);
    const fixed = isFixedSeries(session);
    if (fixed) {
        if (session.strategy && session.strategy.startFuel != null && session.strategy.startFuel !== '') {
            st.startFuel = Number(session.strategy.startFuel);
        } else if (sfKey != null && startFuelMemory[sfKey] != null) {
            st.startFuel = startFuelMemory[sfKey];
        }
    } else {
        // Open-заезды стартуют с полным баком: старое/скопированное значение не применяем.
        st.startFuel = '';
    }
    // BoP-лимит бака серии: правка → память серии.
    if (session.strategy && session.strategy.tankPct != null && session.strategy.tankPct !== '') {
        st.tankPct = Number(session.strategy.tankPct);
    } else if (sfKey != null && tankLimitMemory[sfKey] != null) {
        st.tankPct = tankLimitMemory[sfKey];
    }
    return st;
}

// Стартовый бак: глобально запомненное значение этой машины,
// иначе таблица характеристик, иначе 110 л.
function strategyFallbackTank(session) {
    if (session.car && tankMemory[session.car] != null) return Number(tankMemory[session.car]);
    return carTankLiters(session.car);
}

// Пустое состояние правой колонки: чеклист обязательных полей + призрак будущего плана.
function strategyEmptyHtml(session, st, len, trackLenStr) {
    const id = Number(session.id);
    const lapRaw = String(st.lapTime ?? '').trim();
    const lapVal = parseLapTime(st.lapTime);
    const lapOk = isFinite(lapVal) && lapVal > 0;
    const fplOk = Number(st.fpl) > 0;
    const distOk = !!len;
    const src = lenSource(session);
    const distField = st.unit === 'time' ? 'minutes' : 'laps';
    const srcTxt = src === 'calendar' ? 'из календаря' : 'изменено';
    const chk = (ok, field, name, val) => `
        <button type="button" class="strat-chk${ok ? ' ok' : ' need'}" onclick="focusStrategyField(${id}, '${field}', event)" title="${ok ? 'Перейти к полю' : 'Заполнить поле'}">
            <span class="chk-ico">${icon(ok ? 'circle-check' : 'circle')}</span>
            <span class="chk-name">${name}</span>
            <span class="chk-val">${val}</span>
        </button>`;
    const distVal = distOk ? `${esc(fmtLen(len))} · ${srcTxt}` : 'не задана';
    const lapValTxt = lapOk ? esc(lapRaw) : (lapRaw ? 'неверный формат' : 'нужно заполнить');
    const fplVal = fplOk ? `${esc(String(st.fpl))} л/кр` : 'нужно заполнить';
    const factGhost = '<span><i class="lbl"></i><i class="val"></i></span>'.repeat(5);
    return `
        <div class="strat-empty">
            <div class="strat-empty-head">
                <div class="strat-empty-title">${icon('sparkles')} План появится здесь</div>
                <div class="strat-empty-sub">Заполните недостающие поля — рассчитаем питы, топливо и шины.</div>
            </div>
            <div class="strat-check">
                ${chk(distOk, distField, 'Дистанция', distVal)}
                ${chk(lapOk, 'lapTime', 'Темп круга', lapValTxt)}
                ${chk(fplOk, 'fpl', 'Расход', fplVal)}
            </div>
            <div class="strat-empty-preview" aria-hidden="true">
                <div class="sep-hero"><i></i><i></i><i></i></div>
                <div class="sep-facts">${factGhost}</div>
                <div class="sep-track"></div>
                <div class="sep-rows"><span></span><span></span></div>
            </div>
            <div class="strat-empty-help">${icon('info')}<span>Темп — лучший круг в гонном темпе. Расход — из HUD/MFD после 3–5 чистых кругов.</span></div>
        </div>`;
}

// Спринт: полноценный план без заправки и смены шин — не зависит от темпа и расхода.
function sprintPlanHtml(len) {
    const facts = [
        ['Дистанция', fmtLen(len)],
        ['Стопы', '0'],
        ['Топливо', 'полный бак'],
        ['Шины', 'на всю дистанцию'],
    ];
    return `
        <div class="strat-hero">Без пит-стопа</div>
        <div class="strat-window-cap">Спринт · остановки не нужны</div>
        <div class="strat-facts">${facts.map(([k, v]) => `<div class="fact"><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>
        <div class="strat-note">${icon('zap')}<span>Спринт: старт с полным баком, шин хватает на всю дистанцию — остановки не планируются.</span></div>`;
}

// Строка-результат/рекомендация расчёта стратегии.
function strategyResultsHtml(session, trackLenStr) {
    const st = strategyOf(session, trackLenStr, strategyFallbackTank(session));
    const len = strategyLen(session, trackLenStr);
    const line = (ic, html) => `<div class="strat-dl">${icon(ic)}<span class="dl-body">${html}</span></div>`;
    if (!len) return strategyEmptyHtml(session, st, null, trackLenStr);
    const lapTime = parseLapTime(st.lapTime);
    const hasInputs = isFinite(lapTime) && lapTime > 0 && Number(st.fpl) > 0;
    // Спринт без заполненных полей — сразу показываем готовый план без остановок.
    // Если же пользователь задал темп/расход, считаем как обычно, чтобы правки влияли на план.
    if (isSprintRace(len) && !hasInputs) return sprintPlanHtml(len);
    if (!hasInputs) {
        return strategyEmptyHtml(session, st, len, trackLenStr);
    }
    // Темп меньше 10 с на круг невозможен: почти наверняка перепутаны секунды и доли.
    if (lapTime < 10) {
        return `<div class="strat-warn err">${icon('circle-alert')}<span>Темп «${esc(st.lapTime)}» — это ${lapTime} с на круг, так не бывает. Введите минуты и секунды, например 2 и 06.0.</span></div>`;
    }
    // Валидация ввода: бак (с учётом BoP-лимита) должен покрывать хотя бы круг с запасом.
    const pct = Math.min(100, Math.max(0, Number(st.tankPct) || 100));
    const tankEff = Number(st.tank) * pct / 100;
    const reserveN0 = Math.max(0, Math.floor(Number(st.reserve) || 0));
    if (!(tankEff > 0) || tankEff / Number(st.fpl) < 1 + reserveN0) {
        const need = (1 + reserveN0) * Number(st.fpl);
        return `<div class="strat-warn err">${icon('circle-alert')}<span>Бака не хватит даже на круг с запасом: нужно ~${need.toFixed(1)} л, в баке ${Math.floor(tankEff)} л. Проверьте бак, лимит серии и расход.</span></div>`;
    }
    const startFuel = isFixedSeries(session) ? Number(st.startFuel) : NaN;
    if (isFinite(startFuel) && startFuel > 0) {
        const startEff = Math.min(startFuel, tankEff);
        if (startEff / Number(st.fpl) < 1 + reserveN0) {
            const need = (1 + reserveN0) * Number(st.fpl);
            return `<div class="strat-warn err">${icon('circle-alert')}<span>Стартового топлива Fixed-серии не хватит даже на круг с запасом: нужно ~${need.toFixed(1)} л, на старте ${Math.floor(startEff)} л. Проверьте поле «Старт», бак и расход.</span></div>`;
        }
    }
    const fp = fuelPlan(len, { ...st, lapTime, tireLife: tireLifeLaps(st) });
    if (!fp) return `<div class="strat-hint">Не удалось рассчитать — проверьте дистанцию, круг и расход.</div>`;
    const fmtN = n => { const x = Number(n); return Number.isInteger(x) ? String(x) : x.toFixed(1); };
    const fmtDelta = s => { s = Math.round(s); return Math.abs(s) >= 60 ? fmtRaceTime(Math.abs(s)) : `${Math.abs(s)} с`; };
    const kr = n => `${n} ${getNoun(n, 'круг', 'круга', 'кругов')}`;
    const MODE_NAMES = { balanced: 'Сбалансированно', save: 'Экономия', aggressive: 'Агрессивно' };
    const reserveN = Math.max(0, Math.floor(Number(fp.reserve) || 0));
    const reserveTxt = reserveN ? `+${reserveN} ${getNoun(reserveN, 'круг', 'круга', 'кругов')}` : '';
    // Шины и планы режимов нужны до вывода.
    const fuelStint = fp.per.length === 1 ? fp.per[0].stintLaps : null;
    const tp = tirePlan(fp.totalLaps, st, fuelStint);
    const tireChanges = fp.per.reduce((a, p) => a + p.stints.filter(s => s.changeTires).length, 0);
    const modePlans = ['balanced', 'save', 'aggressive']
        .map(m => (m === fp.mode ? fp : fuelPlan(len, { ...st, lapTime, tireLife: tireLifeLaps(st), mode: m })))
        .filter(Boolean);
    const fuelRes = Math.ceil(fp.totalFuel + reserveN * fp.fpl);
    const fuelMin = Math.ceil(fp.totalFuel);
    // 1. Главный ответ: что делать на трассе.
    const stopPart = fp.per.find(p => p.stops > 0);
    const heroParts = [];
    if (stopPart) {
        const pit1 = stopPart.stints[1];
        heroParts.push(`Пит на круге <b>${fp.pitWindow ? fp.pitWindow.ideal : stopPart.stints[0].to}</b>`);
        heroParts.push(`долить <b>~${Math.ceil(pit1.refill)} л</b>`);
        if (pit1.changeTires) heroParts.push(`сменить шины`);
    } else {
        heroParts.push(`Без пит-стопа`);
        heroParts.push(`залить <b>~${Math.ceil(fp.per[0].stints[0].fill)} л</b>`);
    }
    let html = `<div class="strat-hero">${heroParts.join('<span class="strat-sep">·</span>')}</div>`;
    // Окно первого пита — мелкой строкой под главным ответом.
    if (fp.pitWindow) {
        html += `<div class="strat-window-cap">окно: круги ${fp.pitWindow.from}–${fp.pitWindow.to}</div>`;
    }
    // 2. Строка фактов. Расход — с учётом режима.
    html += `<div class="strat-facts">
        <span class="fact"><small>Круги</small><b>${fp.totalLaps}</b></span>
        <span class="fact"><small>Стопы</small><b>${fp.totalStops}</b></span>
        <span class="fact"><small>Время</small><b>${fmtRaceTime(fp.raceTime)}</b></span>
        <span class="fact"><small>Топливо</small><b title="Минимум без запаса: ${fuelMin} л">${fuelRes} л</b></span>
        <span class="fact"><small>Расход</small><b title="С учётом режима «${MODE_NAMES[fp.mode]}»">${fp.fpl.toFixed(2)} л/кр</b></span>
    </div>`;
    // 3. Шкала: сегменты по стинтам, сплошная подсветка окна, метки на границах сегментов.
    // Границы сегментов и метки считаются в одном цикле — совпадают точно.
    const tlCols = ['var(--tl-first)', 'var(--tl-b)', 'var(--tl-a)'];
    let acc = 0;
    const grads = [];
    const marks = [];
    let idx = 0;
    fp.per.forEach(p => p.stints.forEach((s, i) => {
        const from = (acc / fp.totalLaps * 100).toFixed(2);
        acc += s.laps;
        const to = (acc / fp.totalLaps * 100).toFixed(2);
        grads.push(`${tlCols[idx % 3]} ${from}% ${to}%`);
        if (p.stints[i + 1]) marks.push(acc); // граница сегментов = конец стинта
        idx += 1;
    }));
    let tl = `<div class="strat-timeline"><div class="tl-track" style="background:linear-gradient(90deg, ${grads.join(', ')})">`;
    if (fp.pitWindow) {
        const w = fp.pitWindow;
        const pc = x => (x / fp.totalLaps * 100).toFixed(2);
        tl += `<div class="tl-window" style="left:${pc(w.from - 1)}%;width:${pc(w.to - w.from + 1)}%" title="Окно стопа: кр. ${w.from}–${w.to}"></div>`;
    }
    tl += `</div>`;
    if (marks.length) {
        tl += `<div class="tl-marks">`;
        marks.forEach(l => { tl += `<span class="tl-mark stop" style="left:${(l / fp.totalLaps * 100).toFixed(2)}%">↓ ${l}</span>`; });
        tl += `</div>`;
    }
    tl += `</div>`;
    html += tl;
    // 4. Таблица стинтов: «Стинт» узкая, «Круги» прижаты к ней, числа по правому краю, строки однострочные.
    let tbl = `<div class="strat-grid">`;
    tbl += `<div class="strat-gr head"><span>Стинт</span><span>Круги</span><span>Залить</span><span>Пит · Шины</span></div>`;
    let stintNo = 0;
    for (const p of fp.per) {
        if (fp.per.length > 1) tbl += `<div class="strat-gr part"><span>${icon('flame')} ${esc(p.name)}</span><span></span><span></span><span></span></div>`;
        p.stints.forEach((s, i) => {
            const nxt = p.stints[i + 1];
            stintNo += 1;
            const tires = nxt
                ? (nxt.changeTires
                    ? `<span class="tire on" title="Пит ~${Math.round(nxt.pitTime)} с: лейн ~${fp.pitLoss} с + заправка ~${Math.round(nxt.refill / (fp.refuelRate || 1))} с и шины ~${TIRE_CHANGE_LOSS} с (${fp.pitTires === 'sequential' ? 'по очереди' : 'вместе'})">${icon('refresh-cw')} ${Math.round(nxt.pitTime)} с</span>`
                    : `<span class="tire" title="Пит ~${Math.round(nxt.pitTime)} с: лейн ~${fp.pitLoss} с + заправка ~${Math.round(nxt.refill / (fp.refuelRate || 1))} с">${icon('wrench')} ${Math.round(nxt.pitTime)} с</span>`)
                : '';
            tbl += `<div class="strat-gr">
                <span class="tn">${stintNo}</span>
                <span class="laps"><b>${s.from}–${s.to}</b><small>· ${kr(s.laps)}</small></span>
                <span class="fill" title="Минимум без запаса: ${Math.ceil(s.laps * fp.fpl)} л"><b>${i ? '+' : '~'}${Math.ceil(i ? s.refill : s.fill)} л</b></span>
                <span class="tires">${tires}</span>
            </div>`;
        });
    }
    tbl += `</div>`;
    html += tbl;
    // 5. Одно короткое предупреждение: самое важное. Красным — только ошибка плана.
    let warn = null;
    if (tp) {
        const life = tireLifeLaps(st);
        // «Ограничены шинами» — только если шины реально добавляют стопы:
        // сравниваем план с лимитом шин и чисто топливный план.
        const fpFuel = isFinite(life) ? fuelPlan(len, { ...st, lapTime }) : null;
        if (fpFuel && fp.totalStops > fpFuel.totalStops) {
            warn = { err: false, html: `Стинты ограничены шинами: комплект держит ${kr(life)} при баке на ${kr(Math.floor(fp.tankLaps))} — стопов больше минимума по топливу.` };
        } else if (!tp.stintLaps) {
            warn = { err: false, html: `Износ ${fmtN(st.wear)} %/круг — шины «умирают» до порога ${st.minGrip} %. Меняйте комплекты.` };
        }
    }
    if (warn) html += `<div class="strat-warn${warn.err ? ' err' : ''}">${icon(warn.err ? 'circle-alert' : 'triangle-alert')}<span>${warn.html}</span></div>`;
    // 6. Детали расчёта: режимы мини-таблицей + короткие пояснения в одну строку.
    let details = '';
    if (modePlans.some(mp => mp.totalStops > 0)) {
        details += `<div class="strat-mini">
            <div class="mrow head"><span>Режим</span><span>Стопы</span><span>Время</span><span>Δ</span></div>`;
        for (const mp of modePlans) {
            const cur = mp.mode === fp.mode;
            const d = Math.round(mp.raceTime - fp.raceTime);
            const dTxt = cur ? '—' : (d < 0 ? `−${fmtDelta(-d)}` : d > 0 ? `+${fmtDelta(d)}` : '—');
            details += `<div class="mrow${cur ? ' cur' : ''}"><span>${MODE_NAMES[mp.mode]}</span><span>${mp.totalStops}</span><span>${fmtRaceTime(mp.raceTime)}</span><span>${dTxt}</span></div>`;
        }
        details += `</div>`;
    }
    for (const p of fp.per) {
        if (p.stops === 0) {
            details += line('circle-check',
                `<span class="dl-chip">Заправьте <b>~${Math.ceil(p.stints[0].fill)} л</b></span>`
                + (reserveN ? `<span class="dl-chip">Запас <b>${reserveTxt}</b></span>` : '')
                + `<span>— больше не нужно.</span>`);
        } else {
            const refills = p.stints.slice(1)
                .map(s => `<b>${Math.ceil(s.refill)} л</b>`)
                .join('<span class="dl-slash">/</span>');
            details += line('gauge',
                `<span class="dl-chip">Старт <b>~${Math.ceil(p.stints[0].fill)} л</b></span>`
                + `<span class="dl-chip">Доливы ${refills}</span>`
                + (reserveN ? `<span class="dl-chip">Запас <b>${reserveTxt}</b></span>` : ''));
            if (fp.mode === 'aggressive') {
                details += line('info', `<span>«Агрессивно» — меньше веса, больше расход.</span>`);
            }
            // Целевой расход: показываем, только если он реально убирает стоп
            // (0.9·c ≤ цель < c и с учётом лимита шин и стартового топлива Fixed стопов станет меньше).
            if (p.saveTarget && p.saveTarget < fp.fpl && p.saveTarget >= fp.fpl * 0.9) {
                const trial = fuelPlan(len, { ...st, mode: 'balanced', fpl: p.saveTarget, lapTime, tireLife: tireLifeLaps(st) });
                const idx = fp.per.indexOf(p);
                const trialPart = trial && trial.per[idx];
                const stopsT = trialPart ? trialPart.stops : p.stops;
                if (stopsT < p.stops) {
                    details += line('sparkles',
                        `<span class="dl-chip dl-accent">Цель по расходу <b>≤ ${p.saveTarget.toFixed(2)} л/кр</b></span>`
                        + `<span>(сейчас <b>${fp.fpl.toFixed(2)}</b>)</span>`
                        + `<span>— уберёт стоп.</span>`);
                }
            }
        }
    }
    if (tp) {
        if (tireChanges === 0) {
            details += line('circle-check',
                `<span>Шины без смен</span><span class="dl-sep">·</span>`
                + `<span class="dl-chip">Порог <b>${st.minGrip} %</b></span>`
                + `<span>достигается на <b>${tp.stintLaps}-м</b> круге.</span>`);
        } else if (tireChanges === fp.totalStops) {
            details += line('refresh-cw',
                `<span>Шины на каждом стопе</span><span class="dl-sep">·</span>`
                + `<span class="dl-chip">Держат <b>${kr(tp.stintLaps)}</b></span>`
                + `<span class="dl-chip">Комплектов <b>${fp.totalSets}</b></span>`);
        } else {
            details += line('refresh-cw',
                `<span>Шины не на каждом стопе</span><span class="dl-sep">·</span>`
                + `<span class="dl-chip"><b>${tireChanges}</b> из <b>${fp.totalStops}</b></span>`
                + `<span class="dl-chip">Комплектов <b>${fp.totalSets}</b></span>`);
        }
        const life = tireLifeLaps(st);
        if (isFinite(life) && life < Math.floor(fp.tankLaps) - reserveN) {
            const nFuel = Math.max(1, Math.floor(fp.tank / fp.fpl) - reserveN);
            const stopsFuel = Math.ceil(fp.totalLaps / nFuel) - 1;
            const needLife = Math.ceil(fp.totalLaps / (stopsFuel + 1));
            if (stopsFuel < fp.totalStops && needLife - life <= 2) {
                details += line('sparkles',
                    `<span class="dl-chip dl-accent"><b>${stopsFuel}</b> стопа вместо <b>${fp.totalStops}</b></span>`
                    + `<span>дотяните шины до <b>${needLife} кр</b></span>`
                    + `<span class="dl-chip">Экономия <b>~${fmtDelta(fp.pitLoss + TIRE_CHANGE_LOSS)}</b></span>`);
            }
        }
    }
    if (details) html += `<details class="strat-details"><summary>Детали расчёта${icon('chevron-down')}</summary><div class="strat-details-body">${details}</div></details>`;
    // Копия плана текстом — в буфер обмена.
    html += `<div class="strat-actions"><button type="button" class="strat-copy" onclick="copyStrategyPlan(${Number(session.id)})">${icon('copy')} Скопировать план</button></div>`;
    return html;
}

function sessionCarOptions(session) {
    if (session.kind === 'training') return [...store.ownedCars];
    const s = findSeriesForSession(session);
    return s ? (s.cars || []).map(c => c.name) : [session.car];
}

function sessionMenuHtml(session) {
    if (!sessionMenu || String(sessionMenu.id) !== String(session.id)) return '';
    const groupIds = sessionMenu.groupIds || [session.id];
    // Копирование заезда на другой день недели (вся информация переносится)
    if (sessionMenu.kind === 'copy') {
        const s = session.kind === 'training' ? null : findSeriesForSession(session);
        const trackInfo = s && session.week ? (s.tracks || []).find(t => t.week === session.week) : null;
        const startStr = trackInfo && trackInfo.date ? trackInfo.date : session.date;
        const start = parseIsoLocal(startStr);
        if (isNaN(start.getTime())) {
            return `<div class="sd-menu" onclick="event.stopPropagation()"><div class="sd-menu-empty">Не удалось определить неделю заезда.</div></div>`;
        }
        const grpSessions = store.sessions.filter(x => groupIds.includes(String(x.id)));
        const times = [...new Set(grpSessions.map(x => x.time).filter(Boolean))];
        const sameSeries = x => session.kind === 'training' ? x.kind === 'training' : x.series === session.series;
        let chips = '';
        for (let i = 0; i < 7; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const iso = isoLocal(d);
            const dp = getSessionDateParts(iso);
            const cur = grpSessions.some(x => x.date === iso);
            const busy = !cur && store.sessions.some(x => !groupIds.includes(String(x.id)) && x.date === iso && sameSeries(x) && times.includes(x.time));
            const past = isDayPast(iso);
            chips += cur
                ? `<button type="button" class="sd-menu-chip on" disabled title="Заезд уже на этот день">${dp.wd}, ${dp.day} ${dp.mon}<small>текущий</small></button>`
                : past
                    ? `<button type="button" class="sd-menu-chip" disabled title="Дата уже прошла">${dp.wd}, ${dp.day} ${dp.mon}</button>`
                    : `<button type="button" class="sd-menu-chip" onclick="applySessionCopy('${groupIds.join(',')}', '${iso}')" title="Скопировать на ${esc(formatDate(iso))}">${dp.wd}, ${dp.day} ${dp.mon}${busy ? '<small>время занято</small>' : ''}</button>`;
        }
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('copy')} Скопировать на день недели</div>
            <div class="sd-menu-chips">${chips}</div>
            <div class="sd-menu-foot"><span class="sd-menu-hint">Машина, время, цель и стратегия скопируются целиком</span></div>
        </div>`;
    }
    if (sessionMenu.kind === 'car') {
        const cars = sessionCarOptions(session);
        return `<div class="sd-menu" onclick="event.stopPropagation()">
            <div class="sd-menu-title">${icon('car')} Машина для ${groupIds.length > 1 ? 'этих заездов' : 'этого заезда'}</div>
            <div class="sd-menu-chips">
                ${cars.map((name, i) => `<button type="button" class="sd-menu-chip${name === session.car ? ' on' : ''}" onclick="applySessionCar('${groupIds.join(',')}', ${i})">${esc(name)}</button>`).join('')}
            </div>
        </div>`;
    }
    // таймслоты серии на дату заезда; занятые другими заездами — помечены
    const s = session.kind === 'training' ? null : findSeriesForSession(session);
    const slots = s ? generateSlotsForDate(s, session.date) : [];
    const grpTimes = sessionMenu.groupTimes && sessionMenu.groupTimes.length
        ? sessionMenu.groupTimes
        : (session.time ? [session.time] : []);
    const busyBy = (local) => store.sessions.find(x => !groupIds.includes(String(x.id)) && x.date === session.date && x.time === local);
    // нестандартные времена группы (нет в слотах серии) — показываем отключёнными
    const oddTimes = grpTimes.filter(t => t && !slots.some(sl => sl.local === t));
    const picks = slotPicks || new Set(grpTimes);
    return `<div class="sd-menu" onclick="event.stopPropagation()">
        <div class="sd-menu-title">${icon('clock')} Таймслоты на дату заезда</div>
        ${slots.length ? `<div class="sd-menu-chips">
            ${slots.map(sl => {
                const busy = busyBy(sl.local);
                const isCur = grpTimes.includes(sl.local);
                if (busy && !isCur) {
                    return `<button type="button" class="sd-menu-chip busy" disabled title="Занято другим заездом (${esc(busy.time)})">${esc(sl.local)}<small>занято</small></button>`;
                }
                return `<button type="button" class="sd-menu-chip${picks.has(sl.local) ? ' on' : ''}" onclick="toggleMenuSlot(${session.id}, '${sl.local}')">${esc(sl.local)}${isCur ? '<small>текущее</small>' : `<small>${esc(sl.utc)} UTC</small>`}</button>`;
            }).join('')}
            ${oddTimes.map(t => `<button type="button" class="sd-menu-chip on" disabled title="Нестандартное время заезда">${esc(t)}<small>текущее</small></button>`).join('')}
        </div>
        <div class="sd-menu-foot">
            <span class="sd-menu-hint">Можно выбрать несколько — для каждого создастся свой заезд</span>
            <button type="button" class="sd-menu-apply" onclick="applyMenuSlots(${session.id})">Сохранить</button>
        </div>` : `<div class="sd-menu-empty">${s ? 'Для этой даты таймслотов серии нет.' : 'Для тренировки время задаётся при создании заезда.'}</div>`}
    </div>`;
}

export function toggleSessionMenu(id, kind, ev, idsStr, timesStr) {
    if (ev) ev.stopPropagation();
    const same = sessionMenu && String(sessionMenu.id) === String(id) && sessionMenu.kind === kind;
    sessionMenu = same ? null : {
        id, kind,
        groupIds: String(idsStr || id).split(',').map(x => x.trim()).filter(Boolean),
        groupTimes: String(timesStr || '').split(',').map(x => x.trim()).filter(Boolean),
    };
    slotPicks = null;
    // меню копирования открывается из действий карточки — раскрываем подробности,
    // где рендерится меню
    if (!same && kind === 'copy') expandedSessionId = Number(id);
    // при открытии меню слотов стартуем со всех времён группы (или времени заезда)
    if (!same && kind === 'slot') {
        const sess = store.sessions.find(x => String(x.id) === String(id));
        const startTimes = sessionMenu.groupTimes.length ? sessionMenu.groupTimes : (sess && sess.time ? [sess.time] : []);
        slotPicks = new Set(startTimes);
    }
    rerenderPreservingView();
}

// Переключить слот в меню редактирования (мультивыбор; пустой выбор отклонится при сохранении).
export function toggleMenuSlot(id, time, ev) {
    if (ev) ev.stopPropagation();
    if (!slotPicks) slotPicks = new Set();
    if (slotPicks.has(time)) slotPicks.delete(time);
    else slotPicks.add(time);
    rerenderPreservingView();
}

// Закрыть меню редактирования (после применения, например при копировании заезда).
export function closeSessionMenu() {
    sessionMenu = null;
    slotPicks = null;
}

// Применить выбранные слоты к заезду (или группе заездов одной карточки):
// новые слоты — создать заезды, снятые — удалить, время представителя — первый выбранный.
export function applyMenuSlots(id, ev) {
    if (ev) ev.stopPropagation();
    const norm = (t) => {
        const m = String(t || '').match(/(\d{1,2})[:.](\d{2})/);
        return m ? `${String(m[1]).padStart(2, '0')}:${m[2]}` : null;
    };
    const ids = (sessionMenu && sessionMenu.groupIds) || [String(id)];
    const grp = store.sessions.filter(s => ids.includes(String(s.id)));
    if (!grp.length) return;
    const rep = grp.find(s => String(s.id) === String(id)) || grp[0];
    const picks = [...(slotPicks || [])].map(norm).filter(Boolean);
    if (!picks.length) {
        showToast('Выберите хотя бы один слот');
        return;
    }
    const newTimes = [...new Set(picks)].sort();
    const oldTimes = [...new Set(grp.map(s => norm(s.time)).filter(Boolean))];
    const toAdd = newTimes.filter(t => !oldTimes.includes(t));
    // время представителя снято — переводим его на первый из выбранных слотов
    if (!newTimes.includes(norm(rep.time)) && toAdd.length) {
        rep.time = toAdd.shift();
    }
    // заезды, чьи времена больше не выбраны (кроме представителя), удаляем
    const removed = grp.filter(s => s !== rep && !newTimes.includes(norm(s.time)));
    if (removed.length) store.sessions = store.sessions.filter(s => !removed.includes(s));
    const created = [];
    let nid = Date.now();
    for (const t of toAdd) {
        created.push({ ...rep, id: nid++, time: t, completed: false });
    }
    created.forEach(x => store.sessions.push(x));
    sessionMenu = null;
    slotPicks = null;
    saveSessions();
    if (created.length) showToast(`Добавлено заездов: ${created.length}`, created.map(x => x.time).join(', '));
    else if (removed.length) showToast(`Удалено заездов: ${removed.length}`);
    else showToast('Время обновлено');
    rerenderPreservingView();
}

export function applySessionCar(id, idx, ev) {
    if (ev) ev.stopPropagation();
    // id — один заезд или группа (строка id через запятую)
    const ids = String(id).split(',').map(x => x.trim()).filter(Boolean);
    const sess = store.sessions.find(x => String(x.id) === String(ids[0]));
    const name = sessionCarOptions(sess || {})[idx];
    if (sess && name) {
        store.sessions.forEach(s => { if (ids.includes(String(s.id))) s.car = name; });
    }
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

function sessionDetailsHtml(session, isOpen, groupTimes, groupIds) {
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
    // Перевыбор машины и таймслота прямо в карточке (groupTimes/groupIds — группа заездов дня)
    const times = (groupTimes && groupTimes.length ? groupTimes : (session.time ? [session.time] : []));
    const idsStr = (groupIds && groupIds.length ? groupIds : [session.id]).join(',');
    const timesLabel = times.length > 1 ? `${times[0]} +${times.length - 1}` : (times[0] || 'время не указано');
    const editRow = `
        <div class="sd-edit" onclick="event.stopPropagation()">
            <button type="button" class="sd-edit-btn${sessionMenu && sessionMenu.id === session.id && sessionMenu.kind === 'car' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'car', event, '${idsStr}')" title="Выбрать другую машину из серии">${icon('car')} ${esc(session.car)} ${icon('pencil')}</button>
            <button type="button" class="sd-edit-btn${sessionMenu && sessionMenu.id === session.id && sessionMenu.kind === 'slot' ? ' open' : ''}" onclick="toggleSessionMenu(${session.id}, 'slot', event, '${idsStr}', '${times.join(',')}')" title="Выбрать время старта">${icon('clock')} ${esc(timesLabel)} ${icon('pencil')}</button>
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
    const strategyHtml = sessionStrategyHtml(session, trackInfo ? trackInfo.length : '');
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
            ${strategyHtml}
            ${goalHtml}
            ${typeHtml}
        </div>`;
}

// Сворачиваемый блок «Стратегия заезда»: маска темпа, слайдеры с числами,
// режим стратегии; расчёт обновляется мгновенно, без перерисовки списка.
function sessionStrategyHtml(session, trackLenStr) {
    const st = strategyOf(session, trackLenStr, strategyFallbackTank(session));
    const len = parseRaceLength(trackLenStr);
    const isHeat = len && len.kind === 'heat';
    // Стартовое топливо показываем только для Fixed серий расписания.
    const seriesFixed = isFixedSeries(session);
    const open = strategyOpenId !== Number(session.id); // по умолчанию раскрыт, id — для сворачивания
    const id = Number(session.id);
    const summary = open ? '' : (st.lapTime
        ? `${esc(st.lapTime)}${st.fpl !== '' ? ` · ${esc(String(st.fpl))} л/кр` : ''}`
        : 'круг и расход не заданы');
    // Дистанция: компактная строка из календаря/памяти + раскрываемый редактор.
    const calLen = parseRaceLength(trackLenStr);
    const hasCalLen = !!calLen;
    const editLen = hasCalLen ? strategyLenEditIds.has(id) : true;
    const curLen = strategyLen(session, trackLenStr);
    const curSrc = lenSource(session);
    const curLenTxt = curLen ? fmtLen(curLen) : '';
    const sprint = !!curLen && isSprintRace(curLen);
    // Обязательные поля: подсвечиваем, пока не заполнены валидно (для спринта не нужны).
    const lapNeed = !sprint && !(parseLapTime(st.lapTime) > 0);
    const lapParts = lapTimeParts(st.lapTime);
    const fplNeed = !sprint && !(Number(st.fpl) > 0);
    const extraOpen = strategyExtraOpenIds.has(id);
    // Числовое поле с кнопками − / +: единица внутри поля, шаг как у прежнего слайдера.
    const numField = (field, val, min, max, step, unit, label, title, need = false) => `
        <div class="strat-num${need ? ' need' : ''}" title="${title}">
            <span class="strat-lbl">${label}</span>
            <span class="num-ctl">
                <button type="button" class="num-btn" aria-label="${label}: меньше" onclick="onStrategyStep(${id}, '${field}', -1, ${min}, ${max}, ${step}, this)">${icon('minus')}</button>
                <span class="strat-input"><input type="number" inputmode="decimal" data-strat-field="${field}" aria-label="${label}" value="${val === '' || val == null ? '' : val}" step="${step}" min="${min}" max="${max}" onclick="event.stopPropagation()" oninput="onStrategyInput(${id}, '${field}', this.value, this)"><i>${unit}</i></span>
                <button type="button" class="num-btn" aria-label="${label}: больше" onclick="onStrategyStep(${id}, '${field}', 1, ${min}, ${max}, ${step}, this)">${icon('plus')}</button>
            </span>
        </div>`;
    const seg = (label, items) => `
        <div class="strat-num" title="${label}">
            <span class="strat-lbl">${label}</span>
            <span class="strat-seg" role="group" aria-label="${label}">${items}</span>
        </div>`;
    const segBtn = (on, onclick, text, title) => `<button type="button" class="strat-seg-btn${on ? ' on' : ''}" title="${title || ''}" onclick="${onclick}">${text}</button>`;
    return `
        <div class="sd-strategy" data-sprint="${sprint ? '1' : '0'}" onclick="event.stopPropagation()">
            <button type="button" class="sd-strategy-head${open ? ' open' : ''}" onclick="toggleStrategyBlock(${id})" aria-expanded="${open}">
                <span class="tt-label">${icon('gauge')} Стратегия заезда</span>
                <span class="tt-right">
                    ${summary ? `<span class="tt-summary">${summary}</span>` : ''}
                    <span class="chevron">${icon('chevron-down')}</span>
                </span>
            </button>
            ${open ? `
            <div class="sd-strategy-body">
                <div class="strat-settings">
                    <div class="strat-group">
                        <div class="strat-group-title">${icon('route')} Дистанция</div>
                        ${!editLen ? `
                        <div class="strat-len-view">
                            <span class="strat-len-val">${esc(curLenTxt || 'не задана')}</span>
                            <span class="strat-len-src">${curSrc === 'calendar' ? 'из календаря' : 'изменено'}</span>
                            <button type="button" class="strat-len-btn" onclick="toggleStrategyLenEdit(${id}, event)" title="Изменить дистанцию">${icon('pencil')} Изменить</button>
                        </div>` : `
                        ${isHeat ? `
                        <div class="strat-heat">${icon('flame')} Хит-формат: ${len.heats.map(h => `${esc(h.name)} — ${h.laps} кр`).join(' · ')}. Считаем по сумме кругов; правьте поле, если нужно.</div>
                        ${numField('laps', st.laps, 3, 200, 1, 'кр', 'Всего кругов', 'Всего кругов во всех частях')}` : `
                        ${seg('Единицы', segBtn(st.unit !== 'time', `setStrategyLenUnit(${id}, 'laps')`, 'Круги', 'Кругов в гонке') + segBtn(st.unit === 'time', `setStrategyLenUnit(${id}, 'time')`, 'Минуты', 'Длительность гонки в минутах'))}
                        ${st.unit === 'time'
                            ? numField('minutes', st.minutes, 5, 240, 5, 'мин', 'Дистанция', 'Длительность гонки в минутах')
                            : numField('laps', st.laps, 3, 200, 1, 'кр', 'Дистанция', 'Кругов в гонке')}`}
                        <div class="strat-len-foot">
                            <span class="strat-len-cal">${hasCalLen ? `Из календаря: ${esc(fmtLen(calLen))}` : 'В календаре длины нет — задайте вручную'}</span>
                            <span class="strat-len-actions">
                                ${curSrc !== 'calendar' ? `<button type="button" class="strat-len-reset" onclick="resetStrategyLen(${id}, event)">Сбросить</button>` : ''}
                                ${hasCalLen ? `<button type="button" class="strat-len-done" onclick="toggleStrategyLenEdit(${id}, event)">Готово</button>` : ''}
                            </span>
                        </div>`}
                    </div>
                    <div class="strat-group">
                        <div class="strat-group-title help" title="Ориентиры: GT3 — бак 100–120 л, расход 2.5–3.8 л/кр · прототипы — 75–95 л, 3.5–5.5 л/кр">${icon('gauge')} Топливо</div>
                        <div class="strat-num strat-lap${lapNeed ? ' need' : ''}" title="Средний круг в гонном темпе: минуты и секунды, например 2 и 00.000">
                            <span class="strat-lbl">Темп круга</span>
                            <span class="strat-input strat-lap-input">
                                <input type="text" inputmode="numeric" data-strat-field="lapTime" data-lap-part="min" aria-label="Темп круга: минуты" placeholder="0" maxlength="2" value="${esc(lapParts.min)}" onclick="event.stopPropagation()" oninput="onStrategyLapPart(${id}, 'min', this.value, this)" onblur="normalizeStrategyLap(${id}, this)">
                                <span class="strat-lap-sep" aria-hidden="true">:</span>
                                <input type="text" inputmode="decimal" data-strat-field="lapSec" data-lap-part="sec" aria-label="Темп круга: секунды" placeholder="00.000" maxlength="6" value="${esc(lapParts.sec)}" onclick="event.stopPropagation()" oninput="onStrategyLapPart(${id}, 'sec', this.value, this)" onblur="normalizeStrategyLap(${id}, this)">
                            </span>
                        </div>
                        ${numField('fpl', st.fpl, 0.5, 8, 0.05, 'л/кр', 'Расход', 'Расход топлива на круг, литров — из HUD/MFD после 3–5 чистых кругов в тренировке', fplNeed)}
                        ${numField('tank', st.tank, 10, 150, 1, 'л', 'Бак', 'Бак, литров — в iRacing: Гараж → вкладка Fuel. Значение запомнится для машины')}
                        ${seriesFixed ? numField('startFuel', st.startFuel, 0, Math.max(10, Math.ceil(Number(st.tank) || 110)), 1, 'л', 'Старт', 'Стартовая загрузка для Fixed серии: обычно меньше полного бака, чтобы машина была легче. Значение запомнится для серии') : ''}
                        ${numField('reserve', st.reserve, 0, 5, 1, 'кр', 'Запас', 'Запас сверх дистанции: формейшн-круг, сейфти-кар, круг охлаждения, разброс расхода. Спринт — 1 круг, длинные гонки — 2–3. 0 — без запаса')}
                        ${seg('Режим',
                            segBtn(st.mode === 'balanced', `setStrategyMode(${id}, 'balanced')`, 'Сбалансированно', 'Как есть: по вашим темпу и расходу')
                            + segBtn(st.mode === 'save', `setStrategyMode(${id}, 'save')`, 'Экономия', 'Экономия: расход −3%, круг +2% — меньше стопов')
                            + segBtn(st.mode === 'aggressive', `setStrategyMode(${id}, 'aggressive')`, 'Агрессивно', 'Агрессивно: расход +3%, круг −2% — машина легче, стопов больше'))}
                        <details class="strat-extra"${extraOpen ? ' open' : ''} ontoggle="setStrategyExtraOpen(${id}, this.open)">
                            <summary>${icon('chevron-down')} Ещё настройки <small>лимит бака, пит-стоп</small></summary>
                            <div class="strat-extra-body">
                                ${numField('tankPct', st.tankPct, 50, 100, 5, '%', 'Лимит', 'Ограничение бака серии (BoP), % от полного бака. Значение запомнится для серии')}
                                ${numField('pitLoss', st.pitLoss, 10, 60, 1, 'с', 'Пит-лейн', 'Потеря на пит-лейне: въезд, стоп у боксов, выезд — без заправки')}
                                ${numField('refuelRate', st.refuelRate, 1, 6, 0.1, 'л/с', 'Залив', 'Скорость заправки, литров в секунду — сверьте с симом для своей машины. Время заправки = долив / скорость')}
                                ${seg('Шины на стопе',
                                    segBtn(st.pitTires !== 'sequential', `setStrategyPitTires(${id}, 'together')`, 'Вместе', 'Шины меняют параллельно заправке — стоп по более долгой операции')
                                    + segBtn(st.pitTires === 'sequential', `setStrategyPitTires(${id}, 'sequential')`, 'По очереди', 'Сначала заправка, потом шины — стоп дольше'))}
                            </div>
                        </details>
                    </div>
                    <div class="strat-group">
                        <div class="strat-group-title">${icon('circle-dot')} Шины <small>необязательно</small></div>
                        ${seg('Ввод',
                            segBtn(strategyTireForm === 'simple', `setStrategyTireForm('simple')`, 'Просто', 'Пресеты словами')
                            + segBtn(strategyTireForm === 'exact', `setStrategyTireForm('exact')`, 'Точно', 'Точные значения ползунками'))}
                        ${strategyTireForm === 'simple' ? `
                        ${seg('Износ',
                            segBtn(Math.abs(Number(st.wear) - 0.4) < 0.051, `setStrategyPreset(${id}, 'wear', 0.4)`, 'Слабый', 'Износ 0.4 %/круг')
                            + segBtn(Math.abs(Number(st.wear) - 0.8) < 0.051, `setStrategyPreset(${id}, 'wear', 0.8)`, 'Средний', 'Износ 0.8 %/круг')
                            + segBtn(Math.abs(Number(st.wear) - 1.6) < 0.051, `setStrategyPreset(${id}, 'wear', 1.6)`, 'Сильный', 'Износ 1.6 %/круг'))}
                        ${seg('Меняю',
                            segBtn(Math.abs(Number(st.minGrip) - 70) < 0.051, `setStrategyPreset(${id}, 'minGrip', 70)`, 'До упора', 'Ездить до 70 % сцепления')
                            + segBtn(Math.abs(Number(st.minGrip) - 80) < 0.051, `setStrategyPreset(${id}, 'minGrip', 80)`, 'С запасом', 'Ездить до 80 % сцепления')
                            + segBtn(Math.abs(Number(st.minGrip) - 90) < 0.051, `setStrategyPreset(${id}, 'minGrip', 90)`, 'Раньше', 'Ездить до 90 % сцепления'))}` : `
                        ${numField('wear', st.wear, 0, 3, 0.05, '%/кр', 'Износ', 'Сколько процентов сцепления шины теряют за каждый круг')}
                        ${numField('minGrip', st.minGrip, 50, 100, 1, '%', 'Ездить до', 'Порог сцепления: пока выше — комплект жив, ниже — пора менять')}`}
                        <div id="stratTire-${id}">${tireLifeHint(st.wear, st.minGrip, raceLapsOf(strategyLen(session, trackLenStr), st.lapTime))}</div>
                    </div>
                </div>
                <div class="strat-results" id="stratRes-${id}">${strategyResultsHtml(session, trackLenStr)}</div>
            </div>` : ''}
        </div>`;
}

// Живой подсказчик блока «Шины»: хватает ли комплекта на гонку
// при текущем износе и пороге сцепления.
function tireLifeHint(wear, minGrip, raceLaps) {
    const w = Number(wear);
    const g = Math.min(100, Math.max(0, Number(minGrip)));
    if (!isFinite(w) || w <= 0) {
        return `<div class="strat-tyrehint">${icon('circle-check')}<span>Износ 0 — шины не деградируют, менять не нужно</span></div>`;
    }
    if (!isFinite(g)) return '';
    const life = Math.floor((100 - g) / w);
    const lifeTxt = `~${life} ${getNoun(life, 'круг', 'круга', 'кругов')}`;
    if (raceLaps > 0) {
        if (life >= raceLaps) {
            return `<div class="strat-tyrehint">${icon('circle-check')}<span><b>Хватит на всю гонку</b>: комплект держит ${lifeTxt}, а гонка — ${raceLaps} ${getNoun(raceLaps, 'круг', 'круга', 'кругов')}</span></div>`;
        }
        const changes = Math.ceil(raceLaps / life) - 1;
        return `<div class="strat-tyrehint">${icon('refresh-cw')}<span>Комплекта хватает на <b>${lifeTxt}</b> — в гонке на ${raceLaps} ${getNoun(raceLaps, 'круг', 'круга', 'кругов')} придётся менять <b>${changes} ${getNoun(changes, 'раз', 'раза', 'раз')}</b></span></div>`;
    }
    return `<div class="strat-tyrehint">${icon('circle-help')}<span>Комплекта хватает на <b>${lifeTxt}</b> — сцепление упадёт до ${g} %</span></div>`;
}

// Жизнь комплекта шин в кругах (Infinity — износ не задан).
function tireLifeLaps(st) {
    const w = Number(st.wear);
    const g = Math.min(100, Math.max(0, Number(st.minGrip)));
    if (!isFinite(w) || w <= 0 || !isFinite(g)) return Infinity;
    return Math.floor((100 - g) / w);
}

// Круги гонки для подсказки: круги, сумма хитов или минуты по темпу.
function raceLapsOf(len, lapTimeStr) {
    if (!len) return null;
    if (len.kind === 'laps') return len.laps;
    if (len.kind === 'heat') return len.heats.reduce((a, h) => a + h.laps, 0);
    if (len.kind === 'time') {
        const lt = parseLapTime(lapTimeStr);
        return isFinite(lt) && lt > 0 ? Math.ceil(len.minutes * 60 / lt) : null;
    }
    return null;
}

// Раскрыть/свернуть редактор дистанции в карточке.
export function toggleStrategyLenEdit(id, ev) {
    if (ev) ev.stopPropagation();
    const n = Number(id);
    if (strategyLenEditIds.has(n)) strategyLenEditIds.delete(n); else strategyLenEditIds.add(n);
    rerenderPreservingView();
}

// Сбросить дистанцию к календарной: убрать правку сессии и память серии/трассы.
export function resetStrategyLen(id, ev) {
    if (ev) ev.stopPropagation();
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    if (sess.strategy) {
        delete sess.strategy.unit;
        delete sess.strategy.laps;
        delete sess.strategy.minutes;
    }
    const key = lenKey(sess);
    if (key && lenMemory[key]) {
        delete lenMemory[key];
        saveLenMemory(lenMemory);
    }
    strategyLenEditIds.delete(Number(id));
    saveSessions();
    rerenderPreservingView();
}

// Фокус на поле стратегии из чеклиста пустого состояния.
export function focusStrategyField(id, field, ev) {
    if (ev) ev.stopPropagation();
    const n = Number(id);
    const item = document.querySelector(`.session-item[data-session-id="${n}"]`);
    if (!item) return;
    const findInput = () => item.querySelector(`.sd-strategy input[data-strat-field="${field}"]`);
    const focus = () => {
        const input = findInput();
        if (!input) return;
        input.focus();
        if (input.select) input.select();
        input.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    if (!findInput() && !strategyLenEditIds.has(n)) {
        // Дистанция показана компактной строкой — раскрываем редактор и фокусируем поле.
        strategyLenEditIds.add(n);
        rerenderPreservingView();
        requestAnimationFrame(focus);
        return;
    }
    focus();
}

// Запомнить раскрытость «Ещё настроек» между перерисовками.
export function setStrategyExtraOpen(id, open) {
    const n = Number(id);
    if (open) strategyExtraOpenIds.add(n); else strategyExtraOpenIds.delete(n);
}

// Подсветка пустого/невалидного обязательного поля при живом вводе.
// В спринте темп и расход не обязательны — не подсвечиваем.
function isSprintRow(row) {
    const root = row && row.closest('.sd-strategy');
    return !!(root && root.dataset.sprint === '1');
}
function syncStrategyNeed(row, field, value) {
    if (!row) return;
    if (isSprintRow(row)) {
        row.classList.remove('need');
        return;
    }
    if (field === 'lapTime') {
        const t = parseLapTime(value);
        row.classList.toggle('need', !(isFinite(t) && t > 0));
    } else if (field === 'fpl') {
        const n = Number(String(value ?? '').replace(',', '.'));
        row.classList.toggle('need', !(isFinite(n) && n > 0));
    }
}

// Сменить форму блока «Шины»: пресеты словами или точные значения.
export function setStrategyTireForm(form, ev) {
    if (ev) ev.stopPropagation();
    if (form !== 'simple' && form !== 'exact') return;
    strategyTireForm = form;
    rerenderPreservingView();
}

// Выбрать пресет шин: значение хранится как число, тот же формат, что и у ползунков.
export function setStrategyPreset(id, field, value, ev) {
    if (ev) ev.stopPropagation();
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess || (field !== 'wear' && field !== 'minGrip')) return;
    if (!sess.strategy) sess.strategy = {};
    sess.strategy[field] = value;
    saveSessions();
    rerenderPreservingView();
}

// Раскрыть/свернуть блок стратегии (по умолчанию раскрыт; id — свёрнутый блок).
export function toggleStrategyBlock(id) {
    strategyOpenId = strategyOpenId === Number(id) ? null : Number(id);
    rerenderPreservingView();
}

// Сменить единицы дистанции (круги/минуты).
export function setStrategyLenUnit(id, unit, ev) {
    if (ev) ev.stopPropagation();
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    sess.strategy = { ...(sess.strategy || {}), unit };
    saveSessions();
    rerenderPreservingView();
}

// Сменить режим стратегии (Сбалансированно/Экономия/Агрессивно).
export function setStrategyMode(id, mode) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    sess.strategy = { ...(sess.strategy || {}), mode };
    saveSessions();
    rerenderPreservingView();
}

// Сменить порядок операций на стопе: шины вместе с заправкой или по очереди.
export function setStrategyPitTires(id, val) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    sess.strategy = { ...(sess.strategy || {}), pitTires: val === 'sequential' ? 'sequential' : 'together' };
    saveSessions();
    rerenderPreservingView();
}

// Скопировать план стратегии текстом в буфер обмена.
export function copyStrategyPlan(id) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    const s = sess.kind === 'training' ? null : findSeriesForSession(sess);
    const t = s && sess.week ? (s.tracks || []).find(x => x.week === sess.week) : null;
    const trackLenStr = t ? t.length : '';
    const st = strategyOf(sess, trackLenStr, strategyFallbackTank(sess));
    const len = strategyLen(sess, trackLenStr);
    const lapTime = parseLapTime(st.lapTime);
    if (!len || !isFinite(lapTime) || !(Number(st.fpl) > 0)) {
        showToast('Заполните темп и расход — копировать нечего');
        return;
    }
    const fp = fuelPlan(len, { ...st, lapTime, tireLife: tireLifeLaps(st) });
    if (!fp) {
        showToast('Не удалось рассчитать план');
        return;
    }
    const lines = [];
    const stopPart = fp.per.find(p => p.stops > 0);
    if (stopPart) {
        const pit1 = stopPart.stints[1];
        lines.push(`Пит на круге ${fp.pitWindow ? fp.pitWindow.ideal : stopPart.stints[0].to} · долить ~${Math.ceil(pit1.refill)} л${pit1.changeTires ? ' · сменить шины' : ''}`);
        if (fp.pitWindow) lines.push(`Окно: круги ${fp.pitWindow.from}–${fp.pitWindow.to}`);
    } else {
        lines.push(`Без пит-стопа · залить ~${Math.ceil(fp.per[0].stints[0].fill)} л`);
    }
    lines.push(`Круги ${fp.totalLaps} · стопы ${fp.totalStops} · время ${fmtRaceTime(fp.raceTime)} · топливо ${Math.ceil(fp.totalFuel + fp.reserve * fp.fpl)} л · расход ${fp.fpl.toFixed(2)} л/кр`);
    for (const p of fp.per) {
        p.stints.forEach((s, i) => {
            lines.push(`Стинт ${i + 1}: кр. ${s.from}–${s.to} · ${i ? 'долить' : 'залить'} ~${Math.ceil(i ? s.refill : s.fill)} л${i && s.changeTires ? ' · шины' : ''}`);
        });
    }
    navigator.clipboard.writeText(lines.join('\n'))
        .then(() => showToast('План скопирован'), () => showToast('Не удалось скопировать'));
}

// Темп круга: два поля «мин» и «сек.доли». Пишем оба значения в lapTime
// («M:SS.mmm»), не перерисовывая карточку и не сбрасывая фокус.
export function onStrategyLapPart(id, part, value, el) {
    const row = el && el.closest('.strat-lap');
    if (!row) return;
    const minEl = row.querySelector('[data-lap-part="min"]');
    const secEl = row.querySelector('[data-lap-part="sec"]');
    if (!minEl || !secEl) return;
    const raw = String(value ?? '');
    const colon = raw.indexOf(':');
    if (colon >= 0) {
        // Вставили «1:23.456» или набрали двоеточие — раскладываем на части.
        const before = raw.slice(0, colon);
        const after = raw.slice(colon + 1);
        minEl.value = cleanLapPart('min', before);
        if (after) secEl.value = cleanLapPart('sec', after);
        if (!after && part === 'min') {
            requestAnimationFrame(() => { secEl.focus(); secEl.select(); });
        }
    } else {
        const clean = cleanLapPart(part, raw);
        if (clean !== raw) {
            el.value = clean;
            try { el.setSelectionRange(clean.length, clean.length); } catch (_) { /* noop */ }
        }
    }
    const lap = makeLapTime(minEl.value, secEl.value);
    onStrategyInput(id, 'lapTime', lap, null);
    row.classList.toggle('need', !isSprintRow(row) && !(parseLapTime(lap) > 0));
}

// Потеря фокуса: нормализуем части (0 и 83.456 → 1 и 23.456) и дополняем нулями.
export function normalizeStrategyLap(id, el) {
    const row = el && el.closest('.strat-lap');
    if (!row) return;
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    const lap = sess && sess.strategy ? sess.strategy.lapTime : '';
    const t = parseLapTime(lap);
    if (!isFinite(t) || !(t > 0)) {
        row.classList.toggle('need', !isSprintRow(row));
        return;
    }
    const p = lapTimeParts(t);
    const minEl = row.querySelector('[data-lap-part="min"]');
    const secEl = row.querySelector('[data-lap-part="sec"]');
    if (minEl) minEl.value = p.min;
    if (secEl) secEl.value = p.sec;
    const canon = makeLapTime(p.min, p.sec);
    if (canon !== lap) onStrategyInput(id, 'lapTime', canon, null);
    row.classList.toggle('need', false);
}


// Ввод полей стратегии: сохраняем в заезд и пересчитываем результат на месте,
// без перерисовки списка — иначе теряется фокус ввода.
// el — source input: синхронизирует пару «слайдер ↔ число» и применяет маску темпа.
export function onStrategyInput(id, field, value, el) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    if (!sess.strategy) sess.strategy = {};
    const v = String(value).trim();
    sess.strategy[field] = v;
    // Ручная правка дистанции фиксирует единицы (для хитов — считаем как круги)
    if (field === 'laps') sess.strategy.unit = sess.strategy.unit === 'time' ? 'time' : 'laps';
    if (field === 'minutes') sess.strategy.unit = 'time';
    // Дистанция запоминается по серии и трассе — подставится в других заездах.
    if (field === 'laps' || field === 'minutes') {
        const key = lenKey(sess);
        if (key) {
            const n = Number(v.replace(',', '.'));
            if (isFinite(n) && n > 0) {
                lenMemory[key] = field === 'minutes' ? { unit: 'time', minutes: n } : { unit: 'laps', laps: n };
            } else {
                delete lenMemory[key];
            }
            saveLenMemory(lenMemory);
        }
    }
    // Глобальная память: темп/расход/бак — по паре «машина + трасса»,
    // бак — по машине, старт и лимит бака — по Fixed серии.
    if (field === 'lapTime' || field === 'fpl' || field === 'tank') {
        const key = sess.car && sess.track ? `${sess.car}::${sess.track}` : null;
        if (key) {
            if (!strategyMemory[key]) strategyMemory[key] = {};
            if (field === 'lapTime') {
                if (v) strategyMemory[key].lapTime = v;
            } else {
                const n = Number(v);
                if (isFinite(n) && n > 0) strategyMemory[key][field] = n;
            }
            saveStrategyMemory(strategyMemory);
        }
    }
    if (field === 'tank') {
        const n = Number(v);
        if (sess.car && isFinite(n) && n > 0) {
            tankMemory[sess.car] = n;
            saveTankMemory(tankMemory);
        }
    }
    if (field === 'startFuel' || field === 'tankPct') {
        const key = startFuelKey(sess);
        if (key) {
            const n = Number(v);
            const valid = field === 'tankPct' ? (isFinite(n) && n >= 10 && n <= 100) : (isFinite(n) && n > 0);
            if (field === 'startFuel') {
                if (valid) {
                    startFuelMemory[key] = n;
                    sess.strategy.startFuel = n;
                } else {
                    delete startFuelMemory[key];
                    sess.strategy.startFuel = '';
                }
                saveStartFuelMemory(startFuelMemory);
            } else {
                if (valid) {
                    tankLimitMemory[key] = n;
                    sess.strategy.tankPct = n;
                } else {
                    delete tankLimitMemory[key];
                    sess.strategy.tankPct = '';
                }
                saveTankLimitMemory(tankLimitMemory);
            }
        }
    }
    saveSessions();
    // Синхронизация соседних вводов строки (для полей из нескольких инпутов).
    if (el) {
        const row = el.closest('.strat-num, .strat-row');
        if (row) {
            row.querySelectorAll('input').forEach(i => {
                if (i !== el) i.value = v;
            });
            syncStrategyNeed(row, field, v);
        }
    }
    const trackLenStr = (() => {
        const s = findSeriesForSession(sess);
        const t = s && sess.week ? (s.tracks || []).find(x => x.week === sess.week) : null;
        return t ? t.length : '';
    })();
    // Живой пересчёт подсказки «хватит ли комплекта»
    if (field === 'wear' || field === 'minGrip') {
        const hint = document.getElementById(`stratTire-${Number(id)}`);
        if (hint) hint.innerHTML = tireLifeHint(sess.strategy.wear, sess.strategy.minGrip, raceLapsOf(strategyLen(sess, trackLenStr), sess.strategy.lapTime));
    }
    const res = document.getElementById(`stratRes-${Number(id)}`);
    if (res) res.innerHTML = strategyResultsHtml(sess, trackLenStr);
}

// Шаг числового поля кнопками − / +: кламп по min/max, дальше общая логика ввода
// (сохранение, глобальная память бака/старта, живой пересчёт).
export function onStrategyStep(id, field, dir, min, max, step, el) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    if (!sess.strategy) sess.strategy = {};
    const minN = Number(min), maxN = Number(max), stepN = Number(step) || 1;
    const row = el && el.closest('.strat-num');
    const shown = row && row.querySelector('input');
    // Берём текущее значение из поля (там может быть бак по умолчанию/из памяти),
    // иначе — из сохранённых настроек; пустое поле стартует от min/max.
    const rawCur = shown && shown.value !== '' ? shown.value : (sess.strategy[field] ?? '');
    const cur = Number(String(rawCur).replace(',', '.'));
    const base = isFinite(cur) ? cur : (dir > 0 ? minN : maxN);
    const v = Math.round(Math.min(maxN, Math.max(minN, base + dir * stepN)) * 1000) / 1000;
    onStrategyInput(id, field, String(v), null);
    if (row) {
        row.querySelectorAll('input').forEach(i => { i.value = String(v); });
        syncStrategyNeed(row, field, String(v));
    }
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

    // Визуальная группировка: заезды одного дня с одинаковой серией/трассой/машиной
    // показываются одной карточкой с несколькими чипами времени. Данные остаются
    // раздельными — выгрузки в календарь/Todoist работают по-заездно.
    const groups = [];
    {
        const byKey = new Map();
        for (const s of visible) {
            const k = `${s.date}|${s.kind}|${s.category}|${s.series}|${s.track}|${s.car}`;
            if (!byKey.has(k)) { const g = []; byKey.set(k, g); groups.push(g); }
            byKey.get(k).push(s);
        }
    }
    groups.forEach((grp, index) => {
        const session = grp[0];
        const grpIds = grp.map(s => s.id);
        const idsStr = grpIds.join(',');
        const times = grp.map(s => s.time).filter(Boolean).sort();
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
        const timesChips = times.length
            ? times.map(t => `<span class="sess-chip time">${icon('clock')} ${esc(t)}</span>`).join('')
            : `<span class="sess-chip time">${icon('clock')} Время не указано</span>`;
        const doneCount = grp.filter(s => s.completed).length;
        const doneChip = doneCount === grp.length
            ? `<span class="sess-chip done">${icon('check')} Выполнено</span>`
            : (doneCount ? `<span class="sess-chip done">${icon('check')} ${doneCount}/${grp.length}</span>` : '');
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
        const bulkCheck = `<button type="button" class="sess-check${selected ? ' on' : ''}" onclick="bulkToggleGroup('${idsStr}', event)" title="${selected ? 'Снять выбор' : 'Выбрать'}" aria-pressed="${selected}">${icon(selected ? 'check-square' : 'square')}</button>`;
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
                    ${timesChips}
                    ${knowChip}
                    ${doneChip}
                    ${seriesChips}
                </div>
                <div class="session-title">${esc(session.series)}</div>
                <div class="sess-line"><b>${esc(session.car)}</b><span class="sl-dot"></span><span class="sl-track">${esc(session.track)}</span></div>
                ${goalHtml}
            </div>
            <div class="session-actions">
                <button class="btn-icon ics" onclick="exportSessionIcs('${idsStr}')" title="Экспортировать в календарь (.ics)${grp.length > 1 ? ` — ${grp.length} события` : ''}">
                    ${icon('calendar-arrow-down')}
                </button>
                <button class="btn-icon done${session.completed ? ' is-done' : ''}"${!session.completed && session.date > todayIso() ? ' disabled title="Отметить выполненной можно будет в день заезда или позже"' : ` onclick="toggleCompletedGroup('${idsStr}')" title="${session.completed ? 'Отметить как запланированную' : 'Отметить как выполненную'}"`}>
                    ${session.completed ? icon('circle-check') : icon('circle')}
                </button>
                <button class="btn-icon" onclick="toggleSessionMenu(${session.id}, 'copy', event, '${idsStr}')" title="Скопировать на другой день недели${grp.length > 1 ? ` — все ${grp.length} заездов дня` : ''}">
                    ${icon('copy')}
                </button>
                <button class="btn-icon" onclick="removeSessionGroup('${idsStr}')" title="Удалить${grp.length > 1 ? ` все ${grp.length} заездов дня` : ''}">
                    ${icon('trash-2')}
                </button>
            </div>
            ${sessionDetailsHtml(session, isOpen, times, grpIds)}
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
