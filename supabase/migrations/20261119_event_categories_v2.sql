-- Event categories v2: Meetup / Geek Up, Chapter Volunteer Training, Internal HQ
-- Training, Meeting and Others join the existing workshop, code_camp, hackathon
-- and summit.
--
-- Additive only. The older categories (tech_talk, brown_bag, social, networking)
-- stay valid so existing events keep their category and older app versions can
-- still save. The app just stops offering them for new events. No rows change.
--
-- Apply BEFORE deploying the server/web change that sends the new values,
-- otherwise saving an event with a new category fails this CHECK.
ALTER TABLE events
  DROP CONSTRAINT IF EXISTS events_category_check,
  ADD CONSTRAINT events_category_check
    CHECK (category IN (
      'meetup', 'workshop', 'code_camp', 'hackathon', 'summit',
      'volunteer_training', 'hq_training', 'meeting', 'other',
      -- legacy
      'tech_talk', 'brown_bag', 'social', 'networking'
    ));
