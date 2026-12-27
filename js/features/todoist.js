// Экспорт плана тренировок в Todoist через официальный REST API v1.
// Приложение статическое, поэтому запросы идут напрямую из браузера с личным API-токеном.
import { store } from '../core/store.js';
import { icon } from '../core/icons.js';
import {
    esc, getNoun, formatDuration, parseIsoLocal, isIsoDate, isTimeHHMM, formatWeekRange
} from '../core/utils.js';
import { recWeekForDate } from '../domain/recommendations.js';

const API_BASE = 'https://api.todoist.com/api/v1';
const TOKEN_KEY = 'iracing_todoist_token_v1';
const TASK_CONCURRENCY = 4;
const CONNECT_LABEL = icon('list-todo') + ' Подключиться';

class TodoistError extends Error {
    constructor(message, opts = {}) {
        super(message);
        this.name = 'TodoistError';
        this.code = opts.code || 'unknown';
        this.status = opts.status || 0;
        this.retryable = !!opts.retryable;
        this.retryAfterMs = opts.retryAfterMs == null ? null : opts.retryAfterMs;
    }
}

class CancelledError extends Error {
    constructor() {
        super('cancelled');
        this.name = 'TodoistCancelled';
    }
}

const $ = id => document.getElementById(id);
const ui = {
    overlay: $('todoistOverlay'),
    tokenForm: $('todoistTokenForm'),
    tokenInput: $('todoistTokenInput'),
    remember: $('todoistRememberToken'),
    connectBtn: $('todoistConnectBtn'),
    connectMsg: $('todoistConnectMsg'),
    config: $('todoistConfig'),
    accountHint: $('todoistAccountHint'),
    projectSelect: $('todoistProjectSelect'),
    newProjectField: $('todoistNewProjectField'),
    newProjectName: $('todoistNewProjectName'),
    groupWeeks: $('todoistGroupWeeks'),
    includeCompleted: $('todoistIncludeCompleted'),
    preview: $('todoistPreview'),
    exportMsg: $('todoistExportMsg'),
    progress: $('todoistProgress'),
    progressFill: $('todoistProgressFill'),
    progressText: $('todoistProgressText'),
    result: $('todoistResult'),
    closeBtn: $('todoistCloseBtn'),
    closeTopBtn: $('todoistCloseTopBtn'),
    stopBtn: $('todoistStopBtn'),
    exportBtn: $('todoistExportBtn')
};

let busy = false;            // идёт подключение или экспорт
let busyMode = null;         // 'connect' | 'export' | null
let connected = false;
let lastToken = '';          // токен текущего подключения (только в памяти)
let projects = [];
let exportLocked = false;    // после частичного/полного экспорта блокируем повтор, чтобы не плодить дубли
let lastResultStatus = '';
let exportRun = null;

// ---------- TOKEN STORAGE ----------
function normalizeToken(raw) {
    return String(raw || '').trim().replace(/^Bearer\s+/i, '').trim();
}

function readRememberedToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

function writeRememberedToken(token) {
    try {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        else localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* ignore */ }
}

// ---------- HTTP ----------
function parseRetryAfter(value) {
    const s = String(value || '').trim();
    if (!s) return null;
    const n = Number(s);
    if (Number.isFinite(n)) return Math.max(0, Math.round(n * 1000));
    const t = Date.parse(s);
    if (!isNaN(t)) return Math.max(0, t - Date.now());
    return null;
}

function delay(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal && signal.aborted) { reject(new CancelledError()); return; }
        const finish = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
        };
        const timer = setTimeout(finish, Math.max(0, ms));
        const onAbort = () => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            reject(new CancelledError());
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
}

