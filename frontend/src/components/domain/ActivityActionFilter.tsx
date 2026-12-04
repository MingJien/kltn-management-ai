import { useId, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { actionLabel } from "../../activity";
import "../../styles/activity-inspection.css";

const fold = (text: string) => text.toLocaleLowerCase("vi").normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/đ/g, "d");

export default function ActivityActionFilter({actions, value, onChange}: {
  actions: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const listId = `${id}-actions`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const options = useMemo(() => [
    {code: "", label: "Tất cả thao tác"},
    ...actions.map(code => ({code, label: actionLabel(code)}))
      .sort((a, b) => a.label.localeCompare(b.label, "vi")),
  ], [actions]);
  const term = fold(query.trim());
  const matches = options.filter(option => !term || (option.code && fold(option.label).includes(term)));
  const selected = value ? actionLabel(value) : "";

  function show() {
    setQuery("");
    setActive(-1);
    setOpen(true);
  }

  function choose(code: string) {
    onChange(code);
    setOpen(false);
    setActive(-1);
  }

  return <div className="input-group activity-action-filter">
    <label htmlFor={id}>Thao tác</label>
    <div className="activity-action-filter__field">
      <input id={id} className="input" role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        value={open ? query : selected} placeholder="Tất cả thao tác"
        onFocus={show} onClick={()=>{if (!open) show();}} onBlur={()=>setOpen(false)}
        onChange={event=>{
          setOpen(true);
          setQuery(event.target.value);
          setActive(-1);
          if (!event.target.value) onChange("");
        }}
        onKeyDown={event=>{
          if (event.key==="Escape" && open) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key==="ArrowDown" || event.key==="ArrowUp") {
            event.preventDefault();
            if (!open) {show(); return;}
            if (!matches.length) return;
            const index = event.key==="ArrowDown" ? (active+1)%matches.length
              : (active <= 0 ? matches.length-1 : active-1);
            setActive(index);
            document.getElementById(`${listId}-${index}`)?.scrollIntoView({block:"nearest"});
          } else if (event.key==="Enter" && open) {
            event.preventDefault();
            const option = matches[active] ?? (matches.length===1 ? matches[0] : undefined);
            if (option) choose(option.code);
          }
        }}
      />
      <ChevronDown className="activity-action-filter__chevron" size={15} aria-hidden="true"/>
      <ul id={listId} className="activity-action-filter__options" role="listbox" aria-label="Danh sách thao tác" hidden={!open}>
        {matches.map((option, index)=><li key={option.code} id={`${listId}-${index}`} role="option"
          aria-selected={option.code===value} data-active={active===index}
          onMouseDown={event=>event.preventDefault()} onClick={()=>choose(option.code)}>
          {option.label}
        </li>)}
        {!matches.length && <li role="presentation"><span role="status">Không có thao tác khớp</span></li>}
      </ul>
    </div>
  </div>;
}
