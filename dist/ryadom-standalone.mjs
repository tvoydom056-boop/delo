import { api } from './api.mjs';
import { createRyadomController } from './ryadom.mjs';

const hostEl = document.querySelector('#ryadom-standalone');
const settingsEl = document.querySelector('#ryadom-settings');
const toastEl = document.querySelector('#toast');

let toastTimer = null;
function showToast(msg, isError = false) {
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.className = `toast visible${isError ? ' error' : ''}`;
  toastTimer = setTimeout(() => {
    toastEl.className = 'toast';
  }, 3000);
}

const ryadom = createRyadomController({
  dockEl: hostEl,
  settingsDialogEl: settingsEl,
  onTrackerChanged: (res) => {
    if (res?.view) ryadom.setTrackerView(res.view);
  },
  showToast,
});

async function refreshTracker() {
  try {
    const res = await api.getTracker();
    ryadom.setTrackerView(res.view);
  } catch {}
}

const initial = await api.getTracker().catch(() => ({ view: null }));
await ryadom.init(initial.view);

// Ensure standalone window always shows the card full-bleed
const hideBtn = hostEl.querySelector('#ry-hide-btn');
if (hideBtn) hideBtn.hidden = true;
const card = hostEl.querySelector('.ryadom-card');
if (card) card.classList.remove('is-hidden');
const fab = hostEl.querySelector('#ry-reopen-btn');
if (fab) fab.hidden = true;

if (typeof EventSource !== 'undefined') {
  const es = new EventSource('/api/events');
  es.addEventListener('update', () => {
    void refreshTracker();
  });
}

window.addEventListener('focus', () => {
  void refreshTracker();
});
