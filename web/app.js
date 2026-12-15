"use strict";

function initTheme() {
  const storageKey = "inkhibit-theme";
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const toggles = document.querySelectorAll("[data-theme-toggle]");
  const normalize = (value) => value === "light" || value === "dark" ? value : "system";
  let preference = "system";
  try {
    preference = normalize(localStorage.getItem(storageKey));
  } catch {
    // Theme still works for the current page if browser storage is unavailable.
  }

  function apply() {
    const theme = preference === "system"
      ? (systemTheme.matches ? "dark" : "light") : preference;
    document.documentElement.dataset.theme = theme;
    const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
    for (const toggle of toggles) {
      toggle.setAttribute("aria-label", label);
      toggle.title = label;
    }
  }

  for (const toggle of toggles) {
    toggle.addEventListener("click", () => {
      preference = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(storageKey, preference);
      } catch {
        // Keep the current selection even if it cannot be saved.
      }
      apply();
    });
  }
  systemTheme.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    preference = normalize(event.newValue);
    apply();
  });
  apply();
}

initTheme();

const WIDTH = 600;
const HEIGHT = 400;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 64_000_000;
const MAX_SOURCE_SIDE = 16_384;
const MAX_EDITOR_SIDE = 2_400;
const MAX_IMAGE_HEADER_BYTES = 2 * 1024 * 1024;
const ALBUM_URL = "/api/album";
const FRAME_URL = "/api/frame";

// Approximate preview colors, not calibrated measurements of the panel.
const PALETTE = [
  [21, 21, 21],
  [255, 255, 255],
  [229, 188, 53],
  [185, 64, 56],
  [56, 92, 149],
  [82, 116, 90],
];

const fileInput = document.querySelector("#file-input");
const chooseButton = document.querySelector("#choose-file");
const dropzone = document.querySelector("#dropzone");
const canvas = document.querySelector("#preview");
const emptyState = document.querySelector("#empty-state");
const fitSelect = document.querySelector("#fit");
const cropHint = document.querySelector("#crop-hint");
const cropControls = document.querySelector("#crop-controls");
const cropZoomInput = document.querySelector("#crop-zoom");
const cropZoomValue = document.querySelector("#crop-zoom-value");
const resetCropButton = document.querySelector("#reset-crop");
const ditherSelect = document.querySelector("#dither");
const saveButton = document.querySelector("#save-preview");
const feedback = document.querySelector("#feedback");
const artworkName = document.querySelector("#artwork-name");
const artworkDetails = document.querySelector("#artwork-details");
const loginScreen = document.querySelector("#login-screen");
const loginForm = document.querySelector("#login-form");
const loginButton = document.querySelector("#sign-in");
const loginTitle = document.querySelector("#login-title");
const loginUsername = document.querySelector("#login-username");
const loginUsernameField = document.querySelector("#login-username-field");
const setupName = document.querySelector("#setup-name");
const setupNameField = document.querySelector("#setup-name-field");
const setupPasswordHelp = document.querySelector("#setup-password-help");
const loginPassword = document.querySelector("#login-password");
const rememberMe = document.querySelector("#remember-me");
const loginSubmit = document.querySelector("#login-submit");
const loginFeedback = document.querySelector("#login-feedback");
const authFeedback = document.querySelector("#auth-feedback");
const adminControls = [...document.querySelectorAll("[data-admin]")];
const logoutButton = document.querySelector("#logout");
const mainView = document.querySelector("#gallery-app");
const pageHeader = document.querySelector("body > header");
const pageFooter = document.querySelector("body > footer");
const pinScreen = document.querySelector("#pin-screen");
const pinTitle = document.querySelector("#pin-title");
const pinForm = document.querySelector("#pin-form");
const pinInput = document.querySelector("#pin-input");
const pinDots = document.querySelector("#pin-dots");
const pinLabel = document.querySelector("#pin-label");
const pinHint = document.querySelector("#pin-hint");
const pinFeedback = document.querySelector("#pin-feedback");
const pinDone = document.querySelector("#pin-done");
const pinBack = document.querySelector("#pin-back");
const pinKeys = document.querySelector("#pin-keys");
const addButton = document.querySelector("#add-to-gallery");
const collectionGrid = document.querySelector("#collection-grid");
const collectionCount = document.querySelector("#collection-count");
const collectionPreview = document.querySelector("#collection-preview");
const collectionEmpty = document.querySelector("#collection-empty");
const collectionListEmpty = document.querySelector("#collection-list-empty");
const collectionName = document.querySelector("#collection-current-name");
const collectionDetails = document.querySelector("#collection-current-details");
const galleryFeedback = document.querySelector("#gallery-feedback");
const refreshAlbumButton = document.querySelector("#refresh-album");
const frameStatusText = document.querySelector("#frame-status");
const panelStatusText = document.querySelector("#panel-status");
const framePreview = document.querySelector("#frame-preview");
const framePreviewEmpty = document.querySelector("#frame-preview-empty");
const galleryPreviewPanel = document.querySelector("#gallery-preview-panel");
const viewUpload = document.querySelector("#view-upload");
const appViews = [...document.querySelectorAll(".app-view")];
const viewNavLinks = [...document.querySelectorAll(".view-nav a")];
const frameSchedule = document.querySelector("#frame-schedule");
const framePrevious = document.querySelector("#frame-previous");
const frameNext = document.querySelector("#frame-next");
const frameCancel = document.querySelector("#frame-cancel");
const frameChangeStatus = document.querySelector("#frame-change-status");
const frameSettings = document.querySelector("#frame-settings");
const frameInterval = document.querySelector("#frame-interval");
const frameUnit = document.querySelector("#frame-unit");
const frameSave = document.querySelector("#frame-save");
const frameFeedback = document.querySelector("#frame-feedback");
const frameShuffle = document.querySelector("#frame-shuffle");
const frameShuffleState = document.querySelector("#frame-shuffle-state");
const frameReshuffle = document.querySelector("#frame-reshuffle");
const frameShuffleFeedback = document.querySelector("#frame-shuffle-feedback");
const slideshowButton = document.querySelector("#slideshow-toggle");
const slideshowInterval = document.querySelector("#slideshow-interval");
const slideshowStatus = document.querySelector("#slideshow-status");
const deleteDialog = document.querySelector("#delete-dialog");
const deleteDescription = document.querySelector("#delete-description");
const collectionPagination = document.querySelector("#collection-pagination");
const paginationSummary = document.querySelector("#pagination-summary");
const paginationRange = document.querySelector("#pagination-range");
const firstPageButton = document.querySelector("#page-first");
const previousPageButton = document.querySelector("#page-previous");
const nextPageButton = document.querySelector("#page-next");
const lastPageButton = document.querySelector("#page-last");
const pageNumbers = document.querySelector("#page-numbers");
const pageJumpForm = document.querySelector("#page-jump-form");
const pageJumpInput = document.querySelector("#page-jump");
const reorderButton = document.querySelector("#reorder-album");
const reorderPanel = document.querySelector("#reorder-panel");
const reorderList = document.querySelector("#reorder-list");
const reorderSave = document.querySelector("#reorder-save");
const reorderCancel = document.querySelector("#reorder-cancel");
const reorderActions = reorderPanel.querySelector(".reorder-actions");
const reorderHelp = document.querySelector("#reorder-help");
const REORDER_HELP = reorderHelp.textContent;
const viewNav = document.querySelector(".view-nav");

const context = canvas.getContext("2d");

// Only the small processing canvas is read back into JavaScript.
const processingCanvas = document.createElement("canvas");
processingCanvas.width = WIDTH;
processingCanvas.height = HEIGHT;

const processingContext = processingCanvas.getContext("2d", {
  willReadFrequently: true,
});

let sourceImage = null;
// Crop positions and limits are measured in output-canvas pixels.
let cropOffsetX = 0;
let cropOffsetY = 0;
let cropZoom = 1;
let cropLimitX = 0;
let cropLimitY = 0;
let cropDrag = null;
let cropFrame = null;
let sourceName = "";
let latestRequest = 0;
let loadingImage = false;
let previewReady = false;
let albumAction = null;
let albumReady = false;
let signedIn = false;
let pinMode = false;
let pinToken = null;
let draftPin = null;
let pinLength = 0;
let authChecked = false;
let sessionVersion = 0;
let selectedArtworkId = null;
let pendingDeleteId = null;
let slideshowTimer = null;
let nextChangeAt = 0;
let collectionPage = 1;
let frameStatus = null;
let frameUnavailable = "Checking frame status…";
let authAvailable = false;
let setupRequired = false;
let usernameRequired = false;
let authFormSetup = false;
let authFormUsername = false;
let authBusy = false;
let authVersion = 0;
let frameReading = false;
let frameSending = null;
let frameRequestVersion = 0;
let frameAwaitingQueue = false;
let frameCancellation = null;
let frameChangeFeedback = "";
let shuffleFeedback = "";
let shuffleFeedbackError = false;
let frameIntervalInitialized = false;
// Album order as saved on the frame, or null without a rotation worker.
let frameOrder = null;
// The frame order covers exactly the loaded album.
let frameOrderSynced = false;
// IDs being arranged in Edit mode; null otherwise.
let reorderDraft = null;
let reorderSaving = false;
// Whether a photo was removed during the current Edit session.
let reorderRemoved = false;
// False when the frame's order is unavailable; Edit then only removes photos.
let reorderMovable = false;
let reorderDrag = null;
let orderCheckVersion = 0;
const LONG_PRESS_MS = 350;

// The server owns the album. This is a browser snapshot of its IDs.
const collection = [];
const ARTWORKS_PER_PAGE = 24;

function syncSignOut() {
  logoutButton.disabled = authBusy || reorderSaving || Boolean(frameSending)
    || albumAction === "upload" || albumAction === "delete";
}

