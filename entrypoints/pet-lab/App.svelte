<script lang="ts">
  // Pet Lab: bảng điều khiển thú cưng thủ công, để thử / quản lý các tính năng của pet cho dễ:
  // - xem trước con vật ngay trên trang (cùng SVG + CSS với nút nổi trên trang web),
  // - diễn từng tư thế, nói lời thoại, nhắc ôn tập ngay (bỏ qua giới hạn 30 phút),
  // - gửi cùng lệnh tới pet thật trên các tab đang mở (lệnh "PET_CTRL", xem runPetCommand trong lib/content/fab.ts),
  // - xem thông số: số từ đến hạn, các mốc đến hạn sắp tới, lần nhắc gần nhất.
  // Công cụ cho người làm extension: chữ tiếng Việt cố định, không qua i18n.
  import "@/assets/fab.css";
  import { onMount, untrack } from "svelte";
  import { Button } from "@/lib/components/ui/button";
  import { Input } from "@/lib/components/ui/input";
  import { Slider } from "@/lib/components/ui/slider";
  import ChoiceSelect from "@/lib/components/ChoiceSelect.svelte";
  import ColorPicker from "@/lib/components/ColorPicker.svelte";
  import {
    fabIconOf,
    PET_COLORS,
    PET_SIZE_DEFAULT,
    PET_SIZE_MAX,
    PET_SIZE_MIN,
    petColorOf,
    petColorVars,
    loadPet3D,
    petPoof,
    petRenderOf,
    petScale,
    petSvg,
    REMIND_GAP,
    REMIND_SHOW,
    startPet,
    type PetCommand,
    type PetController,
    type PetKind,
    type PetPose,
  } from "@/lib/content/fab";
  import { settings, updateSettings, wordStats } from "@/lib/stores";
  import { dueCount } from "@/lib/word-keys";
  import { cn } from "@/lib/utils";

  document.title = "Pet Lab";

  const POSES: [PetPose, string][] = [
    ["sit", "Ngồi"],
    ["wave", "Vẫy tay"],
    ["sleep", "Ngủ gật"],
    ["alert", "Báo / nhắc"],
  ];
  const KINDS: { value: PetKind; label: string }[] = [
    { value: "cat", label: "Chú mèo" },
    { value: "dog", label: "Chú chó" },
    { value: "dragon", label: "Chú rồng" },
    { value: "buffalo", label: "Chú trâu" },
    { value: "horse", label: "Chú ngựa" },
  ];
  const SWATCHES: [string, string][] = [...Object.entries(PET_COLORS), ["accent", "var(--brand)"]];
  const COLOR_NAMES: Record<string, string> = { black: "Đen trắng", orange: "Cam", tan: "Vàng nâu", gray: "Xám", accent: "Theo màu nhấn" };

  const s = $derived($settings);
  const kind = $derived<PetKind>(fabIconOf(s) === "book" ? "cat" : (fabIconOf(s) as PetKind));
  const color = $derived(petColorOf(s));
  const previewStyle = $derived(
    Object.entries(petColorVars(s))
      .map(([k, v]) => `${k}:${v}`)
      .join(";")
  );

  // ---------- Xem trước ----------
  let previewEl = $state<HTMLElement | null>(null);
  let preview: PetController | null = null;
  let previewShown = false; // đổi con vật sau lần hiện đầu: hiệu ứng "bụp"
  // Vẽ lại SVG khi đổi con vật; startPet(..., false): không đăng ký làm pet "của trang" (trang này không nhận lệnh).
  $effect(() => {
    if (!previewEl) return;
    previewEl.querySelector(".vs-pet")?.remove();
    previewEl.insertAdjacentHTML("afterbegin", petSvg(kind));
    const p = startPet(previewEl, false);
    preview = p;
    if (previewShown) petPoof(previewEl);
    previewShown = true;
    p.setRender(untrack(() => render), false).then((r) => (renderShown = r));
    return () => (p.stop(), (preview = null));
  });
  // Kiểu hiển thị 2D / 3D (cài đặt thật): đổi lớp vẽ tại chỗ, giữ nguyên tư thế / bong bóng đang hiện
  const render = $derived(petRenderOf(s));
  let renderShown = $state<"2d" | "3d">("2d");
  let prevRender: ReturnType<typeof petRenderOf> | undefined;
  $effect(() => {
    const m = render;
    if (prevRender !== undefined && prevRender !== m) untrack(() => preview?.setRender(m, true).then((r) => (renderShown = r)));
    prevRender = m;
  });

  // ---------- Gửi lệnh ----------
  let ms = $state(4000);
  let hold = $state(false);
  let sayText = $state("Xin chào! Hôm nay học vài từ mới nhé?");
  let toTabs = $state(true);
  let status = $state("");

  async function broadcast(cmd: PetCommand) {
    if (!toTabs) return;
    const tabs = await chrome.tabs.query({});
    let n = 0;
    await Promise.all(
      tabs.map((tab) =>
        tab.id == null
          ? null
          : chrome.tabs
              .sendMessage(tab.id, cmd)
              .then((r) => r?.ok && n++)
              .catch(() => {}) // tab không có content script (trang chrome://, cửa hàng…)
      )
    );
    status = n ? `Đã gửi tới pet trên ${n} tab.` : "Không có tab nào đang hiện pet (mở / tải lại một trang web có nút nổi).";
  }
  function play(pose: PetPose) {
    const time = hold ? undefined : ms;
    preview?.play(pose, time);
    pet3d?.play(pose, time);
    broadcast({ type: "PET_CTRL", action: "play", pose, ms: time });
  }
  function free() {
    preview?.free();
    pet3d?.play("sit");
    broadcast({ type: "PET_CTRL", action: "free" });
  }
  function say() {
    if (!sayText.trim()) return;
    preview?.say(sayText.trim(), ms);
    pet3d?.talk(Math.min(ms, Math.max(600, sayText.trim().length * 55)));
    broadcast({ type: "PET_CTRL", action: "say", text: sayText.trim(), ms });
  }
  function remindNow() {
    const n = dueCount($wordStats);
    preview?.play("alert", REMIND_SHOW);
    pet3d?.play("alert", REMIND_SHOW);
    preview?.say(`Có ${n} từ cần ôn — bấm vào mình để ôn nhé!`, REMIND_SHOW);
    broadcast({ type: "PET_CTRL", action: "remind" });
  }

  // ---------- Thông số ----------
  let remindAt = $state(0);
  let now = $state(Date.now());
  onMount(() => {
    chrome.storage.local.get("petRemindAt").then((d) => (remindAt = Number(d.petRemindAt) || 0));
    const onChange = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && c.petRemindAt) remindAt = Number(c.petRemindAt.newValue) || 0;
    };
    chrome.storage.onChanged.addListener(onChange);
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => (chrome.storage.onChanged.removeListener(onChange), clearInterval(tick));
  });
  const due = $derived(dueCount($wordStats, now));
  const upcoming = $derived(($wordStats.next ?? []).filter((t) => t > now).slice(0, 5));
  const fmtTime = (t: number) => new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  const ago = (t: number) => {
    const m = Math.round((now - t) / 60000);
    return m < 1 ? "vừa xong" : m < 60 ? `${m} phút trước` : `${Math.round(m / 60)} giờ trước`;
  };
  const nextRemind = $derived(remindAt ? Math.max(0, remindAt + REMIND_GAP - now) : 0);

  // ---------- Bản thử 3D (Three.js, nạp lười) ----------
  type Pet3DModule = typeof import("@/lib/pet3d");
  type Pet3D = import("@/lib/pet3d").Pet3D;
  let mod3d = $state<Pet3DModule | null>(null);
  let canvas3d = $state<HTMLCanvasElement | null>(null);
  let pet3d: Pet3D | null = null;
  let load3d = $state<{ ms: number; kb: number } | null>(null);
  let stats3d = $state<import("@/lib/pet3d").Pet3DStats | null>(null);
  let look3d = $state(true);
  // Nguồn mô hình: file GLB thật (public/pets/<con>.glb) hoặc mô hình dựng bằng code
  let source3d = $state<"glb" | "code">("glb");
  let glbInfo = $state<import("@/lib/pet3d").Pet3DGlbInfo | null>(null);
  let glbNote = $state("");
  // Trình duyệt có WebGL không, chạy trên GPU nào (tắt "tăng tốc đồ hoạ" thì không có / chạy bằng phần mềm).
  const webgl = (() => {
    try {
      const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
      if (!gl) return { ok: false, gpu: "" };
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return { ok: true, gpu: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "" };
    } catch {
      return { ok: false, gpu: "" };
    }
  })();
  const softwareGpu = $derived(/swiftshader|llvmpipe|software/i.test(webgl.gpu));
  let error3d = $state("");
  async function enable3d() {
    error3d = "";
    const t0 = performance.now();
    try {
      // Cùng file pet3d.js với nút nổi trên trang web (entrypoints/pet3d.ts)
      mod3d = (await loadPet3D()) as unknown as Pet3DModule;
    } catch (e) {
      error3d = `Không tải được Three.js: ${e instanceof Error ? e.message : e}`;
      return;
    }
    const ms = Math.round(performance.now() - t0);
    // Dung lượng file Three.js + pet 3D (đọc lại từ extension, không tốn mạng)
    const bytes = await fetch(mod3d.MODULE_URL).then((r) => r.arrayBuffer()).then((b) => b.byteLength).catch(() => 0);
    load3d = { ms, kb: Math.round(bytes / 1024) };
  }
  // Màu thật cho 3D (biến CSS "theo màu nhấn" đổi ra mã màu)
  const colors3d = $derived.by(() => {
    const v = petColorVars(s);
    if (!v["--pet-fur"]!.startsWith("#")) {
      const brand = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim() || "#2563eb";
      return { fur: brand, line: "#14141a", ear: brand };
    }
    return { fur: v["--pet-fur"]!, line: v["--pet-line"]!, ear: v["--pet-ear"]! };
  });
  // Dựng cảnh khi đổi con vật / nguồn mô hình (đổi màu không dựng lại: setColors ở effect dưới)
  $effect(() => {
    if (!mod3d || !canvas3d) return;
    const m = mod3d;
    const canvas = canvas3d;
    const k = kind;
    const src = source3d;
    const colors = untrack(() => colors3d);
    let p: Pet3D | null = null;
    let tick: ReturnType<typeof setInterval> | undefined;
    let dead = false;
    const start = (made: Pet3D) => {
      if (dead) return made.dispose();
      p = made;
      p.setLook(untrack(() => look3d));
      pet3d = p;
      tick = setInterval(() => (stats3d = made.stats()), 500);
    };
    const fail = (e: unknown) => (error3d = `Không tạo được cảnh 3D: ${e instanceof Error ? e.message : e}`);
    error3d = glbNote = "";
    glbInfo = null;
    if (src === "glb")
      m.createPet3DGlb(canvas, k, colors)
        .then((g) => {
          if (!dead) glbInfo = g.info;
          start(g);
        })
        .catch((e) => {
          if (dead) return;
          // Chưa có file / file hỏng: báo lý do rồi dùng tạm mô hình dựng bằng code
          glbNote = `${e instanceof Error ? e.message : e} → đang dùng mô hình dựng bằng code.`;
          try {
            start(m.createPet3D(canvas, k, colors));
          } catch (e2) {
            fail(e2);
          }
        });
    else
      try {
        start(m.createPet3D(canvas, k, colors));
      } catch (e) {
        fail(e);
      }
    return () => {
      dead = true;
      clearInterval(tick);
      p?.dispose();
      pet3d = null;
    };
  });
  $effect(() => {
    const c = colors3d;
    untrack(() => pet3d?.setColors(c));
  });
  $effect(() => pet3d?.setLook(look3d));
  function play3d(pose: "drag" | "hop") {
    pet3d?.play(pose, pose === "drag" && !hold ? ms : undefined);
  }

  let size = $state(PET_SIZE_DEFAULT);
  $effect(() => {
    size = s.fabPetSize ?? PET_SIZE_DEFAULT;
  });
