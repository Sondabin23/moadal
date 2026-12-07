import assert from "node:assert/strict";

export async function runBrowserQa({ chromium, origin, password, owner, admin, outsider, team, day, month, mutation, check }) {
  let browser;
  await check("UI-00", async () => {
    browser = await chromium.launch({ channel: process.env.MOADAL_QA_BROWSER || "chrome" });
  });
  if (!browser) return;

  try {
    for (const [kind, viewport] of [["PC", { width: 1366, height: 850 }], ["MOBILE", { width: 390, height: 844 }]]) {
      const touch = kind === "MOBILE";
      const context = await browser.newContext({ viewport, timezoneId: "Asia/Seoul", isMobile: touch, hasTouch: touch });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(9000);
        const go = (label) => page.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first().click();
        const cell = page.locator(`[data-calendar-day="${day}"]`);
        const firstBar = () => page.locator(".calendar-week-bar").filter({ hasText: "QA 여러 날" }).first();
        await check(`UI-${kind}-01`, async () => {
          await page.goto(origin, { waitUntil: "domcontentloaded" });
          await page.getByPlaceholder("이메일 또는 아이디를 입력하세요").fill(owner.username);
          await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
          await page.locator('form button[type="submit"]').click();
          await go("캘린더");
          await cell.locator(".day-event").nth(7).waitFor({ state: "attached" });
          await firstBar().waitFor();
          const list = cell.locator(".day-events");
          assert.equal(await list.locator(".day-event").count(), 8);
          assert.equal(await list.locator("small").count(), 0);
          const metrics = await list.evaluate(el => {
            const height = el.closest(".day-cell").offsetHeight;
            const comparable = Array.from(el.closest(".calendar-week").querySelectorAll(".day-cell")).every(cell => cell.offsetHeight === height);
            el.scrollTop = el.scrollHeight;
            const itemHeights = [...el.children].map(event => event.getBoundingClientRect().height);
            return { height, comparable, scrollTop: el.scrollTop, listHeight: el.clientHeight, scrollHeight: el.scrollHeight, itemHeights };
          });
          const thumbnail = cell.locator(".calendar-day-photos img");
          await thumbnail.waitFor();
          await page.waitForFunction(selector => document.querySelector(selector)?.naturalWidth > 0,
            `[data-calendar-day="${day}"] .calendar-day-photos img`);
          const [photoBox, listBox, barBox] = await Promise.all([thumbnail.boundingBox(), list.boundingBox(), firstBar().boundingBox()]);
          assert.ok(photoBox.x >= listBox.x + listBox.width && photoBox.y >= barBox.y + barBox.height);
          assert.ok(metrics.comparable && metrics.scrollTop > 0, JSON.stringify(metrics));
          return `8 entries, ${metrics.height}px cell, scroll ${metrics.scrollTop}px, photo separated`;
        });
        await check(`UI-${kind}-02`, async () => {
          await cell.locator(".day-number").click();
          const dialog = page.getByRole("dialog").last();
          await dialog.getByRole("button", { name: "일정 추가" }).waitFor();
          await dialog.getByRole("button", { name: "사진 추가" }).waitFor();
          assert.equal(await dialog.locator(".day-list-item").count(), 9);
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          await firstBar().click();
          await page.getByRole("dialog").last().getByText("QA 여러 날", { exact: true }).waitFor();
        });
        await check(`UI-${kind}-03`, async () => {
          await page.reload();
          await go("앨범");
          await page.locator(".photo-tile").first().click();
          const input = page.locator(".comment-composer input");
          await input.waitFor();
          const rect = await input.boundingBox();
          assert.ok(rect.y >= 0 && rect.y + rect.height <= viewport.height,
            `comment input bottom ${Math.round(rect.y + rect.height)}px exceeds viewport ${viewport.height}px`);
        });
        if (!touch) {
          await check("UI-PC-04", async () => {
            await page.reload();
            await go("캘린더");
            await firstBar().waitFor();
            const before = (await cell.boundingBox()).height;
            const title = "QA 겹치는 여러 날 일정";
            let created;
            try {
              await cell.locator(".day-number").click();
              await page.getByRole("button", { name: "일정 추가" }).click();
              const form = page.getByRole("dialog", { name: "새 일정 만들기" });
              await form.getByPlaceholder("어떤 일정인가요?").fill(title);
              await form.getByLabel("종일 일정").setChecked(true);
              await form.getByLabel("종료 날짜").fill(month + "-13");
              const saved = page.waitForResponse(response =>
                response.url().endsWith(`/teams/${team.id}/events`) && response.request().method() === "POST");
              await form.getByRole("button", { name: "일정 등록" }).click();
              const result = await saved;
              assert.equal(result.status(), 201, await result.text());
              created = (await result.json()).event;
              await form.waitFor({ state: "hidden" });
              if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
              await page.getByRole("button", { name: `${title}, 여러 날 일정 상세 보기` }).first().waitFor();
              const after = (await cell.boundingBox()).height;
              assert.equal(after, before, `Adding an overlapping multi-day event changed the calendar cell height from ${before}px to ${after}px.`);
            } finally {
              if (created) await mutation(`/teams/${team.id}/events/${created.id}`, owner, "DELETE");
            }
          });
        }
      } finally {
        await context.close();
      }
    }
    await check("UI-AUTH-01", async () => {
      const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
      try {
        await page.goto(origin);
        await page.getByPlaceholder("이메일 또는 아이디를 입력하세요").fill(outsider.username);
        await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
        await page.locator('form button[type="submit"]').click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button", { name: "확인", exact: true }).waitFor({ timeout: 12000 });
        await dialog.getByRole("button", { name: "확인", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
      } finally {
        await page.close();
      }
    });
    await check("UI-ADMIN-01", async () => {
      await mutation("/announcements", admin, "POST", { title: "더보기 점검 공지", content: "QA" }, 201);
      const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
      try {
        await page.goto(origin);
        await page.getByPlaceholder("이메일 또는 아이디를 입력하세요").fill(admin.username);
        await page.getByPlaceholder("비밀번호를 입력하세요").fill(password);
        await page.locator('form button[type="submit"]').click();
        const actionMore = page.getByRole("button", { name: /관리 작업 .+ 더 보기/ });
        await actionMore.waitFor({ timeout: 12000 });
        assert.equal(await page.locator(".admin-action-row").count(), 5);
        await actionMore.click();
        assert.ok(await page.locator(".admin-action-row").count() > 5);
        await page.getByRole("button", { name: "관리 작업 접기" }).click();
        assert.equal(await page.locator(".admin-action-row").count(), 5);
      } finally {
        await page.close();
      }
    });
  } finally {
    await browser.close();
  }
}
