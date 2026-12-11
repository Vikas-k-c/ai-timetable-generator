import express from "express";
import { requireAcademicYear } from "../middleware/academicYear.js";
import { assistantChat, explainScheduling } from "../controllers/aiController.js";

const router = express.Router();
router.post("/chat", requireAcademicYear(), assistantChat);
router.post("/explain", requireAcademicYear(), explainScheduling);
export default router;
