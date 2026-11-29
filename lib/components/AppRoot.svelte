<script lang="ts">
  // Bọc mọi trang của extension: cung cấp ngữ cảnh cho tooltip (hiện sau 300ms rê chuột,
  // rê sang nút bên cạnh thì hiện ngay, không phải chờ lại).
  import type { Component } from "svelte";
  import * as Tooltip from "@/lib/components/ui/tooltip";

  let { App }: { App: Component } = $props();
</script>

<Tooltip.Provider delayDuration={300} skipDelayDuration={200}>
  <App />
</Tooltip.Provider>
