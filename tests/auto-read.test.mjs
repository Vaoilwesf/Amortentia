import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoReader } from '../core/auto-read.js';

const user = { is_user: true, mes: 'Выбор', send_date: '2' };
const reply = { mes: 'Ответ', send_date: '3' };
const summary = { is_system: true, extra: { type: 'narrator' }, mes: 'Конспект' };

test('переключения и подгрузка старых реплик не начинают чтение', () => {
    const r = autoReader(), chat = [{ mes: 'Начало' }, user, reply];
    for (const id of ['a','b','a','a']) {
        r.changed(id);
        assert.equal(r.received(id, chat, 2), false);
    }
    r.sent('a', chat, 1); // insert, not a new outgoing turn
    assert.equal(r.received('a', chat, 2), false);
    r.sent('a', chat.slice(0, 2), 1);
    r.changed('b');
    assert.equal(r.received('b', chat, 2), false);
    r.changed('a');
    assert.equal(r.received('a', chat, 2), false);
});

test('реальный ход сдвинут конспектом, приходит ровно одно чтение', () => {
    const r = autoReader(), chat = [{ mes: 'Начало' }, user];
    r.sent('a', chat, 1);
    const moved = [summary, ...structuredClone(chat), summary, reply];
    r.changed('a');
    assert.equal(r.received('a', moved, 1, 'first_message'), false);
    assert.equal(r.received('a', moved, 3), false);
    assert.equal(r.received('a', moved, 4), true);
    assert.equal(r.received('a', moved, 4), false);
});

test('системные, отменённые, запоздалые ответы и подмена пользователя', () => {
    const r = autoReader();
    r.sent('a', [{...user, is_system:true}], 0);
    assert.equal(r.received('a', [user,reply], 1), false);
    r.sent('a', [user], 0);
    assert.equal(r.received('a', [user,reply], 1, 'quiet'), false);
    assert.equal(r.received('a', [user,reply,reply], 2), false);
    assert.equal(r.received('a', [{...user,send_date:'4'},reply], 1), false);
    r.reset();
    assert.equal(r.received('a', [user,reply], 1), false);
});
