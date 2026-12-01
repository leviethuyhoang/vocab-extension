<script lang="ts">
  // Phần cài đặt dùng chung: popup (variant="popup", gọn) và hộp Cài đặt của sổ đầy đủ (variant="page").
  // Mọi cài đặt nằm trong chrome.storage.local "settings"; đổi ở đâu thì popup, sổ, ôn tập và
  // bảng nổi trên trang đều tự cập nhật.
  import { tick } from "svelte";
  import Database from "@lucide/svelte/icons/database";
  import Info from "@lucide/svelte/icons/info";
  import ColorPicker from "./ColorPicker.svelte";
  import KeyRound from "@lucide/svelte/icons/key-round";
  import Mic from "@lucide/svelte/icons/mic";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import ImageIcon from "@lucide/svelte/icons/image";
  import Keyboard from "@lucide/svelte/icons/keyboard";
  import Play from "@lucide/svelte/icons/play";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import { Button } from "@/lib/components/ui/button";
  import { Label } from "@/lib/components/ui/label";
  import { Slider } from "@/lib/components/ui/slider";
  import { ACCESSORY_COLORS, FAB_EDGE, FAB_EDGE_MAX, fabIconOf, PET_COLORS, petCollarColorOf, petHatColorOf, petHatOf, type PetHat, PET_SIZE_DEFAULT, PET_SIZE_MAX, PET_SIZE_MIN, petColorOf, petRenderOf, type FabIcon, type PetRender } from "@/lib/content/fab";
  import { Switch } from "@/lib/components/ui/switch";
  import ChoiceSelect from "./ChoiceSelect.svelte";
  import GoogleCloudPanel from "./GoogleCloudPanel.svelte";
  import { LOCALES, locale, resolveLocale, t, targetLangName, type Locale, type MessageKey } from "@/lib/i18n";
  import { languageName, TRANSLATE_TARGETS, translateTarget } from "@/lib/translate-langs";
  import { guidePath } from "@/lib/translate-providers";
  import { send, speak } from "@/lib/messages";
  import { googleApis, googleCheck, settings, updateSettings, words } from "@/lib/stores";
  import { API_INFO, FIX_LABEL, fixUrl, type GoogleApi } from "@/lib/google-check";
  import { applyTheme, HEX_COLOR, THEME_ACCENTS, THEME_MODES, themeLabelKey } from "@/lib/theme";
  import type { Settings, Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let {
    variant = "page",
    sampleWord,
    onstatus,
  }: {
    variant?: "popup" | "page";
    sampleWord?: () => Word | undefined;
    onstatus?: (text: string, isError?: boolean) => void;
  } = $props();

  const s = $derived($settings);
  const isCustom = $derived(s.accentColor === "custom" && HEX_COLOR.test(s.customAccent || ""));
  const petColor = $derived(petColorOf(s));
  // Nhãn ngắn cho popup (nhãn đầy đủ + giải thích nằm trong tooltip của icon ⓘ).
  const SHORT: Partial<Record<keyof Settings, MessageKey>> = {
    dictateOn: "settings.dictateOnShort",
    pronounceOn: "settings.pronounceOnShort",
    autoTranslate: "settings.autoTranslateShort",
    autoImage: "settings.autoImageShort",
    showButton: "settings.showButtonShort",
    lookupAuto: "settings.lookupAutoShort",
    showFab: "settings.showFabShort",
    fabSnap: "settings.fabSnapShort",
  };
  // Bản cài từ cửa hàng có update_url trong manifest; bản nạp từ thư mục (unpacked, đang phát triển) thì không.
  const unpacked = !("update_url" in chrome.runtime.getManifest());
  // Ba tab: "Chung", "Dịch & Đọc" (dịch nghĩa, giọng đọc, ghi âm & Google Cloud) và "Thú cưng" (nút nổi trên trang web).
  type Tab = "general" | "translate" | "pet";
  let tab = $state<Tab>("general");
  const chosenAccent = $derived(isCustom ? "custom" : s.accentColor && s.accentColor in THEME_ACCENTS ? s.accentColor : "blue");

  // Ô chọn ngôn ngữ: "Tự động (English)" cho biết trình duyệt đang được hiểu là ngôn ngữ nào.
  const languageOptions = $derived([
    { value: "auto", label: $t("settings.languageAuto", { name: LOCALES[resolveLocale("auto")].name }) },
    ...(Object.entries(LOCALES) as [Locale, { name: string }][]).map(([value, { name }]) => ({ value, label: name })),
  ]);

  // Ô "Dịch sang": tên ngôn ngữ do trình duyệt viết theo ngôn ngữ giao diện, xếp theo ABC.
  const targetOptions = $derived(
    TRANSLATE_TARGETS.map((value) => ({ value, label: languageName(value, LOCALES[$locale].bcp47) })).sort((a, b) =>
      a.label.localeCompare(b.label, LOCALES[$locale].bcp47)
    )
  );

  // ---------- Dịch vụ dịch ----------
  const provider = $derived(s.translateProvider === "google" ? "google" : "mymemory");
  // Giọng đọc (Settings.speechEngine) và mục Google Cloud dùng chung API key cho dịch + giọng đọc.
  const engine = $derived(s.speechEngine === "google" || s.speechEngine === "dictionary-google" ? s.speechEngine : "default");
  const usesGoogle = $derived(provider === "google" || engine !== "default");
  // Giọng Google và dịch bằng Google cần API key: chưa có key thì khoá các lựa chọn đó và gợi ý thêm key.
  const hasKey = $derived(!!s.googleApiKey?.trim());
  // Có key nhưng API tương ứng chưa bật (theo lần kiểm tra key gần nhất) cũng khoá lựa chọn và chỉ chỗ bật.
  const apiOf = (kind: "speech" | "translate"): GoogleApi => (kind === "speech" ? "tts" : "translate");
  const locked = (kind: "speech" | "translate") => $googleApis[apiOf(kind)] === "nokey" || $googleApis[apiOf(kind)] === "fail";
  const lockHint = (kind: "speech" | "translate") => (!hasKey ? $t("settings.needsKey") : $googleApis[apiOf(kind)] === "fail" ? $t("settings.needsApi") : undefined);
  async function showCheck() {
    if (variant !== "page") return void chrome.tabs.create({ url: chrome.runtime.getURL("vocab.html#settings-google") });
    tab = "translate";
    await tick();
    document.getElementById("google-check")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function addKey() {
    if (variant !== "page") return void chrome.tabs.create({ url: chrome.runtime.getURL("vocab.html#settings-google") });
    tab = "translate";
    await tick();
    const field = document.getElementById("set-gkey");
    field?.scrollIntoView({ behavior: "smooth", block: "center" });
    field?.focus({ preventScroll: true });
  }
  // ---------- Ghi âm & nhận diện giọng nói ----------
  const sttEngine = $derived(s.sttEngine === "google" || s.sttEngine === "chrome" ? s.sttEngine : "auto");
  const sttLocked = $derived($googleApis.stt === "nokey" || $googleApis.stt === "fail");
  // Đang dùng cái nào thật sự (để hiện chú thích đúng).
  const sttActive = $derived(sttEngine === "chrome" || sttLocked ? "chrome" : "google");
  let micState = $state<"granted" | "denied" | "prompt">("prompt");
  $effect(() => {
    let status: PermissionStatus | null = null;
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((p) => {
        status = p;
        micState = p.state as typeof micState;
        p.onchange = () => (micState = p.state as typeof micState);
      })
      .catch(() => {});
    return () => status && (status.onchange = null);
  });
  async function askMic() {
    // Popup không hiện được hộp hỏi quyền: mở trang sổ để cho phép.
    if (variant === "popup" || location.pathname.endsWith("/popup.html")) return chrome.tabs.create({ url: chrome.runtime.getURL("vocab.html#mic") });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((tr) => tr.stop());
      micState = "granted";
    } catch {
      micState = "denied";
      onstatus?.($t("pron.micDenied"), true);
    }
  }

  // Mở từ gợi ý "Thêm Google API key" (vocab.html#settings-google): chuyển sang tab Dịch, cuộn tới ô API key và đặt con trỏ vào đó.
  $effect(() => {
    if (variant !== "page" || location.hash !== "#settings-google") return;
    tab = "translate";
    const timer = setTimeout(() => {
      const field = document.getElementById("set-gkey");
      field?.scrollIntoView({ block: "center" });
      field?.focus({ preventScroll: true });
      history.replaceState(null, "", location.pathname + location.search);
    }, 400); // chờ hộp Cài đặt mở xong
    return () => clearTimeout(timer);
  });

  const openGuide = () => chrome.tabs.create({ url: chrome.runtime.getURL(guidePath("google")) });

  // Thanh trượt: cập nhật số ngay khi kéo, thả tay mới lưu.
  let rate = $state(1);
  $effect(() => {
    rate = s.speechRate ?? 1;
  });
  let petSize = $state(PET_SIZE_DEFAULT);
  $effect(() => {
    petSize = s.fabPetSize ?? PET_SIZE_DEFAULT;
  });
  let fabEdge = $state(FAB_EDGE);
  $effect(() => {
    fabEdge = s.fabEdge ?? FAB_EDGE;
  });

  // defaultOn: công tắc chưa từng bật/tắt thì coi là bật (đa số) hay tắt (vd. lookupAuto).
  const on = (key: keyof Settings, defaultOn = true) => (defaultOn ? s[key] !== false : s[key] === true);
  const toggle = (key: keyof Settings) => (checked: boolean) => updateSettings({ [key]: checked });

  let testing = $state(false);
  async function testVoice() {
    const w = sampleWord?.() || ({ word: "pronunciation" } as Word);
    onstatus?.($t("settings.reading", { word: w.word }));
    testing = true;
    const res = await speak(w.word, w.id);
    testing = false;
    if (!res.ok) return onstatus?.($t("settings.readFailed", { error: res.error || $t("common.unknownError") }), true);
    const whoKey = ({ uk: "settings.accentUk", us: "settings.accentUs", au: "settings.accentAu" } as Record<string, MessageKey>)[res.accent || ""];
    const who = whoKey ? $t(whoKey) : "";
    onstatus?.(
      res.source === "google"
        ? $t("settings.readGoogle", { word: w.word })
        : res.source === "dictionary"
        ? who
          ? $t("settings.readHumanWho", { word: w.word, who })
          : $t("settings.readHuman", { word: w.word })
        : res.note
          ? $t("settings.readMachineNote", { word: w.word, note: res.note })
          : $t("settings.readMachine", { word: w.word })
    );
  }


  // Dung lượng đang dùng (extension có quyền unlimitedStorage nên không bị giới hạn 10 MB).
  let storage = $state<{ used: string; per: number; images: number; imageSize: string } | null>(null);
  $effect(() => {
    const count = $words.length;
    const timer = setTimeout(async () => {
      const used = await chrome.storage.local.getBytesInUse(null);
      const img = await send<{ ok: boolean; count?: number; bytes?: number }>({ type: "IMAGE_USAGE" });
      storage = {
        used: size(used),
        per: count ? Math.round(used / count) : 0,
        images: img.count ?? 0,
        imageSize: size(img.bytes ?? 0),
      };
    }, 300);
    return () => clearTimeout(timer);
  });

  const size = (b: number) => (b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 / 1024).toFixed(2)} MB`);

  const rowClass = $derived(variant === "popup" ? "flex items-center gap-2 text-sm" : "flex items-center gap-3");
  const labelClass = $derived(variant === "popup" ? "w-20 shrink-0" : "w-24 shrink-0");
  // Popup: mỗi nhóm có tiêu đề nhỏ, các nhóm ngăn bằng đường kẻ (trước đây dồn thành một cột dài khó đọc).
  const sectionClass = $derived(variant === "page" ? "py-4" : "flex flex-col gap-2.5 py-3.5 first:pt-1 last:pb-1");
</script>

{#snippet section(title: string)}
  {#if variant === "page"}<h3 class="mb-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
  {:else}<h3 class="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>{/if}
{/snippet}

{#snippet languageRow()}
  <div class={rowClass}>
    <Label class={labelClass} for="set-lang-{variant}">{$t("settings.language")}</Label>
    <div class="min-w-0 flex-1"><ChoiceSelect
      id="set-lang-{variant}"
      full
      value={s.language === "vi" || s.language === "en" ? s.language : "auto"}
      options={languageOptions}
      onchange={(v) => updateSettings({ language: v as Settings["language"] })}
    /></div>
  </div>
{/snippet}

<!-- Gợi ý / cảnh báo dưới ô chọn khi lựa chọn Google cần API key mà chưa có key. -->
{#snippet keyHint(kind: "speech" | "translate", chosen: boolean)}
  {#if variant === "popup" && (!hasKey || $googleApis[apiOf(kind)] === "fail")}
    <!-- Popup chật: gợi ý một dòng ngay dưới ô chọn (chi tiết nằm ở mục Google Cloud / trang Cài đặt) -->
    {@const api = apiOf(kind)}
    <p class={cn("-mt-1 flex items-start gap-1.5 pl-22 text-xs", chosen ? "text-warning" : "text-muted-foreground")}>
      {#if chosen}<TriangleAlert class="mt-px size-3 shrink-0" />{:else}<KeyRound class="mt-px size-3 shrink-0 text-brand-text" />{/if}
      <span class="min-w-0">
        {!hasKey
          ? kind === "speech" ? $t("settings.unlockSpeechShort") : $t("settings.unlockTranslateShort")
          : $t("settings.apiOffShort", { api: API_INFO[api].name })}
        <button type="button" class="ml-1 font-medium text-brand-text hover:underline" onclick={!hasKey ? addKey : showCheck}>
          {!hasKey ? $t("settings.addKey") : $t("settings.fixShort")}
        </button>
      </span>
    </p>
  {:else if !hasKey}
    <div
      class={cn(
        "flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs",
        chosen ? "border-warning/50 bg-warning/10" : "border-dashed bg-muted/40",
        variant === "page" ? "mb-3 ml-27" : "mt-0.5"
      )}
    >
      {#if chosen}<TriangleAlert class="mt-px size-3.5 shrink-0 text-warning" />{:else}<KeyRound class="mt-px size-3.5 shrink-0 text-brand-text" />{/if}
      <div class="flex min-w-0 flex-col gap-1">
        <span class={chosen ? "" : "text-muted-foreground"}>
          {chosen
            ? kind === "speech" ? $t("settings.fallbackSpeech") : $t("settings.fallbackTranslate")
            : kind === "speech" ? $t("settings.unlockSpeech") : $t("settings.unlockTranslate")}
        </span>
        <span class="flex flex-wrap gap-x-3 gap-y-1">
          <button type="button" class="font-medium text-brand-text hover:underline" onclick={addKey}>{$t("settings.addKey")}</button>
          <button type="button" class="font-medium text-muted-foreground hover:text-foreground hover:underline" onclick={openGuide}>{$t("settings.keyGuideShort")}</button>
        </span>
      </div>
    </div>
  {:else if $googleApis[apiOf(kind)] === "fail"}
    {@const api = apiOf(kind)}
    {@const url = $googleCheck ? fixUrl(api, $googleCheck.results[api]) : null}
    <div
      class={cn(
        "flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs",
        chosen ? "border-warning/50 bg-warning/10" : "border-dashed bg-muted/40",
        variant === "page" ? "mb-3 ml-27" : "mt-0.5"
      )}
    >
      <TriangleAlert class={cn("mt-px size-3.5 shrink-0", chosen ? "text-warning" : "text-muted-foreground")} />
      <div class="flex min-w-0 flex-col gap-1">
        <span class={chosen ? "" : "text-muted-foreground"}>
          {$t(kind === "speech" ? "settings.apiOffSpeech" : "settings.apiOffTranslate", { api: API_INFO[api].name })}
          {#if chosen}{kind === "speech" ? $t("settings.fallbackSpeechNow") : $t("settings.fallbackTranslateNow")}{/if}
        </span>
        <span class="flex flex-wrap gap-x-3 gap-y-1">
          {#if url && $googleCheck && FIX_LABEL[$googleCheck.results[api].code]}
            <a href={url} target="_blank" rel="noopener" class="font-medium text-brand-text hover:underline">{$t(FIX_LABEL[$googleCheck.results[api].code]!)}</a>
          {/if}
          <button type="button" class="font-medium text-muted-foreground hover:text-foreground hover:underline" onclick={showCheck}>{$t("settings.seeCheck")}</button>
        </span>
      </div>
    </div>
  {/if}
{/snippet}

<div class={cn("flex gap-1 rounded-lg bg-muted p-1", variant === "page" ? "mt-4 mb-1" : "mb-1")} role="tablist">
  {#each [["general", $t("settings.tabGeneral")], ["translate", $t("settings.tabTranslate")], ["pet", $t("settings.tabPet")]] as [key, name] (key)}
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      class={cn(
        "flex-1 rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
        tab === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
      )}
      onclick={() => (tab = key as Tab)}
    >{name}</button>
  {/each}
</div>

{#if tab === "general"}
<div class="flex flex-col divide-y">
  <!-- Giao diện (+ Ngôn ngữ trong popup) -->
  <section class={sectionClass}>
    {@render section($t("settings.sectionAppearance"))}
    {#if variant === "popup"}{@render languageRow()}{/if}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <Label class={labelClass} for="set-theme-{variant}">{variant === "popup" ? $t("settings.appearance") : $t("settings.mode")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-theme-{variant}"
        full
        value={s.theme && THEME_MODES.includes(s.theme) ? s.theme : "auto"}
        options={THEME_MODES.map((value) => ({ value, label: $t(themeLabelKey(value)) }))}
        onchange={(v) => updateSettings({ theme: v as Settings["theme"] })}
      /></div>
    </div>
    <div class={rowClass}>
      <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.accent")}</span>
      <div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={$t("settings.accent")}>
        {#each Object.entries(THEME_ACCENTS) as [key, { accent }] (key)}
          {@const name = $t(`accent.${key}` as MessageKey)}
          <button
            type="button"
            role="radio"
            aria-checked={chosenAccent === key}
            aria-label={name}
            title={name}
            class={cn(
              "size-5 rounded-full shadow-[inset_0_0_0_2px_rgb(255_255_255/0.25)] transition-transform hover:scale-115 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-3",
              chosenAccent === key && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
            )}
            style="background: {accent}"
            onclick={() => updateSettings({ accentColor: key })}
          ></button>
        {/each}
        <!-- Chấm cầu vồng: tự chọn màu bất kỳ (bảng chọn màu vẽ trong trang, dùng được cả trong popup) -->
        <ColorPicker
          value={HEX_COLOR.test(s.customAccent || "") ? s.customAccent! : THEME_ACCENTS[chosenAccent]?.accent ?? "#2563eb"}
          selected={isCustom}
          label={$t("settings.customColorLabel")}
          onpreview={(color) => applyTheme(document.documentElement, { ...s, accentColor: "custom", customAccent: color })}
          oncancel={() => applyTheme(document.documentElement, s)}
          onchange={(color) => updateSettings({ accentColor: "custom", customAccent: color })}
        />
      </div>
    </div>
    {#if variant === "page"}
      <p class="mt-2 text-xs text-muted-foreground">{$t("settings.appearanceHint")}</p>
    {/if}
  </section>

  {#if variant === "page"}
    <section class="py-4">
      {@render section($t("settings.sectionLanguage"))}
      {@render languageRow()}
      <p class="mt-2 text-xs text-muted-foreground">{$t("settings.languageHint")}</p>
    </section>
  {/if}

  <section class={sectionClass}>
    {@render section($t("settings.sectionOnPage"))}
    {@render toggleRow("autoImage", $t("settings.autoImage"), $t("settings.autoImageHint"))}
    {@render toggleRow("showButton", $t("settings.showButton"), $t("settings.showButtonHint"))}
    {@render toggleRow("lookupAuto", $t("settings.lookupAuto"), $t("settings.lookupAutoHint"), false)}
    {@render toggleRow("showFab", $t("settings.showFab"), $t("settings.showFabHint"))}
    {#if on("showFab")}
      {@render toggleRow("fabSnap", $t("settings.fabSnap"), $t("settings.fabSnapHint"))}
      {#if on("fabSnap")}
        <div class={cn(rowClass, variant === "page" && "mb-3")}>
          <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.fabEdge")}</span>
          <Slider
            type="single"
            bind:value={fabEdge}
            min={0}
            max={FAB_EDGE_MAX}
            step={4}
            class="flex-1"
            onValueCommit={(v: number) => updateSettings({ fabEdge: Number(v) })}
          />
          <span class="w-10 text-right text-sm text-muted-foreground tabular-nums">{fabEdge}px</span>
        </div>
      {/if}
    {/if}
    {#if variant === "page"}
      <Button
        variant="outline"
        size="sm"
        class="mt-1 self-start"
        onclick={async () => {
          await updateSettings({ fabPos: null, showFab: true });
          onstatus?.($t("settings.resetFabDone"));
        }}
      >
        <RotateCcw /> {$t("settings.resetFab")}
      </Button>
    {/if}
  </section>

  <!-- Dữ liệu -->
  {#if storage}
    <section class={cn(sectionClass, variant === "popup" && "gap-1")}>
      {@render section($t("settings.sectionData"))}
      <div class="flex items-center gap-2 text-sm">
        <Database class="size-4 shrink-0 text-muted-foreground" />
        <span>
          {$t("settings.storageUsed", { size: storage.used })}{#if storage.per}<span class="text-muted-foreground"> · {$t("settings.storagePer", { n: storage.per })}</span>{/if}
        </span>
      </div>
      {#if storage.images}
        <div class={cn("flex items-center gap-2 text-sm", variant === "page" && "mt-1")}>
          <ImageIcon class="size-4 shrink-0 text-muted-foreground" />
          <span>{$t("settings.imageUsage", { n: storage.images, count: storage.images, size: storage.imageSize })}</span>
        </div>
      {/if}
      <p class={cn("text-xs text-muted-foreground", variant === "page" && "mt-2")}>
        {variant === "page" ? $t("settings.storageHint") : $t("settings.storageHintShort")}
      </p>
    </section>
  {/if}

  {#if variant === "page"}
    {@const [before, after = ""] = $t("settings.shortcutText").split("{keys}")}
    <section class="py-4">
      {@render section($t("settings.sectionShortcuts"))}
      <p class="mb-2 text-sm text-muted-foreground">
        {before}<kbd class="kbd">Alt</kbd>+<kbd class="kbd">Shift</kbd>+<kbd class="kbd">S</kbd>{after}
      </p>
      <Button variant="outline" size="sm" onclick={() => chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}>
        <Keyboard /> {$t("settings.changeShortcut")}
      </Button>
    </section>
  {/if}
</div>
{:else if tab === "translate"}
<!-- Dịch nghĩa, giọng đọc, ghi âm & Google Cloud (dùng chung API key) -->
<div class="flex flex-col divide-y">
  <section class={sectionClass}>
    {@render section($t("settings.sectionTranslate"))}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <Label class={labelClass} for="set-provider-{variant}">{$t("settings.provider")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-provider-{variant}"
        full
        value={provider}
        options={[
          { value: "mymemory", label: $t("settings.providerMyMemory") },
          { value: "google", label: $t("settings.providerGoogle"), disabled: locked("translate"), hint: lockHint("translate") },
        ]}
        onchange={(v) => updateSettings({ translateProvider: v as Settings["translateProvider"] })}
      /></div>
    </div>
    {@render keyHint("translate", provider === "google")}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <Label class={labelClass} for="set-target-{variant}">{$t("settings.translateTo")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-target-{variant}"
        full
        value={translateTarget(s)}
        options={targetOptions}
        onchange={(v) => updateSettings({ translateTo: v })}
      /></div>
    </div>
    {@render toggleRow(
      "autoTranslate",
      $t("settings.autoTranslate", { lang: $targetLangName }),
      `${provider === "google" ? $t("settings.autoTranslateHintGoogle") : $t("settings.autoTranslateHint")} ${$t("settings.translateToHint")}`
    )}
  </section>

  <!-- Giọng đọc (đọc từ: ghi âm từ điển / Google / giọng máy) -->
  <section class={sectionClass}>
    {@render section($t("settings.sectionSpeech"))}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <Label class={labelClass} for="set-engine-{variant}">{$t("settings.engine")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-engine-{variant}"
        full
        value={engine}
        options={[
          { value: "default", label: $t("settings.engineDefault") },
          { value: "dictionary-google", label: $t("settings.engineDictGoogle"), disabled: locked("speech"), hint: lockHint("speech") },
          { value: "google", label: $t("settings.engineGoogle"), disabled: locked("speech"), hint: lockHint("speech") },
        ]}
        onchange={(v) => updateSettings({ speechEngine: v as Settings["speechEngine"] })}
      /></div>
    </div>
    {@render keyHint("speech", engine !== "default")}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.rate")}</span>
      <Slider
        type="single"
        bind:value={rate}
        min={0.5}
        max={1.5}
        step={0.1}
        class="flex-1"
        onValueCommit={(v: number) => updateSettings({ speechRate: Number(v) })}
      />
      <span class="w-10 text-right text-sm text-muted-foreground tabular-nums">{Number(rate).toFixed(1)}×</span>
    </div>
    <div class={rowClass}>
      <Label class={labelClass} for="set-accent-{variant}">{$t("settings.voice")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-accent-{variant}"
        full
        value={s.accent === "uk" ? "uk" : "us"}
        options={[
          { value: "us", label: $t("settings.voiceUs") },
          { value: "uk", label: $t("settings.voiceUk") },
        ]}
        onchange={(v) => updateSettings({ accent: v as "us" | "uk" })}
      /></div>
      <Button variant="outline" size="sm" disabled={testing} onclick={testVoice}><Play /> {$t("settings.testVoice")}</Button>
    </div>
    {#if variant === "page"}
      <p class="mt-2 text-xs text-muted-foreground">{engine === "default" ? $t("settings.speechHint") : $t("settings.speechHintGoogle")}</p>
    {/if}
  </section>

  <!-- Ghi âm & nhận diện giọng nói (nhập từ bằng giọng nói, luyện phát âm) -->
  <section class={sectionClass}>
    {@render section($t("settings.sectionRecording"))}
    <div class={cn(rowClass, variant === "page" && "mb-3")}>
      <Label class={labelClass} for="set-stt-{variant}">{$t("settings.sttEngine")}</Label>
      <div class="min-w-0 flex-1"><ChoiceSelect
        id="set-stt-{variant}"
        full
        value={sttEngine}
        options={[
          { value: "auto", label: variant === "popup" ? $t("settings.sttAutoShort") : $t("settings.sttAuto") },
          { value: "google", label: $t("settings.sttGoogle"), disabled: sttLocked, hint: sttLocked ? (hasKey ? $t("settings.needsApi") : $t("settings.needsKey")) : undefined },
          { value: "chrome", label: variant === "popup" ? $t("settings.sttChromeShort") : $t("settings.sttChrome") },
        ]}
        onchange={(v) => updateSettings({ sttEngine: v as Settings["sttEngine"] })}
      /></div>
    </div>
    {#if variant === "page"}
      <p class="-mt-1 mb-3 ml-27 text-xs text-muted-foreground">
        {sttEngine === "chrome" ? $t("settings.sttChromeHint") : sttActive === "google" ? $t("settings.sttGoogleHint") : $t("settings.sttAutoChromeHint")}
      </p>
      <div class={cn(rowClass, "mb-3")}>
        <Label class={labelClass} for="set-silence-{variant}">{$t("settings.sttSilence")}</Label>
        <div class="min-w-0 flex-1"><ChoiceSelect
          id="set-silence-{variant}"
          full
          value={String(s.sttSilence ?? 1300)}
          options={[
            { value: "800", label: $t("settings.sttSilenceFast") },
            { value: "1300", label: $t("settings.sttSilenceNormal") },
            { value: "2200", label: $t("settings.sttSilenceSlow") },
          ]}
          onchange={(v) => updateSettings({ sttSilence: Number(v) })}
        /></div>
      </div>
      <!-- Quyền dùng micro của extension -->
      <div class={cn(rowClass, "mb-3")}>
        <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.mic")}</span>
        <span class={cn("flex-1 text-sm", micState === "granted" ? "text-success" : micState === "denied" ? "text-destructive" : "text-muted-foreground")}>
          {micState === "granted" ? $t("settings.micGranted") : micState === "denied" ? $t("settings.micDenied") : $t("settings.micAsk")}
        </span>
        {#if micState !== "granted"}
          <Button variant="outline" size="sm" onclick={askMic}><Mic /> {$t("settings.micAllow")}</Button>
        {/if}
      </div>
    {/if}
    {@render toggleRow("dictateOn", $t("settings.dictateOn"), $t("settings.dictateOnHint"))}
    {@render toggleRow(
      "pronounceOn",
      $t("settings.pronounceOn"),
      $googleApis.stt === "ok" ? $t("settings.pronounceOnHint") : $t("settings.pronounceNeedsGoogle")
    )}
  </section>

  <!-- Google Cloud: API key + kiểm tra + mức dùng -->
  {#if usesGoogle || hasKey || variant === "page"}
    <section class={cn(sectionClass, variant === "popup" && "gap-1.5")}>
      {@render section("Google Cloud")}
      <GoogleCloudPanel {variant} />
    </section>
  {/if}
</div>
{:else}
<!-- Thú cưng: tách riêng (sau này thuộc gói trả phí). Chỉ những gì của thú cưng; bật / tắt và vị trí nút nổi ở tab Chung. -->
<div class="flex flex-col divide-y">
  <section class={sectionClass}>
    {@render section($t("settings.sectionPet"))}
    {#if !on("showFab")}
      <p class="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{$t("settings.petNeedsFab")}
        <button type="button" class="font-medium text-brand-text hover:underline" onclick={() => updateSettings({ showFab: true })}>{$t("settings.petTurnOnFab")}</button>
      </p>
    {/if}
      <div class={cn(rowClass, variant === "page" && "mb-1")}>
        <Label class={labelClass} for="set-fab-icon-{variant}">{$t("settings.fabIcon")}</Label>
        <div class="min-w-0 flex-1"><ChoiceSelect
          id="set-fab-icon-{variant}"
          full
          value={fabIconOf(s)}
          options={[
            { value: "book", label: $t("settings.fabIconBook") },
            { value: "cat", label: $t("settings.fabIconCat") },
            { value: "dog", label: $t("settings.fabIconDog") },
            { value: "dragon", label: $t("settings.fabIconDragon") },
            { value: "buffalo", label: $t("settings.fabIconBuffalo") },
            { value: "horse", label: $t("settings.fabIconHorse") },
          ]}
          onchange={(v) => updateSettings({ fabIcon: v as FabIcon })}
        /></div>
      </div>
      {#if fabIconOf(s) !== "book"}
        <div class={cn(rowClass, variant === "page" && "mb-1")}>
          <Label class={labelClass} for="set-fab-render-{variant}">{$t("settings.fabPetRender")}</Label>
          <div class="min-w-0 flex-1"><ChoiceSelect
            id="set-fab-render-{variant}"
            full
            value={petRenderOf(s)}
            options={[
              { value: "2d", label: $t("settings.fabPetRender2d") },
              { value: "3d", label: $t("settings.fabPetRender3d") },
            ]}
            onchange={(v) => updateSettings({ fabPetRender: v as PetRender })}
          /></div>
        </div>
        {#if variant === "page" && petRenderOf(s) === "3d"}<p class="mb-1 text-xs text-muted-foreground">{$t("settings.fabPetRenderHint")}</p>{/if}
        <div class={cn(rowClass, variant === "page" && "mb-1")}>
          <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.fabPetSize")}</span>
          <Slider
            type="single"
            bind:value={petSize}
            min={PET_SIZE_MIN}
            max={PET_SIZE_MAX}
            step={10}
            class="flex-1"
            onValueCommit={(v: number) => updateSettings({ fabPetSize: Number(v) })}
          />
          <span class="w-10 text-right text-sm text-muted-foreground tabular-nums">{petSize}%</span>
        </div>
        <div class={cn(rowClass, variant === "page" && "mb-1")}>
          <span class={cn(labelClass, "text-sm font-medium")}>{$t("settings.fabPetColor")}</span>
          <div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={$t("settings.fabPetColor")}>
            {#each [...Object.entries(PET_COLORS), ["accent", "var(--brand)"]] as [key, color] (key)}
              {@const name = $t(`petColor.${key}` as MessageKey)}
              <button
                type="button"
                role="radio"
                aria-checked={petColor === key}
                aria-label={name}
                title={name}
                class={cn(
                  "size-5 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.15)] transition-transform hover:scale-115 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-3",
                  petColor === key && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                )}
                style={key === "black" ? `background: linear-gradient(135deg, ${color} 0 50%, #fff 50%)` : `background: ${color}`}
                onclick={() => updateSettings({ fabPetColor: key })}
              ></button>
            {/each}
            <!-- Chấm cầu vồng: tự chọn màu lông bất kỳ -->
            <ColorPicker
              value={petColor === "custom" ? s.fabPetCustom! : "#f0994b"}
              selected={petColor === "custom"}
              label={$t("settings.fabPetColorLabel")}
              onchange={(color) => updateSettings({ fabPetColor: "custom", fabPetCustom: color })}
            />
          </div>
        </div>
      {/if}
    {#if fabIconOf(s) !== "book"}
      <!-- Trang sức: vòng cổ (bật / tắt, màu), mũ (kiểu, màu); 2D và 3D cùng đọc các cài đặt này -->
      {@render section($t("settings.sectionAccessories"))}
      {@render toggleRow("petCollar", $t("settings.petCollar"), $t("settings.petCollarHint"))}
      {#if on("petCollar")}
        {@render accessoryColors($t("settings.petCollarColor"), petCollarColorOf(s), (c) => updateSettings({ petCollarColor: c }))}
      {/if}
      <div class={cn(rowClass, variant === "page" && "mb-1")}>
        <Label class={labelClass} for="set-pet-hat-{variant}">{$t("settings.petHat")}</Label>
        <div class="min-w-0 flex-1"><ChoiceSelect
          id="set-pet-hat-{variant}"
          full
          value={petHatOf(s)}
          options={[
            { value: "none", label: $t("settings.petHatNone") },
            { value: "party", label: $t("settings.petHatParty") },
            { value: "beanie", label: $t("settings.petHatBeanie") },
            { value: "crown", label: $t("settings.petHatCrown") },
          ]}
          onchange={(v) => updateSettings({ petHat: v as PetHat, petHatColor: "" })}
        /></div>
      </div>
      {#if petHatOf(s) !== "none"}
        {@render accessoryColors($t("settings.petHatColor"), petHatColorOf(s), (c) => updateSettings({ petHatColor: c }))}
      {/if}
    {/if}
    {#if variant === "page"}<p class="mb-3 text-xs text-muted-foreground">{$t("settings.fabIconHint")}</p>{/if}
    {#if fabIconOf(s) !== "book"}
      {@render toggleRow("petRemind", $t("settings.petRemind"), $t("settings.petRemindHint"))}
    {/if}
    {#if unpacked}
      <!-- Chỉ khi cài dạng unpacked (đang phát triển): trang điều khiển thú cưng thủ công (entrypoints/pet-lab) -->
      <button type="button" class="self-start text-xs font-medium text-brand-text hover:underline" onclick={() => chrome.tabs.create({ url: chrome.runtime.getURL("pet-lab.html") })}>
        Pet Lab (dev) — điều khiển thủ công ↗
      </button>
    {/if}
  </section>
</div>
{/if}

{#snippet accessoryColors(label: string, current: string, pick: (color: string) => void)}
  {@const preset = (ACCESSORY_COLORS as readonly string[]).includes(current.toLowerCase())}
  <div class={cn(rowClass, variant === "page" && "mb-2")}>
    <span class={cn(labelClass, "text-sm font-medium")}>{label}</span>
    <div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      {#each ACCESSORY_COLORS as color (color)}
        <button
          type="button"
          role="radio"
          aria-checked={current.toLowerCase() === color}
          aria-label={color}
          title={color}
          class={cn(
            "size-5 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.15)] transition-transform hover:scale-115 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-3",
            current.toLowerCase() === color && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
          )}
          style="background: {color}"
          onclick={() => pick(color)}
        ></button>
      {/each}
      <ColorPicker value={current} selected={!preset} label={label} onchange={pick} />
    </div>
  </div>
{/snippet}

{#snippet toggleRow(key: keyof Settings, label: string, hint = "", defaultOn = true)}
  <!-- Trang sổ: nhãn đầy đủ + dòng giải thích. Popup (hẹp): nhãn ngắn + icon ⓘ, rê chuột / focus thì tooltip
       (TooltipHost, thuộc tính data-tip) hiện nhãn đầy đủ và giải thích. -->
  {@const short = variant === "popup" ? SHORT[key] : undefined}
  <div class={cn("flex items-start gap-1.5", variant === "page" && "mb-3")}>
    <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
      <Switch checked={on(key, defaultOn)} onCheckedChange={toggle(key)} class="mt-0.5" />
      <span class="text-sm leading-snug">
        {short ? $t(short) : label}
        {#if hint && variant === "page"}<small class="block text-xs text-muted-foreground">{hint}</small>{/if}
      </span>
    </label>
    {#if variant === "popup" && (short || hint)}
      <button
        type="button"
        class="mt-0.5 shrink-0 cursor-help rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={`${$t("settings.moreInfo")}: ${label}${hint ? ". " + hint : ""}`}
        data-tip={`${label}${hint ? " — " + hint : ""}`}
      ><Info class="size-3.5" /></button>
    {/if}
  </div>
{/snippet}
