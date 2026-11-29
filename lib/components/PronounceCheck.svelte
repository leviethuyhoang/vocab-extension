<script lang="ts">
  // Luyện phát âm: bấm micro → đọc từ → Google Speech-to-Text nhận diện → chấm đúng / gần đúng / chưa đúng.
  // Cần Google API key (Cài đặt → Google Cloud) và đã bật Cloud Speech-to-Text API.
  //   variant "full": nút + kết quả ngay bên cạnh (thẻ ôn tập)
  //   variant "icon": nút micro nhỏ, kết quả hiện trong popover (bảng sổ)
  // Micro chỉ dùng được trong trang của extension mở ở tab (sổ, ôn tập); popup không xin quyền micro được.
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Mic from "@lucide/svelte/icons/mic";
  import Square from "@lucide/svelte/icons/square";
  import { onDestroy } from "svelte";
  import * as Popover from "@/lib/components/ui/popover";
  import { Button, buttonVariants } from "@/lib/components/ui/button";
  import { t } from "@/lib/i18n";
  import { send } from "@/lib/messages";
  import { FIX_LABEL, fixUrl } from "@/lib/google-check";
  import { googleApis, googleCheck, settings } from "@/lib/stores";
  import { guidePath } from "@/lib/translate-providers";
  import { cn } from "@/lib/utils";

  let { word, variant = "full" }: { word: string; variant?: "full" | "icon" } = $props();

  const MAX_MS = 3500; // tự dừng sau 3,5 giây (đủ cho một từ / cụm từ ngắn)
  // Cần key VÀ đã bật Speech-to-Text API (theo lần kiểm tra key gần nhất; chưa kiểm tra thì cho thử).
  const hasKey = $derived($googleApis.stt !== "nokey");
  // Tắt ở Cài đặt → Ghi âm & nhận diện giọng nói → "Luyện phát âm".
  const enabled = $derived($settings.pronounceOn !== false);
  const sttOff = $derived($googleApis.stt === "fail");
  const sttFix = $derived(sttOff && $googleCheck ? { url: fixUrl("stt", $googleCheck.results.stt), label: FIX_LABEL[$googleCheck.results.stt.code] } : null);

  type Result = { verdict: "correct" | "close" | "wrong" | "nothing"; heard: string };
  let phase = $state<"idle" | "recording" | "analyzing">("idle");
  let result = $state<Result | null>(null);
  let error = $state("");
  let level = $state(0); // 0..1, âm lượng micro (để biết micro đang nghe)
  let left = $state(0); // giây còn lại
  let open = $state(false);

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;
  let startedAt = 0;

  // Đổi từ (sang thẻ khác) thì xoá kết quả cũ.
  $effect(() => {
    void word;
    result = null;
    error = "";
  });

  // ---------- Chấm điểm ----------
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^\p{L}\p{N}' ]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

  function similarity(a: string, b: string) {
    if (a === b) return 1;
    const m = a.length;
    const n = b.length;
    if (!m || !n) return 0;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return 1 - prev[n]! / Math.max(m, n);
  }

  function grade(heard: { transcript: string }[]): Result {
    if (!heard.length) return { verdict: "nothing", heard: "" };
    const target = norm(word);
    let best = { score: 0, text: heard[0]!.transcript };
    for (const h of heard) {
      const said = norm(h.transcript);
      // Đúng nếu cả câu nghe được trùng từ / cụm từ, hoặc chứa đúng nó (vd. "the bridge").
      if (said === target || ` ${said} `.includes(` ${target} `)) return { verdict: "correct", heard: h.transcript };
      const score = Math.max(similarity(said, target), ...said.split(" ").map((w) => similarity(w, target)));
      if (score > best.score) best = { score, text: h.transcript };
    }
    return { verdict: best.score >= 0.75 ? "close" : "wrong", heard: best.text };
  }

  // ---------- Ghi âm ----------
  function cleanup() {
    clearTimeout(timer);
    clearInterval(tick);
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((tr) => tr.stop());
    audioCtx?.close().catch(() => {});
    stream = null;
    audioCtx = null;
    level = 0;
  }
  onDestroy(() => {
    if (recorder?.state === "recording") recorder.stop();
    cleanup();
  });

  async function start() {
    error = "";
    result = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const denied = /NotAllowed|Permission/i.test(String((e as Error)?.name || e));
      error = denied ? $t("pron.micDenied") : $t("pron.micMissing");
      return;
    }
    // Thanh âm lượng
    audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const loop = () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      raf = requestAnimationFrame(loop);
    };
    loop();

    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => analyze(new Blob(chunks, { type: "audio/webm" }), (Date.now() - startedAt) / 1000);
    recorder.start();
    startedAt = Date.now();
    phase = "recording";
    left = Math.ceil(MAX_MS / 1000);
    tick = setInterval(() => (left = Math.max(0, Math.ceil((MAX_MS - (Date.now() - startedAt)) / 1000))), 200);
    timer = setTimeout(stop, MAX_MS);
  }

  function stop() {
    if (recorder?.state === "recording") recorder.stop();
    cleanup();
  }

  async function analyze(blob: Blob, seconds: number) {
    phase = "analyzing";
    const audio = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1] || "");
      r.readAsDataURL(blob);
    });
    const res = await send<{ ok: boolean; heard?: { transcript: string }[]; error?: string }>({ type: "STT_RECOGNIZE", audio, word, seconds });
    phase = "idle";
    if (!res.ok) error = res.error || $t("common.unknownError");
    else result = grade(res.heard ?? []);
  }

  function toggle() {
    if (phase === "recording") stop();
    else if (phase === "idle") start();
  }

  const openGuide = () => chrome.tabs.create({ url: chrome.runtime.getURL(guidePath("google")) });
