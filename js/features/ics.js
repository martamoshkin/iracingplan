// Экспорт плана и отдельных сессий в календарь (.ics, RFC 5545).
import { store } from '../core/store.js';
import { sessionGoalText } from '../core/config.js';
import { parseIsoLocal, isoLocal, pad2 } from '../core/utils.js';
import { uiAlert } from '../components/dialog.js';

export function buildIcsEventLines(x, stamp) {
    const esc2 = t => String(t == null ? '' : t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = line => {
        // RFC 5545: перенос строк длиннее 75 октетов (грубо по символам)
        if (line.length <= 75) return [line];
        const parts = [];
        let rest = line;
        let first = true;
        while (rest.length > (first ? 75 : 74)) {
            parts.push((first ? '' : ' ') + rest.slice(0, first ? 75 : 74));
            rest = rest.slice(first ? 75 : 74);
            first = false;
        }
        parts.push(' ' + rest);
        return parts;
    };
    const day = String(x.date || '').replace(/-/g, '');
    const t = /^\d{2}:\d{2}$/.test(x.time || '') ? x.time : '';
    const dur = 60; // длительность события в календаре фиксированная — 1 час
    const goalText = sessionGoalText(x);
    const goalLines = goalText ? `\nЦель: ${goalText}` : '';
    const lines = [
        'BEGIN:VEVENT',
        `UID:${x.id}@iracing-planner`,
        `DTSTAMP:${stamp}`,
        `SUMMARY:${esc2(x.series)}`,
        `DESCRIPTION:${esc2(`Машина: ${x.car || ''}\nТрасса: ${x.track || ''}${goalLines}`)}`,
        `LOCATION:${esc2(x.track || '')}`
    ];
    if (t) {
        const sd = parseIsoLocal(x.date);
        const [h, m] = t.split(':').map(Number);
        const end = new Date(sd.getFullYear(), sd.getMonth(), sd.getDate(), h, m + dur);
        const fmt = d => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
        lines.push(`DTSTART:${day}T${t.replace(':', '')}00`, `DTEND:${fmt(end)}`);
    } else {
        const nd = parseIsoLocal(x.date);
        nd.setDate(nd.getDate() + 1);
        lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${isoLocal(nd).replace(/-/g, '')}`);
    }
    if (x.completed) lines.push('STATUS:COMPLETED');
    lines.push('END:VEVENT');
    return lines.reduce((acc, l) => acc.concat(fold(l)), []);
}

export async function downloadIcs(list, filename) {
    if (!list.length) {
        await uiAlert('Нет запланированных сессий для экспорта.', { title: 'Экспорт .ics' });
        return;
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//iRacing Planner//RU',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:План тренировок iRacing'
    ];
    list.forEach(x => lines.push(...buildIcsEventLines(x, stamp)));
    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportIcs() {
    downloadIcs(store.sessions, 'iracing-plan.ics');
}

export function exportSessionIcs(ids) {
    // Один заезд или группа (строка id через запятую) — события остаются раздельными.
    const list = String(ids).split(',').map(x => x.trim()).filter(Boolean)
        .map(id => store.sessions.find(x => String(x.id) === id)).filter(Boolean);
    if (!list.length) return;
    downloadIcs(list, `iracing-${list[0].date || 'plan'}.ics`);
}
