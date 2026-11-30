# Sổ từ vựng — Vocab Notebook

Chrome extension giúp bạn **học từ vựng ngay trong lúc đọc web**: bôi đen một từ để tra nghĩa và lưu vào sổ,
kèm câu ngữ cảnh, phiên âm, giọng đọc, ảnh minh hoạ, rồi ôn lại bằng flashcard theo lịch lặp lại ngắt quãng.

*A Chrome extension for learning vocabulary while you read: highlight a word to look it up and save it with
its context sentence, pronunciation, audio and a picture, then review with spaced-repetition flashcards.
The interface is available in Vietnamese and English.*

![Sổ từ vựng](docs/screenshots/vocab.png)

## Tính năng

**Lưu và tra từ khi đọc web**
- Bôi đen chữ trên bất kỳ trang nào → nút **Tra | Lưu từ**. Cũng lưu được bằng menu chuột phải hoặc phím tắt `Alt+Shift+S`.
- **Thẻ tra từ**: phiên âm, nghe phát âm, từ loại, định nghĩa tiếng Anh, câu bạn đang đọc, ví dụ, từ đồng nghĩa,
  bản dịch sang tiếng Việt (hoặc ngôn ngữ khác) chỉ với một nút.
- Mỗi từ lưu kèm **câu ngữ cảnh** và **trang nguồn**.
- Nút nổi ở góc màn hình mở bảng mini để thêm và tìm từ nhanh. Nút có thể là thú cưng có hoạt hình (mèo hoặc chó: tự ngồi, đứng, vẫy tay, ngủ gật; kéo thì bị xách ở đỉnh đầu và đung đưa) hoặc nút tròn; chỉnh được cỡ, màu lông, tự neo vào mép trái / phải và khoảng cách tới mép trong Cài đặt.

**Sổ từ vựng**
- Tự dịch nghĩa khi lưu, tự thêm **phiên âm**, **ảnh minh hoạ** (Wikipedia, Openverse) — ảnh sai thì đổi, tải lên hoặc dán link.
- Gắn **tag**, lọc theo nghĩa / ngày lưu, thao tác hàng loạt.
- **Tìm kiếm thông minh**: không cần gõ dấu ("cau" ra "cây cầu"), gõ sai vẫn ra ("recieve" → "receive"), tìm cả trong câu ngữ cảnh, kết quả liên quan nhất lên đầu.
- Xuất / sao lưu ra CSV (mở bằng Excel, Google Sheets) và nhập lại bằng CSV; có file CSV mẫu để tự điền. File sao lưu chứa cả tiến độ ôn tập và link ảnh.
- Dịch từ **nhiều thứ tiếng**: tự nhận diện ngôn ngữ gốc (Nhật, Trung, Hàn, Pháp, Đức…), gắn nhãn "JA", "FR"… và đọc đúng giọng.

**Ôn tập**
- **Flashcard** có ảnh, lặp lại ngắt quãng: từ nhớ tốt thì lâu mới hỏi lại, từ hay quên thì hỏi lại sớm.
- Hỏi theo chiều Từ → Nghĩa, Nghĩa → Từ hoặc trộn lẫn, ôn theo tag, phím tắt 1–4.
- **Luyện phát âm**: đọc to, Google nghe và chấm Chuẩn / Gần đúng / Chưa đúng.

**Giọng nói**
- Phát âm bằng **giọng người thật** (Wiktionary), giọng máy, hoặc **giọng Google** tự nhiên; giọng Mỹ hay Anh; đọc được cả nghĩa tiếng Việt.
- **Nhập bằng giọng nói**: nói để nhập từ và nghĩa.

**Giao diện**
- Tiếng Việt / English, 6 chế độ màu (Sáng, Giấy, Bạc hà, Tối, Xanh đêm, Cà phê) hoặc theo hệ thống và màu nhấn tuỳ chọn.
- Nhẹ trên mọi trang: mỗi trang chỉ nạp khoảng 20 KB; bảng nổi đầy đủ chỉ tải khi bạn bấm.

| Thẻ tra từ khi bôi đen | Bảng nổi trên trang web |
|---|---|
| ![Thẻ tra từ](docs/screenshots/lookup.png) | ![Bảng nổi](docs/screenshots/floating-panel.png) |

| Ôn tập flashcard | Popup: cài đặt nhanh |
|---|---|
| ![Ôn tập](docs/screenshots/review.png) | ![Popup cài đặt](docs/screenshots/popup.png) |

