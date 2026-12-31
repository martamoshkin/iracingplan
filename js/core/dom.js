// Ссылки на статические элементы оболочки index.html.
export const dateInput = document.getElementById('dateInput');
export const timeInput = document.getElementById('timeInput');
export const sessionList = document.getElementById('sessionList');
export const toast = document.getElementById('toast');
export const overlay = document.getElementById('modalOverlay');
export const modalGrid = document.getElementById('modalGrid');
export const modalFilters = document.getElementById('modalFilters');
export const modalLicenseBar = document.getElementById('modalLicenseBar');
export const modalTitle = document.getElementById('modalTitle');
export const modalSubtitle = document.getElementById('modalSubtitle');
export const searchInput = document.getElementById('searchInput');

// --- IMAGE FALLBACK (capture phase error listener) ---
document.addEventListener('error', function (e) {
    const t = e.target;
    if (t && t.tagName === 'IMG' && !t.dataset.fallbackApplied) {
        t.dataset.fallbackApplied = '1';
        if (t.dataset.fallback) t.src = t.dataset.fallback;
    }
}, true);
