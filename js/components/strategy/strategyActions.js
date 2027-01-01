// Обработчики inline-событий блока «Стратегия заезда».
import { store } from '../../core/store.js';
import { findSeriesForSession } from '../../domain/schedule.js';
import { parseLapTime, fmtRaceTime, fuelPlan } from '../../domain/raceStrategy.js';
import { saveSessions, saveStrategyMemory, saveLenMemory, saveTankMemory, saveStartFuelMemory, saveTankLimitMemory } from '../../services/storage.js';
import { showToast } from '../toast.js';
import { rerenderPreservingView } from '../sessions/index.js';
import { tireLifeHint, tireLifeLaps, raceLapsOf, strategyResultsHtml } from './strategyView.js';
import { strategyState, strategyMemory, tankMemory, startFuelMemory, tankLimitMemory, lenMemory, lenKey, startFuelKey, strategyOf, strategyLen, strategyFallbackTank, lapTimeParts, makeLapTime, cleanLapPart } from './strategyModel.js';

// Раскрыть/свернуть редактор дистанции в карточке.
export function toggleStrategyLenEdit(id, ev) {
    if (ev) ev.stopPropagation();
    const n = Number(id);
    if (strategyState.lenEditIds.has(n)) strategyState.lenEditIds.delete(n); else strategyState.lenEditIds.add(n);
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
    strategyState.lenEditIds.delete(Number(id));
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
    if (!findInput() && !strategyState.lenEditIds.has(n)) {
        // Дистанция показана компактной строкой — раскрываем редактор и фокусируем поле.
        strategyState.lenEditIds.add(n);
        rerenderPreservingView();
        requestAnimationFrame(focus);
        return;
    }
    focus();
}

// Запомнить раскрытость «Ещё настроек» между перерисовками.
export function setStrategyExtraOpen(id, open) {
    const n = Number(id);
    if (open) strategyState.extraOpenIds.add(n); else strategyState.extraOpenIds.delete(n);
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
    strategyState.tireForm = form;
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
    strategyState.openId = strategyState.openId === Number(id) ? null : Number(id);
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
