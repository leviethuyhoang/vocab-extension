<script lang="ts">
  // Form thêm từ dùng chung (popup, sổ đầy đủ, bảng nổi trên trang web): gõ từ là tự gợi ý nghĩa;
  // ô tag gợi ý tag đã có, giữ nguyên sau khi lưu và nhớ cho lần sau (lastTags) để thêm liên tiếp
  // nhiều từ cùng tag. Nút micro trong ô "Từ" và "Nghĩa": nói để nhập (DictateButton).
  import { onMount } from "svelte";
  import Plus from "@lucide/svelte/icons/plus";
  import { Button } from "@/lib/components/ui/button";
  import { Input } from "@/lib/components/ui/input";
  import { send } from "@/lib/messages";
  import { settings, words } from "@/lib/stores";
  import DictateButton from "./DictateButton.svelte";
  import TagInput from "./TagInput.svelte";
  import { sttLang } from "@/lib/speech-lang";
  import { translateTarget } from "@/lib/translate-langs";
  import { MeaningSuggest } from "@/lib/suggest.svelte";
  import type { Word } from "@/lib/types";
  import { allTags, MAX_WORD_LEN } from "@/lib/words";
  import { t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  let {
    layout = "row",
    extra,
    onresult,
    onsubmitting,
    onadded,
  }: {
    layout?: "row" | "compact";
    /** Thêm dữ liệu khi lưu (vd. bảng nổi gắn câu ngữ cảnh + trang nguồn). Nhận từ sắp lưu. */
    extra?: (word: string) => Record<string, unknown>;
    onresult?: (text: string, ok: boolean) => void;
    /** Bắt đầu gửi lệnh lưu (vd. bảng nổi tạm ẩn thẻ mới cho tới khi chạy hiệu ứng). */
    onsubmitting?: () => void;
    /** Lưu xong: từ vừa lưu (duplicate = từ đã có, chỉ tăng số lần lưu). */
    onadded?: (entry: Word, duplicate: boolean) => void;
  } = $props();

  const s = new MeaningSuggest();
  let tags = $state("");
  let wordInput = $state<HTMLInputElement | null>(null);
  let meaningInput = $state<HTMLInputElement | null>(null);
  const tagOptions = $derived(allTags($words)); // mọi tag trong sổ, cho danh sách gợi ý của ô tag

  onMount(async () => {
    const { lastTags = "" } = await chrome.storage.local.get("lastTags");
    if (!tags) tags = String(lastTags);
  });

  /** Điền sẵn một từ (vd. chữ đang bôi đen), tự dịch gợi ý rồi đưa con trỏ vào ô nghĩa. */
  export function fill(word: string) {
    s.reset();
    s.word = word;
    if (word) s.run();
    setTimeout(() => (word ? meaningInput : wordInput)?.focus(), 0);
  }

  // ---------- Nhập bằng giọng nói ----------
  // Ô "Từ": tiếng Anh theo giọng đang chọn (Mỹ/Anh); ô "Nghĩa": ngôn ngữ trong "Dịch sang".
  const wordLang = $derived($settings.accent === "uk" ? "en-GB" : "en-US");
  const meaningLang = $derived(sttLang(translateTarget($settings)));
  const clean = (text: string) => text.replace(/[.。!?！？]+$/, "").trim();
  function heardWord(text: string, final: boolean) {
    s.word = clean(text);
    if (final) {
      s.run(); // gợi ý nghĩa ngay
      meaningInput?.focus();
    }
  }
  function heardMeaning(text: string) {
    s.meaning = clean(text);
    s.meaningEdited();
  }
  const dictateError = (text: string) => onresult?.(text, false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    onsubmitting?.();
    const res = await send<{ ok: boolean; error?: string; duplicate?: boolean; entry?: Word }>({
      type: "SAVE_WORD",
      data: { word: s.word, meaning: s.meaning, meaningAuto: s.auto, tags, ...extra?.(s.word) },
    });
    if (!res.ok || !res.entry) return onresult?.(res.error || $t("common.saveFailed"), false);
    onresult?.(
      res.duplicate
        ? $t("add.duplicate", { word: res.entry.word })
        : res.entry.meaning
          ? $t("add.addedWithMeaning", { word: res.entry.word, meaning: res.entry.meaning })
          : $t("add.added", { word: res.entry.word }),
      true
    );
    chrome.storage.local.set({ lastTags: tags.trim() });
    s.reset();
    if (onadded) onadded(res.entry, !!res.duplicate);
    else wordInput?.focus();
  }
</script>

<!-- Ô "Từ" và ô "Nghĩa" (kèm nút micro) dùng chung cho 2 bố cục; chỉ khác kích thước. -->
{#snippet wordField(wrapClass: string, inputClass: string, micClass: string, placeholder: string)}
  <div class={cn("relative", wrapClass)}>
    <Input
      bind:ref={wordInput}
      bind:value={s.word}
      oninput={() => s.wordChanged()}
      {placeholder}
      aria-label={$t("add.word")}
      maxlength={MAX_WORD_LEN}
      required
      class={inputClass}
    />
    <DictateButton
      lang={wordLang}
      label={$t("dictate.word")}
      onresult={(x) => heardWord(x, true)}
      oninterim={(x) => heardWord(x, false)}
      onerror={dictateError}
      class={micClass}
    />
  </div>
{/snippet}

{#snippet meaningField(wrapClass: string, inputClass: string, micClass: string, placeholder: string)}
  <div class={cn("relative", wrapClass)}>
    <Input
      bind:ref={meaningInput}
      bind:value={s.meaning}
      oninput={() => s.meaningEdited()}
      placeholder={s.pending ? $t("add.translating") : placeholder}
      aria-label={$t("add.meaning")}
      class={cn(inputClass, s.auto && "bg-brand-soft italic")}
      title={s.auto ? $t("auto.meaningHint") : undefined}
    />
    <DictateButton lang={meaningLang} label={$t("dictate.meaning")} onresult={heardMeaning} oninterim={heardMeaning} onerror={dictateError} class={micClass} />
  </div>
{/snippet}

{#if layout === "compact"}
  <!-- Popup / bảng nổi: 2 hàng gọn (từ + nghĩa / tag + nút), ô cao 32px, chữ 14px -->
  <form class="flex flex-col gap-2" autocomplete="off" onsubmit={submit}>
    <div class="grid grid-cols-2 gap-2">
      {@render wordField("", "h-8 pr-8 text-sm", "", $t("add.wordPlaceholder"))}
      {@render meaningField("", "h-8 pr-8 text-sm", "", $t("add.meaning"))}
    </div>
    <div class="flex gap-2">
      <TagInput bind:value={tags} suggestions={tagOptions} placeholder={$t("add.tagsPlaceholder")} label={$t("add.tags")} class="min-w-0 flex-1" compact up />
      <Button type="submit" size="sm" class="px-3"><Plus /> {$t("add.submit")}</Button>
    </div>
  </form>
{:else}
  <!-- Trang sổ: một hàng -->
  <form class="flex flex-wrap gap-2" autocomplete="off" onsubmit={submit}>
    {@render wordField("min-w-48 flex-1", "pr-9 text-sm", "right-1.5", $t("add.wordPlaceholderLong"))}
    {@render meaningField("min-w-48 flex-1", "pr-9 text-sm", "right-1.5", $t("add.meaningOptional"))}
    <TagInput bind:value={tags} suggestions={tagOptions} placeholder={$t("add.tagsPlaceholderLong")} label={$t("add.tags")} class="w-64" />
    <Button type="submit"><Plus /> {$t("add.submitLong")}</Button>
  </form>
{/if}
