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
  }: {
    layout?: "row" | "compact";
    /** Thêm dữ liệu khi lưu (vd. bảng nổi gắn câu ngữ cảnh + trang nguồn). Nhận từ sắp lưu. */
    extra?: (word: string) => Record<string, unknown>;
    onresult?: (text: string, ok: boolean) => void;
  } = $props();

  const s = new MeaningSuggest();
  let tags = $state("");
  let wordInput = $state<HTMLInputElement | null>(null);
  let meaningInput = $state<HTMLInputElement | null>(null);
  const listId = `tag-options-${Math.random().toString(36).slice(2, 8)}`;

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
    wordInput?.focus();
  }
</script>

{#if layout === "compact"}
  <!-- Popup: 2 hàng gọn (từ + nghĩa / tag + nút), ô cao 32px, chữ 14px -->
  <form class="flex flex-col gap-2" autocomplete="off" onsubmit={submit}>
    <div class="grid grid-cols-2 gap-2">
      <div class="relative">
      <Input
        bind:ref={wordInput}
        bind:value={s.word}
        oninput={() => s.wordChanged()}
        placeholder={$t("add.wordPlaceholder")}
        aria-label={$t("add.word")}
        maxlength={MAX_WORD_LEN}
        required
        class="h-8 pr-8 text-sm"
      />
      <DictateButton lang={wordLang} label={$t("dictate.word")} onresult={(x) => heardWord(x, true)} oninterim={(x) => heardWord(x, false)} onerror={dictateError} />
      </div>
      <div class="relative">
      <Input
        bind:ref={meaningInput}
        bind:value={s.meaning}
        oninput={() => s.meaningEdited()}
        placeholder={s.pending ? $t("add.translating") : $t("add.meaning")}
        aria-label={$t("add.meaning")}
        class={cn("h-8 pr-8 text-sm", s.auto && "bg-brand-soft italic")}
        title={s.auto ? $t("auto.meaningHint") : undefined}
      />
      <DictateButton lang={meaningLang} label={$t("dictate.meaning")} onresult={heardMeaning} oninterim={heardMeaning} onerror={dictateError} />
      </div>
    </div>
    <div class="flex gap-2">
      <Input bind:value={tags} list={listId} placeholder={$t("add.tagsPlaceholder")} aria-label={$t("add.tags")} class="h-8 flex-1 text-sm" />
      <Button type="submit" size="sm" class="px-3"><Plus /> {$t("add.submit")}</Button>
    </div>
    <datalist id={listId}>
      {#each allTags($words) as { tag } (tag)}<option value={tag}></option>{/each}
    </datalist>
  </form>
{:else}
  <form class="flex flex-wrap gap-2" autocomplete="off" onsubmit={submit}>
    <div class="relative min-w-48 flex-1">
    <Input
      bind:ref={wordInput}
      bind:value={s.word}
      oninput={() => s.wordChanged()}
      placeholder={$t("add.wordPlaceholderLong")}
      aria-label={$t("add.word")}
      maxlength={MAX_WORD_LEN}
      required
      class="pr-9 text-sm"
    />
    <DictateButton lang={wordLang} label={$t("dictate.word")} onresult={(x) => heardWord(x, true)} oninterim={(x) => heardWord(x, false)} onerror={dictateError} class="right-1.5" />
    </div>
    <div class="relative min-w-48 flex-1">
    <Input
      bind:ref={meaningInput}
      bind:value={s.meaning}
      oninput={() => s.meaningEdited()}
      placeholder={s.pending ? $t("add.translating") : $t("add.meaningOptional")}
      aria-label={$t("add.meaning")}
      class={cn("pr-9 text-sm", s.auto && "bg-brand-soft italic")}
      title={s.auto ? $t("auto.meaningHint") : undefined}
    />
    <DictateButton lang={meaningLang} label={$t("dictate.meaning")} onresult={heardMeaning} oninterim={heardMeaning} onerror={dictateError} class="right-1.5" />
    </div>
    <Input bind:value={tags} list={listId} placeholder={$t("add.tagsPlaceholderLong")} aria-label={$t("add.tags")} class="w-52 text-sm" />
    <Button type="submit"><Plus /> {$t("add.submitLong")}</Button>
    <datalist id={listId}>
      {#each allTags($words) as { tag } (tag)}<option value={tag}></option>{/each}
    </datalist>
  </form>
{/if}
