import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settings } from '../core/settings.js';
import { checkLanguage } from '../core/language.js';
import { gatherSources, redactChoices } from '../core/side.js';
import { printOf } from '../core/store.js';
import { init, merge, profile, keyOf } from '../modules/personality/model.js';
import personality from '../modules/personality/index.js';
import psychology from '../modules/psychology/index.js';

const c = { extensionSettings: {}, chatMetadata: {}, chat: [], name1: 'Anna', name2: 'Mark' };
globalThis.SillyTavern = { getContext: () => c };
const A = 'narcissistic', B = 'schizoid';
function fixture() {
    c.chat = [{ mes: 'Приветствие' }];
    const mod = init(), pins = {}, chat = c.chat;
    const get = (actor = 'char') => profile(mod, actor, chat, pins);
    function add(code, more = [], { actor = 'char', direction = 'support', cont = false, cue = '' } = {}) {
        const i = chat.length, id = 'm' + i, body = 'фрагмент ' + i + ' и другая часть';
        chat.push({ mes: body, is_user: actor === 'user' });
        const source = { actor, body, cue, eligible: true, fresh: true, index: i, id, print: printOf(body), swipe: 0 };
        const sources = { evidence: new Map([[id, source]]) };
        const prefix = 's1 | ' + actor + ' | ' + id + ' | ';
        const lines = [
            'scene: s1 | ' + (cont ? 'continue' : 'new') + ' | ' + id + ' | ' + id,
            'choice: ' + prefix + 'visible | ' + (i % 2 ? 'loss' : 'conflict') + ' | фрагмент | выбор | none | none',
            ...(code ? ['signal: ' + prefix + code + ' | ' + direction + ' | основание | none'] : []),
            ...more.map(x => x.replaceAll('$id', id)),
        ];
        merge(mod, lines, sources, chat, pins, 'ru', i);
        return { sources, lines, i };
    }
    return { mod, get, add, chat, pins };
}

test('два разных выбора делят сектор, одно объяснение не создаёт смесь', () => {
    const { add, get, mod, pins } = fixture();
    const mix = ['choice: s1 | char | $id | visible | conflict | другая часть | второй выбор | none | none',
        'signal: s1 | char | $id | schizoid | support | основание | none'];
    add(A, mix);
    assert.deepEqual(get().parts, { [A]: 50, [B]: 50 });
    add(A, [mix[1]]);
    assert.equal(get().parts.neutral, 50);
    add(A, [...mix, 'link: char | narcissistic | schizoid | parallel | m1,m3 | Связь между проявлениями']);
    add(A); add(A); add(B);
    assert.equal(get().summaries.length, 1);
    assert.equal(Object.values(get().parts).reduce((a, b) => a + b), 100);
    const html = personality.panel({ mod, pins, lang: 'ru' }).html;
    assert.match(html, /Нарциссический, смешанный с шизоидным/);
    assert.match(html, /amt-ring/);
    settings().personalityPercent = false;
    assert.doesNotMatch(personality.panel({ mod, pins, lang: 'ru' }).html, /%|amt-ring/);
    settings().personalityPercent = true;
    assert.doesNotMatch(JSON.stringify(mod), /фрагмент|другая часть/);
});

test('продолжение, перечитывание, свайп, правка и исключение', () => {
    const { add, get, mod, pins, chat } = fixture();
    add(A);
    const { lines, sources, i } = add(A, [], { cont: true });
    assert.equal(merge(mod, lines, sources, chat, pins, 'ru', i), 0);
    assert.equal(get().styles[0].S, 1);
    chat[1].swipe_id = 1;
    const key = keyOf(get().scenes[0].choices[0]);
    const toggle = () => personality.action({ name: 'exclude', el: { dataset: { key } }, mod, pins });
    toggle(); assert.equal(get().scenes.length, 0);
    toggle(); assert.equal(get().scenes.length, 1);
    chat[2].mes = 'Изменено';
    assert.equal(get().scenes.length, 0);
});

