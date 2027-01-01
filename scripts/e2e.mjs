import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const outDir = resolve('screenshots');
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
  permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err)));

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) console.log(`FAIL: ${name} ${detail}`);
}

await page.goto('http://127.0.0.1:1420/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.task-card', { timeout: 20000 });
await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]));
await page.waitForTimeout(1400);

/* ---------------- first-run language prompt ---------------- */
check('brand renamed to Tidevane', (await page.locator('.brand-name').innerText()) === 'Tidevane');
check(
  'default interface language is English',
  (await page.locator('.downloads-page h1').innerText()) === 'Downloads' &&
    (await page.evaluate(() => document.documentElement.lang)) === 'en',
  await page.locator('.downloads-page h1').innerText(),
);
const promptVisible = await page.locator('.language-prompt').isVisible();
const promptBox = await page.locator('.language-prompt').boundingBox();
check(
  'first launch shows language prompt at top-right',
  promptVisible && Boolean(promptBox) && promptBox.x > 640 && promptBox.y < 160 && promptBox.x + promptBox.width <= 1260,
  JSON.stringify(promptBox),
);
check(
  'language prompt defaults to English and offers Chinese',
  (await page.locator('.language-prompt').innerText()).includes('Choose your language') &&
    (await page.locator('.language-prompt').getByRole('button', { name: 'English', exact: true }).count()) === 1 &&
    (await page.locator('.language-prompt').getByRole('button', { name: '简体中文', exact: true }).count()) === 1,
);
await page.locator('.language-prompt').getByRole('button', { name: '简体中文' }).click();
await page.waitForTimeout(500);
check(
  'choosing Chinese localizes the interface immediately',
  (await page.locator('.downloads-page h1').innerText()) === '下载中' &&
    (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN' &&
    (await page.locator('.language-prompt').count()) === 0,
  await page.locator('.downloads-page h1').innerText(),
);

/* ---------------- downloads page ---------------- */
check('header speed chart visible', await page.locator('.page-head .speed-chart').isVisible());
const chartDetails = await page.evaluate(() => {
  const area = document.querySelector('.speed-chart-area');
  const line = document.querySelector('.speed-chart-line');
  const fill = area?.getAttribute('fill') ?? '';
  const match = fill.match(/#([^)]+)\)/);
  const gradient = match ? document.getElementById(match[1]) : null;
  const stops = gradient ? Array.from(gradient.querySelectorAll('stop')).map((stop) => ({
    offset: stop.getAttribute('offset'),
    opacity: stop.getAttribute('stop-opacity'),
  })) : [];
  const areaBox = area ? area.getBoundingClientRect() : null;
  const lineBox = line ? line.getBoundingClientRect() : null;
  return {
    fill,
    stops,
    lineAboveArea: Boolean(areaBox && lineBox && lineBox.bottom <= areaBox.bottom + 2),
    linePath: line?.getAttribute('d') ?? '',
  };
});
check(
  'speed chart has gradient fill beneath the line',
  chartDetails.fill.startsWith('url(#') &&
    chartDetails.stops.length >= 2 &&
    chartDetails.stops[0].opacity !== '0' &&
    chartDetails.stops[chartDetails.stops.length - 1].opacity === '0' &&
    chartDetails.lineAboveArea,
  JSON.stringify(chartDetails.stops),
);
const chartPathStart = chartDetails.linePath;

await page.getByRole('button', { name: '开始下载' }).click();
check('empty URL validation', await page.locator('.composer-error').isVisible());

await page.locator('.url-input').fill('ftp://example.com/file.zip');
await page.getByRole('button', { name: '开始下载' }).click();
check('invalid scheme validation', (await page.locator('.composer-error').innerText()).includes('http'));

await page.locator('.url-input').fill('https://speed.hetzner.de/100MB.bin?token=abc');
await page.getByRole('button', { name: '开始下载' }).click();
await page.waitForTimeout(1700);
const chartPathLater = await page.locator('.speed-chart-line').getAttribute('d');
check('speed chart tracks live speed samples', Boolean(chartPathLater) && chartPathLater !== chartPathStart);
check('new task added', (await page.locator('.task-name').first().innerText()) === '100MB.bin');
check('new task downloading', (await page.locator('.task-card').first().innerText()).includes('下载中'), await page.locator('.task-card').first().locator('.status-pill').innerText());
check('active count updated', (await page.locator('.nav-item').first().innerText()).includes('5'));

// pause / resume newest task
await page.locator('.task-card').first().locator('[data-tip="暂停下载"]').click();
await page.waitForTimeout(750);
check('pause works', (await page.locator('.task-card').first().innerText()).includes('已暂停'));
await page.locator('.task-card').first().locator('[data-tip="继续下载"]').click();
await page.waitForTimeout(1400);
check('resume works', (await page.locator('.task-card').first().innerText()).includes('下载中'));

// retry failed task
const failedCard = page.locator('.task-card.status-card-failed');
await failedCard.scrollIntoViewIfNeeded();
await failedCard.locator('[data-tip="重新下载"]').click();
await page.waitForTimeout(1400);
check('retry failed task works', (await page.locator('.task-card.status-card-failed').count()) === 0);

// copy link
await page.locator('.task-card').first().locator('.source-chip').click();
await page.waitForTimeout(300);
check('copy link toast', (await page.locator('.toast').last().innerText()).includes('链接已复制'));

// cancel the newest task
const beforeCancel = await page.locator('.task-card').count();
await page.locator('.task-card').first().locator('[data-tip="取消下载"]').click();
await page.waitForTimeout(800);
check('cancel removes task', (await page.locator('.task-card').count()) === beforeCancel - 1);
check('cancel toast', (await page.locator('.toast').last().innerText()).includes('已取消下载'));

// bulk pause/resume
await page.getByRole('button', { name: '全部暂停' }).click();
await page.waitForTimeout(900);
check('bulk pause', (await page.locator('.task-card .status-downloading').count()) === 0);
await page.getByRole('button', { name: '全部继续' }).click();
await page.waitForTimeout(1400);
check('bulk resume', (await page.locator('.task-card .status-downloading').count()) > 0);

/* ---------------- folder dialog ---------------- */
await page.getByRole('button', { name: '更改', exact: true }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: resolve(outDir, '07-folder-dialog.png') });
await page.locator('#folder-path').fill('not-a-path');
await page.getByRole('button', { name: '保存位置' }).click();
await page.waitForTimeout(300);
check('folder validation', (await page.locator('.modal-card .field-error').innerText()).includes('绝对路径'));
await page.locator('.folder-suggestion').click();
await page.getByRole('button', { name: '保存位置' }).click();
await page.waitForTimeout(500);
check('folder dialog closes', (await page.locator('.modal-card').count()) === 0);

/* ---------------- completed page ---------------- */
await page.locator('.nav-item').nth(1).click();
await page.waitForTimeout(600);
check('completed rows', (await page.locator('.completed-row').count()) === 3, `count=${await page.locator('.completed-row').count()} rows=${(await page.locator('.completed-row').allInnerTexts()).map((t) => t.split('\n')[0]).join(',')}`);

await page.locator('.search-field input').fill('Launch-Week');
await page.waitForTimeout(300);
check('completed search', (await page.locator('.completed-row').count()) === 1);

await page.locator('.toolbar .select-trigger').click();
await page.waitForTimeout(250);
await page.screenshot({ path: resolve(outDir, '08-select-popover.png') });
await page.locator('.select-option').filter({ hasText: '文档' }).click();
await page.waitForTimeout(300);
check('combined empty filter', (await page.locator('.empty-card.empty-card-sm').count()) === 1);
check('empty filter state', (await page.locator('.empty-card').innerText()).includes('没有找到匹配的文件'));
await page.getByRole('button', { name: '清除筛选条件' }).click();
await page.waitForTimeout(500);
check('clear filters', (await page.locator('.completed-row').count()) === 3, `count=${await page.locator('.completed-row').count()}`);

await page.getByRole('button', { name: '清除记录' }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: resolve(outDir, '09-clear-modal.png') });
check('clear modal copy', (await page.locator('.modal-card').innerText()).includes('不会被删除'));
await page.locator('.modal-card').getByRole('button', { name: '取消' }).click();
await page.waitForTimeout(250);

