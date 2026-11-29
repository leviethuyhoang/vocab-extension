<script lang="ts">
  // Ảnh minh hoạ của một từ (không có ảnh thì không vẽ gì).
  import { loadImage } from "@/lib/images";
  import type { Word } from "@/lib/types";
  import { cn } from "@/lib/utils";

  let { w, class: className = "" }: { w: Pick<Word, "id" | "word" | "image">; class?: string } = $props();

  let src = $state<string | null>(null);
  $effect(() => {
    let alive = true;
    loadImage(w).then((s) => alive && (src = s));
    return () => {
      alive = false;
    };
  });
</script>

{#if src}
  <img {src} alt={w.word} loading="lazy" draggable="false" class={cn("rounded-md bg-muted object-cover", className)} />
{/if}
