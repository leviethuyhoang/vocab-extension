// Kiểm tra Google API key với CẢ 3 API (Dịch, Giọng đọc, Luyện phát âm) bằng một yêu cầu thật rất nhỏ,
// phân loại lỗi (key sai, chưa bật API, key bị giới hạn, chưa bật thanh toán…) và lưu kết quả vào
// chrome.storage.local["googleCheck"] để giao diện khoá tính năng thiếu API và gợi ý cách bật.
// Tự chạy lại khi người dùng đổi key (ở Cài đặt hay trang hướng dẫn).
import { apiState, keySig, type ApiCheck, type GoogleApi, type GoogleCheck } from "@/lib/google-check";
import { recordGoogle } from "./google-usage";
import { getSettings } from "./store";

const STORE_KEY = "googleCheck";
// 0,1 giây im lặng (PCM 16-bit, 16 kHz) để thử Speech-to-Text: rất nhỏ, Google trả về kết quả rỗng.
const SILENCE = btoa(String.fromCharCode(...new Uint8Array(3200)));

async function classify(res: Response): Promise<ApiCheck> {
  if (res.ok) return { code: "ok" };
  const err = (await res.json().catch(() => null))?.error;
  const details = (err?.details ?? []) as { reason?: string; metadata?: Record<string, string> }[];
  const info = details.find((d) => d.reason) ?? {};
  const reason = String(info.reason || err?.errors?.[0]?.reason || err?.status || "");
  const message = String(err?.message || `HTTP ${res.status}`);
  const text = `${reason} ${message}`;
  if (/API_KEY_INVALID|keyInvalid|API key not valid/i.test(text)) return { code: "invalidKey", message };
  if (/SERVICE_DISABLED|has not been used in project|is disabled/i.test(text))
    return { code: "disabled", message, activationUrl: info.metadata?.activationUrl };
  if (/API_KEY_SERVICE_BLOCKED|are blocked/i.test(text)) return { code: "blocked", message };
  if (/API_KEY_(HTTP_REFERRER|IP_ADDRESS|ANDROID_APP|IOS_APP)_BLOCKED|referer/i.test(text)) return { code: "restricted", message };
  if (/BILLING_DISABLED|billing/i.test(text)) return { code: "billing", message };
  if (res.status === 429 || /RATE_LIMIT|QUOTA|RESOURCE_EXHAUSTED/i.test(text)) return { code: "quota", message };
  return { code: "error", message };
}

const post = (url: string, apiKey: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify(body),
  });

const TESTS: Record<GoogleApi, { run: (k: string) => Promise<Response>; amount: number }> = {
  translate: {
    run: (k) => post("https://translation.googleapis.com/language/translate/v2", k, { q: "hello", source: "en", target: "vi", format: "text" }),
    amount: 5,
  },
  tts: {
    run: (k) =>
      post("https://texttospeech.googleapis.com/v1/text:synthesize", k, {
        input: { text: "hi" },
        voice: { languageCode: "en-US" },
        audioConfig: { audioEncoding: "MP3" },
      }),
    amount: 2,
  },
  stt: {
    run: (k) =>
      post("https://speech.googleapis.com/v1/speech:recognize", k, {
        config: { encoding: "LINEAR16", sampleRateHertz: 16000, languageCode: "en-US" },
        audio: { content: SILENCE },
      }),
    amount: 1,
  },
};

let running: Promise<GoogleCheck | null> | null = null;
let runningSig = "";

/** Kiểm tra key (mặc định: key đang lưu). Lưu kết quả nếu đó là key đang lưu. */
export async function checkGoogle(apiKey?: string): Promise<GoogleCheck | null> {
  const saved = (await getSettings()).googleApiKey?.trim() || "";
  const key = (apiKey ?? saved).trim();
  const sig = keySig(key);
  if (!sig) return null;
  if (running && runningSig === sig) return running;
  runningSig = sig;
  running = (async () => {
    const entries = await Promise.all(
      (Object.keys(TESTS) as GoogleApi[]).map(async (api) => {
        let r: ApiCheck;
        try {
          r = await classify(await TESTS[api].run(key));
        } catch (e) {
          r = { code: "error", message: String((e as Error)?.message || e) };
        }
        if (r.code === "ok") await recordGoogle(api, TESTS[api].amount);
        return [api, r] as const;
      })
    );
    const check: GoogleCheck = { sig, at: Date.now(), results: Object.fromEntries(entries) as GoogleCheck["results"] };
    // Key sai thì cả 3 đều báo key sai, không cần phân biệt từng API.
    if (keySig((await getSettings()).googleApiKey) === sig) await chrome.storage.local.set({ [STORE_KEY]: check });
    return check;
  })().finally(() => {
    running = null;
    runningSig = "";
  });
  return running;
}

/** Tự kiểm tra khi đổi key, và khi khởi động nếu key hiện tại chưa được kiểm tra. */
export function watchGoogleKey() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    const before = keySig((changes.settings.oldValue as { googleApiKey?: string } | undefined)?.googleApiKey);
    const after = keySig((changes.settings.newValue as { googleApiKey?: string } | undefined)?.googleApiKey);
    if (before === after) return;
    clearTimeout(timer);
    if (!after) chrome.storage.local.remove(STORE_KEY);
    else timer = setTimeout(() => checkGoogle().catch(() => {}), 400);
  });
  Promise.all([getSettings(), chrome.storage.local.get(STORE_KEY)]).then(([s, { [STORE_KEY]: c }]) => {
    const sig = keySig(s.googleApiKey);
    if (sig && (c as GoogleCheck | undefined)?.sig !== sig) checkGoogle().catch(() => {});
  });
}


/** API này có dùng được với key đang lưu không (theo lần kiểm tra gần nhất; chưa kiểm tra thì coi là được). */
export async function googleReady(api: GoogleApi): Promise<boolean> {
  const [s, { [STORE_KEY]: c }] = await Promise.all([getSettings(), chrome.storage.local.get(STORE_KEY)]);
  return apiState(s, c as GoogleCheck | undefined, api) === "ok" || apiState(s, c as GoogleCheck | undefined, api) === "unknown";
}
