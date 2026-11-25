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
  price: number;
  currency: Currency;
  meta: string;
  art: GalleryImage;
  /** Set for items that hold a limited resource (webinar seat) so Remove can release it. */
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
  featured: boolean;
}

/** MOCK ONLY (see lib/video-lead.ts): what the video email gate stores in the browser. */
export interface VideoLead {
  email: string;
  unlockedAt: string; // ISO-8601
}
