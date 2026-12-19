import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export class ActivityStore {
  constructor(directory) {
    mkdirSync(directory, { recursive: true });
    this.db = new DatabaseSync(path.join(directory, 'activity.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (id TEXT NOT NULL, day TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(id,day));
      CREATE INDEX IF NOT EXISTS events_day ON events(day);
      CREATE TABLE IF NOT EXISTS turns (id TEXT NOT NULL, day TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(id,day));
      CREATE TABLE IF NOT EXISTS threads (id TEXT NOT NULL PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS reports (day TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity_results (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity_result_aliases (alias TEXT PRIMARY KEY, work_id TEXT NOT NULL);`);
  }

  metadata(key) {
    const row = this.db.prepare('SELECT payload FROM metadata WHERE key=?').get(key);
    return row ? JSON.parse(row.payload) : null;
  }

  putMetadata(key, value) {
    this.db.prepare('INSERT INTO metadata(key,payload) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload').run(key, JSON.stringify(value));
  }

  checkpoint(day) { return this.metadata(`checkpoint:${day}`) || {}; }

  applyHistory(day, history) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const event = this.db.prepare('INSERT INTO events(id,day,payload) VALUES(?,?,?) ON CONFLICT(id,day) DO UPDATE SET payload=excluded.payload');
      for (const item of history.events) event.run(item.id, day, JSON.stringify(item));
      const turn = this.db.prepare('INSERT INTO turns(id,day,payload) VALUES(?,?,?) ON CONFLICT(id,day) DO UPDATE SET payload=excluded.payload');
      for (const item of history.turns) turn.run(`${item.threadId}:${item.id}`, day, JSON.stringify(item));
      const thread = this.db.prepare('INSERT INTO threads(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload');
      for (const item of history.threads) thread.run(item.id, JSON.stringify(item));
      this.putMetadata(`checkpoint:${day}`, history.checkpoint);
      this.putMetadata(`coverage:${day}`, history.coverage);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  day(day) {
    const events = this.db.prepare('SELECT payload FROM events WHERE day=? ORDER BY id').all(day).map(row => JSON.parse(row.payload)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    const turns = this.db.prepare('SELECT payload FROM turns WHERE day=?').all(day).map(row => JSON.parse(row.payload));
    const ids = new Set([...events.map(event => event.threadId), ...turns.map(turn => turn.threadId)]);
    const threads = this.db.prepare('SELECT payload FROM threads').all().map(row => JSON.parse(row.payload)).filter(thread => ids.has(thread.id));
    return { events, turns, threads, coverage: this.metadata(`coverage:${day}`) || { complete: false, issues: [] } };
  }

  report(day) {
    const row = this.db.prepare('SELECT payload,fingerprint FROM reports WHERE day=?').get(day);
    return row ? { report: JSON.parse(row.payload), fingerprint: row.fingerprint } : null;
  }

  allReports() {
    return this.db.prepare('SELECT payload FROM reports ORDER BY day DESC').all().map(row => JSON.parse(row.payload));
  }

  saveReport(day, fingerprint, report) {
    this.db.prepare('INSERT INTO reports(day,fingerprint,payload) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET fingerprint=excluded.fingerprint,payload=excluded.payload').run(day, fingerprint, JSON.stringify(report));
  }

  activityResults() {
    return this.db.prepare('SELECT payload FROM activity_results ORDER BY id LIMIT 10000').all().map(row => JSON.parse(row.payload));
  }

  activitySources(ids, scopeKey) {
    const events = [], turns = [], threads = [];
    for (const id of [...new Set(ids)].slice(0, 128)) {
      const row = this.db.prepare('SELECT payload FROM events WHERE id=? ORDER BY CASE WHEN day LIKE ? THEN 0 ELSE 1 END LIMIT 1').get(id, `${scopeKey}:%`);
      if (!row) continue;
      const event = JSON.parse(row.payload); events.push(event);
      const turn = this.db.prepare('SELECT payload FROM turns WHERE id=? ORDER BY CASE WHEN day LIKE ? THEN 0 ELSE 1 END LIMIT 1').get(`${event.threadId}:${event.turnId}`, `${scopeKey}:%`);
      if (turn) turns.push(JSON.parse(turn.payload));
      const thread = this.db.prepare('SELECT payload FROM threads WHERE id=?').get(event.threadId);
      if (thread) threads.push(JSON.parse(thread.payload));
    }
    return { events, turns, threads };
  }

  saveActivityReport(day, fingerprint, report, records, retiredIds = []) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const id of retiredIds) {
        const row = this.db.prepare('SELECT payload FROM activity_results WHERE id=?').get(id);
        if (row && JSON.parse(row.payload).everEligible) throw new Error('Cannot replace an awarded activity identity');
        this.db.prepare('DELETE FROM activity_result_aliases WHERE work_id=?').run(id);
        this.db.prepare('DELETE FROM activity_results WHERE id=?').run(id);
      }
      for (const record of records) {
        const prior = this.db.prepare('SELECT payload FROM activity_results WHERE id=?').get(record.sourceWorkId);
        if (!Number.isSafeInteger(record.sourceRevision) || record.sourceRevision < 1) throw new Error('Invalid activity result revision');
        if (prior) {
          const saved = JSON.parse(prior.payload), savedRevision = saved.sourceRevision ?? 1;
          if (record.sourceRevision < savedRevision || (record.sourceRevision === savedRevision && saved.sourceState && record.sourceState !== saved.sourceState)) throw new Error('Stale activity result revision');
        }
        for (const alias of record.result.aliases) {
          const old = this.db.prepare('SELECT work_id FROM activity_result_aliases WHERE alias=?').get(alias);
          if (old && old.work_id !== record.sourceWorkId) throw new Error('Activity result alias conflict');
          this.db.prepare('INSERT OR IGNORE INTO activity_result_aliases(alias,work_id) VALUES(?,?)').run(alias, record.sourceWorkId);
        }
        this.db.prepare('INSERT INTO activity_results(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(record.sourceWorkId, JSON.stringify(record));
      }
      this.saveReport(day, fingerprint, report);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  pendingDays(scopeKey, before) {
    return this.db.prepare('SELECT payload FROM reports WHERE day<? ORDER BY day').all(before).map(row => JSON.parse(row.payload)).filter(report => report.sourceScopeKey === scopeKey && (report.status !== 'final' || !report.coverage.complete)).map(report => report.date);
  }

  close() { this.db.close(); }
}
