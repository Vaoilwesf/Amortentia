import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../core/engine.js';
import { LAYOUTS, settings, setSetting } from '../core/settings.js';
import { register } from '../core/modules.js';
import { formHtml, winSettingsHtml } from '../ui/settings.js';
import { lineHtml, windowHtml } from '../ui/view.js';
import personality from '../modules/personality/index.js';

const c = { extensionSettings: { amortentia: { profile:'selected', look:'glass' } }, chatMetadata:{}, chat:[], saveSettingsDebounced() {} };
globalThis.SillyTavern = { getContext: () => c };
register(personality);
settings().modules.personality = true;

const who = {
    char: { name: 'Max', avatar: 'small.png', photo: 'portrait.png?a=1&b=2' },
    user: { name: 'Ann', avatar: 'second.png', photo: 'second-original.png' },
};
const state = createState();
state.ready = true;
Object.assign(state.rel, { status: 'Friends', summary: 'Shared moment', dynamic: 'Still friends', outlook: 'Maybe' });
state.him.feeling = 'Joy';
state.her.shown = 'A smile';

test('три оформления доступны в обеих формах, у старых установок открывается Панорама', () => {
    assert.deepEqual(LAYOUTS.map(([id]) => id), ['pan','cut','focus']);
    assert.equal(settings().layout, 'pan');
    for (const [id] of LAYOUTS) {
        setSetting('layout', id);
        for (const html of [winSettingsHtml(), formHtml('drawer')]) {
            assert.equal(html.match(/data-set="layout"/g).length, 3);
            assert.ok(html.includes('data-set="layout" value="' + id + '" checked'));
        }
    }
    setSetting('layout', 'invalid');
    assert.equal(settings().layout, 'pan');
    assert.equal(settings().profile, 'selected');
});

test('основные сведения и обе карточки портретов на первой вкладке, события только в памяти', () => {
    const before = structuredClone(state);
    for (const [layout] of LAYOUTS) {
        const html = windowHtml(state, { lang:'en' }, who, null, layout);
        assert.equal(html.match(/role="tab"/g).length, 2);
        const [now, memory] = html.split('<section role="tabpanel" id="am-page-memory"');
        assert.equal(now.match(/class="amt-card"/g)?.length, 2);
        for (const field of ['Shared moment','Joy','A smile','Still friends','Maybe']) {
            assert.ok(now.includes(field) && now.indexOf(field) < now.indexOf('data-mod-panel="personality"'));
        }
        assert.match(now, /src="portrait.png\?a=1&amp;b=2"[^>]+data-fallback="small.png"/);
        assert.match(now, /src="second-original.png"[^>]+data-fallback="second.png"/);
        assert.doesNotMatch(now, /am-events|data-am="swap"/);
        assert.match(memory, /hidden>[\s\S]*am-events/);
        assert.doesNotMatch(memory, /amt-card/);
        assert.doesNotMatch(html, /[а-яё]/i);
    }
    assert.deepEqual(state, before);
});

test('в Фокусе крупное фото и первое описание всегда принадлежат персонажу', () => {
    const html = windowHtml(state, {lang:'ru'}, who, null, 'focus','memory');
    assert.match(html, /am-lead[\s\S]+Персонаж[\s\S]+Max[\s\S]+am-inset[\s\S]+Ann/);
    assert.match(html, /Что чувствует Max[\s\S]+О паре[\s\S]+Что показала Ann/);
    assert.match(html, /data-page="memory" aria-selected="true"/);
    assert.match(lineHtml(state, {lang:'ru'}), /svg class="am-flacon"/);
});

test('имена, адреса и записи из игры остаются текстом во всех макетах', () => {
    const text = '<img src=x onerror="bad">';
    const people = {char:{name:text,photo:text,avatar:text},user:{name:text}};
    const sample = {...state, her:{shown:text}, rel:{...state.rel,status:text,summary:text}};
    for (const [layout] of LAYOUTS) {
        const html = windowHtml(sample, {lang:'ru'}, people, null, layout);
        assert.doesNotMatch(html, /<img src=x|onerror="bad"/i);
        assert.match(html, /&lt;img/);
    }
});
