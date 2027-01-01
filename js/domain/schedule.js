// Расписание серий: таймслоты, текущий выбор и визуальные данные сессии.
import { store, state } from '../core/store.js';
import { DAY_JS, DAY_RU, PLACEHOLDER_CAR, PLACEHOLDER_TRACK } from '../core/config.js';
import { pad2, getNoun, todayIso, isoLocal, parseIsoLocal, isIsoDate, isDateInTrackWeek, isTrackWeekClosed, isDayPast, formatWeekRange } from '../core/utils.js';
import { getTrackBase } from './garage.js';

export function getSeriesTimeslots(series) {
    return (series && series.timeslots) || { kind: 'unknown', raw: '' };
}

export function generateSlotsForDate(series, iso) {
    const ts = getSeriesTimeslots(series);
    const result = [];
    if (!iso) return result;
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return result;
    const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
    const dayEnd = new Date(y, m - 1, d + 1, 0, 0, 0, 0);
    const seen = new Set();
    const push = (dt) => {
        if (dt < dayStart || dt >= dayEnd) return;
        const local = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
        const utc = `${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}`;
        if (seen.has(local)) return;
        seen.add(local);
        result.push({ local, utc, ts: dt.getTime() });
    };

    if (ts.kind === 'interval') {
        const period = Number(ts.period_min) || 60;
        const minutes = Array.isArray(ts.minutes) && ts.minutes.length ? ts.minutes : [0];
        for (let off = -1; off <= 1; off++) {
            const base = new Date(Date.UTC(y, m - 1, d + off));
            const uy = base.getUTCFullYear(), um = base.getUTCMonth(), ud = base.getUTCDate();
            for (let h = 0; h < 24; h++) {
                if (period >= 120) {
                    const even = ts.hour_parity !== 'odd';
                    if (even && h % 2 !== 0) continue;
                    if (!even && h % 2 !== 1) continue;
                }
                for (const mm of minutes) {
                    if (mm < 0 || mm > 59) continue;
                    push(new Date(Date.UTC(uy, um, ud, h, mm, 0)));
                }
            }
        }
    } else if (ts.kind === 'weekly') {
        const slots = Array.isArray(ts.slots) ? ts.slots : [];
        for (let off = -1; off <= 1; off++) {
            const base = new Date(Date.UTC(y, m - 1, d + off));
            const uy = base.getUTCFullYear(), um = base.getUTCMonth(), ud = base.getUTCDate();
            const dow = base.getUTCDay();
            slots.forEach(sl => {
                if (DAY_JS[sl.day] !== dow) return;
                (sl.times || []).forEach(hm => {
                    const [hh, mm] = String(hm).split(':').map(Number);
                    if (isNaN(hh) || isNaN(mm)) return;
                    push(new Date(Date.UTC(uy, um, ud, hh, mm, 0)));
                });
            });
        }
    }
    result.sort((a, b) => a.ts - b.ts);
    return result;
}

// Английские строки частоты из данных iRacing → человекочитаемый русский.
// Нераспознанные строки возвращаются как есть.
export function humanFreq(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    let m;
    if ((m = s.match(/^Races? hourly at :(\d{1,2})$/i)))
        return `Заезды каждый час в :${m[1]} UTC`;
    if ((m = s.match(/^Races? every hour at :(\d{1,2})(?: past)?$/i)))
        return `Заезды каждый час в :${m[1]} UTC`;
    if (/^Races? every hour on the hour$/i.test(s) || /^Race every hour at the top of the hour$/i.test(s))
        return 'Заезды каждый час ровно в :00 UTC';
    if ((m = s.match(/^Races? every (\d+) minutes at (.+)$/i))) {
        const mins = m[2].replace(/\s*past\s*$/i, '')
            .split(/\s*(?:&|and)\s*/i)
            .map(t => t.startsWith(':') ? t : ':' + t.replace(/:/g, ''))
            .join(' и ');
        return `Заезды каждые ${m[1]} ${getNoun(+m[1], 'минуту', 'минуты', 'минут')} в ${mins} UTC`;
    }
    if ((m = s.match(/^Races? every (\d+) hours at :(\d{1,2})(?: past)?$/i)))
        return `Заезды каждые ${m[1]} ${getNoun(+m[1], 'час', 'часа', 'часов')} в :${m[2]} UTC`;
    if ((m = s.match(/^Races? every (\d+) hours on the hour$/i)))
        return `Заезды каждые ${m[1]} ${getNoun(+m[1], 'час', 'часа', 'часов')} ровно в :00 UTC`;
    if ((m = s.match(/^Every hour on the :(\d{1,2})$/i)))
        return `Каждый час в :${m[1]} UTC`;
    if ((m = s.match(/^Open Qualifier every hour at :(\d{1,2}) after - Race every hour at :(\d{1,2}) after$/i)))
        return `Квалификация каждый час в :${m[1]}, заезд каждый час в :${m[2]} UTC`;
    return s;
}

export function describeTimeslots(ts) {    if (!ts || !ts.kind || ts.kind === 'unknown') return '';
    if (ts.kind === 'interval') {
        const period = ts.period_min || 60;
        const mins = (ts.minutes || [0]).map(v => ':' + pad2(v)).join(' и ');
        let freq;
        if (period === 30) freq = 'каждые 30 минут';
        else if (period === 60) freq = 'каждый час';
        else if (period === 120) freq = ts.hour_parity === 'odd' ? 'каждые 2 часа (нечётные часы UTC)' : 'каждые 2 часа';
        else if (period % 60 === 0) freq = `каждые ${period / 60} ${getNoun(period / 60, 'час', 'часа', 'часов')}`;
        else freq = `каждые ${period} мин`;
        return `${freq} в ${mins} UTC`;
    }
    if (ts.kind === 'weekly') {
        const parts = (ts.slots || []).map(sl => `${DAY_RU[sl.day] || sl.day} ${(sl.times || []).join(', ')}`);
        return (ts.biweekly ? 'через неделю: ' : '') + parts.join(' · ') + ' UTC';
    }
    if (ts.kind === 'special') {
        return ts.raw || 'Особое расписание';
    }
    return ts.raw || '';
}

