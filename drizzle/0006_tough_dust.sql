-- Remove duplicate votes (same fingerprint on the same report), keeping the
-- earliest one, so the unique index below can be created.
DELETE FROM "votes" a USING "votes" b
WHERE a."report_id" = b."report_id"
  AND a."voter_fingerprint" = b."voter_fingerprint"
  AND (a."created_at", a."id") > (b."created_at", b."id");--> statement-breakpoint
CREATE UNIQUE INDEX "votes_report_fingerprint_unique" ON "votes" USING btree ("report_id","voter_fingerprint");