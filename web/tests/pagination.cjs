// Optional browser regression suite; requires Node.js, Playwright, and Chromium.
// No test dependencies are loaded by the actual frontend.
const assert = require("node:assert/strict");
const http = require("node:http");
const { readFileSync, mkdirSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

async function main() {
  const files = new Map([
    ["/", ["index.html", "text/html"]],
    ["/styles.css", ["styles.css", "text/css"]],
    ["/app.js", ["app.js", "text/javascript"]],
  ]);
  const album = new Map();
  let nextId = 1n;
  let failList = false;
  let failUpload = false;
  let failDelete = false;
  let lastUpload;
  let frame = null;
  let holdNext = false;
  let onNextRequest = null;
  let onCancelRequest = null;
  let cancelTooLate = false;
  let queuedInterval = null;
  let queuedShuffle = null;
  let remaining = 3;
  let frameOrder = null;
  const currentOrder = () => frameOrder ?? [...album.keys()];
  const frameCommands = [];
  let session = null;
  let account = null;
  let loginCount = 0;
  const server = http.createServer((request, response) => {
    const json = (status, data) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    const authenticated = session !== null && request.headers.cookie === `test-session=${session}`;
    if (request.url === "/api/auth") return json(200, {
      available: true, signedIn: authenticated, setupRequired: !account, usernameRequired: Boolean(account),
    });
    if (request.url.startsWith("/api/auth/") && request.method === "POST") {
      assert.equal(request.headers["x-inkhibit-admin"], "1");
      if (request.url.endsWith("/logout")) {
        session = null;
        return response.writeHead(204, { "Set-Cookie": "test-session=; Path=/; Max-Age=0" }).end();
      }
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const [, username, displayNameOrPassword, password] = body.split("\n");
        if (request.url.endsWith("/setup")) {
          if (account) return response.writeHead(409).end();
          account = { username, displayName: displayNameOrPassword, password };
        } else if (!account || username !== account.username || displayNameOrPassword !== account.password) {
          return response.writeHead(401).end();
        }
        session = String(++loginCount);
        const age = body.startsWith("1\n") ? "; Max-Age=2592000" : "";
        response.writeHead(204, { "Set-Cookie": `test-session=${session}; Path=/; HttpOnly${age}` }).end();
      });
      return;
    }
    if (request.url.startsWith("/api/") && ["POST", "DELETE"].includes(request.method)) {
      if (!authenticated) return response.writeHead(401).end();
      assert.equal(request.headers["x-inkhibit-admin"], "1");
    }
    if (request.url === "/api/frame") {
      return frame ? json(200, frame) : response.writeHead(404).end();
    }
    if (frame && request.method === "GET" && request.url === "/api/frame/order") {
      return json(200, { images: currentOrder(), pending: false });
    }
    if (frame && request.method === "POST" && request.url.startsWith("/api/frame/")) {
      if (request.headers["x-inkhibit-frame"] !== "1") return response.writeHead(403).end();
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const action = request.url.split("/").at(-1);
        if (action === "cancel" && cancelTooLate) {
          Object.assign(frame, { busy: true, phase: "refreshing", canCancel: false });
          return response.writeHead(409).end();
        }
        if (action === "cancel" && !frame.canCancel) return response.writeHead(409).end();
        if (action === "reshuffle" && !frame.canReshuffle) return response.writeHead(409).end();
        if (action === "order") {
          const ids = body.split(",");
          const current = currentOrder();
          if (ids.length !== current.length || new Set(ids).size !== ids.length
              || !ids.every((id) => current.includes(id))) return response.writeHead(409).end();
          frameOrder = ids;
        }
        frameCommands.push([action, body]);
        if (action === "shuffle") {
          if (frame.busy) {
            queuedShuffle = body === "on";
            frame.shufflePending = true;
            frame.canReshuffle = false;
          } else {
            frame.shuffle = body === "on";
            frame.canReshuffle = frame.shuffle && remaining >= 2;
          }
        }
        if (action === "interval") {
          if (frame.busy) {
            queuedInterval = Number(body);
            frame.intervalPending = true;
          } else {
            frame.intervalSeconds = Number(body);
            frame.manualOnly = false;
          }
        }
        if (action === "next") {
          if (holdNext) {
            Object.assign(frame, { busy: true, phase: "preparing", canCancel: false });
            onNextRequest(() => response.writeHead(202).end());
            return;
          } else {
            frame.displayed = "2";
            frame.canPrevious = true;
          }
        }
        if (action === "previous") {
          frame.displayed = "1";
          frame.canPrevious = false;
        }
        if (action === "cancel") {
          onCancelRequest(() => response.writeHead(202).end());
          return;
        }
        response.writeHead(202).end();
      });
      return;
    }
    if (request.url === "/api/album") {
      if (request.method === "GET") {
        if (failList) return response.writeHead(404).end();
        return json(200, { images: [...album.keys()] });
      }
      if (request.method === "POST") {
        const chunks = [];
        request.on("data", (chunk) => chunks.push(chunk));
        request.on("end", () => {
          if (failUpload) return response.writeHead(500).end();
          const id = String(nextId++);
          lastUpload = { type: request.headers["content-type"], body: Buffer.concat(chunks) };
          album.set(id, lastUpload.body);
          json(201, { id });
        });
        return;
      }
    }
    const image = /^\/api\/album\/([1-9][0-9]*)$/.exec(request.url);
    if (image) {
      const id = image[1];
      if (!album.has(id)) return response.writeHead(404).end();
      if (request.method === "DELETE") {
        if (failDelete) return response.writeHead(500).end();
        album.delete(id);
        // The frame drops a removed photo from its order a moment later.
        if (frameOrder) setTimeout(() => { frameOrder = frameOrder.filter((other) => other !== id); }, 1500);
        return response.writeHead(204).end();
      }
      if (request.method === "GET") {
        return response.writeHead(200, { "Content-Type": "image/png" }).end(album.get(id));
      }
    }
    const file = files.get(request.url);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": file[1] });
    response.end(readFileSync(path.join(__dirname, "..", file[0])));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;

  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.INKHIBIT_CHROMIUM,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const methods = [];
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    async function openView(name, id) {
      const link = nav.getByRole("link", { name, exact: true });
      await link.click();
      assert.equal(await link.getAttribute("aria-current"), "page");
      assert.equal(await page.locator(".app-view:visible").count(), 1);
      assert.equal(await page.locator(".app-view:visible").getAttribute("id"), id);
      assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1");
    }
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => methods.push(request.method()));
    async function refresh() {
      await page.locator("#refresh-album").click();
      await page.waitForFunction(() => !document.querySelector("#refresh-album").disabled);
    }
    async function signIn({ remember = false } = {}) {
      await page.locator("#sign-in").click();
      await page.locator("#login-username").fill("frame-owner");
      await page.locator("#login-password").fill("test-password!");
      if (remember) await page.locator("#remember-me").check();
      await page.locator("#login-submit").click();
      await page.locator("#logout").waitFor();
    }
    async function signOut() {
      await page.locator("#logout").click();
      await page.locator("#sign-in").waitFor();
    }
    failList = true;
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.getByText("Frame controls are unavailable on this server.").waitFor();
    assert.equal(await page.locator("#frame").isVisible(), true);
    assert.equal(await page.locator("#login-screen").isVisible(), false);
    assert.equal(await page.locator("#frame-next").isVisible(), false);
    assert.equal(await nav.getByRole("link", { name: "Add photo" }).count(), 0);
    await openView("Gallery", "gallery");
    await page.locator("#gallery-feedback.error").waitFor();
    assert.match(await page.locator("#gallery-feedback").innerText(), /--album-root/);
    assert.equal(await page.locator("#collection-list-empty").isVisible(), false);
    failList = false;
    await refresh();
    assert.equal(await page.locator("#collection-pagination").isVisible(), false);

    // Serve tiny PNGs so the large-album cases can exercise real image loads.
    const tinyPng = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 60;
      canvas.height = 40;
      const context = canvas.getContext("2d");
      context.fillStyle = "#52745a";
      context.fillRect(0, 0, 60, 40);
      return canvas.toDataURL().split(",")[1];
    }), "base64");
    async function seed(count) {
      album.clear();
      for (let id = 1; id <= count; id++) album.set(String(id), tinyPng);
      nextId = BigInt(count) + 1n;
      await page.evaluate(() => {
        pauseSlideshow();
        selectedArtworkId = null;
        collectionPage = 1;
      });
      await refresh();
    }

    async function assertPage(current, total, artworks, visible) {
      assert.equal(
        await page.locator("#pagination-summary").innerText(),
        `Page ${current} of ${total} · ${artworks} artwork${artworks === 1 ? "" : "s"}`
      );
      assert.equal(await page.locator(".collection-item").count(), visible);
      assert.equal(await page.locator("#page-jump").inputValue(), String(current));
      assert.equal(await page.locator("#page-jump").getAttribute("max"), String(total));
      assert.equal(await page.locator("#page-first").isDisabled(), current === 1);
      assert.equal(await page.locator("#page-previous").isDisabled(), current === 1);
      assert.equal(await page.locator("#page-next").isDisabled(), current === total);
      assert.equal(await page.locator("#page-last").isDisabled(), current === total);
      assert.equal(await page.locator("#page-numbers [aria-current='page']").count(), 1);
    }

    async function jump(value, enter = false) {
      await page.locator("#page-jump").fill(String(value));
      if (enter) await page.locator("#page-jump").press("Enter");
      else await page.locator("#page-jump-form button").click();
    }

    await seed(2);
    await page.locator(".artwork-pick").last().click();
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 2");
    assert.equal(await page.locator("#reorder-album").isVisible(), false);
    await page.getByRole("button", { name: "Set up account", exact: true }).click();
    await page.locator("#setup-name").fill("Frame Owner");
    await page.locator("#login-username").fill("frame-owner");
    await page.locator("#login-password").fill("test-password!");
    await page.locator("#remember-me").check();
    await page.locator("#login-submit").click();
    await page.locator("#logout").waitFor();
    assert.equal(account.displayName, "Frame Owner");
    assert.equal(await page.locator("#gallery").isVisible(), true);
    await signOut();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    assert.equal(await page.locator("#setup-name").isVisible(), false);
    await page.locator("#login-username").fill("frame-owner");
    await page.locator("#login-password").fill("wrong");
    await page.locator("#login-submit").click();
    await page.getByText("Incorrect username or password.").waitFor();
    await page.locator("#login-cancel").click();
    await signIn({ remember: true });
    assert.equal(await page.locator("#gallery").isVisible(), true);
    const [cookie] = await page.context().cookies();
    assert(cookie.expires > Date.now() / 1000 + 29 * 86400);
    await page.reload();
    await page.locator("#logout").waitFor();
    assert.equal(loginCount, 2);

    for (const count of [0, 1, 23, 24, 25, 48, 49]) {
      await seed(count);
      assert.equal(await page.locator(".collection-item").count(), Math.min(24, count));
      assert.equal(await page.locator("#collection-pagination").isVisible(), count > 0);
      if (count) await assertPage(1, Math.ceil(count / 24), count, Math.min(count, 24));
    }

    await seed(73);
    // Without a frame order, Edit still opens so photos can be removed.
    assert.equal(await page.locator("#reorder-album").isVisible(), true);
    await page.locator("#page-next").click();
    await assertPage(2, 4, 73, 24);
    assert.equal(await page.locator(".artwork-pick span").first().innerText(), "Artwork 25");
    await page.locator("#page-previous").click();
    await assertPage(1, 4, 73, 24);
    await page.locator("#page-last").click();
    await assertPage(4, 4, 73, 1);
    await page.locator("#page-first").click();
    await page.locator("#page-numbers").getByRole("button", { name: "Page 3", exact: true }).click();
    await assertPage(3, 4, 73, 24);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-current")), "page");

    await jump(2, true);
    await assertPage(2, 4, 73, 24);
    await jump("0003");
    await assertPage(3, 4, 73, 24);

    for (const invalid of ["", "0", "-1", "5", "1.5", "1e2", "99999999999999999999"]) {
      await jump(invalid);
      assert.equal(await page.locator("#page-jump").getAttribute("aria-invalid"), "true");
      assert.match(await page.locator("#page-jump").evaluate((input) => input.validationMessage), /whole page number from 1 to 4/);
      assert.match(await page.locator("#pagination-summary").innerText(), /^Page 3 of 4/);
    }
    await jump(1);
    await assertPage(1, 4, 73, 24);

    await seed(2401);
    await jump(51);
    await assertPage(51, 101, 2401, 24);
    assert.equal(await page.locator(".pagination-ellipsis").count(), 2);
    assert((await page.locator("#page-numbers button").count()) <= 7);
    await page.locator("#page-last").click();
    await assertPage(101, 101, 2401, 1);
    await page.locator(".artwork-pick").click();
    await page.locator("#page-first").click();
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 2401");

    // Real add/export path: exceed the former 30-item cap and cross a page boundary.
    await openView("Add photo", "add-photo");
    const largePhoto = Buffer.from(await page.evaluate(() => {
      const image = document.createElement("canvas");
      image.width = 8000;
      image.height = 6000;
      const ctx = image.getContext("2d");
      ctx.fillStyle = "#b94038";
      ctx.fillRect(0, 0, 4000, 6000);
      ctx.fillStyle = "#385c95";
      ctx.fillRect(4000, 0, 4000, 6000);
      return image.toDataURL("image/jpeg").split(",")[1];
    }), "base64");
    const input = page.locator("#file-input");
    await input.setInputFiles({ name: "Phone photo.jpg", mimeType: "image/jpeg", buffer: largePhoto });
    await page.getByText("Resized for editing. Your original has not left this browser.").waitFor();
    assert.match(await page.locator("#artwork-details").textContent(), /8000 × 6000 original/);
    assert.deepEqual(await page.evaluate(() => [sourceImage.drawable.width, sourceImage.drawable.height]), [2400, 1800]);

    // Add an EXIF orientation 6 tag to the same wide image (90° clockwise).
    const orientation = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
    const rotated = Buffer.concat([largePhoto.subarray(0, 2), orientation, largePhoto.subarray(2)]);
    await input.setInputFiles({ name: "Rotated phone photo.jpg", mimeType: "image/jpeg", buffer: rotated });
    await page.waitForFunction(() => sourceName === "Rotated phone photo");
    assert.match(await page.locator("#artwork-details").textContent(), /6000 × 8000 original/);
    assert.deepEqual(await page.evaluate(() => {
      const resized = sourceImage.drawable;
      const ctx = resized.getContext("2d");
      const top = ctx.getImageData(900, 100, 1, 1).data;
      const bottom = ctx.getImageData(900, 2300, 1, 1).data;
      return [resized.width, resized.height, top[0] > top[2], bottom[2] > bottom[0]];
    }), [1800, 2400, true, true]);

    // A tiny encoded payload can still declare dimensions too large to decode.
    const hugePng = Buffer.from(tinyPng);
    hugePng.writeUInt32BE(9000, 16);
    hugePng.writeUInt32BE(9000, 20);
    await input.setInputFiles({ name: "Too large.png", mimeType: "image/png", buffer: hugePng });
    await page.getByText(/up to 64 megapixels/).waitFor();
    assert.equal(await page.evaluate(() => sourceName), "Rotated phone photo");
    await input.setInputFiles({
      name: "Not an image.jpg", mimeType: "image/jpeg", buffer: Buffer.from("invalid"),
    });
    await page.getByText("This image could not be opened. Try another JPG or PNG.").waitFor();

    await page.locator("#file-input").setInputFiles({
      name: "New artwork.png",
      mimeType: "image/png",
      buffer: tinyPng,
    });
    await page.waitForFunction(() => !document.querySelector("#add-to-gallery").disabled);
    await page.setViewportSize({ width: 320, height: 800 });
    const imageBox = await page.locator("#preview").boundingBox();
    const zoomBox = await page.locator("#crop-zoom").boundingBox();
    const resetBox = await page.locator("#reset-crop").boundingBox();
    const zoomGap = zoomBox.y - (imageBox.y + imageBox.height);
    assert(zoomGap >= 0 && zoomGap < 80, `Zoom is ${zoomGap}px below the preview`);
    assert(zoomBox.height >= 44 && resetBox.height >= 44);
    const centerX = (box) => box.x + box.width / 2;
    assert(Math.abs(centerX(zoomBox) - centerX(imageBox)) < 1);
    assert(Math.abs(centerX(resetBox) - centerX(zoomBox)) < 1);
    assert(resetBox.y >= zoomBox.y + zoomBox.height);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator("#crop-zoom").fill("2");
    await page.locator("#preview").press("ArrowRight");
    const edited = await page.locator("#preview").evaluate((canvas) => canvas.toDataURL());
    await openView("Gallery", "gallery");
    await page.goBack();
    await page.locator("#add-photo").waitFor();
    assert.equal(await page.locator("#crop-zoom").inputValue(), "2");
    assert.equal(await page.locator("#preview").evaluate((canvas) => canvas.toDataURL()), edited);
    failUpload = true;
    await page.locator("#add-to-gallery").click();
    await page.locator("#feedback.error").waitFor();
    assert.match(await page.locator("#feedback").innerText(), /HTTP 500/);
    assert.equal(album.size, 2401);
    assert.equal(await page.locator("#collection-count").innerText(), "2401 artworks");
    failUpload = false;
    for (const before of [30, 48]) {
      await openView("Gallery", "gallery");
      await seed(before);
      await openView("Add photo", "add-photo");
      await page.locator("#add-to-gallery").click();
      await page.waitForFunction((count) => collection.length === count, before + 1);
      await page.getByRole("link", { name: "View in gallery" }).click();
      await assertPage(Math.ceil((before + 1) / 24), Math.ceil((before + 1) / 24), before + 1, (before % 24) + 1);
      assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 1");
    }
    assert.equal(lastUpload.type, "image/png");
    const preview = await page.locator("#preview").evaluate((canvas) => canvas.toDataURL().split(",")[1]);
    assert.deepEqual(lastUpload.body, Buffer.from(preview, "base64"));

    // Photos are removed from Edit mode; the normal grid only previews them.
    const editButton = page.getByRole("button", { name: "Edit", exact: true });
    const cancelEdit = page.getByRole("button", { name: "Cancel", exact: true });
    const removeInEdit = async (id, choice) => {
      if (!(await page.locator("#reorder-panel").isVisible())) {
        await editButton.click();
        await page.locator("#reorder-panel").waitFor();
      }
      await page.getByRole("button", { name: `Remove Artwork ${id}`, exact: true }).click();
      await page.locator(choice).click();
    };
    assert.equal(await page.locator("#collection-grid button[aria-label^='Remove']").count(), 0);
    const viewport = page.viewportSize();
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const editBox = await editButton.boundingBox();
      const refreshBox = await page.locator("#refresh-album").boundingBox();
      assert.equal(editBox.width, refreshBox.width, `Edit width at ${width}px`);
      assert.equal(editBox.height, refreshBox.height, `Edit height at ${width}px`);
    }
    await page.setViewportSize(viewport);

    // Cancel preserves the collection; deleting the sole item on page 3 clamps to 2.
    // Without frame controls, Edit can remove photos but not move them.
    await removeInEdit(49, "#cancel-delete");
    assert.equal(await page.locator(".reorder-moves").count(), 0);
    assert.match(await page.locator("#reorder-help").innerText(), /frame isn't running/);
    assert.equal(await page.locator(".reorder-item").count(), 49);
    await cancelEdit.click();
    await assertPage(3, 3, 49, 1);
    failDelete = true;
    await removeInEdit(49, "#confirm-delete");
    await page.locator("#gallery-feedback.error").waitFor();
    assert.equal(album.has("49"), true);
    assert.equal(await page.locator(".reorder-item").count(), 49);
    await cancelEdit.click();
    await assertPage(3, 3, 49, 1);
    failDelete = false;
    await editButton.click();
    await page.getByRole("button", { name: "Remove Artwork 49", exact: true }).click();
    assert.match(await page.locator("#delete-description").innerText(), /removed from the server album right away/);
    await page.locator("#confirm-delete").click();
    await page.waitForFunction(() => collection.length === 48);
    assert.equal(await page.locator(".reorder-item").count(), 48);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Remove Artwork 48");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Saved. The order is unchanged.").waitFor();
    await assertPage(2, 2, 48, 24);
    assert.equal(await page.locator("#page-jump").getAttribute("aria-invalid"), null);

    await seed(49);
    await page.locator(".artwork-pick").last().click();
    await page.locator(".slideshow-card summary").click();
    await page.clock.install();
    await page.locator("#slideshow-interval").selectOption("180");
    await page.locator("#slideshow-toggle").click();
    await page.clock.fastForward(179000);
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 24");
    await page.clock.fastForward(2000);
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 25");
    await assertPage(1, 3, 49, 24);
    await jump(2);
    assert.equal(await page.locator(".collection-item.selected .artwork-pick span").innerText(), "Artwork 25");
    assert.equal(await page.locator("#slideshow-toggle").getAttribute("aria-pressed"), "true");
    await page.clock.fastForward(180000);
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 26");
    await page.locator("#page-last").click();
    await page.locator(".artwork-pick").click();
    await page.clock.fastForward(180000);
    assert.equal(await page.locator("#collection-current-name").innerText(), "Artwork 1");
    await assertPage(3, 3, 49, 1);
    await page.locator("#slideshow-toggle").click();

    await seed(1);
    await removeInEdit(1, "#confirm-delete");
    await page.waitForFunction(() => collection.length === 0);
    assert.equal(await page.locator("#reorder-panel").isVisible(), false);
    assert.equal(await editButton.isVisible(), false);
    assert.equal(await page.locator("#collection-pagination").isVisible(), false);
    assert.equal(await page.locator("#collection-empty").isVisible(), true);

    await seed(2401);
    for (const current of [1, 4, 51, 98, 101]) {
      await jump(current);
      const pages = await page.locator("#page-numbers button").evaluateAll((buttons) => buttons.map((button) => Number(button.dataset.page)));
      assert(pages.includes(1) && pages.includes(101) && pages.includes(current));
      assert.deepEqual(pages, [...new Set(pages)].sort((a, b) => a - b));
      assert(pages.length <= 7);
      for (const width of [320, 375, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Overflow at ${width}px, page ${current}`);
        assert.equal(await nav.evaluate((el) => getComputedStyle(el).position), width <= 760 ? "fixed" : "static");
      }
    }
    await jump(51);
    if (process.env.INKHIBIT_SCREENSHOT_DIR) {
      mkdirSync(process.env.INKHIBIT_SCREENSHOT_DIR, { recursive: true });
      for (const width of [375, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.locator("#collection-pagination").screenshot({ path: path.join(process.env.INKHIBIT_SCREENSHOT_DIR, `pagination-${width}.png`) });
      }
    }

    await signOut();
    assert.equal(await page.locator("#gallery").isVisible(), true);
    assert.equal(await page.locator("#reorder-album").isVisible(), false);
    await signIn();
    await assertPage(51, 101, 2401, 24);
    album.clear();
    album.set("9007199254740993", tinyPng);
    await refresh();
    assert.equal(await page.locator(".collection-item.selected").getAttribute("data-artwork-id"), "9007199254740993");
    assert.equal(await page.locator("#collection-preview").getAttribute("src"), "/api/album/9007199254740993");
    await page.reload();
    assert.equal(await page.locator("#login-screen").isVisible(), false);
    await page.locator(".collection-item.selected").waitFor();
    assert.equal(await page.locator(".collection-item.selected").getAttribute("data-artwork-id"), "9007199254740993");

    frame = { ready: true, busy: false, error: false, canNext: true, canPrevious: false,
      displayed: "1", intervalSeconds: 180, nextChange: null, manualOnly: true,
      shuffle: false, shufflePending: false, canReshuffle: false };
    album.set("1", tinyPng);
    album.set("2", tinyPng);
    await signOut();
    await openView("Frame", "frame");
    await page.getByText("On the frame: Artwork 1.", { exact: true }).waitFor();
    assert.equal(await page.locator("#frame-next").isVisible(), false);
    await signIn();
    await page.getByText("On the frame: Artwork 1.", { exact: true }).waitFor();
    await page.getByText(/Automatic rotation is paused/).waitFor();
    await page.locator("#frame-preview").waitFor();
    assert.equal(await page.locator("#frame-preview").getAttribute("src"), "/api/album/1");
    await openView("Gallery", "gallery");
    await refresh();
    await page.locator('[data-artwork-id="2"] .artwork-pick').click();
    assert.equal(await page.locator("#collection-preview").getAttribute("src"), "/api/album/2");
    await openView("Frame", "frame");
    assert.equal(await page.locator("#frame-preview").getAttribute("src"), "/api/album/1");
    assert.deepEqual(frameCommands, []);
    assert.equal(await page.locator("#frame-previous").isDisabled(), true);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert((await page.locator("#frame-next").boundingBox()).height >= 44);
    await page.locator("#frame-next").click();
    await page.getByText("On the frame: Artwork 2.", { exact: true }).waitFor();
    await page.locator("#frame-preview[src='/api/album/2']").waitFor();
    await page.locator("#frame-previous").click();
    await page.getByText("On the frame: Artwork 1.", { exact: true }).waitFor();
    await page.locator("#frame-interval").fill("2");
    await page.locator("#frame-save").click();
    await page.locator("#frame-feedback.error").waitFor();
    await page.locator("#frame-unit").selectOption("3600");
    await page.locator("#frame-save").click();
    await page.getByText("Interval: 2 hours.", { exact: true }).waitFor();
    assert.deepEqual(frameCommands, [["next", ""], ["previous", ""], ["interval", "7200"]]);

    const panel = page.locator("#panel-status");
    const dotColor = () => panel.evaluate((badge) => getComputedStyle(badge, "::before").backgroundColor);
    Object.assign(frame, { panel: "cooldown", cooldownRemainingMs: 102000 });
    await page.getByText("Panel: Cooling down · 1:42 left", { exact: true }).waitFor();
    assert.equal(await dotColor(), "rgb(115, 119, 128)");
    assert.equal(await page.locator("#frame-next").isEnabled(), true);
    Object.assign(frame, { panel: "ready", cooldownRemainingMs: null });
    await page.getByText("Panel: Ready to refresh", { exact: true }).waitFor();
    assert.equal(await dotColor(), "rgb(40, 122, 67)");

    holdNext = true;
    const changeStatus = page.locator("#frame-change-status");
    const cancel = page.getByRole("button", { name: "Cancel pending change" });
    const nextRequest = new Promise((resolve) => { onNextRequest = resolve; });
    await page.locator("#frame-next").click();
    await changeStatus.getByText("Requesting next photo…", { exact: true }).waitFor();
    assert.equal(await cancel.isDisabled(), true);
    const nextResponse = await nextRequest;
    nextResponse();
    await changeStatus.getByText("Preparing frame update…", { exact: true }).waitFor();
    assert.equal(await cancel.isDisabled(), true);
    Object.assign(frame, { busy: true, phase: "cooldown", canCancel: true,
      panel: "cooldown", cooldownRemainingMs: 102000 });
    await page.getByText("Panel: Refresh queued · 1:42 left", { exact: true }).waitFor();
    await changeStatus.getByText("Refresh queued.", { exact: true }).waitFor();
    assert.equal(await dotColor(), "rgb(115, 119, 128)");
    assert.equal(await cancel.isEnabled(), true);
    assert.equal(await page.locator("#frame-next").isDisabled(), true);
    await page.locator("#frame-unit").selectOption("60");
    await page.locator("#frame-interval").fill("10");
    await page.locator("#frame-save").click();
    await page.getByText(/Interval queued; applies/).waitFor();
    await page.getByText(/Interval change queued/).waitFor();
    const cancelRequest = new Promise((resolve) => { onCancelRequest = resolve; });
    await cancel.click();
    await changeStatus.getByText("Cancelling…", { exact: true }).waitFor();
    await cancel.waitFor({ state: "hidden" });
    const cancelResponse = await cancelRequest;
    Object.assign(frame, { phase: "preparing", canCancel: false });
    const pendingStatus = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/frame");
    cancelResponse();
    await pendingStatus;
    await page.getByText("On the frame: Artwork 1.", { exact: true }).waitFor();
    assert.equal(await changeStatus.textContent(), "Cancelling…");
    Object.assign(frame, { busy: false, phase: "idle", intervalPending: false,
      intervalSeconds: queuedInterval });
    queuedInterval = null;
    await changeStatus.getByText("Change cancelled. The current photo stayed on the frame.", { exact: true }).waitFor();
    await page.getByText("On the frame: Artwork 1.", { exact: true }).waitFor();
    await page.getByText("Interval: 10 minutes.", { exact: true }).waitFor();
    await cancel.waitFor({ state: "hidden" });
    assert.equal(await panel.textContent(), "Panel: Cooling down · 1:42 left");
    assert.deepEqual(frameCommands.slice(3), [["next", ""], ["interval", "600"], ["cancel", ""]]);

    Object.assign(frame, { busy: true, phase: "cooldown", canCancel: true });
    await cancel.waitFor();
    cancelTooLate = true;
    await cancel.click();
    await page.getByText("Panel: Refreshing", { exact: true }).waitFor();
    await changeStatus.getByText("Too late to cancel. The panel is refreshing.", { exact: true }).waitFor();
    assert.equal(await cancel.isVisible(), false);
    assert.equal(await page.locator("#frame-save").isEnabled(), true);

    const shuffle = page.getByRole("button", { name: "Shuffle", exact: true });
    const reshuffle = page.getByRole("button", { name: "Reshuffle upcoming" });
    const shuffleFeedback = page.locator("#frame-shuffle-feedback");
    const schedule = page.locator("#frame-schedule");
    assert.equal(await shuffle.getAttribute("aria-pressed"), "false");
    assert.equal(await shuffle.textContent(), "Shuffle: Off");
    assert.equal(await reshuffle.isDisabled(), true);
    assert((await shuffle.boundingBox()).height >= 44);
    const oldSchedule = await schedule.textContent();
    const commandsBeforeShuffle = frameCommands.length;
    await shuffle.click(); // Still refreshing; the control must not disturb the refresh.
    await shuffleFeedback.getByText("Shuffle change queued.", { exact: true }).waitFor();
    assert.equal(await shuffle.isDisabled(), true);
    assert.equal(await shuffle.getAttribute("aria-pressed"), "false");
    assert.equal(await shuffle.textContent(), "Shuffle: Off");
    assert.equal(await panel.textContent(), "Panel: Refreshing");
    assert.equal(queuedShuffle, true);
    Object.assign(frame, { busy: false, phase: "idle", shufflePending: false,
      shuffle: queuedShuffle, canReshuffle: true });
    await page.locator("#frame-shuffle[aria-pressed='true']:enabled").waitFor();
    assert.equal(await shuffle.textContent(), "Shuffle: On");
    await reshuffle.click();
    await shuffleFeedback.getByText("Reshuffle request accepted.", { exact: true }).waitFor();
    remaining = 1;
    frame.canReshuffle = false;
    await page.locator("#frame-reshuffle:disabled").waitFor();
    await shuffle.click();
    await page.locator("#frame-shuffle[aria-pressed='false']:enabled").waitFor();
    assert.equal(await shuffle.textContent(), "Shuffle: Off");
    assert.equal(await reshuffle.isDisabled(), true);
    assert.deepEqual(frameCommands.slice(commandsBeforeShuffle),
      [["shuffle", "on"], ["reshuffle", ""], ["shuffle", "off"]]);
    assert.equal(await schedule.textContent(), oldSchedule);
    assert.equal(await page.locator("#frame-preview").getAttribute("src"), "/api/album/1");
    assert.equal(await panel.textContent(), "Panel: Cooling down · 1:42 left");

    // Edit: order drafts stay local until saved, and saving sends only the order.
    album.clear();
    for (let id = 1; id <= 5; id++) album.set(String(id), tinyPng);
    await openView("Gallery", "gallery");
    await refresh();
    const reorder = page.getByRole("button", { name: "Edit", exact: true });
    const order = () => page.locator(".reorder-item").evaluateAll((items) => items.map((item) => item.dataset.artworkId));
    const gridOrder = () => page.locator("#collection-grid .collection-item").evaluateAll((items) => items.map((item) => item.dataset.artworkId));
    const card = (id) => page.locator(`.reorder-item[data-artwork-id="${id}"]`);
    const commandsBeforeOrder = frameCommands.length;
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    assert.equal(await page.locator("#collection-grid").isVisible(), false);
    assert.equal(await page.locator("#collection-pagination").isVisible(), false);
    assert.equal(await page.locator("#refresh-album").isDisabled(), true);
    assert.deepEqual(await order(), ["1", "2", "3", "4", "5"]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const firstMobile = await card("1").boundingBox();
    const secondMobile = await card("2").boundingBox();
    assert.equal(firstMobile.y, secondMobile.y);
    assert(secondMobile.x > firstMobile.x);
    assert((await page.getByRole("button", { name: "Move up: Artwork 2" }).boundingBox()).height >= 44);
    const removeBox = await page.getByRole("button", { name: "Remove Artwork 2", exact: true }).boundingBox();
    const cardBox = await card("2").boundingBox();
    assert(removeBox.width >= 44 && removeBox.height >= 44);
    assert(removeBox.x + removeBox.width > cardBox.x + cardBox.width - 12 && removeBox.y < cardBox.y + 12);
    assert.equal(await page.getByRole("button", { name: "Move up: Artwork 1" }).isDisabled(), true);

    // Keyboard: Move up twice; focus stays on the moved photo.
    await page.getByRole("button", { name: "Move up: Artwork 3" }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.deepEqual(await order(), ["3", "1", "2", "4", "5"]);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Move down: Artwork 3");
    assert.equal(await page.locator('.reorder-item[data-artwork-id="3"] .reorder-position').textContent(), "Position 1 of 5");
    await page.getByText("Artwork 3 moved to position 1 of 5. Not saved yet.").waitFor();

    // Cancel discards the draft.
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await page.locator("#reorder-panel").isVisible(), false);
    assert.deepEqual(await gridOrder(), ["1", "2", "3", "4", "5"]);
    assert.equal(frameCommands.length, commandsBeforeOrder);

    // Mouse: drag Artwork 5 above Artwork 2, with a drop marker while dragging.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    const from = await card("5").boundingBox();
    const over = await card("2").boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(over.x + over.width / 4, over.y + over.height / 2, { steps: 8 });
    assert.equal(await card("2").getAttribute("data-drop-side"), "before");
    // A copy of the thumbnail follows the pointer while the original holds its slot.
    const ghost = page.locator(".reorder-ghost");
    assert.equal(await ghost.count(), 1);
    assert.equal(await ghost.locator("img").getAttribute("src"), "/api/album/5");
    const ghostBox = await ghost.boundingBox();
    const pointerX = over.x + over.width / 4;
    const pointerY = over.y + over.height / 2;
    assert(pointerX > ghostBox.x && pointerX < ghostBox.x + ghostBox.width);
    assert(pointerY > ghostBox.y && pointerY < ghostBox.y + ghostBox.height);
    assert.equal(await page.locator(".reorder-ghost").evaluate((el) => getComputedStyle(el).pointerEvents), "none");
    assert.deepEqual(await order(), ["1", "2", "3", "4", "5"]); // Marker doesn't shift the grid.
    assert.equal(await page.locator(".reorder-item.dragging").getAttribute("data-artwork-id"), "5");
    await page.mouse.up();
    assert.equal(await page.locator("[data-drop-side]").count(), 0);
    assert.equal(await page.locator(".reorder-ghost").count(), 0);
    assert.deepEqual(await order(), ["1", "5", "2", "3", "4"]);

    // Touch: a quick swipe doesn't reorder; a press and hold drags across rows.
    await page.setViewportSize({ width: 375, height: 1000 });
    await card("4").scrollIntoViewIfNeeded();
    const touch = (id, steps) => card(id).evaluate(async (target, steps) => {
      const box = target.getBoundingClientRect();
      const send = (type, x, y) => target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch",
        isPrimary: true, button: type === "pointermove" ? -1 : 0, clientX: x, clientY: y,
      }));
      send("pointerdown", box.left + box.width / 2, box.top + box.height / 2);
      for (const [wait, x, y] of steps) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        send("pointermove", x, y);
      }
      send("pointerup", ...steps.at(-1).slice(1));
    }, steps);
    const first = await card("1").boundingBox();
    assert((await card("4").boundingBox()).y > first.y);
    const beforeFirst = [first.x + first.width / 4, first.y + first.height / 2];
    await touch("4", [[50, ...beforeFirst]]);
    assert.deepEqual(await order(), ["1", "5", "2", "3", "4"]);
    await touch("4", [[450, ...beforeFirst]]);
    assert.deepEqual(await order(), ["4", "1", "5", "2", "3"]);

    if (process.env.INKHIBIT_SCREENSHOT_DIR) {
      for (const width of [375, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.locator("#reorder-panel").screenshot({ path: path.join(process.env.INKHIBIT_SCREENSHOT_DIR, `reorder-${width}.png`) });
      }
    }

    // Save sends the draft; the frame keeps its photo and schedule.
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Order saved. The photo on the frame and its schedule stay the same.").waitFor();
    assert.deepEqual(frameCommands.slice(commandsBeforeOrder), [["order", "4,1,5,2,3"]]);
    assert.deepEqual(await gridOrder(), ["4", "1", "5", "2", "3"]);
    assert.equal(await reorder.isVisible(), true);
    await refresh();
    assert.deepEqual(await gridOrder(), ["4", "1", "5", "2", "3"]);

    // A photo uploaded elsewhere makes the draft stale; the server refuses it.
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    await page.getByRole("button", { name: "Move down: Artwork 4" }).click();
    album.set("6", tinyPng);
    frameOrder.push("6");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.locator("#gallery-feedback.error").getByText(/The album changed while you were editing/).waitFor();
    assert.equal(await page.locator("#reorder-panel").isVisible(), true);
    assert.deepEqual(frameOrder, ["4", "1", "5", "2", "3", "6"]);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await refresh();
    assert.deepEqual(await gridOrder(), ["4", "1", "5", "2", "3", "6"]);

    // Pressing × doesn't start a drag; a confirmed removal is final, and Save
    // waits for the frame to drop the photo before sending the new order.
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    await page.getByRole("button", { name: "Move down: Artwork 4" }).click();
    const removeSix = page.getByRole("button", { name: "Remove Artwork 6", exact: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await removeSix.scrollIntoViewIfNeeded();
    const sixBox = await removeSix.boundingBox();
    await page.mouse.move(sixBox.x + sixBox.width / 2, sixBox.y + sixBox.height / 2);
    await page.mouse.down();
    assert.equal(await page.locator(".reorder-ghost").count(), 0);
    await page.mouse.up();
    await page.locator("#confirm-delete").click();
    await page.waitForFunction(() => reorderDraft?.length === 5);
    assert.deepEqual(await order(), ["1", "4", "5", "2", "3"]);
    assert.equal(album.has("6"), false);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Order saved. The photo on the frame and its schedule stay the same.").waitFor();
    assert.deepEqual(frameOrder, ["1", "4", "5", "2", "3"]);
    assert.deepEqual(await gridOrder(), ["1", "4", "5", "2", "3"]);

    // Cancel keeps the order but not a removed photo.
    await reorder.click();
    await page.getByRole("button", { name: "Move up: Artwork 3" }).click();
    await page.getByRole("button", { name: "Remove Artwork 2", exact: true }).click();
    await page.locator("#confirm-delete").click();
    await page.waitForFunction(() => reorderDraft?.length === 4);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByText("Order unchanged. Removed photos stay removed.").waitFor();
    assert.deepEqual(await gridOrder(), ["1", "4", "5", "3"]);
    assert.equal(frameCommands.filter(([action]) => action === "order").length, 2);
    await new Promise((resolve) => setTimeout(resolve, 1600));
    assert.deepEqual(frameOrder, ["1", "4", "5", "3"]);

    // The draft spans the normal page boundary, then pagination returns.
    for (let id = 6; id <= 26; id++) {
      album.set(String(id), tinyPng);
      frameOrder.push(String(id));
    }
    await refresh();
    assert.equal((await gridOrder()).length, 24);
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    assert.equal((await order()).length, 25);
    await page.getByRole("button", { name: "Move up: Artwork 26" }).click();
    assert.deepEqual((await order()).slice(-2), ["26", "25"]);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await page.locator("#collection-pagination").isVisible(), true);

    // A one-photo album can still open Edit, so its last photo can be removed.
    album.clear();
    album.set("1", tinyPng);
    frameOrder = ["1"];
    await refresh();
    await reorder.click();
    await page.locator("#reorder-panel").waitFor();
    assert.equal(await page.getByRole("button", { name: "Move up: Artwork 1" }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Move down: Artwork 1" }).isDisabled(), true);
    await page.getByRole("button", { name: "Remove Artwork 1", exact: true }).click();
    await page.locator("#confirm-delete").click();
    await page.waitForFunction(() => collection.length === 0);
    assert.equal(await page.locator("#reorder-panel").isVisible(), false);
    assert.equal(await reorder.isVisible(), false);
    assert.equal(await page.locator("#collection-empty").isVisible(), true);
    assert.equal(await page.locator("#frame-preview").getAttribute("src"), "/api/album/1");
    assert.equal(await schedule.textContent(), oldSchedule);
    // The next protected action handles a session revoked since the last poll.
    await openView("Frame", "frame");
    await page.waitForFunction(() => !document.querySelector("#frame-next").disabled);
    session = null;
    await page.locator("#frame-next").click();
    await page.getByText("Your session expired. Sign in to make changes.").waitFor();
    assert.equal(await page.locator("#frame").isVisible(), true);
    assert.equal(await page.locator("#frame-next").isVisible(), false);
    assert.deepEqual(errors, []);
    assert(methods.includes("POST") && methods.includes("DELETE"));
    console.log("PASS: album flows, frame controls, reordering, large IDs, pagination, slideshow, mobile layouts, and reload.");
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
