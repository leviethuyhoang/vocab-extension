<script lang="ts">
	// NativeSelect (shadcn-svelte, đã tùy chỉnh cho Sổ từ vựng):
	// - `active`: ô đang khác mặc định (đang lọc) → viền màu nhấn ngay trên ô <select>.
	// - `onclear` + `clearLabel`: hiện nút × bên trong ô (trước mũi tên) khi `active`, bấm để về mặc định.
	// - `class` vẫn gắn lên khung bọc (đặt độ rộng, khoảng cách); `selectClass` gắn lên chính ô <select>.
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import XIcon from '@lucide/svelte/icons/x';
	import * as Tooltip from "@/lib/components/ui/tooltip";
	import { cn, type WithElementRef } from "@/lib/utils.js";
	import type { HTMLSelectAttributes } from "svelte/elements";

	type NativeSelectProps = Omit<WithElementRef<HTMLSelectAttributes, HTMLSelectElement>, "size"> & {
		size?: "sm" | "default";
		selectClass?: string;
		active?: boolean;
		onclear?: () => void;
		clearLabel?: string;
	};

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		selectClass,
		size = "default",
		active = false,
		onclear,
		clearLabel = "Bỏ chọn",
		children,
		...restProps
	}: NativeSelectProps = $props();

	const showClear = $derived(!!onclear && active);
</script>

<div
	class={cn(
		"group/native-select relative w-fit has-[select:disabled]:opacity-50",
		className
	)}
	data-slot="native-select-wrapper"
	data-size={size}
>
	<select
		bind:value
		bind:this={ref}
		data-slot="native-select"
		data-size={size}
		class={cn(
			"border-input placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 dark:hover:bg-input/50 focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 h-9 w-full min-w-0 appearance-none rounded-md border bg-card py-1 pr-8 pl-2.5 text-sm shadow-xs transition-[color,box-shadow] select-none focus-visible:ring-3 aria-invalid:ring-3 data-[size=sm]:h-8 outline-none disabled:pointer-events-none disabled:cursor-not-allowed",
			active && "border-primary ring-1 ring-primary dark:border-primary",
			showClear && "pr-14",
			selectClass
		)}
		{...restProps}
	>
		{@render children?.()}
	</select>
	{#if showClear}
		<Tooltip.Root>
			<Tooltip.Trigger
				type="button"
				class="absolute top-1/2 right-7 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground transition hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-90"
				aria-label={clearLabel}
				onclick={(e: MouseEvent) => {
					e.preventDefault();
					e.stopPropagation();
					onclear?.();
				}}
			>
				<XIcon class="size-3.5" />
			</Tooltip.Trigger>
			<Tooltip.Content>{clearLabel}</Tooltip.Content>
		</Tooltip.Root>
	{/if}
	<ChevronDownIcon class="text-muted-foreground top-1/2 right-2.5 size-4 -translate-y-1/2 pointer-events-none absolute select-none" aria-hidden data-slot="native-select-icon" />
</div>
