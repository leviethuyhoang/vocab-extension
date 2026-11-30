# Ghi chú kỹ thuật

Tài liệu cho người phát triển: cấu trúc code, cách lưu dữ liệu và cách từng tính năng hoạt động.
Giới thiệu chung và cách cài đặt: xem [README](../README.md).

## Cấu trúc thư mục

```
entrypoints/
  background.ts          Service worker: nơi DUY NHẤT ghi dữ liệu; nhận lệnh từ các trang qua tin nhắn
  content/index.ts       Content script NHẸ trên mọi trang (~20 KB, không framework): nút "Tra | Lưu từ", nút nổi
  content/FloatingUI.svelte, LookupCard.svelte   Bảng nổi + thẻ tra từ (bản đầy đủ)
  floating-ui.ts         Bảng nổi đầy đủ — chỉ được import() khi người dùng bấm lần đầu
  offscreen/             Trang ẩn phát âm thanh (service worker không có <audio>)
  popup/                 Popup khi bấm icon extension (chỉ có Cài đặt)
  vocab/                 Sổ đầy đủ: menu Dữ liệu cạnh tiêu đề, lọc, bảng, thao tác hàng loạt
  review/                Ôn tập flashcard
  guide/                 Hướng dẫn lấy API key (guide.html#google)
lib/
  background/            Logic của background (chỉ background import)
    store.ts             Đọc/ghi sổ từ vựng (mỗi từ một mục, ghi phần khác biệt)
    vocab.ts             Lưu / sửa / xoá từ, tag, nhập file, kết quả ôn tập
    dictionary.ts        Free Dictionary API: phiên âm, file đọc, định nghĩa
    translate.ts         Dịch (MyMemory / Google), nhận diện ngôn ngữ gốc
    speech.ts            Phát âm: giọng người thật / Google / giọng máy, nhiều ngôn ngữ
    google-*.ts          Google Cloud: kiểm tra key, Text-to-Speech, Speech-to-Text, bộ đếm mức dùng
    images.ts            Ảnh minh hoạ: tìm, tải (có giới hạn), thu nhỏ, lưu IndexedDB
  components/            Component dùng chung (AppHeader + SettingsDialog: header và hộp Cài đặt của các trang sổ /
                         ôn tập / hướng dẫn; AddWordForm, WordCard, SettingsPanel, ImageMenu…)
  components/ui/         Component shadcn-svelte (thêm bằng: npx shadcn-svelte@latest add <tên>)
  content/               Đọc chữ bôi đen, đưa giao diện nổi lên top layer
  i18n/                  Đa ngôn ngữ: core + từ điển vi/ en/ theo từng phần
  guides/                Nội dung hướng dẫn lấy API key cho từng dịch vụ
  stores.ts              Store Svelte tự đồng bộ với chrome.storage (chỉ đọc)
  messages.ts            Gửi lệnh cho background
  lang.ts                Đoán ngôn ngữ của chữ, ngôn ngữ gốc của từ
  speech-lang.ts         Mã giọng đọc / nhận diện giọng nói theo ngôn ngữ
  mic.ts                 Ghi âm ngắn, đo âm lượng, tự dừng khi ngừng nói
  srs.ts                 Lịch ôn tập ngắt quãng
  theme.ts               Chế độ màu + màu nhấn
  words.ts               Hàm xử lý từ, tag, tìm kiếm, xuất file
assets/
  theme.css              Bảng màu dùng chung (popup, sổ, ôn tập, bảng nổi)
  app.css                Tailwind v4 cho các trang của extension
  content.css            Tailwind cho bảng nổi đầy đủ (kích thước px, không phụ thuộc cỡ chữ của trang)
  content-lite.css       CSS viết tay cho content script nhẹ
public/                  Icon, _locales (tên extension theo ngôn ngữ trình duyệt), theme-init.js
```

## Dữ liệu

Trong `chrome.storage.local` (extension có quyền `unlimitedStorage`):

