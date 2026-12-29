## Design

`Badge` is a DB-backed catalogue and `UserBadge` is the associated grant with an optional expiry. A unique constraint prevents duplicate awards. Archive a definition rather than deleting historical grants; revocation deletes the grant but records its previous value in the admin audit log. The stable internal user ID is used for all admin writes.

Public access uses an independent, uncached `GET /coach/:slug/badges` endpoint, with the existing coach resolution and a second DB-level privacy filter. No reason, actor ID, grant source or donation information is returned. The profile fetches this section without caching; the existing achievements, ELO, teams and PDF behavior are unchanged.

The future automatic rules engine can use the grant source and expiry fields while keeping existing manual grants. No automatic donor recognition or reward is included in this slice.