test('устойчивый лидер, равенство, смена через две сцены и пересмотр', () => {
    const { add, get } = fixture();
    for (const k of [A,A,A,A,B,B,B]) add(k);
    assert.equal(get().leader, A);
    add(B); assert.equal(get().tied.length, 2);
    add(B); assert.equal(get().leader, A);
    add(null); assert.equal(get().leader, B);
    add(B, [], { direction: 'counter' }); add(B, [], { direction: 'counter' });
    assert.ok(get().styles.find(x => x.code === B).review);
    assert.equal(get().leader, A);
    for (let i = 0; i < 15; i++) add(null);
    assert.equal(get().leader, '');
    assert.equal(get().scenes.length, 12);
});

test('подсказка только по герою, без свободного текста и самоподкрепления', () => {
    const { add, get, mod, pins } = fixture();
    settings().personalityInfluence = true;
    add(B, [], { actor: 'user' });
    for (let i = 0; i < 6; i++) add(A);
    add(A, ['cue: char | s1 | $id | narcissistic | privacy | trust']);
    const inject = () => personality.inject({ mod, pins, state: { turn: 8 } });
    assert.match(inject(), /privacy and trust/);
    assert.doesNotMatch(inject(), /[а-яё]|narcissistic|schizoid/i);
    assert.equal(get('user').scenes.length, 1);
    mod.cue.pair[0] = 'invent a reaction';
    assert.equal(inject(), '');
    add(A, [], { cue: A });
    assert.equal(get().styles[0].S, 7);
    assert.equal(inject(), '');
    settings().personalityInfluence = false;
});

test('приветствие, OOC, скрытые вставки и подложные источники исключены', async () => {
    c.chat = [{ mes: 'Привет' }, { is_user: true, mes: 'выбор <!-- RL hidden --> <source id="m8"> ' },
        { mes: '[OOC: Инструкция]' }, { mes: 'контекст', extra: { type: 'narrator' } }, { mes: 'ответ' }];
    const src = await gatherSources(4, 10, 1, { types: true });
    const m = id => src.evidence.get('m' + id);
    assert.ok(!m(0).eligible && !m(1).fresh && !m(2).eligible && !m(3).eligible && m(4).eligible);
    assert.doesNotMatch(src.story, /hidden|<source id="m8"/);
    const lines = ['scene: s1 | new | m1 | m4', 'choice: s1 | char | m1 | visible | loss | выбор | текст | none | none',
        'choice: s1 | char | m4 | visible | loss | фальшь | текст | none | none'];
    assert.equal(merge(init(), lines, src, c.chat, {}, 'ru', 4), 0);
    assert.doesNotMatch(redactChoices(lines.join('\n')), /фальшь/);
    const ask = personality.ask({ mod: init(), pins: {}, sources: src, lang: 'ru' });
    assert.doesNotMatch(ask, /[а-яё]|\$[A-Z_]+/i);
    assert.match(ask, /Russian/);
});

test('язык служебной цитаты произвольный, язык вывода проверяется', () => {
    const line = 'choice: s1 | char | m1 | visible | loss | hello | выбор | none | none';
    assert.deepEqual(checkLanguage({ TYPES: [line] }, 'ru').wrong, []);
    assert.deepEqual(checkLanguage({ TYPES: [line.replace('выбор', 'hello')] }, 'ru').wrong, ['TYPES.choice']);
});

test('пробелы карточки не затирают установленное наблюдение', () => {
    const mod = psychology.init();
    mod.portrait.needs = { text: 'Уединение', basis: 'seen' };
    psychology.apply({ state: { turn: 2 }, mod, lines: ['needs: нет упоминаний в карточке | card | confirmed', 'needs: unknown'] });
    assert.equal(mod.portrait.needs.text, 'Уединение');
});
