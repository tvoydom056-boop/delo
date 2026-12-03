import { createState, todayKey, addDays, weekStart, monthKey, shiftMonth, dayData, validateState } from './domain.mjs';

export function createDemo(today = todayKey()) {
  const state = createState(today);
  const start = addDays(today, -27);
  state.onboarded = true;
  state.demo = true;
  state.settings.name = 'Алексей';
  state.goals = [
    { id: 'demo-goal-project', title: 'Запустить свой проект', reason: 'Хочу довести идею до работающего продукта и показать первым пользователям.', targetDay: addDays(today, 60), steps: [{ id: 'demo-step-research', title: 'Поговорить с пятью пользователями', done: true }, { id: 'demo-step-prototype', title: 'Собрать первый прототип', done: false }, { id: 'demo-step-launch', title: 'Запустить тестовую версию', done: false }], archived: false },
    { id: 'demo-goal-health', title: 'Вернуть устойчивый ритм', reason: 'Больше сил для работы, прогулок и близких.', targetDay: addDays(today, 45), steps: [{ id: 'demo-step-sleep', title: 'Наладить вечерний режим', done: true }, { id: 'demo-step-training', title: 'Тренироваться дважды в неделю', done: false }], archived: false },
  ];
  state.campaigns = [{ id: 'demo-campaign', title: '90 дней к своему проекту', goalId: 'demo-goal-project', startDay: addDays(today, -17), finishedDay: null }];
  state.habits = [
    { id: 'demo-habit-walk', title: 'Утренняя прогулка', minimum: 'Выйти на пять минут', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '08:00', pinned: true, createdDay: start, archivedDay: null },
    { id: 'demo-habit-read', title: 'Читать 20 минут', minimum: 'Одна страница', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '21:00', pinned: true, createdDay: start, archivedDay: null },
    { id: 'demo-habit-english', title: 'Практика английского', minimum: 'Пять новых слов', weekdays: [1, 3, 5], time: '18:30', pinned: true, createdDay: start, archivedDay: null },
    { id: 'demo-habit-evening', title: 'Вечер без экрана', minimum: 'Убрать телефон на 10 минут', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '22:30', pinned: false, createdDay: start, archivedDay: null },
  ];
  for (let index = 0; index < 28; index++) {
    const day = addDays(start, index);
    const data = dayData(state, day);
    const low = index % 4 === 1 || index % 4 === 2;
    data.energy = low ? 'low' : 'normal';
    data.sleepHours = index % 9 === 8 ? null : low ? 6.3 + index % 3 / 10 : 7.5 + index % 4 / 10;
    data.weightKg = index % 3 === 0 ? Math.round((78.2 - index * 0.035) * 10) / 10 : null;
    data.waterMl = index === 27 ? 1250 : 1500 + index % 5 * 200;
    data.mood = low ? 3 : 4;
    const tasks = [
      { id: `demo-task-${index}-project`, title: index === 27 ? 'Сделать прототип ключевого экрана' : ['Разобрать обратную связь', 'Поработать над прототипом', 'Записать идеи для проекта', 'Уточнить сценарий продукта'][index % 4], minimum: 'Поработать над одним блоком 10 минут', day, time: '10:00', priority: 'high', notes: 'Один понятный шаг за раз.', goalId: 'demo-goal-project', stepId: 'demo-step-prototype', createdDay: start, archivedDay: null },
      { id: `demo-task-${index}-personal`, title: index === 27 ? 'Забрать заказ после прогулки' : ['Разобрать заметки', 'План на завтра', 'Позвонить близким', 'Освободить рабочий стол'][index % 4], minimum: 'Уделить пять минут', day, time: '17:00', priority: 'normal', notes: '', goalId: null, stepId: null, createdDay: start, archivedDay: null },
    ];
    state.tasks.push(...tasks);
    data.mainTaskId = tasks[0].id;
    data.mainTaskSnapshot = structuredClone(tasks[0]);
    if (index !== 27) {
      data.taskResults[tasks[0].id] = { status: index % 7 === 5 ? 'skipped' : low ? 'minimum' : 'full', title: tasks[0].title, goalId: tasks[0].goalId, minutes: low ? 10 : 45 };
      if (index % 6 !== 2) data.taskResults[tasks[1].id] = { status: index % 5 === 3 ? 'minimum' : 'full', title: tasks[1].title, goalId: null, minutes: 15 };
    }
    const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 + 1;
    state.habits.forEach((habit, h) => {
      if (!habit.weekdays.includes(weekday) || (index + h) % 11 === 8 || (index === 27 && h > 0)) return;
      const status = (index + h) % 10 === 5 ? 'skipped' : low && h % 2 === 0 ? 'minimum' : 'full';
      data.habitResults[habit.id] = { status, title: habit.title, minutes: status === 'minimum' ? 5 : h === 0 ? 25 : 20 };
    });
    state.days[day] = data;
    if (index % 4 === 2) state.workouts.push({ id: `demo-workout-${index}`, title: index % 8 === 2 ? 'Верх тела' : 'Силовая тренировка', day, notes: 'Комфортная нагрузка, без спешки.', exercises: [{ name: 'Жим лёжа', sets: [{ weight: 40 + Math.floor(index / 8) * 2.5, reps: 10 }, { weight: 45 + Math.floor(index / 8) * 2.5, reps: 8 }, { weight: 45 + Math.floor(index / 8) * 2.5, reps: 8 }] }, { name: 'Тяга гантели', sets: [{ weight: 20 + Math.floor(index / 12) * 2, reps: 12 }, { weight: 20 + Math.floor(index / 12) * 2, reps: 12 }] }, { name: 'Приседания', sets: [{ weight: 40 + Math.floor(index / 8) * 5, reps: 10 }, { weight: 40 + Math.floor(index / 8) * 5, reps: 10 }] }] });
    if (index >= 21) {
      state.food.push({ id: `demo-food-${index}-breakfast`, day, title: 'Овсянка, йогурт и ягоды', meal: 'breakfast', calories: 460, protein: 24, fat: 14, carbs: 58 });
      state.food.push({ id: `demo-food-${index}-lunch`, day, title: 'Курица с рисом и овощами', meal: 'lunch', calories: 650, protein: 46, fat: 18, carbs: 76 });
      if (index < 27) state.food.push({ id: `demo-food-${index}-dinner`, day, title: 'Рыба и запечённый картофель', meal: 'dinner', calories: 620, protein: 38, fat: 22, carbs: 66 });
    }
    if (index % 5 === 0) state.journal.push({ id: `demo-journal-${index}`, day, title: ['Стало легче начинать', 'Маленькие шаги работают', 'День, которому нужен отдых'][Math.floor(index / 5) % 3], body: 'Сегодня помогло выбрать одно главное дело и начать с небольшого шага. Прогулка дала время спокойно подумать. Хочу оставить этот ритм и не заполнять каждую свободную минуту.', mood: low ? 3 : 4, tags: ['наблюдения', index % 2 ? 'работа' : 'ритм'] });
  }
  state.tasks.push(
    { id: 'demo-task-next', title: 'Показать прототип двум друзьям', minimum: 'Договориться о разговоре', day: addDays(today, 2), time: '14:00', priority: 'high', notes: '', goalId: 'demo-goal-project', stepId: 'demo-step-prototype', createdDay: start, archivedDay: null },
    { id: 'demo-task-backlog', title: 'Подобрать идеи для выходных', minimum: '', day: null, time: '', priority: 'normal', notes: 'Можно вернуться, когда появится свободный вечер.', goalId: null, stepId: null, createdDay: start, archivedDay: null },
  );
  state.finance = [
    { id: 'demo-finance-salary', day: addDays(today, -25), kind: 'income', category: 'Работа', amountCents: 12000000, note: 'Синтетический доход для демо' },
    { id: 'demo-finance-project', day: addDays(today, -5), kind: 'income', category: 'Проекты', amountCents: 1800000, note: 'Небольшой заказ' },
    ...Array.from({ length: 10 }, (_, index) => ({ id: `demo-finance-expense-${index}`, day: addDays(today, -index * 2), kind: 'expense', category: ['Продукты', 'Кафе', 'Транспорт', 'Здоровье'][index % 4], amountCents: [245000, 85000, 54000, 190000][index % 4] + index * 700, note: ['Покупки на несколько дней', 'Кофе и обед', 'Поездки по городу', 'Абонемент'][index % 4] })),
  ];
  for (const month of new Set(state.finance.map(entry => monthKey(entry.day)))) state.budgets[month] = { 'Продукты': 2400000, 'Кафе': 800000, 'Транспорт': 600000, 'Здоровье': 1200000 };
  state.vision = [
    { id: 'demo-vision-project', title: 'Своя мастерская идей', caption: 'Место, где можно сосредоточенно создавать полезные вещи.', category: 'Работа', image: null, goalId: 'demo-goal-project' },
    { id: 'demo-vision-travel', title: 'Неделя у моря', caption: 'Прогулки, книга и время без спешки.', category: 'Впечатления', image: null, goalId: null },
    { id: 'demo-vision-health', title: 'Силы на обычную жизнь', caption: 'Спокойный сон и движение, которое нравится.', category: 'Здоровье', image: null, goalId: 'demo-goal-health' },
  ];
  for (const offset of [-14, -7]) {
    const period = addDays(weekStart(today), offset);
    const focus = offset === -7 ? 'Каждый будний день — один небольшой шаг к прототипу.' : 'Беречь вечерний ритм и начинать главное дело до обеда.';
    state.reviews[`week:${period}`] = { kind: 'week', period, conclusion: 'Лучше всего получалось в дни с понятным первым шагом. Минимальный вариант помогал сохранять связь с привычками в дни усталости.', focus };
    state.weekFocus[addDays(period, 7)] = focus;
  }
  const previousMonth = shiftMonth(monthKey(today), -1);
  state.reviews[`month:${previousMonth}`] = { kind: 'month', period: previousMonth, conclusion: 'За месяц появился устойчивый ритм. Следующий шаг — проверить прототип на нескольких реальных сценариях.', focus: '' };
  return validateState(state);
}
