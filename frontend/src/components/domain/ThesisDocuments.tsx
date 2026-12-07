import PublicationClaims from "./PublicationClaims";
import EmptyState from "../ui/EmptyState";
import FileDropzone from "../ui/FileDropzone";
import { useState } from "react";
import { Download, FileCheck2, RotateCcw, Upload } from "lucide-react";
import type { DocumentDeadline, ProgressReport, Thesis, ThesisDocument } from "../../api";
import { downloadDocument, downloadOfficialTemplate, downloadPlanTemplate, request, uploadDocument } from "../../api";
import { errorMessage } from "../../errors";
import { formatDate, ReviewForm, Reviews, Status } from "./CoreForms";
import PrintHistory from "./PrintHistory";
import FileReviewButton from "./FileReviewButton";
import VersionTimeline from "./VersionTimeline";
import ReportCheck from "./ReportCheck";

export type CoreRun = (action: () => Promise<unknown>, message: string, onConflict?: () => void) => Promise<boolean>;

export function scanLabel(state: string) {
  if (state === "CLEAN") return "Đã quét an toàn";
  if (state === "QUARANTINED") return "Đang cách ly – chưa quét";
  if (state === "INFECTED") return "Phát hiện mã độc – không sử dụng";
  return "Quét lỗi – không sử dụng";
}

