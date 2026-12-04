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
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const pin = page.locator("#login-password");
    const submit = page.locator("#login-submit");
    const lock = page.getByRole("button", { name: "Lock", exact: true });

    await page.goto(origin);
    await page.getByRole("heading", { name: "Set up PIN" }).waitFor();
    assert.equal(await page.locator("main").isVisible(), false);
    assert.equal(await page.locator("#remember-me").isVisible(), false);
    await pin.fill("314159");
    await page.locator("#confirm-pin").fill("314150");
    await submit.click();
    await page.getByText("PINs don't match.").waitFor();
    await page.locator("#confirm-pin").fill("314159");
    await submit.click();
    await lock.waitFor();
    assert.equal(await page.locator("#frame").isVisible(), true);
    assert.deepEqual(await page.context().cookies(), []);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);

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
    assert.equal(await second.locator("main").isVisible(), false);
    assert.equal(await second.evaluate(async () => (await fetch("/api/album/1")).status), 401);
    await second.close();

    await page.reload();
    await page.getByRole("heading", { name: "Unlock Inkhibit" }).waitFor();
    assert.equal(await page.locator("main").isVisible(), false);
    await pin.fill("999999");
    await submit.click();
    await page.getByText("Incorrect PIN.").waitFor();
    await pin.fill("314159");
    await submit.click();
    await page.locator("#collection-grid img[src^='blob:']").waitFor();
    const wallpaper = await page.locator("#collection-grid img").first().getAttribute("src");
    const revoked = page.waitForResponse((response) => response.url().endsWith("/api/auth/logout"));
    await lock.click();
    assert.equal((await revoked).status(), 204);
    await page.getByRole("heading", { name: "Unlock Inkhibit" }).waitFor();
    assert.equal(await page.locator("main").isVisible(), false);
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
