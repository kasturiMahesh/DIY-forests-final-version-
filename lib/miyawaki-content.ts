// Content for /about/akira-miyawaki. Everything here is factual and sourced; nothing is invented.
//
// Sources used for this content (not displayed on the page):
//  - English Wikipedia, "Akira Miyawaki" (primary; most biographical and method detail)
//  - Blue Planet Prize (Asahi Glass Foundation), 2006 (15th) laureates page: dates, titles, prize
//  - Earth Hall of Fame Kyoto, 5th inductees: method summary, "over 40 million trees in 1700 locations"
//  - German Wikipedia: birthplace (Nariwa, now Takahashi)
// Note: English Wikipedia gives the Tüxen period as 1956-58 in one section and 1958-60 in another, so the
// page says "in the late 1950s" and "returned to Japan in 1960" instead of exact years.
// TODO: replace with API call in backend pass

export type SlideFit = "cover" | "contain" | "native";

export interface MiyawakiSlide {
  src: string;
  /** What is in the picture (for screen readers). Separate from the caption and credit. */
  alt: string;
  /** Visible caption. */
  caption: string;
  /** Marks method-illustration photos so they are not mistaken for photos of Miyawaki. */
  illustrative?: boolean;
  fit: SlideFit;
  position?: string;
  width: number;
  height: number;
  /** Omit for the site's own photos. */
  credit?: {
    author: string;
    license: "CC BY-SA 4.0";
    licenseUrl: string;
    /** Wikimedia Commons file page, which states the licence and author. */
    sourceUrl: string;
    note?: string;
  };
}

const CC_BY_SA_4 = "https://creativecommons.org/licenses/by-sa/4.0/";
const commons = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;

// Every image: Wikimedia Commons, licence and author read from the file's own Commons metadata,
// all CC BY-SA 4.0, except the first portrait, which was supplied by the site owner (no credit shown).
export const MIYAWAKI_SLIDES: MiyawakiSlide[] = [
  {
    src: "/images/miyawaki/akira-miyawaki-2019.webp",
    alt: "Close-up portrait of an elderly man with a shaved head, wearing a lime-green jacket over a pink shirt.",
    caption: "Dr. Akira Miyawaki in 2019.",
    fit: "contain",
    width: 560,
    height: 752,
  },
  {
    src: "/images/miyawaki/miyawaki-2019-group.webp",
    alt: "A seated elderly man in a lime-green jacket at a table, with four colleagues standing behind him in a room with a window.",
    caption:
      "Dr. Akira Miyawaki with colleagues in 2019 (the photographer's description names Kiyokazu Kasayama, M. R. Hari, Kouto Nakamura and Kazue Fujiwara).",
    fit: "cover",
    position: "50% 25%",
    width: 1600,
    height: 1067,
    credit: {
      author: "BemanHerish",
      license: "CC BY-SA 4.0",
      licenseUrl: CC_BY_SA_4,
      sourceUrl: commons(
        "Prof._Akira_Miyawaki_Mr_Kiyokazu_Kasayama_M_R_Hari_Prof_Kouto_Nakamura_Prof_Kazue_Fujiwara.jpg",
      ),
      note: "Resized.",
    },
  },
  {
    src: "/images/miyawaki/miyawaki-2007-planting.webp",
    alt: "A man in a wide-brimmed hat walking along a path beside palm trees and young plantings, with other people at a tree-planting event behind him.",
    caption:
      "Dr. Akira Miyawaki in 2007, supervising the planting of native trees and vegetation at Kii-Tanabe, as described by the photographer.",
    fit: "native",
    width: 200,
    height: 230,
    credit: {
      author: "Indiana jo",
      license: "CC BY-SA 4.0",
      licenseUrl: CC_BY_SA_4,
      sourceUrl: commons(
        "Potential_natural_vegetation_tree_planting_supervise_Dr.Akira_Miyawaki.jpg",
      ),
      note: "Shown at original size.",
    },
  },
  {
    src: "/images/miyawaki/miyawaki-forest-9-months.webp",
    alt: "A dense stand of young broadleaved trees behind a green wire fence, with one person in a white shirt standing at the lower left.",
    caption: "Illustration of the method: a Miyawaki forest nine months after planting (2019).",
    illustrative: true,
    fit: "cover",
    position: "50% 50%",
    width: 1600,
    height: 756,
    credit: {
      author: "BemanHerish",
      license: "CC BY-SA 4.0",
      licenseUrl: CC_BY_SA_4,
      sourceUrl: commons("Miyawaki_forest_-_9_months_after_planting.jpg"),
      note: "Resized.",
    },
  },
  {
    src: "/images/miyawaki/miyawaki-hanji-farms.webp",
    alt: "Volunteers digging and planting saplings in a cleared field, with trees and a blue sky in the distance.",
    caption:
      "Illustration of the method: volunteers planting 3,300 trees at Hanji Farms on 15 April 2017, as described by the photographer.",
    illustrative: true,
    fit: "cover",
    position: "50% 65%",
    width: 1600,
    height: 1067,
    credit: {
      author: "Greensaviours2016",
      license: "CC BY-SA 4.0",
      licenseUrl: CC_BY_SA_4,
      sourceUrl: commons("Miyawaki_Planting_at_Hanji_Farms.jpg"),
      note: "Resized.",
    },
  },
];

