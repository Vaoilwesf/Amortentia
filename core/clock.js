/*
 * Время истории. Если стоит Almanac (Mooxsy), берём время сюжета у него: он отдаёт минуты для любого сообщения
 * (globalThis.Almanac.timeAt). Без него время не ведётся — помощник судит о прошедшем по тексту
 * («утром», «на следующий день»). Минуты Almanac — от 1970 года по UTC, как у него в time.js.
 */

/** Время сюжета после сообщения index (минуты) или null */
export function storyTimeAt(index) {
    try {
        const t = globalThis.Almanac?.timeAt?.(index);
        return Number.isFinite(t) ? t : null;
    } catch (e) {
        return null;
    }
}
export const hasAlmanac = () => typeof globalThis.Almanac?.timeAt === 'function';

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD_RU = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const pad = n => String(n).padStart(2, '0');

/** «Thursday, 19 November, 21:46» — для помощника */
export function timeEn(t) {
    const d = new Date(t * 60000);
    return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** «четверг, 21:46» — для окна и журнала */
export function timeRu(t) {
    const d = new Date(t * 60000);
    return `${WD_RU[d.getUTCDay()]}, ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Сколько прошло — словами, без точных часов (стадии чувств двигает не таймер, а события и время) */
export function spanEn(min) {
    if (min == null || !Number.isFinite(min)) return '';
    if (min < 0) return 'the story went back in time';
    if (min < 20) return 'a few minutes';
    if (min < 90) return 'about an hour';
    if (min < 6 * 60) return `a few hours (about ${Math.round(min / 60)})`;
    if (min < 20 * 60) return 'most of a day, or a night';
    const days = Math.round(min / 1440);
    if (days <= 1) return 'about a day';
    if (days < 7) return `${days} days`;
    if (days < 30) return `about ${Math.round(days / 7)} week${days >= 11 ? 's' : ''}`;
    return `about ${Math.round(days / 30)} month${days >= 45 ? 's' : ''}`;
}

/** Строка о времени для задания помощнику */
export function timeNote(now, before) {
    if (now == null) return 'Story time is not tracked: judge how much time has passed from the text (morning, next day, a week later).';
    const since = before != null ? spanEn(now - before) : '';
    return `Story time now: ${timeEn(now)} (from the Almanac extension).${since ? ` Since the previous reading: ${since}.` : ''} Use it to judge how far his feelings have moved.`;
}
