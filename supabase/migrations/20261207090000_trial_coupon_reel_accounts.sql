-- A coupon can limit 영감 찾기 to some accounts' reels (a one-week trial handed out at a free promo lecture: people
-- outside the course may only see reels by 안혜빈 대표님 and her students). null = no limit, as for every coupon so far.
-- The limit holds only while every active entitlement of the account comes from such a coupon; a regular coupon or a
-- paid plan lifts it (backend/src/creator-tools/access.js, reelScopeFor).
alter table public.coupons add column if not exists reel_accounts text[];

-- Handed to 20 winners, but the coupon itself counts nobody out (no redemption limit); one week counted from the day
-- each redeems it ('open_beta' plan = 7 days). No redemption deadline.
insert into public.coupons (code, type, active, max_redemptions, expires_at, reel_accounts)
values ('TRY_HOOKAI_7D', 'open_beta', true, null, null, array[
  'hoho.family_jeju', 'godsaeng_daddy', 'cafe_haniwind', 'wonder_mama__', 'suntree_77', 'sunpickmom', 'liz__persuna', 'nana__fit_', 'greencious_hyeran',
  'seokdaddy_', 'skinnote___', 'skin_museum_', '_green_nari_', 'taehee.moment', 'ji_hye_king', 'jini_chaldduk', 'earth_studiooo', 'himong.shi'])
on conflict (code) do nothing;
