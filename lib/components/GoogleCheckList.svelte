<script lang="ts">
  // Danh sách kết quả kiểm tra Google API key: mỗi API một dòng (tính năng, tên API, trạng thái),
  // dòng lỗi có nút mở đúng trang Google Cloud Console để sửa (bật API, sửa giới hạn key, bật thanh toán).
  // Dùng ở Cài đặt (mục Google Cloud) và bước "Dán key" của trang hướng dẫn.
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import { API_INFO, FIX_LABEL, GOOGLE_APIS, fixUrl, type GoogleApi, type GoogleCheck } from "@/lib/google-check";
  import { t } from "@/lib/i18n";
  import type { MessageKey } from "@/lib/i18n/core";
  import { cn } from "@/lib/utils";

  let { check }: { check: GoogleCheck } = $props();

  const FEATURE: Record<GoogleApi, MessageKey> = { translate: "google.feature.translate", tts: "google.feature.tts", stt: "google.feature.stt" };
  const allInvalid = $derived(GOOGLE_APIS.every((a) => check.results[a].code === "invalidKey"));
  // Lỗi mạng / hết hạn mức tạm thời: không coi là thiếu API.
  const soft = (code: string) => code === "error" || code === "quota";
</script>

{#if allInvalid}
  <a href={fixUrl("translate", check.results.translate)} target="_blank" rel="noopener" class="inline-flex items-center gap-1 self-start text-xs font-medium text-brand-text hover:underline">
    {$t("google.fix.invalidKey")} <ExternalLink class="size-3" />
  </a>
{:else}
  <ul class="flex flex-col divide-y">
    {#each GOOGLE_APIS as api (api)}
      {@const r = check.results[api]}
      {@const url = r.code === "ok" ? null : fixUrl(api, r)}
      {@const label = FIX_LABEL[r.code]}
      <li class="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
        {#if r.code === "ok"}
          <CircleCheck class="mt-0.5 size-4 shrink-0 text-success" />
        {:else}
          <CircleAlert class={cn("mt-0.5 size-4 shrink-0", soft(r.code) ? "text-muted-foreground" : "text-warning")} />
        {/if}
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-sm font-medium">{$t(FEATURE[api])} <span class="text-xs font-normal text-muted-foreground">· {API_INFO[api].name}</span></span>
          <span class={cn("text-xs", r.code === "ok" || soft(r.code) ? "text-muted-foreground" : "text-foreground")}>
            {r.code === "error" ? $t("google.code.error", { message: r.message || "" }) : $t(`google.code.${r.code}` as MessageKey)}
          </span>
        </div>
        {#if url && label}
          <a
            href={url}
            target="_blank"
            rel="noopener"
            class="inline-flex shrink-0 items-center gap-1 self-center rounded-md border border-brand-text/40 px-2 py-1 text-xs font-medium text-brand-text hover:bg-brand-text/10"
          >
            {$t(label)} <ExternalLink class="size-3" />
          </a>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
