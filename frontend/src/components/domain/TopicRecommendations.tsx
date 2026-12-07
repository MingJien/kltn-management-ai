import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { request, type OpenRound } from "../../api";
import { errorMessage } from "../../errors";

type TopicSuggestion = { id: string; code: string; title: string; reasons: string[] };

export default function TopicRecommendations({ userId, rounds }: { userId: string; rounds: OpenRound[] }) {
  const id = useId();
  const [roundId, setRoundId] = useState("");
  const [interests, setInterests] = useState("");
  const [skills, setSkills] = useState("");
  const [result, setResult] = useState<TopicSuggestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = rounds.some(round => round.id === roundId) ? roundId : rounds[0]?.id;

  if (!selected) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !selected || (!interests.trim() && !skills.trim())) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await request<TopicSuggestion[]>("/ai/topic-recommendations", userId, {
        method: "POST",
        body: JSON.stringify({ round_id: selected, interests, skills }),
      }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <details className="card mb-4">
    <summary className="card-header">Gợi ý đề tài cho tôi</summary>
    <div className="card-body stack">
      <form className="stack" onSubmit={submit} aria-busy={busy}>
        <div className="input-group">
          <label htmlFor={`${id}-round`}>Đợt đăng ký</label>
          <select id={`${id}-round`} className="input" value={selected} disabled={busy} onChange={event => { setRoundId(event.target.value); setResult(null); }}>
            {rounds.map(round => <option key={round.id} value={round.id}>{round.label}</option>)}
          </select>
        </div>
        <div className="input-group">
          <label htmlFor={`${id}-interests`}>Hướng bạn muốn làm</label>
          <input id={`${id}-interests`} className="input" value={interests} maxLength={500} disabled={busy} placeholder="Ví dụ: xử lý ảnh y tế"
            onChange={event => { setInterests(event.target.value); setResult(null); }} />
        </div>
        <div className="input-group">
          <label htmlFor={`${id}-skills`}>Kỹ năng bạn đã có</label>
          <input id={`${id}-skills`} className="input" value={skills} maxLength={300} disabled={busy} placeholder="Ví dụ: Python, SQL"
            onChange={event => { setSkills(event.target.value); setResult(null); }} />
        </div>
        <div><button className="btn btn-primary" disabled={busy || (!interests.trim() && !skills.trim())}>
          {busy ? "Đang tìm đề tài…" : "Xem gợi ý"}
        </button></div>
      </form>
      {error && <p className="alert alert-danger" role="alert">{error}</p>}
      {result && <div aria-live="polite">
        {result.length === 0 ? <p>Chưa có đề tài phù hợp và còn mở cho bạn trong đợt này.</p> :
          <ul className="stack">{result.map(topic => <li key={topic.id}>
            <Link to={`/topics?focus=${topic.id}`}>{topic.code} · {topic.title}</Link>
            <p>{topic.reasons.join(" ")}</p>
          </li>)}</ul>}
      </div>}
    </div>
  </details>;
}
