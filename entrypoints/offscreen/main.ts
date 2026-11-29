// Offscreen document: nhận lệnh từ background và phát file âm thanh phát âm.
const audio = new Audio();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return false;

  if (msg.type === "STOP") {
    audio.pause();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "PLAY_AUDIO") {
    audio.pause();
    audio.src = msg.url;
    audio.playbackRate = msg.rate || 1;
    audio.preservesPitch = true; // đọc chậm nhưng không bị trầm giọng
    // Mạng chậm quá 8 giây thì báo lỗi để background chuyển sang giọng máy.
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")) /* background dịch mã này */, 8000));
    Promise.race([audio.play(), timeout])
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true; // trả lời bất đồng bộ
  }
  return false;
});
