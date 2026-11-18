import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { TrainerProfile } from "@/components/TrainerProfile";
import { HowItWorks } from "@/components/HowItWorks";
import { TrainingSection } from "@/components/TrainingSection";
import { WebinarSection } from "@/components/WebinarSection";
import { TraineeCarousel } from "@/components/TraineeCarousel";
import { ProjectsGallery } from "@/components/ProjectsGallery";
import { Reviews } from "@/components/Reviews";
import { Footer } from "@/components/Footer";
import { CartDrawer } from "@/components/CartDrawer";
import { ModalHost } from "@/components/ModalHost";
import { Toast } from "@/components/Toast";
import { BackToTop } from "@/components/BackToTop";
import { UIProvider } from "@/lib/ui-context";

export default function HomePage() {
  return (
    <UIProvider>
      <Header />
      <main id="top">
        <Hero />
        <TrainerProfile />
        <hr className="divider" />
        <HowItWorks />
        <hr className="divider" />
        <TrainingSection />
        <hr className="divider" />
        <WebinarSection />
        <hr className="divider" />
        <TraineeCarousel />
        <hr className="divider" />
        <ProjectsGallery />
        <hr className="divider" />
        <Reviews />
      </main>
      <Footer />
      <CartDrawer />
      <ModalHost />
      <Toast />
      <BackToTop />
    </UIProvider>
  );
}
