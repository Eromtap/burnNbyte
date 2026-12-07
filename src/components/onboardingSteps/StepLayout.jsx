export default function StepLayout({ stepNumber, totalSteps, title, description, children }) {
  return (
    <section className="onboard-step">
      <div className="onboard-step-head">
        <div className="onboard-step-kicker">
          <span>{['Your goals', 'About you', 'Training', 'Food', 'Your setup'][stepNumber - 1]}</span>
          <i>Section {stepNumber} of {totalSteps}</i>
        </div>
        {title && <h2 className="page-title onboard-step-title">{title}</h2>}
        {description && <p className="page-hero-text onboard-step-copy">{description}</p>}
      </div>
      <div className="onboard-step-body">{children}</div>
    </section>
  );
}

export function FieldError({ id, children }) {
  if (!children) return null;
  return <small className="onboard-field-error" id={id} role="alert">{children}</small>;
}