| Khoá | Nội dung |
|---|---|
| `wordIds` | Thứ tự các từ (mới nhất trước) |
| `w:<id>` | Từng từ (`Word` trong `lib/types.ts`) |
| `wordStats` | Tóm tắt nhỏ (tổng số từ) cho nút nổi trên trang web |
| `settings` | Cài đặt |
| `googleCheck`, `googleUsage` | Kết quả kiểm tra Google API key, mức dùng trong tháng |
| `lastTags`, `reviewSelection` | Tag dùng lần trước, lựa chọn ở trang ôn tập |

Trong IndexedDB `vocab-images`: store `images` (file ảnh WebP 480px theo id từ) và
store `candidates` (danh sách ảnh dự phòng cho nút "Ảnh khác") và store `pending` (link ảnh từ file JSON
chưa tải xong, khoá = id từ, giữ thứ tự trong file bằng `seq`).

**Cách lưu sổ** (`lib/background/store.ts`, `lib/word-keys.ts`): mỗi từ một mục riêng, nên lưu / sửa /
chấm một thẻ chỉ ghi đúng từ đó (`patchWord`); `setWords` tự so khác biệt với bản đã lưu (giữ trong bộ
nhớ service worker). Chrome chỉ gửi đúng mục thay đổi tới các trang đang mở. Với 5.000 từ, mỗi thao tác
khoảng 80 ms. Sổ kiểu cũ (một mảng `words`) được tự chuyển ở lần chạy đầu.

## Content script nhẹ và bảng nổi đầy đủ

- `entrypoints/content/index.ts` chạy trên mọi trang: chỉ có nút "Tra | Lưu từ" và nút nổi, đọc
  `settings` + `wordStats` (không đọc cả sổ), CSS viết tay `assets/content-lite.css`.
- Khi người dùng bấm (nút nổi, "Tra", "Lưu từ", thông báo từ background), script nhẹ `import()`
  `floating-ui.js` (khai báo trong `web_accessible_resources`), gỡ giao diện của mình và trao lại việc
  đang làm dở (`InitialAction` trong `FloatingUI.svelte`). Hai script chạy trong cùng isolated world.
- Giao diện nằm trong Shadow DOM và được đưa lên top layer (Popover API, `lib/content/top-layer.ts`)
  để không bị CSS hay header / video của trang web che.

## Tìm kiếm

`lib/search.ts`, dùng ở trang sổ và bảng nổi; lọc và xếp hạng ngay trong bộ nhớ (không chỉ mục):

- **Bỏ dấu**: so trên chữ đã chuẩn hoá (chữ thường, bỏ dấu, "đ" → "d"). Gõ có dấu thì khớp đúng cả dấu được ưu tiên.
- **Xếp hạng**: khớp đúng cả từ > khớp đầu từ > khớp đầu một chữ > chứa bên trong; khớp ở từ > nghĩa > tag.
  Điểm bằng nhau thì theo cách sắp xếp đang chọn.
- **Gõ sai**: khoảng cách chỉnh sửa Damerau–Levenshtein (đổi / thêm / bớt / đảo 2 ký tự); cho phép 0 lỗi
  (≤3 ký tự), 1 lỗi (4–5), 2 lỗi (≥6); so cả với phần đầu của từ khi đang gõ dở. Gõ sai trong nghĩa chỉ
  hiện khi không có kết quả khớp thật.
- **Câu ngữ cảnh**: chỉ khớp đúng (đã bỏ dấu), không đoán gõ sai; xếp sau từ / nghĩa / tag, trên mọi kết quả gõ sai.
- `#tag`: chỉ tìm theo tag. Chữ chuẩn hoá của mỗi từ được nhớ theo object (WeakMap).
- **Tô sáng chữ khớp** (`matchRanges` + `SearchMark.svelte`, `Highlight.svelte` cho câu ngữ cảnh): cùng quy tắc
  bỏ dấu / gõ sai, tô đúng chữ có dấu trong chữ gốc ("cau" → "cầu"); kiểu `.search-hit` trong `assets/theme.css`.
- 5.000 từ: khoảng 10–17 ms mỗi lượt tìm.

