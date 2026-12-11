import express from "express";
import { requireAcademicYear } from "../middleware/academicYear.js";
import {
  generateTimetable,
  getTimetables,
  getTimetableById,
  validateSavedTimetable,
  updateTimetable,
  deleteTimetable,
  getTimetableDiagnostics,
} from "../controllers/timetableController.js";

const router = express.Router();

router.get("/", requireAcademicYear(), getTimetables);
router.get("/:id", requireAcademicYear(), getTimetableById);
router.post("/:id/validate", requireAcademicYear(), validateSavedTimetable);
router.get("/:id/diagnostics", requireAcademicYear(), getTimetableDiagnostics);
router.put("/:id", requireAcademicYear({ write: true }), updateTimetable);
router.delete("/:id", requireAcademicYear({ write: true }), deleteTimetable);
router.post("/generate", requireAcademicYear({ write: true }), generateTimetable);

export default router;
