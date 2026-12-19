import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMEZONE, DEFAULT_SETTINGS, localDay, shiftDay } from './tracker-store.mjs';
import { DEFAULT_SCREEN_RULES, classifyWindow, cleanWindowTitle, bucketKey, evaluateFocusGate } from './screen-classifier.mjs';

const ROOT_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DEFAULT_SCREEN_FILE = path.join(ROOT_DIR, 'data', 'screen-activity.json');
const MAX_DAYS_KEEP = 180;
const SAMPLE_SEC = 5;
const MAX_DETAILS_PER_APP = 25;
const MAX_SESSIONS_PER_DAY = 400;

function clockHHMM(now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hh}:${mm}`;
}

export function getWindowsAutostartPath() {
  if (process.platform !== 'win32' || !process.env.APPDATA) return null;
  return path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'LichnoeDelo-Tracker.vbs');
}

export function isWindowsAutostartInstalled() {
  const p = getWindowsAutostartPath();
  return Boolean(p && fs.existsSync(p));
}

const PS_SENSOR_SCRIPT = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public struct LASTINPUTINFO {
  public uint cbSize;
  public uint dwTime;
}
public class WinFocusSensor {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  public static uint GetIdleSeconds() {
    LASTINPUTINFO lii = new LASTINPUTINFO();
    lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
    if (!GetLastInputInfo(ref lii)) return 0;
    uint diff = unchecked((uint)Environment.TickCount - lii.dwTime);
    return diff / 1000;
  }
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
while ($true) {
  try {
    $hwnd = [WinFocusSensor]::GetForegroundWindow()
    $sb = New-Object System.Text.StringBuilder 512
    [void][WinFocusSensor]::GetWindowText($hwnd, $sb, 512)
    $pidVal = [uint32]0
    [void][WinFocusSensor]::GetWindowThreadProcessId($hwnd, [ref]$pidVal)
    $pname = ""
    if ($pidVal -gt 0) {
      $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
      if ($proc) { $pname = $proc.ProcessName }
    }
    $idle = [WinFocusSensor]::GetIdleSeconds()
    $obj = [PSCustomObject]@{
      hwnd = [string]$hwnd.ToInt64()
      processName = $pname
      title = $sb.ToString()
      idleSec = [int]$idle
    }
    Write-Output ($obj | ConvertTo-Json -Compress)
  } catch {}
  Start-Sleep -Seconds ${SAMPLE_SEC}
}
`;

function createEmptyDay() {
  return {
    totalActiveSec: 0,
    focusSec: 0,
    distractionSec: 0,
    neutralSec: 0,
    afkSec: 0,
    apps: {},
    buckets: {},
    sessions: [],
    live: null,
  };
}

