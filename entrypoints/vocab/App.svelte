<script lang="ts">
  // Trang sổ từ vựng đầy đủ: thống kê, thêm từ, lọc (tìm / ngày / nghĩa / tag), bảng có khung cuộn,
  // thao tác hàng loạt, cài đặt, xuất/nhập, xoá có xác nhận + hoàn tác.
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Database from "@lucide/svelte/icons/database";
  import Copy from "@lucide/svelte/icons/copy";
  import Download from "@lucide/svelte/icons/download";
  import FileSpreadsheet from "@lucide/svelte/icons/file-spreadsheet";
  import Eraser from "@lucide/svelte/icons/eraser";
  import ImageIcon from "@lucide/svelte/icons/image";
  import Languages from "@lucide/svelte/icons/languages";
  import Layers from "@lucide/svelte/icons/layers";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Save from "@lucide/svelte/icons/save";
  import Settings from "@lucide/svelte/icons/settings";
  import Square from "@lucide/svelte/icons/square";
  import Tag from "@lucide/svelte/icons/tag";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Upload from "@lucide/svelte/icons/upload";
  import Volume2 from "@lucide/svelte/icons/volume-2";
  import X from "@lucide/svelte/icons/x";
  import { onMount, untrack } from "svelte";
  import { useVirtualizer } from "@shadcn-svelte/primitives/svelte-virtual";
  import { SvelteSet } from "svelte/reactivity";
  import { toast } from "svelte-sonner";
  import { Button, buttonVariants } from "@/lib/components/ui/button";
  import * as Popover from "@/lib/components/ui/popover";
  import * as Card from "@/lib/components/ui/card";
  import { Checkbox } from "@/lib/components/ui/checkbox";
  import * as Dialog from "@/lib/components/ui/dialog";
  import { Input } from "@/lib/components/ui/input";
  import DateRangeInput from "@/lib/components/DateRangeInput.svelte";
  import * as Table from "@/lib/components/ui/table";
  import { Toaster } from "@/lib/components/ui/sonner";
  import * as Tooltip from "@/lib/components/ui/tooltip";
  import AddWordForm from "@/lib/components/AddWordForm.svelte";
  import ChoiceSelect from "@/lib/components/ChoiceSelect.svelte";
  import IconButton from "@/lib/components/IconButton.svelte";
  import ConfirmHost from "@/lib/components/ConfirmHost.svelte";
  import AppHeader from "@/lib/components/AppHeader.svelte";
  import TagChip from "@/lib/components/TagChip.svelte";
  import WordRow from "@/lib/components/vocab/WordRow.svelte";
  import { askConfirm } from "@/lib/confirm.svelte";
  import { send, speak } from "@/lib/messages";
  import { dayStart, srsIsDue } from "@/lib/srs";
  import { accent, settings, words } from "@/lib/stores";
  import { translateTarget } from "@/lib/translate-langs";
  import type { Word } from "@/lib/types";
  import {
    DATE_OPTIONS,
    dateLabel,
    MEANING_OPTIONS,
    SORT_OPTIONS,
    VocabFilters,
    type DatePreset,
    type MeaningFilter,
    type SortKey,
  } from "@/lib/vocab/filters.svelte";

  import { fmt, locale, LOCALES, t, type MessageKey } from "@/lib/i18n";
  import { needsMeaning } from "@/lib/lang";
  import { csvToWords, looksMisencoded } from "@/lib/csv";
  import { allTags, csvTemplate, exportCsv, hasTag, IMPORT_LIMITS, MAX_IMPORT_BYTES, phoneticOf, sanitizeTags, tagName } from "@/lib/words";
  import { cn } from "@/lib/utils";

  const loaded = words.loaded; // chờ đọc xong dữ liệu mới vẽ, tránh hiện sổ trống rồi mới nhảy
  const f = new VocabFilters();
  const selected = new SvelteSet<string>();
  const tagListId = "vocab-tag-options";

  // Mở từ popup với ?tag=… thì lọc sẵn theo tag.
  const params = new URLSearchParams(location.search);
  if (params.get("tag")) f.tags.add(params.get("tag")!.toLowerCase());

  let dataOpen = $state(false); // menu "Dữ liệu" trên header

  // Tìm kiếm: chờ ngừng gõ 150ms mới lọc (gõ nhanh "resilient" chỉ lọc 1 lần).
  let searchText = $state(f.q);
  let searchTimer: ReturnType<typeof setTimeout>;
  function onSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => (f.q = searchText), 150);
  }

  // ---------- Danh sách sau khi lọc ----------
  const list = $derived(f.apply($words));
  const tags = $derived(allTags($words));
  const untagged = $derived($words.filter((w) => !(w.tags || []).length).length);
  const due = $derived($words.filter((w) => w.meaning && srsIsDue(w)).length);

  // ---------- Virtual scroll (useVirtualizer của shadcn-svelte, bọc TanStack Virtual) ----------
  // Chỉ vẽ các dòng đang nằm trong khung cuộn (+ vài dòng đệm), dù danh sách có hàng chục nghìn từ.
  // Chiều cao từng dòng được đo thật (WordRow gọi measureElement); dòng chưa đo tạm tính 92px.
  let scrollBox = $state<HTMLDivElement | null>(null);
  let headEl = $state<HTMLElement | null>(null);
  let headH = $state(41); // chiều cao dòng tiêu đề (dính trên cùng, nằm trước các dòng dữ liệu)
  $effect(() => {
    if (!headEl) return;
    const ro = new ResizeObserver(() => (headH = headEl!.offsetHeight));
    ro.observe(headEl);
    return () => ro.disconnect();
  });
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLTableRowElement>({
    get count() {
      return list.length;
    },
    getScrollElement: () => scrollBox,
    estimateSize: () => 92,
    getItemKey: (i) => list[i]?.id ?? i,
    get paddingStart() {
      return headH;
    },
    overscan: 6,
  });
  const vItems = $derived(virtualizer.getVirtualItems());
  // Hai dòng trống giữ chỗ phía trên / dưới các dòng đang vẽ, để thanh cuộn đúng với cả danh sách.
  const padTop = $derived(vItems.length ? vItems[0]!.start - headH : 0);
  const padBottom = $derived(vItems.length ? virtualizer.getTotalSize() - vItems[vItems.length - 1]!.end : 0);
  const measureRow = (el: HTMLTableRowElement) => virtualizer.measureElement(el);

  // Đổi điều kiện lọc → cuộn khung bảng về đầu (kết quả liên quan nhất ở trên cùng).
  // Đợi danh sách mới vẽ xong rồi mới cuộn, để virtual scroll không giữ lại vị trí cũ.
  $effect(() => {
    void [f.q, f.meaning, f.sort, f.tags.size, f.tagMode, f.noTag, f.date, f.from, f.to, [...f.tags].join()];
    untrack(() => {
      const box = scrollBox;
      if (!box) return;
      box.scrollTop = 0;
      requestAnimationFrame(() => {
        virtualizer.scrollToOffset(0);
        box.scrollTop = 0;
      });
    });
  });

  // Bỏ tag đang lọc / từ đang chọn nếu không còn tồn tại (bị đổi tên, xoá ở tab khác…).
  $effect(() => {
    const keys = new Set(tags.map((t) => t.tag.toLowerCase()));
    for (const k of f.tags) if (!keys.has(k)) f.tags.delete(k);
    const ids = new Set($words.map((w) => w.id));
    for (const id of selected) if (!ids.has(id)) selected.delete(id);
  });

  // ---------- Thống kê ----------
  const stats = $derived({
    total: $words.length,
    today: $words.filter((w) => w.createdAt >= dayStart()).length,
    week: $words.filter((w) => w.createdAt >= weekStart()).length,
    noMeaning: $words.filter((w) => !w.meaning).length,
  });
  function weekStart() {
    const d = new Date(dayStart());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6).getTime();
  }

  // ---------- Thông báo + hoàn tác ----------
  const showError = (text: string) => toast.error(text);
  /** Tham số số đếm: n (chọn số ít/nhiều) + count (đã định dạng theo ngôn ngữ). */
  const num = (n: number) => ({ n, count: $fmt.num(n) });

  async function deleteWithUndo(list: Word[], { all = false } = {}) {
    const snapshot = list.slice();
    const res = all ? await send({ type: "DELETE_ALL" }) : await send({ type: "DELETE_MANY", ids: list.map((w) => w.id) });
    if (!res.ok) return showError($t("vocab.toast.deleteFailed"));
    list.forEach((w) => selected.delete(w.id));
    toast(all ? $t("vocab.toast.deletedAll", num(snapshot.length)) : snapshot.length === 1 ? $t("vocab.toast.deletedOne", { word: snapshot[0]!.word }) : $t("vocab.toast.deletedMany", num(snapshot.length)), {
      duration: 10000,
      action: {
        label: $t("vocab.undo"),
        onClick: async () => {
          const back = await send<{ ok: boolean; added?: number }>({ type: "RESTORE_WORDS", words: snapshot });
          back.ok ? toast.success($t("vocab.toast.restored", num(back.added ?? 0))) : showError($t("vocab.toast.restoreFailed"));
        },
      },
    });
  }

  async function confirmDelete(list: Word[]) {
    if (!list.length) return;
    const n = num(list.length);
    const ok = await askConfirm({
      title: list.length === 1 ? $t("vocab.confirm.deleteOneTitle", { word: list[0]!.word }) : $t("vocab.confirm.deleteManyTitle", n),
      confirmText: list.length === 1 ? $t("vocab.deleteThisWord") : $t("vocab.confirm.deleteMany", n),
      words: list,
    });
    if (ok) deleteWithUndo(list);
  }

  async function deleteAll() {
    if (!$words.length) return toast($t("vocab.toast.nothingToDelete"));
    const ok = await askConfirm({
      title: $t("vocab.confirm.deleteAllTitle"),
      description: $t("vocab.confirm.deleteAllDesc", num($words.length)),
      confirmText: $t("vocab.deleteAll"),
      words: $words,
    });
    if (ok) deleteWithUndo($words, { all: true });
  }

  // ---------- Tag ----------
  let renameOpen = $state(false);
  let renameFrom = $state("");
  let renameTo = $state("");

  async function doRename(e: SubmitEvent) {
    e.preventDefault();
    renameOpen = false;
    if (!renameTo.trim() || renameTo.trim() === renameFrom) return;
    const res = await send<{ ok: boolean; error?: string; tag?: string; changed?: number }>({ type: "TAG_RENAME", from: renameFrom, to: renameTo });
    if (!res.ok || !res.tag) return showError(res.error || $t("vocab.toast.renameFailed"));
    f.tags.delete(renameFrom.toLowerCase());
    f.tags.add(res.tag.toLowerCase());
    toast.success($t("vocab.toast.renamed", { from: renameFrom, to: res.tag, n: res.changed ?? 0 }));
  }

  async function removeTagEverywhere(tag: string, count: number) {
    const ok = await askConfirm({
      title: $t("vocab.confirm.removeTagTitle", { tag }),
      description: $t("vocab.confirm.removeTagDesc", num(count)),
      confirmText: $t("vocab.removeTag"),
    });
    if (!ok) return;
    const ids = $words.filter((w) => hasTag(w, tag)).map((w) => w.id);
    const res = await send({ type: "TAG_DELETE", tag });
    if (!res.ok) return showError($t("vocab.toast.removeTagFailed"));
    f.tags.delete(tag.toLowerCase());
    toast($t("vocab.toast.tagRemoved", { tag }), { action: { label: $t("vocab.undo"), onClick: () => send({ type: "TAGS_BULK", ids, add: [tag] }) } });
  }

  // ---------- Thao tác hàng loạt ----------
  const selectedWords = $derived(list.filter((w) => selected.has(w.id)));
  const allSelected = $derived(list.length > 0 && list.every((w) => selected.has(w.id)));
  const someSelected = $derived(!allSelected && list.some((w) => selected.has(w.id)));

  let bulkTagMode = $state<"add" | "remove" | null>(null);
  let bulkTagText = $state("");

  async function applyBulkTag(e: SubmitEvent) {
    e.preventDefault();
    const names = sanitizeTags(bulkTagText);
    const mode = bulkTagMode;
    if (!names.length || !mode) return;
    const chosen = selectedWords;
    // Ghi nhớ từ nào thật sự thay đổi để "Hoàn tác" không đụng tới từ khác.
    const plan = names
      .map((t) => ({ tag: t, ids: chosen.filter((w) => (mode === "add" ? !hasTag(w, t) : hasTag(w, t))).map((w) => w.id) }))
      .filter((p) => p.ids.length);
    const res = await send({ type: "TAGS_BULK", ids: chosen.map((w) => w.id), [mode]: names });
    if (!res.ok) return showError($t("vocab.toast.tagUpdateFailed"));
    bulkTagMode = null;
    bulkTagText = "";
    const label = names.map((t) => `#${t}`).join(", ");
    if (!plan.length) return toast($t(mode === "add" ? "vocab.toast.alreadyTagged" : "vocab.toast.notTagged", { tags: label }));
    const n = new Set(plan.flatMap((p) => p.ids)).size;
    toast.success($t(mode === "add" ? "vocab.toast.tagsAdded" : "vocab.toast.tagsRemoved", { tags: label, n }), {
      action: {
        label: $t("vocab.undo"),
        onClick: async () => {
          for (const p of plan) await send({ type: "TAGS_BULK", ids: p.ids, [mode === "add" ? "remove" : "add"]: [p.tag] });
        },
      },
    });
  }

  // ---------- Thao tác lần lượt trên các dòng đang chọn: "Dịch nghĩa", "Tìm ảnh" ----------
  // Trang tự gửi từng từ cho background, có tiến độ và nút Dừng (bấm lại vào nút đang chạy).
  // Lỗi của riêng một từ (có `code`: không ra nghĩa / không thấy ảnh) thì làm tiếp từ khác;
  // lỗi chung (hết lượt, mất mạng, sai key, Openverse giới hạn lượt) thì dừng ngay và báo đúng lỗi.
  type Job = "translate" | "image" | "importImages";
  let job = $state<{ kind: Job; done: number; total: number } | null>(null);
  const translating = $derived(job?.kind === "translate");
  let stopRequested = false;

  /** `items`: id của từ, hoặc { id, …dữ liệu gửi kèm } (vd. link ảnh khi nhập file). `onProgress`: gọi sau mỗi từ. */
  async function runJob(kind: Job, items: (string | { id: string })[], type: string, concurrency: number, onProgress?: () => void) {
    const queue = items.map((x) => (typeof x === "string" ? { id: x } : x));
    job = { kind, done: 0, total: queue.length };
    stopRequested = false;
    let ok = 0;
    let missed = 0;
    let fatal = "";
    const worker = async () => {
      while (queue.length && !stopRequested && !fatal) {
        const item = queue.shift()!;
        const res = await send<{ ok: boolean; code?: string; error?: string }>({ ...item, type });
        if (res.ok) ok++;
        else if (res.code) missed++;
        else fatal = res.error || $t("common.unknownError");
        if (job) job.done++;
        onProgress?.();
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    job = null;
    return { ok, missed, fatal, stopped: stopRequested };
  }

  function report(r: { ok: number; missed: number; fatal: string; stopped: boolean }, okKey: MessageKey, missKey: MessageKey) {
    const parts = [];
    if (r.ok) parts.push($t(okKey, { n: r.ok }));
    if (r.missed) parts.push($t(missKey, { n: r.missed }));
    if (r.stopped) parts.push($t("vocab.toast.translateStopped"));
    if (r.fatal) parts.push(r.fatal);
    (r.fatal && !r.ok ? toast.error : toast.success)(parts.join(". "));
  }

  /** Dịch các từ chưa có nghĩa trong số đang chọn (2 từ cùng lúc). Chọn lại từ từng "không ra nghĩa" thì vẫn dịch. */
  async function translateMany(ids: string[]) {
    const target = translateTarget($settings);
    const only = new Set(ids);
    const todo = $words.filter((w) => only.has(w.id) && needsMeaning({ ...w, noMeaningAt: undefined }, target)).map((w) => w.id);
    if (!todo.length) return toast.success($t("vocab.toast.nothingToTranslate"));
    report(await runJob("translate", todo, "TRANSLATE", 2), "vocab.toast.translated", "vocab.toast.translateMissed");
  }

  /** Tìm ảnh cho các từ đang chọn chưa có ảnh (lần lượt từng từ, để không bị Openverse / Wikipedia giới hạn lượt). */
  async function findImagesMany(ids: string[]) {
    const only = new Set(ids);
    const todo = $words.filter((w) => only.has(w.id) && w.image?.status !== "ok").map((w) => w.id);
    if (!todo.length) return toast.success($t("vocab.toast.imagesNone"));
    report(await runJob("image", todo, "IMAGE_FIND", 1), "vocab.toast.imagesFound", "vocab.toast.imagesMissed");
  }
  /**
   * Tải ảnh từ link trong file đã nhập (cột "Ảnh" của CSV). Hàng đợi nằm ở background (IndexedDB) nên đóng trang giữa chừng
   * thì lần mở trang sổ sau tự tải tiếp (`resumed`). Tiến độ + nút Dừng nằm trong thông báo; Dừng = bỏ hết hàng đợi.
   * Chỉ một tab sổ tải tại một thời điểm (Web Locks); tab đang tải tự lấy cả ảnh của file nhập thêm sau đó.
   */
  let importingImages = false;
  async function importImages(resumed = false) {
    if (importingImages) return; // vòng lặp bên dưới sẽ tự lấy ảnh mới thêm vào hàng đợi
    await navigator.locks.request("vocab-image-import", { ifAvailable: true }, async (lock) => {
      if (!lock) return; // tab sổ khác đang tải
      importingImages = true;
      try {
        await importImageQueue(resumed);
      } finally {
        importingImages = false;
      }
    });
  }
  async function importImageQueue(resumed: boolean) {
    const tried = new Set<string>();
    const sum = { ok: 0, missed: 0, stopped: false, done: 0, total: 0 };
    let toastId: string | number | undefined;
    const stop = { label: $t("vocab.translateStop"), onClick: () => (stopRequested = true) };
    const progress = (done: number, total: number) => {
      const text = $t(resumed ? "vocab.importImageResume" : "vocab.importImageProgress", { done: $fmt.num(done), total: $fmt.num(total) });
      toastId = toast.loading(text, { id: toastId, duration: Infinity, action: stop });
    };
    for (;;) {
      const res = await send<{ ok: boolean; items?: { id: string; url: string }[] }>({ type: "IMAGE_PENDING" });
      const items = (res.items ?? []).filter((x) => !tried.has(x.id));
      if (!items.length) break;
      if (job) {
        // Đang dịch / tìm ảnh: để nguyên hàng đợi, lần mở trang sau tải tiếp.
        toast.error($t("vocab.toast.imagesBusy"), { id: toastId });
        return;
      }
      items.forEach((x) => tried.add(x.id));
      sum.total += items.length;
      progress(sum.done, sum.total);
      const r = await runJob("importImages", items, "IMAGE_IMPORT", 2, () => job && progress(sum.done + job.done, sum.total));
      sum.done += items.length;
      sum.ok += r.ok;
      sum.missed += r.missed;
      if (r.stopped) {
        sum.stopped = true;
        await send({ type: "IMAGE_PENDING_CLEAR" });
      }
      if (r.stopped || r.fatal) break;
    }
    if (toastId === undefined) return; // hàng đợi trống
    const parts = [$t("vocab.toast.imagesFound", { n: sum.ok })];
    if (sum.missed) parts.push($t("vocab.toast.importImagesFailed", { n: sum.missed }));
    if (sum.stopped) parts.push($t("vocab.toast.translateStopped"));
    (sum.ok ? toast.success : toast.error)(parts.join(". "), { id: toastId, duration: 6000, action: undefined });
  }

  let speakingAll = $state(false);
  async function speakSelected() {
    if (speakingAll) return (speakingAll = false);
    speakingAll = true;
    for (const w of selectedWords.slice(0, 100)) {
      if (!speakingAll) break;
      await speak(w.word, w.id);
      await new Promise((r) => setTimeout(r, 1800));
    }
    speakingAll = false;
  }

  async function copySelected() {
    const lines = selectedWords.map((w) => {
      const ipa = phoneticOf(w, $accent);
      return `${w.word}${ipa ? ` ${ipa}` : ""}${w.meaning ? ` — ${w.meaning}` : ""}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success($t("vocab.toast.copied", { n: lines.length }));
    } catch {
      showError($t("vocab.toast.copyFailed"));
    }
  }

  async function reviewSelected() {
    await chrome.storage.local.set({ reviewSelection: [...selected] });
    chrome.tabs.create({ url: chrome.runtime.getURL("review.html?source=selection") });
  }

  // ---------- Nhập CSV (file "Xuất / Sao lưu" của sổ, file mẫu, hoặc bảng tự làm trong Excel / Google Sheets) ----------
  // Vẫn nhận file .json sao lưu từ bản cũ của extension.
  let fileInput = $state<HTMLInputElement | null>(null);
  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return showError($t("vocab.toast.fileTooBig", { max: "20 MB" }));
    try {
      const text = await file.text();
      const isJson = /\.json$/i.test(file.name);
      // Lưu sai mã hoá thì cả tên cột lẫn chữ có dấu đều hỏng: không nhập, để khỏi làm bẩn sổ.
      if (!isJson && looksMisencoded(text)) return showError($t("vocab.toast.misencoded"));
      const items = isJson ? JSON.parse(text) : csvToWords(text);
      if (!Array.isArray(items) || !items.length) return showError($t("vocab.toast.invalidFile"));
      type Skipped = { duplicate: number; invalid: number; clipped: number; overLimit: number };
      const res = await send<{ ok: boolean; added?: number; images?: number; skipped?: Skipped; error?: string }>({
        type: "IMPORT",
        words: items.slice(0, IMPORT_LIMITS.rows),
      });
      if (!res.ok) return showError(res.error || $t("vocab.toast.importFailed"));
      const sk = res.skipped;
      const notes = [
        sk?.duplicate && $t("vocab.toast.skipDuplicate", { n: $fmt.num(sk.duplicate) }),
        sk?.invalid && $t("vocab.toast.skipInvalid", { n: $fmt.num(sk.invalid) }),
        sk?.clipped && $t("vocab.toast.skipClipped", { n: $fmt.num(sk.clipped), max: $fmt.num(IMPORT_LIMITS.meaning) }),
        Math.max(0, items.length - IMPORT_LIMITS.rows) && $t("vocab.toast.skipOverLimit", { n: $fmt.num(items.length - IMPORT_LIMITS.rows), max: $fmt.num(IMPORT_LIMITS.rows) }),
      ].filter(Boolean);
      const msg = $t("vocab.toast.imported", num(res.added ?? 0));
      (res.added ? toast.success : toast.info)(msg, notes.length ? { description: notes.join(" · "), duration: 8000 } : undefined);
      if (res.images) importImages();
    } catch {
      showError($t("vocab.toast.invalidFile"));
    }
  }

  onMount(() => {
    send({ type: "ENRICH_MISSING" }); // bổ sung phiên âm cho từ cũ
    // Dọn ảnh của các từ đã xoá, rồi tải tiếp ảnh từ file nhập còn dở (lần trước đóng trang giữa chừng).
    send({ type: "IMAGE_CLEANUP" }).then(() => importImages(true));
    // Mở từ popup (vocab.html#mic) để cấp quyền micro một lần cho extension: popup không tự hỏi quyền được.
    if (location.hash === "#mic") {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          stream.getTracks().forEach((tr) => tr.stop());
          toast.success($t("dictate.granted"));
        })
        .catch(() => showError($t("pron.micDenied")));
      history.replaceState(null, "", location.pathname + location.search);
    }
    // Phím "/" để nhảy tới ô tìm kiếm.
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (e.key === "/" && !["INPUT", "SELECT", "TEXTAREA"].includes(tag)) {
        e.preventDefault();
        document.getElementById("search")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const setDate = (d: DatePreset) => (f.date = d);
  const clearBtn = "absolute right-8 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-primary hover:text-primary-foreground active:scale-90";
</script>

<Toaster position="bottom-center" richColors closeButton />
<ConfirmHost />
<datalist id={tagListId}>{#each tags as { tag } (tag)}<option value={tag}></option>{/each}</datalist>

{#snippet jobButton(kind: Job, icon: typeof Settings, label: string, progressKey: MessageKey, start: () => void)}
  {@const Icon = icon}
  <!-- Đang chạy: hiện tiến độ, bấm để dừng. Việc khác đang chạy: tạm khoá. -->
  <Button
    variant="outline"
    size="sm"
    disabled={!!job && job.kind !== kind}
    onclick={() => (job?.kind === kind ? (stopRequested = true) : start())}
    aria-live="polite"
  >
    {#if job?.kind === kind}
      <LoaderCircle class="animate-spin" /> {$t(progressKey, { done: $fmt.num(job.done), total: $fmt.num(job.total) })}
      <span class="ml-1 rounded bg-muted px-1.5 text-xs text-foreground">{$t("vocab.translateStop")}</span>
    {:else}<Icon /> {label}{/if}
  </Button>
{/snippet}

{#snippet dataItem(label: string, icon: typeof Settings, onclick: () => void, danger = false, disabled = false)}
  {@const Icon = icon}
  <button
    type="button"
    class={cn(
      "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition hover:bg-muted disabled:pointer-events-none disabled:opacity-50",
      danger && "text-destructive"
    )}
    {disabled}
    onclick={() => {
      dataOpen = false;
      onclick();
    }}
  >
    <Icon class="size-4" /> {label}
  </button>
{/snippet}

{#if $loaded}
<AppHeader current="words" sampleWord={() => list[0] || $words[0]} />
<input bind:this={fileInput} type="file" accept=".csv,text/csv,.json,application/json" class="hidden" onchange={importFile} />

<main class="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 pb-28 sm:px-6">
  <!-- Tiêu đề trang + menu Dữ liệu (xuất / sao lưu / nhập / xoá tất cả) -->
  <div class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-2xl font-bold">{$t("vocab.navWords")}</h1>
      <p class="text-sm text-muted-foreground">{$t("vocab.subtitle")}</p>
    </div>
    <!-- Dữ liệu: xuất / sao lưu / nhập / xoá tất cả -->
    <Popover.Root bind:open={dataOpen}>
      <Popover.Trigger class={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")} aria-label={$t("vocab.data")} title={$t("vocab.data")}>
        <Database class="size-4" /> {$t("vocab.data")} <ChevronDown class="size-3.5 opacity-60" />
      </Popover.Trigger>
      <Popover.Content align="end" class="w-56 gap-0 p-1">
        {@render dataItem($t("vocab.exportCsv"), Download, () => exportCsv(list))}
        {@render dataItem($t("vocab.backupCsv"), Save, () => exportCsv($words))}
        <div class="my-1 h-px bg-border"></div>
        {@render dataItem($t("vocab.importCsv"), Upload, () => fileInput?.click())}
        {@render dataItem($t("vocab.csvTemplate"), FileSpreadsheet, csvTemplate)}
        <div class="my-1 h-px bg-border"></div>
        {@render dataItem($t("vocab.deleteAll"), Trash2, deleteAll, true, !$words.length)}
      </Popover.Content>
    </Popover.Root>
  </div>

  <!-- Thống kê (bấm để lọc nhanh) -->
  <section class="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label={$t("vocab.stats")}>
    {#snippet stat(value: number, label: string, onclick?: () => void)}
      <svelte:element
        this={onclick ? "button" : "div"}
        type={onclick ? "button" : undefined}
        class={cn(
          "rounded-xl border bg-card p-4 text-left shadow-xs",
          onclick && "transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md active:translate-y-0 active:shadow-xs"
        )}
        title={onclick ? $t("vocab.stats.filter", { label: label.toLowerCase() }) : undefined}
        {onclick}
        role={onclick ? undefined : "group"}
      >
        <div class="text-3xl font-bold">{$fmt.num(value)}</div>
        <div class="flex items-center gap-1 text-sm text-muted-foreground">{label}{#if onclick}<ChevronRight class="size-3.5" />{/if}</div>
      </svelte:element>
    {/snippet}
    {@render stat(stats.total, $t("vocab.stats.total"))}
    {@render stat(stats.today, $t("vocab.stats.today"), () => setDate("today"))}
    {@render stat(stats.week, $t("vocab.stats.week"), () => setDate("7d"))}
    {@render stat(stats.noMeaning, $t("vocab.stats.noMeaning"), () => (f.meaning = "noMeaning"))}
  </section>

  <!-- Thêm từ (overflow-visible: danh sách gợi ý tag của ô tag tràn ra ngoài khung) -->
  <Card.Root class="overflow-visible py-3">
    <Card.Content class="px-4">
      <AddWordForm onresult={(text, ok) => (ok ? toast.success(text) : showError(text))} />
    </Card.Content>
  </Card.Root>

  <Card.Root class="gap-3 py-4">
    <Card.Content class="flex flex-col gap-3 px-4">
      <!-- Bộ lọc: tìm kiếm → (Sắp xếp · Nghĩa · Ngày lưu) → tag -->
      <div class="relative">
        <Input
          id="search"
          type="search"
          bind:value={searchText}
          oninput={onSearch}
          placeholder={$t("vocab.searchPlaceholder")}
          class={cn("pr-9 [&::-webkit-search-cancel-button]:hidden", f.q && "border-primary ring-1 ring-primary")}
        />
        {#if searchText}
          <Tooltip.Root>
            <Tooltip.Trigger type="button" class={cn(clearBtn, "right-2")} aria-label={$t("vocab.clearSearch")} onclick={() => { searchText = ""; f.q = ""; document.getElementById("search")?.focus(); }}>
              <X class="size-3.5" />
            </Tooltip.Trigger>
            <Tooltip.Content>{$t("vocab.clearSearch")}</Tooltip.Content>
          </Tooltip.Root>
        {/if}
      </div>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
        {@render selectField($t("vocab.filter.sort"), "sort", f.sort !== "newest", () => (f.sort = "newest"), $t("vocab.filter.sortReset"))}
        {@render selectField($t("vocab.filter.meaning"), "meaning", f.meaning !== "all", () => (f.meaning = "all"), $t("vocab.filter.meaningReset"))}
        {@render selectField($t("vocab.filter.date"), "date", f.date !== "all", () => { f.date = "all"; f.from = ""; f.to = ""; }, $t("vocab.filter.dateReset"))}
        {#if f.date === "custom"}
          <DateRangeInput
            bind:from={f.from}
            bind:to={f.to}
            locale={LOCALES[$locale].bcp47}
            fromLabel={$t("vocab.filter.fromDate")}
            toLabel={$t("vocab.filter.toDate")}
            calendarLabel={$t("vocab.filter.pickDates")}
            clearLabel={$t("vocab.filter.clearDates")}
          />
        {/if}
      </div>

      <!-- Tag -->
      {#if tags.length}
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="mr-1 text-xs font-semibold text-muted-foreground">{$t("vocab.tags.label")}</span>
          <button
            type="button"
            class={cn("rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium hover:bg-accent active:scale-95", !f.tags.size && !f.noTag && "ring-2 ring-foreground")}
            onclick={() => { f.tags.clear(); f.noTag = false; }}>{$t("vocab.tags.all")}</button
          >
          {#each tags as { tag, count } (tag)}
            <TagChip {tag} {count} active={f.tags.has(tag.toLowerCase())} onclick={() => f.toggleTag(tag)} title={$t("vocab.tags.filterHint")} />
          {/each}
          {#if untagged}
            <button
              type="button"
              class={cn("rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium hover:bg-accent active:scale-95", f.noTag && "ring-2 ring-foreground")}
              onclick={() => { const on = !f.noTag; f.tags.clear(); f.noTag = on; }}
              >{$t("vocab.tags.untagged")} <span class="opacity-60">{$fmt.num(untagged)}</span></button
            >
          {/if}
          {#if f.tags.size >= 2}
            <div class="ml-1 inline-flex overflow-hidden rounded-full border text-xs">
              {#each [["any", $t("vocab.tags.any"), $t("vocab.tags.anyHint")], ["all", $t("vocab.tags.every"), $t("vocab.tags.everyHint")]] as [value, label, title] (value)}
                <button
                  type="button"
                  {title}
                  class={cn("px-2.5 py-0.5", f.tagMode === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
                  onclick={() => (f.tagMode = value as "any" | "all")}>{label}</button
                >
              {/each}
            </div>
          {/if}
          {#if f.tags.size === 1}
            {@const key = [...f.tags][0]!}
            {@const current = tags.find((t) => t.tag.toLowerCase() === key)}
            {#if current}
              <Button variant="outline" size="xs" class="ml-1" onclick={() => { renameFrom = current.tag; renameTo = current.tag; renameOpen = true; }}><Pencil /> {$t("vocab.tags.rename")}</Button>
              <Button variant="outline" size="xs" class="text-destructive" onclick={() => removeTagEverywhere(current.tag, current.count)}><Trash2 /> {$t("vocab.tags.delete")}</Button>
            {/if}
          {/if}
        </div>
      {/if}

      <!-- Thanh kết quả: số từ, chip bộ lọc đang bật (× để bỏ riêng), thao tác nhanh -->
      <div class="flex min-h-8 flex-wrap items-center gap-2 border-t pt-3 text-sm text-muted-foreground">
        <b class="text-foreground">{f.active ? $t("vocab.result.filtered", { n: $words.length, count: $fmt.num(list.length), total: $fmt.num($words.length) }) : $t("vocab.result.total", num($words.length))}</b>
        {#if f.active}
          <span>{$t("vocab.result.filtering")}</span>
          {#if f.q.trim()}{@render filterChip($t("vocab.chip.search", { q: f.q.trim() }), () => { searchText = ""; f.q = ""; })}{/if}
          {#if f.range}{@render filterChip($t("vocab.chip.saved", { when: dateLabel($t, (ms) => $fmt.date(ms), f.date, f.from, f.to) }), () => { f.date = "all"; f.from = ""; f.to = ""; })}{/if}
          {#if f.meaning !== "all"}{@render filterChip($t(f.meaning === "noMeaning" ? "vocab.meaning.noMeaning" : "vocab.meaning.hasMeaning"), () => (f.meaning = "all"))}{/if}
          {#if f.noTag}{@render filterChip($t("vocab.tags.untagged"), () => (f.noTag = false))}{/if}
          {#each [...f.tags] as key, i (key)}
            {#if i > 0}<span class="text-xs italic">{$t(f.tagMode === "all" ? "vocab.result.and" : "vocab.result.or")}</span>{/if}
            <TagChip tag={tagName($words, key)} removeLabel={$t("vocab.chip.removeTag", { tag: tagName($words, key) })} onremove={() => f.tags.delete(key)} />
          {/each}
        {/if}
        <span class="flex-1"></span>
        {#if f.active}
          <Button size="sm" class="font-semibold shadow-sm" onclick={() => { f.clearAll(); searchText = ""; }}><X /> {$t("vocab.clearFilters")}</Button>
        {/if}
      </div>

      <!-- Bảng: khung cuộn riêng, dòng tiêu đề dính trên cùng -->
      <div bind:this={scrollBox} class="scroll-area max-h-[calc(100vh-150px)] min-h-60 overflow-x-auto rounded-lg border" tabindex="-1">
        <!-- Khung cuộn bên ngoài (scrollBox) lo cuộn ngang + dọc; khung của Table để overflow-visible
             để dòng tiêu đề sticky dính đúng khi cuộn. -->
        <Table.Root class="min-w-[760px]" containerClass="overflow-visible">
          <Table.Header bind:ref={headEl} class="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
            <Table.Row class="hover:bg-transparent">
              <Table.Head class="w-9">
                <Checkbox
                  checked={allSelected}
                  indeterminate={someSelected}
                  aria-label={$t("vocab.table.selectAll")}
                  onCheckedChange={(v) => list.forEach((w) => (v ? selected.add(w.id) : selected.delete(w.id)))}
                />
              </Table.Head>
              <Table.Head>{$t("vocab.table.word")}</Table.Head>
              <Table.Head>{$t("vocab.table.meaning")}</Table.Head>
              <Table.Head>{$t("vocab.table.context")}</Table.Head>
              <Table.Head>{$t("vocab.table.source")}</Table.Head>
              <Table.Head>{$t("vocab.table.date")}</Table.Head>
              <Table.Head></Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#if padTop > 0}<tr aria-hidden="true"><td colspan="7" class="p-0" style="height:{padTop}px"></td></tr>{/if}
            {#each vItems as vi (vi.key)}
              {@const w = list[vi.index]}
              {#if w}
              <WordRow
                {w}
                index={vi.index}
                measure={measureRow}
                query={f.q}
                {tagListId}
                selected={selected.has(w.id)}
                onselect={(on) => (on ? selected.add(w.id) : selected.delete(w.id))}
                ontag={(tag) => { f.noTag = false; f.tags.add(tag.toLowerCase()); }}
                ondelete={() => confirmDelete([w])}
                onerror={showError}
              />
              {/if}
            {/each}
            {#if padBottom > 0}<tr aria-hidden="true"><td colspan="7" class="p-0" style="height:{padBottom}px"></td></tr>{/if}
          </Table.Body>
        </Table.Root>
        {#if !list.length}
          <p class="py-10 text-center text-sm text-muted-foreground">
            {$words.length ? $t("vocab.table.noMatch") : $t("vocab.table.empty")}
          </p>
        {/if}
      </div>
    </Card.Content>
  </Card.Root>
</main>
{/if}

<!-- Thanh thao tác hàng loạt (nổi ở đáy khi đang chọn từ) -->
{#if selected.size}
  <div class="fixed bottom-6 left-1/2 z-20 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-2 rounded-xl border bg-popover p-2 shadow-xl">
    <div class="flex flex-wrap items-center justify-center gap-1.5">
      <b class="mx-2 text-sm">{$t("vocab.bulk.selected", num(selected.size))}</b>
      <Button variant="outline" size="sm" onclick={() => (bulkTagMode = "add")}><Tag /> {$t("vocab.bulk.addTag")}</Button>
      <Button variant="outline" size="sm" onclick={() => (bulkTagMode = "remove")}><Eraser /> {$t("vocab.removeTag")}</Button>
      {@render jobButton("translate", Languages, $t("vocab.bulk.translate"), "vocab.translateProgress", () => translateMany([...selected]))}
      {@render jobButton("image", ImageIcon, $t("vocab.bulk.findImages"), "vocab.imageProgress", () => findImagesMany([...selected]))}
      <Button variant="outline" size="sm" onclick={reviewSelected}><Layers /> {$t("common.review")}</Button>
      <Button variant="outline" size="sm" onclick={speakSelected}>{#if speakingAll}<Square /> {$t("vocab.bulk.stopSpeaking")}{:else}<Volume2 /> {$t("vocab.bulk.speakAll")}{/if}</Button>
      <Button variant="outline" size="sm" onclick={copySelected}><Copy /> {$t("vocab.bulk.copy")}</Button>
      <Button variant="outline" size="sm" onclick={() => exportCsv(selectedWords)}><Download /> CSV</Button>
      <Button variant="outline" size="sm" class="text-destructive hover:text-destructive" onclick={() => confirmDelete(selectedWords)}><Trash2 /> {$t("vocab.bulk.delete")}</Button>
      <IconButton label={$t("vocab.bulk.deselectAll")} onclick={() => { selected.clear(); bulkTagMode = null; }}><X /></IconButton>
    </div>
    {#if bulkTagMode}
      <form class="flex items-center justify-center gap-2 border-t pt-2" onsubmit={applyBulkTag}>
        <b class="text-sm">{$t(bulkTagMode === "add" ? "vocab.bulk.addTagLabel" : "vocab.bulk.removeTagLabel")}</b>
        <Input bind:value={bulkTagText} list={tagListId} placeholder={$t(bulkTagMode === "add" ? "vocab.tagsPlaceholder" : "vocab.bulk.removePlaceholder")} class="h-8 w-52" autofocus />
        <Button type="submit" size="sm">{$t("vocab.bulk.apply")}</Button>
        <Button type="button" variant="ghost" size="sm" onclick={() => (bulkTagMode = null)}>{$t("common.cancel")}</Button>
      </form>
    {/if}
  </div>
{/if}

<!-- Đổi tên tag -->
<Dialog.Root bind:open={renameOpen}>
  <Dialog.Content class="sm:max-w-sm">
    <Dialog.Header>
      <Dialog.Title>{$t("vocab.rename.title", { tag: renameFrom })}</Dialog.Title>
      <Dialog.Description>{$t("vocab.rename.desc")}</Dialog.Description>
    </Dialog.Header>
    <form class="flex flex-col gap-3" onsubmit={doRename}>
      <Input bind:value={renameTo} list={tagListId} autofocus />
      <Dialog.Footer>
        <Button type="button" variant="outline" onclick={() => (renameOpen = false)}>{$t("common.cancel")}</Button>
        <Button type="submit">{$t("vocab.tags.rename")}</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

{#snippet filterChip(label: string, onremove: () => void)}
  <span class="inline-flex items-center gap-0.5 rounded-full border border-primary/40 bg-brand-soft py-0.5 pr-0.5 pl-2.5 text-xs font-medium text-foreground">
    {label}
    <button type="button" class="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-primary/20 hover:text-foreground active:scale-90" aria-label={$t("vocab.chip.remove", { label })} title={$t("vocab.chip.remove", { label })} onclick={onremove}>
      <X class="size-3" />
    </button>
  </span>
{/snippet}

{#snippet selectField(label: string, which: "sort" | "date" | "meaning", isActive: boolean, onclear: () => void, clearTitle: string)}
  <!-- Ô chọn shadcn có nút × riêng (lib/components/ChoiceSelect.svelte) -->
  <div class="flex items-center gap-2">
    <label for="filter-{which}" class="text-xs font-semibold whitespace-nowrap text-muted-foreground">{label}</label>
    {#if which === "sort"}
      <ChoiceSelect id="filter-{which}" value={f.sort} options={SORT_OPTIONS.map((o) => ({ value: o.value, label: $t(o.labelKey) }))} onchange={(v) => (f.sort = v as SortKey)} active={isActive} {onclear} clearLabel={clearTitle} />
    {:else if which === "date"}
      <ChoiceSelect
        id="filter-{which}"
        value={f.date}
        options={DATE_OPTIONS.map((o) => ({
          value: o.value,
          label: $t(o.labelKey),
          hint: o.value !== "all" && o.value !== "custom" ? $fmt.num(VocabFilters.countFor($words, o.value)) : undefined,
        }))}
        onchange={(v) => (f.date = v as DatePreset)}
        active={isActive}
        {onclear}
        clearLabel={clearTitle}
        class="min-w-44"
      />
    {:else}
      <ChoiceSelect id="filter-{which}" value={f.meaning} options={MEANING_OPTIONS.map((o) => ({ value: o.value, label: $t(o.labelKey) }))} onchange={(v) => (f.meaning = v as MeaningFilter)} active={isActive} {onclear} clearLabel={clearTitle} class="min-w-36" />
    {/if}
  </div>
{/snippet}
