<script lang="ts">
  // Một dòng trong bảng sổ đầy đủ. Bấm vào từ / nghĩa để sửa tại chỗ (Enter lưu, Esc huỷ),
  // bấm tag để lọc, × để gỡ tag, "+ tag" để thêm.
  import Plus from "@lucide/svelte/icons/plus";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { Checkbox } from "@/lib/components/ui/checkbox";
  import * as Table from "@/lib/components/ui/table";
  import AutoBadge from "../AutoBadge.svelte";
  import IconButton from "../IconButton.svelte";
  import ImageMenu from "../ImageMenu.svelte";
  import Highlight from "../Highlight.svelte";
  import SearchMark from "../SearchMark.svelte";
  import LangBadge from "../LangBadge.svelte";
  import SpeakButton from "../SpeakButton.svelte";
  import PronounceCheck from "../PronounceCheck.svelte";
  import TagChip from "../TagChip.svelte";
  import TranslateButton from "../TranslateButton.svelte";
  import { send } from "@/lib/messages";
  import { accent } from "@/lib/stores";
  import type { Word } from "@/lib/types";
  import { hostOf, isHttpUrl, MAX_WORD_LEN, phoneticOf } from "@/lib/words";
  import { cn } from "@/lib/utils";
  import { fmt, t } from "@/lib/i18n";

  let {
    w,
    selected,
    tagListId,
    onselect,
    ontag,
    ondelete,
    onerror,
    query = "",
    index,
    measure,
  }: {
    w: Word;
    /** Vị trí trong danh sách (virtual scroll đo chiều cao dòng theo data-index). */
    index?: number;
    /** Hàm đo chiều cao dòng của virtual scroll (bảng sổ). */
    measure?: (el: HTMLTableRowElement) => void;
    /** Chữ đang tìm: tô sáng phần khớp ở từ, nghĩa, câu ngữ cảnh. */
    query?: string;
    selected: boolean;
    tagListId: string;
    onselect: (checked: boolean) => void;
    ontag: (tag: string) => void;
    ondelete: () => void;
    onerror: (message: string) => void;
  } = $props();

  let editing = $state<"word" | "meaning" | "tags" | null>(null);
  let draft = $state("");
  let input = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (editing && input) {
      input.focus();
      if (editing !== "tags") input.select();
    }
  });

  function edit(field: "word" | "meaning" | "tags") {
    draft = field === "tags" ? "" : (w[field] || "");
    editing = field;
  }

  async function finish(save: boolean) {
    const field = editing;
    if (!field) return;
    editing = null;
    const value = draft.trim();
    if (!save || !value && field !== "meaning") return;
    let changes: Record<string, unknown>;
    if (field === "tags") changes = { tags: [...(w.tags || []), ...value.split(",")] };
    else if (value === (w[field] || "")) return;
    else changes = { [field]: value };
    const res = await send({ type: "UPDATE_WORD", id: w.id, changes });
    if (!res.ok) onerror(res.error || $t("vocab.row.editFailed"));
  }

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  };
  const inputClass = "h-7 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring/50";
  // Chữ bấm được để sửa: rê chuột hiện khung nét đứt + nền nhạt, dùng phím Tab cũng thấy viền.
  const editable =
    "cursor-text rounded px-0.5 -mx-0.5 transition-colors hover:bg-muted hover:outline hover:outline-1 hover:outline-dashed hover:outline-muted-foreground";

  // Virtual scroll: báo chiều cao thật của dòng (dòng có nghĩa dài / nhiều tag cao hơn); tự đo lại khi dòng đổi cỡ.
  let rowEl = $state<HTMLTableRowElement | null>(null);
  $effect(() => {
    if (rowEl && measure) measure(rowEl);
  });
</script>

