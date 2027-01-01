// Состояние, память и расчётные хелперы стратегии заезда.
import { getNoun } from '../../core/utils.js';
import { findSeriesForSession } from '../../domain/schedule.js';
import { parseRaceLength, parseLapTime } from '../../domain/raceStrategy.js';
import { carTankLiters } from '../../domain/carSpecs.js';
import { loadTankMemory, loadStartFuelMemory, loadStrategyMemory, loadTankLimitMemory, loadLenMemory } from '../../services/storage.js';

// ── Стратегия заезда: топливо и шины ─────────────────────────────
// UI-состояние блока стратегии (общее для разметки и обработчиков).
export const strategyState = {
    openId: null, // id сессии с раскрытым блоком стратегии
    tireForm: 'simple', // форма шин: 'simple' — пресеты словами, 'exact' — точные значения
    lenEditIds: new Set(), // id сессий с раскрытым редактором дистанции
    extraOpenIds: new Set(), // id сессий с раскрытыми «Ещё настройками»
};
export const STRATEGY_DEFAULTS = { lapTime: '', fpl: '', tank: 110, reserve: 1, wear: 0.8, minGrip: 80, mode: 'balanced', pitLoss: 25, refuelRate: 2.5, pitTires: 'together', tankPct: 100 };

// Глобальная память: баки машин (правки поля «Бак») и стартовое топливо Fixed серий.
export let tankMemory = loadTankMemory();
export let startFuelMemory = loadStartFuelMemory();
// Память темпа/расхода/бака по паре «машина + трасса» и BoP-лимит бака по сериям.
export let strategyMemory = loadStrategyMemory();
export let tankLimitMemory = loadTankLimitMemory();
// Память дистанции по серии и трассе: правка пользователя перекрывает календарь.
export let lenMemory = loadLenMemory();

// Fixed-серия расписания (стартовое топливо задаётся серией).
export function isFixedSeries(session) {
    if (!session || session.kind === 'training') return false;
    const s = findSeriesForSession(session);
    return !!(s && s.fixed);
}

// Ключ памяти стартового топлива: 'категория::серия' (только заезды серии).
export function startFuelKey(session) {
    if (!session || session.kind === 'training' || !session.series) return null;
    return `${session.category || ''}::${session.series}`;
}

// Ключ памяти дистанции: 'категория::серия::трасса' (только заезды серии).
export function lenKey(session) {
    if (!session || session.kind === 'training' || !session.series || !session.track) return null;
    return `${session.category || ''}::${session.series}::${session.track}`;
}

// Запомненная дистанция для пары «серия + трасса».
export function rememberedLen(session) {
    const key = lenKey(session);
    const m = key ? lenMemory[key] : null;
    if (!m) return null;
    if (m.unit === 'time' && Number(m.minutes) > 0) return { kind: 'time', minutes: Number(m.minutes) };
    if (Number(m.laps) > 0) return { kind: 'laps', laps: Number(m.laps) };
    return null;
}

// Откуда взята текущая дистанция: правка поля, память или календарь.
export function lenSource(session) {
    const st = session.strategy || {};
    if ((st.unit === 'time' && Number(st.minutes) > 0) || (st.unit === 'laps' && Number(st.laps) > 0)) return 'edited';
    return rememberedLen(session) ? 'remembered' : 'calendar';
}

// Текст дистанции для компактной строки и чеклиста.
export function fmtLen(len) {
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
export function fmtLapSec(sec) {
    const rounded = Math.round(sec * 1000) / 1000;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '');
}
export function lapTimeParts(str) {
    const t = parseLapTime(str);
    if (!isFinite(t) || t < 0) return { min: '', sec: '' };
    const m = Math.floor(t / 60);
    return { min: String(m), sec: fmtLapSec(t - m * 60) };
}
// Собираем части обратно в каноничный формат «M:SS.mmm».
// Секунды 60+ нормализуются: 0 и 83.456 → 1:23.456.
export function makeLapTime(minRaw, secRaw) {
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
export function cleanLapPart(part, value) {
    const s = String(value ?? '').replace(',', '.');
    if (part === 'min') return s.replace(/\D/g, '').slice(0, 2);
    let out = s.replace(/[^\d.]/g, '');
    const dot = out.indexOf('.');
    if (dot >= 0) out = out.slice(0, dot + 1) + out.slice(dot + 1).replace(/\./g, '');
    return out.slice(0, 6);
}

// Дистанция из правок пользователя, иначе — из памяти серии/трассы, иначе — из календаря.
export function strategyLen(session, trackLenStr) {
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
export function strategyOf(session, trackLenStr, fallbackTank) {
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
export function strategyFallbackTank(session) {
    if (session.car && tankMemory[session.car] != null) return Number(tankMemory[session.car]);
    return carTankLiters(session.car);
}
