/*
 * Инфоблок в чате — одна строка у последнего ответа бота: сверху, посередине или снизу (по образцу Hearthtide).
 * Нажатие открывает окно отношений. В настройках строку можно выключить.
 * Таверна и другие расширения перерисовывают текст ответа и стирают чужие узлы — блок возвращается сразу,
 * в том же такте; если кто-то двигает разметку без конца, ненадолго перестаём за ним гоняться.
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
const putAfter = (ref, el) => { if (ref.nextSibling !== el) ref.parentNode.insertBefore(el, ref.nextSibling); };
/** уже стоит сразу после текста — не двигаем, иначе блок прыгает, пока дорисовываются картинки */
function settled(node) {
    if (!node.isConnected) return false;
    let p = node.previousSibling;
    while (p && (p.nodeType === 8 || (p.nodeType === 3 && !p.textContent.trim()))) p = p.previousSibling;
    return !!p && hasText(p) && !foreignBox(p);
}

function place(el, node) {
    const text = el.querySelector('.mes_text');
    if (!text) return;
    const pos = settings().position;
    if (pos === 'top') {
        if (text.previousSibling !== node) text.insertAdjacentElement('beforebegin', node);
    } else if (pos === 'middle') {
        if (node.parentNode === text && settled(node)) return;
        const paras = [...text.children].filter(c => !isOurs(c) && hasText(c) && !foreignBox(c));
        if (paras.length >= 2) putAfter(paras[Math.ceil(paras.length / 2) - 1], node);
        else putAfter(textEnd(text) || text, node);
    } else if (!(el.contains(node) && settled(node))) {
        putAfter(textEnd(text) || text, node);
    }
}

// #endregion

// #region Рисование

export function dropBlock() {
    document.querySelectorAll('#chat .rl-ib').forEach(n => n.remove());
    blockAt = null;
}

/** Нарисовать блок у ответа index (обычно последний ответ бота) */
export function drawBlock(index) {
    if (hold && index !== blockAt) return;
    const v = index >= 0 ? source?.(index) : null;
    const el = index >= 0 ? mesEl(index) : null;
    if (!v || !el || !settings().showBlock) { dropBlock(); return; }
    const html = lineHtml(v.state, v.st);
    if (!block) {
        block = document.createElement('div');
        block.className = 'rl-ib rl-root';
    }
    block.classList.toggle('am-theme', settings().look === 'theme');
    document.querySelectorAll('#chat .rl-ib').forEach(n => { if (n !== block) n.remove(); });
    if (block.innerHTML !== html) block.innerHTML = html;
    blockAt = index;
    place(el, block);
}

// #endregion

// #region Вернуть стёртый блок

let observer = null;
let moves = 0;
let movesTimer = null;
let cooling = false;
const MAX_MOVES = 150;

export function watchChat() {
    const chat = document.getElementById('chat');
    if (!chat) { setTimeout(watchChat, 500); return; }
    if (observer) return;
    observer = new MutationObserver(muts => {
        if (!block || blockAt === null) return;
        let changed = false;
        for (const m of muts) {
            if (m.target.nodeType === 1 && m.target.closest?.('.rl-ib')) continue;
            const nodes = [...m.addedNodes, ...m.removedNodes];
            if (nodes.length && nodes.every(isOurs)) continue;
            changed = true;
            break;
        }
        if (!changed) return;
        if (++moves > MAX_MOVES) {
            if (!cooling) { cooling = true; setTimeout(() => { cooling = false; moves = 0; }, 2000); }
            return;
        }
        if (!movesTimer) movesTimer = setTimeout(() => { moves = 0; movesTimer = null; }, 1000);
        const el = mesEl(blockAt);
        if (el) place(el, block);
    });
    observer.observe(chat, { childList: true, subtree: true });
}

// #endregion
