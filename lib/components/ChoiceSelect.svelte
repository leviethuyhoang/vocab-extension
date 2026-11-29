<script lang="ts">
  // Ô chọn dùng chung, xây trên Select của shadcn-svelte (danh sách thả xuống tự vẽ, theo theme,
  // điều khiển được bằng bàn phím: mũi tên lên/xuống, Enter, gõ chữ để nhảy tới mục).
  // - `active`: đang khác mặc định (đang lọc) → viền màu nhấn.
  // - `onclear`: hiện nút × bên trong ô khi `active`, bấm để về mặc định.
  // - `hint` của từng mục: chữ mờ bên phải trong danh sách (vd. số từ "12").
  // - `disabled` của từng mục: không chọn được, hiện ổ khoá (vd. tính năng cần API key).
  import Lock from "@lucide/svelte/icons/lock";
  import X from "@lucide/svelte/icons/x";
  import * as Select from "@/lib/components/ui/select";
  import * as Tooltip from "@/lib/components/ui/tooltip";
  import { cn } from "@/lib/utils";
  import { t } from "@/lib/i18n";

  type Option = { value: string; label: string; hint?: string; disabled?: boolean };

  let {
    value = $bindable(""),
    options,
    id,
    label,
    size = "sm",
    active = false,
    onclear,
    clearLabel,
    onchange,
    full = false,
    class: className = "",
  }: {
    value?: string;
    options: Option[];
    id?: string;
    /** Nhãn cho trình đọc màn hình khi không có <label for>. */
    label?: string;
    size?: "sm" | "default";
    active?: boolean;
    onclear?: () => void;
    clearLabel?: string;
    onchange?: (value: string) => void;
    /** Giãn hết chiều ngang chỗ chứa (vd. trong hàng Cài đặt). */
    full?: boolean;
    class?: string;
  } = $props();

  const selected = $derived(options.find((o) => o.value === value));
  const showClear = $derived(!!onclear && active);
  const clearText = $derived(clearLabel ?? $t("common.clear"));
</script>

<div class={cn("relative", full ? "w-full" : "w-fit")}>
  <Select.Root type="single" bind:value onValueChange={(v) => onchange?.(v)}>
    <Select.Trigger
      {id}
      {size}
      aria-label={label}
      class={cn(
        "min-w-32 cursor-pointer hover:border-muted-foreground/50",
        full && "w-full",
        active && "border-primary ring-1 ring-primary hover:border-primary dark:border-primary",
        className
      )}
    >
      <span data-slot="select-value">{selected?.label ?? ""}</span>
      <!-- chừa chỗ cho nút × (nút nằm đè lên đây, bên ngoài Trigger vì không được lồng nút trong nút) -->
      {#if showClear}<span class="w-5 shrink-0" aria-hidden="true"></span>{/if}
    </Select.Trigger>
    <Select.Content>
      {#each options as o (o.value)}
        <Select.Item value={o.value} label={o.label} disabled={o.disabled}>
          {o.label}
          {#if o.hint || o.disabled}
            <span class="ml-auto inline-flex items-center gap-1 pl-3 text-xs text-muted-foreground tabular-nums">
              {#if o.disabled}<Lock class="size-3" />{/if}{o.hint ?? ""}
            </span>
          {/if}
        </Select.Item>
      {/each}
    </Select.Content>
  </Select.Root>

  {#if showClear}
    <Tooltip.Root>
      <Tooltip.Trigger
        type="button"
        class="absolute top-1/2 right-[30px] inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground transition hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-90"
        aria-label={clearText}
        onclick={(e: MouseEvent) => {
          e.stopPropagation();
          onclear?.();
        }}
      >
        <X class="size-3.5" />
      </Tooltip.Trigger>
      <Tooltip.Content>{clearText}</Tooltip.Content>
    </Tooltip.Root>
  {/if}
</div>
