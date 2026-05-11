import '@/app/globals.css';
import { AppShell } from '@/components/layout/app-shell';

export const metadata = {
  title: 'SE Platform',
  description: 'AI-native systems engineering platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
