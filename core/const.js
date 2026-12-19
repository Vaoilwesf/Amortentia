/*
 * Общие константы. Amortentia (Амортенция) — как любовное зелье из «Гарри Поттера». Всё завязано на ID —
 * переименование меняется здесь (и в manifest.json), остальное подтянется.
 */

export const ID = 'amortentia';
export const OLD_IDS = ['f98j34'];           // прежние ключи: настройки с них переносятся
export const VERSION = '0.7.0';
export const TITLE = 'Амортенция';           // название в меню, палочке и окне
export const ICON = 'fa-heart-pulse';
export const TAG = 'RL';                      // скрытая строка основной модели: <!-- RL чувство | причина -->

export const PROMPT_STATE = `${ID}_state`;    // инджект: состояние отношений для основной модели
export const PROMPT_RULE = `${ID}_rule`;      // инджект: правило скрытой строки

/** Контекст таверны — всегда свежий: chat и chatMetadata меняются при смене чата */
export const ctx = () => globalThis.SillyTavern.getContext();

/** Неразрывные и «цифровые» пробелы (некоторые пресеты пишут ими весь текст) → обычные: иначе строки не переносятся */
export const SPACES_RE = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
export const normSpaces = s => String(s ?? '').replace(SPACES_RE, ' ');

/**
 * Имя без украшений карточки — для промптов и окна: «Алексей Иванов РИ 1850» → «Алексей Иванов»,
 * «JULES  VOODOO BOYS» → «Jules», «Ewan Moraleno 🧑‍🍳🍰» → «Ewan Moraleno», «Eric Muerta (zombie apocalypse)» → «Eric Muerta».
 * Не вышло — исходное имя.
 */
export function shortName(name) {
    const raw = normSpaces(name).trim();
    let s = raw.replace(/[([{][^)\]}]*[)\]}]/g, '  ')            // (пометки), [теги], {…}
        .replace(/[\p{So}\p{Sk}\u0f12\u200d\ufe0f]/gu, '  ')             // эмодзи и значки
        .split(/\s{2,}|\s[|•·—–-]\s|[|•·]/)[0]                     // «Имя  ПОДЗАГОЛОВОК», «Имя | теги»
        .trim();
    const words = s.split(/\s+/).filter(Boolean);
    // хвост из пометок: «РИ 1850», «AU», «18+», «v2»
    while (words.length > 1 && /^(\d+\+?|v\d+|[A-ZА-ЯЁ]{1,3})$/u.test(words[words.length - 1])) words.pop();
    s = words.join(' ');
    // ИМЯ КАПСОМ → Имя
    if (/\p{L}/u.test(s) && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    return s || raw;
}

export function esc(s) {
    return normSpaces(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const icon = (name, extra = '') => `<i class="fa-solid ${name}${extra ? ` ${extra}` : ''}"></i>`;