function syncEditorControls() {
  const ready = signedIn && previewReady && !loadingImage;
  const canEditAlbum = signedIn && albumReady && albumAction === null;
  saveButton.disabled = !ready;
  addButton.disabled = !ready || !canEditAlbum;
  addButton.textContent = albumAction === "upload" ? "Adding artwork…" : "Add to gallery ＋";
  refreshAlbumButton.disabled = albumAction !== null || reorderDraft !== null;
  reorderButton.hidden = !signedIn || !albumReady || collection.length === 0 || reorderDraft !== null;
  reorderButton.disabled = albumAction !== null;
  reorderSave.disabled = reorderCancel.disabled = reorderSaving || albumAction !== null;
  syncSignOut();
  collectionGrid.setAttribute("aria-busy", String(albumAction !== null));
  reorderList.setAttribute("aria-busy", String(albumAction !== null || reorderSaving));
  for (const button of reorderList.querySelectorAll(".remove-artwork")) {
    button.disabled = !canEditAlbum || reorderSaving;
  }
  fitSelect.disabled = !signedIn || loadingImage || !sourceImage;
  ditherSelect.disabled = fitSelect.disabled;
  chooseButton.disabled = !signedIn;

  const canZoom = ready && fitSelect.value === "cover";
  const canPan = canZoom && (cropLimitX > 0 || cropLimitY > 0);
  if (!canPan) endCropDrag();
  canvas.classList.toggle("crop-enabled", canPan);
  canvas.tabIndex = canPan ? 0 : -1;
  if (canPan) {
    canvas.setAttribute("aria-describedby", "crop-hint");
  } else {
    canvas.removeAttribute("aria-describedby");
  }
  cropHint.hidden = !canPan;
  cropControls.hidden = !canZoom;
  cropZoomInput.disabled = !canZoom;
  resetCropButton.disabled = !canZoom;
}

function setFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle("error", isError);
}

function setGalleryFeedback(message, isError = false) {
  galleryFeedback.textContent = message;
  galleryFeedback.classList.toggle("error", isError);
}

function isAlbumId(id) {
  return typeof id === "string" && /^[1-9][0-9]{0,19}$/.test(id)
    && (id.length < 20 || id <= "18446744073709551615");
}

function albumArtwork(id) {
  return { id, name: `Artwork ${id}`, url: `${ALBUM_URL}/${id}` };
}

async function albumRequest(url, options = {}) {
  const modifying = options.method && options.method !== "GET";
  const headers = new Headers(options.headers);
  if (modifying) headers.set("X-Inkhibit-Admin", "1");
  const token = pinToken;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, {
    cache: "no-store", signal: AbortSignal.timeout(15000), ...options, headers,
    credentials: pinMode ? "omit" : "same-origin",
  });
  if (pinMode && token !== pinToken) throw new Error("The frame is locked.");
  if (token && response.status === 401 && !url.startsWith("/api/auth")) {
    lockPin("Session expired. Enter your PIN to unlock.");
    throw new Error("The frame is locked.");
  }
  if (!pinMode && modifying && !url.startsWith("/api/auth/") && response.status === 401) {
    ++authVersion;
    setAdmin(false);
    authFeedback.textContent = "Your session expired. Sign in to make changes.";
    throw new Error("Sign in again to make changes.");
  }
  return response;
}

// Protected image bytes use the same header as other reads. Do not put a
// token in image URLs. Fetch thumbnails only as they approach the viewport.
const protectedImages = new Map();
const imageObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    imageObserver.unobserve(entry.target);
    const source = protectedImages.get(entry.target);
    if (source) void loadProtectedImage(entry.target, source);
  }
}, { rootMargin: "200px" });

function clearArtworkImage(image) {
  const source = protectedImages.get(image);
  if (source) {
    imageObserver.unobserve(image);
    source.abort.abort();
    if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
    protectedImages.delete(image);
  }
  image.removeAttribute("src");
}

function setArtworkImage(image, url, lazy = false) {
  if (!pinMode) {
    if (url) image.src = url;
    else image.removeAttribute("src");
    return;
  }
  clearArtworkImage(image);
  if (!url || !pinToken) return;
  const source = { url, abort: new AbortController(), objectUrl: null };
  protectedImages.set(image, source);
  if (lazy) imageObserver.observe(image);
  else void loadProtectedImage(image, source);
}

