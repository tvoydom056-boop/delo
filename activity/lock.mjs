import { openSync, readFileSync, writeFileSync, closeSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export function acquireActivityLock(directory) {
  const filename = path.join(directory, 'sync.lock');
  const token = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    let fd;
    try {
      fd = openSync(filename, 'wx', 0o600);
      writeFileSync(fd, JSON.stringify({ pid: process.pid, token }));
      closeSync(fd);
      return () => {
        try { if (JSON.parse(readFileSync(filename, 'utf8')).token === token) unlinkSync(filename); } catch {}
      };
    } catch (error) {
      if (fd !== undefined) { try { closeSync(fd); } catch {} try { unlinkSync(filename); } catch {} }
      if (error.code !== 'EEXIST') throw error;
      try {
        const lock = JSON.parse(readFileSync(filename, 'utf8'));
        if (!Number.isSafeInteger(lock.pid) || lock.pid < 1) break;
        try { process.kill(lock.pid, 0); break; }
        catch (probe) { if (probe.code !== 'ESRCH') break; }
        unlinkSync(filename);
      } catch { break; }
    }
  }
  const error = new Error('Activity sync already running');
  error.code = 'ACTIVITY_BUSY';
  throw error;
}
