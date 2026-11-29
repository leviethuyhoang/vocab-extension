<script lang="ts">
  // Nhãn ngôn ngữ nhỏ cạnh từ không phải tiếng Anh (vd. "JA" — Tiếng Nhật), di chuột để xem tên đầy đủ.
  import { LOCALES, locale } from "@/lib/i18n";
  import { languageName } from "@/lib/translate-langs";

  let { lang }: { lang?: string } = $props();
  const name = $derived(lang ? languageName(lang, LOCALES[$locale].bcp47) : "");
</script>

{#if lang && lang !== "en"}
  <span class="rounded border px-1 text-[10px] leading-4 font-semibold tracking-wide text-muted-foreground uppercase" title={name} aria-label={name}>
    {lang.split("-")[0]}
  </span>
{/if}
