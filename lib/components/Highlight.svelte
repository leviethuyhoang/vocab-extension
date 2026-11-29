<script lang="ts">
  // Câu ngữ cảnh với từ được tô sáng (hoặc che bằng "_____" khi ôn tập chiều Nghĩa → Từ).
  // Không dùng {@html}: câu lấy từ trang web lạ nên chỉ hiện như chữ thường.
  import { splitByWord } from "@/lib/words";

  let { text, word, mask = false }: { text: string; word: string; mask?: boolean } = $props();
  const parts = $derived(splitByWord(text, word));
</script>

{#each parts as part, i (i)}{#if part.hit}{#if mask}<span class="font-bold not-italic tracking-wider text-brand-text">_____</span>{:else}<mark class="rounded-sm bg-mark px-0.5 text-inherit not-italic">{part.text}</mark>{/if}{:else}{part.text}{/if}{/each}