/* ---------------- settings ---------------- */
await page.locator('.nav-item').nth(2).click();
await page.waitForTimeout(600);

// general language option + select
const languageTrigger = page.locator('.setting-row').filter({ hasText: '界面语言' }).locator('.select-trigger');
check('language row exists in settings', (await languageTrigger.count()) === 1);
check('language row shows Chinese after choosing it', (await languageTrigger.innerText()).includes('简体中文'));
await languageTrigger.click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: 'English' }).click();
await page.waitForTimeout(450);
check(
  'language option switches UI to English immediately',
  (await page.locator('.settings-page h1').innerText()) === 'Settings' &&
    (await page.locator('.nav-item').first().innerText()).includes('Downloads') &&
    (await page.locator('.setting-row').filter({ hasText: 'Interface language' }).count()) === 1,
);
await page.locator('.setting-row').filter({ hasText: 'Interface language' }).locator('.select-trigger').click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: '简体中文' }).click();
await page.waitForTimeout(450);
check('language option switches UI back to Chinese', (await page.locator('.settings-page h1').innerText()) === '设置');

// concurrency select
await page.locator('.setting-row').filter({ hasText: '同时下载数量' }).locator('.select-trigger').click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: '4 个任务' }).click();
await page.waitForTimeout(300);
check('concurrency select updates', (await page.locator('.engine-meta').innerText()).includes('4 并发'));

