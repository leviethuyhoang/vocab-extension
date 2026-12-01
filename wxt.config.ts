import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

// Cấu hình WXT: tự sinh manifest.json từ thư mục entrypoints/ và phần manifest dưới đây.
// Lệnh: npm run dev (mở Chrome có cài sẵn extension, tự reload khi sửa code)
//       npm run build (tạo bản để "Load unpacked" trong .output/chrome-mv3)
export default defineConfig({
  modules: ["@wxt-dev/module-svelte"],
  // Tailwind CSS v4 (giao diện dùng Tailwind + bộ component shadcn-svelte trong lib/components/ui)
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: ({ command }) => ({
    // Chrome 109+: cần offscreen document (phát âm) và optional_host_permissions.
    minimum_chrome_version: "109",
    // Tên, mô tả, phím tắt theo ngôn ngữ trình duyệt: public/_locales/<ngôn ngữ>/messages.json.
    // (Giao diện bên trong extension đổi ngôn ngữ trong Cài đặt — xem lib/i18n.)
    default_locale: "en",
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    permissions: ["storage", "unlimitedStorage", "contextMenus", "offscreen", "tts"],
    host_permissions: [
      "https://api.dictionaryapi.dev/*",
      "https://api.mymemory.translated.net/*",
      "https://translation.googleapis.com/*", // Google Cloud Translation (khi người dùng nhập API key của họ)
      "https://texttospeech.googleapis.com/*", // Google Cloud Text-to-Speech (giọng đọc tự nhiên, cùng API key)
      "https://speech.googleapis.com/*", // Google Cloud Speech-to-Text (luyện phát âm, cùng API key)
      // Ảnh minh hoạ miễn phí: Wikipedia (+ máy chủ ảnh Wikimedia) và Openverse
      "https://*.wikipedia.org/*",
      "https://*.wikimedia.org/*",
      "https://api.openverse.org/*",
    ],
    // Ảnh từ link người dùng dán: chỉ xin quyền trang chứa ảnh khi cần (người dùng bấm đồng ý).
    // Bỏ ở chế độ dev: `npm run dev` của WXT đã tự thêm "<all_urls>" vào host_permissions (để tự reload),
    // khai thêm quyền tuỳ chọn trùng phạm vi sẽ bị Chrome cảnh báo.
    ...(command === "serve" ? {} : { optional_host_permissions: ["https://*/*", "http://*/*"] }),
    // Bảng nổi đầy đủ trên trang web: content script nhẹ chỉ import file này khi người dùng cần
    // (xem entrypoints/content/index.ts), nên trang web phải tải được nó từ extension.
    // Pet 3D (chỉ nạp khi chọn kiểu hiển thị 3D): pet3d.js + mô hình public/pets/*.glb.
    web_accessible_resources: [{ resources: ["floating-ui.js", "pet3d.js", "pets/*.glb"], matches: ["<all_urls>"] }],
    action: {
      default_title: "__MSG_extName__",
      default_icon: {
        16: "icon/16.png",
        32: "icon/32.png",
        48: "icon/48.png",
        128: "icon/128.png",
      },
    },
    commands: {
      "save-selection": {
        suggested_key: { default: "Alt+Shift+S" },
        description: "__MSG_cmdSave__",
      },
    },
  }),
});
