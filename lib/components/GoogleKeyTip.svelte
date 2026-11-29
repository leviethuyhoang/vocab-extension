<script lang="ts">
  // Gợi ý thêm Google API key (thẻ tra từ, popup, bảng nổi trên trang web): chỉ hiện khi CHƯA có key,
  // ẩn hẳn khi người dùng bấm ✕ (cài đặt keyTipHidden). Có key rồi thì tự biến mất.
  //   "Thêm key"      → trang sổ, mở Cài đặt và đưa con trỏ tới ô API key (vocab.html#settings-google)
  //   "Cách lấy key"  → trang hướng dẫn từng bước (guide.html#google)
  import KeyRound from "@lucide/svelte/icons/key-round";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import X from "@lucide/svelte/icons/x";
  import { t } from "@/lib/i18n";
  import { openPage } from "@/lib/messages";
  import { googleApis, settings, updateSettings } from "@/lib/stores";
  import { cn } from "@/lib/utils";

  let { variant = "bar", class: className = "" }: { variant?: "bar" | "card"; class?: string } = $props();

  const show = $derived($googleApis.translate === "nokey" && $settings.keyTipHidden !== true);
  const go = (path: string) => openPage(path);
</script>

{#if show}
  <div
    class={cn(
      "relative flex items-start gap-2 rounded-lg border border-brand-text/25 bg-brand-soft/60 text-xs",
      variant === "card" ? "px-3 py-2.5" : "px-2.5 py-2",
      className
    )}
    role="note"
  >
    <Sparkles class="mt-px size-3.5 shrink-0 text-brand-text" />
    <div class="flex min-w-0 flex-1 flex-col gap-1 pr-4">
      <span class="leading-snug">
        {variant === "card" ? $t("keyTip.lookup") : $t("keyTip.popup")}
      </span>
      <span class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" class="inline-flex items-center gap-1 font-semibold text-brand-text hover:underline" onclick={() => go("vocab.html#settings-google")}>
          <KeyRound class="size-3" /> {$t("keyTip.add")}
        </button>
        <button type="button" class="text-muted-foreground hover:text-foreground hover:underline" onclick={() => go("guide.html#google")}>
          {$t("keyTip.howTo")}
        </button>
      </span>
    </div>
    <button
      type="button"
      class="absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
      aria-label={$t("keyTip.hide")}
      title={$t("keyTip.hide")}
      onclick={() => updateSettings({ keyTipHidden: true })}
    >
      <X class="size-3.5" />
    </button>
  </div>
{/if}
