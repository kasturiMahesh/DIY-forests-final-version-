// Content for /about/akira-miyawaki. Everything here is factual and sourced; nothing is invented.
//
// Sources (also listed at the bottom of the page):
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
  credit: {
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
// all CC BY-SA 4.0. The site's own photography is not used here.
export const MIYAWAKI_SLIDES: MiyawakiSlide[] = [
  {
    src: "/images/miyawaki/akira-miyawaki-2019.webp",
    alt: "Close-up portrait of an elderly man with a shaved head, wearing a lime-green jacket over a pink shirt.",
    caption: "Akira Miyawaki in 2019.",
    fit: "contain",
    width: 540,
    height: 720,
    credit: {
      author: "BemanHerish",
      license: "CC BY-SA 4.0",
      licenseUrl: CC_BY_SA_4,
      sourceUrl: commons("Akira_Miyawaki_in_2019_cropped.jpg"),
      note: "Cropped by the photographer from the group photo shown next; resized for this page.",
    },
  },
  {
    src: "/images/miyawaki/miyawaki-2019-group.webp",
    alt: "A seated elderly man in a lime-green jacket at a table, with four colleagues standing behind him in a room with a window.",
    caption:
      "Akira Miyawaki with colleagues in 2019 (the photographer's description names Kiyokazu Kasayama, M. R. Hari, Kouto Nakamura and Kazue Fujiwara).",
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
      note: "Resized for this page.",
    },
  },
  {
    src: "/images/miyawaki/miyawaki-2007-planting.webp",
    alt: "A man in a wide-brimmed hat walking along a path beside palm trees and young plantings, with other people at a tree-planting event behind him.",
    caption:
      "Akira Miyawaki in 2007, supervising the planting of native trees and vegetation at Kii-Tanabe, as described by the photographer.",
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
      note: "Shown at its original (small) size.",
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
      note: "Resized for this page.",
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
      note: "Resized for this page.",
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
  { label: "Known for", value: "The Miyawaki method and the “Miyawaki forests” it inspired" },
];

export const MIYAWAKI_BIOGRAPHY: string[] = [
  "Akira Miyawaki was a Japanese botanist and plant ecologist who specialised in seeds and natural forests. He was born on 29 January 1928 in what is now Takahashi, in Okayama Prefecture, and died on 16 July 2021, aged 93. He is best known for the forest-restoration method that bears his name.",
  "He studied biology at Hiroshima University, graduating in 1952 and earning a Doctor of Science there in 1961. In the late 1950s he worked in Germany as a visiting researcher under the vegetation scientist Reinhold Tüxen, who headed the Federal Institute for Vegetation Mapping, studying “potential natural vegetation”: the plant cover that would grow on a site if human influence stopped. He returned to Japan in 1960.",
  "Back in Japan he applied those mapping methods across the country. He recorded fragments of ancient forest that survive around temples and shrines and inventoried more than 10,000 sites, producing maps of existing and of potential natural vegetation that are still used in research and land-use planning. His vegetation surveys from 1980 to 1990 were compiled into a ten-volume, 6,000-page study of Japan’s vegetation.",
  "His career was based at Yokohama National University: researcher from 1961, associate professor from 1962 and, from 1973, founding professor of its Institute of Environmental Science and Technology, which he directed from 1985 to 1993. From 1993 he was professor emeritus there and director of the Japanese Center for International Studies in Ecology. He became an honorary member of the International Association for Vegetation Science in 1997.",
  "His first large plantings came in the early 1970s, when Nippon Steel, whose earlier conventional tree plantings at its Oita steelworks had died, turned to his work; the company went on to plant forests at other steel mills. Over his career he and his colleagues created protective forests at more than 1,300 sites in Japan, and he advised on plantings at about 1,700 locations in and outside Japan, with some 40 million trees planted in cooperation with businesses, governments, organisations and citizens.",
  "His book with Elgene O. Box, The Healing Power of Forests: The Philosophy Behind Restoring Earth’s Balance with Native Trees (Kosei Publishing, 1996), is one of his publications in English.",
];

export const MIYAWAKI_METHOD_INTRO: string[] = [
  "The Miyawaki method restores native forest by planting many native species, very close together, in a mix modelled on the natural forest of the site. Miyawaki developed and refined it from the 1970s, after noticing that the trees growing around Japanese temples, shrines and cemeteries, protected for generations by tradition, were relicts of the original forest.",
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

export const MIYAWAKI_CLAIMS: string[] = [
  "Miyawaki claimed that this approach produces a dense, protective pioneer forest in 20 to 30 years, where natural succession would need about 200 years in temperate Japan and 300 to 500 years in the tropics.",
  "He tested it on industrial sites, coastlines and slopes in Japan and in the tropics, including Thailand, the Brazilian Amazon and Chile. In 1998 he led a programme along the Great Wall of China, dominated by Mongolian oak, in which about 4,000 people planted 400,000 trees. His work also formed the basis of the “tiny forest” idea: small, densely planted urban plots of native trees.",
];

export const MIYAWAKI_CRITICISM: string[] = [
  "Starting a Miyawaki forest is expensive: nursery work, soil preparation and dense planting have been put at around €3,000 per 100 m².",
  "Some critics question whether a man-made forest can match one that develops naturally, and argue that the method can overlook site-specific ecological niches, be used for corporate greenwashing, and reinforce the idea that primary forest can be recreated quickly and easily.",
  "Results also vary. A 2000 trial in Sardinia, on ground where conventional reforestation had failed, found high plant biodiversity two and eleven years after planting, but between 61% and 84% of the newly planted trees had died by twelve years.",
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

export const MIYAWAKI_SOURCES: { label: string; url: string; note?: string }[] = [
  {
    label: "Wikipedia: Akira Miyawaki",
    url: "https://en.wikipedia.org/wiki/Akira_Miyawaki",
    note: "Biography, method, results, criticism and the awards list. Text adapted and paraphrased.",
  },
  {
    label: "Blue Planet Prize, 2006 (15th) laureates, Asahi Glass Foundation",
    url: "https://www.af-info.or.jp/en/blueplanet/list-2006.html",
    note: "Dates, positions and the 2006 prize.",
  },
  {
    label: "Earth Hall of Fame Kyoto: the 5th inductees, Akira Miyawaki",
    url: "https://www.pref.kyoto.jp/earth-kyoto/en/inductees/5.html",
    note: "Summary of the method and the number of trees and locations.",
  },
  {
    label: "Wikipedia (German): Akira Miyawaki",
    url: "https://de.wikipedia.org/wiki/Akira_Miyawaki",
    note: "Place of birth.",
  },
];
