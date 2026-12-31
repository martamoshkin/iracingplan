// Тесты расчёта стратегии заезда (js/domain/raceStrategy.js).
// Запуск: node --test tests/raceStrategy.test.js — если установлен Node.
// Здесь Node нет, поэтому тесты прогоняются JXA-раннером (osascript):
//   osascript -l JavaScript tests/run.jxa.js
import { fuelPlan, distributeStints } from '../js/domain/raceStrategy.js';

export function run(plan = fuelPlan, dist = distributeStints) {
    const fails = [];
    const ok = (cond, name) => { if (!cond) fails.push(name); };
    const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

    // ── Кейсы из спецификации ──────────────────────────────────────
    // L=35, c=1.7945, V=88, r=1, T=25: 1 стоп, окно 10–25.
    {
        const fp = plan({ kind: 'laps', laps: 35 },
            { lapTime: 100, fpl: 1.7945, tank: 88, reserve: 1, tireLife: 25, pitLoss: 25 });
        ok(fp && fp.totalStops === 1, 'L35: один стоп');
        ok(fp && fp.pitWindow && fp.pitWindow.from === 10 && fp.pitWindow.to === 25, 'L35: окно 10–25');
    }
    // L=75, c=3.2, V=88, r=1, T=25: 2 стопа.
    {
        const fp = plan({ kind: 'laps', laps: 75 },
            { lapTime: 100, fpl: 3.2, tank: 88, reserve: 1, tireLife: 25, pitLoss: 25 });
        ok(fp && fp.totalStops === 2, 'L75: два стопа');
    }
    // L=50, c=3, V=78, r=2, без лимита шин: 2 стопа.
    {
        const fp = plan({ kind: 'laps', laps: 50 },
            { lapTime: 100, fpl: 3, tank: 78, reserve: 2, pitLoss: 25 });
        ok(fp && fp.totalStops === 2, 'L50: два стопа');
    }
    // L=70, c=1.854, V=110, r=1, T=25: 2 стопа, 3 комплекта.
    {
        const fp = plan({ kind: 'laps', laps: 70 },
            { lapTime: 100, fpl: 1.854, tank: 110, reserve: 1, tireLife: 25, pitLoss: 25 });
        ok(fp && fp.totalStops === 2, 'L70: два стопа');
        ok(fp && fp.totalSets === 3, 'L70: три комплекта (смены + 1)');
    }
    // Инвариант: ни на одном финише стинта остаток не меньше c*r.
    {
        const fp = plan({ kind: 'laps', laps: 60 },
            { lapTime: 90, fpl: 3.2, tank: 88, reserve: 1, tireLife: 25, pitLoss: 25 });
        ok(fp && fp.per[0].stints.every(s => s.endFuel >= 3.2 * 1 - 1e-6), 'инвариант: остаток ≥ c*r');
    }

    // ── Новое поведение ────────────────────────────────────────────
    // Fixed: первый стинт ограничен стартовым топливом, инвариант запаса.
    {
        const fp = plan({ kind: 'laps', laps: 40 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, startFuel: 30, pitLoss: 20 });
        ok(fp && fp.per[0].stints[0].laps <= 9, 'Fixed: первый стинт ≤ floor(S0/c − r)');
        ok(fp && fp.per[0].stints.every(s => s.endFuel >= 3 - 1e-6), 'Fixed: инвариант запаса');
        // Окно первого пита не может выходить за максимум первого стинта Fixed.
        ok(fp && fp.pitWindow && fp.pitWindow.to <= 9, 'Fixed: окно пита ≤ лимита старта');
        ok(fp && fp.pitWindow && fp.pitWindow.from === 8 && fp.pitWindow.to === 9 && fp.pitWindow.ideal === 9,
            'Fixed: окно пита 8–9, идеал 9');
    }
    // Open: стартовое топливо не задано — полный бак и равномерная разбивка.
    {
        const fp = plan({ kind: 'laps', laps: 40 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20 });
        ok(fp && fp.totalStops === 1, 'Open: один стоп');
        ok(fp && fp.per[0].stints[0].laps === 20, 'Open: равномерные стинты 20/20');
        ok(fp && fp.pitWindow && fp.pitWindow.from === 8 && fp.pitWindow.to === 32 && fp.pitWindow.ideal === 20,
            'Open: окно пита 8–32, идеал 20');
    }
    // Open с большим стартовым топливом не отличается от полного бака;
    // startFuel=0 в модели означает «не задано» (полный бак).
    {
        const base = { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20 };
        const open = plan({ kind: 'laps', laps: 40 }, base);
        const bigStart = plan({ kind: 'laps', laps: 40 }, { ...base, startFuel: 120 });
        const zeroStart = plan({ kind: 'laps', laps: 40 }, { ...base, startFuel: 0 });
        ok(open && bigStart && bigStart.totalStops === open.totalStops
            && JSON.stringify(bigStart.per[0].stints.map(s => s.laps)) === JSON.stringify(open.per[0].stints.map(s => s.laps)),
            'Fixed с полным стартом = Open');
        ok(open && zeroStart && zeroStart.totalStops === open.totalStops
            && zeroStart.per[0].stints[0].laps === open.per[0].stints[0].laps,
            'startFuel=0 = Open (полный бак)');
    }
    // Fixed в таймовой гонке: первый стинт ограничен стартом, круги считаются с учётом стопа.
    {
        const fp = plan({ kind: 'time', minutes: 30 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, startFuel: 30, pitLoss: 20 });
        ok(fp && fp.per[0].stints[0].laps <= 9, 'Fixed time: первый стинт ≤ лимита старта');
        ok(fp && fp.per[0].stints.every(s => s.endFuel >= 3 - 1e-6), 'Fixed time: инвариант запаса');
        ok(fp && fp.raceTime <= 1800 && fp.raceTime + 90 > 1800, 'Fixed time: круги с учётом стопа');
    }
    // «Агрессивно» без принудительного +1: стопов не больше, чем у balanced.
    {
        const base = { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20 };
        const b = plan({ kind: 'laps', laps: 80 }, { ...base, mode: 'balanced' });
        const a = plan({ kind: 'laps', laps: 80 }, { ...base, mode: 'aggressive' });
        ok(b && a && a.totalStops <= b.totalStops, 'Агрессивно: без +1 стопа');
    }
    // Пит-стоп: лейн + время залива (долив / скорость), шины параллельно.
    {
        const fp = plan({ kind: 'laps', laps: 40 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20, refuelRate: 2, pitTires: 'together' });
        const s2 = fp && fp.per[0].stints[1];
        ok(s2 && close(s2.pitTime, 20 + Math.max(s2.refill / 2, 0)), 'Пит: лейн + max(залив, шины)');
    }
    // Пит-стоп по очереди: заправка + смена шин суммируются.
    {
        const fp = plan({ kind: 'laps', laps: 40 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20, refuelRate: 2, pitTires: 'sequential', tireLife: 10 });
        const s2 = fp && fp.per[0].stints[1];
        ok(s2 && s2.changeTires && close(s2.pitTime, 20 + s2.refill / 2 + 10), 'Пит по очереди: лейн + залив + шины');
    }
    // Гонка по времени: круги с учётом стопов (итерации).
    {
        const fp = plan({ kind: 'time', minutes: 60 },
            { lapTime: 90, fpl: 3, tank: 100, reserve: 1, pitLoss: 20, refuelRate: 2 });
        const race = fp.totalLaps * 90 + fp.totalPitTime;
        ok(race <= 3600 && race + 90 > 3600, 'Time: круги с учётом стопов');
    }
    // BoP: ограничение бака в % сужает расчётный бак.
    {
        const fp = plan({ kind: 'laps', laps: 30 },
            { lapTime: 90, fpl: 3, tank: 100, tankPct: 50, reserve: 1, pitLoss: 20 });
        ok(fp && close(fp.tank, 50), 'BoP: бак 50 %');
    }
    // Равномерная разбивка без лишних стинтов.
    {
        ok(JSON.stringify(dist(70, 25)) === JSON.stringify([24, 23, 23]), 'разбивка 70/25 → [24,23,23]');
        ok(JSON.stringify(dist(35, 25)) === JSON.stringify([18, 17]), 'разбивка 35/25 → [18,17]');
    }
    return fails;
}

// Автозапуск под Node (в этой среде Node нет — используется JXA-раннер).
if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const fails = run();
    if (fails.length) {
        console.error('FAIL:\n' + fails.map(f => '  - ' + f).join('\n'));
        process.exit(1);
    }
    console.log('All strategy tests passed');
}
