// Всплывающее уведомление внизу экрана.
import { toast } from '../core/dom.js';

export function showToast(title, sub) {
    const titleEl = document.getElementById('toastTitle');
    const subEl = document.getElementById('toastSub');
    const hasTitle = typeof title === 'string' && title.length > 0;
    const hasSub = typeof sub === 'string' && sub.length > 0;
    if (titleEl) titleEl.textContent = hasTitle ? title : 'Сессия добавлена';
    if (subEl) subEl.textContent = hasSub ? sub : (hasTitle ? '' : 'План успешно обновлен');
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}
