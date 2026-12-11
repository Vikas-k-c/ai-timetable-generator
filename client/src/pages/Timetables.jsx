import { Fragment, useEffect, useMemo, useState } from "react";
import api from "../services/api.js";
import { filterEntriesBySection, getTimetableSections, groupEntriesBySlot } from "../utils/timetableGrid.js";
import DiagnosticsCharts from "../components/DiagnosticsCharts.jsx";
import "../components/DiagnosticsCharts.css";
import "./Timetables.css";
import "./TimetableEditor.css";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const makePeriods = (startTime, count, duration) => Array.from({ length: count }, (_, index) => {
  const start = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5)) + index * duration;
  const format = (value) => `${String(Math.floor(value / 60) % 24).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  return { startTime: format(start), endTime: format(start + duration) };
});

export default function Timetables({ mode = "view" }) {
  const [classes, setClasses] = useState([]);
  const [saved, setSaved] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [timetable, setTimetable] = useState(null);
  const [filterKind, setFilterKind] = useState("class");
  const [filterValue, setFilterValue] = useState("");
  const [classIds, setClassIds] = useState([]);
  const [allSections, setAllSections] = useState(true);
  const [department, setDepartment] = useState("");
  const [semester, setSemester] = useState("");
  const [filterDepartment, setFilterDepartment] = useState("");
  const [filterSemester, setFilterSemester] = useState("");
  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [config, setConfig] = useState({ workingDays: days.slice(0, 5), periodsPerDay: 7, periodDurationMinutes: 60, startTime: "09:00", periodTimes: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [aiExplanation, setAiExplanation] = useState("");
  const [editingEntry, setEditingEntry] = useState(null);
  const [editDay, setEditDay] = useState("Monday");
  const [editPeriod, setEditPeriod] = useState(1);

  const load = async () => {
    const [classResponse, timetableResponse] = await Promise.all([api.get("/classes"), api.get("/timetables")]);
    setClasses(classResponse.data.data || []);
    setSaved(timetableResponse.data.data || []);
    const pendingId = localStorage.getItem("openTimetableId");
    if (pendingId && (timetableResponse.data.data || []).some((item) => item._id === pendingId)) {
      setSelectedId(pendingId);
      localStorage.removeItem("openTimetableId");
    }
  };
  useEffect(() => { load().catch((error) => setMessage(error.response?.data?.message || "Could not load timetable data.")); }, []);
  useEffect(() => { api.get("/academic/options").then(({ data }) => setDepartments(data.data.departments || [])).catch((error) => setOptionsError(error.response?.data?.message || "Could not load departments for this academic year.")); }, []);
  useEffect(() => {
    let cancelled = false;
    setSemesters([]); setSections([]); setOptionsError("");
    if (!department) return () => { cancelled = true; };
    setOptionsLoading(true);
    api.get("/academic/options", { params: { department } }).then(({ data }) => { if (!cancelled) setSemesters(data.data.semesters || []); })
      .catch((error) => { if (!cancelled) setOptionsError(error.response?.data?.message || "Could not load semesters."); })
      .finally(() => { if (!cancelled) setOptionsLoading(false); });
    return () => { cancelled = true; };
  }, [department]);
  useEffect(() => {
    let cancelled = false;
    setSections([]); setClassIds([]); setAllSections(true); setOptionsError("");
    if (!department || !semester) return () => { cancelled = true; };
    setOptionsLoading(true);
    api.get("/academic/options", { params: { department, semester } }).then(({ data }) => { if (!cancelled) setSections(data.data.sections || []); })
      .catch((error) => { if (!cancelled) setOptionsError(error.response?.data?.message || "Could not load sections."); })
      .finally(() => { if (!cancelled) setOptionsLoading(false); });
    return () => { cancelled = true; };
  }, [department, semester]);
  useEffect(() => {
    const yearId = localStorage.getItem("academicYearId");
    if (!yearId) return;
    api.get(`/academic-years/${yearId}`).then(({ data }) => {
      const yearConfig = data.data.configuration || {};
      setConfig((current) => ({ ...current, ...yearConfig, workingDays: yearConfig.workingDays || current.workingDays, periodTimes: yearConfig.periodTimes || [] }));
    }).catch((error) => setMessage(error.response?.data?.message || "Could not load the selected year's timetable settings."));
  }, []);
  useEffect(() => {
    if (mode !== "generate") return;
    const raw = localStorage.getItem("aiGenerationPreset");
    if (!raw) return;
    try {
      const preset = JSON.parse(raw);
      if (preset.academicYearId === localStorage.getItem("academicYearId")) {
        setDepartment(preset.department || "");
        setSemester(preset.semester == null ? "" : String(preset.semester));
        setClassIds(preset.classIds || []);
        setAllSections(!preset.classIds?.length);
      }
    } catch { setMessage("AI generation filters could not be loaded. Select them manually."); }
    localStorage.removeItem("aiGenerationPreset");
  }, [mode]);
  useEffect(() => {
    if (!selectedId) return;
    api.get(`/timetables/${selectedId}`).then((response) => {
      const loaded = response.data.data;
      setTimetable(loaded);
      const ids = Array.isArray(loaded.config?.classIds) ? loaded.config.classIds : [];
      const sectionClasses = ids.length ? classes.filter((item) => ids.includes(item._id)) : [];
      const first = sectionClasses[0] || classes.find((item) => String(item._id) === String(loaded.entries?.[0]?.class?._id)) || loaded.entries?.[0]?.class;
      const defaultSectionValue = ids.length > 1 ? "__ALL__" : (first?._id || "__ALL__");
      setFilterDepartment(first?.department || "");
      setFilterSemester(first?.semester == null ? "" : String(first.semester));
      setFilterValue(defaultSectionValue);
    }).catch((error) => setMessage(error.response?.data?.message || "Could not load timetable."));
  }, [selectedId, classes]);

  const visibleEntries = useMemo(() => {
    const entries = timetable?.entries || [];
    if (!filterValue || filterValue === "__ALL__") return entries;
    if (filterKind === "class") return filterEntriesBySection(entries, filterValue);
    return entries.filter((entry) => (filterKind === "teacher" ? entry.teacher?._id : entry.room?._id) === filterValue);
  }, [timetable, filterKind, filterValue]);
  const savedClasses = useMemo(() => {
    return getTimetableSections(timetable, classes);
  }, [timetable, classes]);
  const filterDepartments = useMemo(() => [...new Set(savedClasses.map((item) => item.department).filter(Boolean))], [savedClasses]);
  const filterSemesters = useMemo(() => [...new Set(savedClasses.filter((item) => !filterDepartment || item.department === filterDepartment).map((item) => Number(item.semester)))].sort((a, b) => a - b), [savedClasses, filterDepartment]);
  const filterSections = useMemo(() => savedClasses.filter((item) => (!filterDepartment || item.department === filterDepartment) && (!filterSemester || Number(item.semester) === Number(filterSemester))), [savedClasses, filterDepartment, filterSemester]);
  const filterOptions = useMemo(() => {
    const entries = timetable?.entries || [];
    if (filterKind === "class") {
      return filterSections.map((item) => ({ id: item._id, label: `${item.className} · ${item.section}` }));
    }
    if (filterKind === "teacher") return [...new Map(entries.map((item) => [item.teacher?._id, item.teacher])).values()].filter(Boolean).map((item) => ({ id: item._id, label: item.name }));
    return [...new Map(entries.map((item) => [item.room?._id, item.room])).values()].filter(Boolean).map((item) => ({ id: item._id, label: item.roomNumber }));
  }, [timetable, filterKind, filterSections]);
  const generate = async (event) => {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      if (!department || !semester) throw new Error("Select a department and semester to generate the timetable.");
      if (!allSections && classIds.length === 0) throw new Error("Select All Sections or choose at least one section.");
      const scopedClasses = allSections ? sections : sections.filter((item) => classIds.includes(item._id));
      if (!scopedClasses.length) throw new Error("No sections are available for this department and semester.");
      const sameCohort = scopedClasses.every((item) => item.department === scopedClasses[0]?.department && item.semester === scopedClasses[0]?.semester);
      const title = scopedClasses.length ? sameCohort ? `${scopedClasses[0].department} · Semester ${scopedClasses[0].semester} · Sections ${scopedClasses.map((item) => item.section).join(", ")}` : `${scopedClasses.length} selected classes` : "Generated Timetable";
      const response = await api.post("/timetables/generate", { ...config, title, classIds: allSections ? [] : classIds, allSections, department, semester: Number(semester) });
      setTimetable(response.data.data); setSelectedId(response.data.data._id);
      setFilterKind("class");
      setFilterDepartment(department);
      setFilterSemester(String(semester));
      setFilterValue("__ALL__");
      await load();
      setMessage(`${response.data.data.status.toUpperCase()} · ${response.data.message}`);
    } catch (error) { setMessage(error.response?.data?.message || error.message || "Timetable generation failed."); }
    finally { setBusy(false); }
  };
  const validate = async () => {
    if (!timetable?._id) return;
    setBusy(true);
    try { const response = await api.post(`/timetables/${timetable._id}/validate`); const diagnostics = await api.get(`/timetables/${timetable._id}/diagnostics`); setTimetable({ ...timetable, validation: response.data.data, diagnostics: diagnostics.data.data }); setMessage(`Validation ${response.data.data.status}: ${response.data.data.errors.length} errors, ${response.data.data.warnings.length} warnings.`); }
    catch (error) { setTimetable({ ...timetable, validation: error.response?.data?.data }); setMessage(error.response?.data?.message || "Validation failed."); }
    finally { setBusy(false); }
  };
  const explainWithAI = async () => {
    if (!timetable) return;
    setBusy(true); setAiExplanation("");
    const report = {
      timetable: {
        title: timetable.title,
        status: timetable.status,
        requestedSessions: timetable.summary?.requestedSessions,
        scheduledSessions: timetable.summary?.scheduledSessions,
        unscheduledSessions: timetable.summary?.unscheduledSessions,
      },
      validation: {
        overallStatus: timetable.validation?.overallStatus,
        errors: (timetable.validation?.errors || []).slice(0, 30).map(({ code, message }) => ({ code, message })),
        warningGroups: (timetable.validation?.warningGroups || []).slice(0, 30).map(({ code, message, affectedSessionCount }) => ({ code, message, affectedSessionCount })),
        unverifiedConstraints: (timetable.validation?.unverifiedConstraints || []).slice(0, 20),
      },
      diagnostics: timetable.diagnostics ? {
        optimizationScore: timetable.diagnostics.optimizationScore,
        quality: timetable.diagnostics.quality,
      } : null,
      unscheduled: (timetable.unscheduled || []).slice(0, 20).map(({ className, subjectCode, sessionType, batch, reason }) => ({ className, subjectCode, sessionType, batch, reason })),
    };
    try {
      const { data } = await api.post("/ai/explain", { report }, { timeout: 45000 }); setAiExplanation(data.data.answer);
    } catch (error) { setMessage(error.response?.data?.message || "Gemini explanations are unavailable. The saved validation report remains unchanged."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!timetable?._id) return;
    if (!window.confirm("Delete this saved timetable?")) return;
    setBusy(true);
    try { await api.delete(`/timetables/${timetable._id}`); setTimetable(null); setSelectedId(""); await load(); setMessage("Timetable deleted."); }
    catch (error) { setMessage(error.response?.data?.message || "Could not delete timetable."); }
    finally { setBusy(false); }
  };
  const beginEdit = (entry) => { setEditingEntry(entry._id); setEditDay(entry.day); setEditPeriod(entry.startPeriod); };
  const saveEdit = async () => {
    if (!timetable || !editingEntry) return;
    setBusy(true); setMessage("");
    try {
      const times = timetable.config.periodTimes || makePeriods(timetable.config.startTime, timetable.config.periodsPerDay, timetable.config.periodDurationMinutes);
      const entries = timetable.entries.map((entry) => entry._id !== editingEntry ? entry : ({ ...entry, day: editDay, startPeriod: Number(editPeriod), startTime: times[Number(editPeriod) - 1]?.startTime, endTime: times[Number(editPeriod) + entry.periodLength - 2]?.endTime }));
      const response = await api.put(`/timetables/${timetable._id}`, { entries });
      setTimetable(response.data.data); setEditingEntry(null); setMessage("Session saved after constraint validation."); await load();
    } catch (error) { setMessage(error.response?.data?.message || "The edit violates a scheduling constraint."); }
    finally { setBusy(false); }
  };
  const exportCsv = () => {
    if (!timetable) return;
    const rows = [["Day", "Period", "Start", "End", "Class", "Section", "Batch", "Subject", "Teacher", "Room", "Type"], ...visibleEntries.map((entry) => [entry.day, entry.startPeriod, entry.startTime, entry.endTime, entry.class?.className || "", entry.class?.section || "", entry.batch || "", `${entry.subject?.subjectCode || ""} ${entry.subject?.subjectName || ""}`, entry.teacher?.name || "", entry.room?.roomNumber || "", entry.sessionType])];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })); link.download = `${timetable.title || "timetable"}.csv`; link.click(); URL.revokeObjectURL(link.href);
  };
  const exportExcel = () => {
    if (!timetable) return;
    const rows = [["Day", "Period", "Time", "Class", "Section", "Batch", "Subject", "Teacher", "Room", "Session type"], ...visibleEntries.map((entry) => [entry.day, `${entry.startPeriod}${entry.periodLength > 1 ? `-${entry.startPeriod + entry.periodLength - 1}` : ""}`, `${entry.startTime}-${entry.endTime}`, entry.class?.className || "", entry.class?.section || "", entry.batch || "", `${entry.subject?.subjectCode || ""} ${entry.subject?.subjectName || ""}`, entry.teacher?.name || "", entry.room?.roomNumber || "", entry.sessionType])];
    const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const table = `<table><thead><tr>${rows[0].map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const blob = new Blob([`<html><meta charset="utf-8"><body>${table}</body></html>`], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `${timetable.title || "timetable"}.xls`; link.click(); URL.revokeObjectURL(url);
  };
  const periodLabel = (period) => {
    const configured = timetable?.config?.periodTimes?.[period - 1];
    if (configured) return `${configured.startTime}–${configured.endTime}`;
    const start = (Number(timetable?.config?.startTime?.slice(0, 2)) * 60 + Number(timetable?.config?.startTime?.slice(3, 5)) || 540) + (period - 1) * (timetable?.config?.periodDurationMinutes || 60);
    const format = (value) => `${String(Math.floor(value / 60) % 24).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
    return `${format(start)}–${format(start + (timetable?.config?.periodDurationMinutes || 60))}`;
  };
  const renderGrid = (gridEntries, scopeClassId = "") => {
    const slots = groupEntriesBySlot(gridEntries);
    const workingDays = timetable.config?.workingDays || days.slice(0, 5);
    return <div className="timetable-grid-wrap"><table className="timetable-grid"><thead><tr><th>Period</th>{workingDays.map((day) => <th key={day}>{day}</th>)}</tr></thead><tbody>{Array.from({ length: timetable.config?.periodsPerDay || 0 }, (_, index) => index + 1).map((period) => {
      const current = timetable.config?.periodTimes?.[period - 1];
      const previous = timetable.config?.periodTimes?.[period - 2];
      const hasBreak = period > 1 && previous && current && previous.endTime < current.startTime;
      return <Fragment key={period}>{hasBreak && <tr className="timetable-break-row"><th colSpan={workingDays.length + 1}>Break · {previous.endTime}–{current.startTime}</th></tr>}<tr><th><span>Period {period}</span><small>{periodLabel(period)}</small></th>{workingDays.map((day) => {
        const entriesAtSlot = slots.get(`${day}|${period}`) || [];
        const continuing = gridEntries.some((entry) => entry.day === day && Number(entry.startPeriod) < period && Number(entry.startPeriod) + Number(entry.periodLength) > period);
        if (continuing) return null;
        const block = (timetable.config?.specialBlocks || []).find((item) => (!item.days?.length || item.days.includes(day)) && Number(item.startPeriod) === period && (!scopeClassId || !(item.classIds || []).length || item.classIds.some((id) => String(id?._id || id) === String(scopeClassId))));
        const rowSpan = Math.max(1, ...entriesAtSlot.map((entry) => Number(entry.periodLength) || 1));
        return <td key={day} rowSpan={rowSpan}>{entriesAtSlot.length ? entriesAtSlot.map((entry) => <article key={entry._id} className={`session-card ${entry.sessionType === "Laboratory" ? "lab" : entry.sessionType === "Seminar" ? "seminar" : ""}`}><strong>{entry.subject?.subjectCode}</strong><span>{entry.subject?.subjectName}</span><small>{entry.teacher?.name}{entry.batch ? ` · Batch ${entry.batch}` : ""}</small><small>{entry.room?.roomNumber} · {entry.room?.roomType} · {entry.sessionType}</small>{entry.periodLength > 1 && <em>{entry.periodLength} consecutive periods</em>}<button className="session-edit" onClick={() => beginEdit(entry)}>Edit session</button></article>) : block ? <article className="session-card special"><strong>{block.name}</strong><span>{block.kind || "Special block"}</span></article> : <span className="empty-slot">—</span>}</td>;
      })}</tr></Fragment>;
    })}</tbody></table></div>;
  };
  const allSectionSchedules = filterSections.map((klass) => ({ klass, entries: (timetable?.entries || []).filter((entry) => String(entry.class?._id || entry.class) === String(klass._id)) }));

  return <section className="timetable-page">
    <header className="timetable-heading"><div><span className="timetable-kicker">SCHEDULING WORKSPACE</span><h1>{mode === "generate" ? "Generate timetable" : "Timetable viewer"}</h1><p>Schedules are saved with their validation report and any unresolved sessions.</p></div>
      <label>Saved generation<select value={selectedId} onChange={(event) => { setTimetable(null); setSelectedId(event.target.value); }}><option value="">Choose a timetable</option>{saved.map((item) => <option value={item._id} key={item._id}>{item.title} · {item.status} · {new Date(item.createdAt).toLocaleDateString()}</option>)}</select></label>
    </header>
    {mode === "generate" && <form className="timetable-config" onSubmit={generate}>
      <label>Department<select required value={department} onChange={(event) => { setDepartment(event.target.value); setSemester(""); setClassIds([]); setAllSections(true); }}><option value="">Select department</option>{departments.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Semester<select required disabled={!department || optionsLoading} value={semester} onChange={(event) => { setSemester(event.target.value); setClassIds([]); setAllSections(true); }}><option value="">{department ? "Select semester" : "Select a department first"}</option>{semesters.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label>Classes / Sections<select multiple disabled={!department || !semester || optionsLoading || sections.length === 0} value={allSections ? ["ALL"] : classIds} onChange={(event) => { const values = Array.from(event.target.selectedOptions, (option) => option.value); if (values.includes("ALL")) { setAllSections(true); setClassIds([]); } else if (values.length) { setAllSections(false); setClassIds(values); } else setMessage("Select All Sections or at least one individual section."); }}><option value="ALL">All Sections</option>{sections.map((item) => <option key={item._id} value={item._id}>{item.className} · Section {item.section}</option>)}</select><small>{optionsLoading ? "Loading academic options…" : optionsError || (!department || !semester ? "Select a department and semester to load available sections." : sections.length === 0 ? "No active sections are available for this selection." : "Select All Sections or choose one or more individual sections.")}</small></label>
      <label>Periods per day<input type="number" min="1" max="12" value={config.periodsPerDay} onChange={(event) => { const periodsPerDay = Number(event.target.value); setConfig({ ...config, periodsPerDay, periodTimes: makePeriods(config.startTime, periodsPerDay, config.periodDurationMinutes) }); }}/></label>
      <label>Period minutes<input type="number" min="30" max="180" step="5" value={config.periodDurationMinutes} onChange={(event) => { const periodDurationMinutes = Number(event.target.value); setConfig({ ...config, periodDurationMinutes, periodTimes: makePeriods(config.startTime, config.periodsPerDay, periodDurationMinutes) }); }}/></label>
      <label>Start time<input type="time" value={config.startTime} onChange={(event) => { const startTime = event.target.value; setConfig({ ...config, startTime, periodTimes: makePeriods(startTime, config.periodsPerDay, config.periodDurationMinutes) }); }}/></label>
      <fieldset><legend>Working days</legend><div className="day-checkboxes">{days.map((day) => <label key={day}><input type="checkbox" checked={config.workingDays.includes(day)} onChange={() => setConfig({ ...config, workingDays: config.workingDays.includes(day) ? config.workingDays.filter((item) => item !== day) : [...config.workingDays, day] })}/>{day.slice(0, 3)}</label>)}</div></fieldset>
      <button disabled={busy || config.workingDays.length === 0}>{busy ? "Working…" : "Generate schedule"}</button>
    </form>}
    {message && <div className="timetable-message" role="status">{message}</div>}
    {timetable && <>
      <div className="timetable-result-bar"><div><strong>{timetable.title}</strong><span>{visibleEntries.length} visible / {timetable.summary?.scheduledSessions || 0} scheduled · {timetable.status}</span></div><div className="timetable-actions">      <label>View by<select value={filterKind} onChange={(event) => { setFilterKind(event.target.value); if (event.target.value === "class") { setFilterValue(filterSections.length > 1 ? "__ALL__" : (filterSections[0]?._id || "__ALL__")); } else { setFilterValue(""); } }}><option value="class">Section</option><option value="teacher">Teacher</option><option value="room">Room</option></select></label>{filterKind === "class" ? <><label>Department<select value={filterDepartment} onChange={(event) => { const nextDepartment = event.target.value; const nextSemester = savedClasses.find((item) => item.department === nextDepartment)?.semester; setFilterDepartment(nextDepartment); setFilterSemester(nextSemester == null ? "" : String(nextSemester)); const nextClass = savedClasses.find((item) => item.department === nextDepartment && Number(item.semester) === Number(nextSemester)); setFilterValue(nextClass?._id || "__ALL__"); }}><option value="">All departments</option>{filterDepartments.map((item) => <option key={item}>{item}</option>)}</select></label><label>Semester<select value={filterSemester} onChange={(event) => { const nextSemester = event.target.value; setFilterSemester(nextSemester); setFilterValue(savedClasses.find((item) => (!filterDepartment || item.department === filterDepartment) && Number(item.semester) === Number(nextSemester))?._id || "__ALL__"); }}><option value="">All semesters</option>{filterSemesters.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label>Section<select value={filterValue} onChange={(event) => setFilterValue(event.target.value)}><option value="__ALL__">All Sections overview</option>{filterOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label></> : <label>{filterKind}<select value={filterValue} onChange={(event) => setFilterValue(event.target.value)}><option value="">All {filterKind}s</option>{filterOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}<button onClick={validate} disabled={busy}>Validate</button><button onClick={explainWithAI} disabled={busy}>Explain report with AI</button><button onClick={exportCsv}>CSV</button><button onClick={exportExcel}>Excel</button><button onClick={() => window.print()}>Print / PDF</button><button className="danger" onClick={remove} disabled={busy}>Delete</button></div></div>      {aiExplanation && <section className="diagnostic-panel"><strong>Gemini explanation</strong><p>{aiExplanation}</p></section>}
      {timetable.validation?.errors?.length > 0 && <details className="diagnostic-panel"><summary>Errors ({timetable.validation.errors.length})</summary><ul className="diagnostic-errors">{timetable.validation.errors.map((item, index) => <li key={`${item.code}-${index}`}>{item.message}</li>)}</ul></details>}
      {timetable.diagnostics && <section className="diagnostic-panel"><div className="diagnostic-panel-heading"><strong>Scheduling diagnostics</strong><span>Optimization score {timetable.diagnostics.optimizationScore}/100</span></div><div className="diagnostic-summary"><span>{timetable.diagnostics.teacherUtilization?.length || 0} teachers tracked</span><span>{timetable.diagnostics.roomUtilization?.length || 0} rooms tracked</span></div><DiagnosticsCharts diagnostics={timetable.diagnostics}/></section>}
      {timetable.unscheduled?.length > 0 && <details className="unscheduled"><summary>{timetable.unscheduled.length} unscheduled sessions</summary><ul>{timetable.unscheduled.map((item, index) => <li key={index}><strong>{item.className} · {item.subjectCode}</strong> — {item.reason}</li>)}</ul></details>}
      {editingEntry && <div className="timetable-edit-bar"><strong>Move selected session</strong><label>Day<select value={editDay} onChange={(event) => setEditDay(event.target.value)}>{timetable.config.workingDays.map((day) => <option key={day}>{day}</option>)}</select></label><label>Starting period<input type="number" min="1" max={timetable.config.periodsPerDay} value={editPeriod} onChange={(event) => setEditPeriod(Number(event.target.value))}/></label><button onClick={saveEdit} disabled={busy}>Save validated edit</button><button className="secondary" onClick={() => setEditingEntry(null)}>Cancel</button></div>}
      {filterKind === "class" && filterValue === "__ALL__" ? <div className="section-timetable-overview">{allSectionSchedules.length ? allSectionSchedules.map(({ klass, entries }) => <section className="section-timetable-card" key={klass._id}><h2>{klass.department} · Semester {klass.semester} · Section {klass.section}</h2>{entries.length ? renderGrid(entries, klass._id) : <p>No sessions are scheduled for this section.</p>}</section>) : <p>No sections are included in this saved timetable.</p>}</div> : visibleEntries.length ? renderGrid(visibleEntries, filterKind === "class" ? filterValue : "") : <div className="empty-timetable">No sessions are scheduled for the selected filter.</div>}
    </>}
  </section>;
}
