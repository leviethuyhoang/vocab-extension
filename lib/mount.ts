// Khởi động một trang của extension: áp theme lên <html> (đúng màu ngay từ đầu nhờ bản sao
// trong localStorage), rồi gắn component Svelte vào #app.
import "@/assets/app.css";
import { mount, type Component } from "svelte";
import { watchTheme } from "./theme";
import { t, watchLang, type MessageKey } from "./i18n";
import AppRoot from "./components/AppRoot.svelte";

/** titleKey: tiêu đề tab trình duyệt (đổi theo ngôn ngữ). */
export function startPage(App: Component, titleKey?: MessageKey) {
  watchTheme(document.documentElement, { useCache: true });
  watchLang(document.documentElement);
  if (titleKey) t.subscribe(($t) => (document.title = $t(titleKey)));
  return mount(AppRoot, { target: document.getElementById("app")!, props: { App } });
}
