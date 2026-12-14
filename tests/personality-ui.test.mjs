import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../core/engine.js';
import { register } from '../core/modules.js';
import { settings } from '../core/settings.js';
import { windowHtml } from '../ui/view.js';
import personality from '../modules/personality/index.js';

const c = { extensionSettings: {}, chatMetadata: {}, chat: [] };
globalThis.SillyTavern = { getContext: () => c };
register(personality);
settings().modules.personality = true;

function view(lang, char = 'hero.png?x=1&y=2', user = 'persona.png') {
    return windowHtml(createState(), { lang, opening: true }, {
        char: { name: 'Max', avatar: char }, user: { name: 'Ann', avatar: user },
    });
}

test('портреты используют те же миниатюры, что и шапка пары, в обоих языках', () => {
    for (const [lang, heading] of [['ru', 'Типы личности'], ['en', 'Personality types']]) {
        const html = view(lang);
        assert.equal(html.match(/src="hero\.png\?x=1&amp;y=2"/g)?.length, 2);
        assert.equal(html.match(/src="persona\.png"/g)?.length, 2);
        assert.match(html, /am-avatar-char amt-avatar"[^>]*>\s*<img src="hero/);
        assert.match(html, /am-avatar-user amt-avatar"[^>]*>\s*<img src="persona/);
        assert.ok(html.includes('<div class="amt-caption">' + heading + '</div>'));
        assert.doesNotMatch(html, /Только наблюдение|Observation only|Кольцо появляется|After six scenes/);
    }
});

test('без миниатюры есть запасной значок, ссылка на изображение экранируется', () => {
    const html = view('ru', '', 'user" alt="injected').split('data-mod-panel="personality"')[1];
    assert.match(html, /am-avatar-char amt-avatar"[^>]*>\s*<span class="am-avatar-empty">/);
    assert.match(html, /src="user&quot; alt=&quot;injected"/);
    assert.match(html, /<span class="am-avatar-empty" hidden>/);
    assert.doesNotMatch(html, /src=""|alt="injected"/);
});