// clipboard / completion notification switches
const clipboardRow = page.locator('.setting-row').filter({ hasText: '剪贴板监控' });
const completeRow = page.locator('.setting-row').filter({ hasText: '下载完成通知' });
check('clipboard watch row exists', (await clipboardRow.count()) === 1);
check('clipboard watch on by default', (await clipboardRow.locator('.switch').getAttribute('aria-checked')) === 'true');
check('completion notify row exists', (await completeRow.count()) === 1);
check('completion notify on by default', (await completeRow.locator('.switch').getAttribute('aria-checked')) === 'true');
await clipboardRow.locator('.switch').click();
await page.waitForTimeout(150);
check('clipboard watch toggles off', (await clipboardRow.locator('.switch').getAttribute('aria-checked')) === 'false');
await clipboardRow.locator('.switch').click();
await page.waitForTimeout(150);

// download tab: threads stepper + two-option speed limit
await page.getByRole('tab', { name: '下载' }).click();
await page.waitForTimeout(450);
const threadsInput = page.locator('.stepper-input[aria-label="最大线程数"]');
check('threads default 32', (await threadsInput.inputValue()) === '32');
await threadsInput.fill('100');
await threadsInput.press('Enter');
await page.waitForTimeout(200);
check('threads clamp max 64', (await threadsInput.inputValue()) === '64', await threadsInput.inputValue());
check('threads reflect in sidebar', (await page.locator('.engine-meta').innerText()).includes('64 线程'));
await threadsInput.fill('0');
await threadsInput.press('Enter');
await page.waitForTimeout(200);
check('threads clamp min 1', (await threadsInput.inputValue()) === '1', await threadsInput.inputValue());
await threadsInput.fill('32');
await threadsInput.press('Enter');
await page.waitForTimeout(200);

await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(250);
const speedOptions = page.locator('.select-option');
check('speed limit has exactly two options', (await speedOptions.count()) === 2, `count=${await speedOptions.count()}`);
const speedOptionText = (await speedOptions.allInnerTexts()).join('|');
check('speed options are unlimited + custom', speedOptionText.includes('不限速') && speedOptionText.includes('自定义'), speedOptionText);
await speedOptions.filter({ hasText: '自定义' }).click();
await page.waitForTimeout(350);
check('speed select closes', (await page.locator('.select-popover').count()) === 0);
const speedInput = page.locator('.stepper-input[aria-label="自定义限速"]');
check('custom speed stepper appears', (await speedInput.count()) === 1);
await speedInput.fill('2.5');
await speedInput.press('Enter');
await page.waitForTimeout(300);
check('custom speed updates sidebar', (await page.locator('.engine-meta').innerText()).includes('2.5 MB/s'), await page.locator('.engine-meta').innerText());
await page.screenshot({ path: resolve(outDir, '12-custom-speed.png') });
// back to unlimited for the rest of the run
await page.locator('.settings-card .select-trigger').first().click();
await page.waitForTimeout(200);
await page.locator('.select-option').filter({ hasText: '不限速' }).click();
await page.waitForTimeout(300);
check('unlimited hides custom stepper', (await speedInput.count()) === 0);
check('unlimited updates sidebar', (await page.locator('.engine-meta').innerText()).includes('不限速'));

