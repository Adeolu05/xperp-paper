import Link from "next/link";
import Nav from "@/components/Nav";

export default function NotFound() {
  return (
    <main className="shell" style={{ maxWidth: 720 }}>
      <Nav />
      <h1>No call here.</h1>
      <p className="lede">The link is broken or was edited. Position links are signed, so a changed number stops the link working.</p>
      <Link className="btn" href="/trade">Open a call</Link>
    </main>
  );
}
