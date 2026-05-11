'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';

const moduleSegments = ['requirements', 'knowledge', 'architecture', 'verification', 'risk', 'semp', 'assistant'] as const;
type ModuleSegment = (typeof moduleSegments)[number];

function getModuleHref(projectId: string | null, moduleSegment: ModuleSegment) {
  return (projectId ? `/${projectId}/${moduleSegment}` : `/projects?module=${moduleSegment}`) as Route;
}

function isActive(pathname: string, href: string) {
  if (href === '/') {
    return pathname === '/';
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

function getRailGlyph(label: string) {
  return label.charAt(0).toUpperCase();
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const pathSegments = pathname.split('/').filter(Boolean);
  const currentProjectId =
    pathSegments.length > 0 && pathSegments[0] !== 'projects' && pathSegments[0] !== 'settings' ? pathSegments[0] : null;

  const navigation: Array<{ href: Route; label: string; hint: string; moduleSegment?: ModuleSegment }> = [
    { href: '/' as Route, label: 'Overview', hint: 'Mission control' },
    { href: '/projects' as Route, label: 'Projects', hint: 'Workspaces' },
    { href: getModuleHref(currentProjectId, 'requirements'), label: 'Requirements', hint: 'Quality and rewrites', moduleSegment: 'requirements' },
    { href: getModuleHref(currentProjectId, 'knowledge'), label: 'Knowledge', hint: 'Reference documents for analysis', moduleSegment: 'knowledge' },
    { href: getModuleHref(currentProjectId, 'architecture'), label: 'Architecture', hint: 'System structure', moduleSegment: 'architecture' },
    { href: getModuleHref(currentProjectId, 'verification'), label: 'Verification', hint: 'Evidence and test cases', moduleSegment: 'verification' },
    { href: getModuleHref(currentProjectId, 'risk'), label: 'Risk', hint: 'Mitigations', moduleSegment: 'risk' },
    { href: getModuleHref(currentProjectId, 'semp'), label: 'SEMP', hint: 'Plan workspace', moduleSegment: 'semp' },
    { href: getModuleHref(currentProjectId, 'assistant'), label: 'Assistant', hint: 'AI workspace', moduleSegment: 'assistant' },
    { href: '/settings/providers' as Route, label: 'Settings', hint: 'Providers and routing' },
  ];

  return (
    <div className="min-h-screen">
      <div className="flex min-h-screen w-full gap-4 px-3 py-3 md:gap-5 md:px-4 md:py-4">
        <aside className="app-rail sticky top-3 z-20 flex h-[calc(100vh-1.5rem)] shrink-0 flex-col overflow-hidden">
          <div className="app-rail-header">
            <div className="app-rail-logo">S</div>
            <div className="app-rail-brand-wrap">
              <div className="app-rail-brand">SE Platform</div>
              <div className="app-rail-brand-hint">Systems engineering workspace</div>
            </div>
          </div>

          <nav className="app-rail-nav">
            {navigation.map((item) => {
              const active = isActive(pathname, item.href);

              return (
                <Link
                  key={`${item.label}-${item.href}`}
                  href={item.href}
                  title={item.label}
                  className={`app-rail-link group/link ${active ? 'app-rail-link-active' : ''}`}
                >
                  <span className={`app-rail-glyph ${active ? 'app-rail-glyph-active' : ''}`}>{getRailGlyph(item.label)}</span>
                  <span className="app-rail-copy">
                    <span className="truncate text-sm font-semibold text-white">{item.label}</span>
                    <span className={`truncate text-xs ${active ? 'text-slate-300' : 'text-slate-500 group-hover/link:text-slate-400'}`}>
                      {item.hint}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>

          <div className="app-rail-footer">
            <span className="app-rail-footer-badge">⚙</span>
            <span className="app-rail-footer-copy">Minimal UI, high signal.</span>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
}
