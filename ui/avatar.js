import { esc, icon } from '../core/const.js';

// В шапке и портретах общий элемент, включая обработку ошибок загрузки в window.js.
export function avatarHtml(src, side, compact = false, fallback = null) {
    return `<div class="am-avatar am-avatar-${side}${compact ? ' amt-avatar' : ''}" aria-hidden="true">
        ${src ? `<img src="${esc(src)}" alt=""${fallback && fallback !== src ? ` data-fallback="${esc(fallback)}"` : ''} decoding="async">` : ''}
        <span class="am-avatar-empty"${src ? ' hidden' : ''}>${icon('fa-user')}</span>
    </div>`;
}
