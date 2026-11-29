// English: gộp từ điển của từng khu vực (mỗi file đã được kiểm tra đủ khoá so với bản tiếng Việt).
import background from "./background";
import common from "./common";
import content from "./content";
import guide from "./guide";
import review from "./review";
import settings from "./settings";
import vocab from "./vocab";

export default { ...common, ...settings, ...content, ...vocab, ...review, ...guide, ...background } as Record<string, string>;
