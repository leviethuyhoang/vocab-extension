<script lang="ts">
  // Nút chỉ có icon + tooltip kiểu shadcn: hiện nhanh, theo theme, hiện cả khi focus bằng bàn phím
  // (thay cho title mặc định của trình duyệt: chậm ~1 giây và không hiện khi dùng phím Tab).
  // `label` vừa là tooltip vừa là aria-label cho trình đọc màn hình.
  import type { Snippet } from "svelte";
  import * as Tooltip from "@/lib/components/ui/tooltip";
  import { buttonVariants, type ButtonSize, type ButtonVariant } from "@/lib/components/ui/button";
  import { cn } from "@/lib/utils";

  let {
    label,
    tooltip,
    variant = "ghost",
    size = "icon-sm",
    side = "top",
    disabled = false,
    class: className = "",
    onclick,
    children,
  }: {
    label: string;
    /** Chữ trong tooltip nếu muốn khác aria-label (vd. kèm phím tắt). */
    tooltip?: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    side?: "top" | "bottom" | "left" | "right";
    disabled?: boolean;
    class?: string;
    onclick?: (e: MouseEvent) => void;
    children: Snippet;
  } = $props();
</script>

<Tooltip.Root>
  <Tooltip.Trigger
    type="button"
    class={cn(buttonVariants({ variant, size }), className)}
    aria-label={label}
    {disabled}
    {onclick}
  >
    {@render children()}
  </Tooltip.Trigger>
  <Tooltip.Content {side}>{tooltip ?? label}</Tooltip.Content>
</Tooltip.Root>
