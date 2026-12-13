import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTurn, createState, parseMemory } from '../core/engine.js';
import { register } from '../core/modules.js';
import { buildHelperMessages } from '../core/prompt.js';
import { readTag, tagRule } from '../core/tag.js';
import { langOk, checkLanguage } from '../core/language.js';
import { settings, setSetting } from '../core/settings.js';
import { formHtml, winSettingsHtml } from '../ui/settings.js';
import { windowHtml, lineHtml } from '../ui/view.js';
import { onReadDone, readReply } from '../core/reader.js';
import psychology from '../modules/psychology/index.js';

const c = { extensionSettings: {}, chatMetadata: {}, saveSettingsDebounced() {} };
globalThis.SillyTavern = { getContext: () => c };
register(psychology);

test('настройка общая для обеих форм, у старых установок русский', () => {
    assert.equal(settings().lang, 'ru');
    for (const lang of ['en', 'ru']) {
        setSetting('lang', lang);
        for (const html of [formHtml('drawer'), winSettingsHtml()]) {
            assert.match(html, new RegExp('data-set="lang" value="' + lang + '" checked'));
            assert.equal(html.match(/data-set="lang"/g).length, 2);
        }
    }
    settings().lang = 'unexpected';
    assert.equal(settings().lang, 'ru');
});

test('английские инструкции на обоих языках, в том числе в психологии и при повторе', () => {
    for (const [lang, word] of [['ru', 'Russian'], ['en', 'English']]) {
        for (const first of [true, false]) {
            const state = createState();
            state.ready = !first;
            const task = psychology.ask({ first, mod: psychology.init() });
            const [sys, user] = buildHelperMessages({ state, first, lang, char: 'A', user: 'B', sources: { story: 'Hello' }, tasks: [{ section: 'PSY', task }], langSlip: true });
            assert.ok(sys.content.includes('all free text in ' + word));
            assert.ok(user.content.includes('wrong language'));
            assert.ok(user.content.indexOf(word + ' only') > user.content.indexOf('[/PSY]'));
            assert.doesNotMatch(sys.content + user.content + tagRule('A', 'B', lang), /[а-яё]/i);
            assert.ok(tagRule('A', 'B', lang, true).includes('Use ' + word + ' for both values'));
        }
    }
});

test('кириллица и латиница, имена, коды и значения составных полей', () => {
    assert.ok(langOk('Скучает по Alex', 'ru') && langOk('Misses Анна', 'en'));
    assert.ok(langOk('12:30', 'ru') && !langOk('想念', 'ru') && !langOk('想念', 'en'));
    assert.equal(readTag('<!-- RL радость | sunny day -->', 'ru'), null);
    assert.equal(readTag('<!-- RL quiet joy | morning -->', 'ru'), null);
    assert.equal(readTag('<!-- RL quiet joy | morning -->', 'en').feeling, 'quiet joy');
    const parts = { NOW: ['status: Друзья', 'shift: steady'], HIM: ['feeling: нежность | улыбка', 'hides: none'], HER: ['shown: unknown'],
        OPEN: ['add: t2 | promise | him | принести чай | private'], TRAITS: ['add: her | trait | открытая | seen'],
        PSY: ['attach: secure | заботится | card | tentative', 'emotion: new | обида | John | ушёл | active | shown | unknown', 'motive: m1 | none', 'trust: same'] };
    assert.deepEqual(checkLanguage(parts, 'ru').wrong, []);
    parts.PSY.push('effect: Заботится | she smiled');
    parts.HIM.push('feels: deeply grateful');
    const { accepted, wrong, hasCoreText } = checkLanguage(parts, 'ru');
    assert.deepEqual(wrong, ['HIM.feels', 'PSY.effect']);
    assert.equal(hasCoreText, true);
    assert.deepEqual(accepted.HIM, parts.HIM.slice(0, -1));
    assert.deepEqual(accepted.PSY, parts.PSY.slice(0, -1));
    assert.deepEqual(checkLanguage({ NOW: ['status: Друзья'] }, 'en').wrong, ['NOW.status']);
});

test('английская карточка со всеми разделами и темой доверия', () => {
    const state = applyTurn(createState(), parseMemory({ NOW: ['status: Friends', 'summary: They met.'], HIM: ['feeling: joy | meeting'], OPEN: ['add: plan | him | call'], TRAITS: ['add: him | trait | calm | card'] }), { first: true, lang: 'en' });
    const mod = state.mods.psychology = psychology.init();
    psychology.apply({ state, mod, lang: 'en', first: true, lines: ['trust: honesty | trusts her | inferred', 'attach: secure | relaxed | seen | confirmed', 'emotion: new | joy | Alice | meeting | active | shown | unknown'] });
    const st = { lang: 'en' };
    const html = windowHtml(state, st, { char: { name: 'John' }, user: { name: 'Alice' } });
    assert.match(html, /Trust · honesty/);
    assert.doesNotMatch(html, /What could change it: unknown/);
    assert.match(html, /Psychology/);
    assert.doesNotMatch(html + lineHtml(state, st), /[а-яё]/i);
    psychology.apply({ state, mod, first: false, lang: 'ru', lines: ['trust: откровенность | доверяет | shown'] });
    assert.equal(mod.trust.length, 1);
    assert.equal(mod.trust[0].topic, 'откровенность');
});

test('помощник после ошибки получает напоминание, неверный RL не перезаписывает результат', async () => {
    const calls = [];
    const replies = ['[NOW]\nstatus: Friends\n[HIM]\nfeeling: joy | meeting\n[PSY]\nsame',
        '[NOW]\nstatus: Друзья\n[HIM]\nfeeling: радость | встреча\n[PSY]\nsame'];
    Object.assign(c, { characterId: 0, characters: [{}], name1: 'Alice', name2: 'John', getCurrentChatId: () => 'test',
        chat: [{ mes: 'Hi' }, { is_user: true, mes: 'Hello' }, { mes: 'Hi again <!-- RL joy | meeting -->' }],
        ConnectionManagerRequestService: { getSupportedProfiles: () => [{ id: 'fake' }], sendRequest: async (id, messages) => { calls.push(messages); return replies.shift(); } } });
    settings().profile = 'fake';
    settings().lang = 'ru';
    const pending = [];
    onReadDone(result => pending.shift()(result));
    const read = () => new Promise(resolve => { pending.push(resolve); readReply(2, { again: true }); });
    assert.match((await read()).error, /выбранном языке/);
    assert.equal(c.chat[2].extra, undefined);
    const { state } = await read();
    assert.equal(state.him.feeling, 'радость');
    assert.equal(calls.length, 2);
    assert.ok(calls[1][1].content.includes('previous notes used the wrong language'));
    assert.ok(!calls[1][1].content.includes('<writer_notes>'));
    assert.equal(state.lang, 'ru');
});
