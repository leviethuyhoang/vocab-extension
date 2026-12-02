<script lang="ts">
  // Nút micro nằm trong ô nhập: bấm rồi nói, chữ nghe được điền vào ô (form thêm từ: ô "Từ mới" và "Nghĩa").
  //   - Có Google API key và đã bật Speech-to-Text API: ghi âm rồi gửi Google (chính xác, theo đúng ngôn ngữ của ô).
  //   - Không có: dùng nhận diện giọng nói có sẵn của Chrome (Web Speech API), miễn phí, hiện chữ ngay khi đang nói.
  // Trên trang sổ: gọi micro trực tiếp. Trên bảng nổi ở trang web: chạy qua offscreen document của extension
  // để dùng chung quyền micro đã cấp 1 lần ở vocab.html#mic (không hỏi quyền dưới tên trang web đang xem).
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Mic from "@lucide/svelte/icons/mic";
  import Square from "@lucide/svelte/icons/square";
  import { onDestroy } from "svelte";
  import { t } from "@/lib/i18n";
  import { openPage, send } from "@/lib/messages";
  import { MicError, openMic, recordClip } from "@/lib/mic";
  import { googleApis, settings } from "@/lib/stores";
  import { cn } from "@/lib/utils";

  let {
    lang,
    label,
    onresult,
    oninterim,
    onerror,
    class: className = "",
  }: {
    /** Mã ngôn ngữ nhận diện, vd. "en-US", "vi-VN" (xem sttLang trong lib/speech-lang.ts). */
    lang: string;
    label: string;
    onresult: (text: string) => void;
    /** Chữ tạm thời khi đang nói (chỉ có với nhận diện của Chrome). */
    oninterim?: (text: string) => void;
    onerror?: (text: string) => void;
    class?: string;
  } = $props();

  type SR = {
    lang: string;
    interimResults: boolean;
    maxAlternatives: number;
    start(): void;
    stop(): void;
    abort(): void;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
    onerror: ((e: { error: string }) => void) | null;
    onend: (() => void) | null;
  };
  const SpeechRec = (globalThis as unknown as { webkitSpeechRecognition?: new () => SR; SpeechRecognition?: new () => SR }).webkitSpeechRecognition ??
    (globalThis as unknown as { SpeechRecognition?: new () => SR }).SpeechRecognition;

  const inExtension = location.protocol === "chrome-extension:";
  const isPopup = inExtension && location.pathname.endsWith("/popup.html");
  // Cài đặt → Ghi âm & nhận diện giọng nói: auto (Google nếu dùng được, không thì Chrome) · google · chrome.
  const googleOk = $derived($googleApis.stt === "ok" || $googleApis.stt === "unknown");
  const useGoogle = $derived($settings.sttEngine === "chrome" ? false : googleOk || !SpeechRec);
  const available = $derived($settings.dictateOn !== false && (useGoogle ? googleOk : !!SpeechRec));

  let phase = $state<"idle" | "listening" | "working">("idle");
  let level = $state(0);
  let stopFn: (() => void) | null = null;
  let cleanupOffscreen: (() => void) | null = null;

  onDestroy(() => {
    stopFn?.();
    cleanupOffscreen?.();
  });

  function fail(e: unknown) {
    phase = "idle";
    level = 0;
    stopFn = null;
    cleanupOffscreen?.();
    const kind = e instanceof MicError ? e.kind : String((e as { error?: string })?.error || "");
    if (kind === "denied" || kind === "not-allowed" || kind === "service-not-allowed") {
      if (isPopup || !inExtension) {
        // Popup và bảng nổi (offscreen) không tự hiện hộp hỏi quyền: mở trang sổ để cấp quyền micro một lần.
        void openPage("vocab.html#mic");
        onerror?.($t("dictate.grantInTab"));
      } else onerror?.($t("pron.micDenied"));
    } else if (kind === "missing" || kind === "audio-capture") onerror?.($t("pron.micMissing"));
    else if (kind === "no-speech" || kind === "aborted") onerror?.($t("dictate.nothing"));
    else if (kind === "network") onerror?.($t("dictate.network"));
    else onerror?.(e instanceof Error ? e.message : (e as { message?: string })?.message || kind || $t("common.unknownError"));
  }

  async function startGoogle() {
    const stream = await openMic();
    phase = "listening";
    const { stop, done } = recordClip(stream, { silenceMs: $settings.sttSilence ?? 1300, onLevel: (l) => (level = l) });
    stopFn = stop;
    const clip = await done;
    stopFn = null;
    if (!clip.heardVoice) {
      phase = "idle";
      return onerror?.($t("dictate.nothing"));
    }
    phase = "working";
    const res = await send<{ ok: boolean; text?: string; error?: string }>({ type: "STT_DICTATE", audio: clip.audio, seconds: clip.seconds, lang });
    phase = "idle";
    if (!res.ok) return onerror?.(res.error || $t("common.unknownError"));
    if (res.text) onresult(res.text);
    else onerror?.($t("dictate.nothing"));
  }

  function startChrome() {
    const rec = new SpeechRec!();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let text = "";
    let failed = false;
    rec.onresult = (e) => {
      text = Array.from(e.results, (r) => r[0]?.transcript ?? "").join("").trim();
      oninterim?.(text);
    };
    rec.onerror = (e) => {
      failed = true;
      fail(e);
    };
    rec.onend = () => {
      stopFn = null;
      phase = "idle";
      if (failed) return;
      if (text) onresult(text);
      else onerror?.($t("dictate.nothing"));
    };
    stopFn = () => rec.stop();
    phase = "listening";
    rec.start();
  }

  async function startViaOffscreen() {
    const id = crypto.randomUUID();
    const onMsg = (msg: { type?: string; id?: string; event?: string; level?: number; text?: string; kind?: string; message?: string }) => {
      if (msg?.type !== "DICTATE_EVENT" || msg.id !== id) return;
      if (msg.event === "listening") phase = "listening";
      else if (msg.event === "level") level = Number(msg.level) || 0;
      else if (msg.event === "interim") oninterim?.(String(msg.text || ""));
      else if (msg.event === "working") (phase = "working"), (level = 0);
      else if (msg.event === "result") {
        cleanupOffscreen?.();
        stopFn = null;
        phase = "idle";
        level = 0;
        if (msg.text) onresult(msg.text);
        else onerror?.($t("dictate.nothing"));
      } else if (msg.event === "error") {
        fail({ error: msg.kind || "", message: msg.message || "" });
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    cleanupOffscreen = () => {
      chrome.runtime.onMessage.removeListener(onMsg);
      cleanupOffscreen = null;
    };
    stopFn = () => {
      void send({ type: "DICTATE_STOP", id });
    };
    phase = "listening";
    const res = await send<{ ok: boolean; error?: string }>({
      type: "DICTATE_START",
      id,
      mode: useGoogle ? "google" : "chrome",
      lang,
      silenceMs: $settings.sttSilence ?? 1300,
    });
    if (!res.ok) fail(new Error(res.error || $t("common.unknownError")));
  }

  async function toggle(e: MouseEvent) {
    e.preventDefault();
    if (phase === "listening") return stopFn?.();
    if (phase !== "idle") return;
    try {
      if (!inExtension) await startViaOffscreen();
      else if (useGoogle) await startGoogle();
      else startChrome();
    } catch (err) {
      fail(err);
    }
  }
</script>

{#if available}
  <button
    type="button"
    class={cn(
      "absolute top-1/2 right-1 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-brand-text focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
      phase === "listening" && "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive",
      className
    )}
    aria-label={phase === "listening" ? $t("dictate.stop") : label}
    title={phase === "listening" ? $t("dictate.stop") : label}
    aria-pressed={phase === "listening"}
    disabled={phase === "working"}
    onclick={toggle}
  >
    {#if phase === "working"}
      <LoaderCircle class="size-3.5 animate-spin" />
    {:else if phase === "listening"}
      <!-- Vòng sáng theo âm lượng để biết micro đang nghe -->
      <span class="absolute inset-0 rounded-md bg-destructive/20 transition-transform duration-75" style="transform: scale({1 + level * 0.5})" aria-hidden="true"></span>
      <Square class="relative size-3 fill-current" />
    {:else}
      <Mic class="size-3.5" />
    {/if}
  </button>
{/if}
