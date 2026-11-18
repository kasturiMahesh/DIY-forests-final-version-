import Image from "next/image";

export function Hero() {
  return (
    <section className="hero">
      <div className="wrap">
        <div className="hero-copy">
          <h1>Learn to Grow a Forest</h1>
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
        <div className="hero-art">
          <Image
            src="/images/hero.webp"
            alt="Native forest restoration project in the Lesser Caucasus, Armenia"
            width={1200}
            height={738}
            priority
            sizes="(max-width: 960px) 280px, 40vw"
          />
        </div>
      </div>
    </section>
  );
}