</script>

{#snippet status()}
  {#if phase === "recording"}
    <span class="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <span class="flex h-4 items-end gap-0.5" aria-hidden="true">
        {#each [0.6, 1, 0.75] as k, i (i)}
          <span class="w-1 rounded-full bg-primary transition-[height] duration-75" style="height: {4 + level * k * 12}px"></span>
        {/each}
      </span>
      {$t("pron.listening", { n: left })}
    </span>
  {:else if phase === "analyzing"}
    <span class="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin" /> {$t("pron.checking")}</span>
  {:else if error}
    <span class="inline-flex items-start gap-1.5 text-sm text-destructive"><CircleAlert class="mt-0.5 size-4 shrink-0" /> {error}</span>
  {:else if result}
    {#if result.verdict === "correct"}
      <span class="inline-flex items-center gap-1.5 text-sm font-medium text-success"><CircleCheck class="size-4" /> {$t("pron.correct")}</span>
    {:else if result.verdict === "close"}
      <span class="inline-flex items-start gap-1.5 text-sm text-warning"><CircleAlert class="mt-0.5 size-4 shrink-0" /> {$t("pron.close", { heard: result.heard })}</span>
    {:else if result.verdict === "wrong"}
      <span class="inline-flex items-start gap-1.5 text-sm text-destructive"><CircleX class="mt-0.5 size-4 shrink-0" /> {$t("pron.wrong", { heard: result.heard })}</span>
    {:else}
      <span class="inline-flex items-start gap-1.5 text-sm text-muted-foreground"><CircleAlert class="mt-0.5 size-4 shrink-0" /> {$t("pron.nothing")}</span>
    {/if}
  {/if}
{/snippet}

{#if !enabled}
  <!-- Đã tắt luyện phát âm -->
{:else if variant === "full"}
  {#if sttOff}
    <p class="text-center text-xs text-muted-foreground">
      {$t("pron.sttOff")}
      {#if sttFix?.url && sttFix.label}
        <a href={sttFix.url} target="_blank" rel="noopener" class="ml-1 font-medium text-brand-text hover:underline">{$t(sttFix.label)}</a>
      {/if}
    </p>
  {:else if hasKey}
    <div class="flex flex-wrap items-center justify-center gap-3">
      <Button
        variant={phase === "recording" ? "default" : "outline"}
        size="sm"
        class={cn("rounded-full", phase === "recording" && "animate-pulse")}
        disabled={phase === "analyzing"}
        onclick={(e: MouseEvent) => {
          e.stopPropagation(); // không lật thẻ
          toggle();
        }}
      >
        {#if phase === "recording"}<Square class="fill-current" /> {$t("pron.stop")}{:else}<Mic /> {$t("pron.try")}{/if}
      </Button>
      <span aria-live="polite">{@render status()}</span>
    </div>
  {:else}
    <p class="text-center text-xs text-muted-foreground">
      {$t("pron.needKey")}
      <button type="button" class="ml-1 font-medium text-brand-text hover:underline" onclick={openGuide}>{$t("pron.howTo")}</button>
    </p>
  {/if}
{:else if hasKey && !sttOff}
  <Popover.Root bind:open>
    <Popover.Trigger
      class={cn(buttonVariants({ variant: "ghost", size: "icon-xs" }), "size-7 text-muted-foreground hover:text-brand-text", phase === "recording" && "text-destructive")}
      aria-label={$t("pron.tryWord", { word })}
      title={$t("pron.tryWord", { word })}
      onclick={() => {
        if (phase === "idle") start();
      }}
    >
      <Mic />
    </Popover.Trigger>
    <Popover.Content class="w-64 gap-3 p-3" align="start">
      <div class="text-sm font-semibold">{word}</div>
      <div aria-live="polite">{@render status()}</div>
      <Button size="sm" variant={phase === "recording" ? "default" : "outline"} disabled={phase === "analyzing"} onclick={toggle} class="self-start">
        {#if phase === "recording"}<Square class="fill-current" /> {$t("pron.stop")}{:else}<Mic /> {result || error ? $t("pron.again") : $t("pron.try")}{/if}
      </Button>
    </Popover.Content>
  </Popover.Root>
{/if}
