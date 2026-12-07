import {useEffect, useState, type FormEvent} from "react";
import {Link, useLocation, useNavigate, useSearchParams} from "react-router-dom";
import {ArrowLeft, BookOpen, Check, ChevronLeft, ChevronRight, Download, Eye, RefreshCw, RotateCcw, Upload} from "lucide-react";
import {downloadFile, request, type Context} from "../api";
import {ApiError, errorMessage} from "../errors";
import {when} from "../evaluation";
import {ReadOnlyFilePreview} from "../components/domain/ReviewAttachmentPreview";
import PageHeader from "../components/layout/PageHeader";
import Tabs from "../components/ui/Tabs";
import FilterBar from "../components/ui/FilterBar";
import FileDropzone from "../components/ui/FileDropzone";
import EmptyState from "../components/ui/EmptyState";
import {SkeletonCard} from "../components/ui/Skeleton";
import ThesisStatusBadge from "../components/domain/ThesisStatusBadge";
import "../styles/defense.css";
import "../styles/review-workspace.css";

type State = "SUBMITTED" | "ACCEPTED" | "RETURNED" | "REOPENED";
type Identity = {title:string; advisor:string; academic_year?:string; students:{
  name:string; code:string; class_name?:string; major?:string; major_code?:string; training_cohort?:string
}[]};
type Version = {id:string; number:number; revision:number; state:State; filename:string; created_at:string;
  submitted_by:string; decided_at:string|null; decided_by:string|null; decision_note:string|null;
  snapshot:Identity;
  reopened?: {by:string; at:string; reason:string}|null};
type Entry = {id:string; title:string; topic_code:string; round:string; department:string; waiting:boolean;
  submission_suspended?:boolean;
  can_submit:boolean; can_decide:boolean; can_approve:boolean; can_reopen:boolean;
  snapshot:Identity; versions:Version[]; blockers:{message:string; url:string|null}[]};
type Scope = {round_id:string; round:string; department_id:string; department:string};
type Result = {id:string; current_title:string; topic_code:string; round:string; department:string;
  state:State|null; version_no:number|null; snapshot:Identity|null; advisor:string|null; approved_at:string|null};
type Listing = {items:Result[]; total:number; page:number; limit:number; scopes:Scope[]};
const labels:Record<State,string> = {
  SUBMITTED:"Chờ bộ môn duyệt", ACCEPTED:"Đã duyệt lưu", RETURNED:"Cần nộp lại", REOPENED:"Đã thu hồi bản lưu",
};
const versionPath = (version: Version) => `/thesis-archive/versions/${version.id}`;

function AcademicFacts({identity}:{identity:Identity}) {
  return <dl className="archive-facts">
    <div><dt>Giảng viên hướng dẫn</dt><dd>{identity.advisor || "Chưa ghi nhận"}</dd></div>
    <div><dt>Sinh viên</dt><dd>{identity.students.length ? <ul className="archive-authors">{identity.students.map(s=>{
      const study=[s.class_name && `Lớp ${s.class_name}`, s.major || s.major_code, s.training_cohort && `Khóa ${s.training_cohort}`].filter(Boolean);
      return <li key={s.code}>{s.name} ({s.code}){study.length>0 && <small>{study.join(" · ")}</small>}</li>;
    })}</ul> : "Chưa ghi nhận"}</dd></div>
  </dl>;
}

