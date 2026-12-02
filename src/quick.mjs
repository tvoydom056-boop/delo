export function parseQuick(text, { day, id }) {
  const source = String(text || '').trim();
  if (!source) throw new Error('Введи фразу, которую хочешь сохранить.');
  const numeric = match => Number(match.replace(',', '.'));
  let match;
  if ((match = source.match(/^(расход|потратил[аи]?|доход|получил[аи]?)\s+(\d+(?:[.,]\d{1,2})?)\s*(?:₽|руб\.?|рублей)?\s*(.*)$/i))) {
    const income = /^(доход|получил)/i.test(match[1]);
    const category = match[3].trim() || (income ? 'Прочее' : 'Другое');
    return { label: `${income ? 'Доход' : 'Расход'}: ${match[2]} ₽ · ${category}`, action: { type: 'FINANCE_UPSERT', payload: { id, day, kind: income ? 'income' : 'expense', amountCents: Math.round(numeric(match[2]) * 100), category, note: '' } } };
  }
  if ((match = source.match(/^сон\s+(\d+(?:[.,]\d+)?)\s*(?:ч(?:ас(?:а|ов)?)?)?$/i))) return { label: `Сон: ${match[1]} ч`, action: { type: 'BODY_LOG', payload: { day, sleepHours: numeric(match[1]) } } };
  if ((match = source.match(/^вес\s+(\d+(?:[.,]\d+)?)\s*(?:кг)?$/i))) return { label: `Вес: ${match[1]} кг`, action: { type: 'BODY_LOG', payload: { day, weightKg: numeric(match[1]) } } };
  if ((match = source.match(/^вода\s+(\d+)\s*(?:мл)?$/i))) return { label: `Вода за день: ${match[1]} мл`, action: { type: 'DAY_UPDATE', payload: { day, waterMl: numeric(match[1]) } } };
  if ((match = source.match(/^(?:задача|дело)\s+(.+)$/i))) return { label: `Задача: ${match[1]}`, action: { type: 'TASK_UPSERT', payload: { id, day, title: match[1], minimum: '', time: '', notes: '', priority: 'normal', goalId: null, stepId: null } } };
  return { label: 'Запись в дневник', action: { type: 'JOURNAL_UPSERT', payload: { id, day, title: source.slice(0, 60), body: source, mood: null, tags: [] } } };
}
