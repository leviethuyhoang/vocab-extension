// Kiểu dữ liệu dùng chung. Giữ nguyên cấu trúc của bản extension cũ (chrome.storage.local),
// nên sổ từ vựng cũ sao lưu JSON rồi nhập vào bản mới là dùng được ngay.

export type Accent = "us" | "uk";
export type Rating = "again" | "hard" | "good" | "easy";
export type ThemeMode = "auto" | ResolvedTheme;
/** Chế độ thực tế sau khi quy đổi "auto". Bảng màu từng chế độ: assets/theme.css. */
export type ResolvedTheme = "light" | "dark" | "sepia" | "mint" | "midnight" | "mocha";

/** Một cách đọc lấy từ từ điển: file ghi âm + phiên âm IPA. */
export interface DictVoice {
  audio: string;
  text: string;
}

/** Kết quả tra Free Dictionary API, lưu kèm từng từ để không phải tra lại. */
export interface Dict {
  found: boolean;
  phonetic?: string;
  checkedAt: number;
  us?: DictVoice;
  uk?: DictVoice;
  au?: DictVoice;
  other?: DictVoice;
}

/** Một nghĩa theo từ loại (thẻ tra từ khi bôi đen): danh từ / động từ… + các định nghĩa, ví dụ, từ đồng nghĩa. */
export interface Sense {
  pos: string;
  definitions: { definition: string; example?: string }[];
  synonyms: string[];
}

/** Lịch ôn tập ngắt quãng của một từ (xem lib/srs.ts). */
export interface Review {
  box: number;
  due: number;
  last: number;
  reps: number;
  lapses: number;
}

/** Một ảnh tìm được (ảnh đang dùng + các ảnh dự phòng cho nút "Ảnh khác"). */
export interface ImageCandidate {
  src: string;
  source: "wikipedia" | "openverse" | "upload" | "link";
  /** Ghi công: tác giả · giấy phép (bắt buộc với ảnh Creative Commons). */
  credit: string;
  /** Trang gốc của ảnh. */
  page: string;
}

/** Ảnh minh hoạ của một từ. File ảnh nằm trong IndexedDB (lib/background/images.ts), ở đây chỉ là thông tin. */
export interface WordImage {
  /** ok: có ảnh · none: không tìm thấy (thử lại sau) · removed: người dùng bỏ ảnh (không tự thêm lại) */
  status: "ok" | "none" | "removed";
  checkedAt: number;
  index?: number;
  /** Ảnh đang dùng (nguồn, tác giả, giấy phép). */
  current?: ImageCandidate;
  /** Số ảnh dự phòng ("Ảnh khác"). Danh sách đầy đủ nằm trong IndexedDB (lib/background/images.ts). */
  total?: number;
  /** Bản cũ: danh sách ảnh dự phòng nằm ngay trong từ (đã chuyển sang IndexedDB, chỉ còn khi chưa chuyển). */
  candidates?: ImageCandidate[];
  /** Đổi mỗi lần thay ảnh, để giao diện tải lại ảnh mới. */
  v?: number;
}

export interface Word {
  id: string;
  word: string;
  meaning: string;
  /** true = nghĩa do máy dịch, nên kiểm tra lại */
  meaningAuto?: boolean;
  /** Ngôn ngữ của từ (vd. "ja", "fr"), do dịch vụ dịch nhận ra. Không có = tiếng Anh. */
  lang?: string;
  /** Lúc dịch tự động không ra nghĩa (vd. tên riêng, từ gõ sai): bỏ qua khi dịch hàng loạt. Đổi chữ thì xoá. */
  noMeaningAt?: number;
  context: string;
  url: string;
  title: string;
  tags: string[];
  count: number;
  createdAt: number;
  updatedAt: number;
  dict?: Dict;
  review?: Review;
  image?: WordImage;
}

