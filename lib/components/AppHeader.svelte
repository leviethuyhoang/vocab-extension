<script lang="ts">
  // Header cố định dùng chung cho các trang của extension (Sổ từ vựng, Ôn tập, Hướng dẫn lấy API key):
  //   trái: logo + điều hướng "Từ vựng" / "Ôn tập" (kèm số từ cần ôn) · phải: nút "Cài đặt" mở hộp thoại Cài đặt.
  // Địa chỉ có #settings (vd. từ popup "Mở Cài đặt", gợi ý "Thêm key" → #settings-google) thì tự mở Cài đặt.
  import BookMarked from "@lucide/svelte/icons/book-marked";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import Layers from "@lucide/svelte/icons/layers";
  import Settings from "@lucide/svelte/icons/settings";
  import { onMount } from "svelte";
  import { Button } from "@/lib/components/ui/button";
  import SettingsDialog from "./SettingsDialog.svelte";
  import { fmt, t } from "@/lib/i18n";
  import { srsIsDue } from "@/lib/srs";
  import { words } from "@/lib/stores";
  import type { Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let {
    current,
    sampleWord,
  }: {
    /** Trang đang mở (mục nào được tô). "guide": không mục nào. */
    current: "words" | "review" | "guide";
    /** Từ dùng cho nút "Nghe thử" trong Cài đặt. */
    sampleWord?: () => Word | undefined;
  } = $props();

  const due = $derived($words.filter((w) => w.meaning && srsIsDue(w)).length);

  let settingsOpen = $state(location.hash.startsWith("#settings"));
  onMount(() => {
    const onHash = () => location.hash.startsWith("#settings") && (settingsOpen = true);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });
  // Đóng hộp thì bỏ #settings khỏi địa chỉ (tải lại trang không tự mở lại).
  $effect(() => {
    if (!settingsOpen && location.hash.startsWith("#settings")) history.replaceState(null, "", location.pathname + location.search);
  });

  const item = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition",
      active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
    );
</script>

<header class="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
  <div class="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:px-6">
    <a href="vocab.html" class="mr-2 flex shrink-0 items-center gap-2" aria-label={$t("app.name")}>
      <BookOpen class="size-6 text-brand-text" />
      <span class="hidden text-base font-bold whitespace-nowrap md:inline">{$t("app.name")}</span>
    </a>
    <nav class="flex items-center gap-1" aria-label={$t("vocab.nav")}>
      <a href="vocab.html" class={item(current === "words")} aria-current={current === "words" ? "page" : undefined} title={$t("vocab.navWords")}>
        <BookMarked class="size-4" /> <span class="hidden sm:inline">{$t("vocab.navWords")}</span>
      </a>
      <a href="review.html" class={item(current === "review")} aria-current={current === "review" ? "page" : undefined} title={$t("common.review")}>
        <Layers class="size-4" /> <span class="hidden sm:inline">{$t("common.review")}</span>
        {#if due}<span class="rounded-full bg-primary px-1.5 text-[11px] leading-5 font-semibold text-primary-foreground tabular-nums">{$fmt.num(due)}</span>{/if}
      </a>
    </nav>
    <span class="flex-1"></span>
    <Button variant="outline" size="sm" class="gap-1.5" aria-label={$t("settings.title")} title={$t("settings.title")} onclick={() => (settingsOpen = true)}>
      <Settings class="size-4" /> <span class="hidden sm:inline">{$t("settings.title")}</span>
    </Button>
  </div>
</header>

<SettingsDialog bind:open={settingsOpen} {sampleWord} />
