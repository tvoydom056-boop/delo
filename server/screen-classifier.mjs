export const DEFAULT_SCREEN_RULES = Object.freeze({
  focusOverrideTitles: [
    'study with me',
    'react',
    'typescript',
    'javascript',
    'tutorial',
    'course',
    'documentation',
    'docs',
    'урок',
    'курс',
    'разбор кода',
    'алгоритм',
    'программирован',
    'node.js',
    'next.js',
    'python',
    'css',
    'html',
  ],
  overrides: {},
});

const BROWSER_PROCS = new Set([
  'chrome',
  'msedge',
  'opera',
  'firefox',
  'brave',
  'vivaldi',
  'arc',
  'browser',
  'yandex',
]);

const PROCESS_MAP = [
  { match: /^code(\s|-|$)/i, app: 'VS Code', category: 'focus' },
  { match: /^cursor$/i, app: 'Cursor', category: 'focus' },
  { match: /^windsurf/i, app: 'Windsurf', category: 'focus' },
  { match: /^antigravity/i, app: 'Antigravity', category: 'focus' },
  { match: /^(windowsterminal|wt|powershell|pwsh|cmd|wezterm|alacritty|warp)$/i, app: 'Терминал', category: 'focus' },
  { match: /^obsidian$/i, app: 'Obsidian', category: 'focus' },
  { match: /^figma/i, app: 'Figma', category: 'focus' },
  { match: /^(webstorm|idea|pycharm|rider|sublime_text|zed|emacs|postman|dbeaver|docker)/i, app: 'IDE / Разработка', category: 'focus' },
  { match: /^notion/i, app: 'Notion', category: 'focus' },
  { match: /^(chatgpt|claude|codex|perplexity)/i, app: 'ИИ-чат', category: 'focus' },
  { match: /^telegram/i, app: 'Telegram', category: 'distraction' },
  { match: /^discord/i, app: 'Discord', category: 'distraction' },
  { match: /^deadlock/i, app: 'Deadlock', category: 'distraction' },
  { match: /^dota2$/i, app: 'Dota 2', category: 'distraction' },
  { match: /^(cs2|csgo)$/i, app: 'CS2', category: 'distraction' },
  { match: /^valorant/i, app: 'Valorant', category: 'distraction' },
  { match: /^(leagueoflegends|league of legends)/i, app: 'League of Legends', category: 'distraction' },
  { match: /^minecraft/i, app: 'Minecraft', category: 'distraction' },
  { match: /^eldenring/i, app: 'Elden Ring', category: 'distraction' },
  { match: /^(gta5|gtav|playgta)/i, app: 'GTA V', category: 'distraction' },
  { match: /^cyberpunk2077/i, app: 'Cyberpunk 2077', category: 'distraction' },
  { match: /^witcher3/i, app: 'The Witcher 3', category: 'distraction' },
  { match: /^overwatch/i, app: 'Overwatch', category: 'distraction' },
  { match: /^r5apex/i, app: 'Apex Legends', category: 'distraction' },
  { match: /^fortnite/i, app: 'Fortnite', category: 'distraction' },
  { match: /^(pubg|tslgame)/i, app: 'PUBG', category: 'distraction' },
  { match: /^rustclient/i, app: 'Rust', category: 'distraction' },
  { match: /^(wow|wowclassic)/i, app: 'World of Warcraft', category: 'distraction' },
  { match: /^(steam|steamwebhelper)$/i, app: 'Steam', category: 'distraction' },
  { match: /^(epicgameslauncher|battle\.net|riotclient|artcraft|eaapp|ubisoftconnect)/i, app: 'Лаунчер игр', category: 'distraction' },
  { match: /^(spotify|yandexmusic|foobar2000|aimp|vlc|mpv)/i, app: 'Музыка / Плеер', category: 'neutral' },
  { match: /^(рядом|electron|studywindow)$/i, app: 'Рядом', category: 'neutral' },
  { match: /^(explorer|taskmgr|searchhost|shellexperiencehost|applicationframehost|lockapp|snippingtool)$/i, app: 'Система', category: 'neutral' },
];

