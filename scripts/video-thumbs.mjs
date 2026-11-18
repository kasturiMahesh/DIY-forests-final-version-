// Downloads official YouTube thumbnails for the Forest Creation Tutorials playlist and writes
// right-sized 16:9 WebP files to public/images/videos/video-<order>.webp.
// Also checks each ID against YouTube oEmbed so a wrong ID fails loudly.
import sharp from "sharp";
import fs from "node:fs";

const IDS = [
  "8xEZv7Pbes0",
  "cljOD7vb2lk",
  "tkfTIci6ZiE",
  "p_BHjmh2zlw",
  "_F5S7hzB8Xk",
  "g0Y9WbsQL-c",
  "CD7knPkLDLo",
  "Xq9aWUsijOQ",
  "Zzg4MO1ilqE",
  "avFcpMfkkCY",
  "De-QPlmFOmY",
  "8rizP4kmbsQ",
];
fs.mkdirSync("public/images/videos", { recursive: true });
for (const [i, id] of IDS.entries()) {
  const o = await fetch(
    `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`,
  );
  const meta = o.ok ? await o.json() : null;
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
    console.log(i + 1, id, "NO THUMB", o.status);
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
    .resize({ width: i === 0 ? 960 : 640, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toFile(`public/images/videos/video-${i + 1}.webp`);
  console.log(
    i + 1,
    id,
    o.status,
    kind,
    `${info.width}x${info.height}`,
    Math.round(info.size / 1024) + "KB",
    "|",
    meta?.title,
  );
}
