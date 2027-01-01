import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const outDir = resolve('docs/screenshots');
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 840 },
  deviceScaleFactor: 1.5,
  locale: 'zh-CN',
  colorScheme: 'light',
});
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err)));

const shot = async (name) => {
  await page.waitForTimeout(650);
  await page.screenshot({ path: resolve(outDir, name) });
  console.log(`saved ${name}`);
};

const closeAll = async (selector) => {
  while ((await page.locator(selector).count()) > 0) {
    await page.locator(selector).first().click();
    await page.waitForTimeout(140);
  }
};

await page.goto('http://127.0.0.1:1420/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.task-card', { timeout: 20000 });
await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]));
await page.waitForTimeout(3600);

/* 00 — first launch: English by default + top-right language prompt */
await shot('00-first-run-language.png');

/* 17 — English main page after choosing English */
await page.locator('.language-prompt').getByRole('button', { name: 'English', exact: true }).click();
await page.waitForTimeout(650);
await shot('17-downloads-english.png');

/* reset first-run state so the remaining screenshots use Simplified Chinese */
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.task-card', { timeout: 20000 });
await page.waitForSelector('.language-prompt', { timeout: 10000 });
await page.waitForTimeout(1600);

/* choose Chinese for the rest of the localized screenshots */
await page.locator('.language-prompt').getByRole('button', { name: '简体中文' }).click();
await page.waitForTimeout(550);

/* 01 — downloads */
await shot('01-downloads.png');

/* 02 — completed */
await page.locator('.nav-item').nth(1).click();
await shot('02-completed.png');

/* 03 — settings / general (with language row) */
await page.locator('.nav-item').nth(2).click();
await shot('03-settings-general.png');

/* language option: switch to English and back */
await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(220);
await page.locator('.select-option').filter({ hasText: 'English' }).click();
await page.waitForTimeout(550);
await page.screenshot({ path: resolve(outDir, '16-settings-general-english.png') });
console.log('saved 16-settings-general-english.png');
await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(220);
await page.locator('.select-option').filter({ hasText: '简体中文' }).click();
await page.waitForTimeout(550);

/* 04 — settings / appearance */
await page.getByRole('tab', { name: '外观' }).click();
await shot('04-settings-appearance.png');

/* 05 — color picker popover */
await page.locator('.color-trigger').click();
await shot('05-color-picker.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

/* 06 — settings / download */
await page.getByRole('tab', { name: '下载' }).click();
await shot('06-settings-download.png');

/* 07 — settings / about */
await page.getByRole('tab', { name: '关于' }).click();
await shot('07-settings-about.png');

/* 08 — folder dialog */
await page.locator('.nav-item').first().click();
await page.getByRole('button', { name: '更改', exact: true }).click();
await shot('08-folder-dialog.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(250);

/* 09 — compact density */
await page.locator('.nav-item').nth(2).click();
await page.getByRole('tab', { name: '外观' }).click();
await page.waitForTimeout(400);
await page.locator('.settings-card .switch').first().click();
await page.locator('.nav-item').first().click();
await shot('09-compact-mode.png');

/* 10 — DawnUI switch stretch, captured mid-travel */
await page.locator('.nav-item').nth(2).click();
await page.getByRole('tab', { name: '外观' }).click();
await page.waitForTimeout(450);
await page.locator('.settings-card .switch').first().click();
await page.waitForTimeout(110);
await page.screenshot({ path: resolve(outDir, '10-switch-stretch.png') });
console.log('saved 10-switch-stretch.png');
await page.waitForTimeout(650);

/* 11 — DawnUI download ring on the submit button */
await page.locator('.nav-item').first().click();
await page.waitForTimeout(450);
await page.locator('.url-input').fill('https://cdn.example.com/release/Tidevane-demo.zip');
await page.getByRole('button', { name: '开始下载' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: resolve(outDir, '11-download-ring.png') });
console.log('saved 11-download-ring.png');
await page.waitForTimeout(680);
await page.screenshot({ path: resolve(outDir, '12-download-done.png') });
console.log('saved 12-download-done.png');

/* 13 — DawnUI toast stack with two notices */
await page.waitForTimeout(650);
await page.locator('.task-card .source-chip').first().click();
await page.waitForTimeout(450);
await page.screenshot({ path: resolve(outDir, '13-toast-stack.png') });
console.log('saved 13-toast-stack.png');

/* README refreshed: custom speed, clipboard popup, completion popup */
await closeAll('.toast-close');
await closeAll('.completion-popup .corner-pop-close');
await page.locator('.nav-item').nth(2).click();
await page.getByRole('tab', { name: '下载' }).click();
await page.waitForTimeout(450);
await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: '自定义' }).click();
await page.waitForTimeout(350);
const speedInput = page.locator('.stepper-input[aria-label="自定义限速"]');
await speedInput.fill('2.5');
await speedInput.press('Enter');
await page.waitForTimeout(450);
await page.screenshot({ path: resolve(outDir, '10-custom-speed.png') });
console.log('saved 10-custom-speed.png');
await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: '不限速' }).click();
await page.waitForTimeout(300);

await page.locator('.nav-item').first().click();
await page.waitForTimeout(450);
const pauseAll = page.getByRole('button', { name: '全部暂停' });
if ((await pauseAll.count()) > 0) {
  await pauseAll.click();
  await page.waitForTimeout(400);
}
await closeAll('.toast-close');
await closeAll('.completion-popup .corner-pop-close');
await page.evaluate(() => {
  window.__TIDEVANE_CLIPBOARD__ = 'https://cdn.example.com/releases/Tidevane-2.4.0-win64.zip';
});
await page.waitForSelector('.clipboard-popup', { timeout: 5000 });
await page.waitForTimeout(650);
await page.screenshot({ path: resolve(outDir, '11-clipboard-popup.png') });
console.log('saved 11-clipboard-popup.png');
await page.locator('.clipboard-popup').getByRole('button', { name: '忽略' }).click();
await page.waitForTimeout(450);
await closeAll('.completion-popup .corner-pop-close');
await closeAll('.toast-close');

await page.evaluate(() => window.__TIDEVANE_MOCK_COMPLETE__('demo-1'));
await page.waitForSelector('.completion-popup', { timeout: 5000 });
await page.waitForTimeout(650);
await page.screenshot({ path: resolve(outDir, '12-completion-popup.png') });
console.log('saved 12-completion-popup.png');

/* 15 — blank-area context menu */
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.locator('.nav-item').first().click();
await page.waitForTimeout(500);
await closeAll('.toast-close');
await closeAll('.completion-popup .corner-pop-close');
await closeAll('.clipboard-popup .corner-pop-close');
const menuBox = await page.locator('.content-scroll').boundingBox();
if (menuBox) {
  await page.mouse.click(menuBox.x + menuBox.width - 58, menuBox.y + menuBox.height - 82, { button: 'right' });
  await page.waitForSelector('.ctx-menu', { timeout: 3000 });
  await page.waitForTimeout(260);
  await page.screenshot({ path: resolve(outDir, '15-context-menu.png') });
  console.log('saved 15-context-menu.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

console.log(JSON.stringify({ errors }, null, 2));
await browser.close();
process.exit(errors.length ? 1 : 0);