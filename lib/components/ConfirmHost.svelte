<script lang="ts">
  // Hộp xác nhận xoá (đặt một lần trong mỗi trang; mở bằng askConfirm() trong lib/confirm.svelte.ts).
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import Save from "@lucide/svelte/icons/save";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { toast } from "svelte-sonner";
  import * as AlertDialog from "@/lib/components/ui/alert-dialog";
  import { buttonVariants } from "@/lib/components/ui/button";
  import { closeConfirm, confirmState } from "@/lib/confirm.svelte";
  import { exportJson } from "@/lib/words";
  import { fmt, t } from "@/lib/i18n";
  import { cn } from "@/lib/utils";

  const MAX_PREVIEW = 6;
  const req = $derived(confirmState.request);
  const list = $derived(req?.words ?? []);
  // Câu cảnh báo có phần "{seconds}" in đậm: tách chuỗi quanh chỗ đó.
  const undoParts = $derived($t("confirm.undoWindow").split("{seconds}"));
</script>

<AlertDialog.Root
  open={confirmState.open}
  onOpenChange={(open) => {
    if (!open) closeConfirm(false); // Esc / bấm ra ngoài = huỷ
  }}
>
  <AlertDialog.Content class="sm:max-w-md">
    <AlertDialog.Header>
      <div class="mb-1 inline-flex size-10 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
        <TriangleAlert class="size-5" />
      </div>
      <AlertDialog.Title>{req?.title}</AlertDialog.Title>
      <AlertDialog.Description>
        {#if req?.description}
          {req.description}
        {:else}
          {$t("confirm.defaultDesc")}
        {/if}
      </AlertDialog.Description>
    </AlertDialog.Header>

    {#if !req?.description && list.length}
      <ul class="scroll-area max-h-44 list-disc rounded-lg border bg-muted/50 py-2 pr-3 pl-7 text-sm">
        {#each list.slice(0, MAX_PREVIEW) as w (w.id)}
          <li><b>{w.word}</b>{w.meaning ? ` — ${w.meaning}` : ""}</li>
        {/each}
        {#if list.length > MAX_PREVIEW}
          <li class="-ml-4 list-none text-muted-foreground">{$t("confirm.more", { n: list.length - MAX_PREVIEW, count: $fmt.num(list.length - MAX_PREVIEW) })}</li>
        {/if}
      </ul>
    {/if}
    <p class="text-xs text-muted-foreground">
      {undoParts[0]}<b>{$t("confirm.undoSeconds")}</b>{undoParts[1] ?? ""}
    </p>

    <AlertDialog.Footer class="sm:justify-between">
      {#if list.length}
        <button
          type="button"
          class={buttonVariants({ variant: "outline" })}
          onclick={() => {
            exportJson(list);
            toast.success($t("confirm.backupDone"));
          }}
        >
          <Save /> {$t("confirm.backupFirst")}
        </button>
      {:else}<span></span>{/if}
      <div class="flex gap-2">
        <!-- Nút Huỷ được focus sẵn: lỡ nhấn Enter cũng không xoá nhầm. -->
        <AlertDialog.Cancel onclick={() => closeConfirm(false)}>{$t("common.cancel")}</AlertDialog.Cancel>
        <AlertDialog.Action
          class={cn(buttonVariants(), "bg-destructive text-white hover:bg-destructive/90")}
          onclick={() => closeConfirm(true)}
        >
          <Trash2 /> {req?.confirmText}
        </AlertDialog.Action>
      </div>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
