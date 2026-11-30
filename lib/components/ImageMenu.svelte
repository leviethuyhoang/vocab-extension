<script lang="ts">
  // Ảnh nhỏ của một từ + menu (bấm vào): xem ảnh lớn, nguồn / giấy phép, "Ảnh khác", "Bỏ ảnh", "Tìm ảnh",
  // và tự đặt ảnh: "Tải ảnh lên", dán link ảnh, dán ảnh / link (Ctrl+V) khi menu đang mở,
  // hoặc kéo thả ảnh vào menu / vào ô ảnh nhỏ.
  // Ảnh do máy tự tìm (Wikipedia / Openverse) nên đôi khi sai nghĩa: menu này để sửa nhanh.
  import Check from "@lucide/svelte/icons/check";
  import ImageIcon from "@lucide/svelte/icons/image";
  import ImageOff from "@lucide/svelte/icons/image-off";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Search from "@lucide/svelte/icons/search";
  import Link from "@lucide/svelte/icons/link";
  import Upload from "@lucide/svelte/icons/upload";
  import X from "@lucide/svelte/icons/x";
  import * as Popover from "@/lib/components/ui/popover";
  import { buttonVariants } from "@/lib/components/ui/button";
  import IconButton from "./IconButton.svelte";
  import { Input } from "@/lib/components/ui/input";
  import WordPicture from "./WordPicture.svelte";
  import { t, type MessageKey } from "@/lib/i18n";
  import { firstImage, ImageFileError, prepareImage } from "@/lib/image-file";
  import { send } from "@/lib/messages";
  import type { Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let {
    w,
    size = "size-10",
    onerror,
    onsuccess,
  }: { w: Word; size?: string; onerror?: (message: string) => void; onsuccess?: (message: string) => void } = $props();

  const has = $derived(w.image?.status === "ok");
  const current = $derived(has ? (w.image?.current ?? w.image?.candidates?.[w.image.index ?? 0]) : undefined);
  const more = $derived((w.image?.total ?? w.image?.candidates?.length ?? 0) > 1);
  // Popup của extension tự đóng khi hộp chọn file của hệ điều hành mở ra → trong popup chỉ cho dán.
  const inPopup = typeof location !== "undefined" && location.protocol === "chrome-extension:" && location.pathname.endsWith("/popup.html");

  let open = $state(false);
  let armed = $state(false); // đã bấm lần đầu → tạo menu
  let busy = $state(false);
  let dragging = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);

  async function run(type: "IMAGE_NEXT" | "IMAGE_REMOVE" | "IMAGE_FIND") {
    busy = true;
    const res = await send({ type, id: w.id });
    busy = false;
    if (!res.ok) onerror?.(res.error || $t("common.unknownError"));
  }

  const ERR: Record<ImageFileError["code"], MessageKey> = {
    notImage: "image.errNotImage",
    tooBig: "image.errTooBig",
    unreadable: "image.errUnreadable",
  };

  async function useFile(file: File | null) {
    if (!file) return onerror?.($t("image.errNotImage"));
    busy = true;
    try {
      const dataUrl = await prepareImage(file);
      const res = await send({ type: "IMAGE_SET", id: w.id, dataUrl });
      if (!res.ok) onerror?.(res.error || $t("common.unknownError"));
      else onsuccess?.($t("image.uploaded", { word: w.word }));
    } catch (e) {
      onerror?.(e instanceof ImageFileError ? $t(ERR[e.code]) : $t("image.errUnreadable"));
    } finally {
      busy = false;
    }
  }

  // Ảnh từ link. Trang chứa ảnh chặn tải (CORS) thì xin quyền riêng trang đó rồi thử lại.
  // chrome.permissions chỉ có ở trang của extension; popup thì hộp xin quyền làm popup đóng → chỉ trang sổ.
  let link = $state("");
  const canAskPermission = !inPopup && typeof chrome !== "undefined" && !!chrome.permissions?.request;
  async function useLink(url: string) {
    if (!url.trim()) return;
    busy = true;
    try {
      let res = await send<{ ok: boolean; error?: string; code?: string; origin?: string }>({ type: "IMAGE_URL", id: w.id, url });
      if (!res.ok && res.code === "needPermission" && res.origin) {
        if (!canAskPermission) return onerror?.(`${res.error}. ${$t("image.linkInPage")}`);
        const granted = await chrome.permissions.request({ origins: [res.origin] }).catch(() => false);
        if (!granted) return onerror?.($t("image.permissionDenied"));
        res = await send({ type: "IMAGE_URL", id: w.id, url });
      }
      if (!res.ok) onerror?.(res.error || $t("common.unknownError"));
      else {
        link = "";
        onsuccess?.($t("image.uploaded", { word: w.word }));
      }
    } finally {
      busy = false;
    }
  }

  // Esc chỉ đóng menu ảnh (bắt trước, để bảng nổi / hộp thoại bên ngoài không đóng theo).
  $effect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      open = false;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // Dán ảnh hoặc link ảnh (Ctrl+V / ⌘V) khi menu đang mở (trừ khi đang gõ trong ô link).
  $effect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.composedPath().some((el) => el instanceof HTMLInputElement)) return;
      const file = firstImage(e.clipboardData?.items);
      const text = e.clipboardData?.getData("text/plain")?.trim() || "";
      if (file) {
        e.preventDefault();
        useFile(file);
      } else if (/^https?:\/\/\S+$/i.test(text)) {
        e.preventDefault();
        useLink(text);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  // Kéo thả: dùng chung cho ô ảnh nhỏ và khung trong menu.
  const drop = {
    ondragover: (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      dragging = true;
    },
    ondragleave: () => (dragging = false),
    ondrop: (e: DragEvent) => {
      e.preventDefault();
      dragging = false;
      useFile(firstImage(e.dataTransfer?.files));
    },
  };
</script>

{#snippet thumb()}
  <!-- Biểu tượng nằm dưới, ảnh (khi tải xong) phủ lên: không bao giờ thấy ô trống -->
  <span class="relative grid size-full place-items-center">
    {#if busy}<LoaderCircle class="size-4 animate-spin" />{:else}<ImageIcon class="size-4 opacity-60" />{/if}
    {#if has && !busy}<WordPicture {w} class="absolute inset-0 size-full rounded-none" />{/if}
  </span>
{/snippet}

<!-- Menu (Popover) chỉ được tạo ở lần bấm đầu tiên: bảng sổ có hàng trăm ô ảnh, không cần tạo sẵn. -->
{#if armed}
<Popover.Root bind:open>
  <Popover.Trigger
    class={cn(
      "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground transition hover:border-primary hover:text-brand-text",
      dragging && "border-primary ring-2 ring-primary/40",
      size
    )}
    aria-label={has ? $t("image.open", { word: w.word }) : $t("image.add", { word: w.word })}
    title={has ? $t("image.open", { word: w.word }) : $t("image.add", { word: w.word })}
    onclick={(e: MouseEvent) => e.stopPropagation()}
    {...drop}
  >
    {@render thumb()}
  </Popover.Trigger>
  <Popover.Content class="w-72 gap-3 p-3" align="start">
    <!-- Tiêu đề: từ đang sửa ảnh + nút đóng (hoặc Esc) -->
    <div class="-mt-1 -mr-1.5 -mb-1 flex items-center gap-2">
      <span class="min-w-0 flex-1 truncate text-sm font-semibold">{w.word}</span>
      <IconButton label={$t("common.closeEsc")} size="icon-xs" variant="ghost" class="text-muted-foreground" onclick={() => (open = false)}><X /></IconButton>
    </div>
    <div
      class={cn("flex flex-col gap-2 rounded-md transition", dragging && "bg-brand-soft outline-2 outline-primary outline-dashed")}
      role="group"
      aria-label={$t("image.dropHere")}
      {...drop}
    >
      {#if has}
        <WordPicture {w} class="max-h-56 w-full object-contain" />
        {#if current?.source === "upload"}
          <span class="text-xs text-muted-foreground">{$t("image.yours")}</span>
        {:else if current}
          <a href={current.page} target="_blank" rel="noopener" class="truncate text-xs text-muted-foreground hover:text-brand-text hover:underline" title={current.credit}>
            {$t("image.credit", { credit: current.credit })}
          </a>
        {/if}
      {:else}
        <p class="text-sm text-muted-foreground">
          {w.image?.status === "none" ? $t("image.noneFound") : w.image?.status === "removed" ? $t("image.removed") : $t("image.pending")}
        </p>
      {/if}
      <p class="text-xs text-muted-foreground">{inPopup ? $t("image.popupHint") : $t("image.dropHint")}</p>
    </div>

    <form
      class="flex gap-1.5"
      onsubmit={(e) => {
        e.preventDefault();
        useLink(link);
      }}
    >
      <div class="relative flex-1">
        <Link class="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input bind:value={link} type="url" placeholder={$t("image.linkPlaceholder")} aria-label={$t("image.link")} class="h-8 pl-7 text-xs" />
      </div>
      <!-- Chỉ có icon; chữ hiện ở tooltip (TooltipHost đọc data-tip). Nút submit nên không dùng IconButton. -->
      <button
        type="submit"
        class={buttonVariants({ variant: "outline", size: "icon-sm" })}
        disabled={busy || !link.trim()}
        aria-label={$t("image.useLink")}
        data-tip={$t("image.useLink")}
      >
        <Check />
      </button>
    </form>

    <div class="flex flex-wrap gap-1.5">
      {#if !inPopup}
        <input
          bind:this={fileInput}
          type="file"
          accept="image/*"
          class="hidden"
          onchange={(e) => {
            const input = e.currentTarget as HTMLInputElement;
            useFile(firstImage(input.files));
            input.value = ""; // chọn lại cùng file vẫn chạy
          }}
        />
        <IconButton label={$t("image.upload")} variant="default" disabled={busy} onclick={() => fileInput?.click()}>
          <Upload />
        </IconButton>
      {/if}
      {#if has}
        <IconButton label={$t("image.next")} variant="outline" disabled={busy} onclick={() => run(more ? "IMAGE_NEXT" : "IMAGE_FIND")}>
          {#if busy}<LoaderCircle class="animate-spin" />{:else}<RefreshCw />{/if}
        </IconButton>
        <IconButton label={$t("image.remove")} variant="outline" class="text-muted-foreground hover:text-destructive" disabled={busy} onclick={() => run("IMAGE_REMOVE")}>
          <ImageOff />
        </IconButton>
      {:else}
        <IconButton label={$t("image.find")} variant="outline" disabled={busy} onclick={() => run("IMAGE_FIND")}>
          {#if busy}<LoaderCircle class="animate-spin" />{:else}<Search />{/if}
        </IconButton>
      {/if}
    </div>
  </Popover.Content>
</Popover.Root>
{:else}
  <button
    type="button"
    class={cn(
      "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground transition hover:border-primary hover:text-brand-text",
      dragging && "border-primary ring-2 ring-primary/40",
      size
    )}
    aria-label={has ? $t("image.open", { word: w.word }) : $t("image.add", { word: w.word })}
    title={has ? $t("image.open", { word: w.word }) : $t("image.add", { word: w.word })}
    onclick={(e: MouseEvent) => {
      e.stopPropagation();
      armed = true;
      open = true;
    }}
    {...drop}
  >
    {@render thumb()}
  </button>
{/if}
