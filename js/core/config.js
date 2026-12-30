// Константы и справочники приложения.

// --- PLACEHOLDERS (векторные, без эмодзи) ---
const PLACEHOLDER_CAR = "data:image/svg+xml;utf8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 225'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#27272a'/><stop offset='100%' stop-color='#18181b'/></linearGradient></defs><rect width='400' height='225' fill='url(#g)'/><g transform='translate(152 64) scale(4)' fill='none' stroke='#a1a1aa' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'><path d='M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2'/><circle cx='7' cy='17' r='2'/><path d='M9 17h6'/><circle cx='17' cy='17' r='2'/></g></svg>"
);
const PLACEHOLDER_TRACK = "data:image/svg+xml;utf8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 225'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#27272a'/><stop offset='100%' stop-color='#18181b'/></linearGradient></defs><rect width='400' height='225' fill='url(#g)'/><g transform='translate(152 64) scale(4)' fill='none' stroke='#a1a1aa' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'><path d='M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528'/></g></svg>"
);

const CATEGORY_META = {
    "OVAL": { icon: "circle-dot", color: "#f97316", label: "Овалы" },
    "SPORTS CAR": { icon: "car", color: "#06b6d4", label: "Спорткары" },
    "FORMULA CAR": { icon: "gauge", color: "#a855f7", label: "Формулы" },
    "DIRT OVAL": { icon: "circle-dashed", color: "#eab308", label: "Грязь: овал" },
    "DIRT ROAD": { icon: "trees", color: "#22c55e", label: "Грязь: трасса" },
    "UNRANKED": { icon: "flag", color: "#71717a", label: "Без лицензии" }
};

const DEFAULT_CATEGORY = "SPORTS CAR";

const PICKER_TITLES = {
    category: "Выберите категорию",
    series: "Выберите серию",
    car: "Выберите машину",
    track: "Выберите трассу и неделю",
    garage: "Мой гараж",
    recommend: "Подобрать заезд",
    learned: "Мои трассы и изученность"
};

// Типы цели заезда (выбор вместо текстового поля «Цель тренировки»).
const GOAL_TYPES = [
    { id: 'race', label: 'Гонка', icon: 'flag' },
    { id: 'practice', label: 'Тренировка', icon: 'wrench' },
    { id: 'qualify', label: 'Квалификация', icon: 'timer' },
    { id: 'learn', label: 'Изучение трассы', icon: 'graduation-cap' },
    { id: 'setup', label: 'Настройка машины', icon: 'sliders-horizontal' }
];

function goalTypeMeta(id) {
    return GOAL_TYPES.find(g => g.id === id) || null;
}

// Текст цели сессии: тип из списка или устаревший свободный текст.
function sessionGoalText(session) {
    if (!session) return '';
    const meta = goalTypeMeta(session.goalType);
    if (meta) return meta.label;
    return String(session.goal || '').trim();
}

// --- LICENSES ---
const LICENSE_RANKS = { 'Rookie': 0, 'D': 1, 'C': 2, 'B': 3, 'A': 4, 'Pro': 5 };
const LICENSE_ORDER = ['Rookie', 'D', 'C', 'B', 'A', 'Pro'];
const LICENSE_LABELS = { 'Rookie': 'Rookie', 'D': 'Class D', 'C': 'Class C', 'B': 'Class B', 'A': 'Class A', 'Pro': 'Pro' };
const LICENSE_SHORT = { 'Rookie': 'Rk', 'D': 'D', 'C': 'C', 'B': 'B', 'A': 'A', 'Pro': 'Pro' };
const LICENSE_COLORS = {
    'Rookie': '#f43f5e',
    'D': '#f97316',
    'C': '#eab308',
    'B': '#22c55e',
    'A': '#38bdf8',
    'Pro': '#a855f7'
};
const LICENSE_DISCIPLINES = [
    { id: 'sports_car', name: 'Sports Car', icon: 'car', desc: 'Кузовные и GT-серии: GT3, TCR, MX-5, Porsche Cup и др.' },
    { id: 'formula_car', name: 'Формула', icon: 'gauge', desc: 'Открытые колёса: F4, Super Formula, INDYCAR, Formula Vee и др.' },
    { id: 'oval', name: 'Овал', icon: 'circle-dot', desc: 'Овальные серии: NASCAR, ARCA, Street Stock и др.' },
    { id: 'dirt_oval', name: 'Грязь: овал', icon: 'circle-dashed', desc: 'Грунтовые овалы: спринт-кары, модифицированные, Late Model' },
    { id: 'dirt_road', name: 'Грязь: трасса', icon: 'trees', desc: 'Ралли-кросс и Off-Road грузовики' }
];
const CATEGORY_DISCIPLINE = {
    'OVAL': 'oval',
    'SPORTS CAR': 'sports_car',
    'FORMULA CAR': 'formula_car',
    'DIRT OVAL': 'dirt_oval',
    'DIRT ROAD': 'dirt_road'
};

