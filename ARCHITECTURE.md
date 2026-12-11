# Architecture

## Runtime

- `client/`: React + Vite UI. `src/services/api.js` is the Axios API layer; pages provide CRUD and timetable workflows.
- `server/`: Express API, Mongoose models, controllers, deterministic scheduler, independent validator, readiness analysis, diagnostics, CSV services, and seed script.
- MongoDB stores teachers, subjects, classes, rooms, and saved timetable snapshots.
- `AcademicYear` owns the active configuration and is referenced by every teacher, subject, class, room, and timetable.
- Gemini is optional, called only by server routes, and not part of deterministic generation. No OpenAI dependency is present.

## Generation path

1. The UI sends `X-Academic-Year-Id`; route middleware resolves the year and rejects missing, invalid, or archived-year writes.
2. `POST /api/timetables/generate` validates the requested period/day configuration and loads active academic data only for that year.
3. `services/scheduler.js` derives section lecture, seminar, and two-period laboratory tasks (labs expand for configured batches), orders constrained tasks first, and deterministically searches placements while tracking teacher/class/batch/room occupancy, eligibility, teacher availability, workload, room type/department compatibility, lab/seminar capacity when known, preferences, clock breaks, and year-configured blocks. Room occupancy is local to each generation attempt and keyed by room, day, and period; room status and availability are not modeled. Unplaced sessions include reason codes; exhausted bounded search explicitly does not claim global infeasibility.
4. Scheduler output is independently audited by `services/timetableValidator.js`; only the validator determines validation status. Capacity status is `VERIFIED`, `UNVERIFIED`, or `VIOLATION`; regular classroom capacity is ignored. Values of `1` are unknown unless the record explicitly marks student strength or room capacity as known.
5. `academicReadiness.js` reports issues for the selected generation cohort and its relevant subject assignments; unrelated stale teacher mappings do not block it. Optional unknown capacity/strength and email addresses are not readiness warnings. `schedulingDiagnostics.js` reports utilization and distribution metrics from saved assignments and configured working periods.
6. Timetable entries, year reference, configuration snapshot, validation, readiness, diagnostics, and unscheduled reasons are stored together. The viewer renders schedules, diagnostics, unscheduled items, and non-empty validation errors; stored Academic Readiness and the green VALID summary are not shown in the timetable UI.

The All Sections viewer derives sections from the saved generation's `config.classIds`, not merely from classes with entries, so empty sections remain visible. Legacy timetable records without `classIds` fall back to unique entry class references. Desktop sidebar collapse hides copy while retaining navigation icons; at widths up to 900px the same header control opens/closes the mobile drawer.

The current algorithm is a bounded deterministic greedy search with rotations. It is not a complete solver and does not prove global feasibility or optimality. No OR-Tools package was found in the current dependency set; deterministic scheduling works without external AI or solver services.

## Data safety

Semester III seed data is maintained in `semester-III-data/*.json`. Teacher IDs, subject codes, room numbers, and the class department/semester/section/academic-year tuple are stable upsert identities. The seed never clears collections. Unknown strengths, capacities, and source-unavailable emails are null. `studentStrengthRequired` and `capacityKnown` explicitly mark a verified value of `1`; unmarked legacy `1` values remain unknown. CSV imports have preview and commit modes; overwriting a matching identity requires explicit confirmation; no import endpoint deletes records.

`migrateAcademicYears.js` only assigns year IDs to exact records present in the known Semester III source package. Other existing records with unknown year ownership remain unassigned and outside year-scoped APIs. The migration preserves document IDs and relationships and replaces the old globally unique teacher/subject/room indexes with compound year-scoped indexes. Repeating the migration is safe.

Academic-year configuration copies are allowlisted to working days, periods, clock times, breaks, and general preferences. Departments, semesters, teachers, workloads, availability, subject offerings, class sections, rooms, special blocks, and timetable entries are not copied. CRUD and imports resolve relationships within the selected year.

The supplied PDF has schedules for CSE Semester III A-D and additional Semester V and VII pages. Only Semester III source rows are imported because the VII pages do not include section D and the current verified seed package is Semester III. Do not infer capacities, strengths, or missing section data from the timetable.

## API surface

- CRUD: `/api/teachers`, `/api/subjects`, `/api/classes`, `/api/rooms`
- Timetables: `/api/timetables` (generation, list, detail, validate, diagnostics, edit, delete)
- Academic readiness: `/api/academic/readiness`
- Year-scoped generation selectors: `/api/academic/options` (departments, semesters by department, and sections by department/semester)
- Global search: `/api/search` (academic records scoped to the selected year; year records are included for year navigation)
- Academic-year lifecycle/configuration: `/api/academic-years`
- CSV exchange: `/api/data/:resource/export.csv` and `/api/data/:resource/import.csv`
- Health: `/api/health`, `/api/health/db`
- Optional Gemini: `/api/ai/chat`, `/api/ai/parse-generation-request`, `/api/ai/explain` (server key required)

See `README.md` for setup and request details.
