/** Render `backticked` spans of finding text as inline code instead of literal backticks. */
export default function InlineCode({ text }: { text: string }) {
  const parts = text.split('`');
  // An odd number of backticks means an unmatched one: show the text as written.
  if (parts.length < 3 || parts.length % 2 === 0) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => (i % 2 === 1
        ? <code key={i} className="font-mono text-[0.9em] px-1 py-px bg-med/40 border border-ink/40 text-ink [overflow-wrap:anywhere]">{part}</code>
        : <span key={i}>{part}</span>))}
    </>
  );
}
