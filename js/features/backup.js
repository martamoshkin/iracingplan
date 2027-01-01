// Экспорт и импорт полного состояния (JSON): план, гараж, лицензии, знание трасс, UI.
import { store, state } from '../core/store.js';
import { LICENSE_DISCIPLINES, LICENSE_ORDER, GOAL_TYPES } from '../core/config.js';
import { todayIso, getNoun, parseIsoLocal } from '../core/utils.js';
import {
    getUiStateSnapshot, saveUiState, saveSessions, saveUserData, saveLicenses, applyImportedUiState
} from '../services/storage.js';
import { refreshSelectors, refreshGarageButton, refreshLicenseSummary } from '../components/sidebar.js';
import { refreshTimeslots } from '../components/timeslots.js';
import { renderCalendar } from '../components/calendar/index.js';
import { renderSessions } from '../components/sessions/index.js';
import { updateStats } from '../components/stats.js';
import { showToast } from '../components/toast.js';
import { renderPicker } from '../components/picker.js';
import { uiAlert, uiConfirm } from '../components/dialog.js';

export function exportPlanJson() {
    const knowledge = {};
    store.trackKnowledge.forEach((v, k) => { if (v > 0) knowledge[k] = v; });
    const payload = {
        app: 'iracing-planner',
        version: 2,
        exported_at: new Date().toISOString(),
        season: store.scheduleData ? store.scheduleData.season : null,
        sessions: store.sessions,
        licenses: Object.assign({}, store.licenses),
        owned_cars: [...store.ownedCars].sort(),
        owned_tracks: [...store.ownedTracks].sort(),
        track_knowledge: knowledge,
        ui_state: getUiStateSnapshot()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `iracing-state-${todayIso()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    const n = store.sessions.length;
    showToast('Состояние экспортировано', `${n} ${getNoun(n, 'сессия', 'сессии', 'сессий')} • ${store.ownedCars.size} авто • ${store.ownedTracks.size} трасс`);
}

export function triggerImportPlan() {
    const input = document.getElementById('planImportInput');
    if (!input) return;
    input.value = '';
    input.click();
}

export async function importPlanJson(event) {
    const input = event && event.target;
    const file = input && input.files && input.files[0];
    if (!file) return;
    try {
        const text = await file.text();
        let data;
        try { data = JSON.parse(text); }
        catch (e) { throw new Error('файл не является корректным JSON'); }

        let src = data;
        if (!Array.isArray(src) && src && typeof src === 'object' && src.state && typeof src.state === 'object' && !Array.isArray(src.sessions) && src.sessions === undefined) {
            src = src.state;
        }
        const rawSessions = Array.isArray(src) ? src : (src && Array.isArray(src.sessions) ? src.sessions : null);
        if (!rawSessions) throw new Error('в файле нет списка sessions');

        const isFull = !Array.isArray(src) && src && typeof src === 'object' && (
            src.licenses !== undefined || src.owned_cars !== undefined || src.owned_tracks !== undefined ||
            src.track_knowledge !== undefined || src.ui_state !== undefined
        );

        const usedIds = new Set();
        let nextId = Date.now();
        const imported = [];
        let skipped = 0;
        rawSessions.slice(0, 5000).forEach(x => {
            if (!x || typeof x !== 'object') { skipped++; return; }
            const date = /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? String(x.date) : '';
            const series = String(x.series || '').trim();
            const car = String(x.car || '').trim();
            const track = String(x.track || '').trim();
            const d = date ? parseIsoLocal(date) : new Date(NaN);
            if (!date || isNaN(d.getTime()) || !series || !car || !track) { skipped++; return; }
            let id = Number(x.id);
            if (!Number.isFinite(id) || id <= 0 || usedIds.has(id)) {
                while (usedIds.has(nextId)) nextId++;
                id = nextId++;
            }
            usedIds.add(id);
            const weekNum = Number(x.week);
            const goalType = GOAL_TYPES.some(g => g.id === x.goalType) ? x.goalType : '';
            const kind = x.kind === 'training' ? 'training' : '';
            imported.push({
                id,
                ...(kind ? { kind } : {}),
                date,
                category: String(x.category || ''),
                series,
                car,
                track,
                week: Number.isFinite(weekNum) && weekNum > 0 ? weekNum : null,
                time: /^\d{2}:\d{2}$/.test(String(x.time || '')) ? String(x.time) : '',
                goal: String(x.goal || '').trim(),
                goalType,
                completed: !!x.completed
            });
        });
        if (rawSessions.length > 0 && !imported.length) throw new Error('в файле нет корректных сессий для импорта');

        // Предварительная валидация настроек полного состояния
        let nextLicenses = null;
        if (isFull && src.licenses && typeof src.licenses === 'object' && !Array.isArray(src.licenses)) {
            nextLicenses = { sports_car: 'Rookie', formula_car: 'Rookie', oval: 'Rookie', dirt_oval: 'Rookie', dirt_road: 'Rookie' };
            LICENSE_DISCIPLINES.forEach(d => {
                const v = src.licenses[d.id];
                if (LICENSE_ORDER.includes(v)) nextLicenses[d.id] = v;
            });
        }
        const nextOwnedCars = (isFull && Array.isArray(src.owned_cars))
            ? new Set(src.owned_cars.filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean))
            : null;
        const nextOwnedTracks = (isFull && Array.isArray(src.owned_tracks))
            ? new Set(src.owned_tracks.filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean))
            : null;
        let nextKnowledge = null;
        if (isFull && src.track_knowledge && typeof src.track_knowledge === 'object' && !Array.isArray(src.track_knowledge)) {
            nextKnowledge = new Map();
            Object.entries(src.track_knowledge).forEach(([base, v]) => {
                const n = Math.max(0, Math.min(4, Math.round(Number(v) || 0)));
                if (base && n > 0) nextKnowledge.set(base, n);
            });
        }

        if (isFull || store.sessions.length || imported.length) {
            let ok;
            if (isFull) {
                const stats = [
                    ['Сессий', imported.length],
                    ['Авто', nextOwnedCars ? nextOwnedCars.size : null],
                    ['Трасс', nextOwnedTracks ? nextOwnedTracks.size : null],
                    ['С уровнем знания', nextKnowledge ? nextKnowledge.size : null]
                ].filter(([, v]) => v !== null);
                const summaryHtml = stats.map(([label, value]) =>
                    `<div class="ui-dialog-summary-item"><span>${label}</span><b>${value}</b></div>`
                ).join('');
                const html = `<p class="ui-dialog-text">Что будет импортировано из файла:</p>` +
                    `<div class="ui-dialog-summary">${summaryHtml}</div>` +
                    `<div class="ui-dialog-warning">Текущие план и настройки гаража будут заменены.</div>`;
                ok = await uiConfirm('', {
                    title: 'Импорт полного состояния',
                    html,
                    confirmLabel: 'Импортировать',
                    danger: true
                });
            } else {
                const question = `Импортировать ${imported.length} ${getNoun(imported.length, 'сессию', 'сессии', 'сессий')}? Текущий план (${store.sessions.length}) будет заменён.`;
                ok = await uiConfirm(question, {
                    title: 'Импорт плана',
                    confirmLabel: 'Импортировать'
                });
            }
            if (!ok) return;
        }

        // Применяем настройки
        if (nextLicenses) {
            store.licenses = nextLicenses;
            saveLicenses();
        }
        if (nextOwnedCars) store.ownedCars = nextOwnedCars;
        if (nextOwnedTracks) store.ownedTracks = nextOwnedTracks;
        store.freeCars.forEach(c => store.ownedCars.add(c));
        store.freeTracks.forEach(t => store.ownedTracks.add(t));
        if (nextKnowledge) store.trackKnowledge = nextKnowledge;
        let uiApplied = false;
        if (isFull && src.ui_state) {
            uiApplied = applyImportedUiState(src.ui_state);
        }

        store.sessions = imported;
        saveSessions();

        if (isFull) {
            saveUserData();
            refreshSelectors({ autoPick: !uiApplied });
            refreshGarageButton();
            refreshLicenseSummary();
            refreshTimeslots({ autoPick: !uiApplied || !state.time });
            renderCalendar();
            saveUiState();
        }
        renderSessions();
        updateStats();
        if (state.picker) renderPicker(true);

        const skippedNote = skipped ? `, пропущено: ${skipped}` : '';
        if (isFull) {
            showToast('Состояние загружено', `План, гараж, лицензии и знание трасс${skippedNote}`);
        } else {
            showToast('План загружен из JSON', `${imported.length} ${getNoun(imported.length, 'сессия', 'сессии', 'сессий')}${skippedNote}`);
        }
    } catch (e) {
        await uiAlert('Не удалось импортировать данные: ' + (e && e.message ? e.message : e), {
            title: 'Ошибка импорта', danger: true
        });
    } finally {
        if (input) input.value = '';
    }
}
