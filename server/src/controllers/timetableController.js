import mongoose from "mongoose";
import Teacher from "../models/Teacher.js";
import Subject from "../models/Subject.js";
import Class from "../models/Class.js";
import Room from "../models/Room.js";
import Timetable from "../models/Timetable.js";
import { validateTimetable } from "../services/timetableValidator.js";
import { DEFAULT_DAYS, ALL_DAYS, buildTasks, scheduleTasks } from "../services/scheduler.js";
import { analyzeAcademicReadiness } from "../services/academicReadiness.js";
import { buildSchedulingDiagnostics } from "../services/schedulingDiagnostics.js";

function populateEntries(query, academicYearId) {
  return query
    .populate({ path: "entries.class", match: { academicYearId }, select: "className department semester section academicYear studentStrength batches" })
    .populate({ path: "entries.subject", match: { academicYearId }, select: "subjectCode subjectName weeklyLectures requiresLab" })
    .populate({ path: "entries.teacher", match: { academicYearId }, select: "teacherId name department" })
    .populate({ path: "entries.room", match: { academicYearId }, select: "roomNumber roomName roomType department capacity" });
}

function subjectsForClasses(subjects, classes) {
  const cohorts = new Set(classes.map((item) => `${String(item.department).trim().toLowerCase()}|${Number(item.semester)}|${String(item.section).trim().toUpperCase()}`));
  return subjects.filter((subject) => {
    const section = String(subject.section || subject.subjectCode?.split("-").at(-1) || "").trim().toUpperCase();
    return cohorts.has(`${String(subject.department).trim().toLowerCase()}|${Number(subject.semester)}|${section}`);
  });
}

function classesForSavedTimetable(timetable, classes) {
  const ids = timetable.config.classIds || [];
  return ids.length ? classes.filter((item) => ids.includes(String(item._id))) : classes;
}

export function selectGenerationClasses(allClasses, { classIds, allSections = false, department, semester }) {
  const dept = String(department || "").trim().toLowerCase();
  const sem = Number(semester);
  if (!dept || !Number.isInteger(sem) || sem < 1 || sem > 12) {
    const error = new Error("Department and semester are required for timetable generation.");
    error.status = 400;
    throw error;
  }
  const scoped = allClasses.filter((item) => String(item.department).trim().toLowerCase() === dept && Number(item.semester) === sem);
  if (allSections === true && Array.isArray(classIds) && classIds.length) {
    const error = new Error("Choose All Sections or specific sections, not both."); error.status = 400; throw error;
  }
  if (allSections !== true && (!Array.isArray(classIds) || classIds.length === 0)) {
    const error = new Error("Select All Sections or choose at least one section."); error.status = 400; throw error;
  }
  if (allSections !== true) {
    if (new Set(classIds.map(String)).size !== classIds.length) { const error = new Error("Selected section IDs must be unique."); error.status = 400; throw error; }
    const ids = new Set(classIds.map(String));
    const selected = scoped.filter((item) => ids.has(String(item._id)));
    if (selected.length !== ids.size) {
      const error = new Error("Every selected class must belong to the selected department, semester, and academic year.");
      error.status = 400;
      throw error;
    }
    return selected;
  }
  return scoped;
}

