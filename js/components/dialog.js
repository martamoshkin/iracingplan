// Кастомные модальные окна подтверждения и уведомления вместо window.confirm/alert.
import { icon } from '../core/icons.js';

function openDialog({
    title = '',
    message = '',
    html = '',
    confirmLabel = 'OK',
    cancelLabel = 'Отмена',
    showCancel = true,
    danger = false,
    iconName = 'circle-help'
}) {
    return new Promise(resolve => {
        const overlay = document.createElement('div');
        overlay.className = 'ui-dialog-overlay';

        const dialog = document.createElement('div');
        dialog.className = `ui-dialog${danger ? ' danger' : ''}`;
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');

        const header = document.createElement('div');
        header.className = 'ui-dialog-header';

        const iconEl = document.createElement('div');
        iconEl.className = 'ui-dialog-icon';
        iconEl.innerHTML = icon(iconName);

        const content = document.createElement('div');
        content.className = 'ui-dialog-content';

        let titleId = '';
        if (title) {
            const titleEl = document.createElement('h3');
            titleEl.className = 'ui-dialog-title';
            titleId = `uiDialogTitle${Date.now()}`;
            titleEl.id = titleId;
            titleEl.textContent = title;
            content.appendChild(titleEl);
            dialog.setAttribute('aria-labelledby', titleId);
        }

        if (html) {
            const bodyEl = document.createElement('div');
            bodyEl.className = 'ui-dialog-body';
            bodyEl.innerHTML = html;
            content.appendChild(bodyEl);
        } else if (message) {
            const textEl = document.createElement('p');
            textEl.className = 'ui-dialog-text';
            textEl.textContent = message;
            content.appendChild(textEl);
        }

        header.appendChild(iconEl);
        header.appendChild(content);

        const actions = document.createElement('div');
        actions.className = 'ui-dialog-actions';

        let closed = false;
        const close = result => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.classList.remove('show');
            setTimeout(() => overlay.remove(), 180);
            resolve(result);
        };

        const onKey = e => {
            if (e.key === 'Escape') {
                e.preventDefault();
                close(showCancel ? false : true);
            }
        };

        let cancelBtn = null;
        if (showCancel) {
            cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'ui-dialog-btn';
            cancelBtn.textContent = cancelLabel;
            cancelBtn.addEventListener('click', () => close(false));
            actions.appendChild(cancelBtn);
        }

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'ui-dialog-btn primary';
        confirmBtn.textContent = confirmLabel;
        confirmBtn.addEventListener('click', () => close(true));
        actions.appendChild(confirmBtn);

        dialog.appendChild(header);
        dialog.appendChild(actions);
        overlay.appendChild(dialog);

        overlay.addEventListener('mousedown', e => {
            if (e.target === overlay) close(showCancel ? false : true);
        });
        document.addEventListener('keydown', onKey, true);

        document.body.appendChild(overlay);
        requestAnimationFrame(() => {
            overlay.classList.add('show');
            confirmBtn.focus({ preventScroll: true });
        });
    });
}

export function uiConfirm(message, opts = {}) {
    return openDialog({
        title: opts.title || 'Подтвердите действие',
        message,
        html: opts.html || '',
        confirmLabel: opts.confirmLabel || 'Подтвердить',
        cancelLabel: opts.cancelLabel || 'Отмена',
        showCancel: true,
        danger: !!opts.danger,
        iconName: opts.icon || (opts.danger ? 'triangle-alert' : 'circle-help')
    });
}

export function uiAlert(message, opts = {}) {
    return openDialog({
        title: opts.title || 'Уведомление',
        message,
        confirmLabel: opts.confirmLabel || 'Понятно',
        showCancel: false,
        danger: !!opts.danger,
        iconName: opts.icon || (opts.danger ? 'circle-alert' : 'circle-alert')
    }).then(() => undefined);
}
