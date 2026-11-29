<script lang="ts">
  // Nút loa: nhờ background đọc (file ghi âm từ điển, không có thì giọng máy).
  // lang="target": đọc nghĩa theo ngôn ngữ "Dịch sang" (giọng tiếng Việt, tiếng Nhật…).
  // Tooltip cho biết lần đọc gần nhất là giọng người thật hay giọng máy.
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Volume2 from "@lucide/svelte/icons/volume-2";
  import IconButton from "./IconButton.svelte";
  import { speak } from "@/lib/messages";
  import { cn } from "@/lib/utils";
  import { t } from "@/lib/i18n";
  import { settings } from "@/lib/stores";
  import { translateTarget } from "@/lib/translate-langs";

  let {
    word,
    id,
    lang,
    label,
    class: className = "",
  }: { word: string; id?: string; lang?: string; label?: string; class?: string } = $props();
  const langCode = $derived(lang === "target" ? translateTarget($settings) : lang);
  let loading = $state(false);
  // Kết quả lần đọc gần nhất (để tooltip đổi theo ngôn ngữ nếu người dùng đổi).
  let last = $state<{ kind: "idle" | "human" | "machine" | "google" | "error"; error?: string }>({ kind: "idle" });
  const tooltip = $derived(
    last.kind === "human"
      ? $t("speak.human")
      : last.kind === "google"
        ? $t("speak.google")
      : last.kind === "machine"
        ? $t("speak.machine")
        : last.kind === "error"
          ? $t("speak.failed", { error: last.error || $t("common.unknownError") })
          : $t("speak.tooltip")
  );

  async function play(e: MouseEvent) {
    e.stopPropagation(); // không lật thẻ / không chọn dòng
    loading = true;
    const res = await speak(word, id, langCode);
    loading = false;
    last = res.ok ? { kind: res.source === "dictionary" ? "human" : res.source === "google" ? "google" : "machine" } : { kind: "error", error: res.error };
  }
</script>

<IconButton
  label={label ?? $t("speak.label", { word })}
  {tooltip}
  class={cn("text-muted-foreground hover:text-brand-text", className)}
  disabled={loading}
  onclick={play}
>
  {#if loading}<LoaderCircle class="animate-spin" />{:else}<Volume2 />{/if}
</IconButton>
