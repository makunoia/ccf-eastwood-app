-- Consolidate Join a DGroup customization in Forms. Preserve the public page's
-- existing precedence: a FormConfig override wins over the old SiteSettings
-- fallback. Empty legacy fields meant "use the standard branding".
INSERT INTO "FormConfig" (
  "id", "scopeKey", "key", "eventId", "isOpen",
  "title", "description", "logoUrl", "bannerUrl", "primaryColor",
  "createdAt", "updatedAt"
)
SELECT
  'global:JoinSmallGroup', 'global:JoinSmallGroup', 'JoinSmallGroup'::"FormKey", NULL, true,
  NULLIF("joinPageTitle", ''),
  NULLIF("joinPageDescription", ''),
  NULLIF("joinPageLogoUrl", ''),
  NULLIF("joinPageBackgroundImageUrl", ''),
  NULLIF("joinPageAccentColor", ''),
  "createdAt", "updatedAt"
FROM "SiteSettings"
WHERE "id" = 'singleton'
ON CONFLICT ("scopeKey") DO UPDATE SET
  "title" = COALESCE("FormConfig"."title", EXCLUDED."title"),
  "description" = COALESCE("FormConfig"."description", EXCLUDED."description"),
  "logoUrl" = COALESCE("FormConfig"."logoUrl", EXCLUDED."logoUrl"),
  "bannerUrl" = COALESCE("FormConfig"."bannerUrl", EXCLUDED."bannerUrl"),
  "primaryColor" = COALESCE("FormConfig"."primaryColor", EXCLUDED."primaryColor");
