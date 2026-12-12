import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EdgeCut Agent — the on-device AI editing worker',
  description:
    'A specialized AI agent that edits a creator\u2019s raw clip into a publish-ready 9:16 video on the creator\u2019s own device \u2014 with a changelog, a verifiable provenance record, an automatic AI disclosure, and a human approve/redo gate.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