function DocumentCard({doc, thesis, deadline, progressEvidenceIds, userId, busy, run}: {
  doc: ThesisDocument; thesis: Thesis; deadline?: DocumentDeadline; progressEvidenceIds: Set<string>; userId: string; busy: boolean; run: CoreRun;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [printNotice, setPrintNotice] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [printRefresh, setPrintRefresh] = useState(0);
  const latest = doc.versions[0];
  const officialFile = ["PLAN", "REPORT"].includes(doc.document_type);
  const validFileType = !file || (officialFile ? /\.(pdf|docx)$/i : /\.(pdf|docx|txt)$/i).test(file.name);
  const beforeDue = deadline?.state === "OPEN" && Date.now() <= new Date(deadline.due_at).getTime();
  const canSubmit = officialFile && thesis.actions.includes("document:submit") && ["ACTIVE", "PROPOSAL_APPROVED", "IN_PROGRESS", "EXTENDED"].includes(thesis.state) && !!deadline && (
    latest?.state === "REVISION_REQUESTED" ||
    (deadline.state === "OPEN" && !latest) ||
    (beforeDue && latest?.state === "SUBMITTED" && latest.reviews.length === 0));
  const canWithdraw = officialFile && thesis.actions.includes("document:submit") && ["ACTIVE", "PROPOSAL_APPROVED", "IN_PROGRESS", "EXTENDED"].includes(thesis.state) && doc.versions.every(version =>
    ["SUBMITTED","SUPERSEDED"].includes(version.state) && version.reviews.length === 0 && !progressEvidenceIds.has(version.id));
  const latestAccepted = doc.versions.filter(version => ["ACCEPTED", "FINAL"].includes(version.state))
    .sort((a, b) => b.version_no - a.version_no)[0];
  return <article className="card" id={`document-${doc.id}`}><div className="card-body stack">
    {!officialFile && <h3>{doc.title}</h3>}
    {officialFile && <p className="text-caption text-muted">Trước hạn được nộp bản cập nhật khi GVHD chưa phản hồi; sau hạn chỉ nộp lại khi GVHD yêu cầu sửa.</p>}
    {canWithdraw && <details><summary>Rút hồ sơ tài liệu nộp nhầm</summary><form className="core-form" onSubmit={async event => {
      event.preventDefault();
      if (await run(() => request(`/theses/${thesis.id}/documents/${doc.id}/withdraw`, userId, {
        method: "POST", headers: {"If-Match": String(doc.row_version)}, body: JSON.stringify({reason: withdrawReason.trim()}),
      }), "Đã rút hồ sơ nộp nhầm khỏi danh sách; lịch sử vẫn được lưu.")) setWithdrawReason("");
    }}>
      <p className="text-body-sm text-muted">Chỉ rút được trước khi GVHD nhận xét và khi tệp không dùng làm minh chứng tiến độ. Hồ sơ đã gửi vẫn lưu trong lịch sử để đối chiếu.</p>
      <div className="input-group"><label htmlFor={`withdraw-reason-${doc.id}`}>Lý do rút</label>
        <textarea className="input" id={`withdraw-reason-${doc.id}`} value={withdrawReason}
          onChange={event => setWithdrawReason(event.target.value)} required minLength={3} maxLength={2000} disabled={busy} />
      </div>
      <button className="btn btn-destructive" disabled={busy || withdrawReason.trim().length < 3}><RotateCcw size={15} aria-hidden="true" />Rút hồ sơ này</button>
    </form></details>}
    {officialFile && latest?.state === "REVISION_REQUESTED" && thesis.actions.includes("document:submit") && <div className="alert alert-info">
      <strong>Hồ sơ yêu cầu cập nhật bản v{latest.version_no}.</strong> Chọn tệp sửa ngay trong hồ sơ này để tạo bản v{latest.version_no + 1}; bản cũ và nhận xét vẫn được giữ. Không cần tạo hồ sơ tài liệu khác.
    </div>}
    {canSubmit && doc.versions[0]?.state !== "FINAL" && <details className="submission-update" open={!latest || latest.state === "REVISION_REQUESTED"}><summary>{latest?.state === "REVISION_REQUESTED" ? "Nộp bản sửa theo yêu cầu cập nhật" : latest ? "Nộp bản cập nhật mới" : "Nộp phiên bản đầu tiên"}</summary><form className="core-form" aria-labelledby={`document-upload-heading-${doc.id}`} onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      if (file && validFileType && await run(() => uploadDocument(thesis.id, doc, userId, file), "Đã lưu phiên bản mới.")) {
        setFile(null);
        form.reset();
      }
    }}>
      <h4 id={`document-upload-heading-${doc.id}`}>{latest?.state === "REVISION_REQUESTED" ? `Nộp bản sửa v${latest.version_no + 1} theo yêu cầu cập nhật` : latest ? `Cập nhật bằng phiên bản v${latest.version_no + 1}` : "Nộp phiên bản đầu tiên"}</h4>
      <FileDropzone
        id={`file-${doc.id}`}
        label={`Nộp phiên bản mới (${officialFile ? "PDF, DOCX" : "PDF, DOCX, TXT"}; tối đa 10 MB)`}
        accept={officialFile ? ".pdf,.docx" : ".pdf,.docx,.txt"}
        maxBytes={10 * 1024 * 1024}
        hint={officialFile ? "Kế hoạch Mẫu 2 và Cuốn báo cáo KLTN chỉ nhận PDF hoặc DOCX" : "Hỗ trợ PDF, DOCX hoặc TXT"}
        file={file}
        required
        disabled={busy}
        onChange={setFile}
      />
      {!validFileType && <p role="alert">{officialFile ? "Kế hoạch Mẫu 2 và Cuốn báo cáo KLTN chỉ nhận PDF hoặc DOCX để xuất bản có footer." : "Chỉ nhận PDF, DOCX hoặc TXT."}</p>}
      <button className="btn btn-primary" disabled={busy || !file || !validFileType || file.size === 0 || file.size > 10*1024*1024}><Upload size={15} aria-hidden="true" />{busy ? "Đang tải lên và quét an toàn…" : "Nộp tài liệu"}</button>
    </form></details>}
    {downloadError && <div role="alert" className="alert alert-danger">{downloadError}</div>}
    {printNotice && <p role="status" className="alert alert-success">{printNotice}</p>}
    {doc.versions.length === 0 && <p className="text-muted">Chưa có tệp đính kèm.</p>}
    {<VersionTimeline versions={doc.versions} render={(version, index) => {
      const clean = version.scan_state === "CLEAN";
      const suffix = version.file_name.slice(version.file_name.lastIndexOf(".")).toLowerCase();
      const canPrint = ["PLAN", "REPORT"].includes(doc.document_type) && version.id === latestAccepted?.id &&
        clean && [".pdf", ".docx"].includes(suffix);
      return <section className="core-version stack" key={version.id}>
        <div className="flex justify-between gap-3"><strong>Phiên bản {version.version_no} · {version.file_name}</strong><Status value={version.state} /></div>
        <p className="text-body-sm text-muted">{version.submitted_by_name} · {formatDate(version.submitted_at)} · {(version.byte_size/1024).toFixed(1)} KB</p>
        {version.late && <strong className="late-badge" aria-label="Nộp trễ">Nộp trễ</strong>}
        {clean && doc.document_type === "REPORT" && <ReportCheck key={version.id}
          userId={userId} path={`/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/similarity`} />}
        {version.due_at_at_submission && <p className="text-caption">Hạn áp dụng lúc nộp: {formatDate(version.due_at_at_submission)}</p>}
        <p className={`text-body-sm ${clean ? "text-muted" : "alert alert-warning"}`}>{scanLabel(version.scan_state)}{!clean ? " — bản này chưa thể tải xuống hoặc dùng để duyệt." : ""}</p>
        {["QUARANTINED", "FAILED"].includes(version.scan_state) && <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
          onClick={() => run(() => request(`/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/scan`, userId, {method:"POST"}),
            "Đã quét lại tệp bằng ClamAV; xem trạng thái mới của phiên bản.")}><RotateCcw size={14} aria-hidden="true" />Quét lại tệp bằng ClamAV</button>}
        <button type="button" className="btn btn-secondary" disabled={downloading || !clean} title={!clean ? "Chưa thể tải khi tệp chưa được quét an toàn" : undefined} onClick={async () => {
          setDownloadError(""); setDownloading(true);
          try {await downloadDocument(thesis.id, doc, version, userId);} catch (cause) {setDownloadError(errorMessage(cause));}
          finally {setDownloading(false);}
        }}><Download size={15} aria-hidden="true" />Tải bản nộp gốc v{version.version_no}</button>
        {clean && <p className="text-caption">{["PLAN", "REPORT"].includes(doc.document_type) ? "Tải bản gốc giữ nguyên tệp SV đã nộp. Nếu cần in để ký, dùng bản xuất có footer ở dưới." : "Đây là tệp SV đã nộp, được giữ nguyên nội dung. Tài liệu hỗ trợ chưa có quy trình xuất bản chính thức để ký."}</p>}
        {canPrint && <button type="button" className="btn btn-secondary" disabled={downloading || busy} onClick={async () => {
          setDownloadError(""); setPrintNotice(""); setDownloading(true);
          try {
            await downloadDocument(thesis.id, doc, version, userId, true);
            setPrintRefresh(value => value + 1);
            setPrintNotice("Đã tải bản in PDF/DOCX có footer 3 dòng góc dưới bên trái (Xuất tại, Mã số, Thời điểm xuất). Bản nộp gốc được giữ nguyên.");
          } catch (cause) {setDownloadError(errorMessage(cause));}
          finally {setDownloading(false);}
        }}><FileCheck2 size={15} aria-hidden="true" />Xuất bản đã duyệt để ký ngoài (footer 3 dòng: nguồn · mã hồ sơ · giờ xuất)</button>}
        {["PLAN", "REPORT"].includes(doc.document_type) && !canPrint && <p className="text-caption">{["ACCEPTED", "FINAL"].includes(version.state) ? "Chỉ bản đã duyệt hiện hành được xuất để ký ngoài." : "Sau khi GVHD tiếp nhận phiên bản này, nút xuất bản đã duyệt có footer để ký sẽ xuất hiện."}</p>}
        {["PLAN", "REPORT"].includes(doc.document_type) && <PrintHistory endpoint={`/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/print-history`} userId={userId} version={version.version_no} refreshKey={printRefresh} />}
        {clean && officialFile && <FileReviewButton userId={userId} run={run} disabled={busy} target={{
          versionId: version.id, fileName: version.file_name, versionNo: version.version_no, submittedBy: version.submitted_by_name,
          rowVersion: version.row_version, label: doc.title, reviews: version.reviews,
          annotationsPath: `/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/annotations`,
          downloadPath: `/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/download`,
          reviewPath: `/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/review`,
          choices: [{value:"ACCEPT", label:"Tiếp nhận bản này"}, {value:"REVISION_REQUIRED", label:"Yêu cầu chỉnh sửa"}],
        }} />}
        <Reviews items={version.reviews} />
        {index === 0 && version.state === "SUBMITTED" && thesis.actions.includes("document:review") && officialFile && ["ACTIVE", "PROPOSAL_APPROVED", "IN_PROGRESS", "EXTENDED"].includes(thesis.state) && <>
          {!clean && <p className="alert alert-warning">Tệp chưa được quét: GVHD có thể yêu cầu nộp lại theo tên tệp/trạng thái, nhưng chưa thể xem nội dung hoặc tiếp nhận. Cần bộ quét hoạt động để tải và duyệt.</p>}
          {!clean && <ReviewForm disabled={busy} choices={clean
            ? [{value: "ACCEPT", label: "Tiếp nhận bản này"}, {value: "REVISION_REQUIRED", label: "Yêu cầu chỉnh sửa"}]
            : [{value: "REVISION_REQUIRED", label: "Yêu cầu nộp lại (chưa xem tệp)"}]} onSubmit={(decision, comment) =>
            run(() => request(`/theses/${thesis.id}/documents/${doc.id}/versions/${version.id}/review`, userId, {
              method: "POST", headers: {"If-Match": String(version.row_version)}, body: JSON.stringify({decision, comment}),
            }), "Đã lưu nhận xét tài liệu.")} />}
        </>}
      </section>;
    }} />}
  </div></article>;
}