const BROWSER_TITLE_RULES = [
  { match: /личное дело|127\.0\.0\.1:4173|localhost:4173/i, app: 'Личное дело', category: 'neutral' },
  { match: /youtube|rutube/i, app: 'YouTube', category: 'distraction', allowEduOverride: true },
  { match: /twitch/i, app: 'Twitch', category: 'distraction' },
  { match: /\bkick\b/i, app: 'Kick', category: 'distraction' },
  { match: /reddit/i, app: 'Reddit', category: 'distraction' },
  { match: /tiktok/i, app: 'TikTok', category: 'distraction' },
  { match: /instagram/i, app: 'Instagram', category: 'distraction' },
  { match: /\btwitter\b|\bx\.com\b| \/ x$/i, app: 'X / Twitter', category: 'distraction' },
  { match: /\bvk\b|вконтакте/i, app: 'VK', category: 'distraction' },
  { match: /telegram/i, app: 'Telegram', category: 'distraction' },
  { match: /discord/i, app: 'Discord', category: 'distraction' },
  { match: /netflix|kinopoisk|кинопоиск|rezka|hdrezka|okko|ivi\.ru|wink|animego|jut\.su|shikimori/i, app: 'Кино / Сериалы', category: 'distraction' },
  { match: /pikabu|пикабу|dtf\.ru|stopgame|cybersport/i, app: 'Развлечения / СМИ', category: 'distraction' },
  { match: /ozon|wildberries|avito|авито|aliexpress|dns-shop|steampowered/i, app: 'Магазины', category: 'distraction' },
  { match: /spotify|yandex music|яндекс музыка|soundcloud/i, app: 'Музыка', category: 'neutral' },
  { match: /chatgpt|openai|claude|anthropic|gemini|perplexity|deepseek|codex/i, app: 'ИИ-чат', category: 'focus' },
  { match: /github|gitlab/i, app: 'GitHub', category: 'focus' },
  { match: /stackoverflow|stack overflow/i, app: 'StackOverflow', category: 'focus' },
  { match: /react\.dev|reactjs|typescript|mdn web docs|developer\.mozilla|vite|tailwind|npm|habr|хабр|leetcode|codewars|stepik|coursera|udemy|learn\.javascript/i, app: 'Документация', category: 'focus' },
  { match: /localhost:|127\.0\.0\.1:/i, app: 'Локальная разработка', category: 'focus' },
  { match: /figma/i, app: 'Figma', category: 'focus' },
  { match: /google docs|google sheets|google slides|notion|miro/i, app: 'Документы / Заметки', category: 'focus' },
  { match: /gmail|почта|mail\.google|calendar\.google|google drive/i, app: 'Почта / Календарь', category: 'neutral' },
  { match: /google|яндекс|поиск/i, app: 'Поиск', category: 'neutral' },
];

const BROWSER_SUFFIX_RE = /\s*[-–—|]\s*(Google Chrome|Microsoft\u200b?\s*Edge|Mozilla Firefox|Яндекс\s*Браузер|Yandex(\s*Browser)?|Brave|Opera(\s*GX)?|Vivaldi|Arc)(\s*[-–—].*)?$/i;
const APP_REDUNDANT_SUFFIX_RE = /\s*[-–—]\s*(YouTube|Twitch|Instagram|Reddit|GitHub|Stack Overflow|VK|ВКонтакте|Telegram|Discord|ChatGPT|Google Chrome)$/i;

