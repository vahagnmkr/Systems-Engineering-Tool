function getBasePath() {
  if (typeof window === 'undefined') {
    return process.env.NEXT_PUBLIC_BASE_PATH || process.env.NEXT_BASE_PATH || '';
  }

  const configured = process.env.NEXT_PUBLIC_BASE_PATH || '';
  if (configured) {
    return configured;
  }

  const { pathname } = window.location;
  if (pathname === '/se-platform' || pathname.startsWith('/se-platform/')) {
    return '/se-platform';
  }

  return '';
}

export function appPath(path: string) {
  if (!path.startsWith('/')) {
    return path;
  }

  const basePath = getBasePath();
  if (!basePath) {
    return path;
  }

  if (path === basePath || path.startsWith(`${basePath}/`)) {
    return path;
  }

  return `${basePath}${path}`;
}

export async function getJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const resolvedInput = typeof input === 'string' ? appPath(input) : input;
  const response = await fetch(resolvedInput, init);

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}
