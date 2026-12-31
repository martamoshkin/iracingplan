// Стратегия заезда: парсинг дистанции, расчёт топлива и шин по лучшим практикам.
// Чистые функции без DOM — используются из компонентов стратегии и списка сессий.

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

const DEFAULT_RESERVE_LAPS = 1; // запас топлива по умолчанию: +1 круг
// Смена комплекта колёс добавляет ко времени пит-стопа сверх заправки.
export const TIRE_CHANGE_LOSS = 10;

// Разбивка гонки на стинты: минимум остановок, равномерная разбивка.
// firstCap — отдельный лимит первого стинта (Fixed: стартовое топливо).
export function distributeStints(laps, stintMax, firstCap) {
    if (!(laps > 0)) return [];
    const cap1 = Math.max(1, Math.min(Number(firstCap) || stintMax, stintMax));
    if (laps <= cap1) return [laps];
    if (cap1 < stintMax) {
        // Первый стинт ограничен (Fixed): добираем минимумом стинтов по stintMax.
        const rest = laps - cap1;
        const stints = 1 + Math.ceil(rest / stintMax);
        const base = Math.floor(rest / (stints - 1));
        let rem = rest - base * (stints - 1);
        const arr = [cap1];
        for (let i = 1; i < stints; i++, rem--) arr.push(base + (rem > 0 ? 1 : 0));
        return arr;
    }
    const stints = Math.ceil(laps / stintMax);
    const base = Math.floor(laps / stints);
    let rem = laps - base * stints;
    const arr = [];
    for (let i = 0; i < stints; i++, rem--) arr.push(base + (rem > 0 ? 1 : 0));
    return arr;
}

