import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

export default defineConfig({
  testDir: './tests-browser',
  testMatch: 'activity-xp.spec.mjs',
  timeout: 60000,
  expect: { timeout: 15000 },
  workers: 1,
  outputDir: process.env.ACTIVITY_XP_OUTPUT_DIR || path.join(os.tmpdir(), 'codex-activity-xp-browser'),
  use: { channel: 'msedge', viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Baku', reducedMotion: 'reduce' },
});
