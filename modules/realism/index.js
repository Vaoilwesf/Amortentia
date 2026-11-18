/*
 * Модуль «Реализм»: отношения развиваются как у живых людей — по промпту подруги «Realistic relationships»
 * (Darknet 3.0). Общие правила обычно уже есть в пресете, поэтому здесь одна строка, а главное — живая часть,
 * которой в пресете быть не может: каких вех у этой пары ещё не было, расстались ли они, висит ли напряжение.
 * Только скрытый блок основной модели — помощнику ни токена.
 */
/** Вехи по порядку (без расставания и примирения — это не этапы пути) */
const PATH = ['meeting', 'first_date', 'first_kiss', 'confession', 'family', 'moved_in', 'proposal', 'wedding'];
const RU = {
    meeting: 'настоящее знакомство', first_date: 'первое свидание', first_kiss: 'первый поцелуй', confession: 'признание в чувствах',
    family: 'знакомство с семьёй', moved_in: 'переезд вместе', proposal: 'предложение', wedding: 'свадьба',
};
const EN = {
    meeting: 'meeting properly', first_date: 'a first date', first_kiss: 'a first kiss', confession: 'confessing feelings',
    family: 'meeting each other\'s family', moved_in: 'moving in together', proposal: 'a proposal', wedding: 'a wedding',
};

/** Общее правило — одной строкой: подробные правила реализма обычно уже есть в пресете */
const RULE = 'Realistic relationship: closeness is earned slowly through effort and honest talk; awkwardness, friction and conflicts that linger are normal; both keep their boundaries, and either may refuse.';

export default {
    id: 'realism',
    title: 'Реализм',
    icon: 'fa-scale-balanced',
    about: 'Без мгновенной близости и пропущенных этапов: модель знает, каких шагов у пары ещё не было',
    defaultOn: true,

    inject({ state }) {
        const out = [RULE];
        if (!state?.ready) return out.join('\n');
        // какие этапы у этой пары ещё впереди — ближайшие три
        const ahead = PATH.filter(id => state.milestones?.[id] == null).slice(0, 3);
        if (ahead.length) out.push(`Not yet between them: ${ahead.map(id => EN[id]).join(', ')}. Each may happen only when the story has earned it, one at a time and never in passing.`);
        if (state.stage === 'apart') out.push('They have broken up: trust must be rebuilt, and old intimacy does not return without a real reconciliation.');
        if (state.tension >= 30) out.push('The unresolved tension does not vanish on its own; it stays until it is actually talked through.');
        if (state.attr < 30 && !['courting', 'together', 'betrothed', 'wed'].includes(state.stage)) out.push('{{char}} feels no romantic pull yet: no flirting from him unless the story clearly leads there.');
        return out.join('\n');
    },

    /** Панель в окне: что модуль сейчас подсказывает основной модели — по-русски */
    panel({ state }) {
        const out = [];
        const ahead = PATH.filter(id => state.milestones?.[id] == null).slice(0, 3);
        if (ahead.length) out.push(`Ещё не было: ${ahead.map(id => RU[id]).join(', ')} — только когда история это заслужит, по одному.`);
        if (state.stage === 'apart') out.push('Они расстались: доверие придётся строить заново.');
        if (state.tension >= 30) out.push('Напряжение не исчезнет само, пока его не обговорят.');
        if (state.attr < 30 && !['courting', 'together', 'betrothed', 'wed'].includes(state.stage)) out.push('Романтической тяги пока нет: флирта с его стороны не будет без причины.');
        return {
            title: 'Реализм',
            icon: 'fa-scale-balanced',
            html: `<div class="am-mod-p">Не отдельная шкала: модуль добавляет в скрытые заметки правила живых отношений — близость заслуживают медленно, у обоих есть границы, конфликты не тают сами.</div>
                ${out.length ? `<div class="am-mod-p"><strong>Сейчас модель помнит:</strong></div><ul class="am-mod-list">${out.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}`,
        };
    },
};
