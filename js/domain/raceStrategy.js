// Стратегия заезда: парсинг дистанции, расчёт топлива и шин по лучшим практикам.
// Чистые функции без DOM — используются из компонентов/sessions.js.

// Парсинг длины заезда из описания недели серии.
// '30 laps' → { kind:'laps', laps:30 }
// '20 mins' → { kind:'time', minutes:20 }
// 'H:8L C:10L F:30L' → { kind:'heat', heats:[{name:'H',laps:8},...] }
// '2.4 hours' → { kind:'time', minutes:144 }
export function parseRaceLength(str) {
    const s = String(str || '').trim();
    if (!s) return null;
    let m = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:laps?|круг)/i);
    if (m) return { kind: 'laps', laps: Math.round(parseFloat(m[1].replace(',', '.'))) };
    m = s.match(/^(\d+(?:[.,]\d+)?)\s*(min|mins|minutes|мин)/i);
    if (m) return { kind: 'time', minutes: parseFloat(m[1].replace(',', '.')) };
    m = s.match(/^(\d+(?:[.,]\d+)?)\s*(h|hr|hours?|ч)/i);
    if (m) return { kind: 'time', minutes: parseFloat(m[1].replace(',', '.')) * 60 };
    // Хит-формат: части вида 'H:8L', 'C:10L', 'F:30L'
    const heats = [...s.matchAll(/([A-Za-zА-Яа-я])\s*:\s*(\d+(?:[.,]\d+)?)\s*L/gi)]
        .map(x => ({ name: x[1].toUpperCase(), laps: Math.round(parseFloat(x[2].replace(',', '.'))) }));
    if (heats.length) return { kind: 'heat', heats };
    m = s.match(/^(\d+(?:[.,]\d+)?)$/);
    if (m) return { kind: 'laps', laps: Math.round(parseFloat(m[1].replace(',', '.'))) };
    return null;
}

// '1:42.5' | '102.5' → секунды (float). Некорректный ввод → NaN.
export function parseLapTime(str) {
    const s = String(str || '').trim().replace(',', '.');
    if (!s) return NaN;
    const m = s.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
    if (!m) return NaN;
    return (m[1] ? parseInt(m[1], 10) * 60 : 0) + parseFloat(m[2]);
}

// Секунды → '1:42.5'
export function fmtLapTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '';
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

