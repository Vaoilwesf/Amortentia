import { anchorOf, isNarration, sourceLocator } from './store.js';

// Only a real outgoing turn can arm the reader. A render, chat load or a
// delayed callback from another conversation cannot create a pending turn.
export function autoReader() {
    let turn = null;
    function reset() { turn = null; }
    function sent(scope, chat, index) {
        const m = chat?.[index];
        if (!scope || !m?.is_user || m.is_system || isNarration(m) || !m.mes?.trim()
            || m.extra?.isSmallSys || index !== chat.length - 1) return;
        turn = { scope, source: anchorOf(m, index) };
    }
    function changed(scope) {
        if (scope !== turn?.scope) reset();
    }
    function received(scope, chat, index, type) {
        if (!turn || turn.scope !== scope || ['first_message', 'quiet', 'impersonate'].includes(type)) return false;
        const m = chat?.[index];
        if (!m || m.is_user || m.is_system || isNarration(m) || m.extra?.isSmallSys || !m.mes?.trim()
            || m.mes.trim() === '...') return false;
        const from = sourceLocator(chat)(turn.source);
        if (from < 0 || from >= index) return false;
        // A summary may have moved either message. Never jump across a different turn.
        if (chat.slice(from + 1, index).some(x => x && !x.is_system && !isNarration(x) && !x.extra?.isSmallSys)) return false;
        reset();
        return true;
    }
    return { sent, received, changed, reset };
}
