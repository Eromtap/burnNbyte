export default function RawGroceryList({ items = [], rangeLabel }) {
  return (
    <div className="stack">
      <div className="muted">Raw ingredients • {rangeLabel}</div>
      {items.length > 0 ? (
        <ul className="list">
          {items.map(({ item, count }) => (
            <li key={item.toLowerCase()} className="list-row">
              <span>{item}</span>
              <span className="muted">×{count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="muted">No meal ingredients are planned for these dates.</div>
      )}
    </div>
  );
}

