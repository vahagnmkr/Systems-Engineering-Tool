import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error runtime-only direct pnpm path import for strip-types execution
import { PrismaClient } from '../../node_modules/.pnpm/@prisma+client@6.19.2/node_modules/@prisma/client/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const webEnvPath = path.resolve(currentDir, '../../../web/.env.local');

function parseEnvFile(content: string) {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (!key || process.env[key]) {
      continue;
    }

    const unwrapped =
      (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))
        ? value.slice(1, -1)
        : value;

    process.env[key] = unwrapped;
  }
}

async function loadWebEnv() {
  const envContent = await fs.readFile(webEnvPath, 'utf8');
  parseEnvFile(envContent);
}

async function main() {
  await loadWebEnv();

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL not found in apps/web/.env.local');
  }

  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: databaseUrl,
      },
    },
  });

  const { decryptValue } = await import(new URL('../providers/openai/oauth.ts', import.meta.url).href);

  try {
    const credential = await prisma.providerCredential.findFirst({
      where: {
        provider: 'OPENAI' as never,
        oauthAccessToken: {
          not: null,
        },
      },
      orderBy: {
        expiresAt: 'desc',
      },
    });

    if (!credential?.oauthAccessToken) {
      throw new Error('No OpenAI provider credential with OAuth access token found');
    }

    const outputPath = path.resolve(process.cwd(), process.argv[2] ?? '.tmp/codex-auth.json');
    const authPayload = {
      access_token: decryptValue(credential.oauthAccessToken),
      refresh_token: credential.oauthRefreshToken ? decryptValue(credential.oauthRefreshToken) : null,
      expires_at: credential.expiresAt ? Math.floor(credential.expiresAt.getTime() / 1000) : null,
      token_type: 'Bearer',
    };

    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, JSON.stringify(authPayload, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });

    console.log(`Wrote isolated Codex auth snapshot to ${outputPath}`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();
