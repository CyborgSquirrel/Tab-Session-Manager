import browser from "webextension-polyfill";
import browserInfo from "browser-info";

// Firefox containers (contextual identities), loaded once when the popup opens
export const isEnabledContainer = browserInfo().name == "Firefox" && !!browser.contextualIdentities;

let containers = [];

export const loadContainers = async () => {
  if (!isEnabledContainer) return;
  containers = await browser.contextualIdentities.query({}).catch(() => []);
};

export const getContainers = () => containers;

export const getContainer = cookieStoreId =>
  containers.find(container => container.cookieStoreId == cookieStoreId);
