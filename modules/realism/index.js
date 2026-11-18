/*
 * Модуль «Реализм»: отношения развиваются как у живых людей. Никакого заданного порядка романа —
 * только напоминания по ситуации пары: что не решено, что нарушено, живут ли вместе, расстались ли.
 * Только скрытая заметка основной модели — помощнику ни токена.
 */
import { esc } from '../../core/const.js';
import { recentClosed } from '../../core/engine.js';

const TOGETHER = /женат|жена|муж|супруг|замуж|живут вместе|съехал|married|wife|husband|live together|living together/i;
const APART = /расстал|разош|бывш|broke up|broken up|separated|\bex\b/i;

/** Что сейчас помнить: [{ en, ru }] */
function reminders(state) {
    const out = [];
    if (!state?.ready) return out;
    const open = (state.open || []).filter(x => !x.end);
    if (open.some(x => x.kind === 'grudge' || x.kind === 'conflict')) {
        out.push({ en: 'Something between them is still not settled; one "sorry" may not be enough.', ru: 'Обида или конфликт ещё не решены — одного «прости» может быть мало.' });
    }
    if (recentClosed(state, 6).some(x => x.end === 'broken')) {
        out.push({ en: 'A promise was broken recently: trust comes back through actions, not words.', ru: 'Недавно нарушено обещание — доверие возвращают поступки, а не слова.' });
    }
    const status = `${state.rel?.status || ''} ${state.rel?.dynamic || ''}`;
    if (APART.test(status)) out.push({ en: 'They have broken up: the old closeness does not come back by itself.', ru: 'Они расстались — прежняя близость сама не вернётся.' });
    else if (TOGETHER.test(status)) out.push({ en: 'They share a life: chores, work, tiredness and ordinary days are part of it.', ru: 'Они живут вместе — быт, работа, усталость и обычные дни тоже часть отношений.' });
    return out;
}

const ALWAYS = { en: 'People do not change from one talk; their weaknesses and flaws stay real.', ru: 'Люди не меняются за один разговор — слабости и недостатки остаются настоящими.' };

export default {
    id: 'realism',
    title: 'Реализм',
    icon: 'fa-scale-balanced',
    about: 'Без мгновенных перемен: обиды не тают сами, доверие возвращают поступками, после свадьбы жизнь продолжается',
    defaultOn: true,

    inject({ state }) {
        return [...reminders(state), ALWAYS].map(x => x.en).join('\n');
    },

    panel({ state }) {
        const list = [...reminders(state), ALWAYS];
        return {
            title: 'Реализм',
            icon: 'fa-scale-balanced',
            html: `<div class="am-mod-p">Добавляет в скрытую заметку напоминания по ситуации пары. Порядок отношений не задаёт.</div>
                <div class="am-mod-p"><strong>Сейчас модель помнит:</strong></div><ul class="am-mod-list">${list.map(x => `<li>${esc(x.ru)}</li>`).join('')}</ul>`,
        };
    },
};
