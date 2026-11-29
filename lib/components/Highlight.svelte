<script lang="ts">
  // Câu ngữ cảnh với từ được tô sáng (hoặc che bằng "_____" khi ôn tập chiều Nghĩa → Từ),
  // và (nếu đang tìm) phần khớp với ô tìm kiếm — tô kiểu khác (.search-hit trong assets/theme.css),
  // lồng bên trong khung tô của từ nếu trùng nhau.
  // Không dùng {@html}: câu lấy từ trang web lạ nên chỉ hiện như chữ thường.
  import { matchRanges, splitByRanges, type Range } from "@/lib/search";
  import { splitByWord } from "@/lib/words";

  let { text, word, mask = false, query = "" }: { text: string; word: string; mask?: boolean; query?: string } = $props();

  const hits = $derived(mask ? [] : matchRanges(text, query));
  // Mỗi đoạn của câu (từ / không phải từ), kèm các đoạn khớp ô tìm kiếm nằm trong nó.
  const parts = $derived.by(() => {
    let at = 0;
    return splitByWord(text, word).map((p) => {
      const start = at;
      at += p.text.length;
      const inner: Range[] = hits.map(([a, b]): Range => [Math.max(a, start) - start, Math.min(b, at) - start]).filter(([a, b]) => a < b);
      return { ...p, pieces: splitByRanges(p.text, [inner]) };
    });
  });
</script>

{#snippet pieces(list: { text: string; hits: boolean[] }[])}{#each list as piece, k (k)}{#if piece.hits[0]}<mark class="search-hit">{piece.text}</mark>{:else}{piece.text}{/if}{/each}{/snippet}

{#each parts as part, i (i)}{#if part.hit && mask}<span class="font-bold not-italic tracking-wider text-brand-text">_____</span>{:else if part.hit}<mark class="rounded-sm bg-mark px-0.5 text-inherit not-italic">{@render pieces(part.pieces)}</mark>{:else}{@render pieces(part.pieces)}{/if}{/each}
