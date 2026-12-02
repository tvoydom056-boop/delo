const numbers = {
  ноль: 0, нуль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90,
};
const words = Object.keys(numbers).sort((a, b) => b.length - a.length).join('|');
const number = `(?:\\d+|(?:${words})(?:\\s+(?:${words}))?)`;
const minute = 'мин(?:ут(?:а|ы|у)?|\\.)?';
const duration = new RegExp(`(?<![\\p{L}\\p{N}.,-])(?:(?<half>полчаса|полтора\\s+часа)|(?:(?<hours>${number})\\s*час(?:а|ов)?|(?<oneHour>час))(?:\\s*(?:и\\s+)?(?<remainder>${number})\\s*${minute})?|(?<minutes>${number})\\s*${minute})(?![\\p{L}\\p{N}])`, 'gu');
const actual = /(?<![а-я])(?:потратил[аи]?|затратил[аи]?|проработал[аи]?|поработал[аи]?|работал[аи]?|занимался|занималась|занимались|делал[аи]?|сделал[аи]?|писал[аи]?|написал[аи]?|читал[аи]?|прочитал[аи]?|изучал[аи]?|собирал[аи]?|собрал[аи]?|готовил[аи]?|подготовил[аи]?|тренировался|тренировалась|тренировались|ушло|заняло|фактическое\s+время|фактически|за)(?![а-я])/u;
const planned = /(?<![а-я])(?:планир[а-я]*|запланир[а-я]*|хочу|хотел[а-я]*|буду|будем|будет|собираюсь|собираемся|собирался|собиралась|завтра|послезавтра|через|таймер\s+на|надо|нужно|займет|сделаю|сделаем|потребуется|позже)(?![а-я])/u;
const historical = /(?<![а-я])(?:вчера|позавчера|в\s+прошл(?:ый|ую|ом|ой)|на\s+прошлой)(?![а-я])/u;
const uncertain = /(?<![а-я])(?:примерно|около|почти|где-то|наверное|кажется|больше|меньше|не\s+помню|с\s+половиной|или|нет|точнее|вернее)(?![а-я])/u;
const conjunction = /\s+(?:и|но|а|зато)\s+/u;

function readNumber(value) {
  if (/^\d+$/u.test(value)) return Number(value);
  const parts = value.split(/\s+/u).map(word => numbers[word]);
  if (parts.length === 1) return parts[0] ?? null;
  return parts.length === 2 && parts[0] >= 20 && parts[0] % 10 === 0 && parts[1] > 0 && parts[1] < 10 ? parts[0] + parts[1] : null;
}

function minutesOf(groups) {
  if (groups.half) return groups.half.startsWith('полтора') ? 90 : 30;
  if (groups.minutes !== undefined) return readNumber(groups.minutes);
  const hours = groups.oneHour ? 1 : readNumber(groups.hours);
  const remainder = groups.remainder === undefined ? 0 : readNumber(groups.remainder);
  return hours !== null && remainder !== null && remainder < 60 ? hours * 60 + remainder : null;
}

export function parseVoiceResult(text) {
  const note = typeof text === 'string' ? text.trim() : '';
  const normalized = note.toLocaleLowerCase('ru').replaceAll('ё', 'е').replace(/https?:\/\/\S+|www\.\S+/gu, ' ').replace(/([а-я])(?=\d)/gu, '$1 ');
  const values = new Set();
  let ambiguous = false;
  for (const clause of normalized.split(/(?<!\d)[.,!?;\n]|[.,!?;\n](?!\d)/u)) {
    for (const match of clause.matchAll(duration)) {
      const before = clause.slice(0, match.index).split(conjunction).at(-1);
      const after = clause.slice(match.index + match[0].length).split(conjunction)[0];
      const context = `${before} ${after}`;
      if (planned.test(context) || historical.test(context)) continue;
      const standalone = !before.trim() && !after.trim();
      const continuation = values.size > 0 && /^\s*(?:еще|нет|точнее|вернее)(?![а-я])/u.test(before);
      if (!standalone && !continuation && !actual.test(before) && !actual.test(after)) continue;
      const value = minutesOf(match.groups);
      if (uncertain.test(context) || value === null || !Number.isInteger(value) || value < 0 || value > 1440) ambiguous = true;
      else values.add(value);
    }
  }
  return { note, actualMinutes: !ambiguous && values.size === 1 ? [...values][0] : null };
}
