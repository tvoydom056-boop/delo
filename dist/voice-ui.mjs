import { createVoiceCapture } from './voice-capture.mjs';
import { parseVoiceResult } from './voice-parser.mjs';
import { escape } from './profile-ui.mjs';

let session = null;
const microphone = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>';

export function voiceButton(task, done) {
  return `<button class="voice-task-button" type="button" data-action="voice-result" data-task="${escape(task.id)}" aria-label="${done ? 'Дополнить результат голосом' : 'Записать голосом'}: ${escape(task.title)}" title="${done ? 'Дополнить результат голосом' : 'Записать результат голосом'}">${microphone}</button>`;
}

export function cancelVoice() { const previous = session; session = null; previous?.capture.cancel(); }

export function attachVoice(form, { start = false } = {}) {
  cancelVoice();
  if (!form) return;
  form.insertAdjacentHTML('afterbegin', `<section class="voice-panel" aria-label="Голосовая запись результата"><div class="voice-controls"><button type="button" class="button secondary voice-record-button" data-action="toggle-voice">${microphone}<span>Продиктовать результат</span></button><button type="button" class="text-button" data-action="cancel-voice" hidden>Отменить запись</button></div><p class="voice-status" role="status" aria-live="polite">Например: «Написал черновик, потратил двадцать минут». Распознавание на этом ПК.</p></section>`);
  const panel = form.querySelector('.voice-panel'), button = panel.querySelector('[data-action="toggle-voice"]'), label = button.querySelector('span'), cancel = panel.querySelector('[data-action="cancel-voice"]'), status = panel.querySelector('.voice-status');
  const available = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  const instance = { form, capture: null, pending: false };
  const live = () => session === instance && form.isConnected;
  const submitButtons = [...form.querySelectorAll('[type="submit"]')].map(element => ({ element, disabled: element.disabled }));
  instance.capture = createVoiceCapture({
    maxMilliseconds: 85000,
    getUserMedia: options => navigator.mediaDevices.getUserMedia(options),
    makeRecorder: stream => {
      const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(value => MediaRecorder.isTypeSupported(value));
      return type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
    },
    transcribe: async (blob, signal) => {
      const response = await fetch('/api/voice/transcribe', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob, signal });
      let data; try { data = await response.json(); } catch { throw new Error('Локальное распознавание недоступно. Напиши результат или попробуй позже.'); }
      if (!response.ok) throw new Error(data.error || 'Не удалось распознать запись.');
      return data;
    },
    onState: state => {
      const busy = state !== 'idle';
      submitButtons.forEach(({ element, disabled }) => { element.disabled = busy || disabled; });
      if (!live()) return;
      button.disabled = state === 'requesting' || state === 'transcribing';
      button.setAttribute('aria-pressed', String(state === 'recording'));
      label.textContent = state === 'recording' ? 'Остановить и распознать' : state === 'transcribing' ? 'Распознаю на этом ПК…' : 'Продиктовать результат';
      cancel.hidden = !busy;
      panel.dataset.state = state;
      if (state === 'requesting') status.textContent = 'Ожидаю доступ к микрофону…';
      if (state === 'recording') status.textContent = 'Говори, что получилось и сколько времени заняло. Запись остановится максимум через 85 секунд.';
      if (state === 'transcribing') status.textContent = 'Распознаю запись локально. Это может занять немного времени.';
    },
    onResult: text => {
      if (!live()) return;
      const parsed = parseVoiceResult(text), note = form.elements.note, minutes = form.elements.actualMinutes;
      note.value = [note.value.trim(), parsed.note].filter(Boolean).join('\n');
      if (parsed.actualMinutes !== null && minutes.value === '') minutes.value = parsed.actualMinutes;
      status.textContent = parsed.actualMinutes === null ? 'Текст добавлен. Проверь результат; время можно указать вручную.' : `Текст добавлен. В речи распознано ${parsed.actualMinutes} мин — проверь поле времени и результат.`;
      note.focus();
    },
    onError: error => {
      if (!live()) return;
      status.textContent = error?.name === 'NotAllowedError' ? 'Доступ к микрофону не разрешён. Его можно включить для этого локального сайта; текстовый ввод доступен ниже.' : error?.name === 'NotFoundError' ? 'Микрофон не найден. Можно записать результат текстом.' : error?.message || 'Не удалось записать голос. Текстовый ввод доступен ниже.';
    },
  });
  session = instance;
  if (!available) { button.disabled = true; status.textContent = 'Браузер не поддерживает запись с микрофона. Результат можно написать ниже.'; }
  else if (start) void toggleVoice();
}

export async function toggleVoice() {
  const current = session;
  if (!current || !current.form.isConnected || current.pending) return;
  if (current.capture.state === 'recording') { current.capture.stop(); return; }
  if (current.capture.state !== 'idle') return;
  current.pending = true;
  const status = current.form.querySelector('.voice-status');
  status.textContent = 'Готовлю локальное распознавание…';
  try {
    const response = await fetch('/api/voice/status');
    let data; try { data = await response.json(); } catch { throw new Error('Локальное распознавание недоступно. Можно ввести результат текстом.'); }
    if (!response.ok || !data.available || data.local !== true) throw new Error('Локальное распознавание пока недоступно. Можно ввести результат текстом.');
    if (session === current && current.form.isConnected) await current.capture.start();
  } catch (error) { if (session === current && current.form.isConnected) status.textContent = error.message || 'Локальное распознавание недоступно.'; }
  finally { current.pending = false; }
}

export function stopVoiceDraft() {
  const current = session;
  current?.capture.cancel();
  if (current?.form.isConnected) current.form.querySelector('.voice-status').textContent = 'Запись отменена. Введённый текст сохранён в форме.';
}
