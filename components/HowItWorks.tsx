// PLACEHOLDER SECTION: not in the reference site. Copy is generic and drawn only from what the
// page already says (training topics, trainer bio). Owner to approve or rewrite.
// TODO: replace with API call in backend pass (if this content becomes CMS-managed)
const STEPS = [
  {
    title: "Learn the method",
    text: "Start with the monthly webinar or a live online training to understand the Miyawaki Method.",
  },
  {
    title: "Read your site",
    text: "Look at the soil and conditions of the space you want to turn into a forest.",
  },
  {
    title: "Plan with native species",
    text: "Choose native species and plan how the forest will be laid out.",
  },
  {
    title: "Plant and care",
    text: "Prepare the soil, plant your forest, and look after it in the first few months.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading">
      <div className="wrap">
        <div className="section-head">
          <div>
            <span className="section-tag">Step by step</span>
            <h2 id="how-heading">How It Works</h2>
          </div>
        </div>
        <ol className="how-steps">
          {STEPS.map((s, i) => (
            <li className="how-step" key={s.title}>
              <span className="how-step-num" aria-hidden="true">
                {i + 1}
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