async function loadProtectedImage(image, source) {
  try {
    const response = await albumRequest(source.url, {
      signal: AbortSignal.any([source.abort.signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw new Error("Could not load artwork.");
    const blob = await response.blob();
    if (protectedImages.get(image) !== source) return;
    source.objectUrl = URL.createObjectURL(blob);
    image.src = source.objectUrl;
  } catch {
    if (protectedImages.get(image) === source) image.dispatchEvent(new Event("error"));
  }
}

function artworkImageUrl(image) {
  return pinMode ? protectedImages.get(image)?.url ?? null : image.getAttribute("src");
}

function clearArtworkImagesWithin(container) {
  if (!pinMode) return;
  for (const image of container.querySelectorAll("img")) clearArtworkImage(image);
}

function showView({ focus = false } = {}) {
  const id = window.location.hash.slice(1);
  const active = appViews.find((view) => view.id === id && (signedIn || id !== "add-photo")) ?? appViews[0];
  for (const view of appViews) view.hidden = view !== active;
  for (const link of viewNavLinks) {
    if (link.hash === `#${active.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (focus) {
    active.querySelector("h1").focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-view-link]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey
      || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (window.location.hash !== link.hash) window.history.pushState(null, "", link.hash);
  showView({ focus: true });
});
window.addEventListener("hashchange", () => showView({ focus: true }));

framePreview.addEventListener("load", () => {
  framePreview.hidden = false;
  framePreviewEmpty.hidden = true;
});
framePreview.addEventListener("error", () => {
  framePreview.hidden = true;
  framePreviewEmpty.hidden = false;
  framePreviewEmpty.querySelector("p").textContent = "Preview unavailable for the artwork shown on the frame.";
});

function renderPanelStatus(status) {
  panelStatusText.hidden = !status;
  if (!status) return;

  const ms = status.cooldownRemainingMs;
  let remaining = "";
  if (Number.isFinite(ms) && ms > 0) {
    const seconds = Math.ceil(ms / 1000);
    remaining = ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`;
  }
  const label = status.phase === "refreshing" ? "Refreshing"
    : status.phase === "cooldown" ? `Refresh queued${remaining}`
    : status.panel === "cooldown" ? `Cooling down${remaining}`
    : status.panel === "ready" ? "Ready to refresh"
    : status.panel === "recovery" ? "Busy or awaiting recovery cooldown"
    : "Readiness unavailable";
  panelStatusText.textContent = `Panel: ${label}`;
  panelStatusText.classList.toggle("panel-ready",
    status.panel === "ready" && !status.busy
      && status.phase !== "cooldown" && status.phase !== "refreshing");
}

function renderFrameChange(status) {
  const requesting = frameSending === "next" || frameSending === "previous";
  const cancelling = frameSending === "cancel" || frameCancellation !== null;
  const canCancel = Boolean(status?.canCancel);
  frameCancel.hidden = !signedIn || cancelling || !(requesting || frameAwaitingQueue || canCancel);
  frameCancel.disabled = frameCancel.hidden || !canCancel || Boolean(frameSending);

  const progress = requesting ? (frameSending === "next" ? "Requesting next photo…" : "Requesting previous photo…")
    : cancelling ? (status ? "Cancelling…" : "Waiting for the frame to confirm cancellation…")
    : frameChangeFeedback === "cancel-conflict"
      ? (status?.phase === "refreshing" ? "Too late to cancel. The panel is refreshing." : "The pending change could no longer be cancelled.")
    : status?.phase === "cooldown" ? "Refresh queued."
    : status?.phase === "refreshing" ? "Refreshing…"
    : frameChangeFeedback || (status?.phase === "preparing" ? "Preparing frame update…" : "");
  const message = progress;
  if (frameChangeStatus.textContent !== message) frameChangeStatus.textContent = message;
}

function renderFrame() {
  syncSignOut();
  const status = frameStatus;
  const previewUrl = isAlbumId(status?.displayed) ? albumArtwork(status.displayed).url : null;
  if (artworkImageUrl(framePreview) !== previewUrl) {
    framePreview.hidden = true;
    framePreviewEmpty.hidden = false;
    framePreviewEmpty.querySelector("p").textContent = previewUrl
      ? "Loading frame preview…" : "No frame preview available.";
    if (previewUrl) {
      framePreview.alt = `Artwork ${status.displayed} · last shown on the frame`;
      setArtworkImage(framePreview, previewUrl);
    } else {
      clearArtworkImage(framePreview);
      framePreview.alt = "";
    }
  }
  renderPanelStatus(status);
  renderFrameChange(status);
  const ready = signedIn && status?.ready;
  const canNavigate = ready && !status.busy && !frameSending && !frameCancellation;
  framePrevious.disabled = !canNavigate || !status.canPrevious;
  frameNext.disabled = !canNavigate || !status.canNext;
  frameInterval.disabled = frameUnit.disabled = !ready;
  frameSave.disabled = !ready || frameSending;
  const canSetShuffle = ready && typeof status.shuffle === "boolean"
    && !status.shufflePending && !frameSending;
  frameShuffle.setAttribute("aria-pressed", String(status?.shuffle === true));
  frameShuffleState.textContent = typeof status?.shuffle === "boolean"
    ? (status.shuffle ? ": On" : ": Off") : "";
  frameShuffle.disabled = !canSetShuffle;
  frameReshuffle.disabled = !canSetShuffle || !status.shuffle || !status.canReshuffle;
  const shuffleMessage = status?.shufflePending ? "Shuffle change queued." : shuffleFeedback;
  if (frameShuffleFeedback.textContent !== shuffleMessage) frameShuffleFeedback.textContent = shuffleMessage;
  frameShuffleFeedback.classList.toggle("error", !status?.shufflePending && shuffleFeedbackError);
  const displayed = status?.displayed ? `On the frame: Artwork ${status.displayed}.` : "No album artwork shown yet.";
  const message = !status ? frameUnavailable
    : status.error ? `${displayed} The frame reported an error. Check the server log.`
    : !status.ready ? "The frame is starting…" : displayed;
  if (frameStatusText.textContent !== message) frameStatusText.textContent = message;
  frameSchedule.hidden = !status?.ready;
  if (status?.ready) {
    const units = [...frameUnit.options].reverse();
    const unit = units.find((option) => status.intervalSeconds % Number(option.value) === 0);
    const amount = unit ? status.intervalSeconds / Number(unit.value) : status.intervalSeconds;
    const next = status.manualOnly ? (signedIn ? " Automatic rotation is paused. Use Next or Previous to change the frame." : " Automatic rotation is paused.")
      : status.nextChange === null ? ""
        : ` Next scheduled change: ${new Date(status.nextChange * 1000).toLocaleString()}.`;
    const pending = status.intervalPending ? " Interval change queued." : "";
    frameSchedule.textContent = `Interval: ${amount} ${unit ? unit.textContent.toLowerCase() : "seconds"}.${next}${pending}`;
    if (!frameIntervalInitialized) {
      frameIntervalInitialized = true;
      frameUnit.value = unit?.value ?? "60";
      frameInterval.value = unit ? amount : Math.ceil(amount / 60);
    }
  }
}

async function loadFrame() {
  if (!authChecked || (pinMode && !pinToken) || frameReading || frameSending) return;
  const version = frameRequestVersion;
  const stale = () => version !== frameRequestVersion;
  frameReading = true;
  try {
    const response = await albumRequest(FRAME_URL);
    if (stale()) return;
    if (!response.ok) {
      frameStatus = null;
      frameAwaitingQueue = false;
      frameUnavailable = response.status === 404
        ? "Frame controls are unavailable on this server."
        : "Could not load frame status.";
    } else {
      const status = await response.json();
      if (stale()) return;
      frameStatus = status;
      if (status.phase !== "preparing" || !status.busy) frameAwaitingQueue = false;
      if (frameCancellation && !status.canCancel) {
        if (status.phase === "refreshing") {
          frameChangeFeedback = "Could not confirm cancellation. The panel is refreshing.";
          frameCancellation = null;
        } else if (!status.busy) {
          frameChangeFeedback = status.ready && !status.error && status.displayed === frameCancellation.displayed
            ? (status.displayed ? "Change cancelled. The current photo stayed on the frame."
              : "Change cancelled. The panel stayed unchanged.")
            : "Could not confirm cancellation. Check frame status.";
          frameCancellation = null;
        }
      }
    }
  } catch {
    if (stale()) return;
    frameStatus = null;
    frameAwaitingQueue = false;
    frameUnavailable = "Could not reach the frame server.";
  } finally {
    frameReading = false;
    renderFrame();
    if (version !== frameRequestVersion && !frameSending) void loadFrame();
  }
}

function setFrameFeedback(message, error = false) {
  frameFeedback.textContent = message;
  frameFeedback.classList.toggle("error", error);
}

async function sendFrameCommand(command, body = "") {
  if (!signedIn || frameSending || !frameStatus) return;
  const isInterval = command === "interval";
  const isShuffle = command === "shuffle" || command === "reshuffle";
  const isSetting = isInterval || isShuffle;
  if (isShuffle && (frameStatus.shufflePending
    || (command === "reshuffle" && !frameStatus.canReshuffle))) return;
  if (command === "cancel" ? !frameStatus.canCancel || frameCancellation
    : !frameStatus.ready || (!isSetting && (frameStatus.busy || frameCancellation))) return;
  const session = sessionVersion;
  const displayed = frameStatus.displayed;
  ++frameRequestVersion;
  frameSending = command;
  const feedback = (message, error = false) => {
    if (isInterval) setFrameFeedback(message, error);
    else if (isShuffle) {
      shuffleFeedback = message;
      shuffleFeedbackError = error;
    } else frameChangeFeedback = message;
  };
  feedback(isSetting ? "Sending request…" : "");
  renderFrame();
  try {
    const response = await albumRequest(`${FRAME_URL}/${command}`, {
      method: "POST",
      headers: { "X-Inkhibit-Frame": "1", "Content-Type": "text/plain" },
      body,
    });
    if (session !== sessionVersion) return;
    if (response.status === 202) {
      const waitingForUpdate = frameStatus.phase === "cooldown" || frameStatus.phase === "refreshing";
      if (command === "cancel") {
        frameStatus.canCancel = false;
        frameCancellation = { displayed };
      } else if (isInterval) {
        setFrameFeedback(waitingForUpdate
          ? "Interval queued; applies after the pending update ends."
          : "Interval change accepted.");
      } else if (isShuffle) {
        frameStatus.shufflePending = true;
        frameStatus.busy = true;
        feedback(command === "shuffle" ? "Shuffle change accepted." : "Reshuffle request accepted.");
      } else {
        frameStatus.busy = true;
        frameStatus.phase = "preparing";
        frameAwaitingQueue = true;
      }
    } else if (response.status === 409) {
      if (command === "cancel") frameStatus.canCancel = false;
      feedback(command === "cancel" ? "cancel-conflict"
        : "The frame is busy or that action is not available.", true);
    } else if (response.status === 400) {
      feedback(isInterval ? "Enter an interval of at least 3 minutes that fits the frame clock."
        : "The frame refused the request (HTTP 400).", true);
    } else {
      feedback(`The frame refused the request (HTTP ${response.status}).`, true);
    }
  } catch {
    if (session === sessionVersion) {
      feedback("Could not confirm the request. Check frame status before trying again.", true);
    }
  } finally {
    if (session === sessionVersion) {
      frameSending = null;
      renderFrame();
      void loadFrame();
    }
  }
}

framePrevious.addEventListener("click", () => void sendFrameCommand("previous"));
frameNext.addEventListener("click", () => void sendFrameCommand("next"));
frameCancel.addEventListener("click", () => void sendFrameCommand("cancel"));
frameShuffle.addEventListener("click", () => {
  void sendFrameCommand("shuffle", frameStatus?.shuffle ? "off" : "on");
});
frameReshuffle.addEventListener("click", () => void sendFrameCommand("reshuffle"));
frameSettings.addEventListener("submit", (event) => {
  event.preventDefault();
  const seconds = frameInterval.valueAsNumber * Number(frameUnit.value);
  if (!Number.isSafeInteger(seconds) || seconds < 180) {
    setFrameFeedback("Enter a whole number of minutes, hours, days, or months, totaling at least 3 minutes.", true);
    return;
  }
  void sendFrameCommand("interval", String(seconds));
});

function albumError(response, action) {
  if (response.status === 403) return "Album access was refused. Open the gallery at an address printed by the server.";
  if (response.status === 404 && action !== "remove") {
    return "The album is unavailable. Start inkhibit-server with --album-root to use the gallery.";
  }
  if (response.status === 404) return "This artwork is no longer in the album. Refresh the album to see the latest list.";
  if (response.status === 413) return "The processed PNG exceeds the 2 MiB upload limit.";
  if (response.status === 400 || response.status === 415) return "The server did not accept this image. Try preparing it again.";
  return `Could not ${action}. The server returned HTTP ${response.status}.`;
}

async function loadAlbum() {
  if (!authChecked || (pinMode && !pinToken) || albumAction !== null) return;
  const requestToken = pinToken;
  albumAction = "load";
  setGalleryFeedback("Loading the album…");
  syncEditorControls();
  try {
    const response = await albumRequest(ALBUM_URL);
    if (!response.ok) throw new Error(albumError(response, "load the album"));
    const data = await response.json().catch(() => null);
    const ids = data?.images;
    if (!Array.isArray(ids) || !ids.every(isAlbumId) || new Set(ids).size !== ids.length) {
      throw new Error("The server returned an invalid album list.");
    }
    const order = await loadFrameOrder();
    if (pinMode && requestToken !== pinToken) return;
    frameOrder = order;
    const rank = new Map((order ?? []).map((id, index) => [id, index]));
    const known = new Set(ids);
    frameOrderSynced = order !== null && order.length === ids.length
      && order.every((id) => known.has(id));
    // Show the frame's order; images it has not picked up yet go last.
    const sorted = ids.map((id, index) => [rank.get(id) ?? (order?.length ?? 0) + index, id])
      .sort((a, b) => a[0] - b[0]).map(([, id]) => id);
    collection.length = 0;
    for (const id of sorted) collection.push(albumArtwork(id));
    if (!ids.includes(selectedArtworkId)) selectedArtworkId = sorted[0] ?? null;
    if (artworkImageUrl(collectionPreview) && collectionPreview.complete && !collectionPreview.naturalWidth) {
      clearArtworkImage(collectionPreview);
    }
    albumReady = true;
    setGalleryFeedback("Album loaded.");
  } catch (error) {
    if (pinMode && requestToken !== pinToken) return;
    albumReady = false;
    setGalleryFeedback(error instanceof TypeError || error.name === "TimeoutError"
      ? "Could not reach the album. Use Refresh album to try again."
      : error.message, true);
  } finally {
    if (!pinMode || requestToken === pinToken) {
      albumAction = null;
      renderCollection();
    }
  }
}

refreshAlbumButton.addEventListener("click", () => void loadAlbum());

// Returns the frame's album order, or null if this server has no frame.
async function loadFrameOrder() {
  try {
    const response = await albumRequest(`${FRAME_URL}/order`);
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    const ids = data?.images;
    if (!Array.isArray(ids) || !ids.every(isAlbumId) || new Set(ids).size !== ids.length) return null;
    return ids;
  } catch {
    return null;
  }
}

function nearestColor(red, green, blue) {
  let closest = PALETTE[0];
  let smallestDistance = Infinity;

  for (const color of PALETTE) {
    const distance =
      (red - color[0]) ** 2 +
      (green - color[1]) ** 2 +
      (blue - color[2]) ** 2;

    if (distance < smallestDistance) {
      smallestDistance = distance;
      closest = color;
    }
  }

  return closest;
}

function clamp(value) {
  return Math.max(0, Math.min(255, value));
}

function quantize(imageData, useDithering) {
  const pixels = imageData.data;

  // Two error rows avoid allocating a full-size floating-point image.
  let currentErrors = new Float32Array((WIDTH + 2) * 3);
  let nextErrors = new Float32Array((WIDTH + 2) * 3);

  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const pixelOffset = (y * WIDTH + x) * 4;
      const errorOffset = (x + 1) * 3;
      const channels = [];

      for (let channel = 0; channel < 3; channel++) {
        channels[channel] = clamp(
          pixels[pixelOffset + channel] +
            (useDithering ? currentErrors[errorOffset + channel] : 0)
        );
      }

      const color = nearestColor(...channels);

      for (let channel = 0; channel < 3; channel++) {
        pixels[pixelOffset + channel] = color[channel];

        if (useDithering) {
          const error = channels[channel] - color[channel];
          const offset = errorOffset + channel;

          currentErrors[offset + 3] += error * (7 / 16);
          nextErrors[offset - 3] += error * (3 / 16);
          nextErrors[offset] += error * (5 / 16);
          nextErrors[offset + 3] += error * (1 / 16);
        }
      }

      pixels[pixelOffset + 3] = 255;
    }

    [currentErrors, nextErrors] = [nextErrors, currentErrors];
    nextErrors.fill(0);
  }

  return imageData;
}

function renderPreview() {
  if (!sourceImage) return;

  const { drawable, originalWidth, originalHeight } = sourceImage;
  const imageWidth = drawable.width;
  const imageHeight = drawable.height;
  const cropping = fitSelect.value === "cover";
  const scaleFunction = cropping ? Math.max : Math.min;
  const scale = scaleFunction(WIDTH / imageWidth, HEIGHT / imageHeight);
  const drawWidth = cropping ? Math.max(WIDTH, imageWidth * scale) * cropZoom : imageWidth * scale;
  const drawHeight = cropping ? Math.max(HEIGHT, imageHeight * scale) * cropZoom : imageHeight * scale;
  const centerX = (WIDTH - drawWidth) / 2;
  const centerY = (HEIGHT - drawHeight) / 2;
  cropLimitX = cropping && (cropZoom > 1 || imageWidth * HEIGHT > imageHeight * WIDTH) ? -centerX : 0;
  cropLimitY = cropping && (cropZoom > 1 || imageWidth * HEIGHT < imageHeight * WIDTH) ? -centerY : 0;
  if (cropping) {
    cropOffsetX = clampCropOffset(cropOffsetX, cropLimitX);
    cropOffsetY = clampCropOffset(cropOffsetY, cropLimitY);
  }

  // White also provides the background for transparent PNGs.
  processingContext.fillStyle = "#ffffff";
  processingContext.fillRect(0, 0, WIDTH, HEIGHT);
  processingContext.imageSmoothingEnabled = true;
  processingContext.imageSmoothingQuality = "high";

  processingContext.drawImage(
    drawable,
    centerX + (cropping ? cropOffsetX : 0),
    centerY + (cropping ? cropOffsetY : 0),
    drawWidth,
    drawHeight
  );

  const imageData = processingContext.getImageData(0, 0, WIDTH, HEIGHT);
  const useDithering = ditherSelect.value === "floyd-steinberg";

  context.putImageData(quantize(imageData, useDithering), 0, 0);

  canvas.hidden = false;
  emptyState.hidden = true;
  previewReady = true;
  syncEditorControls();

  const treatment = useDithering ? "Dithered" : "Nearest color";
  artworkDetails.textContent =
    `${originalWidth} × ${originalHeight} original · ${treatment} · Six-color preview`;
}

function clampCropOffset(offset, limit) {
  return Math.max(-limit, Math.min(limit, offset));
}

function moveCrop(dx, dy) {
  const x = clampCropOffset(cropOffsetX + dx, cropLimitX);
  const y = clampCropOffset(cropOffsetY + dy, cropLimitY);
  if (x === cropOffsetX && y === cropOffsetY) return;

  cropOffsetX = x;
  cropOffsetY = y;
  scheduleCropPreview();
}

function scheduleCropPreview() {
  if (cropFrame === null) {
    cropFrame = window.requestAnimationFrame(() => {
      cropFrame = null;
      renderPreview();
    });
  }
}

function updateCropZoom(zoom) {
  cropZoom = zoom;
  cropZoomInput.value = String(zoom);
  const label = `${zoom}×`;
  cropZoomValue.textContent = label;
  cropZoomInput.setAttribute("aria-valuetext", label);
}

function resetCrop() {
  cropOffsetX = 0;
  cropOffsetY = 0;
  updateCropZoom(1);
}

function flushCropPreview() {
  if (cropFrame === null) return;
  window.cancelAnimationFrame(cropFrame);
  cropFrame = null;
  renderPreview();
}

function endCropDrag() {
  if (cropDrag === null) return;
  const { id } = cropDrag;
  cropDrag = null;
  canvas.classList.remove("crop-dragging");
  if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

// Read encoded dimensions before asking the browser to decode. JPEG stores
// them in a start-of-frame segment; PNG stores them in its first chunk.
function encodedDimensions(header, type) {
  const view = new DataView(header);
  if (type === "image/png") {
    if (view.byteLength < 24 || view.getUint32(0) !== 0x89504e47
        || view.getUint32(4) !== 0x0d0a1a0a || view.getUint32(8) !== 13
        || view.getUint32(12) !== 0x49484452) return null;
    return [view.getUint32(16), view.getUint32(20)];
  }

  if (view.byteLength < 2 || view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 1 < view.byteLength && view.getUint8(offset) === 0xff) {
    // Markers may be preceded by extra 0xff fill bytes.
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 2 >= view.byteLength) return null;
    const marker = view.getUint8(offset++);
    if (marker === 0x00 || marker === 0xd8 || marker === 0xd9 || marker === 0xda) return null;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) return null;
      return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    offset += length;
  }
  return null;
}

function imageTooLarge(width, height) {
  return width > MAX_SOURCE_SIDE || height > MAX_SOURCE_SIDE || width * height > MAX_SOURCE_PIXELS;
}

function resizeForEditor(image, scale) {
  if (scale === 1) return image;
  const resized = document.createElement("canvas");
  resized.width = Math.max(1, Math.round(image.naturalWidth * scale));
  resized.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const editorContext = resized.getContext("2d");
  editorContext.imageSmoothingQuality = "high";
  // HTMLImageElement applies the photo's orientation before drawing.
  editorContext.drawImage(image, 0, 0, resized.width, resized.height);
  return resized;
}

async function loadFile(file) {
  if (!file || !signedIn) return;

  const request = ++latestRequest;
  loadingImage = false;
  syncEditorControls();

  if (!["image/jpeg", "image/png"].includes(file.type)) {
    setFeedback("Please choose a JPG or PNG image.", true);
    return;
  }

  if (file.size > MAX_BYTES) {
    setFeedback("Please choose an image smaller than 20 MB.", true);
    return;
  }

  loadingImage = true;
  syncEditorControls();
  setFeedback("Preparing your artwork…");

  let objectUrl;
  const largeImageMessage = "This image is too large to open. Choose an image up to 64 megapixels and 16,384 pixels on each side.";
  try {
    const header = await file.slice(0, MAX_IMAGE_HEADER_BYTES).arrayBuffer();
    if (request !== latestRequest) return;
    const dimensions = encodedDimensions(header, file.type);
    if (!dimensions || dimensions.some((side) => side === 0)) throw new Error("Invalid image dimensions");
    if (imageTooLarge(...dimensions)) {
      setFeedback(largeImageMessage, true);
      return;
    }

    objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.src = objectUrl;
    await image.decode();

    // Prevent a slower previous selection from replacing a newer one.
    if (request !== latestRequest) return;

    const { naturalWidth: originalWidth, naturalHeight: originalHeight } = image;
    if (!originalWidth || !originalHeight) throw new Error("Invalid decoded image dimensions");
    if (imageTooLarge(originalWidth, originalHeight)) {
      setFeedback(largeImageMessage, true);
      return;
    }

    const scale = Math.min(1, MAX_EDITOR_SIDE / Math.max(originalWidth, originalHeight));
    sourceImage = { drawable: resizeForEditor(image, scale), originalWidth, originalHeight };
    resetCrop();
    sourceName = file.name.replace(/\.[^.]+$/, "") || "Artwork";
    artworkName.textContent = sourceName;

    renderPreview();
    setFeedback(scale < 1 ? "Resized for editing. Your original has not left this browser."
      : "Preview ready. Your image has not left this browser.");
  } catch {
    if (request !== latestRequest) return;

    setFeedback("This image could not be opened. Try another JPG or PNG.", true);
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);

    if (request === latestRequest) {
      loadingImage = false;
      syncEditorControls();
    }
  }
}

chooseButton.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  void loadFile(fileInput.files[0]);
  fileInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("dragging");
  });
}

