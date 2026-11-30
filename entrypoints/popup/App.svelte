<script lang="ts">
  // Popup khi bấm icon extension: chỉ có Cài đặt (theme, giọng đọc, dịch, các công tắc…).
  // Thêm / tìm / quản lý từ nằm ở trang sổ (vocab.html) và bảng nổi trên trang web; nút ở đầu popup mở các trang đó.
  import BookOpen from "@lucide/svelte/icons/book-open";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Layers from "@lucide/svelte/icons/layers";
  import Maximize2 from "@lucide/svelte/icons/maximize-2";
  import { Button } from "@/lib/components/ui/button";
  import IconButton from "@/lib/components/IconButton.svelte";
  import SettingsPanel from "@/lib/components/SettingsPanel.svelte";
  import { openPage } from "@/lib/messages";
  import { srsIsDue } from "@/lib/srs";
  import { words } from "@/lib/stores";
  import { fmt, t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  const loaded = words.loaded; // chờ đọc xong dữ liệu mới vẽ
  let status = $state({ text: "", error: false });
  let statusTimer: ReturnType<typeof setTimeout>;
  const due = $derived($words.filter((w) => w.meaning && srsIsDue(w)).length);

  function setStatus(text: string, error = false) {
    status = { text, error };
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status = { text: "", error: false }), 3500);
  }

  const openFull = () => openPage("vocab.html");
</script>

<div class="flex h-[540px] w-[380px] flex-col">
  {#if $loaded}
    <!-- Đầu popup -->
    <header class="flex items-center gap-1.5 border-b px-3 py-2.5">
      <BookOpen class="size-5 shrink-0 text-brand-text" />
      <h1 class="min-w-0 truncate text-sm font-bold whitespace-nowrap">{$t("app.name")}</h1>
      <span class="shrink-0 rounded-full bg-muted px-2 py-px text-[11px] font-medium whitespace-nowrap text-muted-foreground tabular-nums">{$t("app.wordCount", { n: $words.length, count: $fmt.num($words.length) })}</span>
      <span class="flex-1"></span>
      <Button size="xs" class="shrink-0 rounded-full px-2.5" onclick={() => openPage("review.html")}>
        <Layers /> {$t("common.review")}{#if due}<span class="ml-0.5 rounded-full bg-white/25 px-1.5 text-[10px] leading-4 tabular-nums">{$fmt.num(due)}</span>{/if}
      </Button>
      <IconButton label={$t("common.openFull")} size="icon-xs" side="bottom" class="text-muted-foreground" onclick={openFull}><Maximize2 /></IconButton>
    </header>

    <!-- Cài đặt -->
    <div class="scroll-area min-h-0 flex-1 px-3 pt-1">
      <SettingsPanel variant="popup" sampleWord={() => $words[0]} onstatus={setStatus} />
      {#if status.text}
        <p class={cn("mb-2 text-xs", status.error ? "text-destructive" : "text-muted-foreground")} role="status">{status.text}</p>
      {/if}
    </div>

    <!-- Chân popup -->
    <footer class="flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-muted-foreground">
      <span>{$t("common.shortcutTip")} <kbd class="kbd">Alt</kbd>+<kbd class="kbd">Shift</kbd>+<kbd class="kbd">S</kbd></span>
      <Button variant="link" size="xs" class="h-auto px-0 text-brand-text" onclick={openFull}>
        {$t("common.openFull")}
        <ExternalLink />
      </Button>
    </footer>
  {/if}
</div>