**Vẽ bảng nhẹ:** bảng sổ dùng virtual scroll (`useVirtualizer` của `@shadcn-svelte/primitives/svelte-virtual`,
bọc TanStack Virtual; `@tanstack/virtual-core` được ghim bằng `overrides` trong package.json): chỉ vẽ các dòng
đang nằm trong khung cuộn (khoảng 15–20 dòng), chiều cao từng dòng được đo thật. Tooltip của nút dùng chung
một `TooltipHost` cho cả trang (nút chỉ mang `data-tip`, xem `IconButton`); menu ảnh (`ImageMenu`) và menu
luyện phát âm chỉ tạo khi bấm lần đầu. Gõ tìm với 5.000 từ: bảng cập nhật ~250 ms → ~90 ms.

## Đa ngôn ngữ giao diện (Tiếng Việt / English)

- Người dùng đổi trong **Cài đặt → Ngôn ngữ** (Tự động theo trình duyệt / Tiếng Việt / English).
- Từ điển: `lib/i18n/vi/*.ts` (bản gốc) và `lib/i18n/en/*.ts` (TypeScript báo lỗi nếu thiếu khoá).
- Trong component: `import { t, fmt } from "@/lib/i18n"` → `{$t("khoá", { tham số })}`, `$fmt.num(n)`, `$fmt.date(ms)`.
- Background dùng `tr()` trong `lib/i18n/bg.ts`.
- Tên / mô tả extension: `public/_locales/<ngôn ngữ>/messages.json`.
- Thêm ngôn ngữ mới: xem chú thích đầu `lib/i18n/core.ts`.

## Dịch và nhận diện ngôn ngữ

- Dịch bằng MyMemory (miễn phí, mặc định) hoặc Google Cloud Translation (API key của người dùng, chỉ lưu trên máy).
  Chọn Google mà chưa có key / chưa bật API thì tự dùng MyMemory.
- Ngôn ngữ gốc (`translateDetailed`): chữ Latin có trong từ điển tiếng Anh coi là tiếng Anh (kể cả "résumé");
  chữ viết rõ ràng (Việt có dấu, Nhật, Hàn, Thái, Nga; chữ Hán xem câu ngữ cảnh có kana không) đoán trước;
  còn lại để Google / MyMemory tự nhận diện. Kết quả lưu vào `Word.lang` (nhãn "JA", "FR"… cạnh từ),
  dùng để chọn giọng đọc, bỏ tra từ điển tiếng Anh và ẩn luyện phát âm.
- Dịch nhiều từ: chỉ các dòng đang chọn (nút "Dịch nghĩa" trên thanh thao tác hàng loạt). Trang sổ tự gửi từng từ
  (`TRANSLATE`, 2 từ cùng lúc; dùng chung `runJob` với "Tìm ảnh"), có tiến độ và nút Dừng; lỗi chung (hết lượt, mất mạng, sai key) thì dừng ngay.
  Từ không ra nghĩa được đánh dấu `Word.noMeaningAt` (đổi chữ thì xoá dấu).
- Thêm dịch vụ mới: một mục trong `lib/translate-providers.ts`, hướng dẫn trong `lib/guides/<id>.ts`,
  chữ trong `lib/i18n/{vi,en}/guide.ts`, code gọi API trong `lib/background/translate.ts`.

## Giọng đọc

- "Đọc bằng": giọng người thật (file ghi âm từ Wiktionary qua Free Dictionary API) + giọng máy Chrome,
  giọng người thật + giọng Google, hoặc luôn giọng Google (`lib/background/speech.ts`, `google-tts.ts`).
- Chữ không phải tiếng Anh: bỏ qua từ điển, dùng giọng Google của ngôn ngữ đó (vd. `vi-VN-Neural2-A`) hoặc
  giọng máy của ngôn ngữ đó; máy không có giọng thì báo rõ thay vì đọc bằng giọng Anh.
- Âm thanh phát trong offscreen document (`entrypoints/offscreen`).

## Ghi âm và nhận diện giọng nói

