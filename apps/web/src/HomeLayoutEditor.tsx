import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripVertical } from "lucide-react";
import { getActiveLanguage, translate } from "./i18n";
import "./home-layout.css";

export type HomeLayout<Id extends string> = { order: Id[]; visible: Id[]; columnBreaks: number[] };

export function homeColumns<Id extends string>({order, columnBreaks}: HomeLayout<Id>) {
  const starts = [0,...columnBreaks];
  return starts.map((start,i) => order.slice(start, starts[i+1]));
}

const texts = {
  en: {columns:"Columns", column:"Column", move:"Drag a widget or use the arrows to move it.", empty:"Drop a widget here"},
  de: {columns:"Spalten", column:"Spalte", move:"Widgets durch Ziehen oder mit den Pfeilen verschieben.", empty:"Widget hier ablegen"},
  fr: {columns:"Colonnes", column:"Colonne", move:"Déplacez un widget en le faisant glisser ou avec les flèches.", empty:"Déposer un widget ici"},
  it: {columns:"Colonne", column:"Colonna", move:"Trascina un widget o usa le frecce per spostarlo.", empty:"Trascina un widget qui"},
};

// Store each widget once, including hidden cards, so changing visibility keeps its position.
export function HomeLayoutEditor<Id extends string>({layout, change, label, available, disabled}: {
  layout: HomeLayout<Id>;
  change: (layout: HomeLayout<Id>) => void;
  label: (id: Id) => string;
  available: (id: Id) => boolean;
  disabled: boolean;
}) {
  const [dragged,setDragged] = useState<Id>();
  const [target,setTarget] = useState<{column:number; before?:Id}>();
  const columns = homeColumns(layout);
  const t = texts[getActiveLanguage()];
  function move(id: Id, column: number, before?: Id) {
    if (disabled || before === id || !available(id)) return;
    const next = columns.map(cards => cards.filter(card => card !== id));
    const index = before ? next[column].indexOf(before) : -1;
    next[column].splice(index < 0 ? next[column].length : index,0,id);
    let start = 0;
    change({...layout,order:next.flat(),columnBreaks:next.slice(0,-1).map(cards => start += cards.length)});
  }
  function stopDrag() { setDragged(undefined);setTarget(undefined); }
  return <div className="home-layout-editor">
    <div className="home-layout-count">
      <span>{t.columns}</span>
      {[1,2,3].map(count=><button key={count} type="button" disabled={disabled} aria-pressed={columns.length===count}
        onClick={()=>{
          if(count!==columns.length)change({...layout,columnBreaks:Array.from({length:count-1},(_,i)=>Math.ceil(layout.order.length*(i+1)/count))});
        }}>{count}</button>)}
      <small>{t.move}</small>
    </div>
    <div className="home-layout-lanes" data-count={columns.length}>
      {columns.map((cards,column)=>{
        const visible = cards.filter(available);
        const name = t.column+" "+(column+1);
        return <section key={column} className="home-layout-lane" aria-label={name}
          data-target={target?.column===column && !target.before}
          onDragOver={event=>{
            if(!dragged || disabled)return;
            event.preventDefault(); event.dataTransfer.dropEffect="move";
            setTarget({column});
          }}
          onDrop={event=>{
            if(!dragged || disabled)return;
            event.preventDefault();
            move(dragged,column,target?.column===column?target.before:undefined);
            stopDrag();
          }}>
          <strong>{name}</strong>
          {visible.map((id,index)=>{
            const text=label(id);
            return <div key={id} className="home-layout-card" data-target={target?.before===id}
              draggable={!disabled} onDragStart={event=>{
                event.dataTransfer.effectAllowed="move";
                event.dataTransfer.setData("text/plain",text);
                setDragged(id);
              }} onDragEnd={stopDrag}
              onDragOver={event=>{
                if(!dragged || disabled)return;
                event.preventDefault();event.stopPropagation();
                const bounds=event.currentTarget.getBoundingClientRect();
                setTarget({column,before:event.clientY<bounds.top+bounds.height/2?id:visible[index+1]});
              }}>
              <GripVertical aria-hidden="true" size={16}/>
              <label><input type="checkbox" disabled={disabled} checked={layout.visible.includes(id)}
                onChange={event=>change({...layout,visible:event.target.checked?[...layout.visible,id]:layout.visible.filter(card=>card!==id)})}/>
                {text}</label>
              <span>
                {column>0&&<button type="button" className="icon-button" disabled={disabled} aria-label={text+" → "+t.column+" "+column}
                  onClick={()=>move(id,column-1)}><ArrowLeft size={15}/></button>}
                <button type="button" className="icon-button" disabled={disabled||index===0}
                  aria-label={translate("overview.moveWidgetUp")+" · "+text} onClick={()=>move(id,column,visible[index-1])}><ArrowUp size={15}/></button>
                <button type="button" className="icon-button" disabled={disabled||index===visible.length-1}
                  aria-label={translate("overview.moveWidgetDown")+" · "+text} onClick={()=>move(id,column,visible[index+2])}><ArrowDown size={15}/></button>
                {column+1<columns.length&&<button type="button" className="icon-button" disabled={disabled} aria-label={text+" → "+t.column+" "+(column+2)}
                  onClick={()=>move(id,column+1)}><ArrowRight size={15}/></button>}
              </span>
            </div>;
          })}
          {!visible.length&&<p>{t.empty}</p>}
        </section>;
      })}
    </div>
  </div>;
}
