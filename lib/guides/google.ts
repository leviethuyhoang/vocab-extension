// Hướng dẫn lấy API key Google Cloud Translation cho người dùng phổ thông.
// Link đi thẳng tới đúng trang trong Google Cloud Console để bớt phải tìm menu.
import type { Guide } from "./index";

const google: Guide = {
  provider: "google",
  introKeys: ["guide.google.intro1", "guide.google.intro2"],
  needKeys: ["guide.google.need1", "guide.google.need2", "guide.google.need3"],
  steps: [
    {
      id: "signin",
      titleKey: "guide.google.s1.title",
      bodyKeys: ["guide.google.s1.b1", "guide.google.s1.b2"],
      links: [{ labelKey: "guide.google.s1.link", url: "https://console.cloud.google.com/" }],
      tipKey: "guide.google.s1.tip",
    },
    {
      id: "project",
      titleKey: "guide.google.s2.title",
      bodyKeys: ["guide.google.s2.b1", "guide.google.s2.b2", "guide.google.s2.b3"],
      links: [{ labelKey: "guide.google.s2.link", url: "https://console.cloud.google.com/projectcreate" }],
    },
    {
      id: "billing",
      titleKey: "guide.google.s3.title",
      bodyKeys: ["guide.google.s3.b1", "guide.google.s3.b2", "guide.google.s3.b3"],
      links: [{ labelKey: "guide.google.s3.link", url: "https://console.cloud.google.com/billing" }],
      warnKey: "guide.google.s3.warn",
    },
    {
      id: "enable",
      titleKey: "guide.google.s4.title",
      bodyKeys: ["guide.google.s4.b1", "guide.google.s4.b2", "guide.google.s4.b3"],
      links: [
        { labelKey: "guide.google.s4.link", url: "https://console.cloud.google.com/apis/library/translate.googleapis.com" },
        { labelKey: "guide.google.s4.linkTts", url: "https://console.cloud.google.com/apis/library/texttospeech.googleapis.com" },
        { labelKey: "guide.google.s4.linkStt", url: "https://console.cloud.google.com/apis/library/speech.googleapis.com" },
      ],
      tipKey: "guide.google.s4.tip",
    },
    {
      id: "create-key",
      titleKey: "guide.google.s5.title",
      bodyKeys: ["guide.google.s5.b1", "guide.google.s5.b2"],
      links: [{ labelKey: "guide.google.s5.link", url: "https://console.cloud.google.com/apis/credentials" }],
      warnKey: "guide.google.s5.warn",
    },
    {
      id: "restrict",
      titleKey: "guide.google.s6.title",
      bodyKeys: ["guide.google.s6.b1", "guide.google.s6.b2"],
      links: [{ labelKey: "guide.google.s6.link", url: "https://console.cloud.google.com/apis/credentials" }],
      optional: true,
    },
    {
      id: "budget",
      titleKey: "guide.google.s7.title",
      bodyKeys: ["guide.google.s7.b1", "guide.google.s7.b2"],
      links: [{ labelKey: "guide.google.s7.link", url: "https://console.cloud.google.com/billing/budgets" }],
      optional: true,
    },
    {
      id: "paste",
      titleKey: "guide.google.s8.title",
      bodyKeys: ["guide.google.s8.b1"],
      pasteKey: true,
    },
  ],
  faq: [
    { qKey: "guide.google.faq1.q", aKey: "guide.google.faq1.a" },
    { qKey: "guide.google.faq2.q", aKey: "guide.google.faq2.a" },
    { qKey: "guide.google.faq3.q", aKey: "guide.google.faq3.a" },
    { qKey: "guide.google.faq4.q", aKey: "guide.google.faq4.a" },
    { qKey: "guide.google.faq5.q", aKey: "guide.google.faq5.a" },
  ],
  docsUrl: "https://cloud.google.com/translate/docs/setup",
};

export default google;