async function todoistRequest(method, path, token, opts = {}) {
    const { body, signal, timeoutMs = 20000 } = opts;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
    const combined = signal
        ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeoutController.signal]) : signal)
        : timeoutController.signal;

    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    const init = { method, headers, signal: combined };
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
    }

    let res;
    try {
        res = await fetch(API_BASE + path, init);
    } catch (err) {
        if (signal && signal.aborted) throw new CancelledError();
        if (timeoutController.signal.aborted) {
            throw new TodoistError('Todoist не ответил вовремя', { code: 'timeout', retryable: true });
        }
        throw new TodoistError('Не удалось связаться с Todoist', { code: 'network', retryable: true });
    } finally {
        clearTimeout(timer);
    }

    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let data = null;
    if (text) {
        try { data = JSON.parse(text); } catch (e) { data = null; }
    }

    if (!res.ok) {
        if (res.status === 401) {
            throw new TodoistError('Неверный или отозванный API-токен (401)', { code: 'unauthorized', status: 401 });
        }
        if (res.status === 403) {
            throw new TodoistError('Todoist запретил доступ (403)', { code: 'forbidden', status: 403 });
        }
        if (res.status === 429) {
            throw new TodoistError('Todoist временно ограничил частоту запросов (429)', {
                code: 'rate_limit', status: 429, retryable: true,
                retryAfterMs: parseRetryAfter(res.headers.get('Retry-After'))
            });
        }
        if (res.status >= 500) {
            throw new TodoistError(`Сервис Todoist временно недоступен (${res.status})`, {
                code: 'server', status: res.status, retryable: true
            });
        }
        const detail = data && (data.error || data.message || data.error_tag)
            ? String(data.error || data.message || data.error_tag)
            : `HTTP ${res.status}`;
        throw new TodoistError(detail, { code: 'validation', status: res.status });
    }
    return data;
}

async function todoistRetry(fn, opts = {}) {
    const attempts = opts.attempts || 3;
    const signal = opts.signal;
    let lastErr = null;
    for (let i = 0; i < attempts; i++) {
        if (signal && signal.aborted) throw new CancelledError();
        try {
            return await fn(i);
        } catch (err) {
            lastErr = err;
            if (err && err.name === 'TodoistCancelled') throw err;
            if (!err || !err.retryable || i === attempts - 1) throw err;
            const wait = err.retryAfterMs != null ? err.retryAfterMs : Math.min(4000, 400 * Math.pow(2, i));
            await delay(wait, signal);
        }
    }
    throw lastErr;
}

async function fetchAllPages(path, token, query = {}, opts = {}) {
    const out = [];
    let cursor = null;
    let guard = 0;
    do {
        const params = new URLSearchParams();
        params.set('limit', '200');
        Object.entries(query).forEach(([k, v]) => {
            if (v != null && v !== '') params.set(k, String(v));
        });
        if (cursor) params.set('cursor', cursor);
        const url = `${path}?${params.toString()}`;
        const data = await todoistRetry(
            () => todoistRequest('GET', url, token, { signal: opts.signal }),
            { attempts: 3, signal: opts.signal }
        );
        if (Array.isArray(data)) { out.push(...data); break; }
        const page = data && Array.isArray(data.results) ? data.results : [];
        out.push(...page);
        cursor = data && data.next_cursor ? data.next_cursor : null;
        guard++;
    } while (cursor && guard < 100);
    return out;
}

function friendlyError(err) {
    if (!err) return 'Неизвестная ошибка.';
    if (err.name === 'TodoistCancelled') return 'Операция остановлена.';
    switch (err.code) {
        case 'unauthorized':
            return 'Неверный или отозванный API-токен Todoist (401). Проверьте токен и подключитесь заново.';
        case 'forbidden':
            return 'У токена недостаточно прав для этого действия (403).';
        case 'rate_limit':
            return 'Todoist временно ограничил частоту запросов (429). Попробуйте ещё раз чуть позже.';
        case 'timeout':
            return 'Todoist не ответил вовремя. Проверьте соединение и попробуйте снова.';
        case 'network':
            return 'Не удалось связаться с Todoist. Проверьте интернет-соединение или настройки блокировщика.';
        case 'server':
            return 'Сервис Todoist временно недоступен. Попробуйте ещё раз чуть позже.';
        case 'validation':
            return `Todoist отклонил данные: ${err.message}`;
        default:
            return err.message || 'Ошибка при обращении к Todoist.';
    }
}

