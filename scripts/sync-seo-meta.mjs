import fs from "node:fs";

const DB_URL = "https://night-guide-stats-default-rtdb.asia-southeast1.firebasedatabase.app";
const NODE_PATH = "nightGuideVenues";
const HTML_PATH = "index.html";

const BASE_NAMES = [
  "홍대",
  "이태원",
  "강남",
  "인계동",
  "구디별밤",
  "토토가",
  "강서 호박나이트",
  "대전 세븐나이트",
  "대전 원나이트",
  "부산 물나이트",
  "부산 아시아드나이트",
  "대구 룰루랄라나이트",
  "대구 바밤바나이트",
  "영등포 터미널나이트",
  "부천 고래나이트",
  "천안 스타나이트",
  "천안 코리아나이트",
  "청주 돈텔마마나이트",
  "충주 호박나이트",
  "평택 호박나이트"
];

const REGION_ONLY = new Set(["홍대", "이태원", "강남", "인계동"]);

function pickVenueName(item) {
  if (!item || typeof item !== "object") return "";
  if (item.hidden === true || item.deleted === true) return "";
  const raw =
    item.name ??
    item.title ??
    item.venueName ??
    item.storeName ??
    item.shopName ??
    "";
  return typeof raw === "string" ? raw.trim() : "";
}

function extractNames(data) {
  if (!data || typeof data !== "object") return [];
  const list = Array.isArray(data) ? data : Object.values(data);

  const objectNames = list.map(pickVenueName).filter(Boolean);
  if (objectNames.length > 0) return objectNames;

  if (!Array.isArray(data)) {
    for (const key of ["items", "list", "venues", "data"]) {
      const inner = data[key];
      if (inner && typeof inner === "object") {
        const innerList = Array.isArray(inner) ? inner : Object.values(inner);
        const innerNames = innerList.map(pickVenueName).filter(Boolean);
        if (innerNames.length > 0) return innerNames;
      }
    }
  }

  if (list.length > 0 && list.every((v) => typeof v === "string")) {
    return list.map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function formatVenueName(name) {
  return name.replace(/\s+/g, " ").trim().replace(/\s+나이트(?=\s|$)/g, "나이트");
}

function makeCoreKey(name) {
  const compact = name.replace(/\s+/g, "").toLowerCase();
  const stripped = compact.replace(/^클럽|클럽$/g, "").replace(/나이트$/g, "");
  return stripped.length >= 2 && !REGION_ONLY.has(stripped) ? stripped : compact;
}

const url = `${DB_URL}/${NODE_PATH}.json`;
const res = await fetch(url);
if (!res.ok) {
  const body = await res.text().catch(() => "");
  throw new Error(`RTDB 읽기 실패: ${res.status} ${res.statusText} ${body}`);
}

const data = await res.json();
if (!data) {
  throw new Error(`${url} 응답이 비어 있습니다(null). DB 경로가 맞는지 확인하세요.`);
}

const fbNames = extractNames(data);
console.log(`조회된 DB 업소명 수: ${fbNames.length}`);

if (fbNames.length === 0) {
  const topKeys = Array.isArray(data)
    ? `Array(${data.length})`
    : Object.keys(data).slice(0, 10);
  const firstVal = Array.isArray(data) ? data[0] : Object.values(data)[0];
  console.log("최상위 키:", topKeys);
  if (firstVal && typeof firstVal === "object") {
    console.log("첫 항목 필드 키:", Object.keys(firstVal));
  }
  throw new Error("업소명 필드를 찾지 못했습니다. 위 로그의 키 이름을 확인해 주세요.");
}

const html = fs.readFileSync(HTML_PATH, "utf8");
const ldRe = /(<script\s+id="jsonld-guide"\s+type="application\/ld\+json">\s*)([\s\S]*?)(\s*<\/script>)/;
const match = html.match(ldRe);
if (!match) {
  throw new Error(`id="jsonld-guide" 태그를 찾을 수 없습니다 (${HTML_PATH}).`);
}

const jsonLd = JSON.parse(match[2]);
const appNode = jsonLd["@graph"]?.[0];
if (!appNode) {
  throw new Error("JSON-LD @graph[0] 노드가 없습니다.");
}

const mergedNames = [];
const seen = new Set();
for (const rawName of [...fbNames, ...BASE_NAMES]) {
  const formatted = formatVenueName(rawName);
  const key = makeCoreKey(formatted);
  if (!seen.has(key)) {
    seen.add(key);
    mergedNames.push(formatted);
  }
}

appNode.mentions = mergedNames.map((name) => ({ "@type": "Organization", name }));

const nextJsonText = JSON.stringify(jsonLd, null, 2);
const nextHtml = html.replace(ldRe, (_, open, _old, close) => `${open}${nextJsonText}${close}`);

fs.writeFileSync(HTML_PATH, nextHtml, "utf8");
console.log(`반영 완료 (DB ${fbNames.length}개 + 고정 ${BASE_NAMES.length}개 → 중복제거 ${mergedNames.length}개)`);
