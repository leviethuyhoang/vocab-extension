<script lang="ts">
	// Switch (shadcn-svelte, đã tùy chỉnh cho Sổ từ vựng):
	// - Nút tròn LUÔN màu trắng, có bóng nhẹ (bản gốc tô theo màu chữ của nút chính nên bị tối ở chế độ tối).
	// - Lớn hơn bản gốc (20×36px) cho dễ bấm; cỡ "sm" 16×28px.
	// - Bật: nền màu nhấn (--primary); tắt: nền xám, ở chế độ tối sáng hơn một chút để vẫn thấy rõ.
	import { Switch as SwitchPrimitive } from "bits-ui";
	import { cn, type WithoutChildrenOrChild } from "@/lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		checked = $bindable(false),
		size = "default",
		...restProps
	}: WithoutChildrenOrChild<SwitchPrimitive.RootProps> & {
		size?: "sm" | "default";
	} = $props();
</script>

<SwitchPrimitive.Root
	bind:ref
	bind:checked
	data-slot="switch"
	data-size={size}
	class={cn(
		"peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent p-px transition-colors outline-none",
		"data-[size=default]:h-5 data-[size=default]:w-9 data-[size=sm]:h-4 data-[size=sm]:w-7",
		"data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-muted-foreground/40",
		"hover:data-checked:bg-[var(--brand-hover)] hover:data-unchecked:bg-muted-foreground/30",
		"focus-visible:ring-3 focus-visible:ring-ring/50",
		"data-disabled:cursor-not-allowed data-disabled:opacity-50",
		"after:absolute after:-inset-x-3 after:-inset-y-2", // vùng bấm rộng hơn hình vẽ
		className
	)}
	{...restProps}
>
	<SwitchPrimitive.Thumb
		data-slot="switch-thumb"
		class={cn(
			"pointer-events-none block rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] ring-0 transition-transform duration-200",
			"group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3",
			"data-unchecked:translate-x-0 group-data-[size=default]/switch:data-checked:translate-x-4 group-data-[size=sm]/switch:data-checked:translate-x-3",
			"rtl:data-checked:-translate-x-4"
		)}
	/>
</SwitchPrimitive.Root>