await page.locator('.settings-card .switch').first().click();
await page.waitForTimeout(200);
check('resume switch toggles', (await page.locator('.settings-card .switch').first().getAttribute('aria-checked')) === 'false');

// appearance tab
await page.getByRole('tab', { name: '外观' }).click();
await page.waitForTimeout(450);
await page.locator('.color-trigger').click();
await page.waitForTimeout(250);
await page.screenshot({ path: resolve(outDir, '10-color-popover.png') });
await page.locator('.hex-input').fill('#12zz');
await page.locator('.hex-row .btn').click();
check('hex validation', (await page.locator('.color-popover .field-error').innerText()).includes('6 位'));
await page.locator('.hex-input').fill('0ea5a6');
await page.locator('.hex-row .btn').click();
await page.waitForTimeout(350);
const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
check('custom hex accent applied', accent === '#0ea5a6', accent);
await page.screenshot({ path: resolve(outDir, '11-accent-teal.png') });

// switch accent back to klein blue via preset
await page.locator('.color-trigger').click();
await page.waitForTimeout(200);
await page.locator('.swatch').first().click();
await page.waitForTimeout(250);

await page.locator('.settings-card .switch').nth(0).click();
await page.waitForTimeout(300);
check('compact mode attribute', (await page.evaluate(() => document.documentElement.dataset.compact)) === 'true');
await page.locator('.settings-card .switch').nth(1).click();
await page.waitForTimeout(200);
check('reduce motion attribute', (await page.evaluate(() => document.documentElement.dataset.reduceMotion)) === 'true');
await page.locator('.settings-card .switch').nth(0).click();
await page.locator('.settings-card .switch').nth(1).click();
await page.waitForTimeout(150);

// about tab
await page.getByRole('tab', { name: '关于' }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: '检查更新' }).click();
await page.waitForTimeout(700);
check('check update honestly reports unconfigured source', (await page.locator('.toast').last().innerText()).includes('尚未配置更新源'));

// reload -> settings persisted
await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.task-card', { timeout: 20000 });
await page.waitForTimeout(1200);
check('settings persisted after reload', (await page.locator('.engine-meta').innerText()).includes('4 并发'));
check('theme restored after reload', (await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))) === '#3d5afe');
check(
  'language choice persisted after reload and prompt stays hidden',
  (await page.evaluate(() => document.documentElement.lang)) === 'zh-CN' && (await page.locator('.language-prompt').count()) === 0,
);

/* ---------------- sliding rail audit ---------------- */
const noButtonRails = await page.evaluate(() => {
  const offenders = [];
  for (const button of Array.from(document.querySelectorAll('button'))) {
    if (getComputedStyle(button, '::before').content !== 'none') {
      offenders.push(button.className || (button.textContent || '').trim().slice(0, 10));
    }
  }
  return { offenders, total: document.querySelectorAll('button').length };
});
check('ordinary buttons carry no rail', noButtonRails.offenders.length === 0 && noButtonRails.total > 10, JSON.stringify(noButtonRails));

const railState = (selector) =>
  page.evaluate((sel) => {
    const container = document.querySelector(sel);
    const rail = container?.querySelector('.sliding-rail');
    const active = container?.querySelector('.is-active');
    if (!container || !rail || !active) return null;
    const r = rail.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    return {
      railTop: r.top,
      railHeight: r.height,
      railLeft: r.left,
      activeTop: a.top,
      activeHeight: a.height,
      activeLeft: a.left,
      ratio: r.height / a.height,
      transition: getComputedStyle(rail).transitionProperty,
    };
  }, selector);
const railIsInsideActive = (state) =>
  Boolean(state) &&
  Math.abs(state.ratio - 0.5) < 0.02 &&
  state.railTop >= state.activeTop &&
  state.railTop + state.railHeight <= state.activeTop + state.activeHeight + 0.5 &&
  state.railLeft > state.activeLeft &&
  state.railLeft < state.activeLeft + 40;

