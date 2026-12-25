import type { ReactNode } from 'react';
import type { Metadata } from 'next';

// /workspace is private: a simple task dashboard for team members and hired people, so it stays out of search results.
export const metadata: Metadata = {
  title: 'My workspace | Flow53',
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return children;
}
