import Link from "next/link";

export default function NotFound() {
  return (
    <main className="wrap" style={{ maxWidth: 520 }}>
      <h1>No position here.</h1>
      <p className="lede">The link is broken or was edited. Position links are signed, so a changed number stops the link working.</p>
      <Link className="btn" href="/trade">Open a position</Link>
    </main>
  );
}
