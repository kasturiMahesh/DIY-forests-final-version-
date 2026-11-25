import Image from "next/image";

export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-heading">
      <div className="hero-bg">
        <Image
          src="/images/hero.webp"
          alt="Native forest restoration project in the Lesser Caucasus, Armenia"
          fill
          priority
          sizes="100vw"
        />
      </div>
      <div className="hero-scrim" aria-hidden="true" />
      <div className="wrap hero-inner">
        <div className="hero-copy">
          <h1 id="hero-heading">Learn to Grow a Forest</h1>
          <p>
            Imagine a dense, thriving forest growing in your backyard, on a city plot, or even a
            patch of barren land.
          </p>
          <p>
            Learn how with Shubhendu Sharma, the eco-entrepreneur who has helped grow hundreds of
            tiny, fast-growing forests around the world.
          </p>
          <p>
            Master the method that grows native forests 10x faster and 30x denser, even in your
            backyard.
          </p>
        </div>
      </div>
    </section>
  );
}
