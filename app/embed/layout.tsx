export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return <div style={{ height: "100%", background: "var(--bg)", overflow: "hidden" }}>{children}</div>;
}
