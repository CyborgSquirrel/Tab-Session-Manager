import browser from "webextension-polyfill";
import browserInfo from "browser-info";
import log from "loglevel";
import { getSettings } from "src/settings/settings";
import { queryTabGroups, isEnabledTabGroups } from "../common/tabGroups";
import { updateSession, loadCurrentSession, saveSession } from "./save";
import getSessions from "./getSessions";
import { applySessionTitlePrefix } from "./windowTitle.js";

const logDir = "background/track";

const setTrackingInfo = async (trackingWindows, isTracking) => {
  await browser.storage.session.set({ trackingInfo: { trackingWindows, isTracking } });
};

export const getTrackingInfo = async () => {
  return (
    (await browser.storage.session.get("trackingInfo")).trackingInfo || {
      trackingWindows: [],
      isTracking: false
    }
  );
};

export const setLastFocusedWindowId = async lastFocusedWindowId => {
  log.log(logDir, "setLastFocusedWindowId()", lastFocusedWindowId);
  await browser.storage.session.set({ lastFocusedWindowId });
};

const getLastFocusedWindowId = async () => {
  return (
    (await browser.storage.session.get("lastFocusedWindowId")).lastFocusedWindowId ||
    browser.windows.WINDOW_ID_NONE
  );
};

export const updateTrackingSession = async tempSession => {
  const { trackingWindows, isTracking } = await getTrackingInfo();
  if (!isTracking) return;

  for (const { sessionId, originalWindowId, openedWindowId } of trackingWindows) {
    if (!tempSession.windows[openedWindowId]) continue;
    log.info(logDir, "updateTrackingSession()");

    let trackedSession = await getSessions(sessionId);
    if (!trackedSession) continue;

    //Replace windows / windowsInfo
    delete trackedSession.windows[originalWindowId];
    delete trackedSession.windowsInfo[originalWindowId];
    trackedSession.windows[openedWindowId] = tempSession.windows[openedWindowId];
    trackedSession.windowsInfo[openedWindowId] = tempSession.windowsInfo[openedWindowId];

    // Update windows / tabs number
    trackedSession.windowsNumber = Object.keys(trackedSession.windows).length;
    trackedSession.tabsNumber = 0;
    for (const win of Object.values(trackedSession.windows)) {
      trackedSession.tabsNumber += Object.keys(win).length;
    }

    //Update Group Information
    if (isEnabledTabGroups && getSettings("saveTabGroupsV2")) {
      const filteredWindows = Object.values(trackedSession.windowsInfo).filter(
        window => window.type === "normal"
      );
      const tabGroups = await Promise.all(
        filteredWindows.map(window =>
          queryTabGroups({
            windowId: window.id
          })
        )
      );
      const filteredTabGroups = tabGroups
        .flat()
        .filter(tabGroup =>
          Object.keys(trackedSession.windows).includes(String(tabGroup.windowId))
        );
      if (filteredTabGroups.length > 0) trackedSession.tabGroups = filteredTabGroups;
    }

    await updateSession(trackedSession);
  }
};

let _isLocked = false;
const waitLock = async () => {
  while (_isLocked) {
    return new Promise(resolve =>
      setTimeout(() => {
        resolve(waitLock());
      }, 10)
    );
  }
};

export const startTracking = async (sessionId, originalWindowId, openedWindowId) => {
  // トラッキングセッションに複数ウィンドウが含まれる場合、trackingInfoの取得と更新が競合しすべて反映されないためロックを取る
  if (_isLocked) await waitLock();
  _isLocked = true;

  let { trackingWindows, isTracking } = await getTrackingInfo();
  // 同一のトラッキングセッションが複数開かれた際に、最後に開かれたもののみ追跡する
  trackingWindows = trackingWindows.filter(
    x => x.openedWindowId != originalWindowId && x.originalWindowId != originalWindowId
  );
  trackingWindows.push({ sessionId, originalWindowId, openedWindowId });

  if (!isTracking) {
    isTracking = true;
    setLastFocusedWindowId(openedWindowId);
  }

  await setTrackingInfo(trackingWindows, isTracking);
  _isLocked = false;
  await updateTrackingStatus();
  log.log(logDir, "startTracking()", {
    sessionId,
    originalWindowId,
    openedWindowId,
    trackingWindows
  });
};

// The window listeners are registered when the background script starts (see background.js),
// because Firefox drops listeners added later when it unloads the idle background script.
export const handleTrackingFocusChanged = async windowId => {
  const { isTracking } = await getTrackingInfo();
  if (isTracking) await setLastFocusedWindowId(windowId);
};