// Расчёт топлива.
// len: {kind:'laps'|'time'|'heat', ...}
// inp: {lapTime (сек), fpl, tank, tankPct (BoP-лимит бака, %), mode, pitLoss (сек, лейн),
//       refuelRate (л/с; не задана — заправка учтена в лейне), pitTires ('together'|'sequential'),
//       reserve (кругов запаса), tireLife (кругов жизни комплекта),
//       startFuel (стартовая загрузка Fixed: ограничивает первый стинт)}
// Модель: запас заливается один раз и переносится между стинтами;
// стинт n = min(floor(V/c − r), T); Fixed: первый стинт ограничен стартовым топливом;
// гонка по времени — круги считаются итерациями с учётом стопов.
// Числа внутри — дробные, округление только при выводе.
export function fuelPlan(len, inp) {
    const lapTime = Number(inp.lapTime);
    const fpl = Number(inp.fpl);
    const pitLoss = Number(inp.pitLoss) || 0;
    const mode = inp.mode || 'balanced';
    // BoP-лимит бака серии, % от полного (100 — без ограничения).
    const pctIn = Number(inp.tankPct);
    const tankPct = isFinite(pctIn) && pctIn > 0 ? Math.min(100, pctIn) : 100;
    const tank = Number(inp.tank) * tankPct / 100;
    // Скорость залива, л/с. Не задана — время заправки уже учтено в пит-лейне.
    const rate = Number(inp.refuelRate);
    const refuelRate = isFinite(rate) && rate > 0 ? rate : 0;
    // Шины на стопе: параллельно заправке (стоп по более долгой операции) или по очереди.
    const pitTires = inp.pitTires === 'sequential' ? 'sequential' : 'together';
    // Запас: пусто/не задано → +1 круг; 0 — без запаса.
    const reserve = (inp.reserve == null || inp.reserve === '')
        ? DEFAULT_RESERVE_LAPS
        : Math.max(0, Math.floor(Number(inp.reserve) || 0));
    // Жизнь комплекта: Infinity — шины не считаем (износ не задан).
    const tireLife = Number(inp.tireLife) > 0 ? Math.floor(Number(inp.tireLife)) : Infinity;
    // Стартовая загрузка Fixed: первый стинт ограничен ею.
    const s0 = Number(inp.startFuel);
    const fixedStart = isFinite(s0) && s0 > 0 ? Math.min(tank, s0) : null;
    if (!len || !isFinite(lapTime) || lapTime <= 0 || !isFinite(fpl) || fpl <= 0 || !isFinite(tank) || tank <= 0) return null;

    // Режимы моделируют стиль езды: экономия — медленнее и экономнее,
    // агрессивно — быстрее и прожорливее. Разбивка stint'ов у всех одна —
    // с минимальным числом остановок.
    const MODE_ADJ = {
        balanced: { fpl: 1, lap: 1 },
        save: { fpl: 0.97, lap: 1.02 },
        aggressive: { fpl: 1.03, lap: 0.98 },
    };
    const adj = MODE_ADJ[mode] || MODE_ADJ.balanced;
    const fplEff = fpl * adj.fpl;
    const lapTimeEff = lapTime * adj.lap;

    // Дробное число кругов на баке; округляем только при выводе.
    const tankLaps = tank / fplEff;
    // Максимальный стинт: n = min(floor(V/c − r), T).
    const stintMax = Math.max(1, Math.min(
        Math.floor(tankLaps - reserve),
        isFinite(tireLife) ? Math.floor(tireLife) : Math.floor(tankLaps - reserve),
    ));
    // Fixed: первый стинт ограничен стартовой загрузкой (остаток ≥ r*c на финише).
    const firstCap = fixedStart != null ? Math.max(1, Math.floor(fixedStart / fplEff - reserve)) : stintMax;

    // Симуляция топлива одного разбиения. Запас заливается один раз,
    // неиспользованный переходит дальше: долив = max(0, c·(круги_след + r) − остаток).
    const simStints = (laps) => {
        const arr = distributeStints(laps, stintMax, firstCap);
        let cum = 0;
        let leftover = 0;
        let tireAge = 0;
        return arr.map((lapsI, i) => {
            const from = cum + 1;
            cum += lapsI;
            const changeTires = i > 0 && (tireAge + lapsI > tireLife);
            const needStart = (lapsI + reserve) * fplEff;
            const startFuel = i === 0
                ? (fixedStart != null ? fixedStart : Math.min(tank, needStart))
                : leftover + Math.max(0, needStart - leftover);
            const refill = i === 0 ? 0 : Math.max(0, needStart - leftover);
            leftover = startFuel - lapsI * fplEff;
            // Стоп = пит-лейн + заправка (долив / скорость залива) и/или шины.
            const fuelTime = refuelRate > 0 ? refill / refuelRate : 0;
            const tireTime = changeTires ? TIRE_CHANGE_LOSS : 0;
            const pitTime = i > 0
                ? pitLoss + (pitTires === 'sequential' ? fuelTime + tireTime : Math.max(fuelTime, tireTime))
                : 0;
            tireAge = changeTires ? lapsI : tireAge + lapsI;
            return {
                laps: lapsI,
                from,
                to: cum,
                changeTires,
                pitTime,
                fill: startFuel,   // топливо на старте стинта (дробное)
                refill,            // долив на стопе перед стинтом (дробное)
                endFuel: leftover, // остаток на финише стинта (дробное)
            };
        });
    };

    let parts = []; // [{ name, laps }]
    if (len.kind === 'laps') parts = [{ name: 'Гонка', laps: len.laps }];
    else if (len.kind === 'time') {
        // Таймовая гонка: круги с учётом стопов — итерациями, пока гонка
        // не уложится в отведённое время (ещё круг не успеваем).
        const target = len.minutes * 60;
        let laps = Math.max(1, Math.ceil(target / lapTimeEff));
        for (let i = 0; i < 12; i++) {
            const st = simStints(laps);
            const race = laps * lapTimeEff + st.reduce((a, s) => a + s.pitTime, 0);
            let next = laps;
            if (race + lapTimeEff <= target) next = laps + 1;
            else if (race > target) next = Math.max(1, laps - 1);
            if (next === laps) break;
            laps = next;
        }
        parts = [{ name: 'Гонка', laps }];
    }
    else parts = len.heats.map(h => ({ ...h }));
    if (!parts.length || parts.some(p => !(p.laps > 0))) return null;

    const per = parts.map(p => {
        const stints = simStints(p.laps);
        const stops = stints.length - 1;
        // Комплектов шин = смены + 1 (по фактическому возрасту комплекта).
        const sets = stints.filter(s => s.changeTires).length + 1;
        return {
            name: p.name, laps: p.laps, need: p.laps * fplEff, stops, stints,
            stintLaps: stints[0] ? stints[0].laps : 0,
            fill: stints[0] ? stints[0].fill : 0,
            sets,
            // Цель по расходу, чтобы убрать один стоп: стинтов станет stops,
            // длина каждого ceil(L/S); на каждом нужно (длина + запас) топлива.
            // Fixed: первый стинт ограничен стартовым топливом, остальные — полным баком.
            saveTarget: stops > 0
                ? (fixedStart != null
                    ? (Math.min(fixedStart, tank) + (stops - 1) * tank) / (p.laps + stops * reserve)
                    : tank / (Math.ceil(p.laps / stops) + reserve))
                : null,
            pitTimeTotal: stints.reduce((a, s) => a + s.pitTime, 0),
        };
    });
    const totalLaps = per.reduce((a, p) => a + p.laps, 0);
    const totalFuel = per.reduce((a, p) => a + p.need, 0);
    const totalStops = per.reduce((a, p) => a + p.stops, 0);
    const totalPitTime = per.reduce((a, p) => a + p.pitTimeTotal, 0);
    const totalSets = per.reduce((a, p) => a + p.sets, 0);
    const raceTime = totalLaps * lapTimeEff + totalPitTime;
    // Окно первого пит-стопа: от max(1, L − S·n) до min(n, L−1);
    // идеально — ровное деление по баку.
    let pitWindow = null;
    const first = per.find(p => p.stops > 0);
    if (first) {
        const ideal = first.stints[0].to;
        // Верхняя граница окна — реальный максимум первого стинта: у Fixed он
        // ограничен стартовым топливом (firstCap), а не только полным баком.
        const firstMax = Math.min(firstCap, stintMax);
        const to = Math.min(firstMax, Math.max(1, first.laps - 1));
        pitWindow = {
            from: Math.max(1, first.laps - first.stops * stintMax),
            to,
            ideal,
        };
        if (pitWindow.from > pitWindow.to) pitWindow = { from: ideal, to: ideal, ideal };
    }
    return {
        lapTime: lapTimeEff, fpl: fplEff, tank, tankPct, tankLaps,
        stintMax, firstCap, pitLoss, refuelRate, pitTires, mode, reserve,
        per, totalLaps, totalFuel, totalStops, totalSets, totalPitTime, raceTime, pitWindow,
    };
}

// Расчёт шин. fuelStintLaps — длина стинта по топливу (для сравнения).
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
    // Шины живут дольше топливного стинта — менять при остановках не нужно.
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
