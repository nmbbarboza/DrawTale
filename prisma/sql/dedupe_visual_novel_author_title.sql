/*
  Run BEFORE applying the unique constraint on (author_id, title).
  Renames duplicate titles for the same author by appending the row id (truncated to 200 chars).
*/
;WITH dup AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY author_id, title ORDER BY id) AS rn
  FROM visual_novels
  WHERE author_id IS NOT NULL
)
UPDATE v
SET v.title = LEFT(
  CASE
    WHEN LEN(v.title) + LEN(CAST(v.id AS NVARCHAR(30))) + 4 <= 200
      THEN v.title + N' (' + CAST(v.id AS NVARCHAR(30)) + N')'
    ELSE
      LEFT(v.title, 200 - LEN(CAST(v.id AS NVARCHAR(30))) - 4) + N' (' + CAST(v.id AS NVARCHAR(30)) + N')'
  END,
  200
)
FROM visual_novels v
INNER JOIN dup d ON d.id = v.id
WHERE d.rn > 1;
