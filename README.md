# Sổ từ vựng — Chrome extension (Svelte 5 + WXT + Tailwind + shadcn-svelte)

Lưu từ vựng bằng cách bôi đen trên trang web hoặc nhập tay; tra phiên âm, tự dịch nghĩa,
gắn tag, lọc, ôn tập flashcard với lịch ôn ngắt quãng.

## Lệnh

```bash
npm install        # lần đầu
npm run dev        # mở Chrome có cài sẵn extension, tự reload khi sửa code
npm run build      # tạo bản để cài: .output/chrome-mv3
npm run check      # kiểm tra kiểu TypeScript + Svelte
npm run zip        # đóng gói .zip để đăng Chrome Web Store
```

Cài bản build: `chrome://extensions` → bật Developer mode → **Load unpacked** → chọn `.output/chrome-mv3`.

## Chuyển dữ liệu từ bản extension cũ (thư mục `vocab-saver`)

Bản mới có ID khác nên **không thấy sổ từ vựng cũ**. Cấu trúc dữ liệu giữ nguyên, nên:

1. Ở bản cũ: mở sổ đầy đủ → **Sao lưu JSON**.
2. Gỡ bản cũ khỏi `chrome://extensions` (để hai bản không cùng chèn nút nổi vào trang).
3. Cài bản mới (Load unpacked `.output/chrome-mv3`).
4. Ở bản mới: mở sổ đầy đủ → **Nhập JSON** → chọn file vừa sao lưu. Tag, phiên âm và tiến độ ôn tập được giữ nguyên.

## Cấu trúc

```
entrypoints/
  background.ts          Service worker: nơi duy nhất ghi dữ liệu; nhận lệnh từ các trang
  offscreen/             Trang ẩn phát file âm thanh phát âm
  popup/App.svelte       Popup khi bấm icon
  vocab/App.svelte       Sổ đầy đủ (lọc, bảng, thao tác hàng loạt, cài đặt)
  review/App.svelte      Ôn tập flashcard
  content/               Giao diện nổi trên mọi trang (Shadow DOM, CSS riêng — không dùng Tailwind)
lib/
  background/            Logic của background: lưu từ, tag, từ điển, dịch, phát âm
  components/            Component dùng chung (TagChip, SpeakButton, SettingsPanel, ConfirmHost…)
  components/ui/         Component shadcn-svelte (thêm bằng: npx shadcn-svelte@latest add <tên>)
  stores.ts              Dữ liệu dùng chung, tự đồng bộ với chrome.storage
  srs.ts                 Lịch ôn tập ngắt quãng
  theme.ts               Theme (Sáng/Tối/Giấy + màu nhấn), nối vào biến màu của shadcn
  words.ts               Hàm xử lý từ, tag, tìm kiếm, xuất file
assets/app.css           Tailwind v4 + bảng màu shadcn theo theme
public/icon/             Icon extension (16/32/48/128)
```

Dữ liệu trong `chrome.storage.local`: `words` (sổ từ vựng), `settings` (cài đặt),
`lastTags` (tag dùng lần trước ở bảng nổi), `reviewSelection` (từ chọn để ôn).

## Đa ngôn ngữ (Tiếng Việt / English)

- Người dùng đổi ngôn ngữ trong **Cài đặt → Ngôn ngữ** (Tự động theo trình duyệt / Tiếng Việt / English); popup, sổ, ôn tập, bảng nổi và thông báo từ background đổi theo ngay.
- Từ điển: `lib/i18n/vi/*.ts` (bản gốc) và `lib/i18n/en/*.ts` (bản dịch, TypeScript báo lỗi nếu thiếu khoá).
- Trong component: `import { t, fmt } from "@/lib/i18n"` → `{$t("khoá", { tham số })}`, `$fmt.num(n)`, `$fmt.date(ms)`.
- Tên / mô tả extension trong trang Extensions: `public/_locales/<ngôn ngữ>/messages.json` (theo ngôn ngữ trình duyệt).
- Thêm ngôn ngữ mới: xem chú thích đầu `lib/i18n/core.ts`.

## Ảnh minh hoạ tự động