dropzone.addEventListener("dragleave", (event) => {
  if (!dropzone.contains(event.relatedTarget)) {
    dropzone.classList.remove("dragging");
  }
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("dragging");

  const files = event.dataTransfer.files;

  if (files.length !== 1) {
    setFeedback("Please drop one image at a time.", true);
    return;
  }

  void loadFile(files[0]);
});

fitSelect.addEventListener("change", () => {
  endCropDrag();
  renderPreview();
});
ditherSelect.addEventListener("change", renderPreview);

cropZoomInput.addEventListener("input", () => {
  if (cropZoomInput.disabled) return;
  endCropDrag();
  const zoom = cropZoomInput.valueAsNumber;
  // Keep the subject under the frame center in place until an edge is reached.
  cropOffsetX *= zoom / cropZoom;
  cropOffsetY *= zoom / cropZoom;
  updateCropZoom(zoom);
  scheduleCropPreview();
});

canvas.addEventListener("pointerdown", (event) => {
  flushCropPreview();
  if (!canvas.classList.contains("crop-enabled") || cropDrag !== null || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  cropDrag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.classList.add("crop-dragging");
});

function trackCropDrag(event) {
  if (cropDrag?.id !== event.pointerId) return;
  const { width, height } = canvas.getBoundingClientRect();
  if (width > 0 && height > 0) {
    moveCrop(
      (event.clientX - cropDrag.x) * WIDTH / width,
      (event.clientY - cropDrag.y) * HEIGHT / height
    );
  }
  cropDrag.x = event.clientX;
  cropDrag.y = event.clientY;
}

canvas.addEventListener("pointermove", trackCropDrag);
canvas.addEventListener("pointerup", (event) => {
  if (cropDrag?.id !== event.pointerId) return;
  trackCropDrag(event);
  endCropDrag();
  flushCropPreview();
});
for (const eventName of ["pointercancel", "lostpointercapture"]) {
  canvas.addEventListener(eventName, (event) => {
    if (cropDrag?.id === event.pointerId) endCropDrag();
  });
}

canvas.addEventListener("keydown", (event) => {
  if (!canvas.classList.contains("crop-enabled")) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const step = event.shiftKey ? 1 : 10;
  switch (event.key) {
    case "ArrowLeft": moveCrop(-step, 0); break;
    case "ArrowRight": moveCrop(step, 0); break;
    case "ArrowUp": moveCrop(0, -step); break;
    case "ArrowDown": moveCrop(0, step); break;
    default: return;
  }
  event.preventDefault();
});

resetCropButton.addEventListener("click", () => {
  endCropDrag();
  resetCrop();
  scheduleCropPreview();
  flushCropPreview();
});

saveButton.addEventListener("click", () => {
  if (!signedIn || !previewReady || loadingImage) return;
  flushCropPreview();

  const filename = sourceName.replace(/[^a-z0-9_-]/gi, "-");
  const currentSession = sessionVersion;

  canvas.toBlob((blob) => {
    if (!signedIn || currentSession !== sessionVersion) return;

    if (!blob) {
      setFeedback("Could not save the preview. Please try again.", true);
      return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${filename || "artwork"}-inkhibit-preview.png`;
    document.body.append(link);
    link.click();
    link.remove();

    // Give the browser time to start the download before releasing the URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
});

function setAdmin(value) {
  if (value !== signedIn) {
    signedIn = value;
    sessionVersion++;
    if (!value) {
      if (deleteDialog.open) deleteDialog.close("cancel");
      reorderSaving = false;
      orderCheckVersion++;
      if (reorderDraft !== null) leaveReorder();
      // An in-flight frame command may have rejected an expired session.
      frameSending = frameCancellation = null;
      frameAwaitingQueue = false;
      frameChangeFeedback = shuffleFeedback = "";
      shuffleFeedbackError = false;
      setFrameFeedback("");
      latestRequest++;
      loadingImage = false;
      if (cropFrame !== null) window.cancelAnimationFrame(cropFrame);
      cropFrame = null;
      sourceImage = null;
      sourceName = "";
      previewReady = false;
      viewUpload.hidden = canvas.hidden = true;
      emptyState.hidden = false;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      processingContext.clearRect(0, 0, WIDTH, HEIGHT);
      artworkName.textContent = "Untitled, for now";
      artworkDetails.textContent = "Your artwork will appear here.";
      setFeedback("Originals stay in your browser. Only the processed PNG is uploaded.");
      if (location.hash === "#add-photo") history.replaceState(null, "", "#frame");
    }
  }
  for (const control of adminControls) control.hidden = !signedIn;
  mainView.hidden = viewNav.hidden = !authChecked || (pinMode && !signedIn);
  pinScreen.hidden = !pinMode || signedIn;
  pageHeader.hidden = pageFooter.hidden = !pinScreen.hidden;
  loginButton.textContent = setupRequired ? "Set up account" : "Sign in";
  loginButton.hidden = pinMode || signedIn;
  logoutButton.textContent = pinMode ? "Lock" : "Sign out";
  logoutButton.hidden = !signedIn;
  showView();
  syncEditorControls();
  renderFrame();
}

function expectedPinLength() {
  return setupRequired ? (draftPin?.length ?? 0) : pinLength;
}

function renderPinDots() {
  const entered = pinInput.value.length;
  const slots = expectedPinLength() || Math.max(4, entered);
  while (pinDots.children.length < slots) pinDots.append(document.createElement("span"));
  while (pinDots.children.length > slots) pinDots.lastElementChild.remove();
  for (const [index, dot] of [...pinDots.children].entries()) {
    dot.classList.toggle("filled", index < entered);
  }
}

function renderPinPrompt(message = "", focus = true) {
  const confirming = draftPin !== null;
  const expected = expectedPinLength();
  pinTitle.textContent = setupRequired ? "Set up PIN" : "Unlock Inkhibit";
  pinHint.textContent = confirming ? "Enter the same PIN again."
    : setupRequired ? "Choose a PIN of 4–12 digits, then tap Done."
    : expected ? "Enter your PIN to open your frame." : "Enter your PIN, then tap Done.";
  pinLabel.textContent = confirming ? "Confirm PIN" : "PIN";
  pinInput.maxLength = expected || 12;
  pinBack.hidden = !confirming;
  pinDone.hidden = Boolean(expected);
  pinFeedback.textContent = message;
  pinInput.value = "";
  renderPinDots();
  if (focus) {
    window.scrollTo({ top: 0, behavior: "instant" });
    pinInput.focus({ preventScroll: true });
  }
}

function pinEdited() {
  renderPinDots();
  pinFeedback.textContent = "";
  if (pinInput.value.length === expectedPinLength() && pinInput.value.length > 0) {
    pinForm.requestSubmit();
  }
}

function enterPinKey(key) {
  if (authBusy) return;
  const start = pinInput.selectionStart ?? pinInput.value.length;
  const end = pinInput.selectionEnd ?? start;
  const next = key === "Backspace" && start === end ? Math.max(0, start - 1) : start;
  const text = key === "Backspace" ? "" : key;
  if (pinInput.value.length - (end - next) + text.length > pinInput.maxLength) return;
  pinInput.setRangeText(text, next, end, "end");
  pinEdited();
}

pinKeys.addEventListener("click", (event) => {
  const key = event.target.closest("[data-pin-key]");
  if (key) enterPinKey(key.dataset.pinKey);
});

pinForm.addEventListener("keydown", (event) => {
  if (event.target === pinInput && event.key === "Enter") {
    event.preventDefault();
    if (!pinDone.hidden && !authBusy) pinForm.requestSubmit();
    return;
  }
  if (event.target === pinInput || event.altKey || event.ctrlKey || event.metaKey) return;
  if (/^[0-9]$/.test(event.key) || event.key === "Backspace") {
    event.preventDefault();
    enterPinKey(event.key);
  }
});

pinInput.addEventListener("input", () => {
  const cleaned = pinInput.value.replace(/[^0-9]/g, "");
  if (pinInput.value !== cleaned) pinInput.value = cleaned;
  pinEdited();
});

pinBack.addEventListener("click", () => {
  if (authBusy) return;
  draftPin = null;
  renderPinPrompt();
});

pinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (authBusy || !pinMode || signedIn) return;
  const pin = pinInput.value;
  const expected = expectedPinLength();
  if (expected && pin.length !== expected) return;
  if (!/^[0-9]{4,12}$/.test(pin)) {
    pinFeedback.textContent = "Enter 4–12 digits.";
    pinInput.focus();
    return;
  }
  if (setupRequired && draftPin === null) {
    draftPin = pin;
    renderPinPrompt();
    return;
  }
  if (setupRequired && draftPin !== pin) {
    renderPinPrompt("PINs don't match.");
    return;
  }

  authBusy = pinInput.readOnly = true;
  pinKeys.inert = true;
  ++authVersion;
  let statusChanged = false;
  try {
    const response = await albumRequest(setupRequired ? "/api/auth/setup" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "text/plain" }, body: pin,
    });
    if (response.status !== 200) {
      statusChanged = response.status === 409;
      renderPinPrompt(statusChanged ? "PIN setup status changed. Try again."
        : response.status === 401 ? "Incorrect PIN."
        : response.status === 429 ? "Too many attempts. Wait a minute and try again."
        : "Could not unlock Inkhibit. Try again.");
      return;
    }
    const { token } = await response.json();
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) throw new Error("Invalid session");
    pinToken = token;
    pinLength = pin.length;
    draftPin = null;
    pinInput.value = pinFeedback.textContent = "";
    renderPinDots();
    setupRequired = false;
    setAdmin(true);
    showView({ focus: true });
    void loadAlbum();
    void loadFrame();
  } catch {
    renderPinPrompt("Could not reach the server. Try again.");
  } finally {
    authBusy = pinInput.readOnly = pinKeys.inert = false;
    if (statusChanged) {
      draftPin = null;
      await loadAuth();
      if (pinMode && !signedIn) renderPinPrompt("PIN setup status changed. Try again.");
    }
    syncEditorControls();
  }
});

function lockPin(message = "") {
  ++authVersion;
  ++frameRequestVersion;
  pinToken = null;
  draftPin = null;
  frameStatus = null;
  frameIntervalInitialized = false;
  for (const image of protectedImages.keys()) clearArtworkImage(image);
  pauseSlideshow();
  collection.length = 0;
  selectedArtworkId = null;
  collectionPage = 1;
  albumReady = false;
  if (albumAction === "load") albumAction = null;
  setAdmin(false);
  renderCollection();
  renderPinPrompt(message);
}

async function loadAuth() {
  if (authBusy) return;
  const version = ++authVersion;
  try {
    const response = await albumRequest("/api/auth");
    if (!response.ok) return;
    const data = await response.json();
    if (version !== authVersion) return;
    const firstCheck = !authChecked;
    const wasSetupRequired = setupRequired;
    const previousPinLength = pinLength;
    authChecked = true;
    pinMode = data.mode === "pin";
    authAvailable = data.available === true;
    setupRequired = authAvailable && data.setupRequired === true;
    pinLength = pinMode && Number.isInteger(data.pinLength) && data.pinLength >= 4 && data.pinLength <= 12
      ? data.pinLength : 0;
    usernameRequired = authAvailable && data.usernameRequired === true;
    const expired = signedIn && data.signedIn !== true;
    if (pinMode && expired) {
      lockPin("Session expired. Enter your PIN to unlock.");
      return;
    }
    setAdmin(data.signedIn === true);
    if (pinMode && !signedIn && (firstCheck || wasSetupRequired !== setupRequired || previousPinLength !== pinLength)) {
      if (loginScreen.open) loginScreen.close();
      draftPin = null;
      renderPinPrompt();
    }
    if (firstCheck && (!pinMode || signedIn)) {
      void loadAlbum();
      void loadFrame();
    }
    if (expired) authFeedback.textContent = "Your session expired. Sign in to make changes.";
  } catch {
    // Keep the last known status on a temporary connection failure.
  }
}

function showAuthForm() {
  authFormSetup = setupRequired;
  authFormUsername = setupRequired || usernameRequired;
  const label = authFormSetup ? "Set up account" : "Sign in";
  loginTitle.textContent = loginSubmit.textContent = label;
  setupNameField.hidden = !setupRequired;
  setupName.disabled = setupNameField.hidden;
  setupName.required = !setupName.disabled;
  setupPasswordHelp.hidden = !setupRequired;
  loginUsernameField.hidden = !authFormUsername;
  loginUsername.disabled = !authFormUsername;
  loginUsername.required = authFormUsername;
  loginPassword.autocomplete = setupRequired ? "new-password" : "current-password";
  loginPassword.minLength = setupRequired ? 12 : 1;
  loginSubmit.disabled = !authAvailable;
  return authFormSetup ? setupName : authFormUsername ? loginUsername : loginPassword;
}

loginButton.addEventListener("click", async () => {
  if (loginScreen.open) return;
  loginForm.reset();
  authFeedback.textContent = "";
  loginFeedback.textContent = "Checking sign-in availability…";
  const firstField = showAuthForm();
  loginSubmit.disabled = true;
  loginScreen.showModal();
  firstField.focus();
  await loadAuth();
  if (!loginScreen.open) return;
  if (signedIn) { loginScreen.close(); return; }
  const field = showAuthForm();
  if (field !== firstField) field.focus();
  loginFeedback.textContent = !authChecked ? "Could not reach the server. Reload and try again."
    : authAvailable ? "" : "Admin access is available only on the configured HTTPS address.";
});

document.querySelector("#login-cancel").addEventListener("click", () => {
  if (!authBusy) loginScreen.close();
});
loginScreen.addEventListener("cancel", (event) => {
  if (authBusy) event.preventDefault();
});
loginScreen.addEventListener("close", () => loginForm.reset());

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!authAvailable || authBusy || pinMode) return;
  authBusy = loginSubmit.disabled = true;
  ++authVersion;
  const creating = authFormSetup;
  loginFeedback.textContent = creating ? "Setting up account…" : "Signing in…";
  const fields = [rememberMe.checked ? "1" : "0"];
  if (authFormUsername) fields.push(loginUsername.value);
  if (creating) fields.push(setupName.value.trim());
  fields.push(loginPassword.value);
  let accountChanged = false;
  try {
    const response = await albumRequest(creating ? "/api/auth/setup" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "text/plain" },
      body: fields.join("\n"),
    });
    if (response.status !== 204) {
      accountChanged = response.status === 409;
      loginFeedback.textContent = accountChanged ? "Account status changed. Try again."
        : response.status === 401 ? (authFormUsername ? "Incorrect username or password." : "Incorrect password.")
        : response.status === 429 ? "Too many attempts. Wait a minute and try again."
        : creating && response.status === 400 ? "Check the display name, username, and password, then try again."
        : creating ? "Could not set up the account. Try again."
        : "Could not sign in. Check the HTTPS address and try again.";
      loginPassword.select();
      return;
    }
    if (creating) {
      setupRequired = false;
      usernameRequired = true;
    }
    setAdmin(true);
    loginScreen.close();
  } catch {
    loginFeedback.textContent = "Could not reach the server. Try again.";
  } finally {
    authBusy = false;
    if (accountChanged) {
      loginForm.reset();
      await loadAuth();
      if (loginScreen.open && !signedIn) showAuthForm().focus();
      if (loginScreen.open && signedIn) loginScreen.close();
    } else {
      loginSubmit.disabled = false;
    }
    syncEditorControls();
    if (signedIn) logoutButton.focus({ preventScroll: true });
  }
});

logoutButton.addEventListener("click", async () => {
  if (logoutButton.disabled) return;
  if (pinMode) {
    void albumRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
    lockPin();
    return;
  }
  authBusy = true;
  ++authVersion;
  syncEditorControls();
  try {
    const response = await albumRequest("/api/auth/logout", { method: "POST" });
    if (response.status !== 204) throw new Error("Sign-out failed");
    setAdmin(false);
    authFeedback.textContent = "";
    loginButton.focus({ preventScroll: true });
  } catch {
    authFeedback.textContent = "Could not sign out. Try again.";
  } finally {
    authBusy = false;
    syncEditorControls();
  }
});

function intervalMilliseconds() {
  return Math.max(180, Number(slideshowInterval.value) || 300) * 1000;
}

function updateSlideshowStatus() {
  if (slideshowTimer === null) {
    slideshowStatus.textContent = collection.length < 2
      ? "Add two artworks to start a slideshow."
      : "Slideshow paused. Take your time.";
    return;
  }

  const remaining = Math.max(0, Math.ceil((nextChangeAt - Date.now()) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");
  slideshowStatus.textContent = `Playing in this browser · next piece in ${minutes}:${seconds}`;
}

function pauseSlideshow() {
  if (slideshowTimer !== null) {
    window.clearInterval(slideshowTimer);
    slideshowTimer = null;
  }

  slideshowButton.textContent = "Start slideshow";
  slideshowButton.setAttribute("aria-pressed", "false");
  updateSlideshowStatus();
}

function updateSelection() {
  const selected = collection.find((artwork) => artwork.id === selectedArtworkId);
  collectionPreview.hidden = !selected;
  collectionEmpty.hidden = Boolean(selected);

  if (selected) {
    // Avoid reloading the same image during unrelated gallery changes.
    if (artworkImageUrl(collectionPreview) !== selected.url) {
      setArtworkImage(collectionPreview, selected.url);
    }
    collectionPreview.alt = `Six-color preview of ${selected.name}`;
    collectionName.textContent = selected.name;
    collectionDetails.textContent = "Saved to the album · Browser preview";
  } else {
    clearArtworkImage(collectionPreview);
    collectionPreview.alt = "";
    collectionName.textContent = "A space for something beautiful";
    collectionDetails.textContent = albumReady
      ? "Your collection is waiting to begin."
      : "The album has not been loaded.";
  }

  for (const card of collectionGrid.children) {
    const isSelected = card.dataset.artworkId === selectedArtworkId;
    card.classList.toggle("selected", isSelected);
    card.querySelector(".artwork-pick").setAttribute("aria-pressed", String(isSelected));
    card.querySelector(".selection-label").textContent = isSelected ? "Previewing" : "In collection";
  }
}

collectionPreview.addEventListener("error", () => {
  if (artworkImageUrl(collectionPreview)) {
    collectionDetails.textContent = "Could not load this preview. Refresh the album to check whether it is still available.";
  }
});

function selectArtwork(id) {
  if (!collection.some((artwork) => artwork.id === id)) return;
  selectedArtworkId = id;
  galleryPreviewPanel.open = true;

  if (slideshowTimer !== null) {
    nextChangeAt = Date.now() + intervalMilliseconds();
  }

  updateSelection();
  updateSlideshowStatus();
  // The selected card can be several rows below the preview, especially on a phone.
  const previewToggle = galleryPreviewPanel.querySelector("summary");
  previewToggle.focus({ preventScroll: true });
  previewToggle.scrollIntoView({ block: "nearest" });
}

function requestDelete(id) {
  const artwork = collection.find((item) => item.id === id);
  if (!signedIn || !albumReady || albumAction !== null || reorderSaving || reorderDrag || !artwork) return;

  // Keep the artwork and confirmation stable while the dialog is open.
  pauseSlideshow();
  pendingDeleteId = id;
  deleteDescription.textContent = `“${artwork.name}” will be removed from the server album right away. Cancelling Edit will not bring it back. Your original file will not be changed.`;
  deleteDialog.returnValue = "cancel";
  deleteDialog.showModal();
}

function collectionPageCount() {
  return Math.max(1, Math.ceil(collection.length / ARTWORKS_PER_PAGE));
}

function renderPagination() {
  const totalPages = collectionPageCount();
  collectionPagination.hidden = collection.length === 0;
  paginationSummary.textContent = `Page ${collectionPage} of ${totalPages} · ${collection.length} artwork${collection.length === 1 ? "" : "s"}`;
  const firstArtwork = (collectionPage - 1) * ARTWORKS_PER_PAGE + 1;
  const lastArtwork = Math.min(collectionPage * ARTWORKS_PER_PAGE, collection.length);
  paginationRange.textContent = collection.length === 0
    ? "No artworks yet."
    : `Showing ${firstArtwork}–${lastArtwork} · ${ARTWORKS_PER_PAGE} per page`;
  firstPageButton.disabled = previousPageButton.disabled = collectionPage === 1;
  lastPageButton.disabled = nextPageButton.disabled = collectionPage === totalPages;
  pageJumpInput.max = totalPages;
  pageJumpInput.value = collectionPage;
  pageJumpInput.setCustomValidity("");
  pageJumpInput.removeAttribute("aria-invalid");
  pageNumbers.replaceChildren();

  // A bounded window of shortcuts, even for collections with many pages.
  const shortcuts = new Set([1, totalPages]);
  const start = collectionPage <= 4 ? 2 : Math.max(2, collectionPage - 1);
  const end = collectionPage >= totalPages - 3
    ? totalPages - 1
    : Math.min(totalPages - 1, Math.max(5, collectionPage + 1));
  const windowStart = collectionPage >= totalPages - 3
    ? Math.max(2, Math.min(start, totalPages - 4))
    : start;

  for (let page = windowStart; page <= end; page++) shortcuts.add(page);

  function appendPageButton(page) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button secondary page-number";
    button.textContent = page;
    button.dataset.page = page;
    button.setAttribute("aria-label", `Page ${page}`);
    button.setAttribute("aria-controls", "collection-grid");
    if (page === collectionPage) button.setAttribute("aria-current", "page");
    pageNumbers.append(button);
  }

  let previous = 0;
  for (const page of [...shortcuts].sort((a, b) => a - b)) {
    if (page - previous === 2) {
      appendPageButton(previous + 1);
    } else if (page - previous > 2) {
      const ellipsis = document.createElement("span");
      ellipsis.className = "pagination-ellipsis";
      ellipsis.textContent = "…";
      ellipsis.setAttribute("aria-hidden", "true");
      pageNumbers.append(ellipsis);
    }
    appendPageButton(page);
    previous = page;
  }
}

function goToCollectionPage(page) {
  if (!Number.isSafeInteger(page) || page < 1 || page > collectionPageCount()) return;
  if (page === collectionPage) return;

  const focusedControl = document.activeElement;
  const focusCurrentPage = pageNumbers.contains(focusedControl);
  collectionPage = page;
  renderCollection();

  // Number shortcuts are recreated; keep keyboard focus inside the navigation.
  if (focusCurrentPage || focusedControl?.disabled) {
    pageNumbers.querySelector('[aria-current="page"]').focus({ preventScroll: true });
  }
}

firstPageButton.addEventListener("click", () => goToCollectionPage(1));
previousPageButton.addEventListener("click", () => goToCollectionPage(collectionPage - 1));
nextPageButton.addEventListener("click", () => goToCollectionPage(collectionPage + 1));
lastPageButton.addEventListener("click", () => goToCollectionPage(collectionPageCount()));
pageNumbers.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (button) goToCollectionPage(Number(button.dataset.page));
});

pageJumpInput.addEventListener("input", () => {
  pageJumpInput.setCustomValidity("");
  pageJumpInput.removeAttribute("aria-invalid");
});

pageJumpForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const page = pageJumpInput.valueAsNumber;
  pageJumpInput.setCustomValidity("");

  if (!Number.isSafeInteger(page) || page < 1 || page > collectionPageCount()) {
    pageJumpInput.setCustomValidity(`Enter a whole page number from 1 to ${collectionPageCount()}.`);
    pageJumpInput.setAttribute("aria-invalid", "true");
    pageJumpInput.reportValidity();
    return;
  }

  pageJumpInput.removeAttribute("aria-invalid");
  goToCollectionPage(page);
  // Normalize valid alternative number representations, including leading zeros.
  pageJumpInput.value = collectionPage;
});

function renderThumbnail(artwork, thumbnail) {
  thumbnail.className = "artwork-pick";
  const image = document.createElement("img");
  setArtworkImage(image, artwork.url, true);
  image.alt = "";
  image.loading = "lazy";
  image.width = WIDTH;
  image.height = HEIGHT;
  image.draggable = false;

  const name = document.createElement("span");
  name.textContent = artwork.name;
  name.title = artwork.name;
  thumbnail.append(image, name);
  return thumbnail;
}

function renderCollection() {
  collectionPage = Math.max(1, Math.min(collectionPage, collectionPageCount()));
  collectionCount.textContent = `${collection.length} artwork${collection.length === 1 ? "" : "s"}`;
  collectionListEmpty.hidden = !albumReady || collection.length > 0;
  clearArtworkImagesWithin(collectionGrid);
  collectionGrid.replaceChildren();

  const start = (collectionPage - 1) * ARTWORKS_PER_PAGE;
  for (const artwork of collection.slice(start, start + ARTWORKS_PER_PAGE)) {
    const card = document.createElement("article");
    card.className = "collection-item";
    card.dataset.artworkId = artwork.id;

    const selectButton = renderThumbnail(artwork, document.createElement("button"));
    selectButton.type = "button";
    selectButton.addEventListener("click", () => selectArtwork(artwork.id));

    const footer = document.createElement("div");
    footer.className = "collection-item-footer";

    const selectionLabel = document.createElement("small");
    selectionLabel.className = "selection-label";

    footer.append(selectionLabel);
    card.append(selectButton, footer);
    collectionGrid.append(card);
  }

  slideshowButton.disabled = collection.length < 2;
  if (collection.length < 2) pauseSlideshow();
  renderPagination();
  const reordering = reorderDraft !== null;
  reorderPanel.hidden = !reordering;
  collectionGrid.hidden = reordering;
  if (reordering) {
    collectionPagination.hidden = true;
    collectionListEmpty.hidden = true;
  }
  updateSelection();
  syncEditorControls();
}

deleteDialog.addEventListener("close", async () => {
  const id = pendingDeleteId;
  pendingDeleteId = null;
  if (!signedIn || !albumReady || albumAction !== null || deleteDialog.returnValue !== "delete") return;

  const index = collection.findIndex((artwork) => artwork.id === id);
  if (index === -1) return;

  const artwork = collection[index];
  albumAction = "delete";
  syncEditorControls();
  setGalleryFeedback(`Removing ${artwork.name}…`);

  try {
    const response = await albumRequest(artwork.url, { method: "DELETE" });
    if (response.status !== 204) throw new Error(albumError(response, "remove"));

    collection.splice(index, 1);
    if (selectedArtworkId === id) {
      selectedArtworkId = collection[Math.min(index, collection.length - 1)]?.id ?? null;
    }
    const restoreFocus = document.activeElement === document.body
      || collectionGrid.contains(document.activeElement)
      || reorderList.contains(document.activeElement);
    // Re-enable the remaining × buttons so one can take focus.
    albumAction = null;
    // In Edit mode the removal is already final; drop it from the draft too.
    let focusTarget = null;
    const draftIndex = reorderDraft?.indexOf(id) ?? -1;
    if (draftIndex !== -1) {
      reorderDraft.splice(draftIndex, 1);
      const removedItem = reorderItem(id);
      if (removedItem) {
        clearArtworkImagesWithin(removedItem);
        removedItem.remove();
      }
      reorderRemoved = true;
      if (reorderDraft.length === 0) {
        leaveReorder();
      } else {
        updateReorderItems();
        const next = reorderDraft[Math.min(draftIndex, reorderDraft.length - 1)];
        focusTarget = reorderItem(next).querySelector(".remove-artwork");
      }
    }
    renderCollection();
    setGalleryFeedback(`${artwork.name} removed from the album.`);
    if (restoreFocus) {
      (focusTarget || collectionGrid.querySelector(".artwork-pick") || document.querySelector("#collection-title"))
        .focus({ preventScroll: true });
    }
  } catch (error) {
    setGalleryFeedback(error instanceof TypeError || error.name === "TimeoutError"
      ? "Could not confirm removal. Refresh the album before trying again."
      : error.message, true);
  } finally {
    albumAction = null;
    syncEditorControls();
  }
});

addButton.addEventListener("click", async () => {
  if (addButton.disabled) return;
  flushCropPreview();

  albumAction = "upload";
  viewUpload.hidden = true;
  syncEditorControls();
  setFeedback("Uploading the processed PNG…");
  setGalleryFeedback("Uploading artwork…");
  try {
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("Could not prepare a PNG. Please try again.");

    const response = await albumRequest(ALBUM_URL, {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: png,
    });
    if (response.status !== 201) throw new Error(albumError(response, "save the artwork"));
    const data = await response.json().catch(() => null);
    if (!isAlbumId(data?.id) || collection.some((artwork) => artwork.id === data.id)) {
      throw new Error("The server returned an unexpected image ID. Refresh the album before uploading again.");
    }

    const artwork = albumArtwork(data.id);
    collection.push(artwork);
    if (selectedArtworkId === null) selectedArtworkId = artwork.id;
    // Reveal the new artwork without changing the selected browser preview.
    collectionPage = collectionPageCount();
    renderCollection();
    setFeedback(`${artwork.name} added to the album.`);
    viewUpload.hidden = false;
    setGalleryFeedback(`${artwork.name} added to the album.`);
  } catch (error) {
    const message = error instanceof TypeError || error.name === "TimeoutError"
      ? "Could not confirm the upload. Refresh the album before uploading again."
      : error.message;
    setFeedback(message, true);
    setGalleryFeedback(message, true);
  } finally {
    albumAction = null;
    syncEditorControls();
  }
});

slideshowButton.addEventListener("click", () => {
  if (collection.length < 2) return;
  if (slideshowTimer !== null) {
    pauseSlideshow();
    return;
  }

  nextChangeAt = Date.now() + intervalMilliseconds();
  slideshowButton.textContent = "Pause slideshow";
  slideshowButton.setAttribute("aria-pressed", "true");

  slideshowTimer = window.setInterval(() => {
    if (Date.now() >= nextChangeAt) {
      const index = collection.findIndex((artwork) => artwork.id === selectedArtworkId);
      selectedArtworkId = collection[(index + 1) % collection.length].id;

      // No rapid catch-up after a suspended or backgrounded tab.
      nextChangeAt = Date.now() + intervalMilliseconds();
      updateSelection();
    }

    updateSlideshowStatus();
  }, 1000);

  updateSlideshowStatus();
});

slideshowInterval.addEventListener("change", () => {
  if (slideshowTimer !== null) nextChangeAt = Date.now() + intervalMilliseconds();
  updateSlideshowStatus();
});

// Edit mode arranges a local draft; the frame's order changes only on Save.
// Removing a photo with × is immediate, as in the dialog's warning.
reorderButton.addEventListener("click", async () => {
  if (!signedIn || reorderButton.disabled || reorderDraft !== null) return;
  const session = sessionVersion;
  await loadAlbum();
  if (session !== sessionVersion || !albumReady || reorderDraft !== null || collection.length === 0) return;
  reorderDraft = collection.map((artwork) => artwork.id);
  reorderRemoved = false;
  // Without a synced frame order, photos can still be removed but not moved.
  reorderMovable = frameOrderSynced;
  reorderHelp.textContent = reorderMovable ? REORDER_HELP : frameOrder === null
    ? "Photos can't be moved because the frame isn't running."
    : "The frame is catching up. Try moving photos again later.";
  renderReorderList();
  renderCollection();
  setGalleryFeedback(reorderMovable
    ? "Drag photos to arrange them, then choose Save."
    : "Photos can be removed, but not moved right now.");
  reorderSave.focus({ preventScroll: true });
});

function renderReorderList() {
  const items = reorderDraft.map((id) => {
    const artwork = albumArtwork(id);
    const item = document.createElement("li");
    item.className = "collection-item reorder-item";
    item.dataset.artworkId = id;
    const thumbnail = renderThumbnail(artwork, document.createElement("div"));
    if (reorderMovable) {
      // The whole card is the drag handle; its buttons keep their own clicks.
      item.addEventListener("pointerdown", startReorderPointer);
      item.addEventListener("contextmenu", (event) => event.preventDefault());
      thumbnail.title = `Drag ${artwork.name}`;
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-artwork";
    remove.textContent = "×";
    remove.title = `Remove ${artwork.name}`;
    remove.setAttribute("aria-label", `Remove ${artwork.name}`);
    remove.addEventListener("click", () => requestDelete(id));

    const footer = document.createElement("div");
    footer.className = "collection-item-footer";
    const position = document.createElement("small");
    position.className = "reorder-position";
    footer.append(position);

    const moves = document.createElement("div");
    moves.className = "reorder-moves";
    for (const [direction, text] of [[-1, "Move up"], [1, "Move down"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `button secondary ${direction < 0 ? "move-up" : "move-down"}`;
      button.textContent = text;
      button.setAttribute("aria-label", `${text}: ${artwork.name}`);
      button.addEventListener("click", () => moveWithButton(id, direction));
      moves.append(button);
    }

    item.append(thumbnail, remove, footer);
    if (reorderMovable) item.append(moves);
    return item;
  });
  reorderList.classList.toggle("remove-only", !reorderMovable);
  clearArtworkImagesWithin(reorderList);
  reorderList.replaceChildren(...items);
  updateReorderItems();
  syncEditorControls();
}

function updateReorderItems() {
  const items = reorderList.querySelectorAll(".reorder-item");
  items.forEach((item, index) => {
    item.querySelector(".reorder-position").textContent = `Position ${index + 1} of ${items.length}`;
    if (!reorderMovable) return;
    item.querySelector(".move-up").disabled = reorderSaving || index === 0;
    item.querySelector(".move-down").disabled = reorderSaving || index === items.length - 1;
  });
}

function reorderItem(id) {
  return [...reorderList.children].find((item) => item.dataset.artworkId === id);
}

// Moves one photo in the draft and the list without rebuilding it.
function moveDraft(id, to) {
  const from = reorderDraft.indexOf(id);
  if (from === -1 || to === from) return false;
  reorderDraft.splice(from, 1);
  reorderDraft.splice(to, 0, id);
  const item = reorderItem(id);
  const items = [...reorderList.querySelectorAll(".reorder-item")].filter((other) => other !== item);
  reorderList.insertBefore(item, items[to] ?? null);
  updateReorderItems();
  setGalleryFeedback(`Artwork ${id} moved to position ${to + 1} of ${reorderDraft.length}. Not saved yet.`);
  return true;
}

function moveWithButton(id, direction) {
  if (reorderSaving || reorderDrag || reorderDraft === null) return;
  const to = reorderDraft.indexOf(id) + direction;
  if (to < 0 || to >= reorderDraft.length) return;
  moveDraft(id, to);
  // Keep focus on the moved photo; at an edge, its other button stays usable.
  const item = reorderItem(id);
  const button = item.querySelector(direction < 0 ? ".move-up" : ".move-down");
  (button.disabled ? item.querySelector(direction < 0 ? ".move-down" : ".move-up") : button)
    .focus({ preventScroll: true });
  item.scrollIntoView({ block: "nearest" });
}

function startReorderPointer(event) {
  if (reorderSaving || reorderDrag || reorderDraft === null || albumAction !== null
    || !event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
  const item = event.currentTarget;
  reorderDrag = {
    item,
    id: item.dataset.artworkId,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    active: false,
    timer: null,
    frame: null,
    target: null,
    marker: null,
  };
  try {
    item.setPointerCapture(event.pointerId);
  } catch {
    // Document listeners still track the pointer without capture.
  }
  if (event.pointerType === "mouse") {
    event.preventDefault();
    activateReorderDrag();
  } else {
    // Touch and pen must hold still first, so swiping keeps scrolling the page.
    reorderDrag.timer = window.setTimeout(activateReorderDrag, LONG_PRESS_MS);
  }
}

function activateReorderDrag() {
  const drag = reorderDrag;
  if (!drag || drag.active) return;
  drag.timer = null;
  drag.active = true;
  // A copy of the thumbnail follows the pointer; the original keeps its slot.
  const box = drag.item.getBoundingClientRect();
  drag.offsetX = drag.startX - box.left;
  drag.offsetY = drag.startY - box.top;
  // Copy the whole card so the grabbed spot stays under the pointer.
  drag.ghost = drag.item.cloneNode(true);
  drag.ghost.className = "collection-item reorder-ghost";
  drag.ghost.removeAttribute("data-artwork-id");
  drag.ghost.removeAttribute("data-drop-side");
  drag.ghost.setAttribute("aria-hidden", "true");
  drag.ghost.inert = true;
  drag.ghost.style.width = `${box.width}px`;
  drag.ghost.style.height = `${box.height}px`;
  document.body.append(drag.ghost);
  moveReorderGhost();
  drag.item.classList.add("dragging");
  reorderList.classList.add("is-dragging");
  navigator.vibrate?.(10);
}

function moveReorderGhost() {
  const drag = reorderDrag;
  if (!drag?.ghost) return;
  drag.ghost.style.transform =
    `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px)`;
}

function updateDropTarget() {
  const drag = reorderDrag;
  if (!drag?.active) return;

  // Find the first card in the pointer's row. Card bottoms are sorted
  // top-to-bottom, so long albums don't require measuring every card.
  const items = reorderList.children;
  let start = 0;
  let end = items.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (drag.y <= items[middle].getBoundingClientRect().bottom) end = middle;
    else start = middle + 1;
  }

  let index = Math.min(start, items.length - 1);
  let before = false;
  if (start < items.length) {
    const rowTop = items[index].getBoundingClientRect().top;
    for (; index < items.length; index++) {
      const box = items[index].getBoundingClientRect();
      if (box.top !== rowTop) {
        index--;
        break;
      }
      if (drag.x < box.left + box.width / 2) {
        before = true;
        break;
      }
    }
    index = Math.min(index, items.length - 1);
  }

  const from = reorderDraft.indexOf(drag.id);
  const slot = index + (before ? 0 : 1);
  drag.target = slot - (slot > from ? 1 : 0);
  // Decorate a card rather than inserting a grid cell that shifts the layout.
  drag.marker?.removeAttribute("data-drop-side");
  drag.marker = drag.target === from ? null : items[index];
  if (drag.marker) drag.marker.dataset.dropSide = before ? "before" : "after";
}

// Scroll while the finger or pointer rests near the top or bottom edge.
function autoScrollReorder() {
  const drag = reorderDrag;
  if (!drag?.active) return;
  const edge = 72;
  const top = Math.max(0, reorderActions.getBoundingClientRect().bottom);
  const navBox = viewNav.getBoundingClientRect();
  const bottom = getComputedStyle(viewNav).position === "fixed" && navBox.top > innerHeight / 2
    ? navBox.top : innerHeight;
  let delta = 0;
  if (drag.y < top + edge) delta = -Math.ceil((top + edge - drag.y) / 6);
  else if (drag.y > bottom - edge) delta = Math.ceil((drag.y - (bottom - edge)) / 6);
  if (delta) {
    window.scrollBy({ top: delta, behavior: "instant" });
    updateDropTarget();
  }
  drag.frame = window.requestAnimationFrame(autoScrollReorder);
}

function endReorderDrag() {
  const drag = reorderDrag;
  if (!drag) return null;
  reorderDrag = null;
  if (drag.timer !== null) window.clearTimeout(drag.timer);
  if (drag.frame !== null) window.cancelAnimationFrame(drag.frame);
  drag.ghost?.remove();
  drag.marker?.removeAttribute("data-drop-side");
  drag.item.classList.remove("dragging");
  reorderList.classList.remove("is-dragging");
  if (drag.item.hasPointerCapture(drag.pointerId)) drag.item.releasePointerCapture(drag.pointerId);
  return drag;
}

document.addEventListener("pointermove", (event) => {
  const drag = reorderDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.active) {
    // Moving before the hold completes is a scroll, not a drag.
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) endReorderDrag();
    return;
  }
  event.preventDefault();
  moveReorderGhost();
  updateDropTarget();
  if (drag.frame === null) drag.frame = window.requestAnimationFrame(autoScrollReorder);
});

document.addEventListener("pointerup", (event) => {
  if (!reorderDrag || event.pointerId !== reorderDrag.pointerId) return;
  const drag = endReorderDrag();
  if (drag.active && drag.target !== null) moveDraft(drag.id, drag.target);
});

document.addEventListener("pointercancel", (event) => {
  if (reorderDrag && event.pointerId === reorderDrag.pointerId) endReorderDrag();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && reorderDrag) {
    endReorderDrag();
    setGalleryFeedback("Drag cancelled.");
  }
});

// Once a hold turns into a drag, stop the page from scrolling under it.
document.addEventListener("touchmove", (event) => {
  if (reorderDrag?.active && event.cancelable) event.preventDefault();
}, { passive: false });

function leaveReorder() {
  endReorderDrag();
  reorderDraft = null;
  reorderRemoved = false;
  clearArtworkImagesWithin(reorderList);
  reorderList.replaceChildren();
  renderCollection();
}

reorderCancel.addEventListener("click", () => {
  if (reorderSaving || reorderDraft === null || albumAction !== null) return;
  const removed = reorderRemoved;
  leaveReorder();
  setGalleryFeedback(removed ? "Order unchanged. Removed photos stay removed." : "Order unchanged.");
  reorderButton.focus({ preventScroll: true });
});

reorderSave.addEventListener("click", async () => {
  if (reorderSaving || reorderDraft === null || albumAction !== null) return;
  endReorderDrag();
  const session = sessionVersion;
  const ids = reorderDraft.slice();
  // Removals are already saved, so an unmoved draft needs no request.
  const current = collection.map((artwork) => artwork.id);
  if (ids.length < 2 || (ids.length === current.length && ids.every((id, index) => id === current[index]))) {
    leaveReorder();
    setGalleryFeedback("Saved. The order is unchanged.");
    reorderButton.focus({ preventScroll: true });
    return;
  }
  const removed = reorderRemoved;
  reorderSaving = true;
  updateReorderItems();
  syncEditorControls();
  setGalleryFeedback("Saving order…");
  try {
    // The frame must drop removed photos before it accepts the new order.
    if (removed) await waitForFrameAlbum(ids, session);
    if (session !== sessionVersion) return;
    const response = await albumRequest(`${FRAME_URL}/order`, {
      method: "POST",
      headers: { "X-Inkhibit-Frame": "1", "Content-Type": "text/plain" },
      body: ids.join(","),
    });
    if (session !== sessionVersion) return;
    if (response.status === 409) {
      throw new Error("The album changed while you were editing. Cancel, then edit again.");
    }
    if (response.status !== 202) {
      throw new Error(`Could not save the order. The server returned HTTP ${response.status}.`);
    }
    reorderSaving = false;
    const byId = new Map(collection.map((artwork) => [artwork.id, artwork]));
    collection.splice(0, collection.length, ...ids.map((id) => byId.get(id) ?? albumArtwork(id)));
    frameOrder = ids;
    leaveReorder();
    setGalleryFeedback("Order saved. The photo on the frame and its schedule stay the same.");
    reorderButton.focus({ preventScroll: true });
    void confirmFrameOrder(ids, session);
  } catch (error) {
    if (session !== sessionVersion) return;
    setGalleryFeedback(error instanceof TypeError || error.name === "TimeoutError"
      ? "Could not confirm the new order. Refresh the album to check it."
      : error.message, true);
  } finally {
    if (session === sessionVersion) {
      reorderSaving = false;
      if (reorderDraft !== null) updateReorderItems();
      syncEditorControls();
    }
  }
});

// Waits up to a minute for the frame's order to hold exactly these photos.
async function waitForFrameAlbum(ids, session) {
  const wanted = new Set(ids);
  const deadline = Date.now() + 60 * 1000;
  while (Date.now() < deadline && session === sessionVersion) {
    try {
      const response = await albumRequest(`${FRAME_URL}/order`);
      const data = response.ok ? await response.json() : null;
      const images = Array.isArray(data?.images) ? data.images : [];
      if (images.length === wanted.size && images.every((id) => wanted.has(id))) return;
    } catch {
      // Keep waiting; the save reports a failure if the frame stays behind.
    }
    await new Promise((resolve) => window.setTimeout(resolve, 1000));
  }
}

// The frame applies a saved order after any pending update. If an upload or
// deletion raced it, the frame drops the request; tell the user.
async function confirmFrameOrder(ids, session) {
  const check = ++orderCheckVersion;
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
    if (session !== sessionVersion || check !== orderCheckVersion) return;
    let data;
    try {
      const response = await albumRequest(`${FRAME_URL}/order`);
      if (!response.ok) continue;
      data = await response.json();
    } catch {
      continue;
    }
    if (session !== sessionVersion || check !== orderCheckVersion) return;
    if (data?.pending) continue;
    // Ignore photos uploaded since the save; they join the end of the order.
    const wanted = new Set(ids);
    const applied = Array.isArray(data?.images) ? data.images.filter((id) => wanted.has(id)) : [];
    const saved = applied.length === ids.length && applied.every((id, index) => id === ids[index]);
    if (!saved && reorderDraft === null) {
      setGalleryFeedback("The album changed before the new order was applied. Review the order and save again.", true);
      void loadAlbum();
    }
    return;
  }
}

showView();
renderCollection();
loginForm.inert = false;
pinForm.inert = false;
void loadAuth();
window.setInterval(loadFrame, 5000);
window.setInterval(loadAuth, 30000);
window.addEventListener("focus", loadAuth);
window.addEventListener("pageshow", (event) => {
  if (event.persisted && pinMode && pinToken) {
    void albumRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
    lockPin();
  }
});
