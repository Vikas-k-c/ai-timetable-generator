## Frontend, UTF-8, search, and capacity configuration — 2026-11-16

- Sidebar now uses one mode state for expanded, collapsed, mobile-open, and mobile-closed. Desktop hamburger collapses/expands with icon tooltips; mobile drawer uses a click-outside overlay, Escape and X close, navigation closes the drawer, and page scrolling locks while open. Removed the misleading Settings alias.
- Added selected-year global search via `GET /api/search?q=...`. Results are categorized for teachers, subjects, classes, rooms, timetables, and years; results route to their pages, timetable results open the selected timetable, and year results select the year. Added keyboard arrows/Enter/Escape, clear action, Ctrl/Cmd+K, loading/error/no-result states.
- Replaced external/mixed font imports with a shared Inter/system stack and repaired garbled UI strings. HTML declares UTF-8; CSV exports include a UTF-8 BOM and CSV import strips it. No database strings were rewritten.
- Class forms now ask whether strength is known and the number of batches, dynamically create/edit/remove batch rows, and allow a verified positive student count. Room forms ask whether lab/seminar capacity is known; classrooms remain optional. Explicit `studentStrengthRequired` and new `capacityKnown` flags distinguish a verified value of `1` from legacy placeholder `1`; unknown capacities persist as null. CSV fields were updated.
- Unknown capacity and strength no longer enter readiness/validator warnings or repeated diagnostics. Overall validation status now depends on actual errors/warnings; capacity status remains `VERIFIED` / `UNVERIFIED` / `VIOLATION` in validation data. Explicit known capacities are enforced by scheduler and validator, including value `1`. Capacity display was removed from generated diagnostics.
- Responsive CSS was audited and updated for sidebar states, header wrapping, mobile search, cards, forms, CRUD tables, and horizontally scrollable timetable grids. No browser automation package was present, so no viewport screenshot or visual browser test is claimed.
- Added year-scoped search, CSV BOM, room capacity normalization, explicit one-person capacity, and readiness/validator tests. No database status or academic records were modified.

### Verification for this implementation

- `server: npm test` passed 49/49.
- `client: npm test` passed 2/2.
- `client: npm run build` passed.
- `client: npm run lint` exited successfully, with React effect/dependency warnings in existing CRUD/year pages and effect-triggered state warnings in the app and timetable viewer.
- `node --check` passed for modified search, room, CSV, scheduler, validator, and diagnostics modules.
- Live read-only `/api/search?q=CSE` returned 4 classes and 2 rooms for the selected year.
- No database writes, status changes, resets, or deletes were made during this implementation. Responsive viewport screenshots were not run because browser automation is unavailable in this project environment.

## Archived year activation control — 2026-11-16

- Added an **Activate year** control for both draft and archived years. Activating selects that year in the app; the backend moves any currently active year to draft without modifying its academic records or timetable history.
- Added UI copy explaining the state transition and updated README year lifecycle instructions.
- Verified client build and tests (2/2), and backend tests (43/43). No academic year status was changed during this implementation.
## Latest user-requested improvements — 2026-11-16

- Added `GET /api/academic/options`, scoped through the selected academic year. It derives departments from active classes, semesters from that department's active classes, and sections from the selected cohort.
- Timetable generation now requires an explicit `allSections` boolean. Specific-section mode requires a non-empty, unique array; the API rejects empty, conflicting, and out-of-cohort choices. The generator UI uses dependent selects, explicit All Sections mode, resets choices on upstream changes, and provides loading, empty, and error copy.
- Readiness reports now separate blockers, warnings, and `unverifiedInformation`. Teacher emails and administrator confirmation reminders are not readiness checks. Unknown strength/capacity is surfaced only for relevant lab/seminar cohorts; regular classroom capacity is not surfaced in readiness.
- Dashboard counts and timetable history are selected-year API data. Added latest schedule status, workload and room utilization, timestamp-derived recent activity, retry/error/empty states, and navigation from count cards. Removed the decorative notification button and made search Enter navigate to a matching page; dashboard schedule search remains available.
- Updated README and architecture API/readiness descriptions.

### Verification for these changes

- `server: npm test` passed 43/43.
- `client: npm test` passed 2/2.
- `client: npm run build` passed.
- `client: npm run lint` exited successfully; it reports existing React effect/dependency warnings in CRUD/year pages and new effect-triggered state warnings for dependent option loading/dashboard fetching.
- Backend `node --check` passed for the modified controllers and readiness service.
- Live read-only API check returned the seeded 2026-2027 departments, semester 3, and sections A-D from `/api/academic/options`.
- No database writes, resets, or deletes were run for this change.
# Implementation progress

## UI bug fix pass — 2026-11-17

- Removed the frontend Academic Readiness and VALID summary cards from the timetable viewer while leaving the backend validation pipeline and APIs intact.
- Fixed the collapsed sidebar state: icons remain visible, labels and workspace copy are hidden, overflow is constrained, and the breadcrumb layout no longer shifts incorrectly.
- Corrected the All Sections timetable view so a multi-section schedule defaults to an All Sections overview and renders each section in its own timetable grid instead of collapsing to one section.
- Preserved the room automation and no-status/no-availability requirements: room conflicts remain scheduler-managed, and room status/manual availability remains removed from the data model and UI.

## Latest implementation

