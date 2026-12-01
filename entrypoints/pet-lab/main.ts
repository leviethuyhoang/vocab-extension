// Pet Lab: trang công cụ để điều khiển thú cưng thủ công (thử tư thế, lời thoại, nhắc ôn tập…).
// Mở từ tab Thú cưng của hộp Cài đặt (chỉ hiện trong bản dev) hoặc gõ chrome-extension://<id>/pet-lab.html.
import { startPage } from "@/lib/mount";
import App from "./App.svelte";

startPage(App);
