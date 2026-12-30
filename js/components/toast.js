// Всплывающее уведомление внизу экрана.
import { toast } from '../core/dom.js';

let hideTimer = null;

export function showToast(title, sub) {
    const titleEl = document.getElementById('toastTitle');
    const subEl = document.getElementById('toastSub');
    const hasTitle = typeof title === 'string' && title.length > 0;
    const hasSub = typeof sub === 'string' && sub.length > 0;
    if (titleEl) titleEl.textContent = hasTitle ? title : 'Сессия добавлена';
    if (subEl) {
        const subText = hasSub ? sub : (hasTitle ? '' : 'План обновлён');
        subEl.textContent = subText;
        // пустая подпись не должна занимать место и создавать пустоту в тосте
        subEl.hidden = !subText;
    }
    toast.classList.add('show');
    // повторный вызов перезапускает таймер, а не скрывает тост раньше срока
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}
