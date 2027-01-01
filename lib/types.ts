// Shapes mirror what a future API would return.
export type Currency = "INR" | "USD";

export interface GalleryImage {
  src: string;
  alt: string;
}

export interface Webinar {
  title: string;
  /** ISO-8601 local date-time; see webinar-data.js in the reference. */
  startsAt: string;
  price: number;
  format: string;
  seatsTotal: number;
  seatsLeft: number;
  thumbnail: GalleryImage;
}

export interface WebinarResource {
  title: string;
  label: string;
  description: string;
  image: string;
  alt: string;
}

export interface TraineeLink {
  label: string;
  url: string;
}

export interface Trainee {
  name: string;
  type?: string;
  role?: string;
  project?: string;
  projectLabel?: string;
  projectIntro?: string;
  city?: string;
  country?: string;
  image: string;
  imageAlt?: string;
  demo?: boolean;
  /** A short biography, shown in the profile. */
  bio?: string;
  beforePlantingImages?: string[];
  afterPlantingImages?: string[];
  links?: TraineeLink[];
}

export interface Program {
  loc: string;
  title: string;
  desc: string;
  image: string;
  imageAlt: string;
  url: string;
}

export interface Review {
  name: string;
  role: string;
  initials: string;
  color: string;
  stars: number;
  quote: string;
}

export interface CartItem {
  cartId: string;
  title: string;
  meta: string;
  art: GalleryImage;
  /** Both price points of the session; the amount shown depends on the checkout country code. */
  prices: { pricePaise: number; priceUsdCents: number };
  /** The webinar session this seat is for. */
  sessionId: string;
  productId?: "webinar";
}

export type LanguageCode = "en" | "hi" | "pa";

export interface Video {
  /** Also the thumbnail file name: /images/videos/<id>.webp */
  id: string;
  title: string;
  youtubeId: string;
  /** Omitted when the real length is unknown; the card then shows no badge. */
  durationLabel?: string;
}

/** What the video email gate keeps in the browser as its "already unlocked" flag (see lib/video-lead.ts). */
export interface StoredVideoLead {
  email: string;
  unlockedAt: string; // ISO-8601
}
