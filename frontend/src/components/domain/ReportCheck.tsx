import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { request } from "../../api";
import { errorMessage } from "../../errors";

type Match = {
  kind: "TEXT" | "SEMANTIC";
  left: string;
  right: string;
  left_excerpt: string;
  right_excerpt: string;
  archive_id: string;
  archive_number: number;
  thesis_id: string;
  source_title: string;
};

type Check = {
  state: "NOT_REQUESTED" | "PENDING" | "DONE" | "FAILED";
  policy: string;
  checked_sources: number;
  warnings: string[];
  matches: Match[];
};

export default function ReportCheck({ path, userId }: { path: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Check>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let timer: number | undefined;
    function refresh() {
      void request<Check>(path, userId, { signal: controller.signal }).then(value => {
        if (controller.signal.aborted) return;
        setResult(value);
        setError("");
        if (value.state === "PENDING") timer = window.setTimeout(refresh, 4000);
      }).catch(cause => { if (!controller.signal.aborted) setError(errorMessage(cause)); });
    }
    refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, path, userId, busy]);

  async function start() {
    setBusy(true);
    setError("");
    try {
      setResult(await request<Check>(path, userId, { method: "POST" }));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Đối chiếu với kho khóa luận</summary>
    {open && <div className="stack mt-2">
      {error && <p className="alert alert-danger" role="alert">{error}</p>}
      {!result && !error && <p role="status">Đang tải kết quả đối chiếu…</p>}
      {result?.state === "PENDING" && <p role="status">Đã xếp hàng đối chiếu phiên bản này.</p>}
      {result?.state === "FAILED" && <p role="status">Chưa xử lý được bản nộp. Bạn có thể yêu cầu chạy lại.</p>}
      {result && ["NOT_REQUESTED", "FAILED"].includes(result.state) && <div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
          onClick={() => void start()}>{busy ? "Đang gửi…" : "Yêu cầu đối chiếu"}</button>
      </div>}
      {result?.state === "DONE" && <>
        <p role="status">{result.checked_sources ? `Đã đọc ${result.checked_sources} nguồn bạn có quyền xem.` :
          "Lượt này chưa có nguồn đối chiếu đọc được trong phạm vi bạn có quyền xem."}</p>
        {result.checked_sources > 0 && result.matches.length === 0 && <p>Chưa tìm thấy đoạn cần xem lại trong phần đã đối chiếu.</p>}
        {result.warnings.map(warning => <p key={warning} className="text-caption">{warning}</p>)}
        {result.matches.map((match, index) => <article className="card card-body" key={`${match.archive_id}-${index}`}>
          <strong>{match.kind === "TEXT" ? "Trùng cụm từ" : "Gần nghĩa, cần xem lại"}</strong>
          <Link to={`/repository?focus=${match.thesis_id}`}>{match.source_title} · Bản lưu {match.archive_number}</Link>
          <div className="grid gap-2 report-match-columns">
            <div><p>Bản nộp · {match.left}</p><blockquote>{match.left_excerpt}</blockquote></div>
            <div><p>Bản lưu · {match.right}</p><blockquote>{match.right_excerpt}</blockquote></div>
          </div>
        </article>)}
      </>}
    </div>}
  </details>;
}