// ---------- UI HELPERS ----------
function setMsg(el, text, type) {
    if (!el) return;
    if (!text) {
        el.className = 'todoist-msg hidden';
        el.innerHTML = '';
        return;
    }
    const ic = type === 'error' ? 'circle-alert' : (type === 'ok' ? 'circle-check' : 'info');
    el.className = `todoist-msg ${type || 'info'}`;
    el.innerHTML = `${icon(ic)} <span>${esc(text)}</span>`;
}

function setProgress(done, total, text) {
    if (!ui.progress) return;
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0;
    ui.progressFill.style.width = pct + '%';
    ui.progress.setAttribute('aria-valuenow', String(pct));
    ui.progressText.textContent = text || `Создано ${done} из ${total}`;
}

function compareSessions(a, b) {
    return String(a.date || '').localeCompare(String(b.date || ''))
        || String(a.time || '').localeCompare(String(b.time || ''))
        || (Number(a.id) || 0) - (Number(b.id) || 0);
}

function getSessionsForExport() {
    const includeCompleted = !!(ui.includeCompleted && ui.includeCompleted.checked);
    return store.sessions
        .filter(s => includeCompleted || !s.completed)
        .slice()
        .sort(compareSessions);
}

function sessionWeek(session) {
    const w = Number(session.week);
    if (Number.isFinite(w) && w > 0) return Math.round(w);
    const rw = recWeekForDate(session.date);
    return rw != null ? Number(rw) : null;
}

function buildTaskGroups(sessions, grouping) {
    if (!grouping) return [{ key: 'all', name: null, week: null, tasks: sessions }];
    const map = new Map();
    sessions.forEach(s => {
        const week = sessionWeek(s);
        const key = week == null ? 'none' : 'w' + week;
        if (!map.has(key)) {
            let name = null;
            if (week != null) {
                const start = store.recWeekStarts.get(week);
                const range = start ? formatWeekRange(start) : '';
                name = `Неделя ${week}${range ? ` (${range})` : ''}`;
            }
            map.set(key, { key, name, week, tasks: [] });
        }
        map.get(key).tasks.push(s);
    });
    return Array.from(map.values()).sort((a, b) => {
        const aw = a.week == null ? Infinity : a.week;
        const bw = b.week == null ? Infinity : b.week;
        return aw - bw;
    });
}

function buildTaskPayload(session, projectId, sectionId) {
    const content = `${session.series || 'Тренировка'} — ${session.track || 'iRacing'}`;
    const lines = [];
    if (session.car) lines.push(`Машина: ${session.car}`);
    if (session.track) lines.push(`Трасса: ${session.track}`);
    if (session.category) lines.push(`Категория: ${session.category}`);
    const week = sessionWeek(session);
    if (week != null) lines.push(`Неделя сезона: ${week}`);
    lines.push(`Длительность: ${formatDuration(Number(session.duration) || 60)}`);
    lines.push(`Цель: ${session.goal || 'Свободная практика'}`);
    if (session.completed) lines.push('Статус в планере: выполнено');

    const body = { content, description: lines.join('\n'), project_id: projectId };
    if (sectionId) body.section_id = sectionId;
    if (isIsoDate(session.date)) {
        if (isTimeHHMM(session.time)) {
            // Сессия запланирована на местное время — переводим в UTC для RFC3339 due_datetime.
            const d = parseIsoLocal(session.date);
            const [hh, mm] = session.time.split(':').map(Number);
            const dt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
            body.due_datetime = dt.toISOString().replace(/\.\d{3}Z$/, 'Z');
        } else {
            body.due_date = session.date;
        }
    }
    return body;
}

function updateProjectSelectionUI() {
    ui.newProjectField.classList.toggle('hidden', ui.projectSelect.value !== '__new__');
}

function populateProjectSelect() {
    const season = (store.scheduleData && store.scheduleData.season) || '';
    const defName = season ? `iRacing — ${season}` : 'iRacing';
    ui.newProjectName.value = defName;
    ui.projectSelect.innerHTML = '<option value="__new__">Создать новый проект</option>'
        + projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    ui.projectSelect.value = '__new__';
    updateProjectSelectionUI();
}

