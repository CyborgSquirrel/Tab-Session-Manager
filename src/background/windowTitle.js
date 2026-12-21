import browser from "webextension-polyfill";
import log from "loglevel";
import { getSettings } from "src/settings/settings";
import { isEnabledContainer, setWindowTitlePreface } from "./container.js";
import Sessions from "./sessions.js";

const logDir = "background/windowTitle";

// Windows of a session get a title prefix made from the "windowTitlePrefix" setting, e.g.
// "{session} · ". The session ID is stored with the window, so that the prefix can be updated
// when the session is renamed or the setting changes.
const WINDOW_SESSION_KEY = "titleSessionId";

const renderPrefix = sessionName => {
  const template = getSettings("windowTitlePrefix") || "";
  return template.replaceAll("{session}", sessionName);
};

export const applySessionTitlePrefix = async (windowId, session) => {
  if (!isEnabledContainer) return;
  log.log(logDir, "applySessionTitlePrefix()", windowId, session.id, session.name);
  await browser.sessions.setWindowValue(windowId, WINDOW_SESSION_KEY, session.id);
  await setWindowTitlePreface(windowId, renderPrefix(session.name));
};

// Updates the prefix of every window of the session, or of all session windows
export const refreshSessionTitlePrefixes = async (sessionId = null) => {
  if (!isEnabledContainer) return;
  const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
  for (const window of windows) {
    const windowSessionId = await browser.sessions
      .getWindowValue(window.id, WINDOW_SESSION_KEY)
      .catch(() => null);
    if (!windowSessionId || (sessionId && windowSessionId != sessionId)) continue;
    const session = await Sessions.get(windowSessionId).catch(() => null);
    if (session) await setWindowTitlePreface(window.id, renderPrefix(session.name));
  }
};

export const handleWindowTitleSettingsChange = changes => {
  if (!changes.Settings) return;
  const { oldValue, newValue } = changes.Settings;
  if (oldValue?.windowTitlePrefix === newValue?.windowTitlePrefix) return;
  refreshSessionTitlePrefixes();
};