export const handleCreateWindow = async window => {
  if (!getSettings("shouldTrackNewWindow")) return;
  const { isTracking } = await getTrackingInfo();
  if (!isTracking) return;

  // trackingWindowsから開かれたウィンドウのみをトラッキングセッションに追加する
  const lastFocusedWindowId = await getLastFocusedWindowId();
  const { trackingWindows } = await getTrackingInfo();
  const focusedWindow = trackingWindows.find(
    x => x.openedWindowId == lastFocusedWindowId || x.originalWindowId == lastFocusedWindowId
  );

  log.log(logDir, "handleCreateWindow()", {
    window,
    lastFocusedWindowId,
    trackingWindows,
    focusedWindow
  });
  if (!focusedWindow || lastFocusedWindowId == browser.windows.WINDOW_ID_NONE) return;

  await startTracking(focusedWindow.sessionId, window.id, window.id);
  const session = await getSessions(focusedWindow.sessionId);
  if (session) applySessionTitlePrefix(window.id, session);
};

export const endTrackingByWindowClose = async removedWindowId => {
  let { trackingWindows, isTracking } = await getTrackingInfo();
  if (!isTracking) return;
  trackingWindows = trackingWindows.filter(x => x.openedWindowId != removedWindowId);
  await setTrackingInfo(trackingWindows, isTracking);
  await finalizeEndTracking();
};

export const endTrackingBySessionId = async sessionId => {
  let { trackingWindows, isTracking } = await getTrackingInfo();
  trackingWindows = trackingWindows.filter(x => x.sessionId != sessionId);
  await setTrackingInfo(trackingWindows, isTracking);
  await finalizeEndTracking();
};

export const endTrackingByWindowDelete = async (sessionId, windowId) => {
  let { trackingWindows, isTracking } = await getTrackingInfo();
  trackingWindows = trackingWindows.filter(
    x =>
      !(
        x.sessionId == sessionId &&
        (x.originalWindowId == windowId || x.openedWindowId == windowId)
      )
  );
  await setTrackingInfo(trackingWindows, isTracking);
  await finalizeEndTracking();
};

const finalizeEndTracking = async () => {
  let { trackingWindows, isTracking } = await getTrackingInfo();
  if (trackingWindows.length == 0) {
    isTracking = false;
    await setTrackingInfo(trackingWindows, isTracking);
  }
  await updateTrackingStatus();
  log.info(logDir, "endTracking()", trackingWindows);
};

// Drops windows that were closed without endTrackingByWindowClose noticing
const removeClosedTrackingWindows = async () => {
  if (_isLocked) await waitLock();
  _isLocked = true;
  try {
    const { trackingWindows, isTracking } = await getTrackingInfo();
    if (!isTracking) return;
    const openWindowIds = (await browser.windows.getAll()).map(window => window.id);
    const openTrackingWindows = trackingWindows.filter(x =>
      openWindowIds.includes(x.openedWindowId)
    );
    if (openTrackingWindows.length == trackingWindows.length) return;
    log.info(logDir, "removeClosedTrackingWindows()", trackingWindows, openTrackingWindows);
    await setTrackingInfo(openTrackingWindows, openTrackingWindows.length > 0);
  } finally {
    _isLocked = false;
  }
};

export const updateTrackingStatus = async () => {
  await removeClosedTrackingWindows();
  const { trackingWindows } = await getTrackingInfo();
  browser.runtime
    .sendMessage({
      message: "updateTrackingStatus",
      trackingSessions: trackingWindows.map(x => x.sessionId)
    })
    .catch(() => {});
};

// If the session's window is being tracked and is already open, return its window ID
export const getOpenedTrackingWindowId = async (sessionId, windowId) => {
  const { trackingWindows } = await getTrackingInfo();
  const trackingWindow = trackingWindows.find(
    x =>
      x.sessionId == sessionId && (x.originalWindowId == windowId || x.openedWindowId == windowId)
  );
  if (!trackingWindow) return null;

  try {
    await browser.windows.get(trackingWindow.openedWindowId);
    return trackingWindow.openedWindowId;
  } catch (e) {
    return null;
  }
};

// Saves the window as a new tracking session and starts tracking it
export const trackWindow = async (windowId, name) => {
  log.log(logDir, "trackWindow()", windowId, name);
  const session = await loadCurrentSession(name, ["_tracking"], "saveOnlyCurrentWindow", windowId);
  const savedSession = await saveSession(session);
  await startTracking(savedSession.id, String(windowId), windowId);
  applySessionTitlePrefix(windowId, savedSession);
  return savedSession;
};

// Opens an empty window and tracks it as a new session
export const newTrackingSession = async name => {
  // Keeps the new window from being added to the tracking session of the focused window
  await setLastFocusedWindowId(browser.windows.WINDOW_ID_NONE);
  const window = await browser.windows.create({});
  return trackWindow(window.id, name);
};

export const isTrackingSession = tags => {
  return tags.includes("_tracking");
};
