// Смена лицензии дисциплины (вкладка «Мой гараж → Лицензии»).
import { store, state } from '../core/store.js';
import { LICENSE_ORDER } from '../core/config.js';
import { saveLicenses } from '../services/storage.js';
import { refreshSelectors, refreshLicenseSummary } from '../components/sidebar.js';
import { updateStats } from '../components/stats.js';
import { renderPicker } from '../components/picker.js';

export function setLicense(discipline, cls) {
    if (!LICENSE_ORDER.includes(cls)) return;
    store.licenses[discipline] = cls;
    saveLicenses();
    refreshSelectors();
    refreshLicenseSummary();
    updateStats();
    if (state.picker) renderPicker(true);
}
