import browser from "webextension-polyfill";

// The session list can be opened from outside Firefox, e.g. by a desktop entry running
// firefox --new-window "moz-extension://<uuid>/popup/index.html#launcher"
// It then closes itself after a session is opened.
export const isLauncher = () => location.hash == "#launcher";

// The launcher's window is about to close, so sessions are not opened into it
export const getLauncherOpenProperty = property => {
  if (property == "openInCurrentWindow" || property == "addToCurrentWindow")
    return "openInNewWindow";
  return property;
};

export const closeLauncherTab = async () => {
  const tab = await browser.tabs.getCurrent();
  if (!tab) return;

  // Closing the last window would quit Firefox, so wait until the session has a window
  for (let count = 0; count < 50; count++) {
    const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
    if (windows.some(window => window.id != tab.windowId)) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await browser.tabs.remove(tab.id).catch(() => {});
};
