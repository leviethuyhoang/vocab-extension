<script lang="ts">
  // Thẻ tra từ khi bôi đen trên trang web: từ + phiên âm + nghe, từ loại, định nghĩa tiếng Anh
  // (Free Dictionary API), câu ngữ cảnh đang đọc, ví dụ, từ đồng nghĩa; chuyển sang bản dịch theo
  // "Dịch sang" (EN → VI…); lưu vào sổ bằng một nút. Nằm trong Shadow DOM của bảng nổi (FloatingUI).
  import BookmarkCheck from "@lucide/svelte/icons/bookmark-check";
  import BookmarkPlus from "@lucide/svelte/icons/bookmark-plus";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";
  import { Button } from "@/lib/components/ui/button";
  import Highlight from "@/lib/components/Highlight.svelte";
  import IconButton from "@/lib/components/IconButton.svelte";
  import GoogleKeyTip from "@/lib/components/GoogleKeyTip.svelte";
  import SpeakButton from "@/lib/components/SpeakButton.svelte";
  import type { Selected } from "@/lib/content/selection";
  import { locale, LOCALES, t, type MessageKey } from "@/lib/i18n";
  import { openPage, send } from "@/lib/messages";
  import { settings, updateSettings } from "@/lib/stores";
  import { guessSourceLang } from "@/lib/lang";
  import { languageName, translateTarget } from "@/lib/translate-langs";
  import type { Sense, Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let { sel, onclose, ontoast }: { sel: Selected; onclose: () => void; ontoast: (text: string, ok: boolean) => void } = $props();

  const WIDTH = 400;
  // Từ dài thì chữ nhỏ lại cho vừa một dòng (chỉ ngắt dòng giữa từ khi thật sự không đủ chỗ).
  const titleSize = $derived(sel.word.length <= 10 ? "text-3xl" : sel.word.length <= 15 ? "text-2xl" : "text-xl");
  const target = $derived(translateTarget($settings));
  const targetCode = $derived(target.split("-")[0]!.toUpperCase());
  // Chữ không giống tiếng Anh (tiếng Việt, Nhật, Pháp có dấu…): từ điển chỉ có tiếng Anh, nên luôn hiện bản dịch
  // (dịch vụ dịch tự nhận diện ngôn ngữ gốc) và ẩn nút chuyển EN ⇄ VI.
  // Có trong từ điển tiếng Anh (vd. từ mượn "château", "café") thì vẫn coi là tiếng Anh.
  let found = $state(false);
  const foreign = $derived(guessSourceLang(sel.word, sel.context) !== "en" && !found);
  const mode = $derived(foreign || $settings.lookupLang === "target" ? "target" : "en");
  const langName = (code: string) => languageName(code, LOCALES[$locale].bcp47);

  // ---------- Vị trí: dưới chữ bôi đen, không đủ chỗ thì lên trên ----------
  let card = $state<HTMLDivElement | null>(null);
  let style = $state("");
  function place() {
    const r = sel.rect;
    const w = Math.min(WIDTH, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    const h = card?.offsetHeight ?? 320;
    const below = r.bottom + 10;
    const top = below + h > window.innerHeight - 8 && r.top - h - 10 > 8 ? r.top - h - 10 : Math.min(below, window.innerHeight - h - 8);
    style = `left:${left}px;top:${Math.max(8, top)}px;width:${w}px`;
  }

  // ---------- Dữ liệu ----------
  let loading = $state(true);
  let phonetic = $state("");
  let senses = $state<Sense[]>([]);
  let posIndex = $state(0);
  let saved = $state<{ id: string; meaning: string } | null>(null);
  const sense = $derived(senses[posIndex]);
  const examples = $derived(senses.flatMap((s) => s.definitions.map((d) => d.example).filter(Boolean)).slice(0, 3) as string[]);

  let tr = $state<{ meaning: string; definition: string; from: string | null; same: boolean } | null>(null);
  let trLoading = $state(false);
  let trError = $state("");

  onMount(async () => {
    place();
    const res = await send<{ ok: boolean; found?: boolean; phonetic?: string; senses?: Sense[]; saved?: { id: string; meaning: string } | null }>({
      type: "LOOKUP",
      word: sel.word,
    });
    loading = false;
    found = !!res.found;
    phonetic = res.phonetic || "";
    senses = res.senses ?? [];
    saved = res.saved ?? null;
    if (mode === "target" || !found) loadTranslation();
    requestAnimationFrame(place); // đo lại chiều cao thật sau khi có nội dung
  });

  async function loadTranslation() {
    if (tr || trLoading) return;
    trLoading = true;
    trError = "";
    const res = await send<{ ok: boolean; meaning?: string; definition?: string; from?: string | null; same?: boolean; error?: string }>({
      type: "LOOKUP_TRANSLATE",
      word: sel.word,
      context: sel.context || "",
      definition: senses[0]?.definitions[0]?.definition || "",
    });
    trLoading = false;
    if (res.ok) tr = { meaning: res.meaning || "", definition: res.definition || "", from: res.from ?? null, same: !!res.same };
    else trError = res.error || $t("common.unknownError");
    requestAnimationFrame(place);
  }

  function setMode(m: "en" | "target") {
    updateSettings({ lookupLang: m }); // nhớ lựa chọn cho lần tra sau, trên mọi trang
    if (m === "target") loadTranslation();
    requestAnimationFrame(place);
  }

  // ---------- Lưu vào sổ ----------
  let saving = $state(false);
  async function save() {
    if (saved || saving) return;
    saving = true;
    const { rect: _rect, ...data } = sel;
    const res = await send<{ ok: boolean; error?: string; entry?: Word }>({
      type: "SAVE_WORD",
      data: { ...data, ...(tr?.meaning ? { meaning: tr.meaning, meaningAuto: true } : {}), ...(tr?.from ? { lang: tr.from } : {}) },
    });
    saving = false;
    if (!res.ok || !res.entry) return ontoast(res.error || $t("common.saveFailed"), false);
    saved = { id: res.entry.id, meaning: res.entry.meaning };
    ontoast(
      res.entry.meaning
        ? $t("content.savedWithMeaning", { word: res.entry.word, meaning: res.entry.meaning })
        : $t("content.saved", { word: res.entry.word }),
      true
    );
  }

  // Từ loại có bản dịch trong từ điển i18n; từ loại lạ thì hiện nguyên văn.
  const POS = new Set(["noun", "verb", "adjective", "adverb", "pronoun", "preposition", "conjunction", "interjection", "exclamation", "determiner", "abbreviation"]);
  const posLabel = (pos: string) => (POS.has(pos) ? $t(`lookup.pos.${pos}` as MessageKey) : pos);
</script>

<div
  bind:this={card}
  class="pointer-events-auto fixed flex max-h-[min(560px,calc(100vh-16px))] flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl animate-in fade-in-0 zoom-in-95"
  {style}
  role="dialog"
  aria-label={$t("lookup.title", { word: sel.word })}
  tabindex="-1"
  onkeydown={(e) => e.key === "Escape" && onclose()}
>
  <div class="scroll-area flex flex-col gap-4 p-5">
    <!-- Từ + hành động -->
    <header class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <h2 class={cn("w-fit max-w-full rounded-sm bg-mark/70 px-1 leading-tight font-bold [overflow-wrap:anywhere]", titleSize)}>{sel.word}</h2>
        <div class="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
          {#if phonetic}<span>{phonetic}</span>{/if}
          <SpeakButton word={sel.word} lang={foreign ? (tr?.from ?? undefined) : undefined} class="size-7" />
          {#if foreign && tr?.from && !tr.same}
            <!-- Ngôn ngữ dịch vụ dịch đã nhận ra → ngôn ngữ đích -->
            <span class="rounded-full bg-muted px-2 py-0.5 text-xs">{langName(tr.from)} → {langName(target)}</span>
          {/if}
        </div>
      </div>
      <IconButton
        label={saved ? $t("lookup.saved") : $t("lookup.save")}
        variant="ghost"
        size="icon-sm"
        class={cn(saved ? "text-success" : "text-muted-foreground hover:text-brand-text")}
        disabled={saving}
        onclick={save}
      >
        {#if saving}<LoaderCircle class="animate-spin" />{:else if saved}<BookmarkCheck />{:else}<BookmarkPlus />{/if}
      </IconButton>
      <!-- EN (định nghĩa tiếng Anh) ⇄ ngôn ngữ đích (bản dịch); chữ không phải tiếng Anh thì chỉ có bản dịch -->
{#if !foreign}
      <div class="inline-flex h-8 shrink-0 items-center rounded-md border p-0.5 text-xs font-semibold" role="group" aria-label={$t("lookup.language")}>
        {#each [["en", "EN"], ["target", targetCode]] as [m, label] (m)}
          <button
            type="button"
            class={cn("h-full rounded px-2 transition", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            aria-pressed={mode === m}
            title={m === "en" ? $t("lookup.modeEn") : $t("lookup.modeTarget", { lang: languageName(target, LOCALES[$locale].bcp47) })}
            onclick={() => setMode(m as "en" | "target")}
          >
            {label}
          </button>
        {/each}
      </div>
      {/if}
      <IconButton label={$t("common.closeEsc")} variant="ghost" size="icon-sm" class="-mr-2 text-muted-foreground" onclick={onclose}><X /></IconButton>
    </header>

    {#if loading}
      <div class="flex flex-col gap-2" aria-busy="true">
        <div class="h-4 w-20 animate-pulse rounded bg-muted"></div>
        <div class="h-5 w-full animate-pulse rounded bg-muted"></div>
        <div class="h-5 w-3/4 animate-pulse rounded bg-muted"></div>
      </div>
    {:else}
      <!-- Từ loại -->
      {#if senses.length}
        <div class="flex flex-wrap items-center gap-1.5 border-b pb-2">
          {#each senses as s, i (s.pos)}
            <button
              type="button"
              class={cn(
                "rounded-full px-2.5 py-0.5 text-xs italic transition",
                i === posIndex ? "bg-brand-soft font-semibold text-brand-text" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
              onclick={() => {
                posIndex = i;
                requestAnimationFrame(place);
              }}
            >
              {posLabel(s.pos)}
            </button>
          {/each}
        </div>
      {/if}

      {#if mode === "target"}
        <!-- Bản dịch -->
        {#if trLoading}
          <p class="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin" /> {$t("add.translating")}</p>
        {:else if trError}
          <p class="text-sm text-destructive">{trError}</p>
        {:else if tr}
          {#if tr.meaning}
            <div class="flex items-center gap-1">
              <p class="text-xl leading-snug font-semibold">{tr.meaning}</p>
              <SpeakButton word={tr.meaning} lang={target} label={$t("speak.meaningLabel", { text: tr.meaning })} class="size-7 shrink-0" />
            </div>
          {/if}
          {#if tr.definition}<p class="text-base leading-relaxed">{tr.definition}</p>{/if}
          {#if tr.same}
            <p class="text-sm text-muted-foreground">{$t("lookup.sameLang", { lang: langName(target) })}</p>
          {:else if !tr.meaning && !tr.definition}
            <p class="text-sm text-muted-foreground">{$t("lookup.noTranslation")}</p>
          {/if}
        {/if}
      {:else if sense}
        <!-- Định nghĩa tiếng Anh -->
        <ol class={cn("flex flex-col gap-2", sense.definitions.length > 1 && "list-decimal pl-5 marker:text-muted-foreground")}>
          {#each sense.definitions.slice(0, 3) as d, i (i)}
            <li class={cn("leading-relaxed", i === 0 ? "text-lg" : "text-sm text-muted-foreground")}>{d.definition}</li>
          {/each}
        </ol>
      {:else}
        <p class="text-sm text-muted-foreground">{$t("lookup.notFound")}</p>
      {/if}

      {#if saved?.meaning}
        <p class="rounded-md bg-muted/60 px-2.5 py-1.5 text-sm"><span class="text-muted-foreground">{$t("lookup.savedMeaning")}</span> <b>{saved.meaning}</b></p>
      {/if}

      <!-- Ngữ cảnh: câu đang đọc -->
      {#if sel.context}
        <section class="flex flex-col gap-1">
          <h3 class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{$t("lookup.context")}</h3>
          <p class="text-sm leading-relaxed italic"><Highlight text={sel.context} word={sel.word} /></p>
        </section>
      {/if}

      <!-- Ví dụ từ từ điển -->
      {#if mode === "en" && examples.length}
        <section class="flex flex-col gap-1">
          <h3 class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{$t("lookup.examples")}</h3>
          <ul class="flex list-disc flex-col gap-1 pl-5 text-sm italic marker:text-muted-foreground">
            {#each examples as ex (ex)}<li>{ex}</li>{/each}
          </ul>
        </section>
      {/if}

      {#if mode === "en" && sense?.synonyms.length}
        <section class="flex flex-col gap-1.5">
          <h3 class="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{$t("lookup.synonyms")}</h3>
          <div class="flex flex-wrap gap-1">
            {#each sense.synonyms.slice(0, 6) as syn (syn)}<span class="rounded-full bg-muted px-2 py-0.5 text-xs">{syn}</span>{/each}
          </div>
        </section>
      {/if}
      <!-- Chưa có Google API key: gợi ý thêm để dịch chính xác hơn, giọng đọc tự nhiên -->
      <GoogleKeyTip variant="card" />
    {/if}
  </div>

  <footer class="flex items-center justify-between gap-2 border-t px-5 py-2 text-[11px] text-muted-foreground">
    <span>{mode === "en" ? $t("lookup.sourceDict") : $t("lookup.sourceTranslate")}</span>
    {#if saved}
      <Button variant="link" size="xs" class="h-auto px-0 text-brand-text" onclick={() => openPage("vocab.html")}>
        {$t("lookup.openInNotebook")} <ExternalLink />
      </Button>
    {:else}
      <Button size="xs" class="rounded-full px-2.5" disabled={saving || loading} onclick={save}><BookmarkPlus /> {$t("lookup.save")}</Button>
    {/if}
  </footer>
</div>