export function getCurrentSeries() {
    const data = store.scheduleData;
    if (!data || !state.category) return null;
    const list = data.categories[state.category] || [];
    return list[state.seriesIndex] || null;
}

export function getCurrentCar() {
    const s = getCurrentSeries();
    return s && s.cars[state.carIndex] ? s.cars[state.carIndex] : null;
}

export function getCurrentTrack() {
    const s = getCurrentSeries();
    return s && s.tracks[state.trackIndex] ? s.tracks[state.trackIndex] : null;
}

// Неделя серии по умолчанию: текущая, иначе ближайшая будущая.
// -1 — сезон завершён (прошедшую неделю автоматически не подставляем).
export function pickDefaultTrackIndex(series, today = todayIso()) {
    const tracks = (series && series.tracks) || [];
    if (!tracks.length) return 0;
    let idx = tracks.findIndex(t => isIsoDate(t.date) && isDateInTrackWeek(today, t));
    if (idx >= 0) return idx;
    idx = tracks.findIndex(t => isIsoDate(t.date) && t.date > today);
    if (idx >= 0) return idx;
    return -1;
}

// Первый доступный день недели этапа: старт недели, а если он уже прошёл —
// ближайший день внутри недели (сегодня или позже). Пустая строка — неделя прошла.
export function firstAvailableDayForTrack(track) {
    if (!track || !isIsoDate(track.date)) return '';
    if (!isDayPast(track.date)) return track.date;
    const start = parseIsoLocal(track.date);
    if (isNaN(start.getTime())) return track.date;
    for (let i = 0; i <= 6; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoLocal(d);
        if (!isDayPast(iso)) return iso;
    }
    return '';
}

// Дата по умолчанию для недели этапа: выбранный день сохраняем, если он
// попадает в рамки этой недели и ещё не прошёл; иначе — первый доступный день.
export function defaultDateForTrack(track, selectedIso) {
    if (!track || !isIsoDate(track.date)) return '';
    if (isIsoDate(selectedIso) && isDateInTrackWeek(selectedIso, track) && !isDayPast(selectedIso)) {
        return selectedIso;
    }
    return firstAvailableDayForTrack(track) || track.date;
}

// Машина и трасса для режима «Тренировка трассы» (выбор из гаража).
export function getTrainingCar() {
    return store.allCarsList.find(c => c.name === state.trainingCar) || null;
}

export function getTrainingTrack() {
    return store.allTracksList.find(t => t.base === state.trainingTrack) || null;
}

// Проверка, что дату можно добавить для выбранного этапа (недели сезона).
// Возвращает текст ошибки или пустую строку, если дата допустима.
export function trackWeekError(iso, track) {
    if (!track) return 'Трасса не выбрана.';
    if (!isIsoDate(track.date)) {
        return `Для этапа «${track.track}» в расписании не указана дата недели — добавление невозможно.`;
    }
    if (!isIsoDate(iso)) return 'Выберите корректную дату.';
    if (!isDateInTrackWeek(iso, track)) {
        return `Этап «${track.track}» (неделя ${track.week}) доступен только ${formatWeekRange(track.date)}. Выберите дату в пределах этой недели или другой этап.`;
    }
    if (isTrackWeekClosed(iso)) {
        return `Неделя ${track.week} уже прошла — добавлять заезды можно только на текущую и будущие недели.`;
    }
    if (isDayPast(iso)) {
        return 'Эта дата уже прошла — выберите сегодня или будущий день.';
    }
    return '';
}

export function getSeriesImage(s) {
    if (!s) return null;
    if (s.image) return s.image;
    const firstCar = s.cars && s.cars[0];
    return firstCar && firstCar.image ? firstCar.image : null;
}

export function findSeriesForSession(session) {
    return store.seriesByKey.get((session.category || '') + '::' + (session.series || '')) || null;
}

export function getSessionBaseTrack(session) {
    const s = findSeriesForSession(session);
    if (s) {
        const raw = session.track || '';
        const t = s.tracks.find(tk => tk.track === raw) || s.tracks.find(tk => getTrackBase(tk) === raw.split(' - ')[0].trim());
        if (t) return getTrackBase(t);
    }
    return String(session.track || '').split(' - ')[0].trim();
}

export function getSessionVisuals(session) {
    const s = findSeriesForSession(session);
    const base = getSessionBaseTrack(session);
    let carImg = store.carImageMap.get(session.car) || null;
    if (!carImg && s) {
        const c = s.cars.find(x => x.name === session.car);
        if (c) carImg = c.image;
    }
    let trackImg = store.trackImageMap.get(base) || null;
    if (!trackImg && s) {
        const t = s.tracks.find(tk => getTrackBase(tk) === base);
        if (t) trackImg = t.image;
    }
    const seriesImg = s ? getSeriesImage(s) : null;
    return {
        base,
        seriesImg: seriesImg || PLACEHOLDER_CAR,
        trackImg: trackImg || PLACEHOLDER_TRACK,
        carImg: carImg || PLACEHOLDER_CAR
    };
}