function registerCreatedProject(id, name) {
    const sid = String(id);
    if (!projects.some(p => String(p.id) === sid)) projects.push({ id: sid, name });
    if (!Array.from(ui.projectSelect.options).some(o => o.value === sid)) {
        const opt = document.createElement('option');
        opt.value = sid;
        opt.textContent = name;
        ui.projectSelect.appendChild(opt);
    }
    ui.projectSelect.value = sid;
    updateProjectSelectionUI();
}

function renderPreview() {
    if (!ui.preview) return;
    const all = store.sessions;
    const eligible = getSessionsForExport();
    const completed = all.filter(s => s.completed).length;

    if (!all.length) {
        ui.preview.innerHTML = `${icon('info')} <span>В плане пока нет сессий — добавьте тренировки, и они появятся здесь.</span>`;
        return;
    }
    if (!eligible.length) {
        ui.preview.innerHTML = `${icon('info')} <span>Все сессии в плане выполнены. Включите «Добавить уже выполненные сессии», чтобы экспортировать их.</span>`;
        return;
    }
    let text = `Будет создано задач: <b>${eligible.length}</b>.`;
    if (!ui.includeCompleted.checked && completed > 0) {
        text += ` Выполненных сессий не включено: ${completed}.`;
    }
    if (ui.groupWeeks.checked) {
        const sections = buildTaskGroups(eligible, true).filter(g => g.name).length;
        if (sections) text += ` Разделов по неделям: ${sections}.`;
    }
    ui.preview.innerHTML = `${icon('list-todo')} <span>${text}</span>`;
}

function refreshExportUi() {
    if (!ui.overlay) return;
    const exporting = busy && busyMode === 'export';
    const connecting = busy && busyMode === 'connect';
    const locked = exportLocked;

    ui.config.classList.toggle('hidden', !connected);
    ui.tokenInput.disabled = busy || locked;
    ui.remember.disabled = busy || locked;
    ui.connectBtn.disabled = busy || locked;
    ui.projectSelect.disabled = !connected || exporting || locked;
    ui.newProjectName.disabled = !connected || exporting || locked;
    ui.groupWeeks.disabled = !connected || exporting || locked;
    ui.includeCompleted.disabled = !connected || exporting || locked;
    ui.closeBtn.disabled = busy;
    if (ui.closeTopBtn) ui.closeTopBtn.disabled = busy;
    ui.stopBtn.classList.toggle('hidden', !exporting);
    if (exporting && exportRun) ui.stopBtn.disabled = !!exportRun.stopRequested;

    const n = connected ? getSessionsForExport().length : 0;
    const canExport = connected && !busy && !locked && n > 0;
    ui.exportBtn.disabled = !canExport;
    if (exporting) {
        ui.exportBtn.innerHTML = `${icon('loader-circle', 'todoist-spin')} Экспортируем…`;
    } else if (locked) {
        ui.exportBtn.innerHTML = `${icon('list-todo')} ${lastResultStatus === 'success' ? 'Экспортировано' : 'Экспорт завершён'}`;
    } else if (n > 0) {
        ui.exportBtn.innerHTML = `${icon('list-todo')} Экспортировать ${n} ${getNoun(n, 'задачу', 'задачи', 'задач')}`;
    } else {
        ui.exportBtn.innerHTML = `${icon('list-todo')} Экспортировать`;
    }
    renderPreview();
}

function hideResult() {
    ui.result.classList.add('hidden');
    ui.result.innerHTML = '';
}

function clearExportRunUi() {
    exportRun = null;
    ui.progress.classList.add('hidden');
    setProgress(0, 0, '');
    hideResult();
    setMsg(ui.exportMsg, '', '');
}

