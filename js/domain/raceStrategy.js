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

// Разбивка гонки на stint'ы по режиму стратегии.
// reserve — запас топлива (круги сверх дистанции).
// 'balanced' — равные stint'ы, минимум остановок (+запас);
// 'save' — максимальные stint'ы по баку, минимум стопов;
// 'aggressive' — на один стоп больше, машина легче.
export function distributeStints(laps, tankLaps, mode, reserve = DEFAULT_RESERVE_LAPS) {
    if (!(laps > 0)) return [];
    if (laps <= tankLaps) return [laps];
    let stints;
    if (mode === 'save') {
        stints = Math.ceil(laps / tankLaps);
    } else if (mode === 'aggressive') {
        stints = Math.ceil((laps + reserve) / tankLaps) + 1;
    } else {
        stints = Math.ceil((laps + reserve) / tankLaps);
    }
    if (mode === 'save') {
        const arr = Array(stints).fill(tankLaps);
        arr[stints - 1] = laps - tankLaps * (stints - 1);
        if (arr[stints - 1] <= 0) { arr.pop(); arr[arr.length - 1] = tankLaps; }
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
// inp: {lapTime (сек), fpl, tank, mode, pitLoss (сек), reserve (кругов запаса)}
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
    if (!len || !isFinite(lapTime) || lapTime <= 0 || !isFinite(fpl) || fpl <= 0 || !isFinite(tank) || tank <= 0) return null;

    let parts = []; // [{ name, laps }]
    if (len.kind === 'laps') parts = [{ name: 'Гонка', laps: len.laps }];
    else if (len.kind === 'time') parts = [{ name: 'Гонка', laps: Math.floor(len.minutes * 60 / lapTime) }];
    else parts = len.heats.map(h => ({ ...h }));
    if (!parts.length || parts.some(p => !(p.laps > 0))) return null;

    const tankLaps = Math.floor(tank / fpl); // кругов на полном баке
    if (!(tankLaps > 0)) return null;

    const per = parts.map(p => {
        const need = p.laps * fpl;
        const stintLapsArr = distributeStints(p.laps, tankLaps, mode, reserve);
        const stops = stintLapsArr.length - 1;
        let cum = 0;
        const stints = stintLapsArr.map((laps, i) => {
            const from = cum + 1;
            cum += laps;
            return {
                laps,
                from,
                to: cum,
                fill: Math.ceil(Math.min(tank, laps * fpl + reserve * fpl)),
            };
        });
        // Цель по экономии, чтобы убрать один стоп (кратный бак укладывается в дистанцию)
        const saveTarget = tank * stops / (p.laps + reserve);
        return {
            name: p.name, laps: p.laps, need, stops, stints,
            stintLaps: stints[0] ? stints[0].laps : 0,
            fill: stints[0] ? stints[0].fill : 0,
            midFill: stints[1] ? stints[1].fill : null,
            saveTarget: isFinite(saveTarget) ? saveTarget : null,
            noStopPossible: stops === 1 && saveTarget < fpl,
        };
    });
    const totalLaps = per.reduce((a, p) => a + p.laps, 0);
    const totalFuel = per.reduce((a, p) => a + p.need, 0);
    const totalStops = per.reduce((a, p) => a + p.stops, 0);
    const raceTime = totalLaps * lapTime + totalStops * pitLoss;
    // Окно первого пит-стопа: вокруг точки ровного деления можно сдвигаться
    // в пределах запаса бака (tankLaps - длина stint'а).
    let pitWindow = null;
    const first = per.find(p => p.stops > 0);
    if (first) {
        const ideal = first.stints[0].to;
        const slack = tankLaps - first.stints[0].laps;
        pitWindow = {
            from: Math.max(1, ideal - Math.max(0, slack)),
            to: Math.min(tankLaps, first.laps, ideal + Math.max(0, slack)),
            ideal,
        };
        if (pitWindow.from > pitWindow.to) pitWindow = { from: ideal, to: ideal, ideal };
    }
    return { lapTime, fpl, tank, tankLaps, pitLoss, mode, reserve, per, totalLaps, totalFuel, totalStops, raceTime, pitWindow };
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
