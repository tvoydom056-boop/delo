import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function activityConfig(overrides = {}) {
  const project = fileURLToPath(new URL('../../../', import.meta.url));
  const sibling = path.resolve(project, '..', 'tmka');
  const directory = overrides.directory || process.env.LICHNOE_ACTIVITY_DATA_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'LichnoeDelo', 'activity');
  mkdirSync(directory, { recursive: true });
  let saved = {};
  const filename = path.join(directory, 'settings.json');
  if (existsSync(filename)) saved = JSON.parse(readFileSync(filename, 'utf8'));
  const defaults = [{ id: 'psyho', label: 'Личное дело и John', cwd: project }, ...(existsSync(sibling) ? [{ id: 'tmka', label: 'Летопись и Повод', cwd: sibling }] : [])];
  const scopes = overrides.scopes || saved.scopes || defaults;
  if (!Array.isArray(scopes) || !scopes.length || scopes.length > 12 || scopes.some(scope => !scope || typeof scope.id !== 'string' || typeof scope.label !== 'string' || !path.isAbsolute(scope.cwd) || !existsSync(scope.cwd))) throw new Error('Invalid activity source settings');
  const timezone = overrides.timezone || saved.timezone || 'Asia/Baku';
  new Intl.DateTimeFormat('en', { timeZone: timezone }).format();
  return { ...overrides, directory, scopes, timezone, codexPath: overrides.codexPath || process.env.CODEX_ACTIVITY_EXECUTABLE || 'codex', model: 'gpt-6.1-sol', intervalMs: overrides.intervalMs ?? 10 * 60 * 1000 };
}