## Cài đặt

Extension chưa có trên Chrome Web Store. Cài từ mã nguồn (cần [Node.js](https://nodejs.org) 22 trở lên):

```bash
git clone https://github.com/leviethuyhoang/vocab-extension.git
cd vocab-extension
npm install
npm run build
```

Sau đó mở `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn thư mục `.output/chrome-mv3`.
Cần Chrome 109 trở lên (hoặc trình duyệt nhân Chromium như Edge, Brave, Cốc Cốc).

## Dùng miễn phí hay cần API key?

Mọi tính năng chính đều **miễn phí, không cần đăng ký**:

| Tính năng | Miễn phí (mặc định) | Có Google API key |
|---|---|---|
| Dịch nghĩa | MyMemory (vài trăm từ mỗi ngày) | Google Cloud Translation, chính xác hơn (500.000 ký tự miễn phí mỗi tháng) |
| Giọng đọc | Giọng người thật từ từ điển + giọng máy | Giọng Google tự nhiên, nhiều ngôn ngữ (1 triệu ký tự miễn phí mỗi tháng) |
| Nhập bằng giọng nói | Nhận diện có sẵn của Chrome | Google Speech-to-Text |
| Luyện phát âm | — | Google Speech-to-Text (60 phút miễn phí mỗi tháng) |

Trong extension có **trang hướng dẫn lấy Google API key từng bước** cho người không rành kỹ thuật
(Cài đặt → Google Cloud → "Chưa có key? Xem hướng dẫn"). Sau khi dán key, extension tự kiểm tra cả 3 dịch vụ
và chỉ chỗ bật nếu thiếu. Key chỉ lưu trên máy bạn.

![Cài đặt](docs/screenshots/settings.png)

## Quyền riêng tư

- Sổ từ vựng, cài đặt và ảnh **chỉ lưu trên máy bạn** (`chrome.storage` và IndexedDB của extension). Không có máy chủ riêng, không thu thập dữ liệu.
- Extension chỉ gửi dữ liệu tới các dịch vụ cần cho tính năng bạn dùng:
  - từ cần tra → [Free Dictionary API](https://dictionaryapi.dev);
  - từ / câu cần dịch → MyMemory, hoặc Google Cloud nếu bạn nhập key của mình;
  - từ cần tìm ảnh → Wikipedia, Openverse;
  - đoạn ghi âm (khi bạn bấm micro) → Google Speech-to-Text nếu dùng key, hoặc nhận diện có sẵn của Chrome.
- Quyền "đọc và thay đổi dữ liệu trên mọi trang" dùng để hiện nút lưu từ khi bạn bôi đen; extension không đọc nội dung trang khi bạn không bôi đen.

## Phát triển

Công nghệ: [WXT](https://wxt.dev) (Manifest V3), [Svelte 5](https://svelte.dev), TypeScript, Tailwind CSS v4,
[shadcn-svelte](https://shadcn-svelte.com).

```bash
npm install        # lần đầu
npm run dev        # mở Chrome có cài sẵn extension, tự tải lại khi sửa code
npm run check      # kiểm tra kiểu TypeScript + Svelte
npm run build      # bản build: .output/chrome-mv3
npm run zip        # đóng gói .zip để đăng Chrome Web Store
```

Cấu trúc code, cách lưu dữ liệu và cách từng tính năng hoạt động: xem [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Nguồn dữ liệu

- Định nghĩa, phiên âm, giọng người thật: [Free Dictionary API](https://dictionaryapi.dev) (dữ liệu [Wiktionary](https://www.wiktionary.org), CC BY-SA).
- Ảnh minh hoạ: [Wikipedia](https://www.wikipedia.org) và [Openverse](https://openverse.org); nguồn và giấy phép của từng ảnh hiện trong menu ảnh.
- Dịch: [MyMemory](https://mymemory.translated.net), [Google Cloud Translation](https://cloud.google.com/translate).
- Icon: [Lucide](https://lucide.dev).

## Bản quyền

© 2026 HoangLVH. Bảo lưu mọi quyền.

Mã nguồn được công khai để tham khảo. Chưa cho phép sao chép, sửa đổi, phân phối lại hay dùng cho mục đích
thương mại khi chưa có sự đồng ý bằng văn bản của tác giả.

Dữ liệu lấy từ các dịch vụ bên ngoài (định nghĩa Wiktionary, ảnh Wikipedia / Openverse…) có giấy phép riêng
của từng nguồn.
