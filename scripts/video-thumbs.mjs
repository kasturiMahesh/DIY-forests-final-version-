// Downloads official YouTube thumbnails for the Forest Creation Tutorials playlists (English, Hindi,
// Punjabi) and writes right-sized 16:9 WebP files to public/images/videos/<id>.webp.
// Also checks each YouTube ID against oEmbed and reports any title that differs from the data file.
// Usage: node scripts/video-thumbs.mjs [--force]   (skips thumbnails that already exist)
import sharp from "sharp";
import fs from "node:fs";

const force = process.argv.includes("--force");
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "")
  .slice(7)
  .split(",")
  .filter(Boolean);
// Larger files for the featured slot (Ch:1 of each language) and the webinar-page trailer.
const FEATURED = new Set(["video-1", "video-2", "hi-1", "pa-1"]);
const OUT = "public/images/videos";
// [file id, youtube id, expected title]
const ENTRIES = [
  ["video-1", "8xEZv7Pbes0", "Trailer | Forest Creation Tutorials | English"],
  [
    "video-2",
    "cljOD7vb2lk",
    "Ch:1 | Introduction to Forest Creation Series | Forest Creation Tutorials | English",
  ],
  [
    "video-3",
    "tkfTIci6ZiE",
    "Ch:2 | Forest Survey and Species List | Forest Creation Tutorials | English",
  ],
  [
    "video-4",
    "p_BHjmh2zlw",
    "Ch:3 | Nursery Setup and Procurement of Species | Forest Creation Tutorials | English",
  ],
  ["video-5", "_F5S7hzB8Xk", "Ch:4 | Site Readiness Check | Forest Creation Tutorials | English"],
  [
    "video-6",
    "g0Y9WbsQL-c",
    "Ch:5 | Forest Design Guidelines| Forest Creation Tutorials | English",
  ],
  [
    "video-7",
    "CD7knPkLDLo",
    "Ch:6 | Soil Test and Preparation | Forest Creation Tutorials | English",
  ],
  [
    "video-8",
    "Xq9aWUsijOQ",
    "Ch:7 | Soil Microbiology: Jeevamrut/ Compost Tea | Forest Creation Tutorials | English",
  ],
  [
    "video-9",
    "Zzg4MO1ilqE",
    "Ch:8 | Plantation and Execution | Forest Creation Tutorials | English",
  ],
  ["video-10", "avFcpMfkkCY", "Ch:9 | Bill of Materials | Forest Creation Tutorials | English"],
  ["video-11", "De-QPlmFOmY", "Ch:10 | Maintenance | Forest Creation Tutorials | English"],
  ["video-12", "8rizP4kmbsQ", "Ch:11 | Growth Monitoring | Forest Creation Tutorials | English"],
  [
    "hi-1",
    "_fnBXhOkNIY",
    "Ch: 1 | Introduction to the Forest Creation Series | Forest Creation Tutorial | Hindi",
  ],
  [
    "hi-2",
    "xKh0-_pjre8",
    "Ch:2 | Forest Survey and Species Listing | Forest Creation Tutorial | Hindi",
  ],
  [
    "hi-3",
    "w2ux4i1lWs0",
    "Ch:3 | Establishing a Nursery and Procuring Species | Forest Creation Tutorial | Hindi",
  ],
  ["hi-4", "zrRrTOj7GfY", "Ch:4 | साइट की तैयारी एवं प्रारंभिक जांच | जंगल निर्माण टुटोरिअल | हिंदी"],
  ["hi-5", "bPoHplafkpI", "Ch:5 | जंगल डिजाइन दिशानिर्देश | जंगल निर्माण टुटोरिअल | हिंदी"],
  ["hi-6", "OivNnyeylEE", "Ch:6 | Soil Testing and Preparation | Forest Building Tutorial | Hindi"],
  [
    "hi-7",
    "q3Ij4k6uhq4",
    "Ch:7 | Soil Microbiology (Jeevamrit) | Forest Building Tutorial | Hindi",
  ],
  ["hi-8", "vdeiR5HwcZQ", "Ch:8 | Tree Planting and Management | Forest Creation Tutorial | Hindi"],
  ["hi-9", "PRIcbc17ekY", "Ch:9 | Bill of Materials and Budget | Forest Creation Tutorial | Hindi"],
  ["hi-10", "z3B1lK4DyBM", "Ch:10 | जंगल रखरखाव | जंगल निर्माण टुटोरिअल | हिंदी"],
  [
    "hi-11",
    "EJOKW3_wmrc",
    "Ch:11 | Standards for Growth Monitoring | Forest Creation Tutorial | Hindi",
  ],
  [
    "pa-1",
    "i8GUtDctAAg",
    "Ch:1 | Introduction to Forest Creation Series | Forest Creation Tutorials | Punjabi",
  ],
  [
    "pa-2",
    "PyF_pB8A8NI",
    "Ch:2 | Forest Survey and Species List | Forest Creation Tutorials | Punjabi",
  ],
  [
    "pa-3",
    "iuDctIRuBBs",
    "Ch:3 | Nursery Setup and Procurement of Species | Forest Creation Tutorials | Punjabi",
  ],
  ["pa-4", "zxOivUAb61s", "Ch:4 | Site Readiness Check | Forest Creation Tutorials | Punjabi"],
  ["pa-5", "P9ewsZikqcI", "Ch:5 | Forest Design Guidelines| Forest Creation Tutorials | Punjabi"],
  ["pa-6", "8QIuXdijCoU", "Ch:6 | Soil Preparation | Forest Creation Tutorials | Punjabi"],
  [
    "pa-7",
    "XJ65XPNIn7o",
    "Ch:7 | Soil Microbiology: Jeevamrut/ Compost Tea | Forest Creation Tutorials | Punjabi",
  ],
  ["pa-8", "rNPHoZ4ngPQ", "Ch:8 | Plantation and Execution | Forest Creation Tutorials | Punjabi"],
  ["pa-9", "YOmL0Lol3OY", "Ch:9 | Bill of Materials | Forest Creation Tutorials | Punjabi"],
  ["pa-10", "xcnA9ni4uig", "Ch:10 | Maintenance | Forest Creation Tutorials | Punjabi"],
  ["pa-11", "TcMam1ZQLHM", "Ch:11 | Growth Monitoring | Forest Creation Tutorials | Punjabi"],
];

