<script lang="ts">
  // Ôn tập flashcard với lịch ôn ngắt quãng (lib/srs.ts).
  // Màn chuẩn bị → lượt ôn (lật thẻ, tự chấm Quên/Khó/Nhớ/Dễ) → kết quả.
  // Phím tắt: Space/Enter lật · 1–4 chấm · S nghe lại · Esc dừng.
  import AppHeader from "@/lib/components/AppHeader.svelte";
  import PronounceCheck from "@/lib/components/PronounceCheck.svelte";
  import { loadImage } from "@/lib/images";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import BookOpen from "@lucide/svelte/icons/book-open";
  import Check from "@lucide/svelte/icons/check";
  import Layers from "@lucide/svelte/icons/layers";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import { onMount, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { toast } from "svelte-sonner";
  import { Button } from "@/lib/components/ui/button";
  import * as Card from "@/lib/components/ui/card";
  import { Label } from "@/lib/components/ui/label";
  import ChoiceSelect from "@/lib/components/ChoiceSelect.svelte";
  import { Progress } from "@/lib/components/ui/progress";
  import * as RadioGroup from "@/lib/components/ui/radio-group";
  import { Switch } from "@/lib/components/ui/switch";
  import { Toaster } from "@/lib/components/ui/sonner";
  import Highlight from "@/lib/components/Highlight.svelte";
  import SpeakButton from "@/lib/components/SpeakButton.svelte";
  import TagChip from "@/lib/components/TagChip.svelte";
  import { send, speak } from "@/lib/messages";
  import { SRS_RATINGS, srsIsDue, srsLabel } from "@/lib/srs";
  import { accent, words } from "@/lib/stores";
  import type { Rating, Word } from "@/lib/types";
  import { allTags, hasTag, phoneticOf, shuffle } from "@/lib/words";
  import { fmt, t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  const loaded = words.loaded; // chờ đọc xong dữ liệu mới vẽ
  type Source = "due" | "all" | "tags" | "selection";
  type Direction = "word" | "meaning" | "mixed";

  // ---------- Lựa chọn ở màn chuẩn bị (nhớ lại lần trước) ----------
  const PREFS_KEY = "vs-review-prefs";
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    } catch {
      return {};
    }
  })();
  let source = $state<Source>("due");
  const pickedTags = new SvelteSet<string>();
  let limit = $state<string>(["0", "10", "20", "30", "50"].includes(String(saved.limit)) ? String(saved.limit) : "20");
  let direction = $state<Direction>(["word", "meaning", "mixed"].includes(saved.direction) ? saved.direction : "word");
  let autoSpeak = $state<boolean>(typeof saved.autoSpeak === "boolean" ? saved.autoSpeak : true);
  let selectionIds = $state<string[]>([]);

  $effect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ limit: Number(limit), direction, autoSpeak }));
    } catch {
      // không lưu được thì lần sau dùng mặc định
    }
  });

  // Chỉ ôn được từ đã có nghĩa (thẻ cần mặt trước và mặt sau).
  const withMeaning = $derived($words.filter((w) => w.meaning));
  function sourceList(src: Source): Word[] {
    const list = withMeaning;
    switch (src) {
      case "due": // quá hạn lâu nhất lên trước, từ mới (chưa ôn) xếp sau
        return list.filter((w) => srsIsDue(w)).sort((a, b) => (a.review?.due ?? Infinity) - (b.review?.due ?? Infinity));
      case "tags":
        return pickedTags.size ? list.filter((w) => [...pickedTags].some((t) => hasTag(w, t))) : [];
      case "selection": {
        const ids = new Set(selectionIds);
        return list.filter((w) => ids.has(w.id));
      }
      default:
        return list;
    }
  }
  const available = $derived(sourceList(source).length);
  const startCount = $derived(Number(limit) ? Math.min(Number(limit), available) : available);

  // ---------- Lượt ôn ----------
  type Card = { id: string; dir: "word" | "meaning" };
  let screen = $state<"setup" | "session" | "done">("setup");
  let queue = $state<Card[]>([]);
  let total = $state(0);
  let done = $state(0);
  let flipped = $state(false);
  let noAnim = $state(false);
  const first = new Map<string, Rating>(); // lần chấm đầu tiên của mỗi thẻ (để thống kê)
  const repeats = new Map<string, number>(); // số lần thẻ "Quên" được đưa lại vào hàng
  let result = $state<{ total: number; forgot: Word[]; pct: number } | null>(null);

  const current = $derived(queue[0]);
  const w = $derived(current ? $words.find((x) => x.id === current.id) : undefined);

  // Ảnh của thẻ đang ôn (tải trước khi lật để mặt sau hiện ngay). Có ảnh thì thẻ đổi sang bố cục 2 phần.
  // Chỉ tải lại khi sang thẻ khác hoặc ảnh đổi (không phải mỗi lần dữ liệu từ cập nhật).
  let pic = $state<string | null>(null);
  const picKey = $derived(w?.image?.status === "ok" ? `${w.id}:${w.image.v ?? 0}` : "");
  $effect(() => {
    const key = picKey;
    pic = null;
    const word = untrack(() => w);
    if (!key || !word) return;
    let alive = true;
    loadImage(word).then((src) => alive && (pic = src));
    return () => {
      alive = false;
    };
  });

  function start(list: Word[]) {
    if (!list.length) return;
    queue = shuffle(list).map((x) => ({
      id: x.id,
      dir: direction === "mixed" ? (Math.random() < 0.5 ? "word" : "meaning") : direction,
    }));
    total = queue.length;
    done = 0;
    first.clear();
    repeats.clear();
    screen = "session";
    showCard();
  }

  function begin() {
    const list = sourceList(source);
    const picked = source === "due" ? list : shuffle(list); // "Cần ôn": giữ thứ tự quá hạn trước
    start(Number(limit) ? picked.slice(0, Number(limit)) : picked);
  }

  let cardEl = $state<HTMLDivElement | null>(null);
  function showCard() {
    // Thẻ mới hiện ngay ở mặt trước, không quay ngược.
    noAnim = true;
    flipped = false;
    requestAnimationFrame(() => (noAnim = false));
    const c = queue[0];
    if (!c) return finish();
    const word = $words.find((x) => x.id === c.id);
    if (!word) {
      queue = queue.slice(1); // từ bị xoá trong lúc đang ôn: bỏ qua
      total = Math.max(done, total - 1);
      return showCard();
    }
    cardEl?.focus({ preventScroll: true });
    if (c.dir === "word" && autoSpeak) speak(word.word, word.id);
  }

  function flip() {
    if (screen !== "session" || flipped || !w || !current) return;
    flipped = true;
    if (current.dir === "meaning" && autoSpeak) speak(w.word, w.id);
  }

  function rate(rating: Rating) {
    if (!flipped || !current) return;
    const card = current;
    const rest = queue.slice(1);
    if (!first.has(card.id)) first.set(card.id, rating);
    if (rating === "again" && (repeats.get(card.id) || 0) < 2) {
      // Quên: hỏi lại sau vài thẻ nữa trong chính lượt này (tối đa 2 lần).
      repeats.set(card.id, (repeats.get(card.id) || 0) + 1);
      const at = Math.min(3, rest.length);
      queue = [...rest.slice(0, at), card, ...rest.slice(at)];
    } else {
      queue = rest;
      done++;
    }
    showCard(); // đặt flipped = false ngay lập tức: tránh chấm đúp thẻ kế tiếp hoặc nháy trống
    send({ type: "REVIEW_RESULT", id: card.id, rating }).then((res) => {
      if (!res.ok) toast.error($t("review.saveFailed"));
    });
  }

  function finish() {
    const forgot = [...first].filter(([, r]) => r === "again").map(([id]) => $words.find((x) => x.id === id)).filter((x): x is Word => !!x);
    const n = first.size;
    result = { total: n, forgot, pct: n ? Math.round(((n - forgot.length) / n) * 100) : 0 };
    screen = "done";
  }

  const stop = () => (done ? finish() : (screen = "setup"));

  onMount(() => {
    // Mở từ sổ với ?source=selection: ôn đúng các từ vừa chọn; ?tag=…: lọc sẵn theo tag.
    const params = new URLSearchParams(location.search);
    chrome.storage.local.get("reviewSelection").then(({ reviewSelection }) => {
      if (params.get("source") === "selection" && Array.isArray(reviewSelection) && reviewSelection.length) {
        selectionIds = reviewSelection as string[];
        source = "selection";
      } else if (params.get("tag")) {
        source = "tags";
        pickedTags.add(params.get("tag")!.toLowerCase());
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (screen !== "session" || (e.target as Element)?.closest?.("input, select, textarea")) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        flip();
      } else if (flipped && ["1", "2", "3", "4"].includes(e.key)) {
        rate((Object.keys(SRS_RATINGS) as Rating[])[Number(e.key) - 1]!);
      } else if ((e.key === "s" || e.key === "S") && w) {
        speak(w.word, w.id);
      } else if (e.key === "Escape") {
        stop();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const RATE_COLORS: Record<Rating, string> = {
    again: "border-red-500/40 bg-red-500/10 hover:bg-red-500/20 [&_b]:text-red-600 dark:[&_b]:text-red-400",
    hard: "border-orange-500/40 bg-orange-500/10 hover:bg-orange-500/20 [&_b]:text-orange-600 dark:[&_b]:text-orange-400",
    good: "border-green-500/40 bg-green-500/10 hover:bg-green-500/20 [&_b]:text-green-700 dark:[&_b]:text-green-400",
    easy: "border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 [&_b]:text-blue-600 dark:[&_b]:text-blue-400",
  };
  const missing = $derived($words.length - withMeaning.length);
</script>

<Toaster position="bottom-center" richColors />

{#snippet option(value: Source, title: string, hint: string)}
  <Label
    for="src-{value}"
    class={cn(
      "flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal transition-colors hover:border-muted-foreground/40 hover:bg-muted/50 has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
      source === value && "border-primary bg-brand-soft hover:border-primary hover:bg-brand-soft"
    )}
  >
    <RadioGroup.Item {value} id="src-{value}" class="mt-0.5" />
    <span>
      <b>{title}</b> <span class="text-muted-foreground">({$fmt.num(sourceList(value).length)})</span>
      {#if hint}<small class="block text-xs text-muted-foreground">{hint}</small>{/if}
    </span>
  </Label>
{/snippet}


{#if $loaded}
<AppHeader current="review" sampleWord={() => (screen === "session" ? w : undefined) || $words[0]} />
<div class="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
  <div class="flex items-center gap-3">
    <Layers class="size-8 text-brand-text" />
    <div>
      <h1 class="text-2xl font-bold">{$t("review.title")}</h1>
      <p class="text-sm text-muted-foreground">{$t("review.subtitle")}</p>
    </div>
  </div>

  {#if screen === "setup"}
    <!-- 1. Chuẩn bị -->
    <Card.Root>
      <Card.Header><Card.Title>{$t("review.setupTitle")}</Card.Title></Card.Header>
      <Card.Content class="flex flex-col gap-5">
        <RadioGroup.Root bind:value={source} class="gap-2" aria-label={$t("review.sourceAria")}>
          {@render option("due", $t("review.sourceDue"), $t("review.sourceDueHint"))}
          {@render option("all", $t("review.sourceAll"), $t("review.sourceAllHint"))}
          {@render option("tags", $t("review.sourceTags"), $t("review.sourceTagsHint"))}
          {#if source === "tags"}
            <div class="ml-8 flex flex-wrap gap-1.5">
              {#each allTags(withMeaning) as { tag, count } (tag)}
                <TagChip {tag} {count} active={pickedTags.has(tag.toLowerCase())} onclick={() => (pickedTags.has(tag.toLowerCase()) ? pickedTags.delete(tag.toLowerCase()) : pickedTags.add(tag.toLowerCase()))} />
              {:else}
                <span class="text-xs text-muted-foreground">{$t("review.noTags")}</span>
              {/each}
            </div>
          {/if}
          {#if selectionIds.length}{@render option("selection", $t("review.sourceSelection"), "")}{/if}
        </RadioGroup.Root>

        <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div class="flex items-center gap-2">
            <label for="review-limit" class="text-xs font-semibold text-muted-foreground">{$t("review.limit")}</label>
            <ChoiceSelect
              id="review-limit"
              bind:value={limit}
              options={[
                ...[10, 20, 30, 50].map((n) => ({ value: String(n), label: $t("review.limitN", { n }) })),
                { value: "0", label: $t("review.limitAll") },
              ]}
            />
          </div>
          <div class="flex items-center gap-2">
            <label for="review-direction" class="text-xs font-semibold text-muted-foreground">{$t("review.direction")}</label>
            <ChoiceSelect
              id="review-direction"
              value={direction}
              onchange={(v) => (direction = v as Direction)}
              options={[
                { value: "word", label: $t("review.dirWord") },
                { value: "meaning", label: $t("review.dirMeaning") },
                { value: "mixed", label: $t("review.dirMixed") },
              ]}
            />
          </div>
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <Switch bind:checked={autoSpeak} /> {$t("review.autoSpeak")}
          </label>
        </div>

        {#if (source === "due" && !available && withMeaning.length) || missing}
          <p class="text-xs text-muted-foreground">
            {#if source === "due" && !available && withMeaning.length}{$t("review.allDueDone")}{/if}
            {#if missing}{$t("review.missingMeaning", { n: missing, count: $fmt.num(missing) })}{/if}
          </p>
        {/if}
        <Button size="lg" class="w-full text-base" disabled={!startCount} onclick={begin}>
          <Layers /> {startCount ? $t("review.start", { n: startCount, count: $fmt.num(startCount) }) : $t("review.nothingToReview")}
        </Button>
      </Card.Content>
    </Card.Root>
  {:else if screen === "session" && w && current}
    <!-- 2. Đang ôn -->
    <div class="flex items-center gap-3">
      <Button variant="outline" size="sm" onclick={stop}><ArrowLeft /> {$t("review.stop")}</Button>
      <Progress value={total ? (done / total) * 100 : 0} class="flex-1" />
      <span class="w-16 text-right text-sm text-muted-foreground tabular-nums">{$fmt.num(done)} / {$fmt.num(total)}</span>
    </div>

    <div class="[perspective:1400px]">
      <div
        bind:this={cardEl}
        class={cn(
          "group/card relative h-[340px] cursor-pointer rounded-2xl outline-none [transform-style:preserve-3d] focus-visible:ring-3 focus-visible:ring-ring/50",
          !flipped && "[&>div]:transition-shadow hover:[&>div:first-child]:shadow-xl hover:[&>div:first-child]:border-primary/40",
          !noAnim && "transition-transform duration-500",
          flipped && "[transform:rotateY(180deg)]"
        )}
        role="button"
        tabindex="0"
        aria-label={flipped ? $t("review.cardBack") : $t("review.cardFront")}
        onclick={flip}
        onkeydown={() => {}}
      >
        <!--
          Có ảnh: thẻ chia 2 phần — ảnh phủ kín bên trái (trên màn hình hẹp: dải ảnh phía trên),
          chữ căn trái bên phải. Không ảnh: chữ căn giữa như cũ.
          Mặt trước chỉ hiện ảnh khi hỏi TỪ (ảnh là gợi ý, không lộ chữ); hỏi NGHĨA thì ảnh để mặt sau.
        -->
        {#snippet face(back: boolean, children: import("svelte").Snippet, withPic: boolean)}
          <div
            class={cn(
              "absolute inset-0 overflow-hidden rounded-2xl border bg-card shadow-lg [backface-visibility:hidden]",
              back && "[transform:rotateY(180deg)]",
              withPic ? "grid grid-rows-[7.5rem_minmax(0,1fr)] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:grid-rows-1" : "flex"
            )}
          >
            {#if withPic}
              <div class="relative bg-muted">
                <img src={pic} alt={w!.word} draggable="false" class="absolute inset-0 size-full object-cover" />
                <!-- viền mờ nối ảnh với phần chữ -->
                <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 to-transparent sm:bg-gradient-to-r sm:from-transparent sm:to-black/10"></div>
              </div>
            {/if}
            <div
              class={cn(
                "scroll-area flex min-h-0 flex-1 flex-col justify-center gap-3 p-7",
                withPic ? "items-center text-center sm:items-start sm:p-8 sm:text-left" : "items-center text-center"
              )}
            >
              {@render children()}
            </div>
          </div>
        {/snippet}
        {#snippet wordBlock(big: boolean, start: boolean)}
          <div class={cn("flex max-w-full flex-col", start ? "items-center sm:items-start" : "items-center")}>
            <div class="flex max-w-full items-center gap-1">
              <!-- Từ rất dài thì ngắt dòng giữa từ, không đẩy thẻ rộng ra -->
              <span class={cn("min-w-0 leading-tight font-bold [overflow-wrap:anywhere]", big ? "text-4xl" : "text-xl")}>{w!.word}</span>
              <SpeakButton word={w!.word} id={w!.id} class="shrink-0" />
            </div>
            {#if phoneticOf(w!, $accent)}<div class="max-w-full text-muted-foreground [overflow-wrap:anywhere]">{phoneticOf(w!, $accent)}</div>{/if}
          </div>
        {/snippet}
        {#snippet front()}
          <div class="text-xs tracking-widest text-muted-foreground uppercase">
            {current!.dir === "word" ? $t("review.askMeaning") : $t("review.askWord")}
          </div>
          {#if current!.dir === "word"}
            {@render wordBlock(true, false)}
          {:else}
            {@render meaningLine("text-2xl font-semibold")}
            {#if w!.context}<p class="max-w-xl text-sm text-muted-foreground italic [overflow-wrap:anywhere]"><Highlight text={w!.context} word={w!.word} mask /></p>{/if}
          {/if}
        {/snippet}
        {#snippet meaningLine(cls: string, start = false)}
          <div class={cn("flex max-w-full items-center justify-center gap-1", start && "sm:justify-start")}>
            <span class={cn("min-w-0 [overflow-wrap:anywhere]", cls)}>{w!.meaning}</span>
            {#if w!.meaning}<SpeakButton word={w!.meaning} lang="target" label={$t("speak.meaningLabel", { text: w!.meaning })} class="shrink-0" />{/if}
          </div>
        {/snippet}
        {#snippet back()}
          {#if current!.dir === "word"}
            {@render meaningLine("text-2xl font-semibold", !!pic)}
            {@render wordBlock(false, !!pic)}
          {:else}
            {@render wordBlock(true, !!pic)}
            {@render meaningLine("text-lg text-muted-foreground", !!pic)}
          {/if}
          {#if w!.context}
            <p class={cn("max-w-xl text-sm text-muted-foreground italic [overflow-wrap:anywhere]", pic && "line-clamp-4")} title={w!.context}>
              <Highlight text={w!.context} word={w!.word} />
            </p>
          {/if}
          {#if w!.tags?.length}<div class={cn("flex flex-wrap gap-1", pic ? "justify-center sm:justify-start" : "justify-center")}>{#each w!.tags as tag (tag)}<TagChip {tag} />{/each}</div>{/if}
        {/snippet}
        {@render face(false, front, !!pic && current!.dir !== "word")}
        {@render face(true, back, !!pic)}
      </div>
    </div>

    <!-- Luyện phát âm (Google Speech-to-Text): đọc to từ của thẻ này rồi xem chấm điểm -->
    {#if !w.lang || w.lang === "en"}{#key w.id}<PronounceCheck word={w.word} />{/key}{/if}

    {#if !flipped}
      <p class="text-center text-sm text-muted-foreground">{$t("review.flipHintBefore")} <kbd class="kbd">Space</kbd> {$t("review.flipHintAfter")}</p>
    {:else}
      <!-- Tự chấm: màu theo ý nghĩa, ghi sẵn khi nào hỏi lại -->
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {#each Object.entries(SRS_RATINGS) as [rating, { labelKey, key }] (rating)}
          <button
            type="button"
            class={cn(
              "flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2.5 transition hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 active:scale-[0.97]",
              RATE_COLORS[rating as Rating]
            )}
            title={$t("review.shortcut", { key })}
            onclick={() => rate(rating as Rating)}
          >
            <b>{$t(labelKey)}</b>
            <span class="text-xs text-muted-foreground">{srsLabel(w.review, rating as Rating, $t)}</span>
            <kbd class="kbd mt-0.5">{key}</kbd>
          </button>
        {/each}
      </div>
    {/if}
  {:else if screen === "done" && result}
    <!-- 3. Kết quả -->
    <Card.Root class="text-center">
      <Card.Content class="flex flex-col items-center gap-5">
        <div class="inline-flex size-14 items-center justify-center rounded-full bg-success/15 text-success"><Check class="size-8" /></div>
        <h2 class="text-xl font-bold">{result.pct >= 80 ? $t("review.doneGreat") : result.pct >= 50 ? $t("review.doneGood") : $t("review.doneKeepGoing")}</h2>
        <div class="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
          {#each [[$fmt.num(result.total), $t("review.statReviewed"), ""], [$fmt.num(result.total - result.forgot.length), $t("review.statRemembered"), "text-success"], [$fmt.num(result.forgot.length), $t("review.statForgot"), result.forgot.length ? "text-destructive" : ""], [`${$fmt.num(result.pct)}%`, $t("review.statRate"), ""]] as [num, label, cls] (label)}
            <div class="flex flex-col rounded-xl border p-3">
              <b class={cn("text-2xl", cls)}>{num}</b>
              <span class="text-xs text-muted-foreground">{label}</span>
            </div>
          {/each}
        </div>
        {#if result.forgot.length}
          <div class="w-full text-left">
            <h3 class="mb-2 text-sm font-semibold">{$t("review.forgotTitle")}</h3>
            <ul class="scroll-area max-h-48 list-disc rounded-lg border bg-muted/50 py-2 pr-3 pl-7 text-sm">
              {#each result.forgot as fw (fw.id)}<li><b>{fw.word}</b> — {fw.meaning}</li>{/each}
            </ul>
          </div>
        {/if}
        <div class="flex flex-wrap justify-center gap-2">
          {#if result.forgot.length}
            <Button onclick={() => start(result!.forgot)}><RefreshCw /> {$t("review.retryForgot", { n: result.forgot.length, count: $fmt.num(result.forgot.length) })}</Button>
          {/if}
          <Button variant="outline" onclick={() => (screen = "setup")}><Layers /> {$t("review.newSession")}</Button>
          <Button variant="outline" href="vocab.html"><BookOpen /> {$t("review.backToNotebook")}</Button>
        </div>
      </Card.Content>
    </Card.Root>
  {/if}
</div>
{/if}
