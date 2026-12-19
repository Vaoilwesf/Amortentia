/*
 * Инфоблок в чате — одна строка у последнего ответа бота: сверху, посередине или снизу (по образцу Hearthtide).
 * Нажатие открывает окно отношений. В настройках строку можно выключить.
 * После перерисовки сообщения возвращаем строку к тому же тексту, оставляя место соседним блокам.
 */
import { settings } from '../core/settings.js';
import { lineHtml } from './view.js';

let block = null;       // наш узел
let blockAt = null;     // номер сообщения, где он стоит
let source = null;      // (index) → { state, st } | null — задаёт index.js
let hold = false;       // идёт генерация: текст ещё пишется

export const setBlockSource = fn => { source = fn; };
export const holdBlock = v => { hold = v; };

const mesEl = id => document.querySelector(`#chat .mes[mesid="${id}"]`);
const isOurs = n => n?.nodeType === 1 && n.classList?.contains('rl-ib');

// #region Куда ставить

const TAIL_TAGS = /^(IMG|VIDEO|AUDIO|IFRAME|PICTURE|FIGURE|CANVAS|SVG|OBJECT|EMBED|BR|HR|STYLE|SCRIPT|TEMPLATE|LINK|META|BUTTON|INPUT|TEXTAREA|SELECT)$/;
const BOX_TAGS = /^(DIV|SECTION|ASIDE|DETAILS|FORM|NAV)$/;
function hasText(n) {
    if (n.nodeType === 3) return !!n.textContent.trim();
    if (n.nodeType !== 1 || isOurs(n) || TAIL_TAGS.test(n.tagName)) return false;
    return !!n.textContent.trim();
}
/** чужой блок: контейнер с классом или id (разметка самого ответа таких не ставит) */
const foreignBox = n => n.nodeType === 1 && BOX_TAGS.test(n.tagName) && !!(n.className || n.id);
function textEnd(text) {
    const nodes = [...text.childNodes];
    for (let i = nodes.length - 1; i >= 0; i--) if (hasText(nodes[i]) && !foreignBox(nodes[i])) return nodes[i];
    for (let i = nodes.length - 1; i >= 0; i--) if (hasText(nodes[i])) return nodes[i];
    return null;
}
function putAfter(ref, node) {
    if (node.parentNode === ref.parentNode) {
        let p = node.previousSibling;
        while (p && p !== ref && (foreignBox(p) || p.nodeType === 8 || (p.nodeType === 3 && !p.textContent.trim()))) p = p.previousSibling;
        if (p === ref) return;
    }
    ref.after(node);
}

function place(el, node) {
    const text = el.querySelector('.mes_text');
    if (!text) return;
    const pos = settings().position;
    if (pos === 'top') {
        if (node.parentNode !== text.parentNode || !(node.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)) text.before(node);
    } else if (text.classList.contains('inline_media')) {
        putAfter(text, node);
    } else if (pos === 'middle') {
        const paras = [...text.children].filter(c => !isOurs(c) && hasText(c) && !foreignBox(c));
        if (paras.length >= 2) putAfter(paras[Math.ceil(paras.length / 2) - 1], node);
        else putAfter(textEnd(text) || text, node);
    } else {
        putAfter(textEnd(text) || text, node);
    }
}

// #endregion

// #region Рисование

export function dropBlock() {
    document.querySelectorAll('#chat .rl-ib').forEach(n => n.remove());
    blockAt = null;
}

/** Переключение вида не затрагивает разметку, фокус и состояние чтения. */
export function syncBlockLayout(layout = settings().layout) {
    if (block && block.dataset.layout !== layout) block.dataset.layout = layout;
}

/** Нарисовать блок у ответа index (обычно последний ответ бота) */
export function drawBlock(index) {
    if (hold && index !== blockAt) return;
    const v = index >= 0 ? source?.(index) : null;
    const el = index >= 0 ? mesEl(index) : null;
    const s = settings();
    if (!v || !s.showBlock) { dropBlock(); return; }
    const html = lineHtml(v.state, v.st);
    if (!block) {
        block = document.createElement('div');
        block.className = 'rl-ib rl-root am-theme';
    }
    syncBlockLayout(s.layout);
    document.querySelectorAll('#chat .rl-ib').forEach(n => { if (n !== block) n.remove(); });
    if (block.innerHTML !== html) block.innerHTML = html;
    blockAt = index;
    if (el) place(el, block);
    else block.remove();
}

// #endregion

// #region Вернуть стёртый блок

let observer = null;

export function watchChat() {
    const chat = document.getElementById('chat');
    if (!chat) { setTimeout(watchChat, 500); return; }
    if (observer) return;
    let frame = 0;
    observer = new MutationObserver(muts => {
        if (!block || blockAt === null || frame) return;
        const changed = !block.isConnected || muts.some(m => m.type === 'attributes'
            ? m.target.matches('.mes_text')
            : !m.target.closest?.('.rl-ib') && ![...m.addedNodes, ...m.removedNodes].every(isOurs));
        if (!changed) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const el = blockAt === null ? null : mesEl(blockAt);
            if (el) place(el, block);
        });
    });
    observer.observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

// #endregion
