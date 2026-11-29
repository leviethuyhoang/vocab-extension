// Theme dùng chung cho các trang của extension và bảng nổi trên trang web.
// applyTheme(phần tử, settings) gắn data-theme="light|dark|sepia|…" (đã quy đổi "auto" theo máy),
// class "dark" với các chế độ nền tối, và các biến --brand, --brand-hover, --brand-foreground, --brand-text.
// Bảng màu của từng chế độ nằm trong assets/theme.css.
//
// THÊM CHẾ ĐỘ MỚI: thêm tên vào ResolvedTheme (types.ts), một dòng vào THEMES bên dưới,
// một khối [data-theme="…"] trong assets/theme.css, và màu nền vào BG của public/theme-init.js.
import type { MessageKey } from "./i18n/core";
import type { ResolvedTheme, Settings, ThemeMode } from "./types";

/** Từng chế độ: nền tối hay sáng, màu nền trang (--background) và màu thẻ (--card).
 *  Tên hiển thị: khoá "theme.<tên>" trong lib/i18n. */
export const THEMES: Record<ResolvedTheme, { dark: boolean; bg: string; card: string }> = {
  light: { dark: false, bg: "#f9fafd", card: "#ffffff" },
  sepia: { dark: false, bg: "#efe6d2", card: "#fbf6ea" },
  mint: { dark: false, bg: "#eaf4ee", card: "#fbfefc" },
  dark: { dark: true, bg: "#0b0d12", card: "#1c1e24" },
  midnight: { dark: true, bg: "#0a1222", card: "#121d33" },
  mocha: { dark: true, bg: "#17120f", card: "#241c17" },
};

/** Các chế độ trong ô chọn, theo thứ tự hiển thị; nhãn = $t(themeLabelKey(mode)). */
export const THEME_MODES: ThemeMode[] = ["auto", ...(Object.keys(THEMES) as ResolvedTheme[])];
export const themeLabelKey = (mode: ThemeMode) => `theme.${mode}` as MessageKey;

const isResolved = (m: unknown): m is ResolvedTheme => typeof m === "string" && m in THEMES;

/** Tên hiển thị của màu: khoá "accent.<tên>" trong lib/i18n. */
type Accent = { accent: string; hover: string };
const BLUE: Accent = { accent: "#2563eb", hover: "#1d4ed8" };

export const THEME_ACCENTS: Record<string, Accent> = {
  blue: BLUE,
  // Các màu đều đủ đậm để chữ trắng trên nút đạt chuẩn WCAG AA (tương phản ≥ 4.5).
  green: { accent: "#15803d", hover: "#166534" },
  purple: { accent: "#7c3aed", hover: "#6d28d9" },
  rose: { accent: "#e11d48", hover: "#be123c" },
  orange: { accent: "#c2410c", hover: "#9a3412" },
  teal: { accent: "#0f766e", hover: "#115e59" },
};

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
// Bản sao trong localStorage: public/theme-init.js đọc nó TRƯỚC KHI trang được vẽ lần đầu,
// nên mở / chuyển trang không bị nháy nền trắng rồi mới sang tối.
const CACHE_KEY = "vs-theme";
const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)");

type ThemeSettings = Pick<Settings, "theme" | "accentColor" | "customAccent">;

export function resolveThemeMode(mode?: ThemeMode): ResolvedTheme {
  if (isResolved(mode)) return mode;
  return darkQuery().matches ? "dark" : "light";
}

/** Độ sáng tương đối của màu (chuẩn WCAG), 0 = đen, 1 = trắng. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * Chữ trên nền màu nhấn (nút chính, nút nổi…): mặc định chữ trắng như thiết kế thông thường;
 * chỉ chuyển sang chữ đen khi màu quá sáng (vd. vàng chanh), lúc chữ trắng gần như không đọc được.
 */
function textOn(hex: string) {
  return contrast(hex, "#ffffff") >= 3 ? "#ffffff" : "#111827";
}