function showResult(run, projectId) {
    const total = run.total;
    const created = run.created;
    const linkId = run.projectId || projectId;
    let html = '';
    if (run.status === 'success') {
        html += `<div class="todoist-result-title">${icon('circle-check')} Готово! Экспорт в Todoist завершён</div>
            <div class="todoist-result-text">Создано задач: ${created} из ${total}.</div>`;
    } else if (run.status === 'stopped') {
        html += `<div class="todoist-result-title">${icon('circle-alert')} Экспорт остановлен</div>
            <div class="todoist-result-text">Создано задач: ${created} из ${total}. Остальные задачи не добавлены.</div>`;
    } else {
        html += `<div class="todoist-result-title">${icon('circle-alert')} Не удалось завершить экспорт</div>
            <div class="todoist-result-text">Создано задач: ${created} из ${total}. ${esc(friendlyError(run.error))}</div>`;
    }
    if (linkId) {
        html += `<a class="todoist-result-link" href="https://todoist.com/app/project/${encodeURIComponent(linkId)}" target="_blank" rel="noopener noreferrer">${icon('external-link')} Открыть проект в Todoist</a>`;
    }
    ui.result.className = `todoist-result ${run.status}`;
    ui.result.innerHTML = html;
    ui.result.classList.remove('hidden');
}

function invalidateConnection() {
    connected = false;
    lastToken = '';
    projects = [];
    clearExportRunUi();
    refreshExportUi();
}

function resetSession() {
    busy = false;
    busyMode = null;
    connected = false;
    lastToken = '';
    projects = [];
    exportLocked = false;
    lastResultStatus = '';
    exportRun = null;
    ui.tokenInput.value = '';
    ui.remember.checked = false;
    ui.tokenInput.disabled = false;
    ui.remember.disabled = false;
    ui.connectBtn.disabled = false;
    ui.connectBtn.innerHTML = CONNECT_LABEL;
    ui.closeBtn.disabled = false;
    if (ui.closeTopBtn) ui.closeTopBtn.disabled = false;
    ui.stopBtn.classList.add('hidden');
    ui.stopBtn.disabled = false;
    setMsg(ui.connectMsg, '', '');
    clearExportRunUi();
    setProgress(0, 0, '');
    ui.projectSelect.innerHTML = '';
    ui.newProjectName.value = '';
    ui.groupWeeks.checked = true;
    ui.includeCompleted.checked = false;
    ui.newProjectField.classList.add('hidden');
    refreshExportUi();
}

// ---------- ACTIONS ----------
async function connectTodoist() {
    if (busy || exportLocked) return;
    const token = normalizeToken(ui.tokenInput.value);
    ui.tokenInput.value = token;
    if (!token) {
        setMsg(ui.connectMsg, 'Вставьте API-токен Todoist.', 'error');
        ui.tokenInput.focus();
        return;
    }

    busy = true;
    busyMode = 'connect';
    setMsg(ui.connectMsg, '', '');
    ui.connectBtn.innerHTML = `${icon('loader-circle', 'todoist-spin')} Подключение…`;
    refreshExportUi();

    try {
        const list = await fetchAllPages('/projects', token, {}, {});
        projects = list.filter(p => p && p.id && p.name);
        lastToken = token;
        connected = true;
        writeRememberedToken(ui.remember.checked ? token : null);
        clearExportRunUi();
        exportLocked = false;
        lastResultStatus = '';
        populateProjectSelect();
        setMsg(ui.connectMsg, `Подключено. Доступно проектов: ${projects.length}.`, 'ok');
    } catch (err) {
        connected = false;
        lastToken = '';
        projects = [];
        setMsg(ui.connectMsg, friendlyError(err), 'error');
    } finally {
        busy = false;
        busyMode = null;
        ui.connectBtn.innerHTML = CONNECT_LABEL;
        refreshExportUi();
    }
}

function stopExport() {
    const run = exportRun;
    if (!run || run.finished || run.stopRequested) return;
    run.stopRequested = true;
    run.cancelled = true;
    run.controller.abort();
    setProgress(run.created, run.total, `Останавливаем… создано ${run.created} из ${run.total}`);
    refreshExportUi();
}

