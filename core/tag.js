/*
 * Скрытая строка основной модели — HTML-комментарий в конце ответа:
 *   <!-- RL настороженно-тепло | задело, что она отмахнулась от подарка -->
 * Что {{char}} чувствует к {{user}} к концу ответа и почему. Комментарий в чате не виден, поэтому строка
 * остаётся в самом сообщении (как теги Hearthtide); из промпта старые строки убираются, последние две остаются —
 * модель видит образец формата и не забывает его. Нет строки — не беда: чувство даст помощник.
 * Чистые функции, без таверны.
 */

import { promptLanguage, tagOk } from './language.js';

export const TAG_RE = /<!--\s*RL\b([\s\S]*?)-->/gi;
const ODD_SPACES = /[  -   　]/g;
/** Сколько последних строк оставлять в истории промпта */
export const KEEP_IN_PROMPT = 2;

/** Последняя скрытая строка в тексте → { feeling, cause } или null */
export function readTag(text, lang) {
    const all = [...String(text ?? '').replace(ODD_SPACES, ' ').matchAll(TAG_RE)];
    if (!all.length) return null;
    const [feeling, ...rest] = all[all.length - 1][1].split('|').map(x => x.trim());
    if (!feeling) return null;
    const tag = { feeling: feeling.slice(0, 80), cause: rest.join(' | ').slice(0, 140) };
    return lang && !tagOk(tag, lang) ? null : tag;
}

/** Текст без скрытых строк (для помощника и для отпечатка ответа) */
export const withoutTags = text => String(text ?? '').replace(TAG_RE, ' ');

/**
 * Убрать из списка сообщений промпта старые скрытые строки, оставив KEEP_IN_PROMPT последних.
 * Меняет content на месте. Системные сообщения не трогаем: в одном из них наше правило с образцом.
 */
export function thinTags(messages) {
    let kept = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!m || m.role === 'system' || typeof m.content !== 'string' || !m.content.includes('<!--')) continue;
        m.content = m.content.replace(TAG_RE, found => (kept++ < KEEP_IN_PROMPT ? found : '')).replace(/[ \t]+$/gm, '');
    }
}

/** То же для текстового промпта (text completion): правило с образцом стоит последним — его не трогаем */
export function thinTagsText(prompt, rule) {
    const at = rule ? prompt.lastIndexOf(rule) : -1;
    const head = at >= 0 ? prompt.slice(0, at) : prompt;
    const tail = at >= 0 ? prompt.slice(at) : '';
    const total = [...head.matchAll(TAG_RE)].length;
    let n = 0;
    return head.replace(TAG_RE, found => (++n > total - KEEP_IN_PROMPT ? found : '')) + tail;
}

/** Правило для основной модели: коротко, чтобы и недумающие модели выполняли */
export function tagRule(charName, userName, lang = 'ru', langSlip = false) {
    const language = promptLanguage(lang);
    return `[Hidden line] Close every reply with one HTML comment the reader never sees:
<!-- RL ${charName}'s feeling toward ${userName} now, 2-6 words | its cause, under 12 words -->
Plain everyday words, as a friend would put it: no metaphors, no poetic wording. Name the feeling as it is (trust, tenderness, guilt, worry, hurt, attraction, jealousy, a wish to control); never romanticise it. Write both the feeling and the cause in ${language} only, regardless of earlier comments. This language rule applies only to the hidden line. Keep the story in its own language.${langSlip ? ` Your last hidden line used the wrong language. Use ${language} for both values.` : ''} Nothing goes after it, and the story never refers to it.`;
}
