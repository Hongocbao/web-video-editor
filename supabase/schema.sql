-- =============================================================================
-- Web Video Editor — Supabase Database & Storage Setup
-- Chạy toàn bộ file này 1 lần trong Supabase Dashboard -> SQL Editor -> Run
-- =============================================================================

-- 1. Bảng lưu ProjectJSON (dùng chung giữa apps/web Supabase Client & apps/api)
CREATE TABLE IF NOT EXISTS public.projects (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  project_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_user_updated
  ON public.projects (user_id, updated_at DESC);

-- 2. Bảng theo dõi tiến trình render server (apps/api + apps/worker)
CREATE TABLE IF NOT EXISTS public.export_jobs (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  project_id TEXT NOT NULL,
  resolution TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'Đang chờ trong hàng đợi...',
  output_key TEXT,
  output_file_name TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_export_jobs_project
  ON public.export_jobs (project_id, created_at DESC);

-- 3. Bật Row Level Security (RLS) để mỗi người dùng chỉ truy cập dự án của mình
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.export_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own projects" ON public.projects;
CREATE POLICY "Users can view own projects"
  ON public.projects FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own projects" ON public.projects;
CREATE POLICY "Users can insert own projects"
  ON public.projects FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own projects" ON public.projects;
CREATE POLICY "Users can update own projects"
  ON public.projects FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own projects" ON public.projects;
CREATE POLICY "Users can delete own projects"
  ON public.projects FOR DELETE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own export jobs" ON public.export_jobs;
CREATE POLICY "Users can view own export jobs"
  ON public.export_jobs FOR SELECT
  USING (auth.uid() = user_id);

-- 4. Tạo Storage bucket `editor-media` theo từng {user_id}/{project_id}
INSERT INTO storage.buckets (id, name, public)
VALUES ('editor-media', 'editor-media', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users can read own editor media" ON storage.objects;
CREATE POLICY "Users can read own editor media"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'editor-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can upload own editor media" ON storage.objects;
CREATE POLICY "Users can upload own editor media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'editor-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can update own editor media" ON storage.objects;
CREATE POLICY "Users can update own editor media"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'editor-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can delete own editor media" ON storage.objects;
CREATE POLICY "Users can delete own editor media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'editor-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
