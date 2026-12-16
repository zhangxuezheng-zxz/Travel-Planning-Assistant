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
      let showAdjustment = true;
      await context.addInitScript(
        (value) =>
          globalThis.sessionStorage.setItem('travel:integration-session', JSON.stringify(value)),
        session,
      );
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/')) {
          const response = await route
            .fetch({
              url: base + url.pathname + url.search,
              maxRetries: route.request().method() === 'GET' ? 2 : 0,
            })
            .catch((error) => {
              throw new Error(String(error.message).split('Call log:')[0]);
            });
          if (url.pathname.endsWith('/logistics') && showStayGuide) {
            const data = await response.json();
            await route.fulfill({
              response,
              json: { ...data, days: data.days.map((day) => ({ ...day, origin: null })) },
            });
            return;
          }
          // 仅在隔离的浏览器验收中模拟高耗时提示，后端排程仍走真实 HTTP 与测试库。
          if (url.pathname.endsWith('/logistics') && showAdjustment) {
            const data = await response.json();
            await route.fulfill({
              response,
              json: {
                ...data,
                days: data.days.map((day, index) =>
                  index
                    ? day
                    : {
                        ...day,
                        totalTravelMinutes: 180,
                        travelComplete: true,
                        conflicts: ['高德实际交通：到首站需120分钟，当前时间预留不足。'],
                        legs: [
                          {
                            fromName: '测试酒店',
                            toName: '首站',
                            durationMinutes: 120,
                            availableMinutes: 0,
                            shortfallMinutes: 120,
                            kind: 'departure',
                          },
                        ],
                      },
                ),
              },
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
      page.setDefaultTimeout(6500);
      page.on('pageerror', (error) => errors.push(error.message));
      const origin = process.env.TRANSPORT_WEB_ORIGIN || 'http://localhost:5173';
      await page.goto(origin + '/trips/' + trip.id);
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
      await page.locator('.voyage-hotel').waitFor();
      const guideBox = await page.locator('.voyage-hotel').boundingBox();
      const datesBox = await page.locator('.trip-map-dates').boundingBox();
      assert.ok(guideBox.y >= datesBox.y + datesBox.height, '酒店引导不能被日期栏遮挡');
      await page.screenshot({
        path: resolve(screenshots, 'hotel-guide-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page.locator('.voyage-hotel button').first().click();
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
      await page.getByRole('button', { name: '查看列表', exact: true }).click();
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
      await page.locator('.voyage-overview button').first().click();
      const adjustment = page.getByRole('region', { name: '第 1 天调整建议' });
      await adjustment.scrollIntoViewIfNeeded();
      await adjustment.getByText(/到首站需120分钟，当前时间预留不足/).waitFor();
      await page.screenshot({
        path: resolve(screenshots, 'adjustment-help-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page.locator('.day-options > summary').first().click();
      const options = page.locator('.day-options').first();
      await options.getByRole('button', { name: '更换酒店', exact: true }).click();
      await page.getByRole('heading', { name: '编辑住宿', exact: true }).waitFor();
      assert.ok(await page.getByLabel('酒店或住宿名称', { exact: true }).inputValue());
      await page.getByText(/^当天参考点：/).waitFor();
      await page.getByRole('button', { name: '收起行程工具', exact: true }).click();
      await options.getByRole('button', { name: '调整景点选择', exact: true }).click();
      const picker = page.getByRole('dialog', { name: '调整景点与排程' });
      await picker.waitFor();
      const chosenCount = await picker.getByRole('checkbox', { checked: true }).count();
      assert.equal(chosenCount, trip.planningInput.selectedPlaceIds.length);
      await picker.getByRole('checkbox', { checked: true }).first().uncheck();
      await picker.getByRole('button', { name: '取消', exact: true }).click();
      assert.equal(
        (await request('/trips/' + trip.id, undefined, session.accessToken, 'GET')).body.revision,
        trip.revision,
      );
      await options.getByRole('button', { name: '调整景点选择', exact: true }).click();
      assert.equal(await picker.getByRole('checkbox', { checked: true }).count(), chosenCount);
      await picker.getByRole('checkbox', { checked: true }).first().uncheck();
      await page.screenshot({
        path: resolve(screenshots, 'scenic-adjustment-' + viewport.width + '.png'),
        fullPage: true,
      });
      showAdjustment = false;
      // 选择变化后提前核实；准备期间不保存，确认只提交已核实快照。
      const submit = picker.getByRole('button', { name: '确认选择并重新规划', exact: true });
      try {
        await submit.waitFor({ timeout: 15000 });
      } catch (error) {
        console.log('核实界面状态：' + (await picker.innerText()));
        await page.screenshot({
          path: resolve(screenshots, 'verification-failure-' + viewport.width + '.png'),
          fullPage: true,
        });
        throw error;
      }
      await page.waitForFunction(
        () =>
          !globalThis.document.querySelector('.trip-adjust-dialog .workspace-primary')?.disabled,
      );
      assert.equal(
        (await request('/trips/' + trip.id, undefined, session.accessToken, 'GET')).body.revision,
        trip.revision,
      );
      assert.equal(await page.getByRole('dialog', { name: '预排已生成，交通待核实' }).count(), 0);
      const finalStarted = Date.now();
      await submit.click();
      await picker.waitFor({ state: 'detached', timeout: 3000 });
      trip = (await request('/trips/' + trip.id, undefined, session.accessToken, 'GET')).body;
      const finalElapsed = Date.now() - finalStarted;
      assert.ok(finalElapsed < 3000, '已核实方案确认后需在3秒内保存并更新界面');
      assert.equal(trip.planningInput.selectedPlaceIds.length, chosenCount - 1);
      console.log('最终已核实排程保存及页面更新：' + viewport.width + 'px，' + finalElapsed + 'ms');
      if (await page.locator('.voyage-overview button').count())
        await page.locator('.voyage-overview button').first().click();
      const hotelReturn = page.locator('.day-home').first();
      await hotelReturn.scrollIntoViewIfNeeded();
      await hotelReturn
        .locator('strong')
        .filter({ hasText: /返店|返回酒店/ })
        .waitFor();
      const navigation = hotelReturn.getByRole('link', { name: /^高德导航至/ });
      assert.match(await navigation.getAttribute('href'), /uri\.amap\.com/);
      await page.screenshot({
        path: resolve(screenshots, 'hotel-return-' + viewport.width + '.png'),
        fullPage: true,
      });
      await page.getByRole('button', { name: '查看地图', exact: true }).click();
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
      if (viewport.width === 390) {
        showAdjustment = true;
        await page.reload();
        await page.getByRole('button', { name: '查看列表', exact: true }).click();
        await page.locator('.voyage-overview button').first().click();
        const apply = page.getByRole('button', { name: '应用以上时间' });
        await apply.waitFor();
        showAdjustment = false;
        const saved = page.waitForResponse(
          (r) => r.url().endsWith('/schedule') && r.request().method() === 'PUT',
        );
        await apply.click();
        assert.ok((await saved).ok(), '单日排程保存失败');
        await apply.waitFor({ state: 'detached' });
        const updated = (await request('/trips/' + trip.id, undefined, session.accessToken, 'GET'))
          .body;
        assert.equal(updated.days[0].items[0].startTime, '10:00');
        assert.deepEqual(updated.days.slice(1), trip.days.slice(1));
        trip = updated;
        await page.reload();
        await page.getByRole('button', { name: '查看列表', exact: true }).click();
        await page.locator('.voyage-overview button').first().click();
        await page.locator('.day-options > summary').first().click();
        assert.equal(await page.getByLabel('第 1 天首站游览时间').inputValue(), '10:00');
        console.log('单日调整及刷新回读通过');
        await page.getByRole('button', { name: '返回我的行程' }).click();
        await page.waitForFunction(
          () => globalThis.document.querySelector('img.journey-thumb')?.naturalWidth > 0,
        );
        const nav = page.locator('.bottom-nav');
        for (const name of ['足迹', '我的', '旅行助手']) {
          const button = nav.getByRole('button', { name, exact: true });
          await button.click();
          await nav.locator('[aria-current="page"]').filter({ hasText: name }).waitFor();
        }
        const handle = page.locator('.assistant-handle');
        await handle.waitFor();
        const box = await handle.boundingBox();
        await page.mouse.move(box.x + 30, box.y + 12);
        await page.mouse.down();
        await page.mouse.move(box.x + 30, box.y - 170, { steps: 8 });
        await page.mouse.up();
        await page.getByRole('button', { name: '收起旅行助手' }).click();
        await page.getByRole('button', { name: '展开旅行助手' }).waitFor();
        console.log('实景封面、主导航与助手拖拽通过');
      }
      assert.deepEqual(errors, []);
      // 重新规划会主动取消旧路线请求；关闭时忽略这些已取消请求的路由回调。
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
      console.log(
        '浏览器验收通过：' + viewport.width + 'px，新增、编辑、完成提醒、删除与横向布局。',
      );
    }
    return trip;
  } finally {
    for (const context of browser.contexts())
      await context.unrouteAll({ behavior: 'ignoreErrors' });
    await browser.close();
  }
}
module.exports = { transportUiSmoke };
