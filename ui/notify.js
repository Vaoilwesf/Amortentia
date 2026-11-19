/*
 * Уведомления Амортенции: что расширение изменило в памяти пары и что из этого дойдёт до ролевой, плюс сбои чтения.
 * Карточка в стиле окна — зеркальное дымчатое стекло с пепельно-розовым акцентом; в виде «тема таверны» —
 * цвета и размытие темы. Полоска внизу показывает, сколько карточке осталось; пока на неё смотрят
 * (мышь над ней или палец на ней), время стоит. Смахнуть в сторону — закрыть, нажать — открыть окно.
 * На ПК — справа сверху, на телефоне — под верхней панелью таверны во всю ширину.
 */
import { ID, TITLE, esc, icon } from '../core/const.js';
import { settings } from '../core/settings.js';

const LIMIT = 3;            // больше трёх сразу — старые уходят
const FLING = 64;           // столько пикселей в сторону — и карточка улетает

let stack = null;

function host() {
    if (!stack) {
        stack = document.createElement('div');
        stack.id = `${ID}-toasts`;
        stack.className = 'am-toasts rl-root';
        stack.setAttribute('aria-live', 'polite');
    }
    stack.classList.toggle('am-theme', settings().look === 'theme');
    if (!stack.isConnected) document.body.append(stack);
    return stack;
}

/**
 * Показать уведомление.
 * @param {object} o
 * @param {string} o.title верхняя строка
 * @param {string[]} o.lines до трёх строк текста (не обрезаются)
 * @param {string} [o.why] почему — мелкой строкой внизу
 * @param {string} [o.icon] значок Font Awesome
 * @param {'accent'|'up'|'down'|'calm'|'warn'} [o.tone] цвет значка, полоски и рамки
 * @param {number} [o.time] мс; 0 — пока не закроют
 * @param {string} [o.action] подпись кнопки
 * @param {Function} [o.onAction] кнопка
 * @param {Function} [o.onOpen] нажатие на саму карточку
 */
export function toast({ title = TITLE, lines = [], why = '', icon: ic = 'fa-heart-pulse', tone = 'accent', time = 7000, action = '', onAction = null, onOpen = null } = {}) {
    const box = host();
    while (box.children.length >= LIMIT) box.firstElementChild.remove();

    const card = document.createElement('div');
    card.className = `am-toast am-tone-${tone}`;
    card.setAttribute('role', 'status');
    card.innerHTML = `
        <span class="am-toast-ic" aria-hidden="true">${icon(ic)}</span>
        <div class="am-toast-body">
            <div class="am-toast-title">${esc(title)}</div>
            ${lines.slice(0, 3).map(l => `<div class="am-toast-line">${esc(l)}</div>`).join('')}
            ${why ? `<div class="am-toast-why">${esc(why)}</div>` : ''}
        </div>
        ${action ? `<button type="button" class="am-toast-act">${esc(action)}</button>` : ''}
        <button type="button" class="am-toast-x" aria-label="Закрыть уведомление">${icon('fa-xmark')}</button>
        ${time ? `<span class="am-toast-bar" style="animation-duration:${time}ms" aria-hidden="true"></span>` : ''}`;
    box.append(card);

    let gone = false;
    let timer = null;
    let rest = time;
    let since = Date.now();

    const remove = (dir = 0) => {
        if (gone) return;
        gone = true;
        clearTimeout(timer);
        card.classList.add('am-toast-out');
        if (dir) card.style.transform = `translateX(${dir > 0 ? 120 : -120}%)`;
        setTimeout(() => { card.remove(); if (!box.children.length) box.remove(); }, 240);
    };
    const hold = () => {
        if (!time || gone || card.classList.contains('am-toast-held')) return;
        clearTimeout(timer);
        rest -= Date.now() - since;
        card.classList.add('am-toast-held');
    };
    const go = () => {
        if (!time || gone || !card.classList.contains('am-toast-held')) return;
        card.classList.remove('am-toast-held');
        since = Date.now();
        timer = setTimeout(remove, Math.max(900, rest));
    };
    if (time) timer = setTimeout(remove, time);

    card.querySelector('.am-toast-x').addEventListener('click', e => { e.stopPropagation(); remove(); });
    card.querySelector('.am-toast-act')?.addEventListener('click', e => { e.stopPropagation(); remove(); onAction?.(); });
    card.addEventListener('mouseenter', hold);
    card.addEventListener('mouseleave', go);

    // палец: короткое нажатие — открыть, смахивание — закрыть
    let start = null;
    let shift = 0;
    card.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        start = e.clientX;
        shift = 0;
        card.setPointerCapture?.(e.pointerId);
        card.classList.add('am-toast-drag');
        hold();
    });
    card.addEventListener('pointermove', e => {
        if (start === null) return;
        shift = e.clientX - start;
        card.style.transform = `translateX(${shift}px)`;
        card.style.opacity = String(Math.max(0.25, 1 - Math.abs(shift) / 220));
    });
    const up = cancel => {
        if (start === null) return;
        start = null;
        card.classList.remove('am-toast-drag');
        if (!cancel && Math.abs(shift) > FLING) { remove(shift); return; }
        card.style.transform = '';
        card.style.opacity = '';
        if (!cancel && Math.abs(shift) < 6 && onOpen) { remove(); onOpen(); return; }
        if (!card.matches(':hover')) go();
    };
    card.addEventListener('pointerup', () => up(false));
    card.addEventListener('pointercancel', () => up(true));
    return { close: () => remove() };
}

/** Вид поменяли (Smoked Glass ↔ тема таверны) — открытые уведомления тоже */
export function restyleToasts() {
    stack?.classList.toggle('am-theme', settings().look === 'theme');
}
