// Copies reference images and converts them to right-sized WebP in /public/images.
// Source of truth: ../DIY-forests-version-5-main (read-only).
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const REF = path.resolve("..", "DIY-forests-version-5-main");
const OUT = path.resolve("public", "images");
const T = "assets/trainees";
const AFTER = `${T}/tancy/After Planting-20261008T141329Z-1-001/After Planting`;
const jobs = [
  ["webphoto1.jpeg", "hero.webp", 1200],
  ["4c2a0a97a31a1e8bc7a05a2ee1835eaa636730e5_2400x1800-1024x768.webp", "shubhendu.webp", 1024],
  ["carousel-first-image.png", "course-1.webp", 1400],
  ["WhatsApp Image 2026-10-07 at 4.41.13 PM (1).jpeg", "course-2.webp", 1400],
  ["WhatsApp Image 2026-10-07 at 4.41.13 PM.jpeg", "course-3.webp", 1400],
  ["offline training ima/WhatsApp Image 2026-10-07 at 4.45.08 PM.jpeg", "offline-1.webp", 1400],
  ["offline training ima/WhatsApp Image 2026-10-07 at 4.45.08 PM (1).jpeg", "offline-2.webp", 1400],
  ["offline training ima/WhatsApp Image 2026-10-07 at 4.45.07 PM.jpeg", "offline-3.webp", 1400],
  ["webinar-section-images/WhatsApp Image 2026-10-07 at 5.08.31 PM.jpeg", "webinar-1.webp", 900],
  ["webinar-section-images/WhatsApp Image 2026-10-07 at 5.08.29 PM.jpeg", "webinar-2.webp", 900],
  [
    "webinar-section-images/WhatsApp Image 2026-10-07 at 5.08.31 PM (1).jpeg",
    "webinar-3.webp",
    900,
  ],
  ["webinar-section-images/WhatsApp Image 2026-10-07 at 5.08.30 PM.jpeg", "webinar-4.webp", 900],
  [
    "webinar-section-images/WhatsApp Image 2026-10-07 at 5.08.30 PM (1).jpeg",
    "webinar-5.webp",
    900,
  ],
  ["webinar-section-images/WhatsApp Image 2026-10-07 at 5.12.10 PM.jpeg", "webinar-6.webp", 900],
  [`${T}/tancy/profile.jpeg`, "trainee-tancy.webp", 700],
  [`${T}/brett/brett1.jpeg`, "trainee-brett.webp", 700],
  ...["IMG_6694", "IMG_6737", "IMG_6794", "IMG_6835", "IMG_7014", "IMG_7072"].map((n, i) => [
    `${T}/tancy/Before Planting/${n}.jpeg`,
    `tancy-before-${i + 1}.webp`,
    1400,
  ]),
  ...["IMG_2789", "IMG_3105", "IMG_3507", "IMG_4108"].map((n, i) => [
    `${AFTER}/${n}.jpeg`,
    `tancy-after-${i + 1}.webp`,
    1400,
  ]),
];
// Remote reference images downloaded to public/images/remote-src by hand (curl) first.
const remote = [
  "crash",
  "offline-modal",
  "prog-1",
  "prog-2",
  "prog-3",
  "prog-4",
  "prog-5",
  "prog-6",
  "trainee-maria",
  "trainee-daniel",
];
for (const r of remote) jobs.push([`@remote/${r}`, `${r}.webp`, 1100]);

fs.mkdirSync(OUT, { recursive: true });
for (const [src, dest, w] of jobs) {
  let input;
  if (src.startsWith("@remote/")) {
    const dir = path.resolve("scripts/remote-src");
    const f = fs.readdirSync(dir).find((x) => x.startsWith(src.slice(8) + "."));
    if (!f) {
      console.warn("MISSING remote", src);
      continue;
    }
    input = path.join(dir, f);
  } else input = path.join(REF, src);
  if (!fs.existsSync(input)) {
    console.warn("MISSING", input);
    continue;
  }
  const info = await sharp(input)
    .rotate()
    .resize({ width: w, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(OUT, dest));
  console.log(dest, info.width + "x" + info.height, Math.round(info.size / 1024) + "KB");
}
