// Общее изменяемое состояние приложения.
// ES-модули не могут переприсваивать импортированные let-переменные,
// поэтому всё, что меняется между модулями, живёт в объекте store.

export const store = {
    scheduleData: null,
    sessions: [],
    calendarCursor: null,      // { year, month }
    calendarSelected: null,    // ISO date (YYYY-MM-DD)
    ownedCars: new Set(),
    ownedTracks: new Set(),    // base track names
    trackKnowledge: new Map(), // base track name -> level 1..4
    freeCars: new Set(),
    freeTracks: new Set(),
    allCarsList: [],           // [{ name, image, free, cats }]
    allTracksList: [],         // [{ base, image, free, cats }]
    carImageMap: new Map(),
    trackImageMap: new Map(),
    seriesByKey: new Map(),    // category + '::' + series name -> series
    recWeekStarts: new Map(),  // week number -> dominant (main) week start date
    recommendationView: [],
    licenses: { sports_car: 'Rookie', formula_car: 'Rookie', oval: 'Rookie', dirt_oval: 'Rookie', dirt_road: 'Rookie' },
    // Свёрнутость блоков фильтров (true — развёрнут). Сохраняется в localStorage.
    filterPanels: { recommend: false, garage: false, series: false, car: false, track: false, learned: false },
    // Развёрнут ли блок статистики в основной области. Сохраняется в localStorage.
    statsOpen: false,
    timeOpen: false,
    goalOpen: true,          // блок «Цель тренировки» развёрнут по умолчанию
    // Календарь плана: свёрнутость и режим ('month' | 'week'). Сохраняются в localStorage.
    calendarOpen: true,
    calendarView: 'month',
    weekCursor: null,
    dayCursor: null,
    // Компактный режим левого сайдбара. Сохраняется в localStorage.
    sidebarCompact: true,
    lightTheme: false,
    planMiniForm: true
};

// Состояние UI (выбранные серия/машина/трасса, фильтры и т.п.)
export const state = {
    category: null,
    seriesIndex: 0,
    carIndex: 0,
    trackIndex: 0,
    picker: null,
    search: "",
    filter: "all",
    garageTab: "cars",
    garageCategories: [],     // пусто — все категории; можно выбрать несколько
    garageAccess: "all",
    garageKnowledge: "all",
    recCategories: [],        // пусто — все категории; можно выбрать несколько
    recLicenses: [],          // пусто — любые лицензии; можно выбрать несколько
    recKnowledge: [],         // пусто — любой уровень знания трассы; уровни 0..4
    recDate: null,
    recHidePast: true,
    recSetup: 'all',
    recExpanded: null,
    // Массовые операции в плане заездов
    bulkMode: false,
    bulkSelected: new Set(),
    // Фильтры модалки «Мои трассы и изученность». Сохраняются в localStorage.
    learnedFilters: { knowledge: 'all', scope: 'owned', sort: 'priority', categories: [] },
    learnedSeries: { sort: 'week', hidePast: false },  // сортировка/фильтр серий в «Подробностях» карточки
    learnedFocusOpen: false,  // развёрнута ли панель «Что стоит прокачать» (по умолчанию свёрнута)
    learnedExpanded: null,    // base трассы, у которой раскрыты «Подробности» (серии сезона)
    time: "",
    lastTime: "",
    sessionKind: "series",    // 'series' — заезд серии, 'training' — тренировка трассы из гаража
    trainingCar: "",          // имя машины для тренировки
    trainingTrack: "",        // base трассы для тренировки
    goalType: ""              // выбранный тип цели (id из GOAL_TYPES)
};
