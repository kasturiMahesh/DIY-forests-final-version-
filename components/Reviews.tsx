import { REVIEWS } from "@/lib/mock-data";
import { StarIcon } from "./Icons";

export function Reviews() {
  // TODO: replace with API call in backend pass
  return (
    <section id="reviews">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="section-tag">Reviews</span>
            <h2>What past trainees say</h2>
          </div>
        </div>
        <div className="review-track overflow-x">
          {REVIEWS.map((r) => (
            <div className="review-card" key={r.name}>
              <div className="stars" role="img" aria-label={`${r.stars} out of 5 stars`}>
                {[0, 1, 2, 3, 4].map((i) => (
                  <StarIcon key={i} filled={i < r.stars} />
                ))}
              </div>
              <p className="quote">{`“${r.quote}”`}</p>
              <div className="review-who">
                <div className="avatar" style={{ background: r.color }} aria-hidden="true">
                  {r.initials}
                </div>
                <div>
                  <strong>{r.name}</strong>
                  <span>{r.role}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
