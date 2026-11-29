<script lang="ts">
  // Hộp thoại Cài đặt (mở từ nút "Cài đặt" trên header ở mọi trang của extension).
  // Tiêu đề đứng yên, chỉ phần nội dung cuộn (thanh cuộn nằm trong hộp, không đè lên góc bo).
  import Settings from "@lucide/svelte/icons/settings";
  import * as Dialog from "@/lib/components/ui/dialog";
  import SettingsPanel from "./SettingsPanel.svelte";
  import { t } from "@/lib/i18n";
  import { words } from "@/lib/stores";
  import type { Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let { open = $bindable(false), sampleWord }: { open?: boolean; sampleWord?: () => Word | undefined } = $props();

  let status = $state({ text: "", error: false });
  $effect(() => {
    if (!open) status = { text: "", error: false };
  });
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="flex max-h-[calc(100vh-48px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
    <Dialog.Header class="border-b px-6 pt-6 pb-4">
      <Dialog.Title class="flex items-center gap-2"><Settings class="size-5" /> {$t("settings.title")}</Dialog.Title>
      <Dialog.Description>{$t("settings.subtitle")}</Dialog.Description>
    </Dialog.Header>
    <div class="scroll-area min-h-0 px-6 pb-4">
      <SettingsPanel variant="page" sampleWord={() => sampleWord?.() || $words[0]} onstatus={(text, error = false) => (status = { text, error })} />
      {#if status.text}
        <p class={cn("text-sm", status.error ? "text-destructive" : "text-muted-foreground")} role="status">{status.text}</p>
      {/if}
    </div>
  </Dialog.Content>
</Dialog.Root>
