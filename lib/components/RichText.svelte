<script lang="ts">
  // Hiện một đoạn chữ có **chữ đậm** (dùng cho nội dung hướng dẫn trong từ điển i18n).
  // Không dùng {@html} để tránh chèn mã; chỉ hiểu cú pháp **…**.
  let { text, class: className = "" }: { text: string; class?: string } = $props();
  const parts = $derived(text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean));
</script>

<p class={className}>
  {#each parts as part, i (i)}
    {#if part.startsWith("**") && part.endsWith("**")}<b class="font-semibold text-foreground">{part.slice(2, -2)}</b>{:else}{part}{/if}
  {/each}
</p>