function ArchiveDetail({item, userId, refresh, loading}: {item:Entry; userId:string; refresh:()=>void; loading:boolean}) {
  const [preview,setPreview] = useState<Version|null>(null);
  const [reopen,setReopen] = useState(false);
  const [decision,setDecision] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const [uploadFile,setUploadFile] = useState<File|null>(null);
  const latest = item.versions[0];
  const title = item.snapshot?.title || item.title;
  const status = latest ? labels[latest.state] : item.waiting ? "Chờ chốt bảo vệ" : "Chưa nộp";
  const locked = busy || loading;
  useEffect(()=>{setDecision("");setReopen(false);},[latest?.id,latest?.revision]);

  async function action(work:()=>Promise<unknown>, notice:string) {
    if (locked) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(notice);
      setReopen(false);
      setDecision("");
      refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      if(cause instanceof ApiError && [403,404,409].includes(cause.status)) refresh();
    } finally {
      setBusy(false);
    }
  }

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = new FormData(event.currentTarget).get("file");
    const file = uploadFile || (raw instanceof File ? raw : null);
    if (!(file instanceof File) || !file.size || file.size > 10*1024*1024 || !/\.(pdf|docx)$/i.test(file.name)) {
      setError("Chọn tệp PDF hoặc DOCX có nội dung và dung lượng tối đa 10 MB.");
      return;
    }
    void action(async () => {
      await request(`/thesis-archive/theses/${item.id}`,userId,{method:"POST",body:file,
        headers:{"Content-Type":"application/octet-stream","X-File-Name":encodeURIComponent(file.name),"If-Match":String(latest?.number??0)}});
      setUploadFile(null);
    }, "Đã nộp bản hoàn thiện. Bộ môn sẽ duyệt lưu và gửi thông báo.");
  }

  function decide(event:FormEvent<HTMLFormElement>, reopening = false) {
    event.preventDefault();
    if (!latest) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    if (reason.length < 5) {
      setError("Nhập nhận xét hoặc căn cứ từ 5 ký tự.");
      return;
    }
    const body = reopening ? {reason} : {decision, reason};
    const notice = reopening ? "Đã thu hồi bản đã duyệt. Nhóm sinh viên có thể nộp bản thay thế."
      : decision === "ACCEPTED" ? "Đã duyệt lưu trong kho nội bộ." : "Đã gửi yêu cầu nộp lại cho nhóm sinh viên.";
    void action(() => request(versionPath(latest)+(reopening?"/reopen":"/decision"),userId,{method:"POST",
      headers:{"If-Match":String(latest.revision)},body:JSON.stringify(body)}),notice);
  }

  function versionCard(version:Version) {
    return <section key={`version-${version.id}`} className="defense-operation stack archive-version">
      <strong>Phiên bản {version.number} · {labels[version.state]}</strong>
      <span className="text-muted">{version.filename} · {when(version.created_at)}{version.submitted_by && ` · ${version.submitted_by}`}</span>
      {version.id!==latest?.id && <details>
        <summary>Thông tin tại lần nộp v{version.number}</summary>
        <p>{version.snapshot.title || "Chưa ghi nhận tên đề tài"}</p>
        <AcademicFacts identity={version.snapshot}/>
      </details>}
      {version.decided_by && <p className="archive-note">{version.decided_by} · {when(version.decided_at)}<br/>{version.decision_note}</p>}
      {version.reopened && <p className="alert alert-warning">Thu hồi bởi {version.reopened.by} · {when(version.reopened.at)}<br/>{version.reopened.reason}</p>}
      <div className="button-row">
        <button type="button" className="btn btn-secondary" onClick={()=>setPreview(version)}><Eye size={15} aria-hidden="true"/>Xem nhanh v{version.number}</button>
        <button type="button" className="btn btn-secondary" onClick={()=>void downloadFile(versionPath(version)+"/file",version.filename).catch(cause=>setError(errorMessage(cause)))}><Download size={15} aria-hidden="true"/>Tải phiên bản {version.number}</button>
      </div>
      {preview?.id===version.id && <ReadOnlyFilePreview key={version.id} name={version.filename}
        endpoint={versionPath(version)+"/file"} label={`Xem nhanh bản khóa luận v${version.number}`}
        caption={`Phiên bản ${version.number} · ${labels[version.state]}`} onBack={()=>setPreview(null)} backLabel="Đóng bản xem"/>}
    </section>;
  }

  return <section className="card"><div className="card-body stack">
    <div className="archive-heading"><div><p className="text-muted">{[item.topic_code,item.round,item.snapshot?.academic_year&&`Năm học ${item.snapshot.academic_year}`,item.department].filter(Boolean).join(" · ")}</p>
      <h2>{title}</h2></div><ThesisStatusBadge className="archive-status" state={latest?.state??"DRAFT"} label={status}/></div>
    <AcademicFacts identity={item.snapshot}/>
    <Link className="inline-flex items-center gap-1" to={`/theses/${item.id}`}><BookOpen size={15} aria-hidden="true"/>Mở hồ sơ khóa luận</Link>
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    {message && <p className="alert alert-success" role="status">{message}</p>}
    {item.submission_suspended && <p className="alert alert-warning">Quyền nộp trong đợt của bạn đã bị thu hồi. Bạn vẫn có thể xem hồ sơ và kết quả xử lý.</p>}
    {!!item.blockers?.length && <section className="defense-blockers"><strong>Việc cần đối chiếu trước khi duyệt lưu</strong>
      <ul>{item.blockers.map(blocker=><li key={blocker.message}>{blocker.message}{blocker.url&&<> · <Link to={blocker.url}>Mở hồ sơ</Link></>}</li>)}</ul></section>}
    {!latest && !item.waiting && !item.submission_suspended && <p>Nhóm sinh viên nộp bản hoàn thiện sau bảo vệ. Bộ môn kiểm tra và quyết định lưu.</p>}
    {latest?.state==="SUBMITTED" && !item.can_decide && <p>Bản đã gửi đến bộ môn. Nhóm sẽ nhận thông báo khi có kết quả duyệt.</p>}
    {latest && versionCard(latest)}
    {item.can_submit && <form className="archive-action stack" key={`submit-${latest?.id??"first"}`} onSubmit={submit}>
      <FileDropzone
        id="archive-upload-file"
        name="file"
        label="Bản khóa luận hoàn thiện sau bảo vệ (PDF/DOCX, tối đa 10 MB)"
        accept=".pdf,.docx"
        maxBytes={10 * 1024 * 1024}
        hint="PDF hoặc DOCX · Tối đa 10 MB"
        file={uploadFile}
        required
        disabled={locked}
        onChange={setUploadFile}
      />
      <button className="btn btn-primary" disabled={locked || !uploadFile}><Upload size={15} aria-hidden="true"/>{busy?"Đang tải và quét tệp…":latest?"Nộp bản thay thế":"Nộp bản hoàn thiện"}</button>
    </form>}
    {item.can_decide && latest && <form className="archive-action stack" key={`decision-${latest.id}-${latest.revision}`} onSubmit={event=>decide(event)}>
      <label>Kết quả kiểm tra<select className="input" required value={decision} onChange={event=>setDecision(event.target.value)}>
        <option value="">Chọn kết quả</option><option value="ACCEPTED" disabled={item.can_approve===false}>Duyệt lưu nội bộ</option>
        <option value="RETURNED">Yêu cầu nộp lại</option></select></label>
      <label>Nhận xét và căn cứ<textarea className="input" name="reason" required minLength={5} maxLength={2000} rows={3}/></label>
      <button className="btn btn-primary" disabled={locked}><Check size={15} aria-hidden="true"/>{busy?"Đang xử lý…":"Lưu quyết định"}</button>
    </form>}
    {item.can_reopen && latest && <details className="defense-operation" open={reopen} onToggle={event=>setReopen(event.currentTarget.open)}>
      <summary>Thu hồi bản lưu và yêu cầu nộp lại</summary>
      <form className="archive-action stack" onSubmit={event=>decide(event,true)}>
        <p>Bản này sẽ rời danh sách tra cứu. Tệp và quyết định duyệt cũ vẫn có trong lịch sử để đối chiếu.</p>
        <label>Lý do thu hồi<textarea className="input" name="reason" required minLength={5} maxLength={2000} rows={3}/></label>
        <label className="defense-check"><input type="checkbox" required/>Tôi đã đối chiếu đúng bản cần thu hồi.</label>
        <button className="btn btn-destructive" disabled={locked}><RotateCcw size={15} aria-hidden="true"/>{busy?"Đang xử lý…":"Thu hồi và thông báo nhóm"}</button>
      </form>
    </details>}
    {item.versions.length>1 && <details className="defense-operation"><summary>Lịch sử bản nộp ({item.versions.length-1} bản trước)</summary>
      <div className="stack">{item.versions.slice(1).map(versionCard)}</div></details>}
  </div></section>;
}

