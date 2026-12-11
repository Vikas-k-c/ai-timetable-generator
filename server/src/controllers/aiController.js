import Class from "../models/Class.js";
import Teacher from "../models/Teacher.js";
import Subject from "../models/Subject.js";
import Room from "../models/Room.js";
import Timetable from "../models/Timetable.js";
import { requestGemini } from "../services/geminiClient.js";

export async function assistantChat(req, res, next) {
  try {
    const question = String(req.body?.message || "").trim();
    if (!question || question.length > 2000) return res.status(400).json({ success: false, message: "message is required and must be at most 2,000 characters." });
    const [classes, teachers, subjects, rooms, latest] = await Promise.all([
      Class.find({ academicYearId: req.academicYearId, isActive: true }).select("className department semester section studentStrength batches"),
      Teacher.find({ academicYearId: req.academicYearId, isActive: true }).select("name department maxWeeklyHours"),
      Subject.find({ academicYearId: req.academicYearId, isActive: true }).select("subjectCode subjectName department semester weeklyLectures requiresLab labSessionsPerWeek seminarSessionsPerWeek"),
      Room.find({ academicYearId: req.academicYearId }).select("roomNumber roomType capacity"),
      Timetable.findOne({ academicYearId: req.academicYearId }).sort({ createdAt: -1 }).select("entries config status summary validation unscheduled diagnostics").lean(),
    ]);
    const teacherMinutes = new Map();
    const roomPeriods = new Map();
    for (const entry of latest?.entries || []) {
      const periods = latest.config?.periodTimes || [];
      const duration = periods.length ? periods.slice(entry.startPeriod - 1, entry.startPeriod - 1 + entry.periodLength).reduce((sum, period) => sum + (Number(period.endTime?.slice(0, 2)) * 60 + Number(period.endTime?.slice(3, 5))) - (Number(period.startTime?.slice(0, 2)) * 60 + Number(period.startTime?.slice(3, 5))), 0) : Number(entry.periodLength || 1) * Number(latest.config?.periodDurationMinutes || 60);
      teacherMinutes.set(String(entry.teacher), (teacherMinutes.get(String(entry.teacher)) || 0) + duration);
      roomPeriods.set(String(entry.room), (roomPeriods.get(String(entry.room)) || 0) + Number(entry.periodLength || 1));
    }
    const asksWorkload = /workload|teacher|faculty/i.test(question);
    const asksRooms = /room|utili[sz]/i.test(question);
    const asksScheduleReview = /quality|warning|validation|schedule|unscheduled|conflict/i.test(question);
    const safeContext = {
      year: req.academicYear.year,
      summary: { classes: classes.length, teachers: teachers.length, subjects: subjects.length, rooms: rooms.length },
      ...(asksWorkload ? { teacherWorkload: teachers.map((teacher) => ({ name: teacher.name, department: teacher.department, assignedHoursInLatestTimetable: Math.round((teacherMinutes.get(String(teacher._id)) || 0) / 60 * 10) / 10, maxWeeklyHours: teacher.maxWeeklyHours })) } : {}),
      ...(asksRooms ? { roomUtilization: rooms.map((room) => ({ roomNumber: room.roomNumber, type: room.roomType, assignedPeriodsInLatestTimetable: roomPeriods.get(String(room._id)) || 0 })) } : {}),
      ...(asksScheduleReview ? { latestScheduleReview: latest ? { status: latest.status, summary: latest.summary, overallValidationStatus: latest.validation?.overallStatus || latest.validation?.status, errors: (latest.validation?.errors || []).slice(0, 30).map(({ code, message }) => ({ code, message })), warnings: (latest.validation?.warningGroups || []).slice(0, 30).map(({ code, message, affectedSessionCount }) => ({ code, message, affectedSessionCount })), unverified: latest.validation?.unverifiedConstraints || [], unscheduledCount: latest.unscheduled?.length || 0, unscheduled: (latest.unscheduled || []).slice(0, 20).map(({ className, subjectCode, reason }) => ({ className, subjectCode, reason })) } : null } : {}),
      ...(asksRooms || asksWorkload || asksScheduleReview ? {} : { departments: [...new Set(classes.map((item) => item.department))], semesters: [...new Set(classes.map((item) => item.semester))], subjectCodes: subjects.map((item) => item.subjectCode) }),
    };
    const answer = await requestGemini(`You are an academic scheduling assistant. Answer only from the supplied selected-year data. Do not claim to generate, save, or validate schedules. Never suggest violating hard constraints. If data is missing, say so.\nSelected year data: ${JSON.stringify(safeContext)}\nQuestion: ${question}`);
    return res.json({ success: true, data: { answer } });
  } catch (error) { return next(error); }
}

export async function explainScheduling(req, res, next) {
  try {
    const report = req.body?.report;
    if (!report || typeof report !== "object" || JSON.stringify(report).length > 12000) return res.status(400).json({ success: false, message: "A validation or diagnostics report smaller than 12 KB is required." });
    const answer = await requestGemini(`Explain this timetable report in clear, concise language. Do not change or override constraints. Give practical configuration options only. Report: ${JSON.stringify(report)}`);
    return res.json({ success: true, data: { answer } });
  } catch (error) { return next(error); }
}
