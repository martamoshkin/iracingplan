// Разметка блока «Стратегия заезда» и результатов расчёта.
import { esc, getNoun } from '../../core/utils.js';
import { icon } from '../../core/icons.js';
import { parseRaceLength, parseLapTime, fmtRaceTime, fuelPlan, tirePlan, isSprintRace, TIRE_CHANGE_LOSS } from '../../domain/raceStrategy.js';
import { strategyState, strategyOf, strategyLen, strategyFallbackTank, isFixedSeries, lenSource, fmtLen, lapTimeParts } from './strategyModel.js';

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
export function strategyResultsHtml(session, trackLenStr) {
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

// Сворачиваемый блок «Стратегия заезда»: маска темпа, слайдеры с числами,
// режим стратегии; расчёт обновляется мгновенно, без перерисовки списка.
export function sessionStrategyHtml(session, trackLenStr) {
    const st = strategyOf(session, trackLenStr, strategyFallbackTank(session));
    const len = parseRaceLength(trackLenStr);
    const isHeat = len && len.kind === 'heat';
    // Стартовое топливо показываем только для Fixed серий расписания.
    const seriesFixed = isFixedSeries(session);
    const open = strategyState.openId !== Number(session.id); // по умолчанию раскрыт, id — для сворачивания
    const id = Number(session.id);
    const summary = open ? '' : (st.lapTime
        ? `${esc(st.lapTime)}${st.fpl !== '' ? ` · ${esc(String(st.fpl))} л/кр` : ''}`
        : 'круг и расход не заданы');
    // Дистанция: компактная строка из календаря/памяти + раскрываемый редактор.
    const calLen = parseRaceLength(trackLenStr);
    const hasCalLen = !!calLen;
    const editLen = hasCalLen ? strategyState.lenEditIds.has(id) : true;
    const curLen = strategyLen(session, trackLenStr);
    const curSrc = lenSource(session);
    const curLenTxt = curLen ? fmtLen(curLen) : '';
    const sprint = !!curLen && isSprintRace(curLen);
    // Обязательные поля: подсвечиваем, пока не заполнены валидно (для спринта не нужны).
    const lapNeed = !sprint && !(parseLapTime(st.lapTime) > 0);
    const lapParts = lapTimeParts(st.lapTime);
    const fplNeed = !sprint && !(Number(st.fpl) > 0);
    const extraOpen = strategyState.extraOpenIds.has(id);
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
                            segBtn(strategyState.tireForm === 'simple', `setStrategyTireForm('simple')`, 'Просто', 'Пресеты словами')
                            + segBtn(strategyState.tireForm === 'exact', `setStrategyTireForm('exact')`, 'Точно', 'Точные значения ползунками'))}
                        ${strategyState.tireForm === 'simple' ? `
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
export function tireLifeHint(wear, minGrip, raceLaps) {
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
export function tireLifeLaps(st) {
    const w = Number(st.wear);
    const g = Math.min(100, Math.max(0, Number(st.minGrip)));
    if (!isFinite(w) || w <= 0 || !isFinite(g)) return Infinity;
    return Math.floor((100 - g) / w);
}

// Круги гонки для подсказки: круги, сумма хитов или минуты по темпу.
export function raceLapsOf(len, lapTimeStr) {
    if (!len) return null;
    if (len.kind === 'laps') return len.laps;
    if (len.kind === 'heat') return len.heats.reduce((a, h) => a + h.laps, 0);
    if (len.kind === 'time') {
        const lt = parseLapTime(lapTimeStr);
        return isFinite(lt) && lt > 0 ? Math.ceil(len.minutes * 60 / lt) : null;
    }
    return null;
}
