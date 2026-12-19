export function localDay(value = new Date(), timezone = 'Asia/Baku', cutoffHour = 0) {
  const cutoff = Number.isInteger(cutoffHour) && cutoffHour >= 0 && cutoffHour <= 12 ? cutoffHour : 0;
  const shifted = new Date(new Date(value).getTime() - cutoff * 3600000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(shifted);
}

export function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
}

export function shiftDay(day, amount) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + amount * 86400000).toISOString().slice(0, 10);
}

function midnight(day, timezone) {
  const target = Date.parse(`${day}T00:00:00Z`);
  let value = target;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(value).map(part => [part.type, part.value]));
    const represented = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    value += target - represented;
  }
  return value;
}

export function dayBounds(day, timezone = 'Asia/Baku', cutoffHour = 0) {
  if (!validDay(day)) throw new Error('Invalid activity date');
  const shiftMs = (Number.isInteger(cutoffHour) && cutoffHour >= 0 && cutoffHour <= 12 ? cutoffHour : 0) * 3600000;
  return { start: midnight(day, timezone) + shiftMs, end: midnight(shiftDay(day, 1), timezone) + shiftMs };
}

export function elapsedSeconds(turns, day, timezone, observedAt) {
  const { start, end } = dayBounds(day, timezone);
  const intervals = turns.filter(turn => turn.completedAt || ['inProgress', 'in_progress', 'running', 'active'].includes(turn.status)).map(turn => [Math.max(start, Date.parse(turn.startedAt)), Math.min(end, Date.parse(observedAt), Date.parse(turn.completedAt || observedAt))]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a, b) => a[0] - b[0]);
  let total = 0, left = null, right = null;
  for (const [a, b] of intervals) {
    if (left === null) { left = a; right = b; }
    else if (a <= right) right = Math.max(right, b);
    else { total += right - left; left = a; right = b; }
  }
  return intervals.length ? Math.round((total + right - left) / 1000) : null;
}
