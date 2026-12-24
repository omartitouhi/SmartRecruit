/** Points forts ou conseils d'une réponse de simulation. */
export function FeedbackList({ title, items }: { title: string; items: string[] }) {
  return (
    <>
      <h3 className="detail-sub">{title}</h3>
      <ul className="career">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  );
}
