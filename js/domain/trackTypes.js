// Классификация трасс по характеру и совместимость с поведением машин.
// Эвристики по названиям: iRacing-трассы имеют узнаваемые имена, категория
// серии уже задаёт базовый тип (овал/дорога/дёрт), здесь уточняем характер.

// Типы трасс: иконка, название, совет «что здесь раскрывается».
export const TRACK_TYPES = {
    superspeedway: {
        icon: 'gauge',
        label: 'Суперспидвей • пак-рейсинг',
        advice: 'Решает слипстрим и работа в группе, а не одиночная мощь. Раскрываются машины с ограниченной мощностью: Cup, ARCA, Trucks.'
    },
    banked_oval: {
        icon: 'circle-dot',
        label: 'Банкингованный овал',
        advice: 'Высокий банкинг и скоростные дуги: любят мощные тяжёлые машины с хорошей тягой на выходе из поворота.'
    },
    short_oval: {
        icon: 'target',
        label: 'Короткий плоский овал',
        advice: 'Главное — торможение и тяга с малых скоростей. Мощь почти не помогает: маломощные стоки здесь на равных с топовой техникой.'
    },
    dirt_oval: {
        icon: 'shovel',
        label: 'Дёрт-овал',
        advice: 'Грунт: машина постоянно в скольжении. Нужны автомобили, заточенные под дрейф и непрерывную работу рулём.'
    },
    fast_road: {
        icon: 'zap',
        label: 'Скоростная дорога',
        advice: 'Длинные прямые и быстрые дуги: решают мощность и максималка — Corvette и Mustang; в быстрых дугах сильны McLaren и BMW. Тяге и точности входа здесь тесно (Porsche).'
    },
    tech_road: {
        icon: 'drafting-compass',
        label: 'Техничная трасса',
        advice: 'Средние скорости, ротация и тяжёлые торможения: важны тяга на выходе и точный вход — Porsche, Acura, Lamborghini, Audi (в GT4 — Cayman). Максималка почти не помогает.'
    },
    street: {
        icon: 'traffic-cone',
        label: 'Стрит-курс',
        advice: 'Медленные выезды, жёсткие торможения и стены: сильны Porsche и Mercedes; поребрики и живучесть — Mercedes, BMW, Audi. Ошибка стоит заезда.'
    },
    roval: {
        icon: 'route',
        label: 'Ровал • овал + дорога',
        advice: 'Смесь скоростей: нужен баланс максималки на прямых и сцепления в поворотах — универсалы GT3, Mustang хорош на овальных участках.'
    },
    rallycross: {
        icon: 'trees',
        label: 'Ралликросс • смешанное покрытие',
        advice: 'Прыжки и разный грунт под колёсами: важен старт и агрессивная подача мощности.'
    },
    road: {
        icon: 'flag',
        label: 'Классическая дорога',
        advice: 'Сбалансированный профиль: поребрики и стабильность важнее одной сильной стороны — BMW, Mercedes, Audi, Ferrari; на длинных отрезках надёжна Aston Martin.'
    }
};

// Плоские короткие овалы (узнаваемые имена).
const SHORT_OVAL_RE = /langley|south boston|usa international|martinsville|new smyrna|five flags|hickory|thompson|stafford|ace speedway|carteret|anderson speedway|bowman gray|legends oval|irwindale|flat rock|kalamazoo|jonesville|lonesome pine|orange county speedway|iowa speedway|milwaukee/i;
const SUPER_RE = /daytona|talladega|auto club|indianapolis motor speedway - oval|pocono|mis - oval|mic?higan international|atlanta super/i;
const FAST_ROAD_RE = /monza|spa-francorchamps|24 heures|le mans|road america|daytona.*(road|infield)|silverstone|paul ricard - grand prix/i;
const TECH_ROAD_RE = /lédenon|ledenon|tsukuba|okayama|lime rock|zolder|cadwell|summit point|jefferson|mid-ohio|pitt ?race|pittsburgh|thunderhill|watkins glen - short|brands hatch - indy|owa.*k.*rie|sebring - short/i;
const STREET_RE = /street course|street circuit|adelaide|long beach|surfers|norisring|dallas|belle isle|detroit|toronto|vancouver|st\.? ?petersburg/i;
const ROVAL_RE = /roval|infield road course|competition/i;
const RALLYCROSS_RE = /rallycross|rallyx/i;
const OVAL_NAME_RE = /\boval\b|superspeedway|speedway$|milwaukee mile|asphalt$/i;
const NOT_OVAL_RE = /road course|infield|bike|competition|rally|road atlanta|mount panorama|circuit of the americas|watkins glen|sonoma|road america|sebring|mid-ohio|barber|portland|oschersleben|oulton park|monza - junior|fuji|motegi - (grand prix|east)/i;