- Khi lưu từ, background tìm ảnh miễn phí: Wikipedia (ảnh đại diện bài viết) trước, không có thì Openverse (ảnh giấy phép mở). Tắt trong Cài đặt → "Tự thêm ảnh minh hoạ".
- Ảnh thu nhỏ 480px, nén WebP (~20 KB/ảnh), lưu trong IndexedDB của extension (`lib/background/images.ts`); thông tin nguồn / giấy phép ở `word.image`.
- Từ cũ chưa có ảnh: mỗi lần mở trang sổ, tìm thêm tối đa 8 từ.
- Bấm vào ảnh (trang sổ, popup) để xem lớn, xem nguồn, "Ảnh khác" hoặc "Bỏ ảnh".
- Tự đặt ảnh: "Tải ảnh lên", dán link ảnh (ô "Dán link ảnh" hoặc Ctrl+V; trang chặn tải thì extension xin quyền riêng trang đó — `optional_host_permissions`), dán ảnh (Ctrl+V) khi menu ảnh đang mở, hoặc kéo thả ảnh vào ô ảnh / menu. Ảnh được thu nhỏ + nén ở phía trang (`lib/image-file.ts`) rồi gửi background lưu (`IMAGE_SET`). Trong popup chỉ dán được (hộp chọn file làm popup tự đóng).
- File sao lưu JSON chưa kèm ảnh: nhập lại thì ảnh được tìm lại tự động.

## Dịch vụ dịch & trang hướng dẫn lấy API key