export function cleanWindowTitle(title = '', appName = '') {
  let s = String(title || '').replace(/[\u200b\u200c\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(BROWSER_SUFFIX_RE, '').trim();
  s = s.replace(/^\(\d+\+?\)\s+/, '').trim();
  if (appName && s.toLowerCase() !== appName.toLowerCase()) {
    const stripped = s.replace(APP_REDUNDANT_SUFFIX_RE, '').trim();
    if (stripped.length >= 3) s = stripped;
  }
  if (!s || s.toLowerCase() === String(appName || '').toLowerCase()) return '';
  if (s.length > 88) s = `${s.slice(0, 87).trimEnd()}…`;
  return s;
}

export function classifyWindow({ processName = '', title = '' } = {}, rules = DEFAULT_SCREEN_RULES) {
  const proc = String(processName || '').replace(/\.exe$/i, '').trim();
  const procLower = proc.toLowerCase();
  const cleanTitle = String(title || '').trim();
  const titleLower = cleanTitle.toLowerCase();

  let app = proc || 'Другое';
  let category = 'neutral';
  let allowEduOverride = false;

  if (BROWSER_PROCS.has(procLower)) {
    app = 'Браузер · прочее';
    category = 'neutral';
    for (const rule of BROWSER_TITLE_RULES) {
      if (rule.match.test(cleanTitle)) {
        app = rule.app;
        category = rule.category;
        allowEduOverride = Boolean(rule.allowEduOverride);
        break;
      }
    }
  } else {
    let matched = false;
    for (const rule of PROCESS_MAP) {
      if (rule.match.test(procLower)) {
        app = rule.app;
        category = rule.category;
        matched = true;
        break;
      }
    }
    if (!matched && cleanTitle) {
      if (/visual studio code/i.test(cleanTitle)) {
        app = 'VS Code';
        category = 'focus';
      } else if (/рядом/i.test(cleanTitle)) {
        app = 'Рядом';
        category = 'neutral';
      }
    }
  }

  // Educational YouTube title whitelist (e.g., React/TS tutorials or study with me)
  const eduKeywords = Array.isArray(rules?.focusOverrideTitles)
    ? rules.focusOverrideTitles
    : DEFAULT_SCREEN_RULES.focusOverrideTitles;
  if (allowEduOverride && eduKeywords.some((kw) => kw && titleLower.includes(String(kw).toLowerCase()))) {
    app = 'YouTube · учёба';
    category = 'focus';
  }

  // Explicit user override wins
  const override = rules?.overrides?.[app];
  if (override && ['focus', 'distraction', 'neutral'].includes(override)) {
    category = override;
  }

  return { app, category, process: proc || 'unknown' };
}

export function bucketKey(now = new Date(), timeZone = 'Asia/Baku') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  const q = Math.floor(mm / 15) * 15;
  return `${hh}:${String(q).padStart(2, '0')}`;
}

export function evaluateFocusGate({ settings = {}, screenDay = null, ryadomWorkMinutes = 0, today, now = new Date() }) {
  const enabled = Boolean(settings.focusGateEnabled);
  const targetMinutes = Number.isInteger(settings.focusGateMinutes) ? settings.focusGateMinutes : 60;
  const startDay = settings.focusGateStartDay || null;
  const scheduledForFuture = Boolean(enabled && startDay && today && today < startDay);

  const screenFocusMin = Math.floor((Number(screenDay?.focusSec) || 0) / 60);
  const focusMinutes = Math.max(screenFocusMin, Math.floor(Number(ryadomWorkMinutes) || 0));
  const remainingMinutes = Math.max(0, targetMinutes - focusMinutes);
  const percent = targetMinutes > 0 ? Math.min(100, Math.round((focusMinutes / targetMinutes) * 100)) : 100;

  const unlockedToday = Boolean(settings.focusGateUnlockedDay && settings.focusGateUnlockedDay === today);
  const passUntilMs = settings.focusGateStudyPassUntil ? Date.parse(settings.focusGateStudyPassUntil) : 0;
  const nowMs = new Date(now).getTime();
  const studyPassActive = Number.isFinite(passUntilMs) && passUntilMs > nowMs;
  const studyPassRemainingMin = studyPassActive ? Math.max(1, Math.ceil((passUntilMs - nowMs) / 60000)) : 0;

  const goalMet = focusMinutes >= targetMinutes;
  const locked = Boolean(enabled && !scheduledForFuture && !goalMet && !unlockedToday && !studyPassActive);

  return {
    enabled,
    scheduledForFuture,
    locked,
    goalMet,
    unlockedToday,
    studyPassActive,
    studyPassRemainingMin,
    studyTopic: studyPassActive ? (settings.focusGateStudyTopic || '') : '',
    focusMinutes,
    targetMinutes,
    remainingMinutes,
    percent,
    startDay,
  };
}