// Секунды → '1:04:12' | '6:50:55' | '12:30'
export function fmtRaceTime(sec) {
    if (!isFinite(sec) || sec <= 0) return '—';
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

// Маска ввода темпа: приводит ввод к виду m:ss.t. Используется как fallback
// (программная нормализация), в UI темп вводится парой полей «мин/сек».
export function formatLapTimeMask(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // Готовая дробная форма секунд: '102.5' → '1:42.5'
    if (/^\d+[.,]\d$/.test(s)) {
        const v = parseFloat(s.replace(',', '.'));
        return isFinite(v) && v > 0 ? fmtLapTime(v) : '';
    }
    if (s.includes(':')) {
        // Посимвольная санитизация формы 'm:ss.t' — без дописывания нулей,
        // иначе курсор «съедает» вводимые цифры.
        let stage = 'm'; // m → s → t
        const d = { m: '', s: '', t: '' };
        for (const ch of s) {
            if (ch >= '0' && ch <= '9') {
                if (stage === 'm') { if (d.m.length < 2) { d.m += ch; if (d.m.length === 2) stage = 's'; } }
                else if (stage === 's') { if (d.s.length < 2) { d.s += ch; if (d.s.length === 2) stage = 't'; } }
                else if (d.t.length < 1) d.t += ch;
            } else if (ch === ':' && stage === 'm') stage = 's';
            else if ((ch === '.' || ch === ',') && stage !== 't') stage = 't';
            else break; // посторонний символ — остальное отбрасываем
        }
        const mm = d.m.replace(/^0+(?=\d)/, '') || '0';
        return `${mm}:${d.s}${stage === 't' ? '.' + d.t : ''}`;
    }
    if (/[.,]/.test(s)) return s.replace(/[^0-9.,]/g, ''); // ещё набирают — не трогаем
    // Только цифры: позиции [минуты][сек1][сек2][десятые]
    const d = s.replace(/\D/g, '');
    if (!d) return '';
    if (d.length <= 2) return d; // пользователь ещё набирает секунды
    const t = d.length >= 4 ? d[d.length - 1] : null;
    const ss = d.slice(d.length - 3, d.length - 1);
    const mm = d.slice(0, d.length - 3).replace(/^0+(?=\d)/, '') || '0';
    return `${mm}:${ss.padStart(2, '0')}${t !== null ? '.' + t : ''}`;
}

const DEFAULT_RESERVE_LAPS = 1; // запас топлива по умолчанию: +1 круг
// Смена комплекта колёс добавляет ко времени пит-стопа сверх заправки.
export const TIRE_CHANGE_LOSS = 10;

// Разбивка гонки на stint'ы по режиму стратегии.
// stintMax — максимальная длина stint'а (бак минус запас или ресурс шин).
// 'balanced' — равные stint'ы, минимум остановок;
// 'save' — максимальные stint'ы по лимиту, минимум стопов;
// 'aggressive' — на один стоп больше, машина легче.
export function distributeStints(laps, stintMax, mode) {
    if (!(laps > 0)) return [];
    if (laps <= stintMax) return [laps];
    let stints;
    if (mode === 'aggressive') {
        stints = Math.ceil(laps / stintMax) + 1;
    } else {
        stints = Math.ceil(laps / stintMax);
    }
    if (mode === 'save') {
        const arr = Array(stints).fill(stintMax);
        arr[stints - 1] = laps - stintMax * (stints - 1);
        if (arr[stints - 1] <= 0) { arr.pop(); arr[arr.length - 1] = stintMax; }
        return arr;
    }
    const base = Math.floor(laps / stints);
    const arr = Array(stints).fill(base);
    let rem = laps - base * stints;
    for (let i = 0; i < stints && rem > 0; i++, rem--) arr[i] += 1;
    return arr;
}

// Расчёт топлива.
// len: {kind:'laps'|'time'|'heat', ...}
// inp: {lapTime (сек), fpl, tank, mode, pitLoss (сек), reserve (кругов запаса),
//       tireLife (кругов жизни комплекта — для отметок смены шин и их времени),
//       startFuel (стартовая загрузка для Fixed серий: стинт 1 стартует с неё)}
// Возвращает null, если данных не хватает.
export function fuelPlan(len, inp) {
    const lapTime = Number(inp.lapTime);
    const fpl = Number(inp.fpl);
    const tank = Number(inp.tank);
    const pitLoss = Number(inp.pitLoss) || 0;
    const mode = inp.mode || 'balanced';
    // Запас: пусто/не задано → +1 круг; 0 — без запаса.
    const reserve = (inp.reserve == null || inp.reserve === '')
        ? DEFAULT_RESERVE_LAPS
        : Math.max(0, Math.floor(Number(inp.reserve) || 0));
    // Жизнь комплекта: Infinity — шины не считаем (износ не задан).
    const tireLife = Number(inp.tireLife) > 0 ? Math.floor(Number(inp.tireLife)) : Infinity;
    // Стартовая загрузка (Fixed серии): первый стинт стартует не с полного бака.
    const startFuelIn = Number(inp.startFuel);
    const fixedStart = isFinite(startFuelIn) && startFuelIn > 0 ? Math.min(tank, startFuelIn) : null;
    if (!len || !isFinite(lapTime) || lapTime <= 0 || !isFinite(fpl) || fpl <= 0 || !isFinite(tank) || tank <= 0) return null;

    // Режимы моделируют стиль езды: экономия — медленнее и экономнее,
    // агрессивно — быстрее и прожорливее.
    const MODE_ADJ = {
        balanced: { fpl: 1, lap: 1 },
        save: { fpl: 0.97, lap: 1.02 },
        aggressive: { fpl: 1.03, lap: 0.98 },
    };
    const adj = MODE_ADJ[mode] || MODE_ADJ.balanced;
    const fplEff = fpl * adj.fpl;
    const lapTimeEff = lapTime * adj.lap;

    let parts = []; // [{ name, laps }]
    if (len.kind === 'laps') parts = [{ name: 'Гонка', laps: len.laps }];
    // Таймовая гонка: круги округляем вверх — частичный круг тоже тратит топливо
    else if (len.kind === 'time') parts = [{ name: 'Гонка', laps: Math.ceil(len.minutes * 60 / lapTimeEff) }];
    else parts = len.heats.map(h => ({ ...h }));
    if (!parts.length || parts.some(p => !(p.laps > 0))) return null;

    const tankLaps = Math.floor(tank / fplEff); // кругов на полном баке
    if (!(tankLaps > 0)) return null;
    // Максимальный стинт: бак минус запас (запас нужен в конце стинта) и ресурс шин — что меньше.
    // n = min( floor(V/c − r), T )
    const stintMax = Math.max(1, Math.min(tankLaps - reserve, isFinite(tireLife) ? Math.floor(tireLife) : tankLaps - reserve));

    const per = parts.map(p => {
        const stintLapsArr = distributeStints(p.laps, stintMax, mode);
        const stops = stintLapsArr.length - 1;
        let cum = 0;
        // Симуляция топлива: запас заливается один раз, неиспользованный переходит дальше.
        // Старт: min(V, c·(n₁ + r)) или заданная загрузка; долив: max(0, c·(n_след + r) − остаток).
        // Если стартовая загрузка меньше нужного — недолив компенсируется на первом стопе.
        let leftover = 0;
        let tireAge = 0;
        const stints = stintLapsArr.map((laps, i) => {
            const from = cum + 1;
            cum += laps;
            const changeTires = i > 0 && (tireAge + laps > tireLife);
            const needStart = (laps + reserve) * fplEff;
            const startFuel = i === 0
                ? (fixedStart != null ? fixedStart : Math.min(tank, needStart))
                : leftover + Math.max(0, needStart - leftover);
            const refill = i === 0 ? 0 : Math.max(0, needStart - leftover);
            leftover = startFuel - laps * fplEff;
            const pitTime = i > 0 ? pitLoss + (changeTires ? TIRE_CHANGE_LOSS : 0) : 0;
            tireAge = changeTires ? laps : tireAge + laps;
            return {
                laps,
                from,
                to: cum,
                changeTires,
                pitTime,
                fill: Math.ceil(i === 0 ? startFuel : refill),
                endFuel: Math.ceil(leftover),
            };
        });
        const pitTimeTotal = stints.reduce((a, s) => a + s.pitTime, 0);
        // Цель по расходу, чтобы убрать один стоп: стинтов станет stops,
        // длина каждого ceil(L/S); на каждом нужно (длина + запас) топлива.
        const saveTarget = stops > 0 ? tank / (Math.ceil(p.laps / stops) + reserve) : null;
        return {
            name: p.name, laps: p.laps, need: p.laps * fplEff, stops, stints,
            stintLaps: stints[0] ? stints[0].laps : 0,
            fill: stints[0] ? stints[0].fill : 0,
            midFill: stints[1] ? stints[1].fill : null,
            saveTarget: isFinite(saveTarget) ? saveTarget : null,
            noStopPossible: stops === 1 && saveTarget < fplEff,
            pitTimeTotal,
        };
    });
    const totalLaps = per.reduce((a, p) => a + p.laps, 0);
    const totalFuel = per.reduce((a, p) => a + p.need, 0);
    const totalStops = per.reduce((a, p) => a + p.stops, 0);
    const totalPitTime = per.reduce((a, p) => a + p.pitTimeTotal, 0);
    const raceTime = totalLaps * lapTimeEff + totalPitTime;
    // Окно первого пит-стопа: от max(1, L − S·n) до n (раньше — не дотянем до финиша
    // на оставшихся стинтах, позже — упрёмся в лимит стинта); идеально — ровное деление.
    let pitWindow = null;
    const first = per.find(p => p.stops > 0);
    if (first) {
        const ideal = first.stints[0].to;
        pitWindow = {
            from: Math.max(1, first.laps - first.stops * stintMax),
            to: Math.min(stintMax, first.laps),
            ideal,
        };
        if (pitWindow.from > pitWindow.to) pitWindow = { from: ideal, to: ideal, ideal };
    }
    return { lapTime: lapTimeEff, fpl: fplEff, tank, tankLaps, stintMax, pitLoss, mode, reserve, startFuel: fixedStart, per, totalLaps, totalFuel, totalStops, totalPitTime, raceTime, pitWindow };
}

// Расчёт шин. fuelStintLaps — длина stint'а по топливу (для сравнения).
// inp: { wear (%/круг), minGrip (%) }
export function tirePlan(raceLaps, inp, fuelStintLaps) {
    const wear = Number(inp && inp.wear);
    const minGrip = Number(inp && inp.minGrip);
    if (!(raceLaps > 0) || !isFinite(wear) || wear <= 0 || !isFinite(minGrip)) return null;
    const grip = Math.min(Math.max(minGrip, 0), 100);
    const usable = 100 - grip;
    const stintLaps = Math.floor(usable / wear);
    if (!(stintLaps > 0)) {
        return { stintLaps: 0, sets: Infinity, changeEveryStop: true };
    }
    const sets = Math.ceil(raceLaps / stintLaps);
    // Шины живут дольше топливного stint'а — менять при остановках не нужно.
    const outlastFuel = isFinite(fuelStintLaps) && fuelStintLaps > 0 && stintLaps >= fuelStintLaps;
    return { stintLaps, sets, changeEveryStop: !outlastFuel && stintLaps < raceLaps };
}

// Спринт: короткая дистанция — бак и шины без остановок.
// Порог: ≤20 минут или ≤20 кругов (для хитов — вся дистанция).
export function isSprintRace(len) {
    if (!len) return false;
    if (len.kind === 'time') return len.minutes <= 20;
    if (len.kind === 'laps') return len.laps <= 20;
    if (len.kind === 'heat') return len.heats.reduce((a, h) => a + h.laps, 0) <= 20;
    return false;
}