const navRailStart = await railState('.nav');
check('sidebar has one shared rail at 0.5x active height', railIsInsideActive(navRailStart) && navRailStart.transition.includes('transform'), JSON.stringify(navRailStart));
check('sidebar only has one rail element', (await page.locator('.nav .sliding-rail').count()) === 1);

await page.locator('.nav-item').nth(1).click();
await page.waitForTimeout(80);
const navAnim = await page.evaluate(() => {
  const rail = document.querySelector('.nav .sliding-rail');
  return rail ? rail.getAnimations().map((a) => ({ playState: a.playState, duration: a.effect?.getTiming().duration })) : [];
});
check('sidebar rail animates when switching', navAnim.length > 0, JSON.stringify(navAnim));
await page.waitForTimeout(500);
const navRailEnd = await railState('.nav');
check(
  'sidebar rail glides to the new active item',
  railIsInsideActive(navRailEnd) && Math.abs(navRailEnd.railTop - navRailStart.railTop) > 10,
  JSON.stringify({ start: navRailStart, end: navRailEnd }),
);
await page.locator('.nav-item').first().click();
await page.waitForTimeout(450);

/* ---------------- settings tabs sliding rail ---------------- */
await page.locator('.nav-item').nth(2).click();
await page.waitForTimeout(600);
const switchRails = await page.evaluate(() => Array.from(document.querySelectorAll('.switch')).map((el) => getComputedStyle(el, '::before').content));
check('toggles carry no rail', switchRails.length > 0 && switchRails.every((content) => content === 'none'), JSON.stringify(switchRails));
const tabRailStart = await railState('.settings-tabs');
check('settings tabs have one shared rail at 0.5x active height', railIsInsideActive(tabRailStart), JSON.stringify(tabRailStart));
await page.getByRole('tab', { name: '下载' }).click();
await page.waitForTimeout(80);
const tabAnim = await page.evaluate(() => {
  const rail = document.querySelector('.settings-tabs .sliding-rail');
  return rail ? rail.getAnimations().map((a) => ({ playState: a.playState, duration: a.effect?.getTiming().duration })) : [];
});
check('settings tab rail animates when switching', tabAnim.length > 0, JSON.stringify(tabAnim));
await page.waitForTimeout(500);
const tabRailEnd = await railState('.settings-tabs');
check(
  'settings tab rail glides to the new active tab',
  railIsInsideActive(tabRailEnd) && Math.abs(tabRailEnd.railTop - tabRailStart.railTop) > 10,
  JSON.stringify({ start: tabRailStart, end: tabRailEnd }),
);
await page.locator('.nav-item').first().click();
await page.waitForTimeout(500);

/* ---------------- clipboard watcher popup ---------------- */
await page.evaluate(() => {
  window.__TIDEVANE_CLIPBOARD__ = 'https://cdn.example.com/releases/e2e-clip.zip';
});
await page.waitForSelector('.clipboard-popup', { timeout: 5000 });
await page.waitForTimeout(400);
const popupText = await page.locator('.clipboard-popup').innerText();
check('clipboard popup shows detected link', popupText.includes('检测到下载链接') && popupText.includes('https://cdn.example.com/releases/e2e-clip.zip'), popupText);
await page.screenshot({ path: resolve(outDir, '13-clipboard-popup.png') });
await page.locator('.clipboard-popup').getByRole('button', { name: '忽略' }).click();
await page.waitForTimeout(300);
check('clipboard popup dismiss works', (await page.locator('.clipboard-popup').count()) === 0);

await page.evaluate(() => {
  window.__TIDEVANE_CLIPBOARD__ = 'https://cdn.example.com/releases/e2e-clip-2.zip';
});
await page.waitForSelector('.clipboard-popup', { timeout: 5000 });
await page.locator('.clipboard-popup').getByRole('button', { name: /立即下载/ }).click();
await page.waitForTimeout(900);
check('clipboard popup download adds task', (await page.locator('.task-card', { hasText: 'e2e-clip-2.zip' }).count()) === 1);
check('clipboard popup closes after download', (await page.locator('.clipboard-popup').count()) === 0);

