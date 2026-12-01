<script lang="ts">
  // Ô nhập tag kiểu "chip": tag đã chọn hiện thành chip màu (bấm × để gỡ); bấm vào ô là hiện danh sách mọi tag
  // trong sổ (kèm số từ, nhiều nhất lên trước), gõ để lọc (không phân biệt dấu), gõ tên chưa có thì có dòng
  // "Tạo tag mới". Bàn phím: ↑↓ chọn, Enter / dấu phẩy để thêm, Backspace khi ô trống gỡ tag cuối, Esc đóng.
  // `value` là chuỗi "tag1, tag2" (giống ô tag cũ) gồm cả chữ đang gõ dở, nên bấm "Thêm" khi chưa Enter vẫn lưu đủ.
  import Plus from "@lucide/svelte/icons/plus";
  import TagChip from "./TagChip.svelte";
  import { t } from "@/lib/i18n";
  import { fold } from "@/lib/search";
  import { MAX_TAGS, sanitizeTags } from "@/lib/words";
  import { cn } from "@/lib/utils";

  let {
    value = $bindable(""),
    suggestions,
    placeholder = "",
    label,
    class: className = "",
    compact = false,
    up = false,
  }: {
    value?: string;
    /** Mọi tag trong sổ kèm số từ (allTags). */
    suggestions: { tag: string; count: number }[];
    placeholder?: string;
    label: string;
    class?: string;
    /** Popup / bảng nổi: ô thấp hơn (32px). */
    compact?: boolean;
    /** Danh sách mở lên trên (ô nằm sát đáy khung, vd. form thêm từ ở đáy bảng nổi). */
    up?: boolean;
  } = $props();

  let chips = $state<string[]>([]);
  let query = $state("");
  let open = $state(false);
  let active = $state(0);
  let input = $state<HTMLInputElement | null>(null);
  const listId = `tag-list-${Math.random().toString(36).slice(2, 8)}`;

  // Đồng bộ với `value`: ra ngoài = chip + chữ đang gõ; vào trong (vd. nạp lastTags) = tách thành chip.
  let emitted = "";
  $effect(() => {
    const out = [...chips, query.trim()].filter(Boolean).join(", ");
    emitted = out;
    value = out;
  });
  $effect(() => {
    const v = value;
    if (v === emitted) return;
    chips = sanitizeTags(v);
    query = "";
  });

  const chosen = $derived(new Set(chips.map((c) => c.toLowerCase())));
  const q = $derived(fold(query.trim()));
  const matches = $derived(
    suggestions.filter(({ tag }) => !chosen.has(tag.toLowerCase()) && (!q || fold(tag).includes(q))).slice(0, 50)
  );
  const exact = $derived(!!query.trim() && suggestions.some(({ tag }) => tag.toLowerCase() === query.trim().toLowerCase()));
  const canCreate = $derived(!!query.trim() && !exact && !chosen.has(query.trim().toLowerCase()));
  // Thứ tự dòng: tag bắt đầu bằng chữ đã gõ → "Tạo tag mới" → các tag chỉ chứa chữ đã gõ ở giữa.
  // Dòng đầu được chọn sẵn, nên Enter = tự hoàn thành tag có sẵn, hoặc tạo mới (không chọn nhầm "detail" khi gõ "ai").
  const items = $derived.by(() => {
    const create = canCreate ? [{ tag: query.trim(), count: -1 }] : [];
    if (!q) return matches;
    const starts = matches.filter(({ tag }) => fold(tag).startsWith(q));
    return [...starts, ...create, ...matches.filter((m) => !starts.includes(m))];
  });
  let navigated = false; // đã dùng ↑↓: Enter khi ô trống sẽ chọn dòng đang sáng thay vì gửi form
  const full = $derived(chips.length >= MAX_TAGS);

  $effect(() => {
    void items.length;
    active = Math.min(active, Math.max(0, items.length - 1));
  });

  function add(tag: string) {
    chips = sanitizeTags([...chips, tag]);
    query = "";
    active = 0;
    navigated = false;
  }
  const remove = (tag: string) => (chips = chips.filter((c) => c !== tag));

  function keydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open = true;
      if (items.length) active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      navigated = true;
    } else if (e.key === "Enter" && !e.isComposing) {
      // Đang gõ dở hoặc đã chọn bằng ↑↓: thêm dòng đang sáng. Ô trống: để Enter gửi form như bình thường.
      const pick = open && (query.trim() || navigated) ? items[active] : undefined;
      if (pick) {
        e.preventDefault();
        add(pick.tag);
      } else if (query.trim()) {
        e.preventDefault();
        add(query);
      }
    } else if (e.key === "," || e.key === ";") {
      e.preventDefault();
      if (query.trim()) add(query);
    } else if (e.key === "Backspace" && !query && chips.length) {
      chips = chips.slice(0, -1);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      open = false;
    }
  }
</script>

<div class={cn("relative", className)}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class={cn(
      "flex w-full min-w-0 cursor-text flex-wrap items-center gap-1 rounded-md border border-input bg-card px-1.5 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30",
      compact ? "min-h-8 py-0.5" : "min-h-9 py-1"
    )}
    onclick={() => input?.focus()}
  >
    {#each chips as tag (tag)}
      <TagChip {tag} onremove={() => remove(tag)} />
    {/each}
    <input
      bind:this={input}
      bind:value={query}
      class="h-6 min-w-16 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
      placeholder={chips.length ? "" : placeholder}
      aria-label={label}
      role="combobox"
      aria-expanded={open}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
      disabled={full && !query}
      onfocus={() => (open = true)}
      oninput={() => {
        open = true;
        active = 0;
        navigated = false;
        // Dán "a, b, c" (hoặc gõ dấu phẩy bằng bộ gõ): tách các phần trước dấu phẩy cuối thành tag.
        if (/[,;]/.test(query)) {
          const parts = query.split(/[,;]/);
          query = parts.pop()!.trimStart();
          chips = sanitizeTags([...chips, ...parts]);
        }
      }}
      onblur={() => {
        open = false;
        if (query.trim()) add(query); // rời ô khi đang gõ dở: giữ thành tag
      }}
      onkeydown={keydown}
    />
  </div>

  {#if open && !full}
    <!-- mousedown preventDefault: bấm vào danh sách không làm ô mất focus (không đóng danh sách trước khi chọn) -->
    <ul
      id={listId}
      role="listbox"
      aria-label={label}
      class="absolute left-0 z-50 {up ? 'bottom-full mb-1' : 'top-full mt-1'} max-h-56 w-full min-w-48 overflow-y-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
      onmousedown={(e) => e.preventDefault()}
    >
      {#each items as item, i (item.count < 0 ? "\u0000new" : item.tag)}
        <li
          id="{listId}-{i}"
          role="option"
          aria-selected={i === active}
          class={cn("flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5", i === active && "bg-accent text-accent-foreground")}
          onmouseenter={() => (active = i)}
          onclick={() => (add(item.tag), input?.focus())}
          onkeydown={() => {}}
        >
          {#if item.count < 0}
            <Plus class="size-3.5 shrink-0 text-muted-foreground" />
            <span class="min-w-0 truncate">{$t("tag.create", { tag: item.tag })}</span>
          {:else}
            <TagChip tag={item.tag} />
            <span class="ml-auto text-xs text-muted-foreground tabular-nums">{item.count}</span>
          {/if}
        </li>
      {:else}
        <li class="px-2 py-1.5 text-xs text-muted-foreground">{$t("tag.empty")}</li>
      {/each}
    </ul>
  {/if}
</div>