- Cài đặt → Dịch nghĩa → "Dịch bằng": MyMemory (miễn phí, mặc định) hoặc Google Cloud Translation (API key của người dùng, chỉ lưu trên máy).
- Trang `guide.html#<dịch vụ>` (entrypoints/guide): hướng dẫn từng bước cho người dùng phổ thông, có đánh dấu "đã xong", dán + kiểm tra key ngay trong trang, mục lỗi thường gặp.
- Thêm dịch vụ mới: một mục trong `lib/translate-providers.ts`, hướng dẫn trong `lib/guides/<id>.ts`, chữ trong `lib/i18n/{vi,en}/guide.ts`, code gọi API trong `lib/background/translate.ts`. DeepL và Microsoft Translator đã có chỗ ("Sắp có").
- Giọng đọc Google (Cloud Text-to-Speech): Cài đặt → Phát âm → "Giọng đọc" (ghi âm từ điển + giọng Chrome / ghi âm từ điển + giọng Google / luôn giọng Google). Dùng chung API key với dịch (`lib/background/google-tts.ts`).
- Đọc nhiều ngôn ngữ (`lib/lang.ts`: đoán ngôn ngữ; `lib/speech-lang.ts`: mã giọng đọc / nhận diện): nút 🔊 cạnh nghĩa (sổ, bảng nổi, thẻ ôn tập, thẻ tra từ) đọc theo ngôn ngữ "Dịch sang". Chữ không phải tiếng Anh (đoán theo chữ viết: chữ Việt có dấu, Hán, Nhật, Hàn, Thái, Kirin) bỏ qua từ điển, dùng giọng Google của ngôn ngữ đó (vd. `vi-VN-Neural2-A`) nếu đang chọn giọng Google, không thì giọng máy của ngôn ngữ đó; máy không có giọng thì báo rõ thay vì đọc bằng giọng Anh.
- Dịch từ nhiều thứ tiếng (`lib/background/translate.ts` → `translateDetailed`): chữ Latin có trong từ điển tiếng Anh coi là tiếng Anh (kể cả "résumé"); chữ viết rõ ràng (Việt có dấu, Nhật, Hàn, Thái, Nga; chữ Hán xem câu ngữ cảnh có kana không) đoán trước; còn lại để Google / MyMemory tự nhận diện. Ngôn ngữ nhận ra lưu vào `Word.lang` (hiện nhãn "JA", "FR"… cạnh từ), dùng để chọn giọng đọc, bỏ tra từ điển tiếng Anh và ẩn luyện phát âm. Chữ đã cùng ngôn ngữ "Dịch sang" thì không dịch.
- Ảnh cho từ tiếng khác (`searchImages` trong `lib/background/images.ts`): Wikipedia đúng ngôn ngữ của từ (vd. ja.wikipedia.org cho 散歩), rồi dịch từ sang tiếng Anh để tìm thêm trên Wikipedia tiếng Anh + Openverse. Từ tiếng khác từng bị bỏ qua ở bản cũ được tìm lại tự động khi mở sổ.
- Nhập bằng giọng nói trong form thêm từ (`lib/components/DictateButton.svelte`, `lib/mic.ts`): nút micro trong ô "Từ" (tiếng Anh theo giọng Mỹ/Anh) và ô "Nghĩa" (ngôn ngữ "Dịch sang"). Có Google key + Speech-to-Text API thì ghi âm (tự dừng khi ngừng nói) và gửi Google (`STT_DICTATE`); không có thì dùng nhận diện có sẵn của Chrome (Web Speech API). Popup không tự hỏi quyền micro: lần đầu mở `vocab.html#mic` để cấp quyền một lần. Không hiện trên bảng nổi trong trang web.
- Cài đặt tách 2 mục: **Giọng đọc** (đọc từ: ghi âm từ điển / Google / giọng máy, tốc độ, giọng Mỹ/Anh) và **Ghi âm & nhận diện giọng nói** (`sttEngine`: tự động / Google / Chrome, `sttSilence`: tự dừng sau bao lâu im lặng, trạng thái quyền micro, bật/tắt micro ở form thêm từ `dictateOn` và luyện phát âm `pronounceOn`).
- **Cách lưu sổ** (`lib/background/store.ts`, `lib/word-keys.ts`): mỗi từ một mục `w:<id>` trong `chrome.storage.local`, thứ tự ở `wordIds`, tổng số từ ở `wordStats`. Lưu / sửa / chấm một thẻ chỉ ghi đúng từ đó (`patchWord`) thay vì ghi lại cả sổ; `setWords` tự so khác biệt. Sổ cũ dạng mảng `words` tự chuyển ở lần chạy đầu. Danh sách ảnh dự phòng ("Ảnh khác") nằm trong IndexedDB (store `candidates`), từ chỉ giữ ảnh đang dùng (`image.current`, `image.total`).
- **Content script nhẹ** (`entrypoints/content/index.ts`, ~20 KB, CSS viết tay `assets/content-lite.css`): chỉ có nút "Tra | Lưu từ" và nút nổi (đọc `wordStats`, không đọc cả sổ). Bảng nổi đầy đủ (`entrypoints/floating-ui.ts`, Svelte + Tailwind) được `import()` khi người dùng bấm lần đầu, rồi nhận lại việc đang làm dở (`InitialAction`).
- Giới hạn khi tải ảnh (tự tìm hoặc link dán vào, `download` trong `lib/background/images.ts`): tối đa 20 MB (đọc dần, dừng ngay khi vượt, kể cả khi máy chủ không báo kích thước), 50 megapixel (đọc kích thước từ đầu file PNG/JPEG/GIF/WebP trước khi giải nén), 20 giây. Ảnh lưu lại luôn là 480px WebP.
- Kiểm tra Google API key (`lib/background/google-check.ts`, `lib/google-check.ts`): nút "Kiểm tra" (và tự chạy mỗi khi đổi key) gọi thử thật cả 3 API (Dịch, Text-to-Speech, Speech-to-Text) bằng yêu cầu rất nhỏ, phân loại lỗi (key sai, chưa bật API, key giới hạn API, giới hạn theo website, chưa bật thanh toán) và lưu vào `chrome.storage.local.googleCheck`. Giao diện khoá lựa chọn/tính năng của API chưa dùng được, hiện nút mở đúng trang Google Cloud Console để sửa; background tự dùng phương án thay thế (MyMemory, ghi âm từ điển + giọng máy).
- Mức dùng Google trong tháng: extension tự đếm số ký tự đã dịch / đọc (`lib/background/google-usage.ts`) và hiện trong mục Google Cloud của Cài đặt. Cloud Monitoring API không dùng được với API key (cần OAuth / service account).
- Luyện phát âm (Google Speech-to-Text): nút micro "Đọc thử" dưới thẻ ôn tập và cạnh mỗi từ trong bảng sổ (`lib/components/PronounceCheck.svelte`). Ghi âm tối đa 3,5 giây (WebM/Opus), background gửi Google (`lib/background/google-stt.ts`), trang chấm Chuẩn / Gần đúng / Chưa đúng. Đếm số giây đã dùng (miễn phí 60 phút/tháng). Chỉ hiện khi đã có Google API key; popup không xin quyền micro được nên không có nút này.

## Thẻ tra từ khi bôi đen

- Bôi đen trên trang web → nút đôi "Tra | Lưu từ". "Tra" mở thẻ (`entrypoints/content/LookupCard.svelte`): từ + phiên âm + nghe, từ loại, định nghĩa tiếng Anh, câu ngữ cảnh đang đọc, ví dụ, từ đồng nghĩa; nút EN ⇄ ngôn ngữ đích để xem bản dịch (theo "Dịch sang" + dịch vụ dịch đang chọn); lưu vào sổ một chạm.
- Cài đặt → Trên trang web → "Bôi đen là mở luôn thẻ tra từ" (từ / cụm ≤ 4 chữ).
- Dữ liệu: Free Dictionary API (`lookupEntry` trong `lib/background/dictionary.ts`), message `LOOKUP` / `LOOKUP_TRANSLATE`.
