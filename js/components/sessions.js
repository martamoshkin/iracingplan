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
import { parseRaceLength, parseLapTime, fmtLapTime, fmtRaceTime, fuelPlan, tirePlan, isSprintRace, TIRE_CHANGE_LOSS } from '../domain/raceStrategy.js';
import { carTankLiters } from '../domain/carSpecs.js';
import { renderCalendar } from './calendar.js';
import { saveSessions } from '../services/storage.js';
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
let strategyView = 'full'; // вид расчёта: 'full' — с цифрами, 'simple' — просто словами
let strategyTireForm = 'simple'; // форма шин: 'simple' — пресеты словами, 'exact' — ползунки
const STRATEGY_DEFAULTS = { lapTime: '', fpl: '', tank: 110, reserve: 1, wear: 0.8, minGrip: 80, mode: 'balanced', pitLoss: 25 };

// Заливка трека слайдера до текущего значения (CSS-переменная --fill).
function updateRangeFill(el) {
    if (!el || el.type !== 'range') return;
    const min = Number(el.min) || 0;
    const max = Number(el.max) || 100;
    const v = Math.min(max, Math.max(min, Number(el.value) || min));
    el.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
}

// Дистанция из правок пользователя, иначе — из данных недели серии.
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
    return parseRaceLength(trackLenStr);
}

// Настройки стратегии сессии: сохранённые + дефолты из длины заезда и бака машины.
// Порядок приоритета бака: правка пользователя → таблица/последнее значение этой машины → 110 л.
function strategyOf(session, trackLenStr, fallbackTank) {
    const st = { ...STRATEGY_DEFAULTS, ...(session.strategy || {}) };
    const len = parseRaceLength(trackLenStr);
    if (!st.unit) st.unit = len ? (len.kind === 'time' ? 'time' : len.kind === 'heat' ? 'heat' : 'laps') : 'laps';
    if (st.laps == null) {
        if (len && len.kind === 'laps') st.laps = len.laps;
        if (len && len.kind === 'heat') st.laps = len.heats.reduce((a, h) => a + h.laps, 0);
    }
    if (st.minutes == null && len && len.kind === 'time') st.minutes = len.minutes;
    if (session.strategy && session.strategy.tank != null && session.strategy.tank !== '') {
        st.tank = Number(session.strategy.tank);
    } else if (fallbackTank != null) {
        st.tank = fallbackTank;
    }
    return st;
}

// Стартовый бак: сохранённое значение той же машины в других заездах,
// иначе таблица характеристик, иначе 110 л.
function strategyFallbackTank(session) {
    const mine = [...store.sessions]
        .filter(s => s.car === session.car && s.strategy && s.strategy.tank != null && s.strategy.tank !== '' && String(s.id) !== String(session.id))
        .pop();
    if (mine) return Number(mine.strategy.tank);
    return carTankLiters(session.car);
}