export const MIYAWAKI_FACTS: { label: string; value: string }[] = [
  { label: "Born", value: "29 January 1928, Takahashi, Okayama, Japan" },
  { label: "Died", value: "16 July 2021, aged 93" },
  { label: "Field", value: "Botany and plant ecology (seeds and natural forests)" },
  {
    label: "Education",
    value: "Hiroshima University: diploma in biology (1952), Doctor of Science (1961)",
  },
  {
    label: "Positions",
    value:
      "Professor emeritus, Yokohama National University; director, Japanese Center for International Studies in Ecology",
  },
  { label: "Known for", value: "The Miyawaki Method and the “Miyawaki forests” it inspired" },
];

export const MIYAWAKI_BIOGRAPHY: string[] = [
  "Dr. Akira Miyawaki, a renowned Japanese botanist and plant ecologist, believed in working with nature rather than against it. With a degree in Biology and a Doctorate in Science from Hiroshima University, he developed the Miyawaki Method, which uses diverse native plants grown closely together to restore natural ecosystems.",
  "His vision teaches us that growing a forest is not just about planting trees but about bringing an entire ecosystem back to life. His approach was based on careful observation, scientific research and a deep understanding of local ecosystems. He studied native plant species, soil conditions and climate before beginning any plantation. He was Professor Emeritus at Yokohama National University, Japan. His remarkable contributions to ecological restoration earned him several prestigious honours, including the 2006 Blue Planet Prize, Japan's Purple Ribbon Medal and the Reinhold Tüxen Prize. His vision reminds us that creating a forest is not simply about planting trees; it is about restoring an entire ecosystem and bringing nature back to life.",
];

export const MIYAWAKI_METHOD_INTRO: string[] = [
  "The Miyawaki Method restores native forest by planting many native species, very close together, in a mix modelled on the natural forest of the site. Dr. Miyawaki developed and refined it from the 1970s, after noticing that the trees growing around Japanese temples, shrines and cemeteries, protected for generations by tradition, were relicts of the original forest.",
  "He argued that most Japanese forests were dominated by timber species such as cedar and cypress rather than native vegetation, and calculated that only about 0.06% of the country’s forests were indigenous.",
];

export const MIYAWAKI_STEPS: { title: string; text: string }[] = [
  {
    title: "Survey the site",
    text: "Study the site and work out its potential natural vegetation, using nearby remnants of native forest as a guide.",
  },
  {
    title: "Collect native seeds",
    text: "Gather seeds of many native species, locally or from a comparable setting.",
  },
  {
    title: "Grow seedlings in a nursery",
    text: "Germinate the seeds and raise young seedlings that already have a developed root system, with the symbiotic bacteria and fungi they need.",
  },
  {
    title: "Prepare the soil",
    text: "Where the ground is very degraded, add organic matter or mulch, and where rain is heavy, build planting mounds.",
  },
  {
    title: "Plant densely",
    text: "Plant roughly three to five seedlings per square metre in temperate zones (up to five or ten in Borneo), so the species compete as they would in a natural forest.",
  },
  {
    title: "Mix them at random",
    text: "Distribute the species randomly, as plants grow at the edge of a forest or in a clearing, rather than in rows.",
  },
];

export const MIYAWAKI_AWARDS: { year: string; name: string; note?: string }[] = [
  { year: "1990", name: "Asahi Prize" },
  { year: "1990", name: "Goldene Blume von Rheydt Prize", note: "Germany" },
  { year: "1992", name: "Purple Ribbon Medal", note: "Japanese Government" },
  { year: "1995", name: "Reinhold Tüxen Prize", note: "Germany" },
  { year: "1996", name: "Nikkei Global Environmental Technology Award" },
  {
    year: "2000",
    name: "Order of the Sacred Treasure, Gold and Silver Star",
    note: "Japanese Government",
  },
  { year: "2002", name: "Japan Culture Life Award" },
  { year: "2003", name: "Distinguished Service Award", note: "Ecological Society of Japan" },
  {
    year: "2006",
    name: "Blue Planet Prize",
    note: "Asahi Glass Foundation, for a theory of forest restoration based on potential natural vegetation",
  },
];