export async function generateTimetable(req, res) {
  try {
    const yearConfig = req.academicYear.configuration || {};
    const workingDays = req.body.workingDays ?? yearConfig.workingDays ?? DEFAULT_DAYS;
    const periodsPerDay = Number(req.body.periodsPerDay ?? yearConfig.periodsPerDay ?? 7);
    const periodDurationMinutes = Number(req.body.periodDurationMinutes ?? yearConfig.periodDurationMinutes ?? 55);
    const startTime = req.body.startTime ?? yearConfig.startTime ?? "09:00";
    const generatedPeriods = Array.from({ length: periodsPerDay }, (_, index) => {
      const start = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5)) + index * periodDurationMinutes;
      const end = start + periodDurationMinutes;
      const format = (value) => `${String(Math.floor(value / 60) % 24).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
      return { startTime: format(start), endTime: format(end) };
    });
    const periodTimes = req.body.periodTimes ?? (yearConfig.periodTimes?.length === periodsPerDay ? yearConfig.periodTimes : generatedPeriods);
    const title = String(req.body.title || "Generated Timetable").trim();

    if (
      !Array.isArray(workingDays) ||
      workingDays.length === 0 ||
      workingDays.some((day) => !ALL_DAYS.includes(day)) ||
      new Set(workingDays).size !== workingDays.length
    ) {
      return res.status(400).json({
        success: false,
        message: "workingDays must be a non-empty list of unique valid weekdays.",
      });
    }

    if (!Number.isInteger(periodsPerDay) || periodsPerDay < 1 || periodsPerDay > 12) {
      return res.status(400).json({
        success: false,
        message: "periodsPerDay must be an integer between 1 and 12.",
      });
    }

    if (
      !Number.isInteger(periodDurationMinutes) ||
      periodDurationMinutes < 30 ||
      periodDurationMinutes > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "periodDurationMinutes must be an integer between 30 and 180.",
      });
    }

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
      return res.status(400).json({
        success: false,
        message: "startTime must use 24-hour HH:mm format, for example 09:00.",
      });
    }
    if (!Array.isArray(periodTimes) || periodTimes.length !== periodsPerDay || periodTimes.some((period) => !period || !/^([01]\d|2[0-3]):[0-5]\d$/.test(period.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(period.endTime) || period.startTime >= period.endTime) || periodTimes[0]?.startTime !== startTime || periodTimes.some((period, index) => index > 0 && period.startTime < periodTimes[index - 1].endTime)) {
      return res.status(400).json({ success: false, message: "periodTimes must contain one valid, ordered, non-overlapping start/end pair per period." });
    }

    const config = {
      workingDays,
      periodsPerDay,
      periodDurationMinutes,
      startTime,
      periodTimes,
      classIds: [],
      department: String(req.body.department).trim(),
      semester: Number(req.body.semester),
      specialBlocks: req.academicYear.specialBlocks || [],
    };

    if (!req.body.department || req.body.semester == null) return res.status(400).json({ success: false, message: "Department and semester are required for timetable generation." });
    const classFilter = { isActive: true, academicYearId: req.academicYearId };
    classFilter.department = String(req.body.department).trim();
    const semester = Number(req.body.semester);
    if (!Number.isInteger(semester) || semester < 1 || semester > 12) return res.status(400).json({ success: false, message: "semester must be an integer between 1 and 12." });
    classFilter.semester = semester;
    if (typeof req.body.allSections !== "boolean") return res.status(400).json({ success: false, message: "allSections must explicitly be true or false." });
    if (req.body.allSections && Array.isArray(req.body.classIds) && req.body.classIds.length) return res.status(400).json({ success: false, message: "Choose All Sections or specific sections, not both." });
    if (!req.body.allSections && (!Array.isArray(req.body.classIds) || req.body.classIds.length === 0)) return res.status(400).json({ success: false, message: "Select All Sections or choose at least one section." });
    if (!req.body.allSections && req.body.classIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ success: false, message: "classIds must contain valid class IDs." });
    }
    if (!req.body.allSections) {
      if (req.body.classIds.some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ success: false, message: "classIds must contain valid class IDs." });
      classFilter._id = { $in: req.body.classIds };
    }
    const [teachers, subjects, candidates, rooms] = await Promise.all([
      Teacher.find({ isActive: true, academicYearId: req.academicYearId }),
      Subject.find({ isActive: true, academicYearId: req.academicYearId }).populate("assignedTeachers", "_id academicYearId"),
      Class.find(classFilter),
      Room.find({ academicYearId: req.academicYearId }),
    ]);
    const classes = selectGenerationClasses(candidates, { classIds: req.body.classIds, allSections: req.body.allSections, department: req.body.department, semester });
    config.classIds = classes.map((item) => String(item._id));
    const scopedSubjects = subjectsForClasses(subjects, classes);

      if (classes.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one active class before generating a timetable.",
      });
    }
    if (scopedSubjects.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No active subjects match the selected department, semester, and sections.",
      });
    }
    if (teachers.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one active teacher before generating a timetable.",
      });
    }
    if (rooms.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one room before generating a timetable.",
      });
    }

    const { tasks, configurationProblems } = buildTasks(classes, scopedSubjects);
    if (tasks.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          "No sessions could be created from your current data. Check subject weeklyLectures and class department/semester values.",
        configurationProblems,
      });
    }

    const { entries, unscheduled } = scheduleTasks(tasks, teachers, rooms, config);
    const finalUnscheduled = [
      ...configurationProblems,
      ...unscheduled.map(({ _taskKey, ...item }) => item),
    ];
    const validation = validateTimetable({ entries, config, classes, subjects: scopedSubjects, teachers, rooms, expectedTasks: tasks });
    const academicReadiness = analyzeAcademicReadiness({ teachers, subjects: scopedSubjects, classes, rooms });
    const conflictCount = validation.totalConflicts;
    const hardValidationErrors = validation.errors.filter((item) => item.code !== "MISSING_REQUIRED_SESSIONS");
    const status =
      hardValidationErrors.length > 0
        ? "failed"
        : finalUnscheduled.length === 0 && entries.length === tasks.length
          ? validation.overallStatus === "VALID" ? "complete" : "complete_unverified"
            : entries.length > 0
            ? "partial"
            : "failed";
    const diagnostics = buildSchedulingDiagnostics({ entries, config, classes, subjects: scopedSubjects, teachers, rooms, validation, unscheduled: finalUnscheduled });

    const timetable = await Timetable.create({
      title,
      academicYearId: req.academicYearId,
      config,
      entries,
      unscheduled: finalUnscheduled,
      status,
      summary: {
        requestedSessions: tasks.length,
        scheduledSessions: entries.length,
        unscheduledSessions: tasks.length - entries.length + configurationProblems.length,
        conflictCount,
      },
      validation,
      academicReadiness,
      diagnostics,
    });

    const populated = await populateEntries(Timetable.findById(timetable._id), req.academicYearId);
    return res.status(201).json({
      success: true,
      message:
        status === "complete"
          ? "Timetable generated and independently validated."
          : status === "complete_unverified"
            ? "All requested sessions were scheduled, but important constraints remain unverified. Review the validation warnings."
          : status === "partial"
            ? "A partial timetable was generated. Review unscheduled sessions and fix the listed constraints."
            : "Timetable generation could not produce a valid schedule. Review the configuration and unscheduled sessions.",
      data: await populated,
    });
  } catch (error) {
    console.error("Generate timetable error:", error);
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Failed to generate timetable.",
      error: error.message,
    });
  }
}

export async function getTimetables(req, res) {
  try {
    const timetables = await Timetable.find({ academicYearId: req.academicYearId })
      .sort({ createdAt: -1 })
      .select("title config status summary createdAt updatedAt");
    return res.status(200).json({ success: true, count: timetables.length, data: timetables });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch timetables.",
      error: error.message,
    });
  }
}

export async function getTimetableById(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid timetable ID." });
    }

    const timetable = await populateEntries(Timetable.findOne({ _id: req.params.id, academicYearId: req.academicYearId }), req.academicYearId);
    const result = await timetable;

    if (!result) {
      return res.status(404).json({ success: false, message: "Timetable not found." });
    }

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch timetable.",
      error: error.message,
    });
  }
}

export async function validateSavedTimetable(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid timetable ID." });
  const timetable = await Timetable.findOne({ _id: req.params.id, academicYearId: req.academicYearId });
  if (!timetable) return res.status(404).json({ success: false, message: "Timetable not found." });
  const [classes, subjects, teachers, rooms] = await Promise.all([Class.find({ academicYearId: req.academicYearId }), Subject.find({ academicYearId: req.academicYearId }).populate("assignedTeachers", "_id academicYearId"), Teacher.find({ academicYearId: req.academicYearId }), Room.find({ academicYearId: req.academicYearId })]);
  const scopedClasses = classesForSavedTimetable(timetable, classes).filter((item) => item.isActive);
  const scopedSubjects = subjectsForClasses(subjects.filter((item) => item.isActive), scopedClasses);
  const { tasks } = buildTasks(scopedClasses, scopedSubjects);
  const validation = validateTimetable({ entries: timetable.entries, config: timetable.config, classes: scopedClasses, subjects: scopedSubjects, teachers, rooms, expectedTasks: tasks });
  const academicReadiness = analyzeAcademicReadiness({ teachers, subjects: scopedSubjects, classes: scopedClasses, rooms });
  const diagnostics = buildSchedulingDiagnostics({ entries: timetable.entries, config: timetable.config, classes: scopedClasses, subjects: scopedSubjects, teachers, rooms, validation, unscheduled: timetable.unscheduled });
  timetable.validation = validation;
  timetable.academicReadiness = academicReadiness;
  timetable.diagnostics = diagnostics;
  timetable.summary.conflictCount = validation.totalConflicts;
  await timetable.save();
  return res.status(validation.valid ? 200 : 422).json({ success: validation.valid, data: validation });
}

export async function getTimetableDiagnostics(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid timetable ID." });
  const timetable = await Timetable.findOne({ _id: req.params.id, academicYearId: req.academicYearId });
  if (!timetable) return res.status(404).json({ success: false, message: "Timetable not found." });
  const [allClasses, subjects, teachers, rooms] = await Promise.all([Class.find({ academicYearId: req.academicYearId }), Subject.find({ academicYearId: req.academicYearId }), Teacher.find({ academicYearId: req.academicYearId }), Room.find({ academicYearId: req.academicYearId })]);
  const classes = classesForSavedTimetable(timetable, allClasses);
  const scopedSubjects = subjectsForClasses(subjects, classes);
  const report = buildSchedulingDiagnostics({ entries: timetable.entries, config: timetable.config, classes, subjects: scopedSubjects, teachers, rooms, validation: timetable.validation, unscheduled: timetable.unscheduled });
  timetable.diagnostics = report;
  await timetable.save();
  return res.status(200).json({ success: true, data: report });
}

export async function updateTimetable(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid timetable ID." });
  if (!Array.isArray(req.body.entries)) return res.status(400).json({ success: false, message: "entries must be an array." });
  const timetable = await Timetable.findOne({ _id: req.params.id, academicYearId: req.academicYearId });
  if (!timetable) return res.status(404).json({ success: false, message: "Timetable not found." });
  const [allClasses, subjects, teachers, rooms] = await Promise.all([Class.find({ academicYearId: req.academicYearId }), Subject.find({ academicYearId: req.academicYearId }).populate("assignedTeachers", "_id academicYearId"), Teacher.find({ academicYearId: req.academicYearId }), Room.find({ academicYearId: req.academicYearId })]);
  const classes = classesForSavedTimetable(timetable, allClasses).filter((item) => item.isActive);
  const scopedSubjects = subjectsForClasses(subjects.filter((item) => item.isActive), classes);
  const { tasks } = buildTasks(classes, scopedSubjects);
  const validation = validateTimetable({ entries: req.body.entries, config: timetable.config, classes, subjects: scopedSubjects, teachers, rooms, expectedTasks: tasks });
  if (validation.errors.some((item) => item.code !== "MISSING_REQUIRED_SESSIONS")) {
    return res.status(422).json({ success: false, message: "The edited timetable violates scheduling constraints.", data: validation });
  }
  timetable.entries = req.body.entries;
  if (typeof req.body.title === "string" && req.body.title.trim()) timetable.title = req.body.title.trim();
  timetable.validation = validation;
  timetable.academicReadiness = analyzeAcademicReadiness({ teachers, subjects: scopedSubjects, classes, rooms });
  const diagnostics = buildSchedulingDiagnostics({ entries: req.body.entries, config: timetable.config, classes, subjects: scopedSubjects, teachers, rooms, validation, unscheduled: timetable.unscheduled });
  timetable.diagnostics = diagnostics;
  timetable.summary.scheduledSessions = timetable.entries.length;
  timetable.summary.conflictCount = validation.totalConflicts;
  timetable.status = validation.missingSessions.length ? "partial" : validation.overallStatus === "VALID" ? "complete" : validation.valid ? "complete_unverified" : "failed";
  await timetable.save();
  return res.status(200).json({ success: true, data: await populateEntries(Timetable.findById(timetable._id), req.academicYearId) });
}

export async function deleteTimetable(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid timetable ID." });
  const result = await Timetable.findOneAndDelete({ _id: req.params.id, academicYearId: req.academicYearId });
  if (!result) return res.status(404).json({ success: false, message: "Timetable not found." });
  return res.status(200).json({ success: true, message: "Timetable deleted." });
}
