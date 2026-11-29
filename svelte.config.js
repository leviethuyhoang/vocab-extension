// Dùng cho svelte-check và công cụ shadcn-svelte (WXT tự cấu hình Svelte khi build).
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
export default { preprocess: vitePreprocess() };
