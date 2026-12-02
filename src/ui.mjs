const paths = {
  arc: '<path d="M3 19a9 9 0 0 1 18 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  chart: '<path d="M4 3v18h17M8 16v-5m5 5V6m5 10v-8"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 8V5a2 2 0 0 1 2-2h12M16 11h5v5h-5a2 2 0 0 1 0-5Z"/>',
  dumbbell: '<path d="m7 7 10 10M5 3l4 4-2 2-4-4Zm10 14 2-2 4 4-2 2ZM3 9l6-6m6 18 6-6"/>',
  food: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18m12 0V3c-4 3-4 9 0 9"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  book: '<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
  settings: '<path d="m10 3-1 3-3 1-3 3 2 2-1 4 3 1 2 4h4l2-3 4-1 2-3-2-3V7l-4-1-2-3Z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 4 4L19 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>', chevronRight: '<path d="m9 6 6 6-6 6"/>', arrowRight: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0m-7 7v5m-4 0h8"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>', edit: '<path d="m14 4 6 6M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15Zm0 0h6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>', upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  moon: '<path d="M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z"/>', droplet: '<path d="M12 2c-2 4-8 9-8 14a8 8 0 0 0 16 0c0-5-6-10-8-14Z"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 7h10l-2 5H9Zm5 0 1-2"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>', flag: '<path d="M4 22V3h14l-2 4 2 4H4"/>', leaf: '<path d="M20 3C8 2 2 8 5 16s16 5 15-13ZM5 20 16 9"/>'
};

export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const icon = name => `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.grid}</svg>`;
export function formatDate(day, mode = 'short') {
  if (!day) return 'Без даты';
  const date = new Date(`${day.length === 7 ? `${day}-01` : day}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '—';
  const options = mode === 'long' ? { weekday: 'long', day: 'numeric', month: 'long' } : mode === 'month' ? { month: 'long', year: 'numeric' } : mode === 'weekday' ? { weekday: 'short' } : { day: 'numeric', month: 'short' };
  return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'Asia/Baku' }).format(date);
}
export const number = (value, decimals = 1) => value == null ? '—' : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: decimals }).format(value);
export const money = cents => cents == null ? '—' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const stat = (label, value, detail = '') => `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${detail ? `<div class="stat-detail">${esc(detail)}</div>` : ''}</div>`;
export const emptyState = (title, text, kind, label = 'Добавить') => `<div class="empty">${icon(({ task: 'calendar', habit: 'grid', finance: 'wallet', goal: 'target', workout: 'dumbbell', journal: 'book', vision: 'image' })[kind] || kind)}<h3>${esc(title)}</h3><p>${esc(text)}</p>${kind ? `<button type="button" class="button primary" data-action="edit" data-kind="${esc(kind)}">${icon('plus')}${esc(label)}</button>` : ''}</div>`;