export default function ThesisDocuments({thesis, docs, deadlines, reports, userId, busy, run, kind = "PLAN", pendingOnly = false}: {
  thesis: Thesis; docs: ThesisDocument[]; deadlines: DocumentDeadline[]; reports: ProgressReport[]; userId: string;
  busy: boolean; run: CoreRun; kind?: "PLAN" | "REPORT" | "SUPPORTING"; pendingOnly?: boolean;
}) {
  const supporting = kind === "SUPPORTING";
  const heading = kind === "PLAN" ? "Kế hoạch thực hiện · Mẫu 2" : "Cuốn báo cáo KLTN";
  const title = kind === "PLAN" ? "Kế hoạch thực hiện (Mẫu 2)" : heading;
  const [file, setFile] = useState<File | null>(null);
  const [templateError, setTemplateError] = useState("");
  const progressEvidenceIds = new Set(reports.map(report => report.evidence_document_version_id).filter((id): id is string => !!id));
  const visibleDocs = docs.filter(doc => doc.document_type === kind &&
    (supporting ? !doc.versions.some(version => progressEvidenceIds.has(version.id)) : !pendingOnly || doc.versions[0]?.state === "SUBMITTED"));
  const active = ["ACTIVE","PROPOSAL_APPROVED","IN_PROGRESS","EXTENDED"].includes(thesis.state);
  const canCreate = thesis.actions.includes("document:submit") && active && visibleDocs.length === 0;
  const validFile = !!file && file.size > 0 && file.size <= 10*1024*1024 && /\.(pdf|docx)$/i.test(file.name);
  const deadline = deadlines.find(item => item.document_type === kind);
  const canFirstSubmit = deadline?.state === "OPEN";
  if (supporting) return <div className="stack">
    <PublicationClaims thesis={thesis} docs={docs} userId={userId} busy={busy} run={run} canUpload={!!canFirstSubmit}/>
    {visibleDocs.length > 0 && <details className="card submission-attachment">
      <summary><strong>Tệp minh chứng và tài liệu đã lưu</strong><span>{visibleDocs.length} tài liệu</span></summary>
      <div className="card-body stack">{visibleDocs.map(doc =>
        <DocumentCard key={doc.id} doc={doc} thesis={thesis} deadline={deadline} progressEvidenceIds={progressEvidenceIds} userId={userId} busy={busy} run={run}/>)}</div>
    </details>}
  </div>;
  return <div className="stack">
    <div className="submission-heading"><div><h2>{heading}</h2><p>{kind === "PLAN"
      ? "Một kế hoạch chung cho đề tài. Nộp bản đã điền; GVHD nhận xét, yêu cầu sửa hoặc tiếp nhận."
      : "Nộp bản báo cáo hoàn chỉnh trước bảo vệ."}</p></div>
      {kind === "PLAN" && <button type="button" className="btn btn-secondary" disabled={busy} onClick={async () => {
        setTemplateError(""); try {await downloadPlanTemplate(thesis.round_id);} catch (cause) {setTemplateError(errorMessage(cause));}
      }}><Download size={15} aria-hidden="true" />Tải mẫu áp dụng · Mẫu 2</button>}
      {kind === "REPORT" && <button type="button" className="btn btn-secondary" disabled={busy} onClick={async () => {
        setTemplateError("");
        try {await downloadOfficialTemplate("mau-05", "mau-05-quy-dinh-trinh-bay.docx", thesis.round_id);} catch (cause) {setTemplateError(errorMessage(cause));}
      }}><Download size={15} aria-hidden="true" />Tải quy định trình bày · Mẫu 5</button>}
    </div>
    {templateError && <p role="alert" className="alert alert-danger">{templateError}</p>}
    {canCreate && <form className="card" onSubmit={async event => {
      event.preventDefault();
      if (!file || !validFile || !canFirstSubmit) return;
      const form = event.currentTarget;
      if (await run(async () => {
        const created = await request<ThesisDocument>("/theses/" + thesis.id + "/documents", userId, {
          method:"POST", body:JSON.stringify({title, document_type:kind}),
        });
        await uploadDocument(thesis.id, created, userId, file);
      }, "Đã nộp phiên bản đầu; GVHD có thể xem sau khi tệp được quét an toàn.")) {
        setFile(null); form.reset();
      }
    }}><div className="card-body core-form">
      <h3>Nộp bản đầu tiên</h3>
      <FileDropzone
        id="new-document-file"
        label="Tệp cần nộp (PDF, DOCX · tối đa 10 MB)"
        accept=".pdf,.docx"
        maxBytes={10 * 1024 * 1024}
        hint="PDF hoặc DOCX · Tối đa 10 MB"
        file={file}
        required
        disabled={busy || !canFirstSubmit}
        onChange={setFile}
      />
      {!canFirstSubmit && <p className="alert alert-info">{deadline ? "Đợt đã đóng nhận loại tài liệu này. Các bản đã nộp vẫn được xem và xử lý." : "Khoa chưa mở nhận loại tài liệu này."}</p>}
      <button className="btn btn-primary" disabled={busy || !validFile || !canFirstSubmit}><Upload size={15} aria-hidden="true" />{busy ? "Đang nộp và quét tệp…" : kind === "PLAN" ? "Nộp kế hoạch Mẫu 2" : "Nộp cuốn báo cáo"}</button>
    </div></form>}
    {visibleDocs.map(doc => <DocumentCard key={doc.id} doc={doc} thesis={thesis} deadline={deadline} progressEvidenceIds={progressEvidenceIds} userId={userId} busy={busy} run={run}/>)}
    {visibleDocs.length === 0 && !canCreate && <EmptyState title={kind === "PLAN" ? "Chưa có kế hoạch được nộp" : "Chưa có cuốn báo cáo được nộp"} description="Phiên bản và thao tác xử lý tệp nộp của nhóm sinh viên."/>}
  </div>;
}
