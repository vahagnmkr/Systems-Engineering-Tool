# CLAW.md — SE AI Platform Master Brief

This file is read by OpenClaw at the start of every session.
Do not modify this file during a session. It is the source of truth for all architectural decisions.

---

## What We Are Building

A next-generation AI-native Systems Engineering (SE) platform for hardware engineering teams
in aerospace, defense, energy, robotics, and automotive industries.

The platform uses specialized AI subagents to actively do engineering work — scoring requirements,
generating architecture diagrams, creating test cases, analyzing risks — not just chat about them.

Users connect their own AI provider credentials (Anthropic, OpenAI, Google).
The platform routes tasks to the right model per subagent automatically.

---

## Tech Stack — Locked. Do Not Deviate.

| Layer                | Technology                        |
|----------------------|-----------------------------------|
| Frontend             | Next.js 14 (App Router) + React   |
| Styling              | Tailwind CSS                      |
| Frontend state       | Zustand                           |
| API layer            | Next.js API routes (REST)         |
| Agentic runtime      | Separate Node.js service          |
| Database             | PostgreSQL 15                     |
| Vector store (RAG)   | pgvector extension on PostgreSQL  |
| ORM                  | Prisma                            |
| Job queue            | BullMQ + Redis                    |
| Document storage     | AWS S3 (or local MinIO for dev)   |
| Auth                 | NextAuth.js (Auth.js)                             |
| Diagram rendering    | Mermaid.js                        |
| Testing              | Jest + Playwright                 |
| Runtime              | Node.js 20 LTS                    |
| Package manager      | pnpm                              |
| Containerization     | Docker + Docker Compose           |

---

## Current Status

Phase: 3 — Requirements Agent — IN PROGRESS
Last verified: Phase 0 complete — all services running, database migrated, typecheck and lint passing
Next task: Wire INCOSE scoring into Requirements Agent using OpenAI provider
