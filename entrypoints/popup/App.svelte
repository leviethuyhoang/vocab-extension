<script lang="ts">
  // Popup khi bấm icon extension, chia 2 tab:
  //  - "Từ vựng": thêm nhanh, tìm, xem 20 từ gần nhất.
  //  - "Cài đặt": theme, giọng đọc, các công tắc.
  // Quản lý đầy đủ (lọc, sắp xếp, xoá nhiều, xuất/nhập) nằm ở trang sổ (vocab.html).
  import BookOpen from "@lucide/svelte/icons/book-open";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Layers from "@lucide/svelte/icons/layers";
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import Search from "@lucide/svelte/icons/search";
  import Settings from "@lucide/svelte/icons/settings";
  import SquarePen from "@lucide/svelte/icons/square-pen";
  import { Button } from "@/lib/components/ui/button";
  import { Input } from "@/lib/components/ui/input";
  import * as Tabs from "@/lib/components/ui/tabs";
  import AddWordForm from "@/lib/components/AddWordForm.svelte";
  import GoogleKeyTip from "@/lib/components/GoogleKeyTip.svelte";
  import IconButton from "@/lib/components/IconButton.svelte";
  import SettingsPanel from "@/lib/components/SettingsPanel.svelte";
  import WordCard from "@/lib/components/WordCard.svelte";
  import { openPage } from "@/lib/messages";
  import { srsIsDue } from "@/lib/srs";
  import { words } from "@/lib/stores";
  import { searchWords } from "@/lib/search";
  import { fmt, t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  const loaded = words.loaded; // chờ đọc xong dữ liệu mới vẽ
  const LIMIT = 20;
  const TAB_KEY = "vs-popup-tab";

  // Nhớ tab đang mở lần trước.
  let tab = $state(
    (() => {
      try {
        return localStorage.getItem(TAB_KEY) === "settings" ? "settings" : "words";
      } catch {
        return "words";
      }
    })()
  );
  $effect(() => {
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {
      // không lưu được thì lần sau mở tab "Từ vựng"
    }
  });

  let query = $state("");
  let status = $state({ text: "", error: false });
  let statusTimer: ReturnType<typeof setTimeout>;

  const matched = $derived(searchWords($words, query)); // bỏ dấu, xếp hạng, chịu gõ sai (lib/search.ts)
  const shown = $derived(matched.slice(0, LIMIT));
  const due = $derived($words.filter((w) => w.meaning && srsIsDue(w)).length);

  function setStatus(text: string, error = false) {
    status = { text, error };
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status = { text: "", error: false }), 3500);
  }

  const openFull = (tag?: string) => openPage(tag ? `vocab.html?tag=${encodeURIComponent(tag)}` : "vocab.html");
</script>

<div class="flex h-[540px] w-[380px] flex-col">
  {#if $loaded}
    <!-- Đầu popup -->
    <header class="flex items-center gap-1.5 px-3 pt-3">
      <BookOpen class="size-5 shrink-0 text-brand-text" />
      <h1 class="min-w-0 truncate text-sm font-bold whitespace-nowrap">{$t("app.name")}</h1>
      <span class="shrink-0 rounded-full bg-muted px-2 py-px text-[11px] font-medium whitespace-nowrap text-muted-foreground tabular-nums">{$t("app.wordCount", { n: $words.length, count: $fmt.num($words.length) })}</span>
      <span class="flex-1"></span>
      <Button size="xs" class="shrink-0 rounded-full px-2.5" onclick={() => openPage("review.html")}>
        <Layers /> {$t("common.review")}{#if due}<span class="ml-0.5 rounded-full bg-white/25 px-1.5 text-[10px] leading-4 tabular-nums">{$fmt.num(due)}</span>{/if}
      </Button>
      <IconButton label={$t("common.openFull")} size="icon-xs" side="bottom" class="text-muted-foreground" onclick={() => openFull()}><Maximize2 /></IconButton>
    </header>

    <Tabs.Root bind:value={tab} class="mt-2 min-h-0 flex-1 gap-0">
      <Tabs.List class="mx-3 grid w-auto grid-cols-2">
        <Tabs.Trigger value="words" class="cursor-pointer text-xs"><SquarePen class="size-3.5" /> {$t("popup.tabWords")}</Tabs.Trigger>
        <Tabs.Trigger value="settings" class="cursor-pointer text-xs"><Settings class="size-3.5" /> {$t("popup.tabSettings")}</Tabs.Trigger>
      </Tabs.List>

      <!-- Tab Từ vựng -->
      <Tabs.Content value="words" class="flex min-h-0 flex-col gap-2 px-3 pt-3">
        <GoogleKeyTip />
        <AddWordForm layout="compact" onresult={(text, ok) => setStatus(text, !ok)} />
        {#if status.text}
          <p class={cn("-mt-0.5 text-xs", status.error ? "text-destructive" : "text-success")} role="status">{status.text}</p>
        {/if}

        <div class="relative">
          <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" bind:value={query} placeholder={$t("common.searchPlaceholder")} aria-label={$t("common.search")} class="h-8 pl-8 text-sm" />
        </div>

        <ul class="scroll-area -mx-1 flex min-h-0 flex-1 flex-col gap-1.5 px-1 pb-1">
          {#each shown as w (w.id)}
            <WordCard {w} {query} ontag={openFull} onerror={(m) => setStatus(m, true)} />
          {:else}
            <li class="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center text-sm text-muted-foreground">
              <BookOpen class="size-8 opacity-40" />
              {#if $words.length}
                {$t("common.notFound")}
              {:else}
                <span><b class="text-foreground">{$t("common.emptyTitle")}</b><br />{$t("common.emptyHint")}</span>
              {/if}
            </li>
          {/each}
        </ul>
      </Tabs.Content>

      <!-- Tab Cài đặt -->
      <Tabs.Content value="settings" class="scroll-area min-h-0 px-3 pt-3">
        <SettingsPanel variant="popup" sampleWord={() => $words[0]} onstatus={setStatus} />
        {#if status.text}
          <p class={cn("mt-2 text-xs", status.error ? "text-destructive" : "text-muted-foreground")} role="status">{status.text}</p>
        {/if}
      </Tabs.Content>
    </Tabs.Root>

    <!-- Chân popup -->
    <footer class="flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
      <span>{$t("common.shortcutTip")} <kbd class="kbd">Alt</kbd>+<kbd class="kbd">Shift</kbd>+<kbd class="kbd">S</kbd></span>
      <Button variant="link" size="xs" class="h-auto px-0 text-brand-text" onclick={() => openFull()}>
        {matched.length > shown.length ? $t("popup.seeMore", { n: $fmt.num(matched.length - shown.length) }) : $t("common.openFull")}
        <ExternalLink />
      </Button>
    </footer>
  {/if}
</div>
