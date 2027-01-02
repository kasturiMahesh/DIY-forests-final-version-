import { Hero } from "@/components/Hero";
import { TrainerProfile } from "@/components/TrainerProfile";
import { VideosSection } from "@/components/VideosSection";
import { WebinarSection } from "@/components/WebinarSection";
import { TraineeCarousel } from "@/components/TraineeCarousel";
import { ProjectsGallery } from "@/components/ProjectsGallery";
import { Reviews } from "@/components/Reviews";
import { SiteShell } from "@/components/SiteShell";
import { SHOW_FOREST_MAKERS, SHOW_PROJECTS_GALLERY, SHOW_REVIEWS } from "@/lib/section-flags";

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
        {SHOW_FOREST_MAKERS && (
          <>
            <hr className="divider" />
            <TraineeCarousel />
          </>
        )}
        {SHOW_PROJECTS_GALLERY && (
          <>
            <hr className="divider" />
            <ProjectsGallery />
          </>
        )}
        {SHOW_REVIEWS && (
          <>
            <hr className="divider" />
            <Reviews />
          </>
        )}
      </main>
    </SiteShell>
  );
}
