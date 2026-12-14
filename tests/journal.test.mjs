import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, clearJournal, journalSize } from '../core/report.js';
import { journalBuffer, journalScope, log, logListHtml, logText, forgetChatLog, renameChatLog } from '../core/log.js';
import { readHistory, readExchanges, failureOf } from '../core/reader.js';
import { rememberPrompts, lastPrompts } from '../core/prompt.js';
import { sendSide } from '../core/side.js';
import { helpHtml } from '../ui/view.js';

const storage = new Map(), c = { characterId: 0, chat: [], extensionSettings: {}, getRequestHeaders: () => ({}) };
const legacy = 'amortentia.log';
const page = new EventTarget();
Object.assign(globalThis, {
    SillyTavern: { getContext: () => c },
    window: page,
    innerWidth: 320, innerHeight: 640, devicePixelRatio: 1, matchMedia: () => ({}),
});
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    get length() { return storage.size; },
    key: i => Array.from(storage.keys())[i],
    setItem: (key, value) => storage.set(key, value),
    getItem: key => storage.get(key) ?? null,
    removeItem: key => storage.delete(key),
} });
function select(avatar, name, integrity = 'id') {
    c.characters = [{ avatar }];
    c.chatId = name;
    c.chatMetadata = { integrity };
    c.getCurrentChatId = () => c.chatId;
}
function record(tag) {
    log.info(tag, 'тест', tag + ' detail');
    const buffer = journalBuffer();
    buffer.history.push({ index: 2, model: tag });
    buffer.exchanges.push({ index: 2, model: tag, messages: [{ role: 'user', content: tag }] });
    buffer.failed.set(2, tag);
    rememberPrompts(tag, 'rule ' + tag);
}

test('две карточки, одинаковые имена чатов, разные ветки и отдельные выгрузки', async () => {
    clearJournal(true);
    storage.set(legacy, '[{"at":1,"text":"legacy-content"}]');
    globalThis.fetch = async () => ({ json: async () => ({ pkgVersion: '1' }) });
    select('one.png', 'chat');
    record('first-only');
    select('two.png', 'chat');
    record('second-only');
    select('two.png', 'other');
    record('third-only');
    select('one.png', 'chat', 'copy');
    assert.equal(logText(), '');
    assert.equal(failureOf(2), null);
    select('one.png', 'chat');
    assert.equal(failureOf(2), 'first-only');
    assert.equal(readHistory()[0].model, 'first-only');
    assert.equal(readExchanges()[0].model, 'first-only');
    assert.equal(lastPrompts().state, 'first-only');
    const report = await buildReport({ detail: true });
    assert.match(report, /first-only/);
    assert.doesNotMatch(report + logListHtml(), /second-only|third-only|legacy-content/);
    log.event('private-observation', 'психология');
    assert.doesNotMatch(await buildReport({ detail: false }), /private-observation/);
    clearJournal();
    assert.deepEqual(journalSize(), { notes: 0, reads: 0 });
    assert.equal(readExchanges().length, 0);
    assert.equal(lastPrompts().state, undefined);
    assert.ok(storage.has(legacy));
    select('two.png', 'other');
    assert.match(logText(), /third-only/);
    const html = helpHtml(journalSize(), false);
    assert.match(html, /data-am="clear-all"/);
    assert.match(html, /data-am="clear"/);
    clearJournal(true);
    assert.equal(storage.has(legacy), false);
    assert.equal(logText(), '');
    select('two.png', 'chat');
    assert.equal(readHistory().length, 0);
});

test('первое сообщение до метаданных и переименование сохраняют журнал', () => {
    clearJournal(true);
    select('one.png', 'name', '');
    record('before-metadata');
    c.chatMetadata.integrity = 'first';
    assert.match(logText(), /before-metadata/);
    const initial = journalScope();
    c.characterId = 1;
    c.characters = [{ avatar: 'other.png' }, { avatar: 'one.png' }];
    assert.equal(journalScope(), initial);
    c.chatId = 'new name';
    log.info('renamed');
    renameChatLog({ avatarId: 'one.png', oldFileName: 'name.jsonl', newFileName: 'new name.jsonl' });
    assert.match(logText(), /before-metadata[\s\S]+renamed/);
    assert.equal(readHistory().length, 1);
    c.chatId = 'name';
    assert.equal(logText(), '');
    c.characterId = 0;
});

test('удаление одного чата очищает только его журнал даже при совпадении имён', async () => {
    clearJournal(true);
    select('one.png', 'same'); record('keep-me');
    select('two.png', 'same'); record('drop-me');
    globalThis.fetch = async (_, options) => {
        const { avatar_url, simple } = JSON.parse(options.body);
        assert.equal(simple, true);
        return { ok: true, json: async () => avatar_url === 'one.png' ? [{ file_name: 'same.jsonl' }] : [] };
    };
    await forgetChatLog('same');
    assert.equal(logText(), '');
    assert.equal(readHistory().length, 0);
    select('one.png', 'same');
    assert.match(logText(), /keep-me/);
    globalThis.fetch = async () => ({ ok: false });
    await forgetChatLog('same');
    assert.match(logText(), /keep-me/);
});

test('поздний ответ помощника не попадает в журнал следующего чата', async () => {
    clearJournal(true);
    select('one.png', 'first');
    c.ConnectionManagerRequestService = { sendRequest: async () => {
        select('other.png', 'second');
        return { content: '[NOW]\nstatus: private' };
    } };
    await assert.rejects(sendSide({ id: 'mock' }, [], null), /отменён/);
    assert.equal(logText(), '');
});

test('после перезапуска только свой журнал, не более 8 чатов по 150 записей', async () => {
    clearJournal(true);
    const alternate = await import('../core/journal.js?reload');
    for (let i = 0; i < 10; i++) {
        select('one.png', 'chat-' + i);
        const b = alternate.journalBuffer();
        for (let j = 0; j < 165; j++) b.entries.push({ at: 1 + i * 165 + j, source: 'test', level: 'info', text: 'chat-' + i, data: 'x'.repeat(1500) });
        alternate.persistJournal(b);
    }
    page.dispatchEvent(new Event('pagehide'));
    assert.equal(storage.size, 8);
    assert.equal(journalBuffer().entries.length, 150);
    assert.ok(journalBuffer().entries.every(e => e.text === 'chat-9' && e.data.length < 1050));
    clearJournal(true);
    assert.equal(storage.size, 0);
});
