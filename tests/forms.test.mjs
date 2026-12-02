import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, applyAction, todayKey, weekStart, monthKey } from '../src/domain.mjs';
import { formAction, parseExercises, buildForm } from '../src/forms.mjs';

const day = todayKey();
const ui = { day, month: monthKey(day), reviewKind: 'week', reviewPeriod: weekStart(day) };
const data = record => { const result = new FormData(); for (const [key, value] of Object.entries(record)) result.append(key, value); return result; };

test('real form payloads create a coherent profile across all record modules', () => {
  let state = createState();
  const submit = (kind, fields, id) => { state = applyAction(state, formAction(kind, data(fields), { state, ui, id, day })); };
  submit('onboard', { name: 'Проверка', goalTitle: 'Закончить проект', minimum: 'Открыть файл', habitTitles: 'Читать' });
  assert.equal(state.onboarded, true);
  assert.equal(state.demo, false);
  assert.equal(Object.keys(state.days[day].taskResults).length, 0);
  submit('task', { title: 'Без даты', minimum: 'Открыть', day: '', time: '', priority: 'normal' }, 'task-backlog');
  assert.equal(state.tasks.at(-1).day, null);
  submit('finance', { day, kind: 'expense', amount: '123.45', category: 'Кофе' }, 'expense-1');
  assert.equal(state.finance[0].amountCents, 12345);
  submit('workout', { day, title: 'Верх тела', exercisesText: 'Жим; 40×10, 40×8\nПодтягивания; 0×6' }, 'workout-1');
  assert.equal(state.workouts[0].exercises[0].sets[1].reps, 8);
  submit('food', { day, title: 'Завтрак', meal: 'breakfast', calories: '320', protein: '15', fat: '8', carbs: '42' }, 'food-1');
  submit('journal', { day, title: '<script>текст</script>', body: 'Записал день', mood: '4', tags: 'работа, отдых' }, 'journal-1');
  submit('vision', { title: 'Место для идей', caption: 'Свет и книги', category: 'Дом' }, 'vision-1');
  submit('body', { day, sleepHours: '7.5', weightKg: '' });
  assert.equal(state.days[day].weightKg, null);
  submit('review', { conclusion: 'Помог маленький старт', focus: 'Начинать с файла' });
  assert.equal(state.reviews[`week:${ui.reviewPeriod}`].focus, 'Начинать с файла');
  assert.deepEqual(state.journal[0].tags, ['работа', 'отдых']);
  assert.match(buildForm('journal', { state, ui, id: 'journal-1' }).body, /&lt;script&gt;/);
});

test('workout input rejects ambiguous or invalid sets instead of silently inventing them', () => {
  assert.throws(() => parseExercises('Жим 40x10'), /точку с запятой/);
  assert.throws(() => parseExercises('Жим; сорок на десять'), /Проверь/);
  assert.equal(parseExercises('Жим; 42.5x8')[0].sets[0].weight, 42.5);
});

test('editing a goal with repeated step titles preserves each identity and its separate result', () => {
  let state = applyAction(createState(), { type: 'GOAL_UPSERT', payload: { id: 'goal-repeat', title: 'Повторяющийся ритм', reason: '', targetDay: null, steps: [{ id: 'step-one', title: 'Тренировка', done: true }, { id: 'step-two', title: 'Тренировка', done: false }] } });
  const action = formAction('goal', data({ title: 'Повторяющийся ритм', reason: 'Новый смысл', stepsText: 'Тренировка\nТренировка' }), { state, ui, id: 'goal-repeat', day });
  state = applyAction(state, action);
  assert.deepEqual(state.goals[0].steps.map(x => [x.id, x.done]), [['step-one', true], ['step-two', false]]);
});