/** Màu nhấn khi dùng làm MÀU CHỮ: tương phản với nền quá thấp thì pha tối (nền sáng) / pha sáng (nền tối). */
function accentTextFor(hex: string, mode: ResolvedTheme) {
  const { dark, card: page } = THEMES[mode];
  if (dark) {
    return contrast(hex, page) >= 4.5 ? hex : `color-mix(in srgb, ${hex} 65%, #ffffff)`;
  }
  if (contrast(hex, page) >= 4.5) return hex;
  return `color-mix(in srgb, ${hex} ${contrast(hex, page) >= 3 ? 75 : 45}%, #000000)`;
}

/** Màu nhấn thực tế: màu có sẵn, hoặc màu người dùng tự chọn (hover = pha tối 18%). */
export function resolveAccent(s: ThemeSettings = {}) {
  if (s.accentColor === "custom" && HEX_COLOR.test(s.customAccent || "")) {
    const hex = s.customAccent!.toLowerCase();
    return { accent: hex, hover: `color-mix(in srgb, ${hex} 82%, #000000)` };
  }
  return THEME_ACCENTS[s.accentColor || ""] ?? BLUE;
}

export function applyTheme(target: HTMLElement, s: ThemeSettings = {}) {
  const mode: ThemeMode = s.theme && THEME_MODES.includes(s.theme) ? s.theme : "auto";
  const accent = resolveAccent(s);
  const resolved = resolveThemeMode(mode);
  target.dataset.theme = resolved;
  target.dataset.themeMode = mode;
  // Class "dark" cho bảng màu tối và các lớp dark: của Tailwind/shadcn.
  target.classList.toggle("dark", THEMES[resolved].dark);
  if (target === document.documentElement) {
    // theme-init.js đã tô nền lên <html> để chống nháy; đổi theme thì tô lại theo màu mới.
    target.style.backgroundColor = THEMES[resolved].bg;
    target.style.colorScheme = THEMES[resolved].dark ? "dark" : "light";
  }
  // Màu nhấn: shadcn lấy "primary" (nút chính, viền focus…) từ --brand (assets/app.css).
  target.style.setProperty("--brand", accent.accent);
  target.style.setProperty("--brand-hover", accent.hover);
  target.style.setProperty("--brand-foreground", textOn(accent.accent));
  target.style.setProperty("--brand-text", accentTextFor(accent.accent, resolved));
}

/**
 * Theo dõi cài đặt và chế độ sáng/tối của máy, tự áp theme lên `target`.
 * `useCache`: chỉ dùng cho trang của extension (không dùng localStorage của trang web).
 */
export function watchTheme(target: HTMLElement, { useCache = false } = {}) {
  let current: ThemeSettings = {};
  const apply = (s: Settings) => {
    current = { theme: s.theme, accentColor: s.accentColor, customAccent: s.customAccent };
    applyTheme(target, current);
    if (useCache) {
      try {
        // Lưu sẵn các giá trị đã tính cho mọi chế độ, để theme-init.js không phải tính lại.
        const accent = resolveAccent(current);
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({
            settings: current,
            mode: current.theme && THEME_MODES.includes(current.theme) ? current.theme : "auto",
            brand: accent.accent,
            hover: accent.hover,
            foreground: textOn(accent.accent),
            text: Object.fromEntries(
              (Object.keys(THEMES) as ResolvedTheme[]).map((m) => [m, accentTextFor(accent.accent, m)])
            ),
            // theme-init.js đọc danh sách chế độ tối từ đây (không phải sửa 2 nơi khi thêm chế độ)
            darkModes: (Object.keys(THEMES) as ResolvedTheme[]).filter((m) => THEMES[m].dark),
          })
        );
      } catch {
        // không lưu được bản sao thì thôi, lần sau chỉ chậm màu một chút
      }
    }
  };

  if (useCache) {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      current = cached.settings || cached; // bản cũ chỉ lưu settings
    } catch {
      current = {};
    }
  }
  applyTheme(target, current);

  // Cài đặt vừa đổi trước khi lần đọc đầu tiên trả về thì giữ bản mới.
  let updated = false;
  chrome.storage.local.get("settings").then(({ settings = {} }) => !updated && apply(settings as Settings));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      updated = true;
      apply((changes.settings.newValue || {}) as Settings);
    }
  });
  // Đang để "Theo hệ thống" mà máy đổi sáng/tối thì đổi theo ngay.
  darkQuery().addEventListener("change", () => applyTheme(target, current));
}
