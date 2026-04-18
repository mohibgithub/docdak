-- ═══════════════════════════════════════════════════════════
-- DocDak — Supabase PostgreSQL Schema
-- Run this in your Supabase SQL Editor
-- ═══════════════════════════════════════════════════════════

-- ── EXTENSIONS ────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── USERS TABLE ───────────────────────────────────────────
-- Links to Supabase Auth (auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  firm_name   TEXT DEFAULT '',
  phone       TEXT DEFAULT '',
  plan        TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'enterprise')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── CLIENTS TABLE ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.clients (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  gstin       TEXT NOT NULL,
  email       TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'overdue')),
  docs_count  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clients_user_id ON public.clients(user_id);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON public.clients(phone);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_gstin_user ON public.clients(user_id, gstin);

-- ── DOCUMENTS TABLE ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.documents (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  client_id        UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  filename         TEXT NOT NULL,
  file_url         TEXT NOT NULL,
  storage_path     TEXT,
  doc_type         TEXT NOT NULL DEFAULT 'Other',
  size             TEXT DEFAULT '0 KB',
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('processed', 'pending', 'overdue')),
  ocr_text         TEXT,
  clean_bill_text  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_user_id ON public.documents(user_id);
CREATE INDEX IF NOT EXISTS idx_documents_client_id ON public.documents(client_id);
CREATE INDEX IF NOT EXISTS idx_documents_status ON public.documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_created_at ON public.documents(created_at DESC);

-- ── ACTIVITY LOG TABLE ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.activity_log (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action      TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_user_id ON public.activity_log(user_id);
CREATE INDEX IF NOT EXISTS idx_activity_created_at ON public.activity_log(created_at DESC);

-- ═══════════════════════════════════════════════════════════
-- FUNCTIONS & TRIGGERS
-- ═══════════════════════════════════════════════════════════

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER set_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER set_clients_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER set_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Increment docs_count on a client
CREATE OR REPLACE FUNCTION public.increment_docs_count(client_row_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.clients
  SET docs_count = docs_count + 1
  WHERE id = client_row_id;
END;
$$;

-- Decrement docs_count (min 0)
CREATE OR REPLACE FUNCTION public.decrement_docs_count(client_row_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.clients
  SET docs_count = GREATEST(docs_count - 1, 0)
  WHERE id = client_row_id;
END;
$$;

-- ═══════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY (RLS)
-- ═══════════════════════════════════════════════════════════

-- Enable RLS
ALTER TABLE public.users        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- Users: can only read/update their own row
CREATE POLICY "users_own_data" ON public.users
  FOR ALL USING (auth.uid() = id);

-- Clients: only the owner CA can access
CREATE POLICY "clients_owner" ON public.clients
  FOR ALL USING (auth.uid() = user_id);

-- Documents: only the owner CA can access
CREATE POLICY "documents_owner" ON public.documents
  FOR ALL USING (auth.uid() = user_id);

-- Activity log: only the owner can read
CREATE POLICY "activity_owner" ON public.activity_log
  FOR ALL USING (auth.uid() = user_id);

-- ═══════════════════════════════════════════════════════════
-- SUPABASE STORAGE BUCKET
-- Run this separately in Supabase Dashboard > Storage
-- ═══════════════════════════════════════════════════════════
-- 1. Create a bucket named: docdak-documents
-- 2. Set to Public (for file_url to work)
-- 3. Or keep Private and use signed URLs

-- Storage RLS policy (if using service role on server, skip this)
-- INSERT INTO storage.buckets (id, name, public) VALUES ('docdak-documents', 'docdak-documents', true);

-- ═══════════════════════════════════════════════════════════
-- SEED DATA (optional — for testing)
-- ═══════════════════════════════════════════════════════════
/*
INSERT INTO public.users (id, email, name, firm_name, phone, plan) VALUES
  ('00000000-0000-0000-0000-000000000001', 'arjun@sharma.com', 'Arjun Sharma', 'Sharma & Associates', '9876543210', 'pro');

INSERT INTO public.clients (user_id, name, phone, gstin, status, docs_count) VALUES
  ('00000000-0000-0000-0000-000000000001', 'Ramesh Shah & Co', '9825044312', '24AABCS1429B1Z2', 'active', 47),
  ('00000000-0000-0000-0000-000000000001', 'Priya Traders', '9727788901', '24BBCPS2342C1Z9', 'active', 23),
  ('00000000-0000-0000-0000-000000000001', 'Mehta & Associates', '9909911234', '24CCMTS3241D1Z1', 'pending', 61);
*/
