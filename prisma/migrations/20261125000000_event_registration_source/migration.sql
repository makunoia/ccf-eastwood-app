CREATE TYPE "EventRegistrationSource" AS ENUM ('PreRegistration', 'WalkIn');

ALTER TABLE "EventRegistrant"
ADD COLUMN "registrationSource" "EventRegistrationSource" NOT NULL DEFAULT 'PreRegistration';

-- Before provenance was stored, the OneTime walk-in path created the
-- registration and attendance stamp together. Recover those historical rows;
-- a person registered earlier and checked in later remains PreRegistration.
UPDATE "EventRegistrant" AS registrant
SET "registrationSource" = 'WalkIn'
FROM "Event" AS event
WHERE event.id = registrant."eventId"
  AND event.type = 'OneTime'
  AND registrant."attendedAt" IS NOT NULL
  AND registrant."attendedAt" >= registrant."createdAt"
  AND registrant."attendedAt" <= registrant."createdAt" + INTERVAL '5 minutes';
