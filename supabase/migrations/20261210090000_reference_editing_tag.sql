-- 내 레퍼런스: "촬영/편집이 좋았던" is now two marks, 촬영방식 (filming) and 편집 (editing).
-- A reference marked before the split was marked for both, so it keeps both; the student can take either one off.
update public.creator_reel_user_analyses
   set tags = array_append(tags, 'editing')
 where 'filming' = any(tags) and not ('editing' = any(tags));
