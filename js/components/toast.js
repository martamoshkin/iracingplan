// Всплывающее уведомление внизу экрана.
import { toast } from '../core/dom.js';

export function showToast(title, sub) {
    const titleEl = toast.querySelector('div > div');
    const subEl = toast.querySelector('div > div:nth-child(2)');
    if (titleEl && title) titleEl.textContent = title;
    if (subEl && sub) subEl.textContent = sub;
    else if (title && !sub) subEl.textContent = '';
    else if (!title) { titleEl.textContent = 'Сессия добавлена'; subEl.textContent = 'План успешно обновлен'; }
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}
