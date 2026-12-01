// Pet 3D (Three.js + mô hình GLB) đóng thành một file riêng pet3d.js, chỉ nạp khi người dùng chọn kiểu hiển thị
// 3D (loadPet3D trong lib/content/fab.ts) hoặc bấm "Bật" ở Pet Lab. Dùng chung cho script nhẹ trên trang web, bảng
// nổi đầy đủ và Pet Lab (mỗi nơi import một lần, chạy xong tự đăng ký vào globalThis.__vocabPet3D).
import * as pet3d from "@/lib/pet3d";
import { createFabView } from "@/lib/pet3d/fab-view";

export default defineUnlistedScript(() => {
  globalThis.__vocabPet3D ??= { ...pet3d, createFabView };
});
