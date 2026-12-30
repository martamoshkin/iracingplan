// Ранняя инициализация темы: выполняется обычным (не module) скриптом сразу
// при разборе <body>, до отрисовки контента — чтобы светлая тема не мигала.
(function () {
    try {
        var raw = localStorage.getItem('iracing_theme_v1');
        if (raw !== null && JSON.parse(raw) === true && document.body) {
            document.body.classList.add('light');
        }
    } catch (e) { /* битое значение — остаёмся в тёмной теме */ }
})();