// --- TRACK KNOWLEDGE LEVELS ---
const KNOWLEDGE_LEVELS = [
    { level: 0, icon: 'circle-dashed', name: 'Не изучена', chip: 'Не изучена', step: '—' },
    { level: 1, icon: 'sprout', name: 'Знакомлюсь', chip: 'Знакомлюсь', step: 'Старт' },
    { level: 2, icon: 'drafting-compass', name: 'Знаю траекторию', chip: 'Траектория', step: 'Траект.' },
    { level: 3, icon: 'flag', name: 'Уверенно катаю', chip: 'Уверенно', step: 'Уверенно' },
    { level: 4, icon: 'trophy', name: 'Мастер', chip: 'Мастер', step: 'Мастер' }
];
const TRACK_KNOWLEDGE_KEY = 'iracing_track_knowledge_v1';
const UI_STATE_KEY = 'iracing_ui_state_v1';
const FILTER_PANELS_KEY = 'iracing_filter_panels_v1';
const STATS_OPEN_KEY = 'iracing_stats_open_v1';
const TIME_OPEN_KEY = 'iracing_time_open_v1';
const CAL_OPEN_KEY = 'iracing_cal_open_v1';
const CAL_VIEW_KEY = 'iracing_cal_view_v1';
const SB_COMPACT_KEY = 'iracing_sidebar_compact_v1';
const THEME_KEY = 'iracing_theme_v1';
const PLAN_MODE_KEY = 'iracing_plan_mode_v1';
const GOAL_OPEN_KEY = 'iracing_goal_open_v1';
const REC_FILTERS_KEY = 'iracing_rec_filters_v1';
const LEARNED_FILTERS_KEY = 'iracing_learned_filters_v1';
const LEARNED_FOCUS_KEY = 'iracing_learned_focus_open_v2';
const LEARNED_SERIES_KEY = 'iracing_learned_series_v1';

const MONTH_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTH_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTH_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAY_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const WEEKDAY_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const DAY_JS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };
const DAY_RU = { Mon: 'Пн', Tue: 'Вт', Wed: 'Ср', Thu: 'Чт', Fri: 'Пт', Sat: 'Сб', Sun: 'Вс' };

export {
    PLACEHOLDER_CAR,
    PLACEHOLDER_TRACK,
    CATEGORY_META,
    DEFAULT_CATEGORY,
    PICKER_TITLES,
    GOAL_TYPES,
    goalTypeMeta,
    sessionGoalText,
    LICENSE_RANKS,
    LICENSE_ORDER,
    LICENSE_LABELS,
    LICENSE_SHORT,
    LICENSE_COLORS,
    LICENSE_DISCIPLINES,
    CATEGORY_DISCIPLINE,
    KNOWLEDGE_LEVELS,
    TRACK_KNOWLEDGE_KEY,
    UI_STATE_KEY,
    FILTER_PANELS_KEY,
    STATS_OPEN_KEY,
    TIME_OPEN_KEY,
    CAL_OPEN_KEY,
    CAL_VIEW_KEY,
    SB_COMPACT_KEY,
    THEME_KEY,
    PLAN_MODE_KEY,
    GOAL_OPEN_KEY,
    REC_FILTERS_KEY,
    LEARNED_FILTERS_KEY,
    LEARNED_FOCUS_KEY,
    LEARNED_SERIES_KEY,
    MONTH_NOM,
    MONTH_SHORT,
    MONTH_GEN,
    WEEKDAY_SHORT,
    WEEKDAY_FULL,
    DAY_JS,
    DAY_RU
};
