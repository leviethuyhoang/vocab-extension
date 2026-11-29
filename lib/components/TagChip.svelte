<script lang="ts">
  // Chip tag: mỗi tag một màu cố định theo tên. onclick: bấm vào tag; onremove: hiện nút × để gỡ.
  import { t } from "@/lib/i18n";
  import X from "@lucide/svelte/icons/x";
  import { tagHue } from "@/lib/words";
  import { cn } from "@/lib/utils";

  let {
    tag,
    count,
    active = false,
    onclick,
    onremove,
    removeLabel,
    title,
    class: className = "",
  }: {
    tag: string;
    count?: number;
    active?: boolean;
    onclick?: () => void;
    onremove?: () => void;
    /** Nhãn của nút × (mặc định "Gỡ tag …"); vd. chip bộ lọc dùng "Bỏ lọc tag …". */
    removeLabel?: string;
    title?: string;
    class?: string;
  } = $props();

  const base = "tag-chip inline-flex items-center gap-1 rounded-full text-xs font-medium whitespace-nowrap";
</script>

<span
  class={cn(
    base,
    active && "tag-chip-active",
    onremove ? "pl-2 pr-0.5" : "",
    onclick && "transition-[filter,scale] hover:brightness-95 active:scale-95 dark:hover:brightness-125",
    className
  )}
  style="--h: {tagHue(tag)}"
>
  {#if onclick}
    <button
      type="button"
      class={cn("inline-flex items-center gap-1 rounded-full py-0.5 focus-visible:outline-offset-1", !onremove && "px-2")}
      {title}
      aria-pressed={active}
      {onclick}
    >
      #{tag}
      {#if count != null}<span class="opacity-60">{count}</span>{/if}
    </button>
  {:else}
    <span class={cn("py-0.5", !onremove && "px-2")}>#{tag}{#if count != null}<span class="ml-1 opacity-60">{count}</span>{/if}</span>
  {/if}
  {#if onremove}
    <button
      type="button"
      class="inline-flex size-4 items-center justify-center rounded-full opacity-60 hover:bg-black/10 hover:opacity-100 active:scale-90 dark:hover:bg-white/15"
      aria-label={removeLabel || $t("tag.remove", { tag })}
      title={removeLabel || $t("tag.remove", { tag })}
      onclick={(e) => {
        e.stopPropagation();
        onremove?.();
      }}
    >
      <X class="size-3" />
    </button>
  {/if}
</span>