async function startExport() {
    if (busy || exportLocked) return;
    if (!connected || !lastToken) {
        setMsg(ui.connectMsg, 'Сначала подключитесь к Todoist.', 'error');
        return;
    }
    setMsg(ui.exportMsg, '', '');
    hideResult();

    const sessions = getSessionsForExport();
    if (!sessions.length) {
        setMsg(ui.exportMsg, 'Нет сессий для экспорта.', 'error');
        return;
    }
    const mode = ui.projectSelect.value;
    const newName = ui.newProjectName.value.trim();
    if (mode === '__new__') {
        if (!newName) {
            setMsg(ui.exportMsg, 'Введите название нового проекта.', 'error');
            ui.newProjectName.focus();
            return;
        }
        if (newName.length > 120) {
            setMsg(ui.exportMsg, 'Название проекта слишком длинное (максимум 120 символов).', 'error');
            ui.newProjectName.focus();
            return;
        }
    } else if (!mode) {
        setMsg(ui.exportMsg, 'Выберите проект для экспорта.', 'error');
        return;
    }

    const grouping = ui.groupWeeks.checked;
    const run = {
        cancelled: false, stopRequested: false, controller: new AbortController(),
        created: 0, total: sessions.length, projectId: null, status: '', error: null, finished: false
    };
    exportRun = run;
    busy = true;
    busyMode = 'export';
    ui.progress.classList.remove('hidden');
    hideResult();
    setProgress(0, sessions.length, 'Подготовка экспорта…');
    refreshExportUi();

    let projectId = mode === '__new__' ? null : String(mode);
    try {
        if (mode === '__new__') {
            const created = await todoistRetry(
                () => todoistRequest('POST', '/projects', lastToken, { body: { name: newName }, signal: run.controller.signal }),
                { attempts: 3, signal: run.controller.signal }
            );
            if (!created || !created.id) throw new TodoistError('Todoist не вернул идентификатор проекта', { code: 'unexpected' });
            projectId = String(created.id);
            run.projectId = projectId;
            registerCreatedProject(projectId, created.name || newName);
        } else {
            run.projectId = projectId;
        }
        if (run.cancelled) throw new CancelledError();

        const groups = buildTaskGroups(sessions, grouping);
        const sectionByGroup = new Map();
        if (grouping) {
            const namedGroups = groups.filter(g => g.name);
            if (namedGroups.length) {
                setProgress(0, sessions.length, 'Проверяем разделы проекта…');
                const existing = new Map();
                if (mode !== '__new__') {
                    const existingSections = await fetchAllPages('/sections', lastToken, { project_id: projectId }, { signal: run.controller.signal });
                    existingSections.forEach(sec => {
                        if (sec && sec.id && sec.name && !existing.has(sec.name)) existing.set(sec.name, String(sec.id));
                    });
                }
                for (const g of namedGroups) {
                    if (run.cancelled) throw new CancelledError();
                    if (existing.has(g.name)) {
                        sectionByGroup.set(g.key, existing.get(g.name));
                        continue;
                    }
                    setProgress(0, sessions.length, `Создаём раздел «${g.name}»…`);
                    const sec = await todoistRetry(
                        () => todoistRequest('POST', '/sections', lastToken, { body: { name: g.name, project_id: projectId }, signal: run.controller.signal }),
                        { attempts: 3, signal: run.controller.signal }
                    );
                    if (!sec || !sec.id) throw new TodoistError('Todoist не вернул идентификатор раздела', { code: 'unexpected' });
                    sectionByGroup.set(g.key, String(sec.id));
                }
            }
        }

        const queue = [];
        groups.forEach(g => g.tasks.forEach(s => queue.push({ session: s, sectionId: sectionByGroup.get(g.key) || null })));
        if (!queue.length) throw new TodoistError('Нет задач для экспорта', { code: 'unexpected' });
        setProgress(0, queue.length, `Создаём задачи: 0 из ${queue.length}…`);

        let next = 0;
        const worker = async () => {
            while (true) {
                if (run.cancelled || run.error) return;
                const idx = next++;
                if (idx >= queue.length) return;
                const item = queue[idx];
                try {
                    await todoistRetry(
                        () => todoistRequest('POST', '/tasks', lastToken, {
                            body: buildTaskPayload(item.session, projectId, item.sectionId),
                            signal: run.controller.signal
                        }),
                        { attempts: 3, signal: run.controller.signal }
                    );
                    run.created++;
                    setProgress(run.created, queue.length, `Создаём задачи: ${run.created} из ${queue.length}…`);
                } catch (err) {
                    if (err && err.name === 'TodoistCancelled') return;
                    if (!run.error) {
                        run.error = err;
                        run.controller.abort();
                    }
                    return;
                }
            }
        };
        const workerCount = Math.min(TASK_CONCURRENCY, queue.length);
        const workers = [];
        for (let i = 0; i < workerCount; i++) workers.push(worker());
        await Promise.all(workers);

        if (run.error) run.status = 'error';
        else if (run.cancelled) run.status = 'stopped';
        else run.status = 'success';
    } catch (err) {
        if (err && err.name === 'TodoistCancelled') run.status = 'stopped';
        else { run.error = run.error || err; run.status = 'error'; }
    }

    run.finished = true;
    exportRun = null;
    busy = false;
    busyMode = null;
    exportLocked = run.status === 'success' || run.created > 0;
    lastResultStatus = run.status;
    showResult(run, projectId);
    refreshExportUi();
}

