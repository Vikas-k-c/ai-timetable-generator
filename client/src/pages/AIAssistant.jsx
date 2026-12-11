import { useState } from "react";
import api from "../services/api.js";
import "./AIAssistant.css";

export default function AIAssistant() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ask = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const { data } = await api.post("/ai/chat", { message: question }, { timeout: 45000 });
      setAnswer(data.data.answer);
    } catch (err) {
      setError(err.response?.data?.message || "AI service is unavailable. Core timetable generation still works.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dashboard-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">OPTIONAL GEMINI SUPPORT</span>
          <h1>AI Assistant</h1>
          <p>Ask questions about the selected academic year's data and timetable. Answers are based on the available records.</p>
        </div>
      </header>
      {error && <div className="timetable-message" role="alert">{error}</div>}
      <div className="diagnostic-panel ai-question-panel">
        <strong>Ask about the selected academic year</strong>
        <form onSubmit={ask}>
          <textarea required maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Summarize teacher workload or explain this year's scheduling warnings." />
          <button disabled={busy}>{busy ? "Thinking…" : "Ask Gemini"}</button>
        </form>
        {answer && <div className="ai-answer" role="status"><strong>Gemini's response</strong><p>{answer}</p></div>}
      </div>
    </section>
  );
}
