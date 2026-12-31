// Exercise the actual editor and keyboard path across multiple ticket tools.
// All HTTP writes are served in memory, including deliberate failure responses.
import assert from "node:assert/strict";
import { baseUrl, freezeAnimations, installApiMock, loadPlaywright, waitForServer } from "./mock-api.mjs";

const { chromium } = loadPlaywright();
await waitForServer();
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL });
try {
  for (const width of [1280, 344]) {
    const mobile = width < 600;
    const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: mobile, hasTouch: mobile });
    page.setDefaultTimeout(30000);
    const errors = [];
    const notes = [];
    let failTitle = true;
    const assignments = [];
    let failTime = true;
    let attached = false;
    const file = { id: 675, filename: "handoff.txt", size: 4 };
    page.on("pageerror", (error) => errors.push(error.message));
    await installApiMock(page);
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const fail = () => route.fulfill({ status: 422, json: { error: "Please retry" } });
      if (path === "/api/tickets/101" && req.method() === "PATCH" && "assigneeId" in req.postDataJSON()) {
        assignments.push(req.postDataJSON());
        return route.fulfill({ json: req.postDataJSON() });
      }
      if (path === "/api/tickets/101" && req.method() === "PATCH" && req.postDataJSON().title) {
        // Avoid renaming the shared board fixture for the next viewport.
        if (!failTitle) return route.fulfill({ json: req.postDataJSON() });
        failTitle = false;
        return fail();
      }
      if (path === "/api/tickets/101/notes" || path === "/api/tickets/101/time") {
        if (req.method() === "GET") return route.fulfill({ json: notes });
        const body = req.postDataJSON();
        const time = path.endsWith("/time");
        if (time && failTime) { failTime = false; return fail(); }
        const saved = {
          ...body, id: 1 + notes.length, author: "Technician", createdAt: new Date().toISOString(),
          noteType: time ? "time_entry" : "note", content: time ? body.note : body.content,
        };
        notes.push(saved);
        return route.fulfill({ json: saved });
      }
      if (path === "/api/attachment-upload-policy") {
        return route.fulfill({ json: { partBytes: 1024, maxFileBytes: 2048 } });
      }
      if (path === "/api/tickets/101/attachments") {
        if (req.method() === "POST") attached = true;
        return route.fulfill({ json: attached ? [file] : [] });
      }
      if (path === "/api/attachments/675" && req.method() === "DELETE") {
        attached = false;
        return route.fulfill({ status: 204 });
      }
      return route.fallback();
    });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await freezeAnimations(page);
    await page.getByText("VPN drops every 12 minutes", { exact: false }).first().dispatchEvent("click");
    const button = (name) => page.getByRole("button", { name, exact: true });
    if (mobile) await page.getByRole("tab", { name: "Details", exact: true }).click();
    const assignee = page.getByRole("combobox", { name: /Assignee/ });
    await assignee.locator("img").evaluate(img => img.decode());
    await assignee.click();
    const nextOwner = page.getByRole("option", { name: /Priya Shah/ });
    await nextOwner.locator("img").evaluate(img => img.decode());
    if (mobile) await nextOwner.tap();
    else {
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
    }
    await assignee.getByText("Priya Shah").waitFor();
    assert.deepEqual(assignments, [{ assigneeId: 2, assignee: "Priya Shah" }]);
    await assignee.click();
    await page.getByRole("option", { name: "Unassigned" }).click();
    await assignee.getByText("Unassigned").waitFor();
    assert.deepEqual(assignments.at(-1), { assigneeId: null, assignee: null });
    if (mobile) await page.getByRole("tab", { name: "Activity", exact: true }).click();
    const title = page.getByLabel("Ticket title", { exact: true });
    await button("Edit title").click();
    await title.fill("Discarded");
    await title.press("Escape");
    await button("Edit title").click();
    assert.match(await title.inputValue(), /VPN drops/);
    await title.fill("Tunnel recovery");
    await title.press("Enter");
    await page.getByText(/Couldn’t save the title/).waitFor();
    assert.equal(await title.inputValue(), "Tunnel recovery");
    await title.press("Enter");
    await page.getByText("Tunnel recovery", { exact: true }).first().waitFor();

    await button("Add note").click();
    const editor = page.locator(".ProseMirror");
    await page.waitForFunction(() => document.activeElement?.classList.contains("ProseMirror"));
    await page.keyboard.type("Cable replaced");
    await button("Log time").click();
    await button("30m").click();
    await page.getByLabel("Work note (optional)").fill("Site visit");
    assert.equal(notes.length, 0);
    await button("Log 30m").click();
    await page.getByText(/Please retry/).waitFor();
    assert.equal(await page.getByLabel("Work note (optional)").inputValue(), "Site visit");
    await button("Log 30m").click();
    await page.getByText("Logged 30m", { exact: true }).waitFor();
    assert.equal(notes[0].minutes, 30);
    assert.equal(notes[0].content, "Site visit");

    await button("Files").click();
    await page.getByLabel("Upload files").setInputFiles({ name: file.filename, mimeType: "text/plain", buffer: Buffer.from("test") });
    const link = page.getByRole("link", { name: file.filename });
    assert.equal(await link.getAttribute("href"), "/api/attachments/675/download");
    await button("Delete handoff.txt").click();
    await button("Delete").click();
    await link.waitFor({ state: "hidden" });
    assert.equal(attached, false);
    await page.getByRole("tab", { name: /^Hierarchy/ }).click();
    await page.getByLabel("Link child ticket").waitFor();
    await button("Close ticket").click();
    await page.getByText("Discard unsaved work?").waitFor();
    await button("Cancel").click();
    await button("Add note").click();
    await editor.waitFor();
    assert.equal(await editor.innerText(), "Cable replaced");
    await editor.press("Control+Enter");
    await page.getByText("Internal note", { exact: true }).waitFor();
    assert.equal(notes.length, 2);
    assert.equal(notes[1].visibility, "internal");
    assert.equal(notes[1].content, "Cable replaced");
    await button("Close ticket").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    await page.close();
    console.log(`Passed ticket workflow at ${width}px`);
  }
} finally {
  await browser.close();
}
