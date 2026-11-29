<script lang="ts">
  // Mục "Google Cloud" trong Cài đặt: API key dùng chung cho Dịch (Cloud Translation) và Giọng đọc
  // (Text-to-Speech), nút kiểm tra từng dịch vụ, và bộ đếm mức dùng trong tháng so với hạn mức miễn phí.
  // (Cloud Monitoring API cần OAuth / service account, không dùng được với API key → extension tự đếm.)
  // variant "popup": chỉ hiện trạng thái ngắn + link.
  import BookOpenCheck from "@lucide/svelte/icons/book-open-check";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Eye from "@lucide/svelte/icons/eye";
  import EyeOff from "@lucide/svelte/icons/eye-off";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import ShieldCheck from "@lucide/svelte/icons/shield-check";
  import { Button } from "@/lib/components/ui/button";
  import { Input } from "@/lib/components/ui/input";
  import { Label } from "@/lib/components/ui/label";
  import { fmt, t } from "@/lib/i18n";
  import { GOOGLE_APIS, keySig, type GoogleApi } from "@/lib/google-check";
  import type { MessageKey } from "@/lib/i18n/core";
  import { send } from "@/lib/messages";
  import GoogleCheckList from "./GoogleCheckList.svelte";
  import { googleApis, googleCheck, settings, updateSettings } from "@/lib/stores";
  import { guidePath } from "@/lib/translate-providers";
  import { cn } from "@/lib/utils";

  let { variant = "page" }: { variant?: "popup" | "page" } = $props();

  const s = $derived($settings);

  // ---------- API key ----------
  let keyDraft = $state("");
  let showKey = $state(false);
  let checking = $state(false);
  $effect(() => {
    keyDraft = s.googleApiKey ?? ""; // đồng bộ khi cài đặt đổi ở nơi khác (vd. trang hướng dẫn)
  });
  function saveKey() {
    const key = keyDraft.trim();
    if (key !== (s.googleApiKey ?? "")) updateSettings({ googleApiKey: key });
  }
  // Kiểm tra cả 3 API. Đổi key thì background cũng tự kiểm tra (kết quả về qua store googleCheck).
  async function check() {
    saveKey();
    checking = true;
    await send({ type: "GOOGLE_CHECK", apiKey: keyDraft.trim() });
    checking = false;
    refreshUsage();
  }
  const hasKey = $derived(!!s.googleApiKey?.trim());
  // Kết quả của đúng key đang lưu (key khác = chưa kiểm tra xong).
  const current = $derived($googleCheck && $googleCheck.sig === keySig(s.googleApiKey) ? $googleCheck : null);
  const busy = $derived(checking || (hasKey && !current));
  const okCount = $derived(current ? GOOGLE_APIS.filter((a) => $googleApis[a] === "ok").length : 0);
  const allInvalid = $derived(!!current && GOOGLE_APIS.every((a) => current!.results[a].code === "invalidKey"));
  const missing = $derived(GOOGLE_APIS.filter((a) => $googleApis[a] === "fail"));
  // Tên tính năng của từng API (dùng cho popup).
  const FEATURE: Record<GoogleApi, MessageKey> = { translate: "google.feature.translate", tts: "google.feature.tts", stt: "google.feature.stt" };

  // ---------- Mức dùng trong tháng ----------
  type Usage = { month: string; translate: number; tts: number; stt: number; calls: number; errors: number };
  let usage = $state<Usage | null>(null);
  let free = $state({ translate: 500_000, tts: 1_000_000, stt: 3_600 });
  async function refreshUsage() {
    const res = await send<{ ok: boolean; usage?: Usage; free?: typeof free }>({ type: "GOOGLE_USAGE" });
    if (res.ok && res.usage) {
      usage = res.usage;
      if (res.free) free = res.free;
    }
  }
  $effect(() => {
    refreshUsage();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes.googleUsage) refreshUsage();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  });
  const pct = (n: number, max: number) => Math.min(100, (n / max) * 100);

  const openGuide = () => chrome.tabs.create({ url: chrome.runtime.getURL(guidePath("google")) });
</script>

