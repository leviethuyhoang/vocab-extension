// Đưa giao diện nổi lên "top layer" của trình duyệt (Popover API).
// Phần tử trong top layer luôn vẽ trên MỌI thứ của trang, bất kể z-index, transform,
// overflow hay stacking context của trang web — nên không còn bị header/menu/video của trang che.
// Trình duyệt cũ không có Popover API thì vẫn dùng z-index tối đa như trước.

const HOST_STYLE: Record<string, string> = {
  // Không thừa hưởng kiểu chữ, màu… của trang web (đặt trước, các dòng sau ghi đè lại).
  all: "initial",
  position: "fixed",
  inset: "0",
  width: "100vw",
  height: "100vh",
  "max-width": "none",
  "max-height": "none",
  margin: "0",
  padding: "0",
  border: "0",
  background: "transparent",
  overflow: "visible",
  display: "block",
  // Lớp phủ trong suốt không chặn chuột; chỉ các nút/bảng bên trong mới nhận click (pointer-events: auto).
  "pointer-events": "none",
  "z-index": "2147483647",
};

const supportsPopover = () => typeof HTMLElement.prototype.showPopover === "function";

export function setupTopLayer(host: HTMLElement) {
  // !important để CSS của trang (vd. [popover] { … }) không ghi đè được.
  for (const [k, v] of Object.entries(HOST_STYLE)) host.style.setProperty(k, v, "important");
  if (supportsPopover()) {
    host.setAttribute("popover", "manual");
    bringToFront(host);
  }
}

/** Đưa lên trên cùng lần nữa: nếu trang mở dialog/popover của nó sau mình thì nó sẽ nằm trên. */
export function bringToFront(host: HTMLElement) {
  if (!supportsPopover() || !host.isConnected) return;
  try {
    if (host.matches(":popover-open")) host.hidePopover();
    host.showPopover();
  } catch {
    // trang đang ở chế độ đặc biệt (vd. fullscreen) — bỏ qua, vẫn còn z-index
  }
}

