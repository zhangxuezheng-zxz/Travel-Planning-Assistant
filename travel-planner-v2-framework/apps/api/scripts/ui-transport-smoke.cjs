const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { resolve } = require('node:path');

/** 可选浏览器验收：使用临时测试账号和专用后端，绝不借用用户浏览器会话。 */
async function transportUiSmoke({ base, session, trip, request }) {
  const { chromium } = require(process.env.TRANSPORT_PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.TRANSPORT_CHROME_PATH
      ? { executablePath: process.env.TRANSPORT_CHROME_PATH }
      : {}),
  });
  const screenshots = resolve(
    process.env.TRANSPORT_SMOKE_OUTPUT || '../../../output/transport-smoke',
  );
  mkdirSync(screenshots, { recursive: true });
  const profile = await request(
    '/users/me',
    { onboardingCompleted: true },
    session.accessToken,
    'PATCH',
  );
  assert.equal(profile.status, 200);
  session = { ...session, user: profile.body };
  try {
    for (const viewport of [
      { width: 1440, height: 960 },
      { width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const previewStatuses = [];
      let showStayGuide = true;
      await context.addInitScript(
        (value) =>
          globalThis.sessionStorage.setItem('travel:integration-session', JSON.stringify(value)),
        session,
      );
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/')) {
          const response = await route.fetch({ url: base + url.pathname + url.search });
          if (url.pathname.endsWith('/logistics') && showStayGuide) {
            const data = await response.json();
            await route.fulfill({
              response,
              json: { ...data, days: data.days.map((day) => ({ ...day, origin: null })) },
            });
            return;
          }
          if (url.pathname === '/api/routes/preview') previewStatuses.push(response.status());
          await route.fulfill({ response });
        } else if (url.hostname === 'localhost') await route.continue();
        else await route.abort(); // 地图外部服务不影响表单与排程验收
      });
      const page = await context.newPage(),
        errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('http://localhost:5173/trips/' + trip.id);
      try {
        await page
          .getByRole('button', { name: '展开行程工具', exact: true })
          .waitFor({ timeout: 10000 });
      } catch (error) {
        await page.screenshot({
          path: resolve(screenshots, 'startup-failure-' + viewport.width + '.png'),
          fullPage: true,
        });
        console.log('Browser startup: ' + (await page.locator('body').innerText()).slice(0, 1600));
        console.log('Browser errors: ' + JSON.stringify(errors));
        throw error;
      }
      await page.getByRole('region', { name: '酒店设置引导' }).waitFor();
      const guideBox = await page.getByRole('region', { name: '酒店设置引导' }).boundingBox();
      const datesBox = await page.locator('.trip-map-dates').boundingBox();
      assert.ok(guideBox.y >= datesBox.y + datesBox.height, '酒店引导不能被日期栏遮挡');
      await page.screenshot({
        path: resolve(screenshots, 'hotel-guide-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page.getByRole('button', { name: '设置出发酒店 →', exact: true }).click();
      await page.getByRole('heading', { name: '住宿信息', exact: true }).waitFor();
      await page.getByRole('list', { name: '设置酒店的步骤' }).waitFor();
      const checkIn = page.getByLabel('入住日期', { exact: true });
      const checkOut = page.getByLabel('退房日期', { exact: true });
      assert.equal(await checkIn.inputValue(), trip.planningInput.startDate);
      assert.equal(await checkOut.inputValue(), trip.planningInput.endDate);
      const inBox = await checkIn.boundingBox(),
        outBox = await checkOut.boundingBox();
      assert.ok(
        inBox.width >= 170 && outBox.width >= 170,
        '日期输入应留够完整日期及日历图标的宽度',
      );
      assert.ok(outBox.y >= inBox.y + inBox.height, '窄面板中入住和退房日期应分行显示');
      await checkOut.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(screenshots, 'hotel-dates-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page.getByRole('button', { name: '按酒店更新行程 →', exact: true }).waitFor();
      showStayGuide = false;
      await page.reload();
      await page.getByRole('button', { name: '展开行程', exact: true }).click();
      await page.locator('.trip-logistics-bar > summary').click();
      await page.getByRole('button', { name: '按酒店与交通重新规划', exact: true }).click();
      const scrollArea = page.locator('.trip-agenda-days');
      const agendaHeight = await page
        .locator('.trip-detail-agenda')
        .evaluate((element) => element.clientHeight);
      assert.ok(
        (await scrollArea.evaluate((element) => element.clientHeight)) > agendaHeight * 0.65,
        '确认区域不能挤占行程滚动区',
      );
      await page.screenshot({
        path: resolve(screenshots, 'agenda-expanded-' + viewport.width + '.png'),
        fullPage: true,
      });
      await scrollArea.hover();
      await page.mouse.wheel(0, 700);
      await page.waitForFunction(
        () => globalThis.document.querySelector('.trip-agenda-days').scrollTop > 100,
      );
      await page.screenshot({
        path: resolve(screenshots, 'agenda-scrolled-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page
        .locator('.trip-logistics-bar')
        .getByRole('button', { name: '取消', exact: true })
        .click();
      await page.getByRole('button', { name: '收起行程', exact: true }).click();
      await page.getByRole('button', { name: '展开行程工具', exact: true }).click();
      await page.getByRole('button', { name: '交通', exact: true }).click();
      await page.getByRole('heading', { name: '车票与航班', exact: true }).waitFor();
      await page.getByRole('button', { name: '＋ 添加交通票', exact: true }).click();
      await page.getByLabel('车次／航班号', { exact: true }).fill('UI2026');
      await page.getByLabel('出发站／机场', { exact: true }).fill('界面测试出发站');
      await page.getByLabel('到达站／机场', { exact: true }).fill('界面测试到达站');
      await page.getByRole('button', { name: '保存交通票', exact: true }).click();
      await page.locator('.trip-ticket').filter({ hasText: 'UI2026' }).waitFor();
      const card = page.locator('.trip-ticket').filter({ hasText: 'UI2026' });
      await card.getByRole('button', { name: '编辑', exact: true }).click();
      await page.getByLabel('车次／航班号', { exact: true }).fill('UI2026-EDIT');
      await page.getByRole('button', { name: '保存交通票', exact: true }).click();
      await page.locator('.trip-ticket').filter({ hasText: 'UI2026-EDIT' }).waitFor();
      await page.locator('.trip-tools-panel').evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.screenshot({
        path: resolve(screenshots, 'transport-' + viewport.width + '.png'),
        fullPage: true,
      });
      const overflow = await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth + 1,
      );
      assert.equal(overflow, false, '页面不能横向溢出');
      assert.ok(previewStatuses.length > 0, '应查询酒店到首站的路线');
      assert.ok(
        previewStatuses.every((status) => status === 200),
        '酒店路线坐标应通过真实接口校验',
      );
      const edited = page.locator('.trip-ticket').filter({ hasText: 'UI2026-EDIT' });
      await edited.getByRole('button', { name: '完成提醒', exact: true }).click();
      await edited.getByText('接驳预留 60 分钟 · 提醒已完成', { exact: true }).waitFor();
      await edited.getByRole('button', { name: '删除', exact: true }).click();
      await edited.getByRole('button', { name: '确认删除', exact: true }).click();
      await edited.waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      await context.unrouteAll({ behavior: 'wait' });
      await context.close();
      console.log(
        '浏览器验收通过：' + viewport.width + 'px，新增、编辑、完成提醒、删除与横向布局。',
      );
    }
  } finally {
    await browser.close();
  }
}
module.exports = { transportUiSmoke };