// Определяет тип трассы по полному названию и категории серии.
export function classifyTrackType(trackStr, category) {
    const t = String(trackStr || '');
    if (category === 'DIRT OVAL') return 'dirt_oval';
    if (category === 'DIRT ROAD') return 'rallycross';
    if (RALLYCROSS_RE.test(t)) return 'rallycross';
    // Грунт по названию: оваловые серии (Cup, Sprint Car Cup) ездят и на дёрт-неделях.
    if (/\bdirt\b/i.test(t)) return 'dirt_oval';
    // Сначала специфичные овалы и «городские» профили: оваловые серии
    // (SRX, Euro NASCAR, Cup) ездят и на дорогах — категория не решает всё.
    if (SHORT_OVAL_RE.test(t)) return 'short_oval';
    if (ROVAL_RE.test(t)) return 'roval';
    if (STREET_RE.test(t)) return 'street';
    if (SUPER_RE.test(t) && !NOT_OVAL_RE.test(t)) return 'superspeedway';
    if ((category === 'OVAL' || OVAL_NAME_RE.test(t)) && !NOT_OVAL_RE.test(t)) return 'banked_oval';
    if (FAST_ROAD_RE.test(t)) return 'fast_road';
    if (TECH_ROAD_RE.test(t)) return 'tech_road';
    return 'road';
}

// Архетипы поведения машин: по каким типам трасс машина раскрывается (loved)
// и где ей тяжело (hard). Остальные типы — нейтрально.
const CAR_ARCHETYPES = [
    {
        id: 'stock_light', label: 'Стоки (малая мощность)',
        re: /street stock|late model stock|mini stock|legends ford/i,
        loved: ['short_oval', 'dirt_oval'],
        hard: ['fast_road', 'superspeedway', 'tech_road']
    },
    {
        id: 'dirt_special', label: 'Дёрт и ралли',
        re: /sprint car|silver crown|chili|midget|dirt late model|fiesta rs wrc|wrx|cross car|off road|beetle/i,
        loved: ['dirt_oval', 'rallycross', 'short_oval'],
        hard: ['fast_road', 'street', 'tech_road']
    },
    {
        id: 'stock_power', label: 'Стоки (мощные: Cup, ARCA)',
        re: /nascar|arca|gen 4|srx|super late model|modified|euro nascar/i,
        loved: ['superspeedway', 'banked_oval'],
        hard: ['tech_road', 'street', 'dirt_oval']
    },
    {
        id: 'openwheel_oval', label: 'Формулы-овал (IndyCar)',
        re: /dallara il-15|ir18|indy pro 2000|dw12/i,
        loved: ['superspeedway', 'banked_oval'],
        hard: ['dirt_oval']
    },
    {
        id: 'light_nimble', label: 'Лёгкие и юркие',
        re: /formula vee|mazda mx-5|spec racer|caterham|kia optima|gr86|m2 racing|renault clio|mission r/i,
        loved: ['tech_road', 'street'],
        hard: ['superspeedway']
    },
    {
        id: 'formula_hf', label: 'Формулы',
        re: /fia f4|dallara f3|skip barber|ray ff1600|ir-01|lotus 49|lotus 79|w13|super formula|usf ?2000/i,
        loved: ['fast_road', 'road'],
        hard: ['dirt_oval']
    },
    {
        id: 'tcr', label: 'Туринг / TCR',
        re: /tcr|stock car brasil|elantra|veloster|civic|optima/i,
        loved: ['street', 'tech_road'],
        hard: ['superspeedway', 'dirt_oval']
    },
    {
        id: 'gt_sport', label: 'GT (GT3 / GT4 / Cup)',
        re: /gt3|gt4|911 cup|296 challenge|cayman|amg gt4|570s|vantage gt4|temerario|corvette z06|audi 90 gto/i,
        loved: ['fast_road', 'road'],
        hard: ['dirt_oval', 'short_oval', 'superspeedway']
    },
    {
        id: 'proto_fuel', label: 'Прототипы и GTE',
        re: /gtp|963|499p|v-series|arx-06|m hybrid|valkyrie|lmh|ligier|p217|arx-01|zx-t|gte|gt1|gt2|rsr|c8\.r|m8|radical/i,
        loved: ['fast_road', 'road'],
        hard: ['short_oval', 'dirt_oval']
    },
    {
        id: 'muscle_road', label: 'Маслкары',
        re: /cts-v|fr500s|supercars|mustang fr500/i,
        loved: ['road', 'street'],
        hard: ['dirt_oval']
    }
];

