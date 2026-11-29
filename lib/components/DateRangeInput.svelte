<script lang="ts">
  // Chọn khoảng ngày kiểu shadcn: 2 ô ngày GÕ TAY được (ngày / tháng / năm, dùng phím số,
  // mũi tên lên/xuống, Tab để chuyển ô) + nút lịch mở RangeCalendar để bấm chọn.
  // Được để trống một đầu ("từ ngày X" hoặc "đến ngày Y").
  // Giá trị vào/ra là chuỗi "YYYY-MM-DD" ("" = để trống), giống <input type="date"> trước đây.
  import { getLocalTimeZone, parseDate, today, type DateValue } from "@internationalized/date";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import X from "@lucide/svelte/icons/x";
  import { DateField } from "bits-ui";
  import * as Popover from "@/lib/components/ui/popover";
  import { RangeCalendar } from "@/lib/components/ui/range-calendar";
  import { buttonVariants } from "@/lib/components/ui/button";
  import { cn } from "@/lib/utils";

  let {
    from = $bindable(""),
    to = $bindable(""),
    locale = "vi-VN",
    fromLabel,
    toLabel,
    separator = "–",
    calendarLabel,
    clearLabel,
  }: {
    from?: string;
    to?: string;
    /** BCP 47, vd. "vi-VN" (dd/mm/yyyy) hay "en-US" (mm/dd/yyyy). */
    locale?: string;
    fromLabel: string;
    toLabel: string;
    separator?: string;
    calendarLabel: string;
    clearLabel: string;
  } = $props();

  const toDate = (s: string): DateValue | undefined => {
    try {
      return s ? parseDate(s) : undefined;
    } catch {
      return undefined;
    }
  };
  const start = $derived(toDate(from));
  const end = $derived(toDate(to));
  const maxValue = today(getLocalTimeZone());

  // Gõ "từ" sau "đến" (hoặc ngược lại) thì tự đổi chỗ, khỏi ra khoảng rỗng.
  function set(which: "from" | "to", v: DateValue | undefined) {
    const s = v ? v.toString() : "";
    if (which === "from") from = s;
    else to = s;
    if (from && to && from > to) [from, to] = [to, from];
  }

  let open = $state(false);
</script>

{#snippet field(which: "from" | "to", value: DateValue | undefined, label: string)}
  <DateField.Root {value} {locale} {maxValue} granularity="day" onValueChange={(v) => set(which, v)}>
    <DateField.Input aria-label={label} class="flex items-center tabular-nums">
      {#snippet children({ segments })}
        {#each segments as { part, value: text }, i (part + i)}
          {#if part === "literal"}
            <DateField.Segment {part} class="px-px text-muted-foreground">{text}</DateField.Segment>
          {:else}
            <DateField.Segment
              {part}
              class="rounded px-0.5 outline-none focus:bg-primary focus:text-primary-foreground aria-[valuetext=Empty]:text-muted-foreground data-placeholder:text-muted-foreground focus:data-placeholder:text-primary-foreground"
            >
              {text}
            </DateField.Segment>
          {/if}
        {/each}
      {/snippet}
    </DateField.Input>
  </DateField.Root>
{/snippet}

<div
  class={cn(
    "flex h-8 items-center gap-1.5 rounded-md border border-input bg-card pr-1 pl-2.5 text-sm shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30",
    (from || to) && "border-primary ring-1 ring-primary"
  )}
>
  {@render field("from", start, fromLabel)}
  <span class="text-muted-foreground" aria-hidden="true">{separator}</span>
  {@render field("to", end, toLabel)}

  {#if from || to}
    <button
      type="button"
      class="ml-0.5 inline-flex size-5 items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-primary hover:text-primary-foreground"
      aria-label={clearLabel}
      title={clearLabel}
      onclick={() => {
        from = "";
        to = "";
      }}
    >
      <X class="size-3.5" />
    </button>
  {/if}

  <Popover.Root bind:open>
    <Popover.Trigger
      class={cn(buttonVariants({ variant: "ghost", size: "icon-xs" }), "text-muted-foreground")}
      aria-label={calendarLabel}
      title={calendarLabel}
    >
      <CalendarDays />
    </Popover.Trigger>
    <Popover.Content class="w-auto p-0" align="end">
      <!-- 2 tháng: tháng trước + tháng của ngày đang chọn (mặc định: tháng này), vì chỉ lọc được ngày đã qua -->
      <RangeCalendar
        value={{ start, end }}
        {locale}
        {maxValue}
        numberOfMonths={2}
        placeholder={(end ?? start ?? maxValue).subtract({ months: 1 })}
        onValueChange={(v) => {
          set("from", v?.start);
          set("to", v?.end);
          if (v?.start && v?.end) open = false; // chọn đủ 2 đầu thì đóng lịch
        }}
      />
    </Popover.Content>
  </Popover.Root>
</div>
