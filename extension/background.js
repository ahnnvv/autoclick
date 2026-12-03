// AutoClick · background.js — bấm biểu tượng tiện ích (hoặc Alt+Shift+A) để bật/tắt bảng trên tab hiện tại.
const FILES = ['engine.js', 'panel.js'];

async function togglePanel(tab) {
  if (!tab || tab.id == null) return { ok: false, error: 'không có tab' };
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: 'autoclick:toggle' });
  } catch {
    // Tab mở từ trước khi cài / tải lại tiện ích nên chưa có content script → nạp vào rồi gọi lại
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
      return await chrome.tabs.sendMessage(tab.id, { type: 'autoclick:toggle' });
    } catch (e) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
      await chrome.action.setTitle({ tabId: tab.id, title: `AutoClick không chạy được trên trang này (${e.message})` });
      return { ok: false, error: e.message };
    }
  }
}

chrome.action.onClicked.addListener(togglePanel);
