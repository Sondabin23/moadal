-- Private photos are served only by the Next.js image route after a fresh
-- membership check. No browser Storage policies or public object URLs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('moadal-photos', 'moadal-photos', false, 4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[])
ON CONFLICT (id) DO NOTHING;
