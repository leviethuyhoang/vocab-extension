<script lang="ts">
  // Một từ trong popup: từ + phiên âm + 🔊, nghĩa (sửa tại chỗ), tag, câu ngữ cảnh, nguồn.
  import Pencil from "@lucide/svelte/icons/pencil";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { Input } from "@/lib/components/ui/input";
  import AutoBadge from "./AutoBadge.svelte";
  import IconButton from "./IconButton.svelte";
  import ImageMenu from "./ImageMenu.svelte";
  import Highlight from "./Highlight.svelte";
  import SearchMark from "./SearchMark.svelte";
  import LangBadge from "./LangBadge.svelte";
  import SpeakButton from "./SpeakButton.svelte";
  import TagChip from "./TagChip.svelte";
  import TranslateButton from "./TranslateButton.svelte";
  import { send } from "@/lib/messages";
  import { accent } from "@/lib/stores";
  import type { Word } from "@/lib/types";
  import { hostOf, isHttpUrl, phoneticOf } from "@/lib/words";
  import { fmt, t } from "@/lib/i18n";

  let {
    w,
    ontag,
    onerror,
    query = "",
  }: { w: Word; ontag?: (tag: string) => void; onerror?: (message: string) => void; query?: string } = $props();

  let editing = $state(false);
  let draft = $state("");
  let confirmDelete = $state(false); // bấm 2 lần để xoá (popup quá nhỏ cho hộp xác nhận)
  let timer: ReturnType<typeof setTimeout>;

  function startEdit() {
    draft = w.meaning || "";
    editing = true;
  }

  async function finish(save: boolean) {
    if (!editing) return;
    editing = false;
    if (save && draft.trim() !== (w.meaning || "")) {
      await send({ type: "UPDATE_WORD", id: w.id, changes: { meaning: draft } });
    }
  }

  async function remove() {
    if (!confirmDelete) {
      confirmDelete = true;
      clearTimeout(timer);
      timer = setTimeout(() => (confirmDelete = false), 3000);
      return;
    }
    await send({ type: "DELETE_WORD", id: w.id });
  }

  let editInput = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (editing && editInput) editInput.focus();
  });
</script>

<li class="flex gap-2.5 rounded-lg border bg-card px-3 py-2 text-sm">
  <!-- Luôn có khung ảnh (giống bảng sổ): chưa có ảnh thì hiện icon, bấm vào để tìm / dán / tải ảnh. -->
  <ImageMenu {w} size="size-12" {onerror} />
  <div class="min-w-0 flex-1">
  <!-- Từ / cụm từ dài: phần chữ tự xuống dòng (ngắt giữa từ nếu cần), các nút sửa / xoá luôn ở góc phải. -->
  <div class="flex items-start gap-1">
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
      <span class="min-w-0 text-[15px] leading-snug font-bold [overflow-wrap:anywhere]"><SearchMark text={w.word} {query} /></span>
      <LangBadge lang={w.lang} />
      {#if phoneticOf(w, $accent)}<span class="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">{phoneticOf(w, $accent)}</span>{/if}
      <SpeakButton word={w.word} id={w.id} class="size-7 shrink-0" />
      {#if w.count > 1}<span class="text-xs text-muted-foreground">×{w.count}</span>{/if}
    </div>
    <IconButton label={$t("card.editMeaning")} size="icon-xs" class="text-muted-foreground" onclick={startEdit}><Pencil /></IconButton>
    <IconButton
      label={$t("card.delete", { word: w.word })}
      tooltip={confirmDelete ? $t("card.deleteConfirm") : $t("card.deleteTooltip")}
      size={confirmDelete ? "xs" : "icon-xs"}
      class={confirmDelete ? "bg-destructive/10 font-semibold text-destructive" : "text-muted-foreground hover:text-destructive"}
      onclick={remove}
    >
      <Trash2 />{#if confirmDelete}{$t("card.deleteShort")}{/if}
    </IconButton>
  </div>

  {#if editing}
    <Input
      bind:value={draft}
      class="mt-1 h-8"
      placeholder={$t("card.meaningPlaceholder")}
      bind:ref={editInput}
      onkeydown={(e) => {
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      onblur={() => finish(true)}
    />
  {:else if w.meaning}
    <div class="mt-0.5 flex items-center gap-0.5">
      <span class="min-w-0 [overflow-wrap:anywhere]"><SearchMark text={w.meaning} {query} />{#if w.meaningAuto}<AutoBadge />{/if}</span>
      <SpeakButton word={w.meaning} lang="target" label={$t("speak.meaningLabel", { text: w.meaning })} class="size-6 shrink-0" />
    </div>
  {:else}
    <div class="mt-0.5 text-xs text-muted-foreground italic">
      {$t("card.noMeaning")} <TranslateButton id={w.id} {onerror} />
    </div>
  {/if}

  {#if w.tags?.length}
    <div class="mt-1.5 flex flex-wrap gap-1">
      {#each w.tags as tag (tag)}
        <TagChip {tag} onclick={() => ontag?.(tag)} title={$t("card.tagFilter")} />
      {/each}
    </div>
  {/if}

  {#if w.context}
    <div class="mt-1 text-xs text-muted-foreground italic [overflow-wrap:anywhere]"><Highlight text={w.context} word={w.word} {query} /></div>
  {/if}

  <div class="mt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
    {#if isHttpUrl(w.url)}
      <a href={w.url} target="_blank" rel="noopener" title={w.title || w.url} class="text-brand-text hover:underline">{hostOf(w.url)}</a> ·
    {/if}
    {$fmt.date(w.createdAt)}
  </div>
  </div>
</li>
