// Downloads the Akira Miyawaki page images from Wikimedia Commons and writes resized WebP files to
// public/images/miyawaki/. Every file here was checked on its Commons page: CC BY-SA 4.0, with the
// author named below (attribution is shown as a caption under each slide on the page).
// Usage: node scripts/miyawaki-images.mjs
import sharp from "sharp";
import fs from "node:fs";

const UA = "DIYForestsBuild/1.0 (local build script)";
const FILES = [
  ["akira-miyawaki-2019", "Akira_Miyawaki_in_2019_cropped.jpg", 720],
  [
    "miyawaki-2019-group",
    "Prof._Akira_Miyawaki_Mr_Kiyokazu_Kasayama_M_R_Hari_Prof_Kouto_Nakamura_Prof_Kazue_Fujiwara.jpg",
    1600,
  ],
  [
    "miyawaki-2007-planting",
    "Potential_natural_vegetation_tree_planting_supervise_Dr.Akira_Miyawaki.jpg",
    200,
  ],
  ["miyawaki-forest-9-months", "Miyawaki_forest_-_9_months_after_planting.jpg", 1600],
  ["miyawaki-hanji-farms", "Miyawaki_Planting_at_Hanji_Farms.jpg", 1600],
];
const api = "https://commons.wikimedia.org/w/api.php";
for (const [out, title, width] of FILES) {
  const q = new URLSearchParams({
    action: "query",
    titles: "File:" + title,
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiextmetadatafilter: "LicenseShortName|Artist",
    format: "json",
    formatversion: "2",
  });
  const info = (await (await fetch(`${api}?${q}`, { headers: { "User-Agent": UA } })).json()).query
    .pages[0].imageinfo[0];
  const lic = info.extmetadata.LicenseShortName.value;
  const artist = info.extmetadata.Artist.value.replace(/<[^>]+>/g, "").trim();
  if (lic !== "CC BY-SA 4.0") throw new Error(`${title}: unexpected licence ${lic}`);
  let buf;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const r = await fetch(info.url, { headers: { "User-Agent": UA } });
    if (r.ok && (r.headers.get("content-type") || "").startsWith("image/")) {
      buf = Buffer.from(await r.arrayBuffer());
      break;
    }
    console.log(`  ${title}: HTTP ${r.status}, retrying in ${attempt * 4}s`);
    await new Promise((res) => setTimeout(res, attempt * 4000));
  }
  if (!buf) throw new Error("could not download " + title);
  await new Promise((res) => setTimeout(res, 1500)); // be polite to Commons
  const res = await sharp(buf)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(`public/images/miyawaki/${out}.webp`);
  console.log(
    out.padEnd(26),
    lic,
    "|",
    artist,
    "|",
    `${res.width}x${res.height}`,
    Math.round(res.size / 1024) + "KB",
  );
}
