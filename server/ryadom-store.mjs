import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RYADOM_DEFAULTS,
  cleanRyadomSettings,
  freshTimer,
  restoreTimer,
  settleTimer,
  changeTimer,
} from '../dist/ryadom-model.mjs';

const ROOT_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DEFAULT_RYADOM_FILE = path.join(ROOT_DIR, 'data', 'ryadom.json');

export function createRyadomStore({
  filePath = process.env.LICHNOE_RYADOM_FILE || DEFAULT_RYADOM_FILE,
} = {}) {
  const resolvedPath = path.resolve(filePath);

  function readRaw() {
    if (!fs.existsSync(resolvedPath)) {
      const settings = { ...RYADOM_DEFAULTS };
      return { version: 1, settings, timer: freshTimer(settings) };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid ryadom state');
      }
      let settings;
      try {
        settings = cleanRyadomSettings(parsed.settings || {}, RYADOM_DEFAULTS);
      } catch {
        settings = { ...RYADOM_DEFAULTS };
      }
      return {
        version: 1,
        settings,
        timer: restoreTimer(parsed.timer, settings),
      };
    } catch {
      const settings = { ...RYADOM_DEFAULTS };
      return { version: 1, settings, timer: freshTimer(settings) };
    }
  }

  function writeState(next) {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    const tmpPath = `${resolvedPath}.tmp.${process.pid}.${Date.now()}`;
    const serialized = `${JSON.stringify(next, null, 2)}\n`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    try {
      fs.renameSync(tmpPath, resolvedPath);
    } catch {
      fs.writeFileSync(resolvedPath, serialized, 'utf8');
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    return next;
  }

  function getState(now = Date.now()) {
    const state = readRaw();
    const settled = settleTimer(state.timer, now);
    if (settled !== state.timer) {
      state.timer = settled;
      writeState(state);
    }
    return { settings: state.settings, timer: state.timer };
  }

  function saveSettings(patch, now = Date.now()) {
    const state = readRaw();
    const nextSettings = cleanRyadomSettings(patch, state.settings);
    let nextTimer = settleTimer(state.timer, now);
    if (nextTimer.status === 'idle') {
      nextTimer = freshTimer(nextSettings, nextTimer.mode, nextTimer.completedWork);
    }
    const saved = writeState({ version: 1, settings: nextSettings, timer: nextTimer });
    return { settings: saved.settings, timer: saved.timer };
  }

  function timerAction(action, options = {}, now = Date.now()) {
    const state = readRaw();
    if (action === 'start-task') {
      const patch = { open: true };
      if (typeof options.task === 'string') patch.task = options.task;
      if (Object.hasOwn(options, 'taskId')) patch.taskId = options.taskId;
      const mins = Number(options.minutes);
      if (Number.isInteger(mins) && mins >= 1 && mins <= 120) {
        patch.workMinutes = mins;
      }
      const nextSettings = cleanRyadomSettings(patch, state.settings);
      const settled = settleTimer(state.timer, now);
      const resetWork = freshTimer(nextSettings, 'work', settled.completedWork);
      const running = changeTimer(resetWork, 'start', nextSettings, now);
      const saved = writeState({ version: 1, settings: nextSettings, timer: running });
      return { settings: saved.settings, timer: saved.timer };
    }
    const nextTimer = changeTimer(state.timer, action, state.settings, now);
    const saved = writeState({ version: 1, settings: state.settings, timer: nextTimer });
    return { settings: saved.settings, timer: saved.timer };
  }

  return {
    filePath: resolvedPath,
    getState,
    saveSettings,
    timerAction,
  };
}