// Строка-результат/рекомендация расчёта стратегии.
function strategyResultsHtml(session, trackLenStr) {
    const st = strategyOf(session, trackLenStr, strategyFallbackTank(session));
    const len = strategyLen(session, trackLenStr);
    const chip = (ic, text, cls = '') => `<span class="strat-chip${cls ? ' ' + cls : ''}">${icon(ic)} ${text}</span>`;
    const line = (ic, html) => `<div class="strat-line">${icon(ic)}<span class="strat-line-text">${html}</span></div>`;
    if (!len) return `<div class="strat-hint">Укажите дистанцию заезда — круги или минуты.</div>`;
    if (isSprintRace(len)) {
        return `<div class="strat-note">${icon('zap')} Спринт: старт с полным баком, шин хватает на всю дистанцию — остановки не планируются.</div>`;
    }
    const lapTime = parseLapTime(st.lapTime);
    if (!isFinite(lapTime) || !(Number(st.fpl) > 0)) {
        return `<div class="strat-hint">${icon('info')} Заполните «Темп» и «Расход» ниже — расчёт стопов, топлива и шин появится здесь.</div>`;
    }
    const fp = fuelPlan(len, { ...st, lapTime, tireLife: tireLifeLaps(st) });
    if (!fp) return `<div class="strat-hint">Не удалось рассчитать — проверьте дистанцию, круг и расход.</div>`;
    const fmtN = n => { const x = Number(n); return Number.isInteger(x) ? String(x) : x.toFixed(1); };
    const fmtDelta = s => { s = Math.round(s); return Math.abs(s) >= 60 ? fmtRaceTime(Math.abs(s)) : `${Math.abs(s)} с`; };
    const kr = n => `${n} ${getNoun(n, 'круг', 'круга', 'кругов')}`;
    const MODE_NAMES = { balanced: 'Сбалансированно', save: 'Экономия', aggressive: 'Агрессивно' };
    const modeLabel = MODE_NAMES[fp.mode] || '';
    const reserveN = Math.max(0, Math.floor(Number(fp.reserve) || 0));
    const reserveTxt = reserveN ? `+${reserveN} ${getNoun(reserveN, 'круг', 'круга', 'кругов')}` : '';
    // Крупные цифры результата
    const fuelMin = Math.ceil(fp.totalFuel); // без запаса
    const fuelRes = Math.ceil(fp.totalFuel + reserveN * fp.fpl); // с запасом
    let html = `<div class="strat-stats">
        <div class="strat-stat"><small>${icon('route')} Кругов</small><b>${fp.totalLaps}</b></div>
        <div class="strat-stat"><small>${icon('wrench')} Стопов</small><b>${fp.totalStops}</b></div>
        <div class="strat-stat"><small>${icon('clock')} Время гонки</small><b>${fmtRaceTime(fp.raceTime)}</b></div>
        <div class="strat-stat accent"><small>${icon('gauge')} Топливо</small><b>${fuelRes}<i>л</i></b>${reserveN ? `<small class="alt" title="Минимум без запаса">${fuelMin} л без запаса</small>` : ''}</div>
    </div>`;
    // Окно первого пит-стопа: раньше — не хватит бака до финиша, позже — первого бака до окна.
    if (fp.pitWindow) {
        const w = fp.pitWindow;
        html += `<div class="strat-window">
            <small>Окно первого пит-стопа</small>
            <div class="strat-window-row">
                <span><b>кр. ${w.from}</b> — <b>кр. ${w.to}</b></span>
                <span class="ideal">идеально: <b>кр. ${w.ideal}</b></span>
            </div>
        </div>`;
    }
    // Таймлайн гонки: полоса-градиент по длине stint'ов, зона окна стопа и идеальная точка.
    const stopLaps = [];
    fp.per.forEach(p => p.stints.forEach((s, i) => { if (i < p.stints.length - 1) stopLaps.push(s.to); }));
    // сегменты — жёсткие стопы градиента, чтобы оверлеи в % совпадали с границами
    const tlCols = ['var(--tl-first)', 'var(--tl-b)', 'var(--tl-a)'];
    let acc = 0;
    const grads = [];
    let idx = 0;
    fp.per.forEach(p => p.stints.forEach((s) => {
        const from = (acc / fp.totalLaps * 100).toFixed(2), to = ((acc + s.laps) / fp.totalLaps * 100).toFixed(2);
        grads.push(`${tlCols[idx % 3]} ${from}% ${to}%`);
        acc += s.laps;
        idx += 1;
    }));
    let tl = `<div class="strat-timeline"><div class="tl-track" style="background:linear-gradient(90deg, ${grads.join(', ')})">`;
    if (fp.pitWindow) {
        const w = fp.pitWindow;
        const pc = x => (x / fp.totalLaps * 100).toFixed(2);
        tl += `<div class="tl-window" style="left:${pc(w.from - 1)}%;width:${pc(w.to - w.from + 1)}%" title="Окно стопа: кр. ${w.from}–${w.to}"></div>`;
        tl += `<div class="tl-ideal" style="left:${pc(w.ideal - 0.5)}%" title="Идеальный стоп: кр. ${w.ideal}"></div>`;
    }
    tl += `</div><div class="tl-marks"><span class="tl-mark start">старт</span>`;
    stopLaps.forEach(l => { tl += `<span class="tl-mark stop" style="left:${(l / fp.totalLaps * 100).toFixed(2)}%">↓ ${l}</span>`; });
    tl += `<span class="tl-mark fin">финиш · ${fp.totalLaps}</span></div></div>`;
    html += tl;
    let rows = [chip('timer', `Бак: ${kr(fp.tankLaps)}`), chip('gauge', `Режим: ${modeLabel}`)];
    // Шины считаем до таблицы: отметки о смене нужны в строках пит-стопов.
    const fuelStint = fp.per.length === 1 ? fp.per[0].stintLaps : null;
    const tp = tirePlan(fp.totalLaps, st, fuelStint);
    // Планы всех режимов: для блока потерь и упрощённого совета.
    const modePlans = ['balanced', 'save', 'aggressive']
        .map(m => (m === fp.mode ? fp : fuelPlan(len, { ...st, lapTime, tireLife: tireLifeLaps(st), mode: m })))
        .filter(Boolean);
    // Переключатель вида: с цифрами / просто словами.
    const viewToggle = `<div class="strat-view">
        <button type="button" class="strat-view-btn${strategyView === 'full' ? ' on' : ''}" onclick="setStrategyView('full')">С цифрами</button>
        <button type="button" class="strat-view-btn${strategyView === 'simple' ? ' on' : ''}" onclick="setStrategyView('simple')">Просто</button>
    </div>`;
    // Упрощённый вывод: только суть, без чисел.
    const simpleLines = (() => {
        const parts = [];
        const stopPhrase = n => {
            if (n === 0) return 'без остановок';
            if (n > 4) return 'много остановок';
            const words = { 1: 'один пит-стоп', 2: 'два пит-стопа', 3: 'три пит-стопа', 4: 'четыре пит-стопа' };
            return words[n];
        };
        parts.push(line('route', `<b>${stopPhrase(fp.totalStops).replace(/^./, c => c.toUpperCase())}</b>${fp.totalStops ? ' — так делит дистанцию бак' : ' — бака и шин хватает на всю гонку'}.`));
        if (fp.pitWindow) {
            const slack = fp.pitWindow.to - fp.pitWindow.from;
            parts.push(line('clock', slack > 2
                ? `Стоп — в середине первого отрезка: окно гибкое, можно уйти раньше или позже.`
                : `Стоп делаем строго по плану — бак даёт мало манёвра.`));
        }
        const p0 = fp.per[0];
        if (p0) {
            parts.push(line('gauge', p0.fill >= fp.tank * 0.97
                ? `Стартуем с полным баком.`
                : `Стартуем с неполным баком — машина легче.`));
        }
        if (reserveN > 0) parts.push(line('circle-check', `В бак заложен запас топлива на случай лишнего круга.`));
        if (tp) {
            parts.push(tp.stintLaps >= fp.totalLaps
                ? line('circle-check', `Шины довезут без смен.`)
                : tp.changeEveryStop
                    ? line('refresh-cw', `Шины меняем при каждом стопе.`)
                    : line('circle-check', `Шины держат весь отрезок — на стопах не трогаем.`));
        }
        const best = modePlans.reduce((a, b) => (b.totalStops < a.totalStops ? b : a), modePlans[0]);
        if (best && best.totalStops < fp.totalStops) {
            parts.push(line('sparkles', `Совет: режим «${MODE_NAMES[best.mode]}» уберёт остановку.`));
        }
        return parts.join('');
    })();
    // Разбивка по stint'ам
    let tbl = `<div class="strat-table">`;
    for (const p of fp.per) {
        if (fp.per.length > 1) tbl += `<div class="strat-thead">${icon('flame')} Часть ${esc(p.name)}</div>`;
        p.stints.forEach((s, i) => {
            const nxt = p.stints[i + 1];
            const fuelPct = Math.min(100, Math.round(s.fill / fp.tank * 100));
            tbl += `<div class="strat-tr" style="--fuel: ${fuelPct}%">
                <span class="strat-tn">${i + 1}</span>
                <span class="strat-laps">${s.changeTires ? `<span class="strat-tire" title="На этом стопе меняем шины — стоп дольше">${icon('refresh-cw')}</span>` : ''}<b>${s.from}–${s.to}</b><small>${kr(s.laps)}</small></span>
                <span class="strat-fuel"><b>${i ? '+' : '~'}${s.fill} л</b>${reserveN ? `<small title="Минимум без запаса — если каждый круг пройдёт без потерь">без запаса ${Math.ceil(s.laps * fp.fpl)} л</small>` : ''}</span>
            </div>`;
            if (nxt) {
                const tireTxt = tp ? ` · ${nxt.changeTires ? `со сменой шин (~${fp.pitLoss} + ~${TIRE_CHANGE_LOSS} с)` : 'шины те же'}` : '';
                tbl += `<div class="strat-pit${nxt.changeTires ? ' change' : ''}">${icon('wrench')} пит-стоп ${i + 1} · ~${nxt.pitTime} с${tireTxt}</div>`;
            }
        });
    }
    tbl += `</div>`;
    // Ключевой план: сколько лить на старте и на стопах.
    let planLines = '';
    // Второстепенные детали: режимы, чипы, шины, граничные варианты.
    let lines = '';
    for (const p of fp.per) {
        if (p.stops === 0) {
            planLines += line('circle-check', `Бак укладывается в дистанцию${reserveN ? ` с запасом ${reserveTxt}` : ' без запаса'} — заправьте <b>~${p.fill} л</b> и экономить не нужно.`);
        } else {
            const reserveFuel = reserveN * st.fpl;
            const fillTxt = p.stops === 1
                ? `старт <b>~${p.fill} л</b>, на стопе долить <b>~${Math.ceil(p.need + reserveFuel - p.fill)} л</b>`
                : `на каждом стопе доливать <b>~${p.midFill} л</b>${reserveN ? ` (запас ${reserveTxt})` : ''}`;
            planLines += line('gauge', `<b>План питания</b>: ${fillTxt}.`);
            if (fp.mode === 'aggressive') {
                planLines += line('info', `Режим «Агрессивно»: на один стоп больше нужного — машина легче на каждом отрезке, но каждая остановка стоит времени.`);
            }
            if (p.noStopPossible) {
                lines += line('sparkles', `Пограничный вариант: можно <b>без остановки</b>, если довести расход до <b>≤ ${p.saveTarget.toFixed(2)} л/круг</b> (сейчас ${fmtN(st.fpl)}).`);
            } else if (fp.mode !== 'save' && p.saveTarget && p.saveTarget > Number(st.fpl) * 0.9) {
                lines += line('info', `До отказа от стопа недалеко: цель по расходу <b>≤ ${p.saveTarget.toFixed(2)} л/круг</b> (сейчас ${fmtN(st.fpl)}).`);
            }
        }
    }
    // Примерные потери времени по каждому режиму: остановки × потеря на пит-стопе.
    let modesHtml = '';
    if (modePlans.some(mp => mp.totalStops > 0)) {
        modesHtml = `<div class="strat-modes"><div class="strat-modes-title">${icon('timer')} Потери на пит-стопах по режимам</div>`;
        for (const mp of modePlans) {
            const cur = mp.mode === fp.mode;
            const stopsTxt = mp.totalStops
                ? `${mp.totalStops} ${getNoun(mp.totalStops, 'стоп', 'стопа', 'стопов')} · ~${fmtDelta(mp.totalPitTime)}`
                : 'без стопов';
            let dTxt = '';
            if (!cur) {
                const d = Math.round(mp.totalPitTime - fp.totalPitTime);
                dTxt = d < 0 ? ` · быстрее на ${fmtDelta(-d)}` : d > 0 ? ` · дольше на ${fmtDelta(d)}` : '';
            }
            modesHtml += `<div class="strat-mode-row${cur ? ' cur' : ''}"><span>${MODE_NAMES[mp.mode]}${cur ? ' · текущий' : ''}</span><b>${stopsTxt}${dTxt}</b></div>`;
        }
        modesHtml += `</div>`;
    }
    // Шины: рекомендации (расчёт tp выполнен выше, перед таблицей).
    if (tp) {
        rows.push(chip('circle-dot', tp.stintLaps ? `Шины: до ${kr(tp.stintLaps)}` : 'Шины: износ быстрый'));
        if (isFinite(tireLifeLaps(st)) && tireLifeLaps(st) < fp.tankLaps) {
            lines += line('triangle-alert', `Ставки ограничены шинами: не больше ${kr(tireLifeLaps(st))} на комплекте при баке на ${kr(fp.tankLaps)} — стопов больше минимума по топливу.`);
        }
        if (!tp.stintLaps) {
            lines += line('triangle-alert', `Износ ${fmtN(st.wear)} %/круг — шины «умирают» до порога ${st.minGrip} %. Уменьшите темп или меняйте комплекты.`);
        } else if (tp.stintLaps >= fp.totalLaps) {
            lines += line('circle-check', `<b>Шины без смен</b>: износ укладывается в дистанцию (порог ${st.minGrip} % достигается на ${tp.stintLaps}-м круге).`);
        } else if (!tp.changeEveryStop) {
            lines += line('refresh-cw', `<b>Шины меняйте не на каждом стопе</b>: комплект держит ${kr(tp.stintLaps)} — точки смен отмечены в плане выше. Комплектов на гонку: ${tp.sets}.`);
        } else {
            lines += line('refresh-cw', `<b>Меняйте шины при каждой остановке</b>: держат ${kr(tp.stintLaps)} против ${fuelStint ? `${fuelStint} по топливу` : `топливного stint-а`}. Комплектов на гонку: ${tp.sets}.`);
        }
    }
    // Второстепенный блок: потери по режимам, чипы-сводки, шины и граничные варианты.
    const secondary = [
        modesHtml,
        rows.length ? `<div class="strat-chips">${rows.join('')}</div>` : '',
        lines,
    ].filter(Boolean).join('');
    if (strategyView === 'simple') {
        return `${viewToggle}<div class="strat-simple">${simpleLines}</div>`;
    }
    return `${viewToggle}${html}${tbl}${planLines ? `<div class="strat-plan">${planLines}</div>` : ''}${secondary ? `<div class="strat-secondary"><div class="strat-secondary-label">${icon('list-todo')} Детали расчёта</div>${secondary}</div>` : ''}`;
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
    const open = strategyOpenId !== Number(session.id); // по умолчанию раскрыт, id — для сворачивания
    const id = Number(session.id);
    // Темп круга разбирается на «мин» и «сек» для удобного ввода
    const lapSecs = parseLapTime(st.lapTime);
    const lapMin = isFinite(lapSecs) && st.lapTime ? Math.floor(lapSecs / 60) : '';
    const lapSec = isFinite(lapSecs) && st.lapTime ? Number((lapSecs - lapMin * 60).toFixed(1)) : '';
    const summary = open ? '' : (st.lapTime
        ? `${esc(st.lapTime)}${st.fpl !== '' ? ` · ${esc(String(st.fpl))} л/кр` : ''}`
        : 'круг и расход не заданы');
    // Слайдер + число в связке: двигаете ползунок или вводите число — синхронно.
    // Единая строка: подпись | ползунок | число. Заливка трека — через --fill.
    const fill = (val, min, max) => {
        const v = Math.min(max, Math.max(min, Number(val) || min));
        return `--fill: ${(((v - min) / (max - min)) * 100).toFixed(1)}%;`;
    };
    const slider = (field, val, min, max, step, unit, label, title) => `
        <label class="strat-row" title="${title}">
            <span class="strat-lbl">${label}</span>
            <input type="range" min="${min}" max="${max}" step="${step}" value="${val === '' || val == null ? min : val}" style="${fill(val, min, max)}" oninput="onStrategyInput(${id}, '${field}', this.value, this)">
            <span class="strat-input"><input type="number" inputmode="decimal" value="${val === '' || val == null ? '' : val}" step="${step}" min="${min}" onclick="event.stopPropagation()" oninput="onStrategyInput(${id}, '${field}', this.value, this)"><i>${unit}</i></span>
        </label>`;
    const modeBtn = (mode, label, title) => `<button type="button" class="strat-mode-btn${st.mode === mode ? ' on' : ''}" onclick="setStrategyMode(${id}, '${mode}')" title="${title}">${label}</button>`;
    return `
        <div class="sd-strategy" onclick="event.stopPropagation()">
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
                        ${isHeat ? `
                        <div class="strat-heat">${icon('flame')} Хит-формат: ${len.heats.map(h => `${esc(h.name)} — ${h.laps} кр`).join(' · ')}. Считаем по сумме кругов; правьте поле, если нужно.</div>
                        ${slider('laps', st.laps, 3, 200, 1, 'кр', 'Всего кругов', 'Всего кругов во всех частях')}` : `
                        <label class="strat-row" title="${st.unit === 'time' ? 'Длительность гонки в минутах' : 'Кругов в гонке'}">
                            <span class="strat-unit">
                                <button type="button" class="strat-unit-btn${st.unit !== 'time' ? ' on' : ''}" onclick="setStrategyLenUnit(${id}, 'laps')">Круги</button>
                                <button type="button" class="strat-unit-btn${st.unit === 'time' ? ' on' : ''}" onclick="setStrategyLenUnit(${id}, 'time')">Минуты</button>
                            </span>
                            ${st.unit === 'time'
                                ? `<input type="range" min="5" max="240" step="5" value="${st.minutes || 5}" style="${fill(st.minutes, 5, 240)}" oninput="onStrategyInput(${id}, 'minutes', this.value, this)">`
                                : `<input type="range" min="3" max="200" step="1" value="${st.laps || 3}" style="${fill(st.laps, 3, 200)}" oninput="onStrategyInput(${id}, 'laps', this.value, this)">`}
                            <span class="strat-input">${st.unit === 'time'
                                ? `<input type="number" inputmode="decimal" value="${st.minutes == null ? '' : st.minutes}" step="5" min="5" onclick="event.stopPropagation()" oninput="onStrategyInput(${id}, 'minutes', this.value, this)"><i>мин</i>`
                                : `<input type="number" inputmode="decimal" value="${st.laps == null ? '' : st.laps}" step="1" min="3" onclick="event.stopPropagation()" oninput="onStrategyInput(${id}, 'laps', this.value, this)"><i>кр</i>`}</span>
                        </label>`}
                    </div>
                    <div class="strat-group">
                        <div class="strat-group-title">${icon('gauge')} Топливо</div>
                        <div class="strat-tyrehint src">${icon('info')} Ориентиры: GT3 — бак 100–120 л, расход 2.5–3.8 л/кр · прототипы — 75–95 л, 3.5–5.5 л/кр</div>
                        <label class="strat-row" title="Средний круг в гонном темпе — минуты и секунды, например 1 мин 42.5 сек">
                            <span class="strat-lbl">Темп круга</span>
                            <span class="strat-lap-parts">
                                <span class="strat-input lap"><input type="number" inputmode="numeric" min="0" max="59" step="1" placeholder="1" value="${lapMin === '' ? '' : lapMin}" onclick="event.stopPropagation()" oninput="onStrategyLapPart(${id}, 'm', this.value, this)"><i>мин</i></span>
                                <span class="strat-input lap"><input type="number" inputmode="decimal" min="0" max="599" step="0.1" placeholder="42.5" value="${lapSec === '' ? '' : lapSec}" onclick="event.stopPropagation()" oninput="onStrategyLapPart(${id}, 's', this.value, this)"><i>сек</i></span>
                            </span>
                            <span></span>
                        </label>
                        ${slider('fpl', st.fpl, 0.5, 8, 0.05, 'л/кр', 'Расход', 'Расход топлива на круг, литров — из HUD/MFD после 3–5 чистых кругов в тренировке')}
                        ${slider('tank', st.tank, 10, 150, 1, 'л', 'Бак', 'Бак, литров — в iRacing: Гараж → вкладка Fuel. Значение запомнится для машины')}
                        ${slider('reserve', st.reserve, 0, 5, 1, 'кр', 'Запас', 'Запас сверх дистанции: формейшн-круг, сейфти-кар, круг охлаждения, разброс расхода. Спринт — 1 круг, длинные гонки — 2–3. 0 — без запаса')}
                        ${slider('pitLoss', st.pitLoss, 10, 60, 1, 'с', 'Пит-стоп', 'Потеря на пит-стопе: въезд + стоп + выезд')}
                        <label class="strat-row" title="Как распределять stint'ы и топливо">
                            <span class="strat-lbl">Режим</span>
                            <span class="strat-mode">
                                ${modeBtn('balanced', 'Сбалансированно', 'Как есть: по вашим темпу и расходу')}
                                ${modeBtn('save', 'Экономия', 'Экономия: расход −3%, круг +2% — меньше стопов')}
                                ${modeBtn('aggressive', 'Агрессивно', 'Агрессивно: расход +3%, круг −2% — машина легче, стопов больше')}
                            </span>
                            <span></span>
                        </label>
                    </div>
                    <div class="strat-group">
                        <div class="strat-group-title">${icon('circle-dot')} Шины <small>необязательно</small></div>
                        <label class="strat-row" title="Как задавать износ и порог шин">
                            <span class="strat-lbl">Ввод</span>
                            <span class="strat-mode">
                                <button type="button" class="strat-mode-btn${strategyTireForm === 'simple' ? ' on' : ''}" onclick="setStrategyTireForm('simple')">Просто</button>
                                <button type="button" class="strat-mode-btn${strategyTireForm === 'exact' ? ' on' : ''}" onclick="setStrategyTireForm('exact')">Точно</button>
                            </span>
                            <span></span>
                        </label>
                        ${strategyTireForm === 'simple' ? `
                        <div class="strat-row" title="Насколько быстро деградируют шины">
                            <span class="strat-lbl">Износ</span>
                            <span class="strat-presets">
                                ${tirePresetBtn(id, st, 'wear', 0.4, 'Слабый')}
                                ${tirePresetBtn(id, st, 'wear', 0.8, 'Средний')}
                                ${tirePresetBtn(id, st, 'wear', 1.6, 'Сильный')}
                            </span>
                            <span></span>
                        </div>
                        <div class="strat-row" title="Когда меняете комплект">
                            <span class="strat-lbl">Меняю</span>
                            <span class="strat-presets">
                                ${tirePresetBtn(id, st, 'minGrip', 70, 'До упора')}
                                ${tirePresetBtn(id, st, 'minGrip', 80, 'С запасом')}
                                ${tirePresetBtn(id, st, 'minGrip', 90, 'Пораньше')}
                            </span>
                            <span></span>
                        </div>` : `
                        ${slider('wear', st.wear, 0, 3, 0.05, '%/кр', 'Износ', 'Сколько процентов сцепления шины теряют за каждый круг')}
                        ${slider('minGrip', st.minGrip, 50, 100, 1, '%', 'Ездить до', 'Порог сцепления: пока выше — комплект жив, ниже — пора менять')}`}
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
        return `<div class="strat-tyrehint">${icon('circle-check')} Износ 0 — шины не деградируют, менять не нужно</div>`;
    }
    if (!isFinite(g)) return '';
    const life = Math.floor((100 - g) / w);
    const lifeTxt = `~${life} ${getNoun(life, 'круг', 'круга', 'кругов')}`;
    if (raceLaps > 0) {
        if (life >= raceLaps) {
            return `<div class="strat-tyrehint">${icon('circle-check')} <b>Хватит на всю гонку</b>: комплект держит ${lifeTxt}, а гонка — ${raceLaps} ${getNoun(raceLaps, 'круг', 'круга', 'кругов')}</div>`;
        }
        const changes = Math.ceil(raceLaps / life) - 1;
        return `<div class="strat-tyrehint">${icon('refresh-cw')} Комплекта хватает на <b>${lifeTxt}</b> — в гонке на ${raceLaps} ${getNoun(raceLaps, 'круг', 'круга', 'кругов')} придётся менять <b>${changes} ${getNoun(changes, 'раз', 'раза', 'раз')}</b></div>`;
    }
    return `<div class="strat-tyrehint">${icon('circle-help')} Комплекта хватает на <b>${lifeTxt}</b> — сцепление упадёт до ${g} %</div>`;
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

// Кнопка-пресет формы шин: подсвечена, если текущее значение совпадает.
function tirePresetBtn(id, st, field, val, label) {
    const cur = Number(st[field]);
    const on = isFinite(cur) && Math.abs(cur - val) < 0.051;
    return `<button type="button" class="strat-preset${on ? ' on' : ''}" onclick="setStrategyPreset(${id}, '${field}', ${val})">${label}</button>`;
}

// Сменить вид расчёта стратегии: с цифрами или упрощённый.
export function setStrategyView(view) {
    if (view !== 'full' && view !== 'simple') return;
    strategyView = view;
    rerenderPreservingView();
}

// Сменить форму блока «Шины»: пресеты словами или точные ползунки.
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
    saveSessions();
    // Синхронизация пары слайдер/число: обновляем соседний ввод и заливку трека.
    if (el) {
        const row = el.closest('.strat-row');
        if (row) row.querySelectorAll('input').forEach(i => {
            if (i !== el) i.value = v;
            updateRangeFill(i);
        });
    }
    // Живой пересчёт подсказки «хватит ли комплекта»
    if (field === 'wear' || field === 'minGrip') {
        const hint = document.getElementById(`stratTire-${Number(id)}`);
        if (hint) hint.innerHTML = tireLifeHint(sess.strategy.wear, sess.strategy.minGrip, raceLapsOf(strategyLen(sess, trackLenStr), sess.strategy.lapTime));
    }
    const trackLenStr = (() => {
        const s = findSeriesForSession(sess);
        const t = s && sess.week ? (s.tracks || []).find(x => x.week === sess.week) : null;
        return t ? t.length : '';
    })();
    const res = document.getElementById(`stratRes-${Number(id)}`);
    if (res) res.innerHTML = strategyResultsHtml(sess, trackLenStr);
}

// Ввод темпа круга частями: 'm' — минуты, 's' — секунды.
// Храним общее время в session.strategy.lapTime ('m:ss.t'), поля синхронизируются.
export function onStrategyLapPart(id, part, value, el) {
    const sess = store.sessions.find(x => Number(x.id) === Number(id));
    if (!sess) return;
    if (!sess.strategy) sess.strategy = {};
    const cur = parseLapTime(sess.strategy.lapTime);
    const secs = isFinite(cur) ? cur : 0;
    let m = Math.floor(secs / 60);
    let s = Number((secs - m * 60).toFixed(1));
    const num = parseFloat(String(value).replace(',', '.'));
    if (part === 'm') m = isFinite(num) ? Math.max(0, Math.min(59, Math.floor(num))) : 0;
    else s = isFinite(num) ? Math.max(0, Math.min(599, num)) : 0;
    const total = m * 60 + s;
    sess.strategy.lapTime = total > 0 ? fmtLapTime(total) : '';
    saveSessions();
    // Синхронизация соседнего поля пары без перерисовки
    if (el) {
        const row = el.closest('.strat-row');
        if (row) {
            const inputs = row.querySelectorAll('.strat-lap-parts input');
            const other = inputs[0] === el ? inputs[1] : inputs[0];
            if (other) {
                const oSecs = parseLapTime(sess.strategy.lapTime) || 0;
                if (part === 'm') other.value = oSecs ? Number((oSecs - Math.floor(oSecs / 60) * 60).toFixed(1)) : '';
                else other.value = oSecs ? Math.floor(oSecs / 60) : '';
            }
        }
    }
    const trackLenStr = (() => {
        const s = findSeriesForSession(sess);
        const t = s && sess.week ? (s.tracks || []).find(x => x.week === sess.week) : null;
        return t ? t.length : '';
    })();
    const res = document.getElementById(`stratRes-${Number(id)}`);
    if (res) res.innerHTML = strategyResultsHtml(sess, trackLenStr);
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
