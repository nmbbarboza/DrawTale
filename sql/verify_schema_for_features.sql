/* Verificação rápida: tabelas + colunas críticas para features atuais do Drawtale */

-- Tabelas obrigatórias
SELECT t.name AS table_name,
       CASE WHEN o.object_id IS NOT NULL THEN 'OK' ELSE 'MISSING' END AS status
FROM (VALUES
  ('communities'),
  ('community_members'),
  ('community_posts'),
  ('visual_novels'),
  ('scenes'),
  ('novel_favorites'),
  ('novel_reactions'),
  ('novel_comments'),
  ('novel_ratings'),
  ('scene_ratings'),
  ('comment_likes'),
  ('novel_views'),
  ('notifications'),
  ('trusted_devices'),
  ('desktop_login_challenges')
) AS t(name)
LEFT JOIN sys.tables o ON o.name = t.name AND o.schema_id = SCHEMA_ID('dbo');

-- Colunas críticas (devolve só as em falta)
SELECT missing.table_name, missing.column_name
FROM (VALUES
  ('users', 'verification_code'),
  ('users', 'verification_expires'),
  ('users', 'mobile_activated_at'),
  ('scenes', 'description'),
  ('scenes', 'scene_type'),
  ('scenes', 'orientation'),
  ('scenes', 'width'),
  ('scenes', 'height'),
  ('visual_novels', 'genre'),
  ('visual_novels', 'featured'),
  ('visual_novels', 'featured_order'),
  ('visual_novels', 'local_project_id'),
  ('visual_novels', 'tags_json'),
  ('visual_novels', 'age_rating'),
  ('visual_novels', 'language'),
  ('visual_novels', 'visibility'),
  ('visual_novels', 'reading_structure')
) AS missing(table_name, column_name)
WHERE COL_LENGTH('dbo.' + missing.table_name, missing.column_name) IS NULL;

-- Trigger vn_assets (deve estar REMOVIDO para upload avatar)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM sys.triggers
  WHERE name = 'trg_vn_assets_generate_hash'
    AND parent_id = OBJECT_ID('dbo.vn_assets')
) THEN 'PRESENT (remove with db:fix-vnassets-trigger)' ELSE 'OK (removed)' END AS vnassets_trigger_status;
