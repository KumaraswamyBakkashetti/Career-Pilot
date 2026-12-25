# ADR-006: Server-owned interviews and MongoDB-backed jobs

**Status:** accepted

Interview history used to be sent by the browser with every request, feedback ran inside a long HTTP request, and unique indexes were attempted once at startup.

- **Interviews.** The server stores each question and accepts only the answer to the current one. Every write checks a session version, so two tabs or a retried request cannot overwrite each other.
- **Jobs.** Feedback runs from a `jobs` collection using leases, bounded retries, and a recorded final failure. Delivery is at least once, so handlers must be idempotent. MongoDB is already required and the volume is small, so a separate broker would add operations work without a benefit. Revisit this if job volume reaches hundreds per second.
- **Capacity.** Model and speech calls run in bounded pools. Excess work is rejected quickly rather than exhausting request threads.
- **Migrations.** Ordered, idempotent steps run at startup and are retried until they succeed. Readiness stays `not_ready` and registration is refused until then, because uniqueness is not guaranteed earlier. Never edit a released step.
- **Files.** Local disk stays the default. GridFS is available when several replicas must share files. `ResumeStorage` is the seam for an object store.

**Known limits:** `/metrics` values are per process, so each replica must be scraped. Sign-in limits use fixed windows, so a burst across a boundary can reach twice the limit. Changing the storage backend does not copy existing files. Student services depend on MongoDB being up; there is no offline mode.