export default function ThesisArchivePage({context}: {context:Context}) {
  const [params,setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const focus = params.get("focus");
  const mode = params.get("mode")==="work" ? "work" : "catalog";
  const [list,setList] = useState<Listing|null>(null);
  const [detail,setDetail] = useState<Entry|null>(null);
  const round = params.get("round_id")||"";
  const department = params.get("department_id")||"";
  const state = params.get("state")||"";
  const search = (params.get("q")||"").slice(0,150);
  const [debounced,setDebounced] = useState(search.trim());
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage>0 ? requestedPage : 1;
  const [revision,setRevision] = useState(0);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const refresh = () => setRevision(value=>value+1);
  function changeFilters(changes:Record<string,string>, replace=false) {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [name,value] of Object.entries(changes)) {
      if (value) next.set(name,value);
      else next.delete(name);
    }
    setParams(next,{replace,preventScrollReset:true});
  }

  useEffect(()=>{
    const timer = setTimeout(()=>setDebounced(search.trim()),220);
    return ()=>clearTimeout(timer);
  },[search]);

  useEffect(()=>{
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const query = new URLSearchParams({mode,page:String(page),q:debounced});
    if(round) query.set("round_id",round);
    if(department) query.set("department_id",department);
    if(mode==="work"&&state) query.set("state",state);
    const path = focus ? `/thesis-archive/theses/${encodeURIComponent(focus)}` : `/thesis-archive/search?${query}`;
    void request<Entry|Listing>(path,context.user_id,{signal:controller.signal}).then(result=>{
      if(controller.signal.aborted)return;
      if("items" in result)setList(result);
      else setDetail(result);
    }).catch(cause=>{if(!controller.signal.aborted)setError(errorMessage(cause));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[focus,mode,page,round,department,state,debounced,revision,context.user_id]);

  const scopes = list?.scopes??[];
  const rounds = new Map(scopes.map(scope=>[scope.round_id,scope.round]));
  const departments = new Map(scopes.filter(scope=>!round||scope.round_id===round).map(scope=>[scope.department_id,scope.department]));
  const changeMode = (next:string) => changeFilters({mode:next==="work"?"work":"",state:"",focus:""});
  function resultPath(id:string) {
    const next = new URLSearchParams(params);
    next.set("focus",id);
    return `/repository?${next}`;
  }
  function closeDetail() {
    if (location.state?.fromArchiveList) {navigate(-1);return;}
    const next = new URLSearchParams(params);
    next.delete("focus");
    if (!next.has("mode") && detail?.id===focus && detail.versions[0]?.state!=="ACCEPTED") next.set("mode","work");
    setParams(next,{replace:true});
  }
  const pageCount = list ? Math.max(1,Math.ceil(list.total/list.limit)) : 1;
  const filtering = search.trim()!==debounced;
  const filtered = Boolean(search.trim()||round||department||(mode==="work"&&state));
  return <div className="stack defense-page archive-page">
    <PageHeader title="Kho khóa luận nội bộ" description="Tra cứu bản đã duyệt và theo dõi việc nộp lưu theo phạm vi được giao.">
      {!focus && mode === "catalog" && <Link to="/ai?tab=similarity" className="btn btn-secondary">Tìm theo nội dung đề tài</Link>}
      <button type="button" className="btn btn-secondary" disabled={loading} onClick={refresh}><RefreshCw size={15} aria-hidden="true"/>Làm mới</button>
    </PageHeader>
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    {focus ? <>
      <div className="button-row"><button type="button" className="btn btn-secondary" onClick={closeDetail}><ArrowLeft size={15} aria-hidden="true"/>Quay về danh sách</button></div>
      {loading && detail?.id!==focus && <div className="stack" role="status" aria-label="Đang mở hồ sơ nộp lưu"><SkeletonCard /><SkeletonCard /></div>}
      {!error && detail?.id===focus && <ArchiveDetail key={focus} item={detail} userId={context.user_id} refresh={refresh} loading={loading}/>}
    </> : <>
      <Tabs
        asButtons
        variant="underline"
        idPrefix="archive-mode"
        ariaLabel="Kho khóa luận"
        items={[
          {id:"catalog",label:"Tra cứu bản đã lưu"},
          {id:"work",label:"Hồ sơ nộp lưu"},
        ]}
        activeId={mode}
        onChange={changeMode}
      />
      <FilterBar
        search={{
          value: search,
          onChange: (next) => changeFilters({ q: next }, true),
          placeholder: "Mã đề tài, tiêu đề, SV, GVHD, lớp, mã ngành…",
          ariaLabel: "Tìm khóa luận",
        }}
        chips={[
          ...(search.trim() ? [{ key: "q", label: `Từ khóa: "${search.trim()}"`, onRemove: () => changeFilters({ q: "" }, true) }] : []),
          ...(round ? [{ key: "round", label: `Đợt: ${rounds.get(round) || round}`, onRemove: () => changeFilters({ round_id: "", department_id: "" }) }] : []),
          ...(department ? [{ key: "dept", label: `Bộ môn: ${departments.get(department) || department}`, onRemove: () => changeFilters({ department_id: "" }) }] : []),
          ...(mode === "work" && state ? [{ key: "state", label: `Trạng thái: ${labels[state as State] || (state === "EMPTY" ? "Chưa có bản nộp" : state)}`, onRemove: () => changeFilters({ state: "" }) }] : []),
        ]}
        onClearAll={() => { setDebounced(""); setParams(mode === "work" ? { mode } : {}); }}
      >
        <select aria-label="Đợt KLTN" className="input" value={round} onChange={e=>changeFilters({round_id:e.target.value,department_id:""})}>
          <option value="">Tất cả đợt</option>{round&&!rounds.has(round)&&<option value={round}>{loading?"Đang tải đợt…":"Đợt đã chọn ngoài danh sách hiện tại"}</option>}{Array.from(rounds,([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label="Bộ môn" className="input" value={department} onChange={e=>changeFilters({department_id:e.target.value})}>
          <option value="">Tất cả bộ môn</option>{department&&!departments.has(department)&&<option value={department}>{loading?"Đang tải bộ môn…":"Bộ môn đã chọn ngoài danh sách hiện tại"}</option>}{Array.from(departments,([id,label])=><option key={id} value={id}>{label}</option>)}
        </select>
        {mode==="work" && <select aria-label="Trạng thái" className="input" value={state} onChange={e=>changeFilters({state:e.target.value})}>
          <option value="">Tất cả trạng thái</option><option value="SUBMITTED">Chờ bộ môn duyệt</option><option value="EMPTY">Chưa có bản nộp</option>
          <option value="RETURNED">Cần nộp lại</option><option value="REOPENED">Đã thu hồi bản lưu</option><option value="ACCEPTED">Đã duyệt lưu</option>
        </select>}
      </FilterBar>
      {(loading||filtering) && <div className="stack" role="status" aria-label="Đang tải danh sách khóa luận"><SkeletonCard /><SkeletonCard /></div>}
      {!loading && !filtering && !error && list && <>
        <p role="status">{list.total} khóa luận · Trang {list.page}/{pageCount}</p>
        {!list.items.length && <EmptyState
          title={filtered?"Không có khóa luận khớp bộ lọc":"Chưa có khóa luận trong phạm vi"}
          description={filtered?"Thử tìm theo MSSV, mã đề tài hoặc xóa bộ lọc.":mode==="catalog"?"Chưa tìm thấy bản khóa luận đã duyệt trong phạm vi đang xem.":"Chưa có hồ sơ sau bảo vệ trong phạm vi của bạn."}
        >
          {mode==="catalog" && !filtered && <button type="button" className="btn btn-secondary btn-sm" onClick={()=>changeMode("work")}>Mở hồ sơ nộp lưu</button>}
        </EmptyState>}
        <ul className="archive-list">{list.items.map(item=><li className="card" key={item.id}><div className="card-body stack">
          <div className="archive-heading"><div>
            <p className="text-muted">{item.topic_code} · {item.round} · {item.department}</p>
            <h2><Link to={resultPath(item.id)} state={{fromArchiveList:true}}>{item.snapshot?.title||item.current_title}</Link></h2>
          </div><ThesisStatusBadge className="archive-status" state={item.state??"DRAFT"} label={item.state?labels[item.state]:"Chưa có bản nộp"}/></div>
          <dl className="archive-facts"><div><dt>Giảng viên hướng dẫn</dt><dd>{item.snapshot?.advisor||item.advisor||"Chưa ghi nhận"}</dd></div>
            <div><dt>Sinh viên</dt><dd>{item.snapshot?.students.map(student=>`${student.name} (${student.code})`).join(", ")||"Chưa ghi nhận"}</dd></div></dl>
          {item.version_no && <p className="text-muted">Phiên bản {item.version_no}{item.state==="ACCEPTED" && item.approved_at ? ` · Duyệt ${when(item.approved_at)}`:""}</p>}
        </div></li>)}</ul>
        {pageCount>1 && <nav className="pagination" aria-label="Trang kết quả tìm kiếm">
          <button type="button" className="btn btn-secondary" disabled={list.page<=1} onClick={()=>changeFilters({page:String(list.page-1)})}><ChevronLeft size={15} aria-hidden="true"/>Trang trước</button>
          <span>Trang {list.page}/{pageCount}</span>
          <button type="button" className="btn btn-secondary" disabled={list.page>=pageCount} onClick={()=>changeFilters({page:String(list.page+1)})}>Trang sau<ChevronRight size={15} aria-hidden="true"/></button>
        </nav>}
      </>}
    </>}
  </div>;
}
