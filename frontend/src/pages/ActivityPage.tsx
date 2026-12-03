import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, History, RefreshCw, Search } from "lucide-react";
import { request, type Context } from "../api";
import { actionLabel, resourceLabel, activityReason, activityTarget, type ActivityResult } from "../activity";
import { errorMessage } from "../errors";
import PageHeader from "../components/layout/PageHeader";
import Badge from "../components/ui/Badge";
import EmptyState from "../components/ui/EmptyState";
import { SkeletonCard } from "../components/ui/Skeleton";

const SIZE = 25;
const empty: ActivityResult = {items: [], total: 0, actions: [], scope: ""};
const emptyFilters = {action: "", from: "", to: ""};

export default function ActivityPage({context}: {context: Context}) {
  const [params, setParams] = useSearchParams();
  const resourceType = params.get("resource_type") || "";
  const resourceId = params.get("resource_id") || "";
  const lookup = (params.get("q") || "").slice(0, 200);
  const [search, setSearch] = useState(lookup);
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<ActivityResult>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {setSearch(lookup); setPage(0);}, [lookup]);
  useEffect(() => {setPage(0); setData(empty);}, [resourceType, resourceId, context.user_id]);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({limit: String(SIZE), offset: String(page * SIZE)});
    if (lookup) query.set("search", lookup);
    if (filters.action) query.set("action", filters.action);
    if (filters.from) query.set("date_from", filters.from);
    if (filters.to) query.set("date_to", filters.to);
    if (resourceType) query.set("resource_type", resourceType);
    if (resourceId) query.set("resource_id", resourceId);
    setLoading(true); setError("");
    request<ActivityResult>(`/activity?${query}`, context.user_id, {signal: controller.signal})
      .then((result) => {if (!controller.signal.aborted) setData(result);})
      .catch((cause) => {if (!controller.signal.aborted) {setData(empty); setError(errorMessage(cause));}})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => controller.abort();
  }, [context.user_id, filters, lookup, page, revision, resourceType, resourceId]);

  function applySearch(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next);
  }

  function clearFilters() {
    setSearch("");
    setAction("");
    setFrom("");
    setTo("");
    setPage(0);
    setFilters(emptyFilters);
  }
  return <div className="stack">
    <PageHeader title={context.base_role === "ADMIN" ? "Nhật ký hệ thống" : "Lịch sử hoạt động"}
      description={context.base_role === "ADMIN" ? "Tra cứu thao tác quản trị, lý do và căn cứ đã ghi nhận." : "Xem lại thao tác trên tài khoản và hồ sơ trong phạm vi."} />
    <form className="card" onSubmit={(event) => {event.preventDefault(); setPage(0); applySearch(search.trim()); setFilters({action, from, to});}}>
      <div className="card-body stack">
        <div className="activity-filters">
          <div className="input-group"><label htmlFor="activity-search">Người thao tác, lý do, căn cứ hoặc mã tra cứu</label>
            <input className="input" id="activity-search" value={search} maxLength={200} onChange={e => setSearch(e.target.value)} placeholder="Mã nhật ký, mã hồ sơ hoặc từ khóa…" /></div>
          <div className="input-group"><label htmlFor="activity-action">Thao tác</label><select className="input" id="activity-action" value={action} onChange={e => setAction(e.target.value)}>
            <option value="">Tất cả thao tác</option>{data.actions.map(value => <option key={value} value={value}>{actionLabel(value)}</option>)}
          </select></div>
          <div className="input-group"><label htmlFor="activity-from">Từ ngày</label><input className="input" type="date" id="activity-from" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></div>
          <div className="input-group"><label htmlFor="activity-to">Đến ngày</label><input className="input" type="date" id="activity-to" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></div>
        </div>
        <div className="activity-actions">
          <button className="btn btn-primary" disabled={loading}><Search size={16} aria-hidden="true" />Tra cứu</button>
          <button type="button" className="btn btn-secondary" disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16} aria-hidden="true" />Làm mới</button>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => {clearFilters(); applySearch("");}}>Xóa bộ lọc</button>
          {(resourceType || resourceId) && <Link className="btn btn-secondary" onClick={clearFilters} to="/activity">Xem toàn bộ phạm vi của tôi</Link>}
        </div>
      </div>
    </form>
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    <p className="text-muted" aria-live="polite">{loading ? "Đang tải nhật ký…" : `${data.total} sự kiện · ${data.scope}`}</p>
    {loading && <div className="stack" role="status" aria-label="Đang tải nhật ký"><SkeletonCard /><SkeletonCard /></div>}
    {!loading && !error && !data.items.length && <EmptyState icon={<History aria-hidden="true" />} title="Chưa có sự kiện phù hợp" description="Chưa có sự kiện phù hợp với phạm vi và bộ lọc đã chọn. Thử thay đổi khoảng ngày, loại thao tác hoặc xóa bộ lọc." />}
    <div className="activity-list" aria-busy={loading}>
      {!loading && data.items.map(item => {
        const target = activityTarget(item, context);
        const eventSearch = new URLSearchParams({q:item.id});
        const resourceSearch = new URLSearchParams({resource_type:item.resource_type,resource_id:item.resource_id});
        return <article className="card" key={item.id}>
        <div className="card-body stack">
          <div className="activity-item__header"><h2><History size={18} aria-hidden="true" />{actionLabel(item.action)}</h2>
            <time dateTime={item.occurred_at}>{new Date(item.occurred_at).toLocaleString("vi-VN", {timeZone: "Asia/Ho_Chi_Minh"})}</time></div>
          <div className="flex flex-wrap items-center gap-2"><strong>{item.actor_name}</strong><Badge variant="neutral">{resourceLabel(item.resource_type)}</Badge></div>
          {item.resource_label !== item.resource_type && <p>{item.resource_label}</p>}
          {item.reason && <p className="activity-item__text"><strong>Lý do / nội dung: </strong>{activityReason(item)}</p>}
          {item.source_reference && <p className="activity-item__text"><strong>Căn cứ / số văn bản: </strong>{item.source_reference}</p>}
          {target && <Link className="btn btn-secondary btn-sm" to={target}>Mở hồ sơ liên quan</Link>}
          <details className="text-caption text-muted" open={lookup.toLowerCase()===item.id.toLowerCase() || undefined}>
            <summary>Mã tra cứu</summary>
            <p className="overflow-wrap-anywhere">
              Mã nhật ký: <Link onClick={clearFilters} to={`/activity?${eventSearch}`} title="Tra cứu sự kiện này">{item.id}</Link><br />
              Mã hồ sơ: <Link onClick={clearFilters} to={`/activity?${resourceSearch}`} title="Xem lịch sử hồ sơ này">{item.resource_id}</Link>
            </p>
          </details>
        </div>
      </article>;
      })}
    </div>
    <nav className="pagination" aria-label="Phân trang nhật ký">
      <button type="button" className="btn btn-secondary" disabled={loading || page === 0} onClick={() => setPage(value => value - 1)}><ChevronLeft size={15} aria-hidden="true" />Trang trước</button>
      <span>Trang {page + 1}{data.total ? ` / ${Math.ceil(data.total / SIZE)}` : ""}</span>
      <button type="button" className="btn btn-secondary" disabled={loading || (page + 1) * SIZE >= data.total} onClick={() => setPage(value => value + 1)}>Trang sau<ChevronRight size={15} aria-hidden="true" /></button>
    </nav>
  </div>;
}