function createEmptyStore() {
  return {
    version: 1,
    rules: {
      focusOverrideTitles: [...DEFAULT_SCREEN_RULES.focusOverrideTitles],
      overrides: {},
    },
    days: {},
  };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function createScreenTracker({
  filePath = process.env.LICHNOE_SCREEN_FILE || DEFAULT_SCREEN_FILE,
  getSettings = () => DEFAULT_SETTINGS,
  getTimeZone = () => DEFAULT_TIMEZONE,
  getRyadomWorkMinutes = () => 0,
  onGateBlocked = null,
} = {}) {
  const resolvedPath = path.resolve(filePath);
  const lockPath = `${resolvedPath.replace(/\.json$/i, '')}.lock`;

  let cache = readFromDisk();
  let dirty = false;
  let sensorProc = null;
  let flushTimer = null;
  let ownsLock = false;
  let lastGateTriggerMs = 0;
  let consecutiveEmptySamples = 0;

  function readFromDisk() {
    if (!fs.existsSync(resolvedPath)) return createEmptyStore();
    try {
      const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createEmptyStore();
      return {
        version: 1,
        rules: {
          focusOverrideTitles: Array.isArray(parsed.rules?.focusOverrideTitles)
            ? parsed.rules.focusOverrideTitles
            : [...DEFAULT_SCREEN_RULES.focusOverrideTitles],
          overrides:
            parsed.rules?.overrides && typeof parsed.rules.overrides === 'object' && !Array.isArray(parsed.rules.overrides)
              ? parsed.rules.overrides
              : {},
        },
        days: parsed.days && typeof parsed.days === 'object' && !Array.isArray(parsed.days) ? parsed.days : {},
      };
    } catch {
      return createEmptyStore();
    }
  }

  function pruneOldDays(data) {
    const keys = Object.keys(data.days).sort();
    if (keys.length <= MAX_DAYS_KEEP) return;
    const drop = keys.slice(0, keys.length - MAX_DAYS_KEEP);
    for (const k of drop) delete data.days[k];
  }

  function writeToDisk() {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    pruneOldDays(cache);
    const serialized = `${JSON.stringify(cache, null, 2)}\n`;
    const tmp = `${resolvedPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, serialized, 'utf8');
    try {
      fs.renameSync(tmp, resolvedPath);
    } catch {
      fs.writeFileSync(resolvedPath, serialized, 'utf8');
      try { fs.unlinkSync(tmp); } catch {}
    }
    dirty = false;
  }

  function minimizeWindow(hwndStr) {
    if (process.platform !== 'win32' || !hwndStr || !/^-?\d+$/.test(String(hwndStr))) return;
    const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class MinWin {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
[void][MinWin]::ShowWindow([IntPtr]::new([long]${hwndStr}), 6)
`;
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    try {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        stdio: 'ignore',
        windowsHide: true,
      });
      p.unref();
    } catch {}
  }

  function recordSample({ processName = '', title = '', idleSec = 0, hwnd = null, durationSec = SAMPLE_SEC, now = new Date() } = {}) {
    const settings = getSettings() || DEFAULT_SETTINGS;
    if (settings.screenTrackingEnabled === false) return null;
    const tz = getTimeZone() || DEFAULT_TIMEZONE;
    const cutoff = settings.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour;
    const day = localDay(now, tz, cutoff);
    if (!cache.days[day]) cache.days[day] = createEmptyDay();
    const rec = cache.days[day];

    const afkLimit = (Number(settings.afkMinutes) || 3) * 60;
    const noWindow = !String(processName || '').trim() && !String(title || '').trim();
    if (noWindow) consecutiveEmptySamples += 1;
    else consecutiveEmptySamples = 0;
    if (Number(idleSec) >= afkLimit || noWindow) {
      rec.afkSec = (rec.afkSec || 0) + durationSec;
      rec.live = {
        app: 'AFK',
        category: 'afk',
        streakSec: 0,
        updatedAt: new Date(now).toISOString(),
      };
      dirty = true;
      return { day, category: 'afk', app: 'AFK', gateBlocked: false };
    }

    const { app, category, process: cleanProc } = classifyWindow({ processName, title }, cache.rules);
    const detail = cleanWindowTitle(title, app);
    rec.totalActiveSec = (rec.totalActiveSec || 0) + durationSec;
    if (category === 'focus') rec.focusSec = (rec.focusSec || 0) + durationSec;
    else if (category === 'distraction') rec.distractionSec = (rec.distractionSec || 0) + durationSec;
    else rec.neutralSec = (rec.neutralSec || 0) + durationSec;

    if (!rec.apps[app]) {
      rec.apps[app] = { sec: 0, category, process: cleanProc, details: {} };
    }
    rec.apps[app].sec += durationSec;
    rec.apps[app].category = category;
    if (detail) {
      if (!rec.apps[app].details || typeof rec.apps[app].details !== 'object') {
        rec.apps[app].details = {};
      }
      rec.apps[app].details[detail] = (rec.apps[app].details[detail] || 0) + durationSec;
      const dKeys = Object.keys(rec.apps[app].details);
      if (dKeys.length > MAX_DETAILS_PER_APP + 15) {
        const sorted = Object.entries(rec.apps[app].details).sort((a, b) => b[1] - a[1]).slice(0, MAX_DETAILS_PER_APP);
        rec.apps[app].details = Object.fromEntries(sorted);
      }
    }

    const bk = bucketKey(now, tz);
    if (!rec.buckets[bk]) rec.buckets[bk] = { focus: 0, distraction: 0, neutral: 0 };
    rec.buckets[bk][category] = (rec.buckets[bk][category] || 0) + durationSec;

    // Chronological day log: merge contiguous same-app intervals (<= 45s gap)
    if (!Array.isArray(rec.sessions)) rec.sessions = [];
    const nowMs = new Date(now).getTime();
    const hhmm = clockHHMM(now, tz);
    const lastSess = rec.sessions[rec.sessions.length - 1];
    if (lastSess && lastSess.app === app && Number.isFinite(lastSess.endMs) && nowMs - lastSess.endMs <= 45000 && nowMs >= lastSess.endMs) {
      lastSess.end = hhmm;
      lastSess.endMs = nowMs;
      lastSess.sec = (lastSess.sec || 0) + durationSec;
      lastSess.category = category;
      if (detail) lastSess.detail = detail;
    } else {
      rec.sessions.push({
        start: hhmm,
        end: hhmm,
        startMs: nowMs,
        endMs: nowMs,
        app,
        category,
        sec: durationSec,
        detail,
      });
      if (rec.sessions.length > MAX_SESSIONS_PER_DAY) {
        // Trim very short (<15s) older blips first to preserve the full day
        const half = Math.floor(rec.sessions.length / 2);
        const older = rec.sessions.slice(0, half).filter((s) => (s.sec || 0) >= 15);
        rec.sessions = [...older, ...rec.sessions.slice(half)].slice(-MAX_SESSIONS_PER_DAY);
      }
    }

    const prevLive = rec.live;
    const sameCat = prevLive && prevLive.category === category;
    const streakSec = sameCat ? (prevLive.streakSec || 0) + durationSec : durationSec;
    rec.live = {
      app,
      detail,
      category,
      streakSec,
      updatedAt: new Date(now).toISOString(),
    };
    dirty = true;

    let gateBlocked = false;
    const gate = evaluateFocusGate({
      settings,
      screenDay: rec,
      ryadomWorkMinutes: getRyadomWorkMinutes(day),
      today: day,
      now,
    });
    if (gate.locked && category === 'distraction') {
      gateBlocked = true;
      const nowMs = new Date(now).getTime();
      if (nowMs - lastGateTriggerMs >= 12000) {
        lastGateTriggerMs = nowMs;
        if (hwnd) minimizeWindow(hwnd);
        if (typeof onGateBlocked === 'function') {
          try {
            onGateBlocked({ app, day, gate, id: crypto.randomUUID() });
          } catch {}
        }
      }
    }

    return { day, app, category, streakSec, gateBlocked, gate };
  }

  function setRule(appName, category) {
    const cleanApp = String(appName || '').trim().slice(0, 120);
    if (!cleanApp) throw new Error('Укажи название приложения.');
    if (!['focus', 'distraction', 'neutral'].includes(category)) {
      throw new Error('Категория должна быть focus, distraction или neutral.');
    }
    cache.rules.overrides[cleanApp] = category;

    // Recalculate totals across recorded days where this app exists
    for (const rec of Object.values(cache.days)) {
      if (!rec?.apps?.[cleanApp]) continue;
      rec.apps[cleanApp].category = category;
      let focusSec = 0;
      let distractionSec = 0;
      let neutralSec = 0;
      for (const info of Object.values(rec.apps)) {
        if (info.category === 'focus') focusSec += info.sec || 0;
        else if (info.category === 'distraction') distractionSec += info.sec || 0;
        else neutralSec += info.sec || 0;
      }
      rec.focusSec = focusSec;
      rec.distractionSec = distractionSec;
      rec.neutralSec = neutralSec;
      rec.totalActiveSec = focusSec + distractionSec + neutralSec;
      if (Array.isArray(rec.sessions)) {
        for (const s of rec.sessions) {
          if (s.app === cleanApp) s.category = category;
        }
      }
      if (rec.live?.app === cleanApp) rec.live.category = category;
    }

    writeToDisk();
    return { app: cleanApp, category, rules: cache.rules };
  }

  function setFocusOverrideTitles(input) {
    const list = Array.isArray(input)
      ? input
      : typeof input === 'string'
        ? input.split(/[,\n;]+/)
        : [];
    const cleaned = [...new Set(
      list
        .map((s) => String(s || '').trim().toLowerCase().slice(0, 60))
        .filter(Boolean)
    )].slice(0, 80);
    cache.rules.focusOverrideTitles = cleaned;
    writeToDisk();
    return { rules: cache.rules };
  }

  function getWeeklySummary(day = null, now = new Date()) {
    const settings = getSettings() || DEFAULT_SETTINGS;
    const tz = getTimeZone() || DEFAULT_TIMEZONE;
    const targetDay = day || localDay(now, tz, settings.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
    const targetMinutes = Number.isInteger(settings.focusGateMinutes) ? settings.focusGateMinutes : 60;
    const days = [];
    const distTotals = new Map();
    let totalFocusMin = 0;
    let totalDistractionMin = 0;

    for (let i = 6; i >= 0; i -= 1) {
      const d = shiftDay(targetDay, -i);
      const rec = cache.days[d] || null;
      const focusMin = Math.round((rec?.focusSec || 0) / 60);
      const distractionMin = Math.round((rec?.distractionSec || 0) / 60);
      const neutralMin = Math.round((rec?.neutralSec || 0) / 60);
      totalFocusMin += focusMin;
      totalDistractionMin += distractionMin;
      if (rec?.apps) {
        for (const [appName, info] of Object.entries(rec.apps)) {
          if (info?.category === 'distraction' && (info.sec || 0) > 0) {
            distTotals.set(appName, (distTotals.get(appName) || 0) + info.sec);
          }
        }
      }
      days.push({
        day: d,
        focusMin,
        distractionMin,
        neutralMin,
        totalMin: focusMin + distractionMin + neutralMin,
        gatePassed: focusMin >= targetMinutes,
      });
    }

    // Streak of honest days passing Focus Gate (ending today, or yesterday if today is still in progress)
    let passStreak = 0;
    const todayRec = cache.days[targetDay];
    const startOffset = Math.round((todayRec?.focusSec || 0) / 60) >= targetMinutes ? 0 : 1;
    for (let i = startOffset; i < 60; i += 1) {
      const d = shiftDay(targetDay, -i);
      const rec = cache.days[d];
      if (Math.round((rec?.focusSec || 0) / 60) >= targetMinutes) {
        passStreak += 1;
      } else {
        break;
      }
    }

    const topDistractions = [...distTotals.entries()]
      .map(([name, sec]) => ({ name, sec, minutes: Math.round(sec / 60) }))
      .sort((a, b) => b.sec - a.sec)
      .slice(0, 3);

    let suggestedNextTarget = null;
    if (passStreak >= 5 && targetMinutes < 120) {
      const steps = [60, 75, 90, 120];
      suggestedNextTarget = steps.find((s) => s > targetMinutes) || null;
    }

    return {
      today: targetDay,
      targetMinutes,
      days,
      totalFocusMin,
      totalDistractionMin,
      passStreak,
      topDistractions,
      suggestedNextTarget,
    };
  }

  function formatAppDetails(detailsMap, limit = 8) {
    if (!detailsMap || typeof detailsMap !== 'object') return [];
    return Object.entries(detailsMap)
      .filter(([, sec]) => (Number(sec) || 0) >= 10)
      .map(([title, sec]) => ({ title, sec: Number(sec) || 0, minutes: Math.round((Number(sec) || 0) / 60) }))
      .sort((a, b) => b.sec - a.sec)
      .slice(0, limit);
  }

  function formatSessions(list, minSec = 15, limit = 120) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((s) => (Number(s?.sec) || 0) >= minSec)
      .slice(-limit)
      .map((s) => ({
        start: s.start || '',
        end: s.end || s.start || '',
        app: s.app || '',
        category: s.category || 'neutral',
        sec: Number(s.sec) || 0,
        minutes: Math.round((Number(s.sec) || 0) / 60),
        detail: s.detail || '',
      }));
  }

  function getDayReport(day = null, now = new Date()) {
    const settings = getSettings() || DEFAULT_SETTINGS;
    const tz = getTimeZone() || DEFAULT_TIMEZONE;
    const targetDay = day || localDay(now, tz, settings.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
    const rec = cache.days[targetDay] || createEmptyDay();
    const apps = Object.entries(rec.apps || {})
      .map(([name, info]) => ({
        name,
        sec: info.sec || 0,
        minutes: Math.round((info.sec || 0) / 60),
        category: info.category || 'neutral',
        process: info.process || '',
        details: formatAppDetails(info.details, 8),
      }))
      .sort((a, b) => b.sec - a.sec);

    const totalSec = rec.totalActiveSec || 0;
    const focusPct = totalSec > 0 ? Math.round(((rec.focusSec || 0) / totalSec) * 100) : 0;

    return {
      day: targetDay,
      totalActiveSec: totalSec,
      focusSec: rec.focusSec || 0,
      distractionSec: rec.distractionSec || 0,
      neutralSec: rec.neutralSec || 0,
      afkSec: rec.afkSec || 0,
      focusMinutes: Math.round((rec.focusSec || 0) / 60),
      distractionMinutes: Math.round((rec.distractionSec || 0) / 60),
      totalMinutes: Math.round(totalSec / 60),
      focusPct,
      apps,
      sessions: formatSessions(rec.sessions, 15, 120),
      buckets: rec.buckets || {},
      live: rec.live || null,
      trackingActive: Boolean(sensorProc && !sensorProc.killed),
      autostartInstalled: isWindowsAutostartInstalled(),
      sensorNoDesktopAccess: Boolean(sensorProc && !sensorProc.killed && consecutiveEmptySamples >= 4 && totalSec === 0),
    };
  }

  function listDaysSummary() {
    const out = {};
    for (const [day, rec] of Object.entries(cache.days)) {
      const topApps = Object.entries(rec.apps || {})
        .map(([name, info]) => ({
          name,
          sec: info.sec || 0,
          minutes: Math.round((info.sec || 0) / 60),
          category: info.category || 'neutral',
          details: formatAppDetails(info.details, 3),
        }))
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 8);
      const totalSec = rec.totalActiveSec || 0;
      out[day] = {
        totalActiveSec: totalSec,
        focusSec: rec.focusSec || 0,
        distractionSec: rec.distractionSec || 0,
        neutralSec: rec.neutralSec || 0,
        focusMinutes: Math.round((rec.focusSec || 0) / 60),
        distractionMinutes: Math.round((rec.distractionSec || 0) / 60),
        focusPct: totalSec > 0 ? Math.round(((rec.focusSec || 0) / totalSec) * 100) : 0,
        topApps,
        sessions: formatSessions(rec.sessions, 30, 60),
      };
    }
    return out;
  }

  function getScreenFocusMinutesByDay() {
    const map = {};
    for (const [day, rec] of Object.entries(cache.days)) {
      const mins = Math.round((rec.focusSec || 0) / 60);
      if (mins > 0) map[day] = mins;
    }
    return map;
  }

  function acquireLock() {
    try {
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      if (fs.existsSync(lockPath)) {
        const prevPid = Number(fs.readFileSync(lockPath, 'utf8').trim());
        if (prevPid && prevPid !== process.pid && isPidAlive(prevPid)) {
          return false;
        }
      }
      fs.writeFileSync(lockPath, String(process.pid), 'utf8');
      ownsLock = true;
      return true;
    } catch {
      return false;
    }
  }

  function releaseLock() {
    if (!ownsLock) return;
    ownsLock = false;
    try {
      if (fs.existsSync(lockPath) && Number(fs.readFileSync(lockPath, 'utf8').trim()) === process.pid) {
        fs.unlinkSync(lockPath);
      }
    } catch {}
  }

  function start() {
    if (process.platform !== 'win32' || sensorProc) return;
    if (!acquireLock()) return;
    let buf = '';
    const encoded = Buffer.from(PS_SENSOR_SCRIPT, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    sensorProc = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('{')) continue;
        try {
          const sample = JSON.parse(trimmed);
          recordSample(sample);
        } catch {}
      }
    });
    child.on('exit', () => {
      if (sensorProc === child) sensorProc = null;
    });
    flushTimer = setInterval(() => {
      if (dirty) writeToDisk();
    }, 15000);
    if (flushTimer.unref) flushTimer.unref();
  }

  function stop() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
    if (dirty) {
      try { writeToDisk(); } catch {}
    }
    if (sensorProc) {
      try { sensorProc.kill(); } catch {}
      sensorProc = null;
    }
    releaseLock();
  }

  return {
    filePath: resolvedPath,
    recordSample,
    setRule,
    setFocusOverrideTitles,
    getDayReport,
    getWeeklySummary,
    listDaysSummary,
    getScreenFocusMinutesByDay,
    getRules: () => cache.rules,
    flush: () => { if (dirty) writeToDisk(); },
    start,
    stop,
  };
}
