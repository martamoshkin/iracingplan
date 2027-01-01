// Выбор категории, серии, машины, трассы и применение рекомендации.
import { store, state } from '../core/store.js';
import { dateInput } from '../core/dom.js';
import { openPicker, closePicker, renderPicker } from '../components/picker.js';
import { refreshSelectors, syncDateToTrack, ensureTrainingDefaults } from '../components/sidebar.js';
import { refreshTimeslots } from '../components/timeslots.js';
import { renderCalendar, calGoToTrackWeek, calApplyDay } from '../components/calendar/index.js';
import { showToast } from '../components/toast.js';
import { saveUiState, saveSessions } from '../services/storage.js';
import { getCurrentSeries, getCurrentCar, getCurrentTrack, generateSlotsForDate, trackWeekError, pickDefaultTrackIndex } from '../domain/schedule.js';
import { getLicenseInfo, licenseRequiredText } from '../domain/garage.js';
import { recKey } from '../domain/recommendations.js';
import { classifyTrackType, trackFitForCars } from '../domain/trackTypes.js';
import { isIsoDate, todayIso, isTrackWeekClosed } from '../core/utils.js';
import { renderSessions, ensureSessionVisible } from '../components/sessions/index.js';
import { updateStats } from '../components/stats.js';
import { uiConfirm, uiAlert } from '../components/dialog.js';

export function toggleRecDetails(i) {
    const rec = store.recommendationView[i];
    if (!rec) return;
    const key = recKey(rec);
    state.recExpanded = state.recExpanded === key ? null : key;
    renderPicker(true);
}

export function selectCategoryByIndex(idx) {
    const names = Object.keys(store.scheduleData.categories);
    if (!names[idx]) return;
    state.category = names[idx];
    state.seriesIndex = 0;
    state.carIndex = 0;
    const firstSeries = (store.scheduleData.categories[state.category] || [])[0];
    state.trackIndex = pickDefaultTrackIndex(firstSeries);
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
}

export function selectSeries(idx) {
    state.seriesIndex = idx;
    state.carIndex = 0;
    const series = getCurrentSeries();
    state.trackIndex = pickDefaultTrackIndex(series);
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
    // Сразу предлагаем выбрать трассу (неделю), затем машину.
    if (series && series.tracks && series.tracks.length) openPicker('track');
    else if (series && series.cars && series.cars.length) openPicker('car');
}

export function selectCar(idx) {
    state.carIndex = idx;
    closePicker();
    refreshSelectors();
    saveUiState();
}

export function selectTrack(idx) {
    const cur = getCurrentSeries();
    const picked = cur && cur.tracks ? cur.tracks[idx] : null;
    if (picked && isTrackWeekClosed(picked.date)) return; // прошедшую неделю выбрать нельзя
    state.trackIndex = idx;
    state.time = '';
    syncDateToTrack();
    closePicker();
    refreshSelectors();
    renderCalendar();
    saveUiState();
    // После выбора трассы сразу открываем выбор машины.
    const series = getCurrentSeries();
    if (series && series.cars && series.cars.length) openPicker('car');
}

// Тренировка трассы: выбор машины из гаража.
export function selectTrainingCar(idx) {
    const c = store.allCarsList[idx];
    if (!c || !store.ownedCars.has(c.name)) return;
    state.trainingCar = c.name;
    closePicker();
    refreshSelectors({ autoPick: false });
    saveUiState();
}

// Тренировка трассы: выбор трассы из гаража.
export function selectTrainingTrack(idx) {
    const t = store.allTracksList[idx];
    if (!t || !store.ownedTracks.has(t.base)) return;
    state.trainingTrack = t.base;
    state.time = '';
    closePicker();
    refreshSelectors({ autoPick: false });
    refreshTimeslots({ autoPick: false });
    saveUiState();
}

// Быстрый старт тренировки из модалки «Мои трассы и изученность».
export function startTrainingFromTrack(idx) {
    const t = store.allTracksList[idx];
    if (!t || !store.ownedTracks.has(t.base)) return;
    state.trainingTrack = t.base;
    state.sessionKind = 'training';
    ensureTrainingDefaults();
    if (dateInput && !dateInput.value) {
        const now = new Date();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        const dd = String(now.getDate()).padStart(2, '0');
        dateInput.value = `${now.getFullYear()}-${mm}-${dd}`;
    }
    closePicker();
    refreshSelectors({ autoPick: false });
    refreshTimeslots({ autoPick: false });
    saveUiState();
    showToast('Тренировка трассы', 'Выберите машину и дату — затем «Добавить в план»');
}

