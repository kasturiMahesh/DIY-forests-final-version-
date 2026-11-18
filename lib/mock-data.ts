// Sample data read verbatim from the reference site. Shaped like future API responses.
// TODO: replace with API call in backend pass (every export in this file).
import type { Program, Review, Trainee, Video, Webinar, WebinarResource } from "./types";

const IMG = "/images";
const T = `${IMG}/tancy`;

export const WEBINAR: Webinar = {
  title: "Monthly Webinar",
  startsAt: "2026-12-15T18:30:00", // reference had 2026-10-13 (now past); moved ~4 weeks out from 2026-11-18
  price: 149,
  format: "Live Online",
  seatsTotal: 40,
  seatsLeft: 12,
  thumbnail: { src: `${IMG}/crash.webp`, alt: "Native forest restoration work in Tunisia" },
};

export const WEBINAR_RESOURCES: WebinarResource[] = [
  {
    title: "Understanding the Miyawaki Method",
    label: "Method",
    description: "A simple introduction to the approach behind native forest creation.",
    image: `${IMG}/webinar-1.webp`,
    alt: "Afforestt forested hillside with the words Create a Forest",
  },
  {
    title: "Choosing Native Species",
    label: "Planning",
    description: "Explore how local plant life can inform the planning of a native forest.",
    image: `${IMG}/webinar-2.webp`,
    alt: "Established forest planting in Indiana, US",
  },
  {
    title: "Preparing the Soil",
    label: "Site preparation",
    description: "A look at the ground conditions considered before planting begins.",
    image: `${IMG}/webinar-3.webp`,
    alt: "Rows of seedlings on a prepared planting site",
  },
  {
    title: "Planting a Dense Forest",
    label: "Planting",
    description: "An introduction to how a planting plan comes together on site.",
    image: `${IMG}/webinar-4.webp`,
    alt: "Dense native forest surrounding a path",
  },
  {
    title: "From Barren Land to Forest",
    label: "Forest growth",
    description: "See forest growth represented across different stages of a site.",
    image: `${IMG}/webinar-5.webp`,
    alt: "Established Afforestt forest growth with training text on the image",
  },
  {
    title: "Maintaining a Young Forest",
    label: "After planting",
    description: "An introduction to care after a young forest has been planted.",
    image: `${IMG}/webinar-6.webp`,
    alt: "Seedlings planted across an industrial campus with site information",
  },
];

export const TRAINEES: Trainee[] = [
  {
    name: "Tancy Arron-Walker",
    type: "Online Trainee",
    project: "Indiana 10,000 Trees",
    projectLabel: "Project",
    projectIntro:
      "Explore the supplied project images below, organized into before- and after-planting views.",
    image: `${IMG}/trainee-tancy.webp`,
    imageAlt: "Tancy Arron-Walker",
    beforePlantingImages: [1, 2, 3, 4, 5, 6].map((n) => `${T}-before-${n}.webp`),
    afterPlantingImages: [1, 2, 3, 4].map((n) => `${T}-after-${n}.webp`),
    links: [
      {
        label: "View on Instagram",
        url: "https://www.instagram.com/candycreekfarm?stkn=dHljczJ0c20xZXdu",
      },
      {
        label: "View Project Photos",
        url: "https://drive.google.com/drive/folders/1o046RypscMO9pEspahbkPFycvXCOGCA0",
      },
    ],
  },
  {
    name: "Brett Krause",
    type: "Online Trainee",
    project: "Forest Restoration Work",
    projectLabel: "Work",
    image: `${IMG}/trainee-brett.webp`,
    imageAlt: "Brett Krause",
    links: [{ label: "View Work", url: "https://www.facebook.com/reel/952851422536857" }],
  },
  {
    name: "Maria Silva",
    city: "Sao Paulo",
    country: "Brazil",
    role: "DIY Forests Trainee",
    image: `${IMG}/trainee-maria.webp`,
    demo: true,
  },
  {
    name: "Daniel Okafor",
    city: "Lagos",
    country: "Nigeria",
    role: "Native Forest Trainee",
    image: `${IMG}/trainee-daniel.webp`,
    demo: true,
  },
];

export const PROGRAMS: Program[] = [
  {
    loc: "Springfield, Massachusetts",
    title: "Linear Urban Forests",
    desc: "Reimagining American streets as native forests.",
    image: `${IMG}/prog-1.webp`,
    imageAlt: "Linear urban forest project in Springfield, Massachusetts",
    url: "https://afforestt.com/linear-urban-forests-reimagining-american-streets-as-native-forests/",
  },
  {
    loc: "Lesser Caucasus, Armenia",
    title: "Sub-Alpine Restoration",
    desc: "Restoring degraded ski slopes and mountain landscapes.",
    image: `${IMG}/prog-2.webp`,
    imageAlt: "Afforestt restoration work in Armenia's Lesser Caucasus",
    url: "https://afforestt.com/restoring-sub-alpine-ski-slopes-of-the-lesser-caucasus/",
  },
  {
    loc: "San Miguel de Allende, Mexico",
    title: "The Encinos",
    desc: "Building a native forest within a growing community.",
    image: `${IMG}/prog-3.webp`,
    imageAlt: "The Encinos native forest project in Mexico",
    url: "https://afforestt.com/the-encinos-of-mexico-building-a-native-forest-in-san-miguel-de-allende/",
  },
  {
    loc: "Tunisia",
    title: "Forests of the Mediterranean",
    desc: "Growing native forests and sharing restoration knowledge.",
    image: `${IMG}/prog-4.webp`,
    imageAlt: "Afforestt's Mediterranean forest work in Tunisia",
    url: "https://afforestt.com/forests-of-the-mediterranean-afforestt-in-tunisia/",
  },
  {
    loc: "Jodhpur, Rajasthan",
    title: "Soil Restoration in the Thar",
    desc: "Restoring desert soil with native grasses and millets.",
    image: `${IMG}/prog-5.webp`,
    imageAlt: "Afforestt soil restoration project in Rajasthan",
    url: "https://afforestt.com/soil-restoration-in-the-thar-desert-using-millets-grasses/",
  },
  {
    loc: "Rajasthan, India",
    title: "Maruvan",
    desc: "A living demonstration site for desert restoration.",
    image: `${IMG}/prog-6.webp`,
    imageAlt: "Afforestt forest restoration in the Rajasthan desert",
    url: "https://afforestt.com/maruvan/",
  },
];