/* ---------------- completion notification popup ---------------- */
await page.evaluate(() => window.__TIDEVANE_MOCK_COMPLETE__('demo-1'));
await page.waitForSelector('.completion-popup', { timeout: 5000 });
await page.waitForTimeout(400);
const completeText = await page.locator('.completion-popup').innerText();
check('completion popup shows finished task', completeText.includes('下载完成'), completeText);
await page.screenshot({ path: resolve(outDir, '14-completion-popup.png') });
await page.locator('.completion-popup').getByRole('button', { name: /打开文件夹/ }).click();
await page.waitForTimeout(300);
check('completion popup opens folder and closes', (await page.locator('.completion-popup').count()) === 0);

/* ---------------- blank-area context menu ---------------- */
await page.waitForTimeout(300);
const contentBox = await page.locator('.content-scroll').boundingBox();
if (!contentBox) throw new Error('content-scroll not found');
const blankX = contentBox.x + 46;
const blankY = contentBox.y + contentBox.height - 46;
await page.mouse.click(blankX, blankY, { button: 'right' });
await page.waitForSelector('.ctx-menu', { timeout: 2000 });
await page.waitForTimeout(220);
const ctxText = await page.locator('.ctx-menu').innerText();
check(
  'blank-area right click opens browser-style menu',
  ctxText.includes('粘贴并下载') && ctxText.includes('刷新任务列表') && ctxText.includes('打开下载文件夹') && ctxText.includes('紧凑模式') && ctxText.includes('回到顶部'),
  ctxText,
);
const ctxBox = await page.locator('.ctx-menu').boundingBox();
check(
  'context menu stays inside the viewport',
  Boolean(ctxBox && ctxBox.x >= 0 && ctxBox.y >= 0 && ctxBox.x + ctxBox.width <= 1281 && ctxBox.y + ctxBox.height <= 841),
  JSON.stringify(ctxBox),
);
const ctxItemsNoRail = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.ctx-menu button')).every((el) => getComputedStyle(el, '::before').content === 'none'),
);
check('context menu buttons carry no vertical rail', ctxItemsNoRail);
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(80);
const activeCtx = await page.locator('.ctx-item.is-active').count();
check('context menu supports keyboard navigation', activeCtx === 1, `active=${activeCtx}`);
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
check('Escape closes the context menu', (await page.locator('.ctx-menu').count()) === 0);

await page.mouse.click(blankX, blankY, { button: 'right' });
await page.waitForSelector('.ctx-menu');
const compactBefore = await page.evaluate(() => document.documentElement.dataset.compact);
await page.locator('.ctx-item', { hasText: '紧凑模式' }).click();
await page.waitForTimeout(220);
const compactAfter = await page.evaluate(() => document.documentElement.dataset.compact);
check('context menu toggles compact mode', compactBefore !== compactAfter, `${compactBefore} -> ${compactAfter}`);
check('context menu closes after choosing an item', (await page.locator('.ctx-menu').count()) === 0);
await page.mouse.click(blankX, blankY, { button: 'right' });
await page.waitForSelector('.ctx-menu');
await page.locator('.ctx-item', { hasText: '紧凑模式' }).click();
await page.waitForTimeout(180);

await page.locator('.url-input').click({ button: 'right' });
await page.waitForTimeout(180);
check('right click inside the URL input is not hijacked', (await page.locator('.ctx-menu').count()) === 0);

await page.locator('.nav-item').nth(1).click();
await page.waitForTimeout(500);
const completedBox = await page.locator('.content-scroll').boundingBox();
if (!completedBox) throw new Error('content-scroll not found on completed page');
await page.mouse.click(completedBox.x + 46, completedBox.y + completedBox.height - 46, { button: 'right' });
await page.waitForSelector('.ctx-menu');
await page.locator('.ctx-item', { hasText: '新建下载' }).click();
await page.waitForTimeout(350);
const focusedClass = await page.evaluate(() => document.activeElement?.className ?? '');
check(
  'context menu new-download focuses the URL input',
  (await page.locator('.downloads-page h1').innerText()) === '下载中' && focusedClass.includes('url-input'),
  focusedClass,
);
check('context menu closes after new-download', (await page.locator('.ctx-menu').count()) === 0);

console.log(JSON.stringify({ errors, checks }, null, 2));
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed, ${errors.length} console errors.`);
await browser.close();
process.exit(failed.length || errors.length ? 1 : 0);