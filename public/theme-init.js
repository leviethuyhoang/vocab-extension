// Chạy CHẶN trong <head>, trước khi trang được vẽ lần đầu, và KHÔNG cần file CSS:
//  - gắn theme (class "dark" / data-theme) + màu nhấn từ bản sao trong localStorage (lib/theme.ts lưu),
//  - tô luôn màu nền + color-scheme lên <html>, nên kể cả khi CSS chưa tải xong (hoặc ở chế độ
//    `npm run dev`, nơi CSS được chèn bằng JavaScript) trang cũng không chớp nền trắng.
// Màu nền phải khớp với THEMES trong lib/theme.ts và --background trong assets/theme.css.
// (Script riêng vì Chrome cấm script nội tuyến.)
(function () {
  var BG = { light: "#f9fafd", dark: "#0b0d12", sepia: "#efe6d2", mint: "#eaf4ee", midnight: "#0a1222", mocha: "#17120f" };
  var DARK = { dark: 1, midnight: 1, mocha: 1 };
  var root = document.documentElement;
  try {
    var c = JSON.parse(localStorage.getItem("vs-theme") || "null") || {};
    if (c.darkModes && c.darkModes.length) {
      DARK = {};
      for (var i = 0; i < c.darkModes.length; i++) DARK[c.darkModes[i]] = 1;
    }
    var mode = c.mode || (c.settings && c.settings.theme) || "auto";
    var resolved =
      mode !== "auto" && BG[mode]
        ? mode
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    var isDark = DARK[resolved] === 1;
    root.dataset.theme = resolved;
    if (isDark) root.classList.add("dark");
    root.style.backgroundColor = BG[resolved];
    root.style.colorScheme = isDark ? "dark" : "light";
    if (c.brand) {
      root.style.setProperty("--brand", c.brand);
      root.style.setProperty("--brand-hover", c.hover);
      root.style.setProperty("--brand-foreground", c.foreground);
      root.style.setProperty("--brand-text", (c.text && c.text[resolved]) || c.brand);
    }
  } catch (e) {
    // không đọc được bản sao: vẫn tô nền theo chế độ sáng/tối của máy
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.style.backgroundColor = dark ? BG.dark : BG.light;
    root.style.colorScheme = dark ? "dark" : "light";
  }
})();
