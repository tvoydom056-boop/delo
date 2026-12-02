import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../../../vasya/bat-archive/site/local_server.py', import.meta.url));

export default defineConfig({
  testDir: './tests-browser',
  testMatch: ['learning.spec.mjs', 'school.spec.mjs', 'design.spec.mjs'],
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:8774',
    channel: 'chrome',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `python "${server}" --port 8774`,
    url: 'http://127.0.0.1:8774/site/rpg/',
    reuseExistingServer: false,
    timeout: 15000,
  },
});