</script>

<main class="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-8">
  <header>
    <h1 class="text-2xl font-bold">Pet Lab</h1>
    <p class="text-sm text-muted-foreground">
      Điều khiển thú cưng thủ công: thử tư thế, lời thoại, nhắc ôn tập. Lệnh chạy ở ô xem trước và (nếu bật) trên pet của các tab đang mở.
    </p>
  </header>

  <div class="grid gap-6 md:grid-cols-[340px_1fr]">
    <!-- Xem trước + chọn con vật -->
    <section class="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <!-- Pet lệch trái để bong bóng thoại (hiện bên phải) nằm gọn trong ô -->
      <div class="relative flex h-64 items-end justify-start overflow-hidden rounded-lg bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:20px_20px] pb-6 pl-8">
        <div
          bind:this={previewEl}
          class="vs-fab relative flex items-end justify-center"
          data-icon="pet"
          style="width:{Math.round(44 * petScale(s) * 1.6)}px;height:{Math.round(44 * petScale(s) * 1.6)}px;--pet-scale:{petScale(s) * 1.6};{previewStyle}"
        ></div>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <span class="w-14 shrink-0 font-medium">Con vật</span>
        <div class="min-w-0 flex-1"><ChoiceSelect full value={kind} options={KINDS} onchange={(v) => updateSettings({ fabIcon: v as PetKind })} /></div>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <span class="w-14 shrink-0 font-medium">Kiểu</span>
        <div class="min-w-0 flex-1">
          <ChoiceSelect
            full
            value={render}
            options={[
              { value: "2d", label: "2D (SVG)" },
              { value: "3d", label: "3D (Three.js)" },
            ]}
            onchange={(v) => updateSettings({ fabPetRender: v as "2d" | "3d" })}
          />
        </div>
      </div>
      {#if render === "3d" && renderShown === "2d"}<p class="text-xs text-destructive">Không bật được 3D (xem Console) — đang hiện 2D.</p>{/if}
      <div class="flex items-center gap-2 text-sm">
        <span class="w-14 shrink-0 font-medium">Cỡ</span>
        <Slider type="single" bind:value={size} min={PET_SIZE_MIN} max={PET_SIZE_MAX} step={10} class="flex-1" onValueCommit={(v: number) => updateSettings({ fabPetSize: Number(v) })} />
        <span class="w-10 text-right text-muted-foreground tabular-nums">{size}%</span>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <span class="w-14 shrink-0 font-medium">Màu</span>
        <div class="flex flex-wrap items-center gap-2">
          {#each SWATCHES as [key, c] (key)}
            <button
              type="button"
              aria-label={COLOR_NAMES[key]}
              title={COLOR_NAMES[key]}
              class={cn("size-5 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.15)]", color === key && "ring-2 ring-foreground ring-offset-2 ring-offset-background")}
              style={key === "black" ? `background: linear-gradient(135deg, ${c} 0 50%, #fff 50%)` : `background: ${c}`}
              onclick={() => updateSettings({ fabPetColor: key })}
            ></button>
          {/each}
          <ColorPicker
            value={color === "custom" ? s.fabPetCustom! : "#f0994b"}
            selected={color === "custom"}
            label="Tự chọn màu lông"
            onchange={(c) => updateSettings({ fabPetColor: "custom", fabPetCustom: c })}
          />
        </div>
      </div>
      <p class="text-xs text-muted-foreground">Con vật, kiểu, cỡ và màu ở đây là cài đặt thật (đổi luôn nút nổi trên các trang).</p>
    </section>

    <!-- Bản thử 3D: chỉ tải Three.js khi bấm bật -->
    <section class="flex flex-col gap-3 rounded-xl border bg-card p-4 md:col-start-1">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold">Bản thử 3D (Three.js)</h2>
        {#if !mod3d}<Button size="sm" onclick={enable3d}>Bật</Button>{/if}
      </div>
      <p class={cn("text-xs", webgl.ok && !softwareGpu ? "text-muted-foreground" : "text-destructive")}>
        {#if !webgl.ok}
          WebGL: không có. Bật "Dùng tính năng tăng tốc đồ hoạ khi có" trong chrome://settings/system rồi khởi động lại Chrome; xem thêm chrome://gpu.
        {:else if softwareGpu}
          WebGL: đang chạy bằng phần mềm ({webgl.gpu}), sẽ chậm. Kiểm tra "tăng tốc đồ hoạ" trong chrome://settings/system.
        {:else}
          WebGL: có{webgl.gpu ? ` · ${webgl.gpu}` : ""}
        {/if}
      </p>
      {#if error3d}<p class="text-sm text-destructive" role="alert">{error3d}</p>{/if}
      {#if mod3d}
        <div class="flex items-center gap-2 text-sm">
          <span class="w-14 shrink-0 font-medium">Mô hình</span>
          <div class="min-w-0 flex-1">
            <ChoiceSelect
              full
              value={source3d}
              options={[
                { value: "glb", label: "File GLB (public/pets)" },
                { value: "code", label: "Dựng bằng code" },
              ]}
              onchange={(v) => (source3d = v as "glb" | "code")}
            />
          </div>
        </div>
        {#if glbNote}<p class="text-xs text-destructive" role="status">{glbNote}</p>{/if}
        <canvas bind:this={canvas3d} class="h-64 w-full rounded-lg bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:20px_20px]"></canvas>
        <div class="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onclick={() => play3d("drag")}>Bị nắm (Drag)</Button>
          <Button variant="outline" size="sm" onclick={() => play3d("hop")}>Nhảy (Hop)</Button>
        </div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" bind:checked={look3d} class="size-4" /> Đầu nhìn theo con trỏ chuột</label>
        <dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          {#if load3d}
            <dt class="text-muted-foreground">Tải Three.js</dt>
            <dd class="tabular-nums">{load3d.kb} KB · {load3d.ms} ms</dd>
          {/if}
          {#if glbInfo}
            <dt class="text-muted-foreground">File GLB</dt>
            <dd class="tabular-nums">{glbInfo.kb} KB · {glbInfo.loadMs} ms · {glbInfo.bones} xương</dd>
            <dt class="text-muted-foreground">Clip</dt>
            <dd class="break-words">{glbInfo.clips.join(", ") || "—"}</dd>
            {#if glbInfo.missing.length || !glbInfo.hasHead || !glbInfo.hasGrab}
              <dt class="text-destructive">Thiếu</dt>
              <dd class="break-words text-destructive">
                {[...glbInfo.missing.map((c) => `clip ${c}`), ...(glbInfo.hasHead ? [] : ['xương "head"']), ...(glbInfo.hasGrab ? [] : ['"GrabPoint"'])].join(", ")}
              </dd>
            {/if}
          {/if}
          {#if stats3d}
            <dt class="text-muted-foreground">Khung hình</dt>
            <dd class="tabular-nums">{stats3d.fps} fps (giới hạn 30) · {stats3d.frameMs} ms / khung</dd>
            <dt class="text-muted-foreground">Mô hình</dt>
            <dd class="tabular-nums">{stats3d.triangles.toLocaleString("vi-VN")} tam giác · {stats3d.calls} lần vẽ</dd>
          {/if}
        </dl>
        <p class="text-xs text-muted-foreground">
          {#if glbInfo}
            Mô hình GLB thật: kéo con vật trong khung bằng chuột để thử điểm nắm (GrabPoint). Các nút tư thế, Nói, Nhắc ngay điều khiển cả bản 3D.
          {:else}
            Mô hình dựng bằng code (khối cơ bản + tô kiểu hoạt hình). Đặt cat.glb / dog.glb / dragon.glb / buffalo.glb / horse.glb vào public/pets rồi build lại để dùng mô hình thật.
          {/if}
        </p>
      {:else}
        <p class="text-sm text-muted-foreground">Chưa tải: Three.js chỉ được nạp khi bấm "Bật".</p>
      {/if}
    </section>

    <div class="flex flex-col gap-6 md:col-start-2 md:row-span-2 md:row-start-1">
      <!-- Tư thế -->
      <section class="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 class="font-semibold">Tư thế</h2>
        <div class="flex flex-wrap gap-2">
          {#each POSES as [pose, name] (pose)}
            <Button variant="outline" size="sm" onclick={() => play(pose)}>{name}</Button>
          {/each}
          <Button variant="ghost" size="sm" onclick={free}>Thả tự do</Button>
        </div>
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <label class="flex items-center gap-2">
            Thời gian
            <Input type="number" min="500" step="500" bind:value={ms} class="h-8 w-24" disabled={hold} /> ms
          </label>
          <label class="flex items-center gap-2"><input type="checkbox" bind:checked={hold} class="size-4" /> Giữ nguyên (tới khi bấm "Thả tự do")</label>
        </div>
      </section>

      <!-- Lời thoại -->
      <section class="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 class="font-semibold">Lời thoại</h2>
        <form class="flex gap-2" onsubmit={(e) => (e.preventDefault(), say())}>
          <Input bind:value={sayText} placeholder="Pet sẽ nói…" class="h-9 flex-1" />
          <Button type="submit">Nói</Button>
        </form>
        <p class="text-xs text-muted-foreground">Bong bóng hiện trong khoảng "Thời gian" ở trên.</p>
      </section>

      <!-- Nhắc ôn tập -->
      <section class="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 class="font-semibold">Nhắc ôn tập</h2>
        <div class="flex flex-wrap gap-2">
          <Button onclick={remindNow}>Nhắc ngay</Button>
          <Button variant="outline" onclick={() => chrome.storage.local.set({ petRemindAt: 0 })}>Đặt lại mốc nhắc</Button>
          <Button variant="outline" onclick={() => updateSettings({ petRemind: s.petRemind === false })}>
            {s.petRemind === false ? "Bật nhắc tự động" : "Tắt nhắc tự động"}
          </Button>
        </div>
        <dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt class="text-muted-foreground">Từ cần ôn</dt>
          <dd class="font-medium tabular-nums">{due} / {$wordStats.total} từ</dd>
          <dt class="text-muted-foreground">Sắp đến hạn</dt>
          <dd>{upcoming.length ? upcoming.map(fmtTime).join(" · ") : "—"}</dd>
          <dt class="text-muted-foreground">Nhắc tự động</dt>
          <dd>{s.petRemind === false ? "Đang tắt" : "Đang bật"} · cách nhau {REMIND_GAP / 60000} phút, hiện {REMIND_SHOW / 1000} giây</dd>
          <dt class="text-muted-foreground">Lần nhắc gần nhất</dt>
          <dd>
            {remindAt ? `${fmtTime(remindAt)} (${ago(remindAt)})` : "chưa nhắc"}
            {#if nextRemind}<span class="text-muted-foreground"> · nhắc lại được sau {Math.ceil(nextRemind / 60000)} phút</span>{/if}
          </dd>
        </dl>
      </section>

      <label class="flex items-center gap-2 text-sm">
        <input type="checkbox" bind:checked={toTabs} class="size-4" /> Gửi lệnh tới pet trên các tab đang mở
      </label>
      {#if status}<p class="text-sm text-muted-foreground" role="status">{status}</p>{/if}
    </div>
  </div>
</main>
