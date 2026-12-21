import browser from "webextension-polyfill";
import browserInfo from "browser-info";
import log from "loglevel";

const logDir = "background/container";

// Container windows (Firefox only)
// A window can be bound to a container (contextual identity). The binding is stored with
// browser.sessions.setWindowValue so it survives Firefox's own session restore.
// Bound windows get an invisible marker in their title preface so that userChrome.css can
// hide the container color lines of their tabs.
export const isEnabledContainer =
  browserInfo().name == "Firefox" && !!browser.contextualIdentities && !!browser.sessions;

export const CONTAINER_MARKER = "\u2063";
const DEFAULT_COOKIE_STORE_ID = "firefox-default";
const WINDOW_CONTAINER_KEY = "containerCookieStoreId";
const WINDOW_SESSION_KEY = "containerSessionId";
const WINDOW_TITLE_PREFACE_KEY = "titlePreface";

export const getContainerName = async cookieStoreId => {
  if (!cookieStoreId || cookieStoreId == DEFAULT_COOKIE_STORE_ID)
    return browser.i18n.getMessage("noContainerLabel");
  const container = await browser.contextualIdentities.get(cookieStoreId).catch(() => null);
  return container?.name || cookieStoreId;
};

// Returns the session's container if it still exists
export const getSessionContainerId = async session => {
  if (!isEnabledContainer || !session.container) return null;
  const container = await browser.contextualIdentities.get(session.container).catch(() => null);
  return container ? container.cookieStoreId : null;
};

export const getWindowContainerId = async windowId => {
  if (!isEnabledContainer) return null;
  return (
    (await browser.sessions.getWindowValue(windowId, WINDOW_CONTAINER_KEY).catch(() => null)) ||
    null
  );
};

const getWindowSessionId = async windowId => {
  return browser.sessions.getWindowValue(windowId, WINDOW_SESSION_KEY).catch(() => null);
};

export const markContainerWindow = async (windowId, cookieStoreId, sessionId) => {
  if (!isEnabledContainer) return;
  log.log(logDir, "markContainerWindow()", windowId, cookieStoreId, sessionId);
  await browser.sessions.setWindowValue(windowId, WINDOW_CONTAINER_KEY, cookieStoreId);
  await browser.sessions.setWindowValue(windowId, WINDOW_SESSION_KEY, sessionId);
  updateTitlePreface(windowId);
};

export const unmarkContainerWindow = async windowId => {
  if (!isEnabledContainer) return;
  log.log(logDir, "unmarkContainerWindow()", windowId);
  await browser.sessions.removeWindowValue(windowId, WINDOW_CONTAINER_KEY).catch(() => {});
  await browser.sessions.removeWindowValue(windowId, WINDOW_SESSION_KEY).catch(() => {});
  updateTitlePreface(windowId);
};

// Sets the window's title prefix, keeping the container marker
export const setWindowTitlePreface = async (windowId, preface) => {
  preface = preface.replaceAll(CONTAINER_MARKER, "");
  if (isEnabledContainer) {
    await browser.sessions.setWindowValue(windowId, WINDOW_TITLE_PREFACE_KEY, preface);
  }
  updateTitlePreface(windowId, preface);
};

const getFullTitlePreface = async (windowId, preface = null) => {
  if (!isEnabledContainer) return preface || "";
  if (preface === null) {
    preface =
      (await browser.sessions
        .getWindowValue(windowId, WINDOW_TITLE_PREFACE_KEY)
        .catch(() => null)) || "";
  }
  const containerId = await getWindowContainerId(windowId);
  return (containerId ? CONTAINER_MARKER : "") + preface;
};

