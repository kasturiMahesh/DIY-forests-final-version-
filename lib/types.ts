// Shapes mirror what a future API would return.
export type Currency = "INR" | "USD";

export interface GalleryImage {
  src: string;
  alt: string;
}

export interface Training {
  id: string;
  title: string;
  tagline: string;
  duration: string;
  price: number;
  currency?: Currency; // defaults to INR
  image: string;
  imageAlt: string;
  images?: GalleryImage[];
  audience: string;
  learn: string[];
  includes: string[];
  sessionTime: string; // e.g. "6:30 PM"
}

export interface OfflineWorkshop {
  title: string;
  price: number;
  image: string;
  imageAlt: string;
  images: GalleryImage[];
  includes: string[];
}

export interface Webinar {
  title: string;
  /** ISO-8601 local date-time; reference uses new Date(2026, 9, 13, 18, 30). */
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
}
