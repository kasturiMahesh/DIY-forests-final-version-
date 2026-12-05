import { Hero } from "@/components/Hero";
import { TrainerProfile } from "@/components/TrainerProfile";
import { VideosSection } from "@/components/VideosSection";
import { WebinarSection } from "@/components/WebinarSection";
import { TraineeCarousel } from "@/components/TraineeCarousel";
import { ProjectsGallery } from "@/components/ProjectsGallery";
import { Reviews } from "@/components/Reviews";
import { SiteShell } from "@/components/SiteShell";

export default function HomePage() {
  return (
    <SiteShell>
      <main id="top">
        <Hero />
        <VideosSection />
        <hr className="divider" />
        <TrainerProfile />
        <hr className="divider" />
        <WebinarSection />
        <hr className="divider" />
        <TraineeCarousel />
        <hr className="divider" />
        <ProjectsGallery />
        <hr className="divider" />
        <Reviews />
      </main>
    </SiteShell>
  );
}
