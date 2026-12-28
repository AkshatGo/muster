/** A tick and a ring, drawn as if by the person checking the plan. */
export function Tick() {
  return (
    <svg className="tick" viewBox="0 0 24 20" role="img" aria-label="Matches the plan">
      <path d="M2.5 11.2c2 1.7 3.7 3.8 5.1 6.3C10.7 10.6 15.2 5.5 21.8 2" />
    </svg>
  );
}

export function Ring() {
  return (
    <svg className="ring" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true">
      <path d="M78 4C44-1 7 6 4 21c-3 14 30 21 62 19 31-2 52-10 50-22C114 7 84 1 47 6" />
    </svg>
  );
}
