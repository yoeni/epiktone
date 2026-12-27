const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function Drum({ id, digit }) {
  return (
    <div className="odo-col" id={id} style={{ transform: `translateY(${-digit * 19}px)` }}>
      {DIGITS.map((d) => <div className="odo-digit" key={d}>{d}</div>)}
    </div>
  );
}

export function Odometer({ number }) {
  const safe = Math.max(1, Math.round(Number(number) || 1));
  if (safe > 99) return <span className="odo-digit" aria-hidden="true">{safe}</span>;
  return (
    <div className="odometer-drum-box" aria-hidden="true">
      <Drum id="odo-tens" digit={Math.floor(safe / 10)} />
      <Drum id="odo-ones" digit={safe % 10} />
    </div>
  );
}
