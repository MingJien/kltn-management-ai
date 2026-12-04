import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { request, type Context } from "../../api";
import { actionLabel, type ActivityItem, type ActivityResult } from "../../activity";

export default function ActivityDetails({item, context, expanded, onLookup}: {
  item: ActivityItem;
  context: Context;
  expanded: boolean;
  onLookup: () => void;
}) {
  const [open, setOpen] = useState(expanded);
  const [related, setRelated] = useState<ActivityItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const admin = context.base_role==="ADMIN";
  const resource = new URLSearchParams({resource_type:item.resource_type, resource_id:item.resource_id});

  useEffect(()=>{
    if (!open) return;
    const controller = new AbortController();
    setRelated(null);
    setFailed(false);
    const params = new URLSearchParams({
      resource_type:item.resource_type, resource_id:item.resource_id, limit:"6",
    });
    request<ActivityResult>(`/activity?${params}`, context.user_id, {signal:controller.signal})
      .then(result=>{
        if (!controller.signal.aborted) setRelated(result.items.filter(row=>row.id!==item.id).slice(0,5));
      })
      .catch(()=>{
        if (!controller.signal.aborted) setFailed(true);
      });
    return ()=>controller.abort();
  }, [open, context.user_id, item.id, item.resource_type, item.resource_id]);

  return <details className="activity-trace activity-inspection" open={open}
    onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Chi tiết hoạt động</summary>
    <div className="stack p-2">
      <strong>Hoạt động gần đây trên cùng hồ sơ</strong>
      {failed ? <p className="text-caption">Chưa tải được các mốc liên quan. Đóng và mở lại chi tiết để thử lại.</p>
        : !related ? <p role="status" className="text-caption">Đang tải các mốc liên quan…</p>
        : related.length===0 ? <p className="text-caption">Chưa có mốc khác trong phạm vi bạn được xem.</p>
        : <ol aria-label="Hoạt động liên quan" className="activity-inspection__list">
          {related.map(row=><li key={row.id}>
            <strong>{actionLabel(row.action)}</strong>
            <span className="text-caption"> · {row.actor_name} · <time dateTime={row.occurred_at}>
              {new Date(row.occurred_at).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"})}
            </time></span>
          </li>)}
        </ol>}
      {admin && <div className="activity-trace__ids">
        <p className="m-0">Mã nhật ký: <Link onClick={onLookup} to={`/activity?q=${item.id}`}
          title="Tra cứu sự kiện này">{item.id}</Link></p>
        <p className="m-0">Mã hồ sơ: <Link onClick={onLookup} to={`/activity?${resource}`}
          title="Xem lịch sử hồ sơ này">{item.resource_id}</Link></p>
      </div>}
    </div>
  </details>;
}