export async function chooseRecommendation(i) {
    const rec = store.recommendationView[i];
    if (!rec) return;
    state.category = rec.category;
    state.seriesIndex = rec.seriesIndex;
    state.carIndex = 0;
    state.trackIndex = rec.trackIndex;
    state.time = '';

    const series = getCurrentSeries();
    if (series) {
        // Машина — под характер трассы: из купленных берём ту, что раскрывается
        // на этом типе трассы; иначе первую купленную.
        const ownedCars = series.cars
            .map((c, idx) => ({ c, idx }))
            .filter(x => store.ownedCars.has(x.c.name));
        if (ownedCars.length) {
            const typeId = classifyTrackType(rec.track, rec.category);
            const fit = trackFitForCars(ownedCars.map(x => x.c.name), typeId);
            const best = ownedCars.find(x => fit.loved.includes(x.c.name))
                || ownedCars.find(x => !fit.hard.includes(x.c.name));
            state.carIndex = (best || ownedCars[0]).idx;
        } else {
            state.carIndex = 0;
        }
        // В карточке рекомендации указана конкретная неделя — выбираем именно её.
        if (rec.trackIndex >= 0 && rec.trackIndex < series.tracks.length) {
            state.trackIndex = rec.trackIndex;
        }
    }

    syncDateToTrack();

    // Конкретная дата выбрана в фильтре подбора и подходит этой трассе —
    // сразу добавляем заезд в план, не заставляя жать «Добавить» в форме.
    // Если дата не подходит (прошла или вне недели этапа) — объясняем, а не молчим.
    const track = getCurrentTrack();
    const recDate = state.recDate;
    let dateAdded = false;
    if (recDate && isIsoDate(recDate) && track) {
        const err = trackWeekError(recDate, track);
        if (!err) {
            await quickAddFromRec(series, track, recDate);
            dateAdded = true;
        } else {
            await uiAlert(err, { title: 'Нельзя добавить заезд' });
        }
    }

    closePicker();
    refreshSelectors();
    // Календарь сам переезжает к выбранной неделе: месяц в месячном виде,
    // неделя в недельном, день в дневном. Если заезд добавлен на конкретную
    // выбранную дату — остаёмся на ней, а не прыгаем на старт недели.
    if (dateAdded) calApplyDay(recDate);
    else calGoToTrackWeek();
    saveUiState();
}

// Прямое добавление заезда из подбора по выбранной дате.
async function quickAddFromRec(series, track, iso) {
    const car = getCurrentCar();
    if (!car) return;
    const licInfo = getLicenseInfo(series);
    if (!licInfo.ok) {
        const proceed = await uiConfirm(
            `Серия «${series.series}» требует лицензию ${licenseRequiredText(licInfo.required)}, а у вас ${licenseRequiredText(licInfo.user)}. Добавить заезд всё равно?`,
            { title: 'Недостаточная лицензия', confirmLabel: 'Добавить заезд' }
        );
        if (!proceed) return;
    }
    // Время: ближайший слот серии на эту дату (сейчас, если дата — сегодня).
    const slots = generateSlotsForDate(series, iso);
    let time = slots.length ? slots[0].local : '';
    if (iso === todayIso() && slots.length) {
        const now = new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        const next = slots.find(sl => {
            const p = sl.local.split(':').map(Number);
            return p[0] * 60 + p[1] >= nowMin;
        });
        time = (next || slots[slots.length - 1]).local;
    }
    const session = {
        id: Date.now(),
        date: iso,
        category: state.category,
        series: series.series,
        car: car.name,
        track: track.track,
        week: track.week,
        time,
        goal: '',
        goalType: '',
        completed: false
    };
    store.sessions.push(session);
    saveSessions();
    ensureSessionVisible(session.id);
    renderSessions();
    updateStats();
    const when = time ? `, ${time}` : '';
    showToast('Заезд добавлен', `${series.series} · ${iso}${when}`);
}