export const REVIEWS: Review[] = [
  {
    name: "Shreya Pareek",
    role: "Trainee",
    initials: "SP",
    color: "#493631",
    stars: 5,
    quote:
      "The training was very beneficial. I learnt so much and implemented the learnings to create my very own tiny patch of forest in my city. Thank you for the guidance.",
  },
  {
    name: "Arvind Menon",
    role: "In-depth Training, Kochi",
    initials: "AM",
    color: "#A5644B",
    stars: 5,
    quote:
      "Two Friday evenings were all it took to actually understand soil prep and species selection, not just watch it happen. Worth every rupee.",
  },
  {
    name: "Neha Chawla",
    role: "Offline Workshop batch, Dehradun",
    initials: "NC",
    color: "#80564A",
    stars: 5,
    quote:
      "Five days on-site with the team taught me more than a year of reading could. The food and stay being handled meant I could focus entirely on learning.",
  },
  {
    name: "Vikram Suri",
    role: "Crash Course, Jaipur",
    initials: "VS",
    color: "#B8755B",
    stars: 4,
    quote:
      "Booked the crash course on a whim before a Friday evening. Two hours in, I had a clear plan for the space behind my house.",
  },
];

export const TRAINER = {
  name: "Shubhendu Sharma",
  image: `${IMG}/shubhendu.webp`,
  imageAlt: "Shubhendu Sharma, founder of Afforestt",
  bio: "Shubhendu Sharma trained directly under Dr. Akira Miyawaki and turned his forest-making method into a replicable system. He founded Afforestt, which has built hundreds of dense native forests across the world, from backyards to industrial sites. A TED Fellow, he is a leading global voice in urban afforestation.",
  meta: "Industrial Engineer • Eco-entrepreneur • TED Fellow",
  milestones: [
    { year: "2008", text: "Met Akira Miyawaki" },
    { year: "2009", text: "Worked with Miyawaki's team" },
    { year: "2011", text: "Founded Afforestt" },
  ],
  tedUrl: "https://www.ted.com/speakers/shubhendu_sharma",
};

// Afforestt "Forest Creation Tutorials" playlist, in playlist order. Titles are verbatim.
// Durations for Ch:7-11 are unknown, so they are omitted (no badge is rendered for them).
// TODO: replace with API call in backend pass
export const VIDEOS: Video[] = [
  {
    id: "video-1",
    title: "Trailer | Forest Creation Tutorials | English",
    youtubeId: "8xEZv7Pbes0",
    durationLabel: "0:24",
    featured: true,
  },
  {
    id: "video-2",
    title: "Ch:1 | Introduction to Forest Creation Series | Forest Creation Tutorials | English",
    youtubeId: "cljOD7vb2lk",
    durationLabel: "10:28",
    featured: false,
  },
  {
    id: "video-3",
    title: "Ch:2 | Forest Survey and Species List | Forest Creation Tutorials | English",
    youtubeId: "tkfTIci6ZiE",
    durationLabel: "16:40",
    featured: false,
  },
  {
    id: "video-4",
    title: "Ch:3 | Nursery Setup and Procurement of Species | Forest Creation Tutorials | English",
    youtubeId: "p_BHjmh2zlw",
    durationLabel: "24:27",
    featured: false,
  },
  {
    id: "video-5",
    title: "Ch:4 | Site Readiness Check | Forest Creation Tutorials | English",
    youtubeId: "_F5S7hzB8Xk",
    durationLabel: "19:06",
    featured: false,
  },
  {
    id: "video-6",
    title: "Ch:5 | Forest Design Guidelines| Forest Creation Tutorials | English",
    youtubeId: "g0Y9WbsQL-c",
    durationLabel: "7:01",
    featured: false,
  },
  {
    id: "video-7",
    title: "Ch:6 | Soil Test and Preparation | Forest Creation Tutorials | English",
    youtubeId: "CD7knPkLDLo",
    durationLabel: "28:51",
    featured: false,
  },
  {
    id: "video-8",
    title: "Ch:7 | Soil Microbiology: Jeevamrut/ Compost Tea | Forest Creation Tutorials | English",
    youtubeId: "Xq9aWUsijOQ",
    featured: false,
  },
  {
    id: "video-9",
    title: "Ch:8 | Plantation and Execution | Forest Creation Tutorials | English",
    youtubeId: "Zzg4MO1ilqE",
    featured: false,
  },
  {
    id: "video-10",
    title: "Ch:9 | Bill of Materials | Forest Creation Tutorials | English",
    youtubeId: "avFcpMfkkCY",
    featured: false,
  },
  {
    id: "video-11",
    title: "Ch:10 | Maintenance | Forest Creation Tutorials | English",
    youtubeId: "De-QPlmFOmY",
    featured: false,
  },
  {
    id: "video-12",
    title: "Ch:11 | Growth Monitoring | Forest Creation Tutorials | English",
    youtubeId: "8rizP4kmbsQ",
    featured: false,
  },
];
