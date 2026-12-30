// Объёмы топливных баков машин iRacing (литры).
// iRacing не отдаёт эти данные ни в расписании, ни в Data API, ни на страницах
// машин — значения собираются вручную из сима/сообщества. Таблица — стартовая
// подстановка в калькуляторе стратегии; поле «Бак» всегда можно поправить,
// поправленное значение сохраняется в заезде.
//
// Пополнение: измерьте в симе (гараж → топливо, максимум ползунка) и добавьте
// строку с точным именем машины из schedule.json.
export const CAR_TANK_LITERS = {
    // пример: 'Ferrari 296 GT3': 110,
};

// Стартовый бак, если машины нет в таблице.
export const DEFAULT_TANK_LITERS = 110;

export function carTankLiters(carName) {
    if (carName && Object.prototype.hasOwnProperty.call(CAR_TANK_LITERS, carName)) {
        return CAR_TANK_LITERS[carName];
    }
    return DEFAULT_TANK_LITERS;
}
