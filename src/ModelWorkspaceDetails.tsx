import { useEffect, useId, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export type DetailTab = 'evidence' | 'scores' | 'model' | 'more'
type Tab = { key: DetailTab; label: string; count?: number; content: ReactNode }

/** One permanent viewer plus lazy, independently scrollable information panels. */
export function ModelWorkspaceDetails({ tabs, activeTab, onSelect, open, onToggle, focused, viewer }: {
  tabs: Tab[]
  activeTab: DetailTab
  onSelect: (tab: DetailTab) => void
  open: boolean
  onToggle: () => void
  focused: boolean
  viewer: ReactNode
}) {
  const id = useId()
  const [visited,setVisited] = useState<DetailTab[]>([activeTab])
  useEffect(() => { setVisited(current => current.includes(activeTab) ? current : [...current,activeTab]) },[activeTab])
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    else return
    event.preventDefault()
    onSelect(tabs[next].key)
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }
  return <>
    <div className="viewer-section-toolbar workspace-detail-toolbar" hidden={focused}>
      <span className="workspace-detail-label">模型详情</span>
      <div className="workspace-detail-tabs" role="tablist" aria-label="模型详情">
        {tabs.map((tab,index) => <button key={tab.key} id={`${id}-${tab.key}-tab`} type="button" role="tab" aria-selected={activeTab === tab.key} aria-controls={`${id}-${tab.key}-panel`} tabIndex={activeTab === tab.key ? 0 : -1} onClick={() => onSelect(tab.key)} onKeyDown={event => onKeyDown(event,index)}>
          {tab.label}{tab.count ? <span className="detail-tab-count">{tab.count}</span> : null}
        </button>)}
      </div>
      <button type="button" className="workspace-detail-toggle" aria-expanded={open} aria-controls={`${id}-inspector`} onClick={onToggle}>{open ? '收起详情' : '展开详情'}</button>
    </div>
    <div className={`selected-model-layout${open&&!focused ? ' with-details' : ''}`}>
      {viewer}
      <aside id={`${id}-inspector`} className="model-inspector" aria-label="所选模型详情" hidden={!open||focused}>
        <header className="inspector-heading"><strong>{tabs.find(tab => tab.key===activeTab)?.label}</strong><button type="button" aria-label="关闭详情面板" onClick={onToggle}>×</button></header>
        {tabs.map(tab => <section key={tab.key} id={`${id}-${tab.key}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab.key}-tab`} className={`inspector-scroll inspector-${tab.key}`} hidden={activeTab!==tab.key} tabIndex={0}>
          {activeTab===tab.key||visited.includes(tab.key) ? tab.content : null}
        </section>)}
      </aside>
    </div>
  </>
}
