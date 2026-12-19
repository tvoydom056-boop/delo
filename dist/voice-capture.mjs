export function createVoiceCapture({ getUserMedia, makeRecorder, transcribe, onState = () => {}, onResult = () => {}, onError = () => {}, maxMilliseconds = 90000 }) {
  let state = 'idle', generation = 0, stream = null, recorder = null, timer = null, controller = null, chunks = [];
  const publish = next => { state = next; onState(next); };
  const release = () => { clearTimeout(timer); timer = null; stream?.getTracks().forEach(track => track.stop()); stream = null; };
  const fail = error => { generation++; release(); controller?.abort(); controller = null; chunks = []; publish('idle'); onError(error); };
  function cancel() {
    generation++; clearTimeout(timer); controller?.abort(); controller = null;
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch {} }
    release(); recorder = null; chunks = []; publish('idle');
  }
  async function start() {
    if (state !== 'idle') return false;
    const run = ++generation;
    publish('requesting');
    try {
      const nextStream = await getUserMedia({ audio: true });
      if (run !== generation) { nextStream.getTracks().forEach(track => track.stop()); return false; }
      stream = nextStream; chunks = []; recorder = makeRecorder(stream);
      recorder.ondataavailable = event => { if (run === generation && event.data?.size) chunks.push(event.data); };
      recorder.onerror = event => { if (run === generation) fail(event.error || new Error('Не удалось записать голос.')); };
      recorder.onstop = async () => {
        if (run !== generation) return;
        release(); publish('transcribing');
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }); chunks = [];
        if (!blob.size || blob.size > 8 * 1024 * 1024) { fail(new Error('Запись пустая или слишком большая. Запиши короткий итог ещё раз.')); return; }
        controller = new AbortController();
        try {
          const result = await transcribe(blob, controller.signal);
          if (run !== generation) return;
          if (typeof result?.text !== 'string' || !result.text.trim()) throw new Error('Не удалось услышать речь. Попробуй ещё раз или напиши результат.');
          controller = null; publish('idle'); onResult(result.text.trim());
        } catch (error) { if (run === generation) fail(error); }
      };
      recorder.start(250); publish('recording'); timer = setTimeout(stop, maxMilliseconds);
      return true;
    } catch (error) { if (run === generation) fail(error); return false; }
  }
  function stop() {
    if (state !== 'recording') return;
    clearTimeout(timer); publish('transcribing');
    try { recorder.stop(); release(); } catch (error) { fail(error); }
  }
  return { start, stop, cancel, get state() { return state; } };
}
