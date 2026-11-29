<script lang="ts">
	// (Đã tùy chỉnh: thêm `containerClass` cho khung bọc. Bảng sổ đặt "overflow-visible" để dòng tiêu đề
	// sticky dính theo khung cuộn bên ngoài — khung overflow-x-auto mặc định chặn sticky theo chiều dọc.)
	import { cn, type WithElementRef } from "@/lib/utils.js";
	import type { HTMLTableAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		containerClass,
		children,
		...restProps
	}: WithElementRef<HTMLTableAttributes> & { containerClass?: string } = $props();
</script>

<div data-slot="table-container" class={cn("relative w-full overflow-x-auto", containerClass)}>
	<table bind:this={ref} data-slot="table" class={cn("w-full caption-bottom text-sm", className)} {...restProps}>
		{@render children?.()}
	</table>
</div>