<Table.Row bind:ref={rowEl} data-index={index} data-state={selected ? "selected" : undefined} class={cn("align-top", selected && "bg-brand-soft hover:bg-brand-soft")}>
  <Table.Cell class="w-9 pt-3">
    <Checkbox checked={selected} onCheckedChange={(v) => onselect(!!v)} aria-label={$t("vocab.row.select", { word: w.word })} />
  </Table.Cell>

  <!-- Từ + phát âm + số lần lưu + phiên âm -->
  <Table.Cell class="w-[22%] whitespace-normal [overflow-wrap:anywhere]">
    <div class="flex items-start gap-2.5">
    <ImageMenu {w} size="size-11" {onerror} />
    <div class="min-w-0">
    <div class="flex flex-wrap items-center gap-1">
      {#if editing === "word"}
        <input bind:this={input} bind:value={draft} maxlength={MAX_WORD_LEN} class={inputClass} onkeydown={keys} onblur={() => finish(true)} />
      {:else}
        <button type="button" class={cn("min-w-0 text-left text-[15px] font-bold", editable)} title={$t("vocab.row.clickToEdit")} onclick={() => edit("word")}><SearchMark text={w.word} {query} /></button>
        <LangBadge lang={w.lang} />
        <SpeakButton word={w.word} id={w.id} class="size-7" />
        <!-- Luyện phát âm chấm theo tiếng Anh -->
        {#if !w.lang || w.lang === "en"}<PronounceCheck word={w.word} variant="icon" />{/if}
        {#if w.count > 1}<span class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground" title={$t("vocab.row.savedTimes", { n: w.count })}>×{w.count}</span>{/if}
      {/if}
    </div>
    {#if phoneticOf(w, $accent)}<div class="text-xs text-muted-foreground">{phoneticOf(w, $accent)}</div>{/if}
    </div>
    </div>
  </Table.Cell>

  <!-- Nghĩa + tag -->
  <Table.Cell class="w-[24%] whitespace-normal [overflow-wrap:anywhere]">
    {#if editing === "meaning"}
      <input bind:this={input} bind:value={draft} placeholder={$t("vocab.row.meaningPlaceholder")} class={inputClass} onkeydown={keys} onblur={() => finish(true)} />
    {:else}
      <button
        type="button"
        class={cn("text-left", editable, !w.meaning && "text-muted-foreground italic")}
        title={$t("vocab.row.clickToEdit")}
        onclick={() => edit("meaning")}>{#if w.meaning}<SearchMark text={w.meaning} {query} />{:else}{$t("vocab.row.addMeaning")}{/if}</button
      >
      {#if !w.meaning}<TranslateButton id={w.id} {onerror} />{:else}
        {#if w.meaningAuto}<AutoBadge />{/if}
        <SpeakButton word={w.meaning} lang="target" label={$t("speak.meaningLabel", { text: w.meaning })} class="size-6 align-middle" />
      {/if}
    {/if}
    <div class="mt-1.5 flex flex-wrap items-center gap-1">
      {#each w.tags || [] as tag (tag)}
        <TagChip
          {tag}
          onclick={() => ontag(tag)}
          title={$t("vocab.row.filterTag")}
          onremove={() => send({ type: "UPDATE_WORD", id: w.id, changes: { tags: w.tags.filter((t) => t !== tag) } })}
        />
      {/each}
      {#if editing === "tags"}
        <input
          bind:this={input}
          bind:value={draft}
          list={tagListId}
          placeholder={$t("vocab.tagsPlaceholder")}
          class={cn(inputClass, "h-6 w-40 rounded-full text-xs")}
          onkeydown={keys}
          onblur={() => finish(true)}
        />
      {:else}
        <button
          type="button"
          class="inline-flex items-center gap-0.5 rounded-full border border-dashed px-2 text-xs leading-5 text-muted-foreground hover:border-primary hover:bg-brand-soft hover:text-brand-text active:scale-95"
          title={$t("vocab.row.addTagHint")}
          onclick={() => edit("tags")}><Plus class="size-3" /> {$t("vocab.row.addTag")}</button
        >
      {/if}
    </div>
  </Table.Cell>

  <Table.Cell class="text-[13px] whitespace-normal text-muted-foreground italic [overflow-wrap:anywhere]">
    {#if w.context}<Highlight text={w.context} word={w.word} {query} />{/if}
  </Table.Cell>

  <Table.Cell class="w-[12%] text-[13px] whitespace-normal [overflow-wrap:anywhere]">
    {#if isHttpUrl(w.url)}
      <a href={w.url} target="_blank" rel="noopener" title={w.title || w.url} class="break-all text-brand-text hover:underline">{hostOf(w.url)}</a>
    {/if}
  </Table.Cell>

  <Table.Cell class="w-24 text-[13px] text-muted-foreground" title={$fmt.dateTime(w.createdAt)}>
    {$fmt.date(w.createdAt)}
  </Table.Cell>

  <Table.Cell class="w-10">
    <IconButton label={$t("card.delete", { word: w.word })} tooltip={$t("vocab.deleteThisWord")} side="left" class="text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onclick={ondelete}>
      <Trash2 />
    </IconButton>
  </Table.Cell>
</Table.Row>
