<script lang="ts">
  // Trang hướng dẫn lấy API key cho từng dịch vụ dịch.
  // Bên trái: danh sách dịch vụ (lib/translate-providers.ts). Bên phải: tổng quan + các bước
  // (lib/guides/*) có đánh dấu "đã xong" (nhớ trong localStorage) + ô dán key ở bước cuối + lỗi thường gặp.
  // Địa chỉ: guide.html#google (mở thẳng hướng dẫn Google).
  import GoogleCheckList from "@/lib/components/GoogleCheckList.svelte";
  import { GOOGLE_APIS, type GoogleCheck } from "@/lib/google-check";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Check from "@lucide/svelte/icons/check";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import Clock from "@lucide/svelte/icons/clock";
  import CreditCard from "@lucide/svelte/icons/credit-card";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Eye from "@lucide/svelte/icons/eye";
  import EyeOff from "@lucide/svelte/icons/eye-off";
  import Gauge from "@lucide/svelte/icons/gauge";
  import Gift from "@lucide/svelte/icons/gift";
  import KeyRound from "@lucide/svelte/icons/key-round";
  import Lightbulb from "@lucide/svelte/icons/lightbulb";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import ShieldCheck from "@lucide/svelte/icons/shield-check";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import { Button, buttonVariants } from "@/lib/components/ui/button";
  import { Checkbox } from "@/lib/components/ui/checkbox";
  import { Input } from "@/lib/components/ui/input";
  import { Progress } from "@/lib/components/ui/progress";
  import RichText from "@/lib/components/RichText.svelte";
  import { GUIDES } from "@/lib/guides";
  import { t, type MessageKey } from "@/lib/i18n";
  import { send } from "@/lib/messages";
  import { settings, updateSettings } from "@/lib/stores";
  import { currentProvider, PROVIDERS, providerById, type ProviderId, type TranslateProvider } from "@/lib/translate-providers";
  import type { Settings } from "@/lib/types";
  import { cn } from "@/lib/utils";

  const loaded = settings.loaded;

  // ---------- Dịch vụ đang xem (theo #hash) ----------
  const fromHash = () => (providerById(location.hash.slice(1))?.id ?? "google") as ProviderId;
  let selected = $state<ProviderId>(fromHash());
  $effect(() => {
    const onHash = () => (selected = fromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });
  function select(id: ProviderId) {
    selected = id;
    history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const p = $derived(providerById(selected)!);
  const guide = $derived(GUIDES[selected]);
  const using = $derived(currentProvider($settings));

  // ---------- Đánh dấu bước đã xong (nhớ theo từng dịch vụ) ----------
  const storeKey = (id: string) => `vs-guide-${id}`;
  let done = $state<string[]>([]);
  $effect(() => {
    try {
      done = JSON.parse(localStorage.getItem(storeKey(selected)) || "[]");
    } catch {
      done = [];
    }
  });
  function setDone(stepId: string, value: boolean) {
    done = value ? [...new Set([...done, stepId])] : done.filter((x) => x !== stepId);
    try {
      localStorage.setItem(storeKey(selected), JSON.stringify(done));
    } catch {
      // không lưu được thì thôi, chỉ mất dấu "đã xong" khi tải lại trang
    }
  }
  const doneCount = $derived(guide ? guide.steps.filter((s) => done.includes(s.id)).length : 0);

  // ---------- Ô dán key ở bước cuối ----------
  let keyDraft = $state("");
  let showKey = $state(false);
  let busy = $state(false);
  let status = $state<{ ok: boolean; text: string } | null>(null);
  $effect(() => {
    const k = p.keySetting ? ($settings[p.keySetting] as string | undefined) : undefined;
    keyDraft = k ?? "";
    status = null;
  });

  // Google: kiểm tra cả 3 API (Dịch, Giọng đọc, Luyện phát âm) và hiện API nào còn thiếu.
  let gcheck = $state<GoogleCheck | null>(null);
  async function test() {
    busy = true;
    status = null;
    gcheck = null;
    if (p.id === "google") {
      const res = await send<{ ok: boolean; check?: GoogleCheck | null; error?: string }>({ type: "GOOGLE_CHECK", apiKey: keyDraft.trim() });
      busy = false;
      gcheck = res.check ?? null;
      if (!res.ok || !gcheck) {
        status = { ok: false, text: res.error || $t("common.unknownError") };
        return false;
      }
      const ok = GOOGLE_APIS.filter((a) => gcheck!.results[a].code === "ok").length;
      if (ok === 0) status = { ok: false, text: $t("google.summaryNone") };
      return ok > 0;
    }
    const res = await send<{ ok: boolean; meaning?: string; error?: string }>({ type: "TRANSLATE_TEST", provider: p.id, apiKey: keyDraft.trim() });
    busy = false;
    status = res.ok ? { ok: true, text: $t("settings.keyWorks", { result: res.meaning || "—" }) } : { ok: false, text: res.error || $t("common.unknownError") };
    return res.ok;
  }

  async function saveAndUse(stepId: string) {
    if (!p.keySetting) return;
    if (!(await test())) return; // chỉ lưu key đã kiểm tra chạy được
    // Google: chỉ chuyển sang dịch bằng Google khi Cloud Translation API đã dùng được.
    const useForTranslate = p.id !== "google" || gcheck?.results.translate.code === "ok";
    await updateSettings({ [p.keySetting]: keyDraft.trim(), ...(useForTranslate ? { translateProvider: p.id as Settings["translateProvider"] } : {}) });
    setDone(stepId, true);
    status = { ok: true, text: $t("guide.saved", { name: p.name }) };
  }

  const diffKey = (d: number) => `guide.diff${d}` as MessageKey;
</script>

{#snippet providerItem(item: TranslateProvider)}
  <button
    type="button"
    class={cn(
      "flex w-full flex-col gap-1 rounded-lg border bg-card px-3 py-2.5 text-left transition hover:border-primary/50",
      selected === item.id && "border-primary ring-1 ring-primary",
      item.status === "soon" && "opacity-70"
    )}
    aria-current={selected === item.id ? "page" : undefined}
    onclick={() => select(item.id)}
  >
    <span class="flex items-center gap-2">
      <span class="font-semibold">{item.name}</span>
      {#if using === item.id}
        <span class="rounded-full bg-success/15 px-1.5 text-[10px] font-semibold text-success">{$t("guide.inUse")}</span>
      {:else if item.status === "soon"}
        <span class="rounded-full bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">{$t("guide.soon")}</span>
      {:else if !item.needsKey}
        <span class="rounded-full bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">{$t("guide.noKey")}</span>
      {/if}
    </span>
    <span class="text-xs text-muted-foreground">{$t(item.taglineKey)}</span>
  </button>
{/snippet}

{#snippet fact(Icon: typeof Gift, label: string, value: string)}
  <div class="flex items-start gap-2.5 rounded-lg bg-muted/60 px-3 py-2.5">
    <Icon class="mt-0.5 size-4 shrink-0 text-brand-text" />
    <div class="min-w-0">
      <div class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <div class="text-sm">{value}</div>
    </div>
  </div>
{/snippet}

<div class="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
  {#if $loaded}
    <!-- Đầu trang -->
    <header class="flex flex-wrap items-start gap-3">
      <div class="inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><KeyRound class="size-5" /></div>
      <div class="min-w-0 flex-1">
        <h1 class="text-xl font-bold">{$t("guide.pageTitle")}</h1>
        <p class="text-sm text-muted-foreground">{$t("guide.subtitle")}</p>
      </div>
      <Button variant="outline" size="sm" onclick={() => (location.href = chrome.runtime.getURL("vocab.html#settings"))}>
        <ArrowLeft /> {$t("guide.back")}
      </Button>
    </header>

    <div class="grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
      <!-- Danh sách dịch vụ -->
      <nav class="flex flex-col gap-2 md:sticky md:top-6 md:self-start" aria-label={$t("guide.providers")}>
        <h2 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{$t("guide.providers")}</h2>
        {#each PROVIDERS as item (item.id)}{@render providerItem(item)}{/each}
      </nav>

      <main class="flex min-w-0 flex-col gap-5">
        <!-- Tổng quan dịch vụ -->
        <section class="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div>
            <h2 class="text-lg font-bold">{p.name}</h2>
            <p class="text-sm text-muted-foreground">{$t(p.taglineKey)}</p>
          </div>
          <div class="grid gap-2 sm:grid-cols-2">
            {@render fact(Gift, $t("guide.free"), $t(p.freeKey))}
            {#if p.cardKey}{@render fact(CreditCard, $t("guide.needCard"), $t(p.cardKey))}{/if}
            {@render fact(Gauge, $t("guide.difficulty"), $t(diffKey(p.difficulty)))}
            {#if p.minutes}{@render fact(Clock, $t("guide.time"), $t("guide.minutes", { n: p.minutes }))}{/if}
          </div>

          {#if p.status === "soon"}
            <p class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{$t("guide.soonText")}</p>
          {:else if !p.needsKey}
            <div class="flex flex-wrap items-center gap-3">
              <p class="flex-1 text-sm text-muted-foreground">{$t("guide.noKeyText")}</p>
              {#if using === p.id}
                <span class="inline-flex items-center gap-1.5 text-sm font-medium text-success"><CircleCheck class="size-4" /> {$t("guide.usingThis")}</span>
              {:else}
                <Button onclick={() => updateSettings({ translateProvider: p.id as Settings["translateProvider"] })}>{$t("guide.useThis")}</Button>
              {/if}
            </div>
          {:else if guide}
            {#each guide.introKeys as k (k)}<RichText text={$t(k)} class="text-sm leading-relaxed text-muted-foreground" />{/each}
            <div class="rounded-lg border bg-background/60 p-4">
              <h3 class="mb-2 text-sm font-semibold">{$t("guide.prepare")}</h3>
              <ul class="flex flex-col gap-1.5 text-sm">
                {#each guide.needKeys as k (k)}
                  <li class="flex items-start gap-2"><Check class="mt-0.5 size-4 shrink-0 text-success" /> {$t(k)}</li>
                {/each}
              </ul>
            </div>
          {/if}
        </section>

        {#if guide && p.status === "available"}
          <!-- Tiến độ -->
          <div class="flex items-center gap-3">
            <Progress value={(doneCount / guide.steps.length) * 100} class="flex-1" />
            <span class="text-sm whitespace-nowrap text-muted-foreground tabular-nums">{$t("guide.progress", { done: doneCount, total: guide.steps.length })}</span>
            {#if doneCount}
              <Button variant="ghost" size="sm" class="text-muted-foreground" onclick={() => guide.steps.forEach((s) => setDone(s.id, false))}>
                <RotateCcw /> {$t("guide.reset")}
              </Button>
            {/if}
          </div>

          <!-- Các bước -->
          <ol class="flex flex-col">
            {#each guide.steps as step, i (step.id)}
              {@const isDone = done.includes(step.id)}
              {@const last = i === guide.steps.length - 1}
              <li class="relative flex gap-4 pb-5">
                <!-- đường nối giữa các bước -->
                {#if !last}<span class="absolute top-9 bottom-0 left-[17px] w-px bg-border" aria-hidden="true"></span>{/if}
                <span
                  class={cn(
                    "relative z-[1] inline-flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold transition",
                    isDone ? "border-success bg-success text-white" : "border-primary/40 bg-card text-brand-text"
                  )}
                  aria-hidden="true"
                >
                  {#if isDone}<Check class="size-4" />{:else}{i + 1}{/if}
                </span>

                <section class={cn("flex min-w-0 flex-1 flex-col gap-3 rounded-xl border bg-card p-4 transition", isDone && "opacity-75")}>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-xs font-medium text-muted-foreground">{$t("guide.step", { n: i + 1 })}</span>
                    {#if step.optional}<span class="rounded-full bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">{$t("guide.optional")}</span>{/if}
                  </div>
                  <h3 class="-mt-2 text-base font-semibold">{$t(step.titleKey)}</h3>

                  {#each step.bodyKeys as k (k)}<RichText text={$t(k)} class="text-sm leading-relaxed text-muted-foreground" />{/each}

                  {#if step.links?.length}
                    <div class="flex flex-wrap gap-2">
                      {#each step.links as link (link.url)}
                        <a href={link.url} target="_blank" rel="noopener" class={cn(buttonVariants({ variant: "outline", size: "sm" }), "self-start")}>
                          {$t(link.labelKey)} <ExternalLink />
                        </a>
                      {/each}
                    </div>
                  {/if}

                  {#if step.tipKey}
                    <div class="flex gap-2.5 rounded-lg bg-brand-soft p-3 text-sm">
                      <Lightbulb class="mt-0.5 size-4 shrink-0 text-brand-text" />
                      <RichText text={$t(step.tipKey)} />
                    </div>
                  {/if}
                  {#if step.warnKey}
                    <div class="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
                      <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" />
                      <RichText text={$t(step.warnKey)} />
                    </div>
                  {/if}

                  {#if step.pasteKey}
                    <!-- Dán key ngay tại đây: kiểm tra rồi lưu, khỏi quay lại Cài đặt -->
                    <div class="flex flex-col gap-2 rounded-lg border bg-background/60 p-3">
                      <label for="guide-key" class="text-sm font-medium">{$t("guide.keyLabel")}</label>
                      <div class="flex flex-wrap gap-2">
                        <div class="relative min-w-56 flex-1">
                          <Input
                            id="guide-key"
                            type={showKey ? "text" : "password"}
                            bind:value={keyDraft}
                            placeholder="AIza…"
                            autocomplete="off"
                            spellcheck={false}
                            class="pr-9 font-mono text-xs"
                            onkeydown={(e) => e.key === "Enter" && saveAndUse(step.id)}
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
                        <Button variant="outline" disabled={busy || !keyDraft.trim()} onclick={test}>
                          {#if busy}<LoaderCircle class="animate-spin" />{:else}<ShieldCheck />{/if}
                          {$t("settings.checkKey")}
                        </Button>
                        <Button disabled={busy || !keyDraft.trim()} onclick={() => saveAndUse(step.id)}>{$t("guide.saveAndUse")}</Button>
                      </div>
                      {#if status}
                        <p class={cn("text-sm", status.ok ? "text-success" : "text-destructive")} role="status">{status.text}</p>
                      {/if}
                      {#if gcheck}
                        <div class="flex flex-col gap-2 rounded-md border bg-card p-3">
                          <GoogleCheckList check={gcheck} />
                          {#if GOOGLE_APIS.some((a) => gcheck!.results[a].code !== "ok")}<p class="text-xs text-muted-foreground">{$t("google.afterFix")}</p>{/if}
                        </div>
                      {/if}
                      <p class="text-xs text-muted-foreground">{$t("guide.keyStored", { name: p.name })}</p>
                    </div>
                  {:else}
                    <label class="flex cursor-pointer items-center gap-2 self-start text-sm text-muted-foreground">
                      <Checkbox checked={isDone} onCheckedChange={(v) => setDone(step.id, v === true)} />
                      {$t("guide.markDone")}
                    </label>
                  {/if}
                </section>
              </li>
            {/each}
          </ol>

          <!-- Lỗi thường gặp -->
          <section class="flex flex-col gap-2 rounded-xl border bg-card p-5">
            <h2 class="mb-1 text-base font-semibold">{$t("guide.faq")}</h2>
            {#each guide.faq as item (item.qKey)}
              <details class="group rounded-lg border bg-background/60 px-3 py-2">
                <summary class="cursor-pointer list-none text-sm font-medium marker:hidden">
                  <span class="mr-1 inline-block text-muted-foreground transition group-open:rotate-90">›</span>
                  {$t(item.qKey)}
                </summary>
                <RichText text={$t(item.aKey)} class="mt-2 text-sm leading-relaxed text-muted-foreground" />
              </details>
            {/each}
            <a href={guide.docsUrl} target="_blank" rel="noopener" class="mt-1 inline-flex items-center gap-1 self-start text-sm text-brand-text hover:underline">
              {$t("guide.docs")} <ExternalLink class="size-3.5" />
            </a>
          </section>
        {/if}
      </main>
    </div>
  {/if}
</div>
