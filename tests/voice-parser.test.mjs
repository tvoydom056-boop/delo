import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceResult } from '../dist/voice-parser.mjs';

test('voice draft recognizes explicitly reported Russian durations and spoken numbers', () => {
  const cases = [
    ['Потратил 20 минут. Собрал первый блок.', 20],
    ['Занималась 25 минут, сохранила результат.', 25],
    ['На работу ушло полчаса.', 30],
    ['За 15 минут собрал форму.', 15],
    ['Фактическое время: 10 минут.', 10],
    ['час 20 минут', 80],
    ['Полтора часа', 90],
    ['Работал 2 часа 5 минут.', 125],
    ['Потратила двадцать пять минут.', 25],
    ['Занималась сорок две минуты.', 42],
    ['Фактическое время: пятнадцать минут.', 15],
    ['Потратил одну минуту.', 1],
    ['Потратил час и двадцать минут.', 80],
    ['Собрал экран. 25 минут.', 25],
    ['Потратил20минут.', 20],
    ['Потратил 24 часа.', 1440],
    ['Потратил 0 минут.', 0],
  ];
  for (const [text, expected] of cases) {
    assert.equal(parseVoiceResult(text).actualMinutes, expected, text);
    assert.equal(parseVoiceResult(text).note, text);
  }
});

test('planned, uncertain, historical and missing time never become actual minutes', () => {
  const cases = [
    'Завтра 20 минут поработаю над экраном.',
    'Планировал 25 минут на задачу.',
    'Хочу ещё 10 минут.',
    'Таймер на 25 минут.',
    'Планирую закончить за 15 минут.',
    'Нужно сделать за двадцать минут.',
    '20 минут завтра.',
    'Собираюсь потратить полчаса.',
    'Потратил примерно 20 минут.',
    'Потратил около часа.',
    'Потратил 20 минут или 25 минут.',
    'Вчера потратил 20 минут.',
    'В прошлом месяце занимался 25 минут.',
    'Думал о проекте и сохранил черновик.',
    'План: сделать форму. Результат: готов черновик.',
    'Потратил -5 минут.',
    'Потратил 1,5 часа.',
    'Потратил 1500 минут.',
    'Потратил 25 часов.',
    'Потратил 24 часа 1 минуту.',
    'Потратил час 80 минут.',
    'Потратил несколько часов.',
  ];
  for (const text of cases) assert.deepEqual(parseVoiceResult(text), { note: text, actualMinutes: null }, text);
});

test('common past-tense activities recognize reported time across grammatical forms', () => {
  const cases = [
    ['Сегодня писал описание20минут.', 20],
    ['Сегодня писала описание двадцать минут.', 20],
    ['Писали описание двадцать пять минут.', 25],
    ['Написал описание двадцать минут.', 20],
    ['Читал статью15минут.', 15],
    ['Прочитала статью пятнадцать минут.', 15],
    ['Изучал объекты25минут.', 25],
    ['Изучали объекты сорок минут.', 40],
    ['Поработал над компонентом полчаса.', 30],
    ['Поработала над компонентом полчаса.', 30],
    ['Собирал макет сорок минут.', 40],
    ['Собрали макет полтора часа.', 90],
    ['Готовил пример тридцать минут.', 30],
    ['Подготовила пример двадцать минут.', 20],
    ['Тренировался 25 минут.', 25],
    ['Тренировалась двадцать пять минут.', 25],
    ['Тренировались полтора часа.', 90],
  ];
  for (const [text, expected] of cases) assert.deepEqual(parseVoiceResult(text), { note: text, actualMinutes: expected }, text);
  for (const text of [
    'Завтра буду писать описание 20 минут.',
    'Планировал написать описание за 20 минут.',
    'Хочу читать статью пятнадцать минут.',
    'Будем изучать объекты 25 минут.',
    'Собиралась готовить пример двадцать минут.',
    'Таймер на 25 минут, хочу потренироваться.',
    'Вчера писала описание двадцать минут.',
    'Поработал над компонентом примерно полчаса.',
  ]) assert.deepEqual(parseVoiceResult(text), { note: text, actualMinutes: null }, text);
  assert.equal(parseVoiceResult('Читал статью 15 минут, а завтра почитаю ещё 10 минут.').actualMinutes, 15);
});

test('conflicting actual durations stay unresolved while separate plans are ignored', () => {
  assert.equal(parseVoiceResult('Потратил 20 минут, занимался 25 минут.').actualMinutes, null);
  assert.equal(parseVoiceResult('Потратил 20 минут, ещё 10 минут.').actualMinutes, null);
  assert.equal(parseVoiceResult('Потратил 20 минут, точнее 25 минут.').actualMinutes, null);
  assert.equal(parseVoiceResult('Планировал 25 минут, но потратил 20 минут.').actualMinutes, 20);
  assert.equal(parseVoiceResult('Потратил 20 минут, а завтра хочу ещё 10 минут.').actualMinutes, 20);
  assert.equal(parseVoiceResult('Потратил 20 минут и завтра хочу ещё 10 минут.').actualMinutes, 20);
  assert.equal(parseVoiceResult('Фактическое время 20 минут. Потратил двадцать минут.').actualMinutes, 20);
  assert.equal(parseVoiceResult('Потратил 20 минут. Фактическое время 1500 минут.').actualMinutes, null);
});

test('draft preserves the full transcript, URLs, quotations, historical facts and internal spacing', () => {
  const text = '  Потратил двадцать пять минут.\nСохранил 2 экрана: https://example.com/за15минут?q=20.\nВ 2021 году было иначе.  Цитата: «Не удалять числа 42».  ';
  assert.deepEqual(parseVoiceResult(text), { note: text.trim(), actualMinutes: 25 });
  const historical = 'Вчера записал: https://example.com/потратил20минут. История проекта началась в 2021 году.';
  assert.deepEqual(parseVoiceResult(historical), { note: historical, actualMinutes: null });
  assert.deepEqual(parseVoiceResult('   '), { note: '', actualMinutes: null });
  assert.deepEqual(parseVoiceResult(null), { note: '', actualMinutes: null });
});