- Generation now requires a department and semester. Empty section selection means all classes in that cohort; explicit selections are checked against the selected year, department, and semester.
- The timetable viewer groups entries into arrays by day and period and renders every simultaneous session. Section filters come from the saved generation's selected classes. Session counts follow the backend entries.
- Class student strength is optional and has an explicit Yes/No form flow. Batch names/counts are optional; validation rejects duplicate names and counts exceeding known section strength. Lab requirements expand to batch tasks, batch occupancy permits separate batches to overlap, and section-wide sessions conflict with each batch.
- Added seminar session requirements. Capacity checks now apply to laboratory and seminar sessions only. Regular lectures ignore strength and room capacity. Batch count takes precedence for capacity when known; otherwise section strength is used. Validator reports `overallStatus` as `VALID`, `VALID WITH WARNINGS`, or `INVALID` independently from capacity status.
- Diagnostics distinguish lecture preferences from lab room requirements, include grouped warning details, all tracked teachers/rooms, room available-period utilization separately from physical capacity, and zero-session working days.
- Added server-only Gemini chat, generation-request parsing, and validation-report explanation routes, plus an AI Assistant page. Request parsing is checked against the selected year's departments, semesters, and classes before users can load it into the deterministic generator. Missing keys return HTTP 503; no AI API is required for scheduling.
- CSV class import/export includes optional strength/batch fields. Fixed CSV commit rows to retain their validated document payload.

## Preserved functionality

- Academic-year CRUD, data isolation, migrations, repeatable Semester III seed, configuration-only year copying, existing academic CRUD, timetable generation/editing, independent validation, and year-scoped CSV workflows remain in place.
- No database reset or deletion was run. Existing 2026-2027 counts remain 44 teachers, 40 subjects, 4 classes, and 6 rooms. A read-only API check shows this year is currently archived.

## Verification

- `server: npm test` passed 40/40 tests.
- `client: npm test` passed 2/2 grid grouping/filter tests, including simultaneous A/B/C/D sessions in one cell.
- Backend JavaScript syntax checks passed.
- `client: npm run build` passed.
- `client: npm run lint` exited successfully with existing React effect/dependency warnings.
- Live MongoDB/API check confirmed the database is connected, the 2026-2027 sample year is active, missing generation filters return HTTP 400, and Gemini with no key returns HTTP 503 with a clear message.
- Live generation integration test used an empty section filter and produced 80 entries across all 4 sections; retrieved entry count matched the stored summary. The temporary verification timetable was deleted immediately afterward.

## Known limitations

- Scheduling is deterministic bounded greedy search, not a complete solver or proof of infeasibility.
- Special/tutorial blocks currently block time; tutorial and special teaching sessions are not automatically generated.
- Gemini summaries/explanations require a configured server key. AI is not involved in timetable placement.
- PDF uses browser print/save-to-PDF; Excel output is HTML `.xls`, not native `.xlsx`.
- Authentication is not configured. Room capacities, section strengths, and teacher emails remain unknown in the supplied Semester III data.





## Room scheduling, cohort eligibility, section viewer, diagnostics charts, and sidebar — 2026-11-17

- Removed room status and weekly availability from the Mongoose schema, room form/table, CSV contract, scheduler, validator, and diagnostics. All year-scoped rooms are candidates; automatic room occupancy remains keyed by room/day/period and lab periods occupy the same room for the whole block. Room department restrictions are optional; empty department means shared.
- Generation readiness and stale mapping checks now operate on selected cohort subjects only. Unrelated stale `Teacher.subjects` values no longer create warnings or abort generation. Exact configured references/codes remain the only eligibility fallback, and unresolved required subjects receive unscheduled diagnostics.
- The timetable viewer defaults to one class ID, includes department/semester/section filtering (academic year uses the shared header selector), renders All Sections as separate grids, and spans lab cells across their consecutive periods.
- Replaced dashboard and saved-timetable text utilization lists with responsive workload, room utilization, and working-day bar charts derived from stored timetable diagnostics.
- Removed the separate sidebar close control and replaced the workspace “C” with a calendar icon. The header toggle reflects sidebar state and is the single open/close/collapse control.
- Removed administrative fields from the Semester III room source rows while preserving room identities, names, room types, and unknown capacities.

### Final verification

- `server: npm test` passed 55/55.
- `client: npm test` passed 2/2.
- `client: npm run build` passed.
- `client: npm run lint` exited successfully with only pre-existing React effect warnings; there were no lint failures.
- The current implementation satisfies the room auto-occupancy, generation-scoped readiness, and single-toggle sidebar requirements without requiring manual room availability or status configuration.
- No database reset, deletions, or unrelated record changes were made during the verification pass.

## Comprehensive audit follow-up — 2026-11-17

- Audited the live timetable viewer and confirmed the selected CSE Semester 3 All Sections schedule renders separate grids for sections A, B, C, and D (80 scheduled/visible entries). The Academic Readiness panel and green VALID summary are absent; backend readiness and validation remain in place.
- Confirmed the collapsed desktop sidebar renders at 76px with icons only, no visible nav/workspace labels, and an aligned breadcrumb. The mobile drawer opens with labels using the same toggle. Browser checks at 360px and desktop found no document horizontal overflow.
- Confirmed the room form/table contains no room status or manual availability fields; room conflicts continue to be assigned automatically during generation.
- Fixed class deletion protection for classes retained in a saved timetable's `config.classIds`, including sections with no scheduled entries. Added a focused query regression test.
- Fixed the dashboard room count wording and removed unused room-availability CSS. Corrected misleading dashboard schedule/scheduler copy and the timetable AI explanation's undefined report reference. Improved unscheduled reasons so bounded search exhaustion is not presented as proof of infeasibility.
- No database reset, write, or deletion was performed.

### Verification

- `server: npm test` passed 56/56; modified backend files passed `node --check`.
- `client: npm test` passed 4/4; `npm run build` passed.
- `npm run lint` exited successfully with React effect/dependency warnings.
- Live browser verified four All Sections grids, absence of readiness/VALID summary panels, icon-only desktop collapse and responsive mobile drawer, and the room management form without status/availability controls. Screenshots were captured during browser verification.

