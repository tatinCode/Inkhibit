# Inkhibit browser gallery

From the repository root, run a built server with an album directory outside
`web/`:

```sh
./build-tests/inkhibit-server --bind 127.0.0.1 --album-root ./build-tests/dev-album \
  --pin-dir ./build-tests/dev-pin
```

Open <http://127.0.0.1:8080>. No npm install or frontend build is needed. For
Pi setup and LAN access, see [Serve the web gallery](../README.md#serve-the-web-gallery).

Without `--album-root`, the server album is unavailable. The Pi installer
configures PIN mode automatically. See
[Set up or reset the PIN](../README.md#set-up-or-reset-the-pin).

## Try the gallery

**Set up PIN** appears on the first visit. After that, enter the PIN when you
open a new tab or reload Inkhibit. **Frame** opens after you unlock. Photos,
**Gallery**, **Add photo**, and frame controls all require the PIN. Navigation sits
at the bottom on phones and in the header on desktop. Switching views keeps
your crop and gallery selection. After an upload, **View in gallery** opens
the collection without clearing the editor.

Use the moon or sun button at the top right to switch
between light and dark. Inkhibit follows your device's theme until you toggle
it, then remembers your choice in that browser. Photos, the physical frame,
and PIN unlock are unaffected.

1. Choose a 4–12 digit PIN using the keypad or a physical keyboard, tap
   **Done**, and enter it again to confirm. On return visits, the keypad
   submits on the last digit. An existing PIN may need **Done** on the first
   unlock after upgrading. There is no remembered login in PIN mode.
2. Choose or drop a JPG/PNG in the artwork editor (up to 20 MB, 64 megapixels,
   and 16,384 pixels per side). The browser keeps the photo's orientation and
   resizes large photos to 2,400 pixels on the long edge for editing.
3. Adjust crop/fit and nearest-color/Floyd–Steinberg processing. In **Fill frame**,
   use **Zoom** (1×–4×) and drag the preview with a mouse or finger to reposition
   the image. You can also Tab to the preview and use the arrow keys (hold Shift
   for finer adjustments). **Reset crop** restores 1× and centers the image, as
   does choosing a new file. Use **Fit image** to show the entire original.
4. Click **Add to gallery** to upload the processed PNG, or **Save preview** to
   download it. Use **Refresh album** to reload after changes from another tab.
5. Add a second artwork to enable the browser slideshow (3, 5, or 10 minutes).
6. Select thumbnails to change the browser preview. Choose **Edit**, then the
   **×** on a photo to delete it from the server album; Escape cancels the
   confirmation dialog. A confirmed removal is immediate.
7. On a Pi hardware build, use **Frame** for the last displayed artwork, panel status,
   **Next**, **Previous**, and the saved rotation interval. The minimum and
   default for new albums are three minutes. The panel cooldown still applies.

The collection displays **24 processed snapshots per page**. Use First,
Previous, numbered shortcuts, Next, and Last to browse, or enter any valid page
number and press Enter or Go. The page summary shows the current page, total
pages, and total artwork count. Invalid, fractional, and out-of-range page
numbers are rejected without navigating.

New artwork opens the last page; deleting the last artwork on a page moves back
when necessary. Browsing pages does not change the exhibited artwork or stop
the slideshow, which always rotates through the entire collection.

The server stores only processed PNGs and their IDs, so the gallery labels them
`Artwork <id>` rather than using original filenames. Changing editor
settings does not change existing gallery items. The preview colors are
approximate, not calibrated representations of the physical panel.

## Local deployment and previews

- PIN mode runs over HTTP on a trusted home LAN. Don't expose it to the
  internet or guest Wi-Fi. The optional HTTPS account mode still allows
  guest browsing.
- **Lock** clears the editor and hides Frame and Gallery until you unlock again.
- The slideshow changes only the browser preview. The Pi server manages
  [panel rotation](../README.md#timed-album-rotation) independently.
- The editor checks encoded dimensions before decoding. The browser may still
  decode the full-size photo temporarily before resizing it.

The **Frame** view controls physical playback. **Shuffle** saves the playback
mode on the Pi; **Reshuffle upcoming** only mixes the photos still in the
current queue. Neither changes the photo shown, the interval, or cooldown.
The browser preview slideshow is unaffected.

**Edit** in the Gallery shows all photos in the same thumbnail grid, so
you can move photos across page boundaries. Drag a photo by holding it
(press and hold first on touch screens) or use **Move up** and **Move down**.
The order stays in the browser until **Save**; removals with **×** apply right
away, even if you then choose **Cancel**. Pagination returns after saving or
cancelling. Moving photos is available only when the server runs the frame;
without it, Edit only removes photos.

## Optional browser regression tests

The frontend itself still needs no npm packages. The regression suite uses
Node.js, Playwright, and headless Chromium as development-only tools. For
example, install them outside the repository and run from the repository root:

```sh
npm install --prefix /tmp/opencode/inkhibit-ui-tests --no-audit --no-fund playwright
node /tmp/opencode/inkhibit-ui-tests/node_modules/playwright/cli.js install chromium
NODE_PATH=/tmp/opencode/inkhibit-ui-tests/node_modules node web/tests/pagination.cjs
NODE_PATH=/tmp/opencode/inkhibit-ui-tests/node_modules node web/tests/pin.cjs
```

The test starts its own local server with mock auth, album, and frame APIs. It
covers guest browsing, first-run setup, sign-in and expiry, frame controls, listing, upload bytes,
deletion, API errors, large IDs, pagination, browser slideshow
playback, and mobile layouts. It never contacts physical hardware. To use an
existing Chromium binary, set `INKHIBIT_CHROMIUM` to its path.
`pin.cjs` starts the real hardware-free server in `build-tests/` and checks
setup, protected image loading, tab isolation, reload, and lock.