- Nhập bằng giọng nói ở form thêm từ (`DictateButton.svelte`): ô "Từ" nghe tiếng Anh, ô "Nghĩa" nghe theo
  "Dịch sang". Google Speech-to-Text (`STT_DICTATE`) nếu có key, không thì Web Speech API của Chrome.
- Luyện phát âm (`PronounceCheck.svelte`, `STT_RECOGNIZE`): Google nghe rồi chấm Chuẩn / Gần đúng / Chưa đúng.
- Ghi âm dùng chung `lib/mic.ts` (WebM/Opus, tự dừng khi ngừng nói theo cài đặt `sttSilence`).
- Popup không tự hỏi quyền micro: lần đầu mở `vocab.html#mic` để cấp quyền một lần cho extension.

## Google Cloud

- Một API key dùng chung cho Dịch, Text-to-Speech, Speech-to-Text; gửi qua header `X-Goog-Api-Key`.
- Kiểm tra key (`lib/background/google-check.ts`): tự chạy khi đổi key, gọi thử cả 3 API bằng yêu cầu rất nhỏ,
  phân loại lỗi (key sai, chưa bật API, key giới hạn API / website, chưa bật thanh toán) và lưu vào `googleCheck`.
  Giao diện khoá tính năng của API chưa dùng được và hiện nút mở đúng trang Google Cloud Console để sửa.
- Mức dùng trong tháng: extension tự đếm (`google-usage.ts`), vì Cloud Monitoring API không dùng được với API key.

## Ảnh minh hoạ

- Tự tìm **khi lưu từ** (tắt được trong Cài đặt): Wikipedia trước, rồi Openverse (ảnh giấy phép mở).
  **Không** tự tìm khi mở trang sổ hay nhập file: các từ đó tìm bằng nút "Tìm ảnh" trong menu ảnh, hoặc chọn
  nhiều dòng rồi bấm "Tìm ảnh" trên thanh thao tác hàng loạt (lần lượt từng từ, có tiến độ và nút Dừng).
  Mở trang sổ chỉ dọn ảnh của các từ đã xoá (`IMAGE_CLEANUP`).
- **Nhập file có link ảnh**: cột "Ảnh" / "Image" của CSV (file sao lưu còn có cột `imageCredit`, `imagePage`,
  `imageSource` để giữ nguồn / ghi công); JSON sao lưu của bản cũ: `image.current.src`. Nhập xong, trang sổ tải lần lượt (`IMAGE_IMPORT`, tiến độ + nút Dừng
  trong thông báo); link hỏng / trang chặn tải thì bỏ qua và báo số ảnh không tải được. Ảnh tự tải lên không có
  link nên không khôi phục được từ file sao lưu.
  Hàng đợi bền: `importWords` ghi link vào store `pending`; mỗi ảnh tải xong (hoặc lỗi riêng ảnh đó) thì bị xoá khỏi
  hàng đợi. Đóng trang giữa chừng thì lần mở trang sổ sau tự tải tiếp (`IMAGE_PENDING`, thông báo "Đang tải tiếp…");
  bấm Dừng thì xoá cả hàng đợi (`IMAGE_PENDING_CLEAR`). Chỉ một tab sổ tải một lúc (`navigator.locks`
  "vocab-image-import"); tab đang tải tự lấy cả link của file nhập thêm sau đó.
  Từ tiếng khác: Wikipedia đúng ngôn ngữ của từ, rồi dịch sang tiếng Anh để tìm thêm.
- Tự đặt ảnh: tải lên, dán ảnh / link (Ctrl+V), kéo thả. Link bị trang chặn thì xin quyền riêng trang đó
  (`optional_host_permissions`).
- Giới hạn khi tải (`download` trong `lib/background/images.ts`): 20 MB (đọc dần, dừng ngay khi vượt),
  50 megapixel (đọc kích thước từ đầu file trước khi giải nén), 20 giây. Ảnh lưu lại luôn là 480px WebP.

## Xuất, sao lưu và nhập (CSV)

