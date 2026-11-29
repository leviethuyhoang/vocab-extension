<script lang="ts">
  // Nút chỉ có icon + tooltip: hiện nhanh, theo theme, hiện cả khi focus bằng bàn phím
  // (thay cho title mặc định của trình duyệt: chậm ~1 giây và không hiện khi dùng phím Tab).
  // `label` vừa là tooltip vừa là aria-label cho trình đọc màn hình.
  // Tooltip do TooltipHost (một cái cho cả trang) vẽ khi cần, nút chỉ mang data-tip — nhẹ khi có hàng trăm nút.
  import type { Snippet } from "svelte";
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

<button
  type="button"
  class={cn(buttonVariants({ variant, size }), className)}
  aria-label={label}
  data-tip={tooltip ?? label}
  data-tip-side={side}
  {disabled}
  {onclick}
>
  {@render children()}
</button>
