<script lang="ts">
  // Nút "Dịch" cho từ chưa có nghĩa. Dịch xong, dữ liệu đổi và danh sách tự vẽ lại.
  import Languages from "@lucide/svelte/icons/languages";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import { send } from "@/lib/messages";
  import { t, targetLangName } from "@/lib/i18n";

  let { id, onerror }: { id: string; onerror?: (message: string) => void } = $props();
  let busy = $state(false);
  let failed = $state("");

  async function run(e: MouseEvent) {
    e.stopPropagation();
    busy = true;
    const res = await send({ type: "TRANSLATE", id });
    busy = false;
    if (!res.ok) {
      failed = res.error || $t("translate.failed");
      onerror?.(failed);
    }
  }
</script>

<button
  type="button"
  class="inline-flex items-center gap-1 rounded-full border border-brand/40 px-2 py-px text-xs font-medium text-brand-text hover:border-brand hover:bg-brand-soft active:scale-95 disabled:cursor-wait disabled:opacity-60"
  title={failed || $t("translate.tooltip", { lang: $targetLangName })}
  disabled={busy}
  onclick={run}
>
  {#if busy}
    <LoaderCircle class="size-3 animate-spin" /> {$t("translate.busy")}
  {:else}
    <Languages class="size-3" /> {failed ? $t("translate.retry") : $t("translate.button")}
  {/if}
</button>
