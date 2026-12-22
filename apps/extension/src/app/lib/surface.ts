/** The full tab is for managing the vault. The popup and side panel are launchers: find, fill, copy. */
export const isManager = location.pathname === '/manager.html';
export const isPopup = location.pathname === '/popup.html';

export function openManager(path = '/') {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`manager.html#${path}`) });
  if (chrome.extension.getViews({ type: 'popup' }).includes(window)) window.close();
}
