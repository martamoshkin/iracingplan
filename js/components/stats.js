// Сворачиваемый блок статистики в шапке основной области: сводка в строке и плитки при раскрытии.
import { store } from '../core/store.js';
import { getNoun } from '../core/utils.js';
import { icon } from '../core/icons.js';
import { seriesAvailability } from '../domain/garage.js';
import { saveStatsOpen } from '../services/storage.js';

function garageSub(paid, free) {
    const parts = [];
    if (paid > 0) parts.push(`<span class="ss-item">куплено <b>${paid}</b></span>`);
    if (free > 0) parts.push(`<span class="ss-item">в подписке <b>${free}</b></span>`);
    return parts.length ? `<span class="ss-list">${parts.join('')}</span>` : 'гараж пуст';
}

export function updateStats() {
    const sessions = store.sessions;
    const done = sessions.filter(s => s.completed).length;
    const progress = sessions.length > 0 ? Math.round((done / sessions.length) * 100) : 0;
    const uniqueTracks = new Set(sessions.map(s => s.track)).size;

    const ownedTracks = store.ownedTracks.size;
    let paidTracks = 0;
    let freeOwnedTracks = 0;
    store.ownedTracks.forEach(base => {
        if (store.freeTracks.has(base)) freeOwnedTracks++;
        else paidTracks++;
    });

    const ownedCars = store.ownedCars.size;
    let paidCars = 0;
    let freeOwnedCars = 0;
    store.ownedCars.forEach(name => {
        if (store.freeCars.has(name)) freeOwnedCars++;
        else paidCars++;
    });

    let learnedOwned = 0;
    let confident = 0;
    let master = 0;
    store.ownedTracks.forEach(base => {
        const lvl = store.trackKnowledge.get(base) || 0;
        if (lvl > 0) learnedOwned++;
        if (lvl >= 3) confident++;
        if (lvl >= 4) master++;
    });
    const totalLearned = store.trackKnowledge.size;
    const learnedPct = ownedTracks > 0 ? Math.round((learnedOwned / ownedTracks) * 100) : 0;

    let available = 0;
    let full = 0;
    if (store.scheduleData && store.scheduleData.categories) {
        for (const seriesList of Object.values(store.scheduleData.categories)) {
            for (const s of seriesList) {
                const a = seriesAvailability(s);
                if (a.availableNow) available++;
                if (a.full) full++;
            }
        }
    }

    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    const setHtml = (id, html) => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = html;
    };
    setText('statSessions', String(sessions.length));
    setText('statSessionsSub', `выполнено ${done} из ${sessions.length}`);
    setText('statProgress', `${progress}%`);
    setText('statTracks', String(uniqueTracks));
    setText('statOwnedTracks', String(ownedTracks));
    setHtml('statOwnedTracksSub', garageSub(paidTracks, freeOwnedTracks));
    setText('statLearned', `${learnedOwned} / ${ownedTracks}`);
    setText('statLearnedSub', ownedTracks > 0 ? `${learnedPct}% гаража` : 'трасс в гараже пока нет');
    const learnedCard = document.getElementById('statLearnedCard');
    if (learnedCard) {
        learnedCard.title = `Изучено трасс в гараже: ${learnedOwned} из ${ownedTracks} • из них уверенно (3+): ${confident} • мастер (4): ${master}`
            + (totalLearned > learnedOwned ? ` • отмечено вне гаража: ${totalLearned - learnedOwned}` : '');
    }
    setText('statOwnedCars', String(ownedCars));
    setHtml('statOwnedCarsSub', garageSub(paidCars, freeOwnedCars));
    setText('statAvailable', String(available));
    setText('statAvailableSub', `${full} ${getNoun(full, 'сезон', 'сезона', 'сезонов')} полностью`);

    const brief = document.getElementById('statsBrief');
    if (brief) {
        brief.innerHTML = [
            `<span class="sb-item">${icon('flag', 'sb-ico')}Сессий <b>${sessions.length}</b></span>`,
            `<span class="sb-item${done ? ' ok' : ''}">${icon('gauge', 'sb-ico')}Прогресс <b>${progress}%</b></span>`,
            `<span class="sb-item">${icon('route', 'sb-ico')}Трасс <b>${ownedTracks}</b></span>`,
            `<span class="sb-item${learnedOwned ? ' ok' : ''}">${icon('graduation-cap', 'sb-ico')}Изучено <b>${learnedOwned}/${ownedTracks}</b></span>`,
            `<span class="sb-item">${icon('car', 'sb-ico')}Машин <b>${ownedCars}</b></span>`,
            `<span class="sb-item">${icon('trophy', 'sb-ico')}Серий <b>${available}</b></span>`
        ].join('');
    }
}

export function applyStatsPanel() {
    const body = document.getElementById('statsBody');
    const btn = document.getElementById('statsToggle');
    const panel = document.getElementById('statsPanel');
    if (!body || !btn) return;
    const open = !!store.statsOpen;
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (panel) panel.classList.toggle('open', open);
}

export function toggleStatsPanel() {
    store.statsOpen = !store.statsOpen;
    applyStatsPanel();
    saveStatsOpen();
}