- `exportCsv` (`lib/words.ts`): các cột dễ đọc theo ngôn ngữ giao diện (Từ, Nghĩa, Tag, Ngữ cảnh, Nguồn, Số lần lưu,
  Ngày lưu `YYYY-MM-DD HH:mm`, Ảnh), rồi các cột sao lưu tên tiếng Anh cố định (`EXTRA_COLUMNS` trong `lib/csv.ts`):
  `title, lang, meaningAuto, imageCredit, imagePage, imageSource, review, dict` (review / dict là JSON trong ô).
  "Xuất CSV" = danh sách đang lọc, "Sao lưu toàn bộ" = cả sổ; cùng một định dạng. Có BOM để Excel đọc đúng tiếng Việt.
- `csvTemplate`: file mẫu (tiêu đề cột + 3 dòng ví dụ) để tự điền.
- `csvToWords` (`lib/csv.ts`, chạy ở trang sổ): nhận dấu phân cách `,` `;` hoặc Tab, ô trong ngoặc kép (cả xuống dòng);
  tên cột tiếng Việt / tiếng Anh, không phân biệt dấu và hoa thường; ngày dạng ISO hoặc `dd/mm/yyyy`.
  Không có dòng tiêu đề nào nhận ra thì cột 1 = từ, cột 2 = nghĩa. Kết quả gửi `IMPORT` như trước.
- Nút nhập vẫn nhận file `.json` sao lưu của bản cũ.
- Chống chèn công thức: `csvCell` thêm `'` trước ô bắt đầu bằng `= + - @` (Tab / xuống dòng) để Excel không chạy
  công thức (câu ngữ cảnh lấy từ trang web bất kỳ); `csvToWords` bỏ dấu `'` đó khi nhập lại.

### Kiểm tra dữ liệu khi nhập

File có thể do người dùng sửa tay, nên mọi trường đều được kiểm tra (`lib/words.ts`, gọi trong `importWords`):
- Trang sổ: file tối đa 20 MB (`MAX_IMPORT_BYTES`); CSV có ký tự `�` (lưu sai mã hoá, vd. Excel "CSV" kiểu cũ) thì
  **không nhập**, báo lưu lại bằng "CSV UTF-8". Ngày không có thật (31/02) thì bỏ, dùng ngày nhập.
- Background (`IMPORT_LIMITS`): tối đa 50.000 dòng mỗi lần; nghĩa / ngữ cảnh cắt ở 2.000 ký tự, tiêu đề 300;
  `url`, link ảnh, trang ảnh chỉ nhận http(s) (`safeHttpUrl`, bỏ `javascript:` / `data:`…); số lần lưu 1…9999;
  ngày lưu từ năm 2000 tới hiện tại (`safeTime`); `review` phải đủ trường đúng kiểu (`safeReview`, sai thì coi như
  chưa ôn); `dict` chỉ giữ chữ ngắn và audio https (`safeDict`).
- Kết quả trả về `skipped` { duplicate, invalid, clipped, overLimit } để trang báo số dòng bị bỏ qua / bị cắt.

## Thẻ tra từ khi bôi đen

- `entrypoints/content/LookupCard.svelte`: phiên âm, từ loại, định nghĩa, ngữ cảnh, ví dụ, từ đồng nghĩa,
  nút EN ⇄ ngôn ngữ đích. Dữ liệu: `LOOKUP` (Free Dictionary API) và `LOOKUP_TRANSLATE`.
- Chữ không phải tiếng Anh: hiện thẳng bản dịch kèm nhãn "Tiếng Nhật → Tiếng Việt".

## Chuyển dữ liệu từ bản extension cũ (thư mục `vocab-saver`)

Bản mới có ID khác nên không thấy sổ cũ:

1. Ở bản cũ: mở sổ đầy đủ → **Sao lưu JSON** (bản cũ chỉ có JSON).
2. Gỡ bản cũ khỏi `chrome://extensions`.
3. Cài bản mới, mở sổ đầy đủ → **Dữ liệu → Nhập CSV** rồi chọn file `.json` đó. Tag, phiên âm và tiến độ ôn tập được giữ nguyên.
