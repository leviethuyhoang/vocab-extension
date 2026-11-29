// Gợi ý nghĩa khi gõ từ: 0,6 giây sau khi ngừng gõ, dịch sang ngôn ngữ trong cài đặt "Dịch sang" và điền vào ô "Nghĩa"
// (chỉ khi ô nghĩa đang trống hoặc vẫn là gợi ý cũ; người dùng tự gõ nghĩa thì không ghi đè).
// Dùng trong form thêm từ: <input bind:value={s.word} oninput={() => s.wordChanged()} />
//                          <input bind:value={s.meaning} oninput={() => s.meaningEdited()} />
import { get } from "svelte/store";
import { send } from "./messages";
import { settings } from "./stores";

export class MeaningSuggest {
  word = $state("");
  meaning = $state("");
  /** true = nghĩa hiện tại do máy dịch (lưu kèm nhãn "tự dịch") */
  auto = $state(false);
  pending = $state(false);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #seq = 0;

  wordChanged() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.run(), 600);
  }

  meaningEdited() {
    this.auto = false;
  }

  /** Dịch ngay (vd. mở bảng nổi khi đang bôi đen một từ). */
  async run() {
    const text = this.word.trim();
    if (this.meaning && !this.auto) return; // người dùng đã tự nhập nghĩa
    if (!text) {
      if (this.auto) this.meaning = "";
      this.auto = false;
      return;
    }
    if (get(settings).autoTranslate === false) return;
    const mine = ++this.#seq;
    this.pending = true;
    const res = await send<{ ok: boolean; meaning?: string }>({ type: "TRANSLATE", text });
    if (mine !== this.#seq) return;
    this.pending = false;
    // Bỏ kết quả cũ nếu người dùng đã gõ từ khác hoặc tự nhập nghĩa trong lúc chờ.
    if (this.word.trim() !== text || (this.meaning && !this.auto)) return;
    if (res.ok && res.meaning) {
      this.meaning = res.meaning;
      this.auto = true;
    }
  }

  /** Sau khi lưu: xoá ô từ và ô nghĩa. */
  reset() {
    clearTimeout(this.#timer);
    this.#seq++;
    this.word = "";
    this.meaning = "";
    this.auto = false;
    this.pending = false;
  }
}
