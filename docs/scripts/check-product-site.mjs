// Serve the published layout at its real subpath, offline. Block analytics and fonts.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { loadPlaywright, repoRoot } from "./mock-api.mjs";

const root = "https://site.test/AnchorDesk/";
const out = process.env.ANCHORDESK_CAPTURE_OUT;
if (out) await mkdir(out, { recursive: true });
const engine = process.env.PLAYWRIGHT_BROWSER || "chromium";
const browser = await loadPlaywright()[engine].launch({ channel: process.env.PLAYWRIGHT_CHANNEL });

async function check(width, javaScriptEnabled = true) {
  const phone = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: 860 }, isMobile: phone && engine !== "firefox", hasTouch: phone,
    javaScriptEnabled, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = request.url();
    if (request.method() !== "GET" || url.includes("/api/")) errors.push(url);
    if (!request.isNavigationRequest() && request.frame().parentFrame() && !url.startsWith(root + "assets/ticket.")
      && ![root + "assets/jess.svg", root + "assets/priya.svg"].includes(url)) errors.push(url);
    if (!url.startsWith(root)) return route.abort();
    const file = url.slice(root.length) || "index.html";
    return route.fulfill({ path: path.join(repoRoot, "docs", file) });
  });
  await page.goto(root);
  const fits = async scope => {
    const overflow = await scope.locator("html").evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 1, width + "px viewport overflows by " + overflow + "px");
  };
  const capture = async name => {
    if (out) await page.screenshot({ path: path.join(out, "product-" + width + "-" + name + ".jpg"), quality: 85 });
  };
  await fits(page);
  if (javaScriptEnabled) {
    const ticket = page.frameLocator("iframe");
    const button = name => ticket.getByRole("button", { name, exact: true });
    const title = button("Edit title");
    const latest = ticket.locator("li").first();
    const status = ticket.locator('[data-field="Status"]');
    await title.waitFor();
    assert.equal(await ticket.locator("html").evaluate(() => window.origin), "null", "demo needs an opaque origin");
    await fits(ticket);
    await capture("home");
    await page.locator("#try").click();
    const draft = ticket.getByLabel("Internal note");
    await draft.fill("Confirmed <test> on WAN1");
    await ticket.locator('[aria-controls="time"]').click();
    await button("30m").click();
    assert.equal(await ticket.locator("#total").innerText(), "35m");
    await ticket.getByLabel("Work note").fill("Checked the link");
    await button("Log 30m").click();
    assert.equal(await ticket.locator("#total").innerText(), "1h 5m");
    assert.match(await latest.innerText(), /Checked the link/);
    await ticket.locator('[aria-controls="files"]').click();
    await ticket.locator("summary").click();
    await ticket.locator("pre").waitFor();
    await button("Add note").click();
    assert.equal(await draft.inputValue(), "Confirmed <test> on WAN1");
    await draft.press("Control+Enter");
    assert.match(await latest.innerText(), /Confirmed <test> on WAN1/);
    await ticket.locator("#filter").selectOption("email");
    assert.equal(await ticket.locator("li:visible").count(), 1);
    const original = await title.locator("span").textContent();
    const input = ticket.getByLabel("Ticket title");
    await title.click();
    await input.fill("Cancel me");
    await input.press("Escape");
    assert.equal(await title.locator("span").textContent(), original);
    await title.click();
    await input.fill("VPN stable");
    await input.press("Enter");
    assert.equal(await title.locator("span").textContent(), "VPN stable");
    const narrow = await button("Details").isVisible();
    if (narrow) await button("Details").click();
    assert.equal(await status.evaluate(el => getComputedStyle(el.parentElement).textDecorationLine), "none");
    const owner = ticket.locator("#assign");
    await owner.locator("img").evaluate(img => img.decode());
    await owner.click();
    await ticket.getByRole("button", { name: /Priya Shah/ }).click();
    assert.match(await owner.innerText(), /Priya Shah/);
    await owner.locator("img").evaluate(img => img.decode());
    await status.selectOption("Resolved");
    await ticket.getByLabel("Verify failover").check();
    if (narrow) await button("Done").click();
    assert.match(await latest.innerText(), /Verify failover/);
    await fits(ticket);
    await button("Reset demo").click();
    await ticket.getByText(original, { exact: true }).waitFor();
    assert.equal(await ticket.locator("li").count(), 3);
    assert.equal(await status.inputValue(), "In Progress");
    assert.match(await owner.textContent(), /Jess Spillers/);
    assert.equal(await ticket.locator("#total").textContent(), "35m");
    assert.equal(await ticket.getByLabel("Verify failover").isChecked(), false);
    await page.locator("#views").scrollIntoViewIfNeeded();
    await page.locator("figure:visible img").evaluate(img => img.decode());
    await capture("tour");
    if (width <= 740) {
      await page.getByLabel("Next screen").click();
      assert.equal(await page.locator(".chooser select").inputValue(), "1");
      await page.getByLabel("Previous screen").click();
      assert.equal(await page.locator(".chooser select").inputValue(), "0");
    }
    for (const size of ["desktop", "mobile"]) {
      await page.locator('button[data-size="' + size + '"]').click();
      const steps = page.locator(".steps button");
      for (let i = 0; i < await steps.count(); i++) {
        if (width > 740) await steps.nth(i).click();
        else await page.locator(".chooser select").selectOption(String(i));
        const figure = page.locator("figure:visible");
        assert.equal(await figure.getAttribute("id"), await steps.nth(i).getAttribute("aria-controls"));
        const shot = figure.locator("img");
        await shot.scrollIntoViewIfNeeded();
        const src = await shot.evaluate(async img => { await img.decode(); return img.currentSrc; });
        assert.equal(src.includes("-mobile-"), size === "mobile");
        await fits(page);
        if (i === 1) {
          await shot.click();
          await page.locator("dialog[open]").waitFor();
          assert.equal(await page.locator("dialog img").getAttribute("src"), src);
          await page.keyboard.press("Escape");
          await page.locator("dialog[open]").waitFor({ state: "hidden" });
          assert.ok(await figure.locator("a").evaluate(el => el === document.activeElement));
        }
      }
    }
    for (const link of await page.locator(".integrations [data-lightbox], .portal-shots a").all()) {
      await link.click();
      await page.locator("dialog[open] img").evaluate(img => img.decode());
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
    }
    await page.locator("#pricing summary").nth(1).click();
    await page.locator("#pricing a[href^='mailto']").first().waitFor();
    await page.locator('a[href="documentation.html#portal"]').click();
    await page.locator("#portal").waitFor();
    await fits(page);
  } else {
    assert.equal(await page.locator("figure:visible").count(), 5);
    assert.equal(await page.locator("iframe:visible").count(), 0);
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width + "px " + (javaScriptEnabled ? "interactive preview and tour" : "static fallback") + " passed");
}

try {
  for (const width of [1440, 1024, 717, 360, 344]) await check(width);
  await check(360, false);
} finally {
  await browser.close();
}