fs.mkdirSync(OUT, { recursive: true });
for (const [fileId, id, expected] of ENTRIES) {
  if (only.length && !only.includes(fileId)) continue;
  const o = await fetch(
    `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`,
  );
  const meta = o.ok ? await o.json() : null;
  const titleNote = !meta
    ? `oEmbed ${o.status}`
    : meta.title === expected
      ? "title OK"
      : `TITLE DIFFERS on YouTube: ${JSON.stringify(meta.title)}`;
  const file = `${OUT}/${fileId}.webp`;
  if (fs.existsSync(file) && !force) {
    console.log(fileId.padEnd(11), id, "exists |", titleNote);
    continue;
  }
  let buf = null,
    kind = "";
  for (const name of ["maxresdefault", "hqdefault"]) {
    const r = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`);
    if (r.ok) {
      buf = Buffer.from(await r.arrayBuffer());
      kind = name;
      if (name === "maxresdefault" && buf.length < 5000) {
        buf = null;
        continue;
      }
      break;
    }
  }
  if (!buf) {
    console.log(fileId.padEnd(11), id, "NO THUMBNAIL |", titleNote);
    continue;
  }
  let img = sharp(buf);
  const m = await img.metadata();
  // hqdefault is 4:3 with letterbox bars: crop to the 16:9 picture area
  if (kind === "hqdefault")
    img = img.extract({
      left: 0,
      top: Math.round((m.height - (m.width * 9) / 16) / 2),
      width: m.width,
      height: Math.round((m.width * 9) / 16),
    });
  const info = await img
    .resize({
      width: FEATURED.has(fileId) ? 960 : 640,
      withoutEnlargement: true,
    })
    .webp({ quality: 78 })
    .toFile(file);
  console.log(
    fileId.padEnd(11),
    id,
    kind,
    `${info.width}x${info.height}`,
    Math.round(info.size / 1024) + "KB |",
    titleNote,
  );
}