const updateTitlePreface = async (windowId, preface = null) => {
  const titlePreface = await getFullTitlePreface(windowId, preface);
  // タブがloading中だとtitlePrefaceのセットに失敗するため読み込めるまで繰り返す
  for (let count = 0; count < 20; count++) {
    const isUpdated = await browser.windows
      .update(windowId, { titlePreface })
      .then(() => true)
      .catch(() => false);
    if (!isUpdated) return; // The window was closed
    const [activeTab] = await browser.tabs.query({ windowId, active: true });
    if (!activeTab || activeTab.status == "complete") return;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
};

// Re-applies the title prefix if the window lost it, e.g. after Firefox restored the window
export const refreshWindowMarker = async windowId => {
  if (!isEnabledContainer || windowId == browser.windows.WINDOW_ID_NONE) return;
  const window = await browser.windows.get(windowId).catch(() => null);
  if (!window || window.incognito) return;
  const title = window.title || "";
  const titlePreface = await getFullTitlePreface(windowId);
  const hasStaleMarker =
    !titlePreface.startsWith(CONTAINER_MARKER) && title.startsWith(CONTAINER_MARKER);
  if (!title.startsWith(titlePreface) || hasStaleMarker) updateTitlePreface(windowId);
};

export const refreshAllWindowMarkers = async () => {
  if (!isEnabledContainer) return;
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  for (const window of windows) refreshWindowMarker(window.id);
};

const isReopenableUrl = url => {
  return (
    /^(https?|ftp):/.test(url) ||
    url.startsWith(browser.runtime.getURL("")) ||
    ["about:blank", "about:newtab", "about:home"].includes(url)
  );
};

const isNewTabUrl = url => ["about:blank", "about:newtab", "about:home"].includes(url);

// A tab's container cannot be changed, so the tab is reopened in the container
const reopenTabInContainer = async (tab, cookieStoreId, url = tab.url) => {
  if (!isReopenableUrl(url)) return;
  log.log(logDir, "reopenTabInContainer()", tab, cookieStoreId, url);
  const createOption = {
    windowId: tab.windowId,
    index: tab.index,
    active: tab.active,
    pinned: tab.pinned,
    cookieStoreId
  };
  if (!isNewTabUrl(url)) createOption.url = url;
  if (tab.discarded && !tab.active && !tab.pinned && createOption.url) {
    createOption.discarded = true;
    createOption.title = tab.title;
  }
  try {
    await browser.tabs.create(createOption);
    await browser.tabs.remove(tab.id);
  } catch (e) {
    log.error(logDir, "reopenTabInContainer()", e);
  }
};

// Reopens all tabs of the window that are not in the container
const convertWindowTabs = async (windowId, cookieStoreId) => {
  const tabs = await browser.tabs.query({ windowId });
  for (const { id } of tabs) {
    const tab = await browser.tabs.get(id).catch(() => null);
    if (!tab || tab.cookieStoreId == cookieStoreId) continue;
    await reopenTabInContainer(tab, cookieStoreId);
  }
};

// Applies a session's new container to its windows that are open right now
export const applySessionContainer = async (sessionId, cookieStoreId, trackedWindowIds = []) => {
  if (!isEnabledContainer) return;
  log.log(logDir, "applySessionContainer()", sessionId, cookieStoreId, trackedWindowIds);
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  for (const window of windows) {
    if (window.incognito) continue;
    const isSessionWindow =
      trackedWindowIds.includes(window.id) || (await getWindowSessionId(window.id)) == sessionId;
    if (!isSessionWindow) continue;

    if (cookieStoreId) {
      await markContainerWindow(window.id, cookieStoreId, sessionId);
      await convertWindowTabs(window.id, cookieStoreId);
    } else {
      await unmarkContainerWindow(window.id);
    }
  }
};

// Moving several tabs at once shows only one notification
let isNotificationPending = false;
const notifyTabMoved = (titleKey, tabContainerName, windowContainerName) => {
  if (isNotificationPending) return;
  isNotificationPending = true;
  setTimeout(() => {
    isNotificationPending = false;
    browser.notifications.create({
      type: "basic",
      iconUrl: browser.runtime.getURL("icons/icon.png"),
      title: browser.i18n.getMessage(titleKey),
      message: browser.i18n.getMessage("tabMovedOutOfContainerWindowMessage", [
        tabContainerName,
        windowContainerName
      ])
    });
  }, 300);
};

const waitForTabUrl = (tabId, timeout = 2000) => {
  return new Promise(resolve => {
    const finish = async url => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(handleUpdated);
      if (url === undefined) url = (await browser.tabs.get(tabId).catch(() => null))?.url;
      resolve(url);
    };
    const handleUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId == tabId && changeInfo.url && changeInfo.url != "about:blank")
        finish(changeInfo.url);
    };
    const timer = setTimeout(() => finish(undefined), timeout);
    browser.tabs.onUpdated.addListener(handleUpdated);
  });
};

// Keeps new tabs of a container window in its container
export const handleContainerTabCreated = async tab => {
  if (!isEnabledContainer || tab.incognito) return;
  const containerId = await getWindowContainerId(tab.windowId);
  if (!containerId || tab.cookieStoreId == containerId) return;
  log.log(logDir, "handleContainerTabCreated()", tab, containerId);

  if (tab.cookieStoreId == DEFAULT_COOKIE_STORE_ID) {
    // A new tab or a link opened from outside, the URL may not be known yet
    const url = tab.url == "about:blank" ? await waitForTabUrl(tab.id) : tab.url;
    if (!url) return;
    const currentTab = await browser.tabs.get(tab.id).catch(() => null);
    if (!currentTab) return;
    await reopenTabInContainer(currentTab, containerId, url);
  } else {
    // The tab was opened in another container on purpose, give it its own window
    tabsMovingBack.add(tab.id);
    await browser.windows.create({ tabId: tab.id }).catch(() => {});
    setTimeout(() => tabsMovingBack.delete(tab.id), 1000);
    notifyTabMoved(
      "tabMovedToNewWindowTitle",
      await getContainerName(tab.cookieStoreId),
      await getContainerName(containerId)
    );
  }
};

const detachedTabs = {};
// Tabs moved by this extension are not checked again, so they cannot bounce back and forth
const tabsMovingBack = new Set();

export const handleContainerTabDetached = (tabId, { oldWindowId, oldPosition }) => {
  if (!isEnabledContainer || tabsMovingBack.has(tabId)) return;
  detachedTabs[tabId] = { oldWindowId, oldPosition };
};

// Moves tabs from other containers back to the window they came from
export const handleContainerTabAttached = async (tabId, { newWindowId }) => {
  if (!isEnabledContainer || tabsMovingBack.has(tabId)) return;
  const origin = detachedTabs[tabId];
  delete detachedTabs[tabId];

  const containerId = await getWindowContainerId(newWindowId);
  if (!containerId) return;
  const tab = await browser.tabs.get(tabId).catch(() => null);
  if (!tab || tab.incognito || tab.cookieStoreId == containerId) return;
  log.log(logDir, "handleContainerTabAttached()", tab, containerId, origin);

  const isOriginOpen = origin && (await browser.windows.get(origin.oldWindowId).catch(() => null));
  tabsMovingBack.add(tabId);
  if (isOriginOpen) {
    await browser.tabs
      .move(tabId, { windowId: origin.oldWindowId, index: origin.oldPosition })
      .catch(() => {});
    await browser.tabs.update(tabId, { active: true }).catch(() => {});
  } else {
    await browser.windows.create({ tabId }).catch(() => {});
  }
  // The detach/attach events of the move above may arrive after the move resolves
  setTimeout(() => tabsMovingBack.delete(tabId), 1000);
  notifyTabMoved(
    "tabMovedBackTitle",
    await getContainerName(tab.cookieStoreId),
    await getContainerName(containerId)
  );
};
