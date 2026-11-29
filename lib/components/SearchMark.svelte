<script lang="ts">
  // Chữ có tô sáng phần khớp với ô tìm kiếm (bỏ dấu, chịu gõ sai — lib/search.ts). Không tìm thì hiện nguyên chữ.
  // Không dùng {@html}: chữ do người dùng / trang web nhập, chỉ hiện như chữ thường.
  import { matchRanges, splitByRanges } from "@/lib/search";

  let { text, query = "" }: { text: string; query?: string } = $props();
  const parts = $derived(query.trim() ? splitByRanges(text, [matchRanges(text, query)]) : null);
</script>

{#if parts}{#each parts as part, i (i)}{#if part.hits[0]}<mark class="search-hit">{part.text}</mark>{:else}{part.text}{/if}{/each}{:else}{text}{/if}
