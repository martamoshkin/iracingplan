// JXA-раннер тестов стратегии (Node в этой среде не установлен).
// Запуск из корня репозитория: osascript -l JavaScript tests/run.jxa.js
ObjC.import('Foundation');

const fm = $.NSFileManager.defaultManager;
const cwd = ObjC.unwrap(fm.currentDirectoryPath);

function load(rel) {
    const abs = $(cwd + '/' + rel);
    const src = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(abs, $.NSUTF8StringEncoding, null));
    if (src === null) throw new Error('cannot read ' + rel);
    return src
        .replace(/^import[^\n]*\n/gm, '')
        .replace(/^export\s+/gm, '');
}

const moduleSrc = load('js/domain/raceStrategy.js');
const testSrc = load('tests/raceStrategy.test.js');
const fn = new Function(moduleSrc + '\n' + testSrc + '\nreturn run(fuelPlan, distributeStints);');
const fails = fn();
if (fails && fails.length) {
    'FAIL:\n' + fails.map(f => '  - ' + f).join('\n');
} else {
    'All strategy tests passed';
}