// ---------- MODAL ----------
export function isTodoistOpen() {
    return !!(ui.overlay && !ui.overlay.classList.contains('hidden'));
}

export function isTodoistBusy() {
    return busy;
}

export function openTodoistExport() {
    if (!ui.overlay || busy) return;
    resetSession();
    const remembered = readRememberedToken();
    ui.tokenInput.value = remembered;
    ui.remember.checked = !!remembered;
    ui.overlay.classList.remove('hidden');
    refreshExportUi();
    setTimeout(() => { if (isTodoistOpen() && !ui.tokenInput.disabled) ui.tokenInput.focus(); }, 50);
}

export function closeTodoistModal() {
    if (!busy && isTodoistOpen()) {
        ui.overlay.classList.add('hidden');
        resetSession();
    }
}

function initTodoistUI() {
    if (!ui.overlay) return;
    ui.tokenForm.addEventListener('submit', (e) => {
        e.preventDefault();
        connectTodoist();
    });
    ui.tokenInput.addEventListener('input', () => {
        if (!connected || exportLocked) return;
        if (normalizeToken(ui.tokenInput.value) !== lastToken) {
            invalidateConnection();
            setMsg(ui.connectMsg, 'Токен изменён — подключитесь заново.', 'info');
        }
    });
    ui.remember.addEventListener('change', () => {
        if (busy || exportLocked) return;
        if (!ui.remember.checked) writeRememberedToken(null);
    });
    ui.projectSelect.addEventListener('change', () => {
        updateProjectSelectionUI();
        if (!exportLocked && !busy) { hideResult(); setMsg(ui.exportMsg, '', ''); }
        refreshExportUi();
    });
    ui.newProjectName.addEventListener('input', () => {
        if (!exportLocked && !busy) { hideResult(); setMsg(ui.exportMsg, '', ''); }
        refreshExportUi();
    });
    ui.groupWeeks.addEventListener('change', () => {
        if (!exportLocked && !busy) { hideResult(); setMsg(ui.exportMsg, '', ''); }
        refreshExportUi();
    });
    ui.includeCompleted.addEventListener('change', () => {
        if (!exportLocked && !busy) { hideResult(); setMsg(ui.exportMsg, '', ''); }
        refreshExportUi();
    });
    ui.exportBtn.addEventListener('click', () => { startExport(); });
    ui.stopBtn.addEventListener('click', () => { stopExport(); });
    // Если пользователь закрыл вкладку/браузер во время экспорта — просто прерываем запросы.
    window.addEventListener('beforeunload', () => {
        if (exportRun && !exportRun.finished) exportRun.controller.abort();
    });
}

initTodoistUI();
