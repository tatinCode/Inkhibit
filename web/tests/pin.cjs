// Exercises the real hardware-free server over HTTP (no mocked auth or images).
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { chromium } = require("playwright");

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "inkhibit-pin-"));
  const listener = net.createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const executable = process.env.INKHIBIT_TEST_SERVER || "./build-tests/inkhibit-server";
  const server = spawn(executable, ["--bind", "127.0.0.1", "--port", String(port),
    "--album-root", path.join(root, "album"), "--pin-dir", path.join(root, "auth")],
  { stdio: ["ignore", "pipe", "inherit"] });
  let browser;
  try {
    const lines = readline.createInterface({ input: server.stdout });
    for await (const line of lines) {
      if (line.includes(origin)) break;
    }
    browser = await chromium.launch({ executablePath: process.env.INKHIBIT_CHROMIUM });
    const context = await browser.newContext({
      viewport: { width: 320, height: 680 }, hasTouch: true, colorScheme: "dark",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const pin = page.locator("#pin-input");
    const dots = page.locator("#pin-dots span");
    const filled = page.locator("#pin-dots .filled");
    const done = page.getByRole("button", { name: "Done", exact: true });
    const tapKey = (key) => page.locator(`[data-pin-key="${key}"]`).tap();
    const lock = page.getByRole("button", { name: "Lock", exact: true });
    const toLight = page.getByRole("button", { name: "Switch to light mode" });
    const toDark = page.getByRole("button", { name: "Switch to dark mode" });

    await page.goto(origin);
    await page.getByRole("heading", { name: "Set up PIN" }).waitFor();
    assert.equal(await toLight.locator(".theme-sun").isVisible(), true);
    assert.equal(await toLight.locator(".theme-moon").isVisible(), false);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    assert.equal(await toDark.locator(".theme-moon").isVisible(), true);
    await toDark.tap();
    await page.reload();
    await page.getByRole("heading", { name: "Set up PIN" }).waitFor();
    assert.equal(await toLight.isVisible(), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
    assert.equal(await page.locator("#gallery-app").isVisible(), false);
    assert.equal(await page.locator("#login-screen").isVisible(), false);
    assert.equal(await page.locator("#remember-me").isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    const one = page.getByRole("button", { name: "1", exact: true });
    const keySize = await one.boundingBox();
    assert(keySize.height >= 72);
    assert.equal(keySize.height, keySize.width);
    assert.equal(await one.evaluate((key) => getComputedStyle(key).borderRadius), "50%");
    const two = await page.getByRole("button", { name: "2", exact: true }).boundingBox();
    const zero = await page.getByRole("button", { name: "0", exact: true }).boundingBox();
    assert.equal(zero.x, two.x);
    assert(zero.y > two.y);
    const themePosition = await toLight.boundingBox();
    assert(themePosition.x > zero.x && themePosition.y < keySize.y);
    assert.equal(await pin.getAttribute("type"), "password");
    assert.equal(await dots.count(), 4);
    assert.equal(await filled.count(), 0);
    for (const key of ["0", "3", "1"]) await tapKey(key);
    assert.equal(await filled.count(), 3);
    await done.tap();
    await page.getByText("Enter 4–12 digits.").waitFor();
    await tapKey("5");
    await tapKey("Backspace");
    await tapKey("4");
    assert.equal(await pin.inputValue(), "0314");
    await tapKey("7");
    assert.equal(await dots.count(), 5);
    assert.equal(await filled.count(), 5);
    await tapKey("Backspace");
    assert.equal(await dots.count(), 4);
    assert.equal(await filled.count(), 4);
    await done.tap();
    await page.getByLabel("Confirm PIN").fill("0315");
    await page.getByText("PINs don't match.").waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).tap();
    await page.getByLabel("PIN", { exact: true }).fill("03147");
    await pin.press("Enter");
    assert.equal(await dots.count(), 5);
    await page.getByLabel("Confirm PIN").fill("03147");
    await lock.waitFor();
    assert.equal(await page.locator("#frame").isVisible(), true);
    assert.equal(await toLight.isVisible(), true);
    assert.deepEqual(await page.context().cookies(), []);
    assert.deepEqual(await page.evaluate(() => [Object.entries(localStorage), sessionStorage.length]),
      [[["inkhibit-theme", "dark"]], 0]);
    await toLight.press("Enter");
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    const [themeInHeader, lockInHeader] = await Promise.all([toDark.boundingBox(), lock.boundingBox()]);
    assert(themeInHeader.x > lockInHeader.x);

    // Seed one photo with the current tab session and open it through the UI.
    const upload = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 400;
      const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      return (await albumRequest("/api/album", { method: "POST", body: png })).status;
    });
    assert.equal(upload, 201);
    await page.getByRole("link", { name: "Gallery", exact: true }).click();
    await page.getByRole("button", { name: "Refresh album" }).click();
    await page.locator("#collection-grid img[src^='blob:']").waitFor();
    await page.locator(".artwork-pick").click();
    await page.locator("#collection-preview[src^='blob:']").waitFor();

    const second = await page.context().newPage();
    await second.goto(origin);
    await second.getByRole("heading", { name: "Unlock Inkhibit" }).waitFor();
    assert.equal(await second.getByRole("button", { name: "Switch to dark mode" }).isVisible(), true);
    await second.getByRole("button", { name: "Switch to dark mode" }).tap();
    await toLight.waitFor();
    await toLight.tap();
    await second.getByRole("button", { name: "Switch to dark mode" }).waitFor();
    assert.equal(await second.locator("#gallery-app").isVisible(), false);
    assert.equal(await second.evaluate(async () => (await fetch("/api/album/1")).status), 401);
    await second.close();

    await page.reload();
    await page.getByRole("heading", { name: "Unlock Inkhibit" }).waitFor();
    assert.equal(await page.locator("#gallery-app").isVisible(), false);
    assert.equal(await toDark.isVisible(), true);
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(await page.evaluate(() => localStorage.getItem("inkhibit-theme")), "light");
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light");
    assert.equal(await done.isVisible(), false);
    assert.equal(await page.getByRole("button", { name: "Unlock", exact: true }).count(), 0);
    const attempts = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/auth/login")) attempts.push(request.postData()?.length);
    });
    await pin.pressSequentially("9999");
    assert.equal(await filled.count(), 4);
    await pin.press("Enter");
    assert.deepEqual(attempts, []);
    await pin.press("9");
    await page.getByText("Incorrect PIN.").waitFor();
    assert.equal(await filled.count(), 0);
    for (const key of ["0", "3", "1", "4", "7"]) await tapKey(key);
    await page.locator("#collection-grid img[src^='blob:']").waitFor();
    assert.deepEqual(attempts, [5, 5]);
    const wallpaper = await page.locator("#collection-grid img").first().getAttribute("src");
    const revoked = page.waitForResponse((response) => response.url().endsWith("/api/auth/logout"));
    await lock.click();
    assert.equal((await revoked).status(), 204);
    await page.getByRole("heading", { name: "Unlock Inkhibit" }).waitFor();
    assert.equal(await page.locator("#gallery-app").isVisible(), false);
    assert.equal(await page.evaluate(async (src) => {
      try { await fetch(src); return false; } catch { return true; }
    }, wallpaper), true);
    assert.deepEqual(errors, []);
    console.log("PASS: PIN setup, real protected artwork, tab isolation, reload, and lock.");
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null && server.pid) {
      const closed = once(server, "close");
      server.kill("SIGTERM");
      await closed;
    }
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
