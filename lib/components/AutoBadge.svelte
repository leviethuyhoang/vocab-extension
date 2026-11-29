<script lang="ts">
  // Nhãn nhỏ cho nghĩa do máy dịch (sửa nghĩa thì nhãn mất).
  import { t } from "@/lib/i18n";
</script>

<span
  class="ml-1.5 inline-block cursor-help rounded-full border border-dashed border-current px-1.5 align-middle text-[10px] leading-4 font-medium not-italic opacity-55"
  title={$t("auto.badgeHint")}
>{$t("auto.badge")}</span>