{#snippet meter(label: string, used: number, max: number, minutes = false)}
  {@const p = pct(used, max)}
  <div class="flex flex-col gap-1">
    <div class="flex items-baseline justify-between gap-2 text-xs">
      <span class="font-medium">{label}</span>
      <span class={cn("tabular-nums", p >= 80 ? "font-semibold text-warning" : "text-muted-foreground")}>
        {minutes
          ? $t("google.usageMinutes", { used: $fmt.num(Math.round((used / 60) * 10) / 10), max: $fmt.num(max / 60) })
          : $t("google.usageOf", { used: $fmt.num(used), max: $fmt.num(max) })}
      </span>
    </div>
    <div class="h-1.5 overflow-hidden rounded-full bg-muted">
      <div class={cn("h-full rounded-full transition-all", p >= 80 ? "bg-warning" : "bg-primary")} style="width: {Math.max(p, used ? 1.5 : 0)}%"></div>
    </div>
  </div>
{/snippet}

{#if variant === "popup"}
  <p class={cn("text-xs", s.googleApiKey ? "text-muted-foreground" : "text-destructive")}>
    {s.googleApiKey ? $t("settings.googleKeySet") : $t("settings.googleKeyMissing")}
    <button type="button" class="ml-1 font-medium text-brand-text underline" onclick={() => chrome.tabs.create({ url: chrome.runtime.getURL("vocab.html#settings") })}>
      {s.googleApiKey ? $t("google.manage") : $t("settings.openSettings")}
    </button>
  </p>
  {#if missing.length}
    <p class="flex items-start gap-1.5 text-xs text-warning">
      <CircleAlert class="mt-px size-3.5 shrink-0" />
      {$t("google.popupMissing", { list: missing.map((a) => $t(FEATURE[a])).join(", ") })}
    </p>
  {/if}
  {#if usage && s.googleApiKey}
    <p class="text-xs text-muted-foreground tabular-nums">
      {$t("google.usageShort", { translate: $fmt.num(usage.translate), tts: $fmt.num(usage.tts) })}
    </p>
  {/if}
{:else}
  <div class="flex flex-col gap-3">
    <!-- API key: chỉ lưu trên máy này, ẩn ký tự, lưu khi rời ô / nhấn Enter -->
    <div class="flex items-start gap-3">
      <Label class="w-24 shrink-0 pt-2" for="set-gkey">{$t("settings.googleKey")}</Label>
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex gap-2">
          <div class="relative flex-1">
            <Input
              id="set-gkey"
              type={showKey ? "text" : "password"}
              bind:value={keyDraft}
              placeholder="AIza…"
              autocomplete="off"
              spellcheck={false}
              class="pr-9 font-mono text-xs"
              onblur={saveKey}
              onkeydown={(e) => e.key === "Enter" && saveKey()}
            />
            <button
              type="button"
              class="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              aria-label={showKey ? $t("settings.hideKey") : $t("settings.showKey")}
              title={showKey ? $t("settings.hideKey") : $t("settings.showKey")}
              onclick={() => (showKey = !showKey)}
            >
              {#if showKey}<EyeOff class="size-4" />{:else}<Eye class="size-4" />{/if}
            </button>
          </div>
          <Button variant="outline" size="sm" class="h-9" disabled={busy || !keyDraft.trim()} onclick={check}>
            {#if busy}<LoaderCircle class="animate-spin" />{:else}<ShieldCheck />{/if}
            {$t("settings.checkKey")}
          </Button>
        </div>
        <p class="text-xs text-muted-foreground">{$t("settings.googleKeyHint")}</p>
        <button type="button" class="inline-flex items-center gap-1.5 self-start text-xs font-medium text-brand-text hover:underline" onclick={openGuide}>
          <BookOpenCheck class="size-3.5" /> {$t("settings.howToGetKey")}
        </button>
      </div>
    </div>

    <!-- Kết quả kiểm tra từng API: thiếu API nào thì chỉ chỗ bật -->
    {#if hasKey}
      <div id="google-check" class="flex flex-col gap-2 rounded-lg border p-3" aria-live="polite">
        <div class="flex items-center justify-between gap-2">
          {#if busy}
            <span class="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin" /> {$t("google.checking")}</span>
          {:else if current}
            <span class={cn("text-sm font-medium", okCount === 3 ? "text-success" : "text-warning")}>
              {allInvalid ? $t("google.code.invalidKey") : okCount === 3 ? $t("google.summaryOk") : $t("google.summaryMissing", { ok: okCount })}
            </span>
          {/if}
          {#if current && !busy}
            <Button variant="ghost" size="sm" class="h-7 shrink-0 text-xs" onclick={check}><RefreshCw class="size-3.5" /> {$t("google.recheck")}</Button>
          {/if}
        </div>
        {#if current}<GoogleCheckList check={current} />{/if}
        {#if current && okCount < 3 && !busy}
          <p class="text-xs text-muted-foreground">{$t("google.afterFix")}</p>
        {/if}
      </div>
    {/if}

    <!-- Mức dùng trong tháng -->
    {#if usage}
      <div class="flex flex-col gap-2.5 rounded-lg border bg-muted/30 p-3">
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-sm font-medium">{$t("google.usageTitle", { month: usage.month })}</span>
          {#if usage.errors}<span class="text-xs text-muted-foreground">{$t("google.errors", { n: usage.errors })}</span>{/if}
        </div>
        {@render meter($t("google.translate"), usage.translate, free.translate)}
        {@render meter($t("google.tts"), usage.tts, free.tts)}
        {@render meter($t("google.stt"), usage.stt ?? 0, free.stt, true)}
        <p class="text-xs text-muted-foreground">{$t("google.usageHint")}</p>
        <a
          href="https://console.cloud.google.com/billing/reports"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1 self-start text-xs font-medium text-brand-text hover:underline"
        >
          {$t("google.openReports")} <ExternalLink class="size-3" />
        </a>
      </div>
    {/if}
  </div>
{/if}