export interface Settings {
  showButton?: boolean;
  showFab?: boolean;
  fabPos?: { right: number; bottom: number; side?: "left" | "right" } | null;
  /** Thả nút nổi thì nút tự dạt về mép trái / phải gần nhất (mặc định bật). */
  fabSnap?: boolean;
  /** Khoảng cách (px) từ nút nổi tới mép màn hình khi neo (mặc định 16). */
  fabEdge?: number;
  /** Hình nút nổi: thú cưng có hoạt hình ("cat", "dog", "dragon", "buffalo", "horse"; mặc định mèo) hoặc nút tròn icon sổ ("book"). */
  fabIcon?: "cat" | "dog" | "dragon" | "buffalo" | "horse" | "book";
  /** Cỡ thú cưng trên nút nổi, % so với cỡ gốc (70–200, mặc định 100). */
  fabPetSize?: number;
  /** Màu lông thú cưng: "black" (đen trắng, mặc định), "orange", "tan", "gray", "accent" (theo màu nhấn), "custom". */
  fabPetColor?: string;
  /** Màu lông tự chọn (#rrggbb) khi fabPetColor = "custom". */
  fabPetCustom?: string;
  /** Kiểu hiển thị thú cưng: "2d" (SVG, mặc định) hoặc "3d" (Three.js, chỉ nạp khi chọn; không có WebGL thì về 2D). */
  fabPetRender?: "2d" | "3d";
  /** Trang sức thú cưng: vòng cổ (mặc định bật; mèo chuông, chó thẻ tên, rồng đá đỏ). */
  petCollar?: boolean;
  /** Màu vòng cổ (#rrggbb); để trống = màu mặc định theo con (PET_COLLAR_DEFAULT). */
  petCollarColor?: string;
  /** Mũ: "none" (mặc định), "party" (mũ sinh nhật), "beanie" (mũ len), "crown" (vương miện). */
  petHat?: "none" | "party" | "beanie" | "crown";
  /** Màu mũ (#rrggbb); để trống = màu mặc định theo kiểu mũ (PET_HAT_DEFAULT). */
  petHatColor?: string;
  /** Thú cưng nhắc ôn tập khi có từ đến hạn (mặc định bật). */
  petRemind?: boolean;
  /** Cũ (đã thay bằng fabIcon): false = nút tròn icon sổ. */
  fabPet?: boolean;
  autoTranslate?: boolean;
  speechRate?: number;
  accent?: Accent;
  theme?: ThemeMode;
  /** Ngôn ngữ giao diện: "auto" (theo trình duyệt), "vi", "en". Xem lib/i18n. */
  language?: "auto" | "vi" | "en";
  /** Ngôn ngữ đích khi tự dịch nghĩa (mã MyMemory, vd. "vi", "ja"). Xem lib/translate-langs.ts. */
  translateTo?: string;
  /** Dịch vụ dịch tự động: "mymemory" (miễn phí, mặc định) hoặc "google" (Google Cloud Translation, cần API key). */
  translateProvider?: "mymemory" | "google";
  /** API key Google Cloud Translation của chính người dùng. Chỉ lưu trên máy (chrome.storage.local), không xuất ra file sao lưu. */
  googleApiKey?: string;
  /**
   * Giọng đọc:
   *  - "default": file ghi âm từ điển (người thật) → không có thì giọng máy của Chrome
   *  - "dictionary-google": file ghi âm từ điển → không có thì giọng Google (tự nhiên, cần API key)
   *  - "google": luôn dùng giọng Google
   */
  speechEngine?: "default" | "dictionary-google" | "google";
  /** Nhận diện giọng nói (nhập bằng giọng nói): auto = Google nếu có key + Speech-to-Text API, không thì Chrome. */
  sttEngine?: "auto" | "google" | "chrome";
  /** Ngừng nói bao lâu (ms) thì tự dừng ghi âm. Mặc định 1300. */
  sttSilence?: number;
  /** Nút micro trong form thêm từ (mặc định bật). */
  dictateOn?: boolean;
  /** Nút luyện phát âm ở thẻ ôn tập và bảng sổ (mặc định bật). */
  pronounceOn?: boolean;
  /** Bôi đen một từ / cụm ngắn thì mở luôn thẻ tra từ (thay vì hiện nút "Tra | Lưu"). Mặc định tắt. */
  lookupAuto?: boolean;
  /** Thẻ tra từ hiện định nghĩa tiếng Anh ("en") hay bản dịch sang ngôn ngữ đích ("target"). */
  lookupLang?: "en" | "target";
  /** Đã ẩn hẳn gợi ý "Thêm Google API key" (thẻ tra từ, popup, bảng nổi) — tích "Không hiện lại". */
  keyTipHidden?: boolean;
  /** Tạm ẩn gợi ý tới thời điểm này (ms) — bấm ✕ mà không tích "Không hiện lại". */
  keyTipSnoozeUntil?: number;
  /** Tự tìm ảnh minh hoạ (Wikipedia / Openverse) khi LƯU từ. Mặc định bật.
   *  (Không tự tìm khi mở trang sổ hay nhập file JSON — các từ đó tìm bằng "Tìm ảnh".) */
  autoImage?: boolean;
  accentColor?: string;
  customAccent?: string;
}

/** Dữ liệu khi lưu một từ (từ trang web, popup hoặc sổ đầy đủ). */
export interface SaveData {
  word: string;
  meaning?: string;
  meaningAuto?: boolean;
  /** Ngôn ngữ của từ nếu đã biết (vd. thẻ tra từ đã dịch và nhận ra). */
  lang?: string;
  context?: string;
  url?: string;
  title?: string;
  tags?: string | string[];
}

/** Phản hồi chung của background. */
export interface Result {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}
