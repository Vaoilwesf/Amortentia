import { kv } from './engine.js';

export const promptLanguage = lang => lang === 'en' ? 'English' : 'Russian';

// Как в Hearthtide: проверяем алфавит, разрешаем числа, имена и цитаты на другом языке.
export function langOk(value, lang) {
    const text = String(value || '');
    if (!/\p{L}/u.test(text)) return true;
    return lang === 'en' ? /[a-z]/i.test(text) : /[а-яё]/i.test(text);
}

export const tagOk = (tag, lang) => !tag || (langOk(tag.feeling, lang) && langOk(tag.cause, lang));

// Проверяем только свободный текст. Коды, типы, имена участников, id и служебные значения
// не должны ни вызывать ошибку, ни маскировать английский текст внутри русской записи.
const CONTROL = /^(?:same|unchanged|no change|n\/a|none|nothing|clear|cleared|nothing now|no longer|unknown|unclear|без изменений|прежнее|то же|нет|ничего|больше нет|уже нет|неясно|пока неясно)[.!]?$/i;
const TEXT_FIELDS = {
    NOW: { status: [0], dynamic: [0], summary: [0], outlook: [0] },
    HIM: { feels: [0], wants: [0], hides: [0], feeling: [0, 1] },
    HER: { shown: [0] },
    OPEN: { add: [2], done: [1], dropped: [1], broken: [1], changed: [1] },
    TRAITS: { add: [2], changed: [1], removed: [1] },
    FACTS: { fact: [0] },
    TYPES: { review: [4, 5], pattern: [2, 3], choice: [6, 7, 8], signal: [5, 6], portrait: [3, 4, 5, 6], link: [5] },
    PSY: {
        attach: [1], conflict: [0], defenses: [0], needs: [0], triggers: [0], soothe: [0], contexts: [0],
        doubt: [1], emotion: [1, 3, 6], trust: [0, 1], load: [0], motive: [1, 2],
        unknown: [0], continuity: [0], effect: [0, 1],
    },
};

/** Сохраняем корректные строки даже при ошибке языка в другой части ответа. */
export function checkLanguage(sections, lang) {
    const fields = new Set();
    const accepted = {};
    let hasCoreText = false;
    for (const [section, lines] of Object.entries(sections)) {
        accepted[section] = lines.filter(line => {
            const [key, value] = kv(line);
            const indexes = TEXT_FIELDS[section]?.[key];
            if (!Array.isArray(indexes)) return true;
            const parts = value.split('|').map(v => v.trim());
            if (key === 'add' && /^[tw]\s*\d+$/i.test(parts[0])) parts.shift();
            const text = indexes.map(i => parts[i]).filter(v => v && !CONTROL.test(v));
            if (text.some(v => !langOk(v, lang))) {
                fields.add(section + '.' + key);
                return false;
            }
            if (section !== 'PSY' && section !== 'TYPES' && text.length) hasCoreText = true;
            return true;
        });
    }
    return { accepted, wrong: [...fields], hasCoreText };
}
