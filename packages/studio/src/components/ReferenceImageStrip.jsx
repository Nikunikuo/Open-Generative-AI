"use client";

/**
 * i2i: アップロード画像を @image1〜 として表示（サムネ付き）
 */
export default function ReferenceImageStrip({ references, onInsertMention, onRemove }) {
  if (!references?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-white/[0.06] mb-2 mt-4 px-4 overflow-x-auto no-scrollbar">
      {references.map((ref) => {
        let typeIcon = "🖼️";
        if (ref.type === "character") typeIcon = "👤";
        if (ref.type === "style") typeIcon = "☆";

        return (
          <div
            key={ref.id}
            className="group relative flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl bg-white/[0.04] border border-white/[0.08] hover:border-[#d9ff00]/40 transition-all shrink-0 cursor-pointer"
            onClick={() => onInsertMention?.(ref.tag)}
          >
            <div className="relative w-9 h-9 rounded-lg overflow-hidden border border-white/10 shrink-0 bg-black/40">
              <img src={ref.dataUrl} alt="" className="w-full h-full object-cover" />
              <div className="absolute bottom-0 right-0 bg-black/70 text-[8px] leading-none px-1 rounded-tl-md">
                 {typeIcon}
              </div>
            </div>
            <div className="flex flex-col items-start pr-4">
              <span className="text-[11px] font-mono font-semibold text-[#d9ff00]">{ref.tag}</span>
              <span className="text-[8px] text-white/40 group-hover:text-white/70">クリックで挿入</span>
            </div>
            
            <button 
              onClick={(e) => { e.stopPropagation(); onRemove?.(ref.id); }}
              className="absolute -top-1 -right-1 w-4 h-4 bg-red-500/80 hover:bg-red-500 rounded-full flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
