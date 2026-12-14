/* Диагностика хранится в браузере отдельно от памяти пары, в пределах текущей Таверны.
 * Составной ключ различает одинаковые названия у разных персонажей, копии чата и
 * новый чат на месте удалённого. Числовой индекс карточки может меняться после сортировки.
 */
import { ctx } from './const.js';

const LEGACY = 'amortentia.log';
const PREFIX = LEGACY + '.v2.';
const MAX_CHATS = 8;
const KEEP = 150;
const MAX_DATA = 1000;
const buffers = new Map();

export function journalScope() {
    try {
        const c = ctx();
        const name = c.getCurrentChatId?.() ?? c.chatId;
        if (!name || c.groupId || c.characterId == null) return '';
        const avatar = c.characters?.[c.characterId]?.avatar ?? c.name2 ?? c.characterId;
        return JSON.stringify([String(avatar), String(name), c.chatMetadata?.integrity ?? '']);
    } catch { return ''; }
}

function storedScopes() {
    const keys = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(PREFIX)) keys.push(key.slice(PREFIX.length));
        }
    } catch { /* доступ к хранилищу закрыт */ }
    return keys;
}

function read(scope) {
    if (!scope) return [];
    try {
        const rows = JSON.parse(localStorage.getItem(PREFIX + scope) || '[]');
        if (Array.isArray(rows)) return rows.slice(-KEEP).filter(e =>
            e && Number.isFinite(e.at) && typeof e.text === 'string' && typeof e.source === 'string' &&
            /^(info|warn|error|request|response|event)$/.test(e.level) &&
            (e.data === undefined || typeof e.data === 'string'));
    } catch { /* повреждение одного журнала не затрагивает остальные */ }
    return [];
}

function flush(b) {
    clearTimeout(b.timer);
    b.timer = null;
    if (!b.scope || !b.entries.length) return;
    try {
        const rows = b.entries.slice(-KEEP).map(({ at, source, level, text, data }) => ({
            at, source: source.slice(0, 100), level, text: text.slice(0, 600),
            data: data?.length > MAX_DATA ? data.slice(0, MAX_DATA) + '\n… (сокращено)' : data,
        }));
        localStorage.setItem(PREFIX + b.scope, JSON.stringify(rows));
        const other = storedScopes().filter(k => k !== b.scope);
        if (other.length >= MAX_CHATS) {
            const oldest = other.map(k => [k, read(k).at(-1)?.at ?? 0]).sort((a, b) => a[1] - b[1]);
            for (const [k] of oldest.slice(0, oldest.length - MAX_CHATS + 1)) localStorage.removeItem(PREFIX + k);
        }
    } catch { /* квота или приватный режим: журнал остаётся в памяти вкладки */ }
}

export function persistJournal(b) {
    if (!b.scope || b.timer) return;
    b.timer = setTimeout(() => flush(b), 800);
    b.timer?.unref?.();
}

export function journalBuffer(scope = journalScope()) {
    let b = buffers.get(scope);
    if (!b) {
        b = { scope, entries: read(scope), history: [], exchanges: [], failed: new Map(), prompts: {}, timer: null };
        // При первом открытии карты отдельные события могут прийти до загрузки метаданных.
        // Забираем только временные записи той же вкладки, старый журнал без id не подмешиваем.
        if (scope) {
            const [avatar, name, integrity] = JSON.parse(scope);
            const provisional = JSON.stringify([avatar, name, '']);
            const initial = integrity && buffers.get(provisional);
            if (initial) {
                drop(provisional);
                b = { ...initial, scope, timer: null, entries: [...b.entries, ...initial.entries.slice(initial.loaded)].slice(-600) };
                persistJournal(b);
            }
            if (!integrity) b.loaded = b.entries.length;
        }
    }
    buffers.delete(scope);
    buffers.set(scope, b);
    if (buffers.size > MAX_CHATS) {
        const first = buffers.values().next().value;
        if (first.timer) flush(first);
        buffers.delete(first.scope);
    }
    return b;
}

function drop(scope) {
    clearTimeout(buffers.get(scope)?.timer);
    buffers.delete(scope);
    try { localStorage.removeItem(PREFIX + scope); } catch { /* хранилище недоступно */ }
}

function allScopes() {
    return new Set([...buffers.keys(), ...storedScopes()]);
}

export function clearBuffers(all = false) {
    if (!all) return drop(journalScope());
    for (const scope of allScopes()) drop(scope);
    // В старых записях нет id чата. Их можно удалить только по явной команде «Очистить все».
    try { localStorage.removeItem(LEGACY); } catch { /* хранилище недоступно */ }
}

function matching(name) {
    const found = [];
    for (const scope of allScopes()) {
        if (!scope) continue;
        try {
            const [avatar, chat, integrity] = JSON.parse(scope);
            if (chat === name) found.push({ scope, avatar, integrity });
        } catch { /* некорректный ключ не трогаем */ }
    }
    return found;
}

export function renameChatLog({ avatarId, groupId, oldFileName, newFileName } = {}) {
    if (groupId || !avatarId || !oldFileName || !newFileName) return;
    const base = s => s.replace(/\.jsonl$/i, '');
    for (const { scope, avatar, integrity } of matching(base(oldFileName))) {
        if (avatar !== avatarId) continue;
        const to = JSON.stringify([avatar, base(newFileName), integrity]);
        if (to === scope) continue;
        const src = buffers.get(scope) ?? { entries: read(scope) };
        const target = journalBuffer(to);
        target.entries = [...src.entries, ...target.entries].slice(-600);
        target.history = [...(src.history || []), ...target.history].slice(-12);
        target.exchanges = [...(src.exchanges || []), ...target.exchanges].slice(-3);
        flush(target);
        drop(scope);
    }
}

// ST 1.18 сообщает только имя удалённого файла, в том числе при удалении из чужой карточки.
// Проверяем лишь список имён, чтобы не удалить журнал одноимённого чата другого персонажа.
export async function forgetChatLog(name) {
    if (!name || typeof name !== 'string') return;
    const candidates = matching(name);
    for (const avatar of new Set(candidates.map(x => x.avatar))) {
        try {
            const response = await fetch('/api/characters/chats', {
                method: 'POST', headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ avatar_url: avatar, simple: true }),
            });
            if (!response.ok) continue;
            const files = await response.json();
            if (!Array.isArray(files) || files.some(f => f.file_id === name || f.file_name === name + '.jsonl')) continue;
            for (const k of candidates) if (k.avatar === avatar) drop(k.scope);
        } catch { /* без подтверждения отсутствия файла сохраняем журнал */ }
    }
}

if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
        for (const b of buffers.values()) if (b.timer) flush(b);
    });
    // Не восстанавливаем журнал, уже очищенный в другой вкладке.
    window.addEventListener('storage', e => {
        if (!e.key?.startsWith(PREFIX) || e.newValue !== null) return;
        const scope = e.key.slice(PREFIX.length);
        clearTimeout(buffers.get(scope)?.timer);
        buffers.delete(scope);
    });
}