export function carArchetype(name) {
    const n = String(name || '');
    return CAR_ARCHETYPES.find(a => a.re.test(n)) || null;
}

// Особенности конкретных машин. Основа — методика «профиль трассы → машина»
// (эвристика по обзорам Coach Dave Academy, BoP держит классы близко):
//   • прямые → Corvette/Mustang GT3 (мощь), BMW/Mustang GT4
//   • быстрые дуги, аэро → McLaren/BMW, прижим — Ferrari/Audi
//   • техничные, ротация → Acura, Lamborghini/Audi, Porsche (GT4: Cayman)
//   • медленные выезды, торможения → Porsche, Mercedes
//   • поребрики и живучесть → Mercedes, BMW, Audi
//   • длинная гонка → Aston, BMW, Mustang
const CAR_AFFINITY_OVERRIDES = [
    // — GT3 —
    { re: /porsche 911 gt3 r|911 cup/i, loved: ['tech_road', 'street'], hard: ['fast_road'] },
    { re: /mercedes-amg gt3/i, loved: ['street', 'tech_road'], hard: [] },
    { re: /acura nsx gt3/i, loved: ['tech_road', 'fast_road'], hard: [] },
    { re: /lamborghini/i, loved: ['tech_road', 'road'], hard: [] },
    { re: /audi r8 lms/i, loved: ['tech_road', 'road'], hard: [] },
    { re: /mclaren 720s/i, loved: ['fast_road', 'road'], hard: [] },
    { re: /bmw m4 gt3/i, loved: ['fast_road', 'road'], hard: [] },
    { re: /ferrari 296 gt3/i, loved: ['road', 'fast_road'], hard: [] },
    { re: /vantage gt3/i, loved: ['road'], hard: [] },
    { re: /ford mustang gt3/i, loved: ['fast_road', 'roval'], hard: ['tech_road'] },
    { re: /corvette z06 gt3/i, loved: ['fast_road'], hard: ['tech_road'] },
    // — GT4 —
    { re: /amg gt4/i, loved: ['street', 'road'], hard: [] },
    { re: /mustang gt4/i, loved: ['fast_road', 'street', 'road'], hard: [] },
    { re: /m4 gt4/i, loved: ['fast_road'], hard: [] },
    { re: /cayman/i, loved: ['tech_road'], hard: [] },
    { re: /570s/i, loved: ['tech_road'], hard: [] },
    { re: /vantage gt4/i, loved: ['road'], hard: [] },
    // — GTE / GT1 / GT2 —
    { re: /porsche 911 rsr/i, loved: ['tech_road'], hard: ['fast_road'] },
    { re: /corvette c8\.r|c6\.r|dbr9|ford gt gt2|m8 gte/i, loved: ['fast_road'], hard: [] },
    // — Электро и прототипы-шасси —
    { re: /mission r/i, loved: ['tech_road', 'street'], hard: [] },
    { re: /radical sr10/i, loved: ['tech_road', 'fast_road'], hard: [] },
    { re: /v-series/i, loved: ['fast_road', 'road'], hard: [] }
];

// Итоговая привязка машины к типам трасс: архетип + персональные особенности.
export function carAffinity(name) {
    const arch = carArchetype(name);
    const o = CAR_AFFINITY_OVERRIDES.find(o => o.re.test(String(name || '')));
    if (!o) return arch ? { loved: arch.loved, hard: arch.hard, arch } : null;
    return { loved: o.loved, hard: o.hard, arch };
}

// Оценка соответствия типа трассы списку машин (по архетипам).
// Возвращает { loved: [имена], hard: [имена] }.
export function trackFitForCars(carNames, typeId) {
    const loved = [];
    const hard = [];
    for (const name of carNames) {
        const a = carAffinity(name);
        if (!a) continue;
        if (a.loved.includes(typeId)) loved.push(name);
        else if (a.hard.includes(typeId)) hard.push(name);
    }
    return { loved, hard };
}
